/**
 * grand-bazaar | automation.js
 *
 * Items that arrive undecided, inert, or priced as though they were made of
 * nothing.
 *
 * Measured against a live catalogue of 1,033 items:
 *
 *   - 79 of 691 magic items have no activity, no effect and no enhancement
 *     bonus. They do nothing when equipped or used, and nothing installed
 *     automates them: Chris's Premades, Gambit's, MISC and Tasha's were all
 *     checked and carry no twin for the worst of them.
 *   - Armor of Resistance never says what it resists. That is not a gap in the
 *     data, it is the book handing the choice to the GM -- and the book ships
 *     the table to roll on, so the choice can be made and written down rather
 *     than left open forever.
 *   - Every material armour is priced at a flat 400 gp, the uncommon band. A
 *     Mithral Plate Armor costs 400 gp while the plain Plate Armor it is made
 *     of costs 1,500: the magic version undercuts the mundane one by a thousand
 *     gold, and a mithral chain shirt costs the same as mithral plate.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * The ten types on the book's own Armor of Resistance table, in its order.
 *
 * Read from `Compendium.dnd5e.tables.RollTable.VRqG3F72ebgNHyVR` in a live
 * world. Kept here as data rather than rolled from the table at runtime so the
 * pure core stays pure and a world without the tables pack still works. Lower
 * case, because that is how CONFIG.DND5E.damageTypes is keyed and an effect
 * written as "Fire" resists nothing while validating cleanly.
 */
const GB_RESISTANCE_TYPES = Object.freeze([
  "acid", "cold", "fire", "force", "lightning",
  "necrotic", "poison", "psychic", "radiant", "thunder"
]);

/**
 * Materials an item can be made of, and what the making multiplies the cost by.
 *
 * A multiple of the base rather than a flat premium, so the rule scales with
 * what is being made: mithral plate should cost far more than a mithral chain
 * shirt, because plate costs far more than a chain shirt. The SRD's flat
 * uncommon band did the opposite and priced them identically.
 *
 * Nothing here is type-specific. The material is read off the front of the
 * name, so an Adamantine Greatsword prices the same way an Adamantine Plate
 * does. Measured on a live catalogue there are no material weapons to act on
 * -- zero of 312, by name or by the `ada` property -- but a world folder or
 * another module can add one, and it will be priced without a change here.
 */
const GB_MATERIALS = Object.freeze({
  mithral: { label: "Mithral", multiplier: 2 },
  adamantine: { label: "Adamantine", multiplier: 3 }
});

/**
 * The bottom of each rarity band, in gp.
 *
 * The DMG prices magic items in bands: common 50-100, uncommon 101-500, rare
 * 501-5,000, very rare 5,001-50,000, legendary 50,001 and up. These are the
 * bottoms of those, used as a floor so nothing the module re-prices can end up
 * cheaper than the cheapest thing of its kind.
 *
 * Distinct from GB_RARITY_FALLBACK_GP in themes.js, which holds the MIDPOINTS
 * and answers a different question: what a magic item with no price at all
 * should cost. A midpoint used as a floor would quietly raise most of the
 * table rather than catching the outliers.
 *
 * Mundane gear is absent on purpose. It has no band, and a floor would lift a
 * 2 gp jug to 50.
 */
const GB_RARITY_FLOOR_GP = Object.freeze({
  common: 50,
  uncommon: 101,
  rare: 501,
  veryRare: 5001,
  legendary: 50001
});

/**
 * The least a thing of this rarity should cost.
 * @param {string} rarity
 * @returns {number} 0 when there is no band, which floors nothing
 */
function gbBandFloor(rarity) {
  return GB_RARITY_FLOOR_GP[String(rarity ?? "")] ?? 0;
}

/**
 * Properties the system reads by itself, without an activity or an effect.
 *
 * These are how dnd5e models a weapon or armour whose magic is what it is made
 * of: `ada` turns a critical hit against the wearer into a normal one, `sil`
 * beats silver-vulnerable resistance. An item carrying one has a hook for the
 * system and its modules to act on, which is the opposite of doing nothing.
 *
 * `mgc` is deliberately absent. Every magic item in the game has it, so
 * counting it would mean nothing was ever reported.
 */
const GB_MECHANICAL_PROPERTIES = Object.freeze(["ada", "sil"]);

/**
 * Whether a stocked item does nothing at all.
 *
 * Mundane gear is never inert: a torch has no activities because a torch is a
 * torch. Reporting those would bury the real findings under three hundred
 * lines of rope and rations.
 *
 * Nor is an item whose magic lives in its stats. Measured against a live world
 * that reported seventeen: six of them were mithral and adamantine armour, and
 * both are modelled and working. Mithral's whole rule is the ABSENCE of two
 * fields -- the plain plate beside it carries `stealthDisadvantage` and a
 * strength of 15, the mithral plate carries neither -- so it can never have an
 * activity to find. Adamantine carries `ada`. Telling a GM that six working
 * items "will do nothing when equipped" sent them chasing nothing, and buried
 * the eleven rings and homebrew pieces that really are dead.
 *
 * @param {object} item
 * @param {string} item.rarity
 * @param {number} item.activities
 * @param {number} item.effects
 * @param {number} item.bonus
 * @param {string} [item.name]        read for the material it is made of
 * @param {string[]} [item.properties]
 * @param {object} [materials]        the built-ins plus whatever the campaign added
 * @returns {boolean}
 */
function gbIsInert(item, materials = GB_MATERIALS) {
  const rarity = String(item?.rarity ?? "");
  if (!rarity || rarity === "common") return false;

  // Made of something. The material is the magic, and this module prices it
  // as such: an item that is only ever going to be mithral has nothing to add.
  if (gbMaterialOf(item?.name, materials)) return false;

  const properties = Array.from(item?.properties ?? []);
  if (properties.some(p => GB_MECHANICAL_PROPERTIES.includes(p))) return false;

  return !(Number(item?.activities) || Number(item?.effects) || Number(item?.bonus));
}

/**
 * Which kind of open question this item's name poses, if any.
 *
 * Only Armor of Resistance for now, and only when it has not already been
 * decided: a restock must not re-roll the type and turn the party's fire
 * resistance into cold resistance between visits.
 *
 * @param {string} name
 * @returns {string|null}
 */
function gbUndecided(name) {
  return /\barmor of resistance\b/i.test(String(name ?? "")) ? "resistance" : null;
}

/**
 * The damage type this particular armour resists.
 *
 * Seeded on the item's own name and the shop's seed, so the same armour in the
 * same shop always resists the same thing and a rebuild reproduces the world.
 *
 * @param {string} name
 * @param {string} seed
 * @returns {string} one of GB_RESISTANCE_TYPES
 */
function gbDecideResistance(name, seed) {
  return GB_RESISTANCE_TYPES[
    gbMakeRng(`resist:${seed}:${name}`).int(0, GB_RESISTANCE_TYPES.length - 1)];
}

/**
 * The name with the decision in it, so nobody has to open the sheet to find out.
 *
 * @param {string} name
 * @param {string} type
 * @returns {string}
 */
function gbDecidedName(name, type) {
  const word = String(type ?? "");
  const shown = word.charAt(0).toUpperCase() + word.slice(1);
  return String(name ?? "").replace(/\bArmor of Resistance\b/i, `Armor of ${shown} Resistance`);
}

/**
 * The effect that makes the armour actually resist something.
 *
 * `system.traits.dr.value` is a Set of damage-type keys, so the mode is ADD
 * rather than OVERRIDE: an OVERRIDE would wipe every other resistance the
 * wearer has. `transfer` puts it on the wearer rather than leaving it sitting
 * on the item doing nothing.
 *
 * @param {string} type
 * @param {string} itemName
 * @returns {object} ActiveEffect source data
 */
function gbResistanceEffect(type, itemName) {
  const key = String(type ?? "").toLowerCase();

  return {
    name: `${itemName}`,
    img: "icons/magic/defensive/shield-barrier-glowing-blue.webp",
    changes: [{ key: "system.traits.dr.value", mode: 2, value: key, priority: 20 }],
    disabled: false,
    transfer: true,
    flags: { [GB_ID]: { decided: { kind: "resistance", type: key } } }
  };
}

/**
 * The material an item is made of, read off the front of its name.
 *
 * Matched on the material's whole LABEL rather than the first word, because a
 * campaign's own material may be called "Star Iron" and reading one word gave
 * "star", which is nothing. Longest label first, so "Star Iron" beats "Iron"
 * where a world has both, and the match must end on a word boundary so "Iron"
 * cannot claim an Ironwood Shield.
 *
 * @param {string} name
 * @param {object} [materials]
 * @returns {string|null} the material's key
 */
function gbMaterialOf(name, materials = GB_MATERIALS) {
  const subject = String(name ?? "").trim().toLowerCase();
  if (!subject) return null;

  let bestKey = null;
  let bestLength = 0;
  for (const [key, material] of Object.entries(materials ?? {})) {
    const label = String(material?.label ?? key).trim().toLowerCase();
    if (!label) continue;
    // The boundary matters: "iron" must not match "ironwood shield".
    if (subject !== label && !subject.startsWith(`${label} `)) continue;
    if (label.length > bestLength) { bestKey = key; bestLength = label.length; }
  }
  return bestKey;
}

/**
 * The item this one is a version of: the name with the material taken off.
 *
 * The whole label comes off, however many words it is. Stripping one word left
 * "Iron Longsword" as the base of a Star Iron Longsword, which is not an item.
 *
 * @param {string} name
 * @param {object} [materials]
 * @returns {string}
 */
function gbBaseItemName(name, materials = GB_MATERIALS) {
  const raw = String(name ?? "").trim();
  const key = gbMaterialOf(raw, materials);
  if (!key) return raw;

  const label = String(materials?.[key]?.label ?? key);
  return raw.slice(label.length).trim();
}

/**
 * Re-price the material items in a catalogue as a multiple of their base.
 *
 * Idempotent, because the catalogue is rebuilt on every cache miss and a
 * multiplier applied each pass would compound on every reload. The price is
 * written from the base rather than scaled in place, so the result depends only
 * on the base and the multiplier and running it twice gives the same answer.
 *
 * An item whose base is not in the catalogue keeps the price it came with,
 * rather than being priced from a base of nothing and ending up free.
 *
 * @param {object[]} entries
 * @param {object} [materials]  the built-ins plus whatever the campaign added
 * @returns {object[]} a new array; the input is not mutated
 */
function gbMaterialPrices(entries, materials = GB_MATERIALS) {
  const rows = entries ?? [];
  const byName = new Map();
  for (const e of rows) {
    const key = gbNormalizeName(e?.name ?? "");
    // First wins, so a duplicate from a second pack cannot move the base price.
    if (key && !byName.has(key)) byName.set(key, e);
  }

  return rows.map(entry => {
    const material = gbMaterialOf(entry?.name, materials);
    if (!material) return entry;

    const base = byName.get(gbNormalizeName(gbBaseItemName(entry.name, materials)));
    const basePrice = Number(base?.priceGp) || 0;
    if (!basePrice) return entry;

    // The multiplier may only ever RAISE the price, never undercut what the
    // item already costs. Three things are in play and the dearest wins:
    //
    //   the multiple of the base   scales with what is being made
    //   the price it came in with  the curated table where it has a row, and
    //                              its rows for mithral and adamantine armour
    //                              are 800 and 900 flat
    //   the band floor             nothing magic below the bottom of its band
    //
    // Measured, this matters in both directions. Mithral Plate takes the
    // multiple, 3,000, because the table's flat 800 ignores that plate costs
    // thirty times a chain shirt. Mithral Chain Shirt keeps the table's 800,
    // because 2x a 50 gp shirt is 100 and undercutting the published price was
    // never the point of scaling.
    const scaled = basePrice * (materials[material]?.multiplier ?? 1);
    const current = Number(entry?.priceGp) || 0;
    return { ...entry, priceGp: Math.max(scaled, current, gbBandFloor(entry.rarity)) };
  });
}

/**
 * Which material goods on a shelf are priced below what the rule says.
 *
 * The rule reached the catalogue in v0.29.0, and the catalogue prices every
 * shop stocked from then on. It never reached shops that were already standing.
 * Measured in a live campaign fifteen versions later: Runar's Anvil was selling
 * a Mithral Plate Armor for 800 gp off the same shelf as the plain Plate Armor
 * it is made of, at 1,500. The magic version was cheaper than the mundane one,
 * which is the exact bug this file's tests open by describing.
 *
 * Reported rather than repaired on sight, because a price is a thing a GM may
 * have set on purpose and silently tripling one would be worse than leaving it.
 *
 * The rows carry their own base table, so the caller decides how wide a net to
 * cast. One shelf is not wide enough: measured, Runar's Anvil sells an
 * Adamantine Breastplate and the plain Breastplate it is made of is four
 * settlements away on another shop's counter, so a shelf-at-a-time pass found the
 * mithral plate and walked straight past the adamantine. Pass every shop's
 * goods at once. gbMaterialPrices still leaves alone anything whose base is
 * nowhere in the set, rather than pricing it from nothing and making it free.
 *
 * The index comes back with each row because names are not keys: two shops can
 * both sell a Mithral Plate Armor, and matching the result back by name would
 * reprice one of them twice and the other not at all.
 *
 * @param {object[]} entries  rows of {name, priceGp, rarity}
 * @param {object} [materials]
 * @returns {Array<{index: number, name: string, was: number, should: number}>} only what would move
 */
function gbMaterialRepricing(entries, materials = GB_MATERIALS) {
  const rows = entries ?? [];
  const priced = gbMaterialPrices(rows, materials);

  const moved = [];
  for (let i = 0; i < rows.length; i++) {
    const was = Number(rows[i]?.priceGp) || 0;
    const should = Number(priced[i]?.priceGp) || 0;
    // Only ever upward. gbMaterialPrices takes a maximum, so a fall would mean
    // the arithmetic changed underneath us rather than that the shelf is wrong.
    if (should > was) moved.push({ index: i, name: String(rows[i]?.name ?? ""), was, should });
  }
  return moved;
}

/**
 * What a commissioned item is worth once the work is done.
 *
 * A graft replaces the item's whole system block with the source's, which
 * carries the source's own price: a Spear commissioned into an Ironwood Spear
 * came back still worth the 1 gp of the spear it was made from, while the GM
 * had just been quoted 101 for it. The enhancement branch had always written
 * the quoted price; this is the same rule for the other branch.
 *
 * The dearest of three wins, for the same reason gbMaterialPrices takes a
 * maximum: the quote is what the shop said, the source price is what the thing
 * is worth elsewhere, and the band floor is what nothing of that rarity may
 * fall below.
 *
 * @param {object} args
 * @param {number} [args.quotedGp]  the price the commission was quoted at
 * @param {number} [args.sourceGp]  the price the source document carries
 * @param {string} [args.rarity]    the rarity it ends up at
 * @returns {number}
 */
function gbCommissionedPrice({ quotedGp = 0, sourceGp = 0, rarity = "" } = {}) {
  const quoted = Number(quotedGp);
  const source = Number(sourceGp);
  return Math.max(
    Number.isFinite(quoted) ? quoted : 0,
    Number.isFinite(source) ? source : 0,
    gbBandFloor(rarity)
  );
}

Object.assign(globalThis, {
  GB_RESISTANCE_TYPES, GB_MATERIALS, GB_RARITY_FLOOR_GP, GB_MECHANICAL_PROPERTIES
});

(globalThis.GB_RAN ??= new Set()).add("scripts/automation.js");
