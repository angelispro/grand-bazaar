/**
 * grand-bazaar | signature.js
 *
 * What a creature's parts carry, read off the creature.
 *
 * A dragon's hide should make something a wolf's hide cannot, and the
 * statblock already says which dragon it was. Nothing here is a table of
 * monster names: it is a reading of the traits dnd5e records anyway, so a
 * homebrew dragon works the day it is written.
 *
 * Measured across all 716 NPCs in dnd5e.monsters and dnd5e.actors24 before a
 * line of it was designed, and the measurement changed the design twice.
 *
 * Read raw, 288 of the 592 harvestable creatures carry one of the four trait
 * lists, which sounds like half and is not. The commonest entry by a distance
 * is poison at 140, and nearly all of it is undead, constructs, oozes and
 * elementals being immune to poison because they do not breathe. The next
 * three are bludgeoning, piercing and slashing at roughly 67 each, which is
 * the nonmagical-weapon boilerplate every resistant thing carries. Neither
 * says anything about what the creature is made of.
 *
 * Strip both and the real figure is 156 creatures with exactly one element,
 * 86 with several, and 350 with none at all. That last number is the one that
 * matters: no beast in either pack has a damage trait, not one of 179, so a
 * design that assumed a signature would work on the dragon and fall over on
 * the first wolf. Parts tier instead, and most parts are ordinary.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Damage types that describe how you were hit rather than what hit you.
 *
 * The shell passes the system's own list, read from CONFIG.DND5E.damageTypes
 * where each carries isPhysical. This default exists so the function is
 * testable with no Foundry present, and the two agree today.
 */
const GB_PHYSICAL_DAMAGE = Object.freeze(["bludgeoning", "piercing", "slashing"]);

/**
 * Creature types whose poison immunity is a fact about their bodies.
 *
 * A green dragon is immune to poison because it breathes the stuff, and its
 * parts carry that. A skeleton is immune because it has no blood, and its
 * bones carry nothing. Same field, opposite meanings, and the creature type
 * is what tells them apart.
 */
const GB_POISON_IS_ANATOMY = Object.freeze(new Set(
  ["undead", "construct", "ooze", "elemental", "fiend", "celestial", "plant"]));

/**
 * Read a list that may be an Array, a Set, or absent.
 *
 * dnd5e stores these as a Set on a live actor and as an array in pack JSON.
 * Every number behind this file was measured from pack JSON, so taking only
 * arrays would have passed every test and thrown in the game.
 *
 * @param {Array|Set|undefined} value
 * @returns {string[]}
 */
function gbTraitList(value) {
  if (!value) return [];
  // A string is iterable, and spreading one gives its characters: di: "fire"
  // became ["f","i","r","e"] and matched nothing. No caller passes a scalar
  // today, and spec 2's journal reader is the one that plausibly will.
  if (typeof value === "string") return [];
  const list = Array.isArray(value) ? value : (typeof value[Symbol.iterator] === "function" ? [...value] : []);
  return list.map(v => String(v ?? "").trim().toLowerCase()).filter(Boolean);
}

/**
 * What this creature's parts carry.
 *
 * @param {object} creature
 * @param {string} creature.type   dnd5e creature type
 * @param {Array|Set} creature.di  damage immunities
 * @param {Array|Set} creature.dr  damage resistances
 * @param {Array|Set} creature.ci  condition immunities
 * @param {object} [options]
 * @param {string[]} [options.physical]  damage types that are physical
 * @returns {{elements: string[], conditions: string[], tier: string}}
 */
function gbCreatureSignature(creature, options) {
  const physical = new Set(
    gbTraitList(options?.physical ?? GB_PHYSICAL_DAMAGE));

  // Absent is not the same as empty, and the difference is the whole of what
  // spec 2 will fill in. A creature with di: [] genuinely has none; a creature
  // with no di field at all is one nobody has described yet.
  const described = creature != null &&
    ("di" in creature || "dr" in creature || "ci" in creature);
  if (!described) return { elements: [], conditions: [], tier: "unknown" };

  const type = String(creature?.type ?? "").trim().toLowerCase();
  const raw = new Set([...gbTraitList(creature.di), ...gbTraitList(creature.dr)]);

  const elements = [...raw]
    .filter(k => !physical.has(k))
    .filter(k => !(k === "poison" && GB_POISON_IS_ANATOMY.has(type)))
    // Sorted so a multi-element creature is stable and two of the same
    // creature produce byte-identical flags.
    .sort();

  const conditions = gbTraitList(creature.ci).sort();

  return {
    elements,
    conditions,
    tier: elements.length ? "signature" : "mundane"
  };
}

/**
 * A signature written as one comparable string.
 *
 * @param {object} [harvest]  a part's harvest flag, or any {tier, elements}
 * @returns {string}
 */
function gbSignatureKey(harvest) {
  const tier = String(harvest?.tier ?? "").trim().toLowerCase();
  // Sorted, although gbCreatureSignature already sorts, because this is what
  // makes two stacks the same stack and it must not depend on that.
  const elements = gbTraitList(harvest?.elements).sort().join("+");
  return `${tier}|${elements}`;
}

/**
 * What makes two harvested stacks the same stack.
 *
 * The name alone is not enough, and the gap is common rather than an edge.
 * Parts were once named for the last word of a creature's name, with an
 * element in front only when there was exactly one, so a Hill Giant (mundane)
 * and a Storm Giant (cold, lightning, thunder) both yielded "Giant Hide". They
 * are named for the creature now (gbCreatureKind), but a GM's own harvest
 * lines and two tokens both named "Giant" can still share a name. Grouped by name, they merged into one stack carrying
 * whichever flag happened to come first, and the consume path then took
 * whichever item came first in the bag. A player could craft
 * lightning-resistant armour out of hill giant hide, or lose a storm giant's
 * signature entirely. 86 of the 592 harvestable creatures carry several
 * elements.
 *
 * The creature is deliberately NOT part of the key. Two creatures whose parts
 * share a name and a signature yield genuinely interchangeable parts, and four
 * hides in two stacks must still be four hides.
 *
 * @param {object} entry  {name, harvest}, as gbHarvestedComponents returns
 * @returns {string}
 */
function gbPartStackKey(entry) {
  return `${String(entry?.name ?? "")}|${gbSignatureKey(entry?.harvest)}`;
}

/**
 * Whether a harvest flag is the one a material asked for.
 *
 * A material with no signature on it matches anything of the right name, which
 * is what every upgrade component is: a ruby has no tier and no elements.
 *
 * @param {object} [wanted]  {tier, elements}, or nothing
 * @param {object} [held]    the item's own harvest flag
 * @returns {boolean}
 */
function gbSignatureMatches(wanted, held) {
  if (!wanted) return true;
  return gbSignatureKey(wanted) === gbSignatureKey(held);
}

Object.assign(globalThis, { GB_PHYSICAL_DAMAGE, GB_POISON_IS_ANATOMY });

(globalThis.GB_RAN ??= new Set()).add("scripts/signature.js");
