/**
 * grand-bazaar | craft-apply.js
 *
 * Making the thing the clock said was ready.
 *
 * Mirrors upgrade-apply.js rather than extending it, because the two jobs are
 * opposite shapes: an upgrade changes an item that exists, and a craft brings
 * one into being out of parts that no longer do. Sharing a path would mean a
 * branch in every line of it.
 *
 * The one divergence from dnd5e in this whole feature lives here. dnd5e
 * mechanises resistance on no item it ships, armour or potion: Hide Armor of
 * Resistance carries no ActiveEffect and a description saying the GM picks the
 * type, and a sweep of both equipment packs finds not one item granting a
 * resistance through an effect. The module does not do the same to its own
 * output, because settled.js already exists to flag "a magic item with no
 * automation" as a problem, and a module that crafts an item its own
 * diagnostics then flag is arguing with itself.
 *
 * So: the effect is attached to items this module crafts, and to nothing else.
 * A shipped Armor of Resistance bought off a shelf is untouched. If the write
 * fails the item is still made, the element is still named, and settled.js
 * fires as it does today, which lands exactly where dnd5e itself would.
 */

/**
 * The effect that makes a crafted resistance real.
 *
 * `system.traits.dr.value` is a Set on the actor, populated from
 * CONFIG.DND5E.damageTypes, so the mode is ADD rather than OVERRIDE.
 *
 * Named gbCraftResistanceEffect rather than gbResistanceEffect, and the prefix
 * is load-bearing: automation.js declares a gbResistanceEffect of its own with
 * a different signature. These are classic scripts, so the later declaration
 * (automation.js is manifest index 47, this file 31) overwrote this one
 * outright and every call here reached automation's instead. The visible
 * result was an empty string written into a real actor's resistance set for a
 * mundane craft, a Vicious weapon granting resistance, a potion losing its
 * hour, and the effect carrying settled.js's "the GM already handled this"
 * marker. tests/packaging.test.mjs now fails on any such collision.
 *
 * @param {string} element   a damage type key, or "" for mundane work
 * @param {string} output    "armour", "weapon" or "consumable"
 * @returns {object|null} effect data, or null when there is nothing to add
 */
function gbCraftResistanceEffect(element, output) {
  const key = String(element ?? "").trim().toLowerCase();
  if (!key) return null;
  // A Vicious weapon is not resistant to anything. dnd5e ships no elemental
  // weapon family and this module does not invent one.
  if (output === "weapon") return null;

  return {
    name: gbT("Craft.ResistanceEffect", { element: key }),
    icon: "icons/magic/defensive/shield-barrier-glowing-blue.webp",
    changes: [{ key: "system.traits.dr.value", mode: 2, value: key }],
    transfer: true,
    // A potion wears off. Armour works while it is worn, which transfer
    // already means, so it needs no duration of its own.
    duration: output === "consumable" ? { seconds: 3600 } : {}
  };
}

/**
 * The damage type each kind of dragon gives its scales, as Dragon Scale Mail's
 * own table has it (dnd5e 2014 and 2024 alike).
 */
const GB_DRAGON_COLOUR_DAMAGE = Object.freeze({
  black: "acid", blue: "lightning", brass: "fire", bronze: "lightning", copper: "acid",
  gold: "fire", green: "poison", red: "fire", silver: "cold", white: "cold"
});

/**
 * Which resistance a crafted item takes from the dragon that gave its parts,
 * or null when the item does not ask. Dragon Scale Mail says its resistance
 * is "determined by the kind of dragon that provided the scales"; crafted from
 * a known dragon, that is already decided.
 *
 * The dragon's colour, read off the creature the parts recorded, picks the
 * type by the armour's table. Without a colour (a Dragon Turtle), the parts'
 * own single element does; with neither, nothing is guessed.
 *
 * @param {{text: string, creature: string, elements: string[]}} facts
 * @returns {{element: string, colour: string}|null}
 */
function gbCraftDragonResistance({ text = "", creature = "", elements = [] } = {}) {
  const plain = String(text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (!/resistance[^.]{0,80}(?:determined by|depends on|associated with)[^.]{0,40}dragon/i.test(plain)) return null;
  const colour = String(creature ?? "").toLowerCase().split(/[^a-z]+/).find(w => GB_DRAGON_COLOUR_DAMAGE[w]);
  if (colour) return { element: GB_DRAGON_COLOUR_DAMAGE[colour], colour };
  const list = [...(elements ?? [])].map(e => String(e).toLowerCase()).filter(Boolean);
  return list.length === 1 ? { element: list[0], colour: "" } : null;
}

/**
 * Take a dragon-colour choice off an item whose dragon is already known.
 *
 * dnd5e 2024's Dragon Scale Mail asks its wearer to "Select Dragon Type": an
 * enchant activity offering ten renaming enchantments ("Red {}"), each with a
 * resistance rider ("Red Scale"). Crafted from a red dragon there is nothing
 * left to choose, and leaving the choice would let it be made again, so the
 * colour effects and the activity offering only them go. Everything else on
 * the item stays.
 *
 * @param {object} source  item data, changed in place
 * @returns {object} the same data
 */
function gbCraftStripDragonChoice(source) {
  const colours = Object.keys(GB_DRAGON_COLOUR_DAMAGE).join("|");
  const isChoice = (e) => new RegExp(`^(?:${colours}) scale$`, "i").test(String(e?.name ?? "").trim());
  const gone = new Set((source.effects ?? []).filter(isChoice).map(e => e._id));
  if (!gone.size) return source;
  source.effects = (source.effects ?? []).filter(e => !gone.has(e._id));
  const activities = source.system?.activities ?? {};
  for (const [id, act] of Object.entries(activities)) {
    const profiles = act?.effects ?? [];
    if (act?.type === "enchant" && profiles.length && profiles.every(p => gone.has(p?._id))) delete activities[id];
  }
  return source;
}

/**
 * A job on the clock, for work that has no input item.
 *
 * gbCommissionRecord coerces `kind` to "modify" or "enhance", so a craft run
 * through it becomes an upgrade and the resolver looks for a bonus to apply to
 * an item that was never there. This builds the record itself, in the same
 * shape, and sets the kind afterwards.
 *
 * @param {object} args
 * @returns {object}
 */
function gbCraftRecord({ id, actorUuid, actorName = "", merchantUuid = "", merchantName = "", plan, feeGp = 0, days = 0, dueWorldTime = 0, dc = 0, skill = "", rollTotal = 0, helped = false, returnOnCancel = [] } = {}) {
  const record = gbCommissionRecord({
    id, actorUuid,
    // Deliberately empty. A craft consumed its materials when the player
    // committed and has no item to look up; what to make is in the plan.
    // gbMundaneName, not the raw target: a mundane armour or weapon target
    // carries a base item id, and the ledger read "scalemail" where a player
    // expects Scale Mail.
    itemId: "", itemName: gbMundaneName(plan?.target),
    merchantUuid, merchantName,
    feeGp, materials: plan?.parts ?? [],
    baseDays: days, days, dueWorldTime, dc, skill, rollTotal, helped, returnOnCancel
  });
  record.kind = "craft";
  record.plan = plan ?? null;
  record.actorName = String(actorName ?? "");
  return record;
}

/**
 * The index row for the item a target names, in the pack it names.
 *
 * Separate from gbCraftSource because two callers want different halves of
 * the same question. gbApplyCraft wants the document; gbStartCraft and the
 * diagnostics check only want to know whether it is there at all, and loading
 * a document to answer that would be a document read per recipe row.
 *
 * One lookup rather than two, so the check can never disagree with the fetch
 * it is standing in for.
 *
 * @param {object} target  { baseItem?, name?, pack }
 * @returns {Promise<object|null>} the index entry
 */
async function gbCraftIndexHit(target) {
  // A rare craft's item is built from its creature (rare-items.js), not
  // fetched: it is there when it builds.
  if (target?.built) {
    const data = gbBuiltItemData(target);
    return data ? { name: data.name } : null;
  }
  // A recipe drawn from the world names its item by uuid. A disabled module's
  // uuid can throw rather than answer null, and either way the item is gone.
  if (target?.uuid) {
    try {
      const doc = await fromUuid(target.uuid);
      // A uuid written by hand can name an actor or a journal; a craft makes items.
      return doc?.documentName === "Item" ? { _id: doc.id, name: doc.name, uuid: target.uuid } : null;
    } catch (err) {
      return null;
    }
  }
  if (!target?.pack) return null;
  const pack = game.packs.get(target.pack);
  if (!pack) return null;

  const index = await pack.getIndex({ fields: ["system.type.baseItem", "system.rarity"] });

  return (target.name
    ? index.find(e => e.name === target.name)
    // The dearest match is wrong here and the cheapest is right: an unrarity
    // plain form is what a mundane craft wants, and every +1 and +2 shares
    // the base item id.
    : index.find(e => e.system?.type?.baseItem === target.baseItem && !e.system?.rarity)) ?? null;
}

/**
 * Fetch the shipped item a plan names, from the pack it names.
 *
 * @param {object} target  { baseItem?, name?, pack }
 * @returns {Promise<object|null>} item source data
 */
async function gbCraftSource(target) {
  if (target?.built) return gbBuiltItemData(target);
  const hit = await gbCraftIndexHit(target);
  if (!hit) return null;

  if (target.uuid) {
    const doc = await fromUuid(target.uuid);
    return doc?.toObject ? doc.toObject() : null;
  }

  const doc = await game.packs.get(target.pack)?.getDocument(hit._id);
  return doc ? doc.toObject() : null;
}

/**
 * Make it, put it in the bag, and make it work.
 *
 * @param {Actor} actor
 * @param {object} record  as gbCraftRecord built it
 * @returns {Promise<Item|null>}
 */
async function gbApplyCraft(actor, record) {
  // A scroll scribed by hand: built when it was begun (scribe-ui.js).
  if (record?.plan?.scroll) return gbApplyScribe(actor, record);
  const plan = record?.plan;
  if (!actor || !plan?.target) return null;

  const source = await gbCraftSource(plan.target);
  if (!source) return null;

  // One new item of the actor's own: not the source's stack size, its folder,
  // its place in a sidebar or who could see it there. A copy of a compendium
  // item remembers which, as Foundry's own imports do.
  for (const key of ["_id", "folder", "sort", "ownership", "_stats"]) delete source[key];
  foundry.utils.setProperty(source, "system.quantity", 1);
  if (String(plan.target.uuid ?? "").startsWith("Compendium.")) source._stats = { compendiumSource: plan.target.uuid };

  // A dragon's armour takes that dragon's resistance, the choice dnd5e leaves
  // to the wearer made by the scales instead (gbCraftDragonResistance).
  const chosen = plan.output === "item" ? gbCraftDragonResistance({
    text: source.system?.description?.value, creature: plan.creature,
    elements: plan.parts?.[0]?.harvest?.elements
  }) : null;
  if (chosen) gbCraftStripDragonChoice(source);
  const element = chosen?.element ?? plan.element;

  // Where it came from, in the item's own words, so a GM reading the sheet in
  // six months knows why there is a fire-resistant hide in the bag.
  const provenance = plan.creature
    ? `<p><em>${gbT("Craft.MadeFrom", { creature: gbEscapeHtml(plan.creature) })}</em></p>`
    : "";

  const data = foundry.utils.mergeObject(source, {
    name: gbCraftName(source.name, plan, chosen),
    system: { description: { value: `${provenance}${source.system?.description?.value ?? ""}` } },
    flags: { [GB_ID]: { supplied: true, craft: { recipeId: plan.recipeId, element, creature: plan.creature } } }
  }, { inplace: false });

  let item = null;
  try {
    [item] = await actor.createEmbeddedDocuments("Item", [data]);
  } catch (err) {
    console.error("Angel's Emporium | could not create the crafted item:", err);
    return null;
  }

  const effect = gbCraftResistanceEffect(element, chosen ? "armour" : plan.output);
  if (effect) {
    try {
      // Two calls, in this order. item.update never carries ActiveEffects.
      await item.createEmbeddedDocuments("ActiveEffect", [effect]);
    } catch (err) {
      console.error("Angel's Emporium | the crafted item has no automation:", err);
      // The floor: exactly what dnd5e itself ships. settled.js already knows
      // how to tell a GM about a magic item that does nothing on its own.
      await item.setFlag(GB_ID, "unsettled", true);
    }
  }
  return item;
}

/**
 * What to call it.
 *
 * Only the armour family needs the element written in, because
 * `<Base> Armor of Resistance` is the one shipped name that leaves the type
 * blank. A Potion of Fire Resistance says fire already and a Vicious Dagger
 * has no element to say.
 *
 * A dragon's armour is named for its dragon, as dnd5e's own choice names it
 * ("Red Dragon Scale Mail"), or for its damage type when no colour is known.
 *
 * @param {string} shipped  the item's name as the pack holds it
 * @param {object} plan
 * @param {{element: string, colour: string}|null} [chosen]  from gbCraftDragonResistance
 * @returns {string}
 */
function gbCraftName(shipped, plan, chosen = null) {
  const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
  if (chosen?.element) return chosen.colour ? `${cap(chosen.colour)} ${shipped}` : `${shipped} (${cap(chosen.element)})`;
  if (plan?.output !== "armour" || !plan?.element) return shipped;
  const element = String(plan.element);
  const label = `${element[0].toUpperCase()}${element.slice(1)}`;
  return shipped.replace(/Armor of Resistance$/, `Armor of ${label} Resistance`);
}

Object.assign(globalThis, { GB_DRAGON_COLOUR_DAMAGE });

(globalThis.GB_RAN ??= new Set()).add("scripts/craft-apply.js");
