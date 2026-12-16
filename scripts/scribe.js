/**
 * grand-bazaar | scribe.js
 *
 * A caster writing their own spells onto scrolls, at the Workbench, by hand.
 * docs/superpowers/specs/2026-10-04-scroll-scribing-design.md
 *
 * The owner's rulings (2026-10-04): the days and gold are the rules the world
 * runs (the 2024 PHB's table in a modern world, Xanathar's in a legacy one);
 * any caster who has the spell; a great scroll (6th level and up) needs a rare
 * part's ink, from a creature at least as strong as the spell, and below that
 * the ink is optional and halves the days and the gold.
 *
 * What is here is what can be decided without Foundry. The scroll itself is
 * dnd5e's, built in scribe-ui.js.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Each level's [days, gp], cantrip first. Modern: the 2024 PHB's Spell Scroll
 * Costs. Legacy: Xanathar's, its workweeks counted as five days (1, 2, 4,
 * 8, 16, 32 and 48 of them from 3rd level).
 */
const GB_SCRIBE_TABLES = Object.freeze({
  modern: Object.freeze([[1, 15], [1, 25], [3, 100], [5, 150], [10, 1000], [25, 1500], [40, 10000], [50, 12500], [60, 15000], [120, 50000]]
    .map(r => Object.freeze(r))),
  legacy: Object.freeze([[1, 15], [1, 25], [3, 250], [5, 500], [10, 2500], [20, 5000], [40, 15000], [80, 25000], [160, 50000], [240, 250000]]
    .map(r => Object.freeze(r)))
});

/** The level from which a scroll needs a rare part's ink. */
const GB_SCRIBE_INK_LEVEL = 6;

/**
 * What a scroll of this level takes: by the world's rules, halved with ink
 * below a great scroll (the days rounded up, never under one).
 *
 * @param {number} level
 * @param {string} ruleset  "legacy", else modern
 * @param {{ink?: boolean}} [opts]
 * @returns {{days: number, gp: number, needsInk: boolean}}
 */
function gbScribeCost(level, ruleset, { ink = false } = {}) {
  const n = Math.min(9, Math.max(0, Math.floor(Number(level) || 0)));
  const [days, gp] = GB_SCRIBE_TABLES[ruleset === "legacy" ? "legacy" : "modern"][n];
  const needsInk = n >= GB_SCRIBE_INK_LEVEL;
  if (ink && !needsInk) return { days: Math.max(1, Math.ceil(days / 2)), gp: gp / 2, needsInk };
  return { days, gp, needsInk };
}

/**
 * The Arcana DC to write a scroll at once (not gbScribeDC, the scroll's own save DC), with crafting time off (the
 * owner's ruling, 2026-10-13): 10 + its level up to 3rd, 12 + its level from
 * 4th. A cantrip is 10. Pure.
 *
 * @param {number} level
 * @returns {number}
 */
function gbScribeArcanaDc(level) {
  const n = Math.min(9, Math.max(0, Math.floor(Number(level) || 0)));
  return n <= 3 ? 10 + n : 12 + n;
}

/**
 * A spell of the caster's own: on their sheet, and not one dnd5e is lending
 * them for a scroll's or a magic item's cast activity (it flags those
 * cachedFor). Preparation does not matter.
 *
 * @param {object} item  an item or its data
 * @returns {boolean}
 */
function gbIsOwnSpell(item) {
  return String(item?.type ?? "") === "spell" && !item?.flags?.dnd5e?.cachedFor;
}

/**
 * The caster's own spells, cantrips first, then by level and name.
 *
 * @param {Iterable<object>} items
 * @returns {Array<{id: string, name: string, level: number}>}
 */
function gbScribeSpells(items) {
  return [...(items ?? [])].filter(gbIsOwnSpell)
    .map(i => ({ id: String(i.id ?? ""), name: String(i.name ?? ""), level: gbSpellLevel(i) }))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

/**
 * How strong an ink a part makes: its creature's challenge, or null when it
 * makes none. Only a rare part carrying its creature's snapshot (a damaged one
 * has none), not spoiled, and not past its spoil time though the sweep has
 * not yet marked it.
 *
 * @param {object|null} harvest  the part's harvest flag
 * @param {{now?: number|null, spoilDays?: number}} [opts]
 * @returns {number|null}
 */
function gbInkStrength(harvest, { now = null, spoilDays = 0 } = {}) {
  if (!harvest?.rare || harvest.damaged || harvest.spoiled) return null;
  if (now !== null && now !== undefined && Number(spoilDays) > 0 && typeof gbSpoilsAt === "function") {
    const at = gbSpoilsAt(harvest, Number(spoilDays));
    if (at !== null && at <= Number(now)) return null;
  }
  return Math.max(0, Number(harvest.rare.cr ?? harvest.cr) || 0);
}

/**
 * Whether a part's ink can carry a spell of this level: its creature at least
 * as strong as the level; a cantrip takes any.
 *
 * @param {object|null} harvest
 * @param {number} level
 * @param {object} [opts]  as gbInkStrength
 * @returns {boolean}
 */
function gbInkFits(harvest, level, opts = {}) {
  const strength = gbInkStrength(harvest, opts);
  return strength !== null && (Number(level) <= 0 || strength >= Number(level));
}

/** A part's harvest flag, from its data or its document. */
function gbScribeHarvestOf(item) {
  return item?.flags?.["grand-bazaar"]?.harvest ?? item?.getFlag?.("grand-bazaar", "harvest") ?? null;
}

/**
 * The inks in a bag for a spell of this level, by name.
 *
 * @param {Iterable<object>} items
 * @param {number} level
 * @param {object} [opts]  as gbInkStrength
 * @returns {Array<{id: string, name: string, cr: number, qty: number}>}
 */
function gbScribeInks(items, level, opts = {}) {
  const out = [];
  for (const item of items ?? []) {
    const harvest = gbScribeHarvestOf(item);
    // A stack counted at zero, left on a sheet, is no ink at all.
    const qty = Number(item.system?.quantity ?? 1);
    if (!(qty >= 1) || !gbInkFits(harvest, level, opts)) continue;
    out.push({ id: String(item.id ?? ""), name: String(item.name ?? ""), cr: gbInkStrength(harvest, opts), qty });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

Object.assign(globalThis, { GB_SCRIBE_TABLES, GB_SCRIBE_INK_LEVEL });

(globalThis.GB_RAN ??= new Set()).add("scripts/scribe.js");
