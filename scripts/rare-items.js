/**
 * grand-bazaar | rare-items.js
 *
 * The items rare parts make, built from the creature they came from.
 *
 * A rare part carries a snapshot of its creature (gbHarvestYield): its
 * challenge, type, immunities and resistances, senses, telepathy, Strength
 * and breath. This turns a built target (gbRecipeTarget, output "built") into
 * dnd5e item data whose power is read from that snapshot, with a plain
 * fallback when the creature has nothing to give. What dnd5e can apply on its
 * own is an Active Effect; what it cannot (advantage on some rolls, a coated
 * blade) is said in the description, and the oil rolls its own damage.
 *
 * Worn items transfer their effect, so it works while worn. A draught's
 * effect does not transfer: it is applied by drinking it (a one-use activity),
 * for an hour, never by carrying it.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** What each form is, as dnd5e stores it, and how it looks. */
const GB_RARE_ITEM_KINDS = Object.freeze({
  amulet:  { type: "equipment", sub: "trinket", img: "icons/equipment/neck/amulet-carved-stone-bottle.webp", worn: true },
  lens:    { type: "equipment", sub: "trinket", img: "icons/tools/scribal/lens-grey-red.webp", worn: true },
  circlet: { type: "equipment", sub: "trinket", img: "icons/equipment/head/crown-gold-blue.webp", worn: true },
  ring:    { type: "equipment", sub: "ring", img: "icons/equipment/finger/ring-ball-gold.webp", worn: true },
  charm:   { type: "equipment", sub: "trinket", img: "icons/equipment/neck/pendant-bronze-gem-blue.webp", worn: true },
  draught: { type: "consumable", sub: "potion", img: "icons/consumables/potions/bottle-bulb-corked-glowing-red.webp" },
  // dnd5e 5.2.5 has no oil type: its own Oil of Sharpness is a potion.
  oil:     { type: "consumable", sub: "potion", img: "icons/consumables/potions/bottle-bulb-corked-green.webp" },
  nucleus: { type: "consumable", sub: "potion", img: "icons/consumables/potions/bottle-bulb-corked-green.webp" }
});

/** A lens gives the best of these the creature had, in this order. */
const GB_RARE_SENSES = Object.freeze(["truesight", "blindsight", "tremorsense", "darkvision"]);

/**
 * Where dnd5e keeps a creature's sense: under senses.ranges from 5.3, which
 * still reads the old path with a warning until 6.1; the old path before 5.3,
 * which has no ranges (found on a 5.3 copy, 0.144.0).
 * @param {string} sense  darkvision, blindsight, tremorsense or truesight
 * @returns {string}
 */
function gbSensePath(sense) {
  const [major, minor] = String(globalThis.game?.system?.version ?? "").split(".").map(Number);
  const ranges = major > 5 || (major === 5 && minor >= 3);
  return `system.attributes.senses${ranges ? ".ranges" : ""}.${sense}`;
}

/** An essence's element when the creature names none of its own. */
const GB_ESSENCE_BY_TYPE = Object.freeze({ celestial: "radiant", undead: "necrotic", fiend: "fire" });

/** How far a lens or a circlet reaches, at most. */
const GB_RARE_REACH = 60;

const GB_RARE_EFFECT_ID = "gbRareEffect0001";
const GB_RARE_ACTIVITY_ID = "gbRareUse0000001";

const gbRareResist = (type) => ({ key: "system.traits.dr.value", mode: 2, value: String(type) });

/** "an Adult Red Dragon", "a Treant". */
function gbRareWho(creature) {
  const name = String(creature ?? "").trim();
  if (!name) return "a creature";
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}

/**
 * The damage type a creature's part carries: its breath, else its first
 * immunity, else its first resistance, by the signature's own rule
 * (gbCreatureSignature): never a physical type, and never poison on a type
 * immune to it for having no blood (an undead, a construct, an elemental).
 */
function gbRareElement(rare) {
  return gbRareElements(rare)[0] ?? "";
}

/** Every element the creature carries, in that order: breath, immunities, resistances. */
function gbRareElements(rare) {
  const physical = new Set(typeof GB_PHYSICAL_DAMAGE !== "undefined" ? GB_PHYSICAL_DAMAGE : ["bludgeoning", "piercing", "slashing"]);
  const bloodless = typeof GB_POISON_IS_ANATOMY !== "undefined" ? GB_POISON_IS_ANATOMY : new Set();
  const type = String(rare?.type ?? "").toLowerCase();
  const element = (k) => !physical.has(k) && !(k === "poison" && bloodless.has(type));
  return [...new Set([...(rare?.breath ? [String(rare.breath)] : []),
    ...[...(rare?.di ?? []), ...(rare?.dr ?? [])].map(String).filter(element)])];
}

/** Very rare and legendary built items have a second power. */
function gbRareStrong(rarity) {
  return rarity === "veryRare" || rarity === "legendary";
}

const GB_RARE_ABILITY = Object.freeze({ str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" });

/** A legendary heart's breath, as the dragon breathed it: a save activity. */
function gbRareBreathActivity(use) {
  const empty = { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "" };
  const t = use?.template;
  return {
    _id: "gbRareBreath0001", type: "save", name: "Breath",
    activation: { type: "action", value: 1, condition: "", override: false },
    consumption: { targets: [{ type: "itemUses", target: "", value: "1", scaling: { mode: "", formula: "" } }],
                   scaling: { allowed: false, max: "" }, spellSlot: true },
    damage: { onSave: "half", parts: (use?.parts ?? []).map(p => ({
      number: Number(p.number) || null, denomination: Number(p.denomination) || null, bonus: String(p.bonus ?? ""),
      types: [...(p.types ?? [])], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } })) },
    save: { ability: [String(use?.ability ?? "dex")], dc: { calculation: "", formula: String(Number(use?.dc) || 10) } },
    target: { template: t?.type && t?.size ? { ...empty, type: String(t.type), size: String(t.size), units: String(t.units ?? "ft") } : empty,
              affects: { count: "", type: "", choice: false, special: "" }, prompt: true, override: false }
  };
}

/** The breath in words, for the description. */
function gbRareBreathWords(use) {
  const t = use?.template;
  const area = t?.type && t?.size ? `a ${t.size}-foot ${t.type}` : "its breath";
  const harm = (use?.parts ?? []).map(p => `${p.number}d${p.denomination}${p.bonus ? ` + ${p.bonus}` : ""} ${(p.types ?? []).join(" and ")}`).join(" plus ");
  return `${area}, where each creature makes a DC ${Number(use?.dc) || 10} ${GB_RARE_ABILITY[use?.ability] ?? use?.ability} saving throw, taking ${harm} damage on a failure or half as much on a success`;
}

/**
 * The power a form takes from a snapshot: the Active Effect changes and the
 * words for the description.
 *
 * @param {string} form
 * @param {object} rare  the snapshot
 * @param {string} who   "an Adult Red Dragon"
 * @returns {{changes: object[], text: string, element?: string}}
 */
function gbRarePower(form, rare, who, strong = false) {
  const di = [...(rare?.di ?? [])].map(String);
  const dr = [...(rare?.dr ?? [])].map(String);
  switch (form) {
    case "amulet": {
      const type = gbRareElement(rare);
      const first = type
        ? { changes: [gbRareResist(type)], short: `resistance to ${type}`,
            text: `While you wear this amulet, made from the heart of ${who}, you have resistance to ${type} damage.` }
        : { changes: [{ key: "system.abilities.con.bonuses.save", mode: 2, value: "+1" }], short: "+1 to Constitution saves",
            text: `While you wear this amulet, made from the heart of ${who}, you gain a +1 bonus to Constitution saving throws.` };
      if (!strong) return first;
      // The second power: the creature's own breath, once per long rest; with
      // no breath, a second element to resist.
      if (rare?.breathUse) {
        return { ...first, activity: gbRareBreathActivity(rare.breathUse), short: `${first.short}, and its breath once per long rest`,
                 text: `${first.text} Once per long rest, you can use an action to breathe as it did: ${gbRareBreathWords(rare.breathUse)}.` };
      }
      const second = gbRareElements(rare)[1];
      return second
        ? { ...first, changes: [...first.changes, gbRareResist(second)], short: `resistance to ${type} and ${second}`,
            text: `${first.text.replace(/ damage\.$/, "")} and ${second} damage.` }
        : first;
    }
    case "lens": {
      const senses = rare?.senses ?? {};
      const sense = GB_RARE_SENSES.find(s => Number(senses[s]) > 0);
      if (!sense) {
        return { changes: [], short: "advantage on sight-based Perception",
                 text: `While you wear this lens, cut from the eye of ${who}, you have advantage on Wisdom (Perception) checks that rely on sight.` };
      }
      const range = Math.min(GB_RARE_REACH, Number(senses[sense]));
      const first = { changes: [{ key: gbSensePath(sense), mode: 4, value: String(range) }], short: `${sense} ${range} ft`,
               text: `While you wear this lens, cut from the eye of ${who}, you have ${sense} out to ${range} feet.` };
      const next = strong ? GB_RARE_SENSES.find(s => s !== sense && Number(senses[s]) > 0) : null;
      if (!next) return first;
      const reach = Math.min(GB_RARE_REACH, Number(senses[next]));
      return { changes: [...first.changes, { key: gbSensePath(next), mode: 4, value: String(reach) }],
               short: `${first.short} and ${next} ${reach} ft`,
               text: `While you wear this lens, cut from the eye of ${who}, you have ${sense} out to ${range} feet and ${next} out to ${reach} feet.` };
    }
    case "draught": {
      const str = Number(rare?.str) || 0;
      const physical = new Set(typeof GB_PHYSICAL_DAMAGE !== "undefined" ? GB_PHYSICAL_DAMAGE : ["bludgeoning", "piercing", "slashing"]);
      const resist = [...new Set([...dr, ...di])].filter(k => !physical.has(k));
      const changes = [
        ...(str > 0 ? [{ key: "system.abilities.str.value", mode: 4, value: String(str) }] : []),
        ...resist.map(gbRareResist)
      ];
      const parts = [
        ...(str > 0 ? [`your Strength score becomes ${str} if it is not already higher`] : []),
        ...(resist.length ? [`you have resistance to ${resist.join(" and ")} damage`] : [])
      ];
      const gains = [...(str > 0 ? [`Strength ${str}`] : []), ...(resist.length ? [`resistance to ${resist.join(" and ")}`] : [])];
      const hours = strong ? 8 : 1;
      const span = `${hours} hour${hours === 1 ? "" : "s"}`;
      return { changes, hours, short: gains.length ? `${gains.join(" and ")} for ${span}` : "no lasting effect", text: parts.length
        ? `When you drink this draught, brewed from the blood of ${who}, for ${span} ${parts.join(", and ")}.`
        : `A draught brewed from the blood of ${who}. Drinking it does nothing more than steady the nerves.` };
    }
    case "circlet": {
      if (Number(rare?.telepathy) > 0) {
        return { changes: [
          { key: "system.traits.languages.communication.telepathy.value", mode: 4, value: String(GB_RARE_REACH) },
          gbRareResist("psychic")], short: `telepathy ${GB_RARE_REACH} ft and resistance to psychic${strong ? ", and advantage against charm" : ""}`,
          text: `While you wear this circlet, made from the brain of ${who}, you can speak telepathically to any creature you can see within ${GB_RARE_REACH} feet, and you have resistance to psychic damage.${strong ? " You also have advantage on saving throws against being charmed." : ""}` };
      }
      return { changes: [], short: `advantage on Intelligence saves${strong ? " and against charm" : ""}`,
               text: `While you wear this circlet, made from the brain of ${who}, you have advantage on Intelligence saving throws${strong ? " and on saving throws against being charmed" : ""}.` };
    }
    case "oil": {
      const element = gbRareElement(rare) || GB_ESSENCE_BY_TYPE[String(rare?.type ?? "")] || "force";
      const dice = strong ? 2 : 1;
      return { changes: [], element, dice, short: `+${dice}d6 ${element} on a weapon for 1 minute`,
        text: `As an action, you can coat one weapon with this oil, distilled from the essence of ${who}. For 1 minute, the weapon deals an extra ${dice}d6 ${element} damage on a hit.` };
    }
    case "ring": {
      const type = String(rare?.type ?? "") === "construct" ? "poison" : (gbRareElement(rare) || "force");
      const first = { changes: [gbRareResist(type)], short: `resistance to ${type}`, text: `While you wear this ring, set with the core of ${who}, you have resistance to ${type} damage.` };
      if (!strong) return first;
      // A second element if it has one, else a little armour.
      const second = gbRareElements(rare).find(e => e !== type);
      return second
        ? { changes: [...first.changes, gbRareResist(second)], short: `resistance to ${type} and ${second}`,
            text: `While you wear this ring, set with the core of ${who}, you have resistance to ${type} and ${second} damage.` }
        : { changes: [...first.changes, { key: "system.attributes.ac.bonus", mode: 2, value: "+1" }], short: `resistance to ${type} and +1 AC`,
            text: `${first.text} You also gain a +1 bonus to Armor Class.` };
    }
    case "charm":
      return { changes: strong ? [gbRareResist("poison")] : [],
               short: `advantage on saves against being charmed or poisoned${strong ? ", and resistance to poison" : ""}`,
               text: `While you wear this charm, carved from the heartwood of ${who}, you have advantage on saving throws against being charmed or poisoned${strong ? ", and resistance to poison damage" : ""}.` };
    case "nucleus":
      return { changes: [gbRareResist("acid")], hours: strong ? 8 : 1, short: `resistance to acid for ${strong ? "8 hours" : "1 hour"}`,
               text: `When you drink this draught, made from the nucleus of ${who}, you have resistance to acid damage for ${strong ? "8 hours" : "1 hour"}.` };
    default:
      return null;
  }
}

/** One use of an item, as dnd5e 5.x stores it. */
function gbRareConsume() {
  return {
    targets: [{ type: "itemUses", target: "", value: "1", scaling: { mode: "", formula: "" } }],
    scaling: { allowed: false, max: "" }, spellSlot: true
  };
}

/** The activity a consumable is used by: drinking it, or coating a blade. */
function gbRareActivity(form, power, effectId) {
  const activation = { type: "action", value: 1, condition: "", override: false };
  const target = {
    template: { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "" },
    affects: { count: "", type: "", choice: false, special: "" }, prompt: true, override: false
  };
  if (form === "oil") {
    return {
      _id: GB_RARE_ACTIVITY_ID, type: "damage", name: "Coated weapon", activation, consumption: gbRareConsume(), target,
      damage: { critical: { allow: false, bonus: "" }, parts: [{
        number: power.dice ?? 1, denomination: 6, bonus: "", types: [power.element],
        custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } }] }
    };
  }
  return {
    _id: GB_RARE_ACTIVITY_ID, type: "utility", name: "Drink", activation, consumption: gbRareConsume(), target,
    effects: effectId ? [{ _id: effectId }] : [],
    roll: { formula: "", name: "", prompt: false, visible: false }
  };
}

/**
 * The item a built target makes, or null when it names no known form or has
 * no snapshot to build from.
 *
 * @param {object} target  from gbRecipeTarget, output "built"
 * @returns {object|null}  dnd5e item source data
 */
function gbBuiltItemData(target) {
  const kind = GB_RARE_ITEM_KINDS[target?.built];
  if (!kind || !target?.rare) return null;
  const power = gbRarePower(target.built, target.rare, gbRareWho(target.creature), gbRareStrong(target.rarity));
  if (!power) return null;

  const consumable = kind.type === "consumable";
  const effect = power.changes.length ? {
    _id: GB_RARE_EFFECT_ID, name: String(target.name ?? ""), img: kind.img,
    changes: power.changes, transfer: !consumable, disabled: false,
    duration: consumable ? { seconds: 3600 * (power.hours ?? 1) } : {}, description: ""
  } : null;

  return {
    name: String(target.name ?? ""),
    type: kind.type,
    img: kind.img,
    system: {
      description: { value: `<p>${power.text}</p>`, chat: "" },
      quantity: 1,
      weight: { value: consumable ? 0.5 : 0.1, units: "lb" },
      price: { value: Number(target.worthGp) || 0, denomination: "gp" },
      rarity: String(target.rarity ?? ""),
      identified: true,
      properties: ["mgc"],
      type: consumable ? { value: kind.sub, subtype: "" } : { value: kind.sub, baseItem: "" },
      ...(consumable
        ? { uses: { max: "1", spent: 0, recovery: [], autoDestroy: true },
            activities: { [GB_RARE_ACTIVITY_ID]: gbRareActivity(target.built, power, effect?._id) } }
        : { attunement: "required", attuned: false, equipped: false,
            // A legendary heart's breath: one use, back on a long rest.
            ...(power.activity ? { uses: { max: "1", spent: 0, recovery: [{ period: "lr", type: "recoverAll" }] },
                                   activities: { [power.activity._id]: power.activity } } : {}) })
    },
    effects: effect ? [effect] : []
  };
}

/**
 * What a built item will be, said short, for the Workbench row: its rarity,
 * whether it needs attunement, and its power in a few words.
 *
 * @param {object} target  from gbRecipeTarget, output "built"
 * @returns {{rarity: string, attune: boolean, power: string}|null}
 */
function gbBuiltSummary(target) {
  const kind = GB_RARE_ITEM_KINDS[target?.built];
  if (!kind || !target?.rare) return null;
  const power = gbRarePower(target.built, target.rare, gbRareWho(target.creature), gbRareStrong(target.rarity));
  return { rarity: String(target.rarity ?? ""), attune: !!kind.worn, power: power?.short ?? "" };
}

Object.assign(globalThis, { GB_RARE_ITEM_KINDS, GB_RARE_SENSES, GB_ESSENCE_BY_TYPE });

(globalThis.GB_RAN ??= new Set()).add("scripts/rare-items.js");
