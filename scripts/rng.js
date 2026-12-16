/**
 * grand-bazaar | rng.js
 *
 * Seeded randomness for shop generation.
 *
 * Determinism is a product requirement: a seed is what lets a GM regenerate the
 * same shop during prep, and re-roll deliberately rather than by accident. So
 * generation never touches Math.random and never touches Foundry's Roll class,
 * which is both async and unseeded.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * FNV-1a over the seed string. Any string is a valid seed, including one a GM
 * typed, so this has to cope with arbitrary text rather than just numbers.
 * @param {string} str
 * @returns {number} a 32-bit unsigned integer
 */
function gbHashSeed(str) {
  let h = 0x811c9dc5;
  const s = String(str ?? "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // A blank seed would otherwise always hash to the same constant, which is fine
  // but makes "" and "\0" collide in a way that reads as a bug from outside.
  return (h >>> 0) || 0x9e3779b9;
}

/**
 * Mulberry32. Small, fast, and good enough for stock selection; this is not
 * cryptography and does not pretend to be.
 * @param {number} seed  32-bit unsigned
 * @returns {function(): number} generator over [0, 1)
 */
function gbMulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A seeded generator with the few conveniences the generator needs.
 * @param {string} seedString
 * @returns {{next: function(): number, int: function(number, number): number,
 *            pick: function(Array): *, dice: function(string): number}}
 */
function gbMakeRng(seedString) {
  const next = gbMulberry32(gbHashSeed(seedString));
  const rng = {
    next,
    /** Inclusive on both ends, which is what dice-shaped code expects. */
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (list) => (list && list.length ? list[Math.floor(next() * list.length)] : null),
    dice: (formula) => gbRollDice(rng, formula)
  };
  return rng;
}

/**
 * Weighted selection without replacement is the generator's core primitive, so
 * the zero-weight case matters: a rarity the tier forbids has weight 0 and must
 * be unreachable, not merely unlikely.
 * @param {{next: function(): number}} rng
 * @param {Array} items
 * @param {function(*): number} weightFn
 * @returns {*|null} null when the pool is empty or every weight is zero
 */
function gbWeightedPick(rng, items, weightFn) {
  if (!items || !items.length) return null;
  let total = 0;
  for (const item of items) {
    const w = weightFn(item);
    if (w > 0) total += w;
  }
  if (total <= 0) return null;

  let roll = rng.next() * total;
  for (const item of items) {
    const w = weightFn(item);
    if (w <= 0) continue;
    roll -= w;
    if (roll < 0) return item;
  }
  // Floating point can leave a hair of the total unconsumed; fall back to the
  // last positively-weighted entry rather than returning null and reading as
  // "empty pool" to the caller.
  for (let i = items.length - 1; i >= 0; i--) if (weightFn(items[i]) > 0) return items[i];
  return null;
}

/**
 * `NdM+K`, or a bare integer. Quantities in themes are written as dice because
 * that is how a GM thinks about a stack of potions.
 * @param {{next: function(): number}} rng
 * @param {string|number} formula
 * @returns {number}
 */
function gbRollDice(rng, formula) {
  if (typeof formula === "number") return Math.max(0, Math.floor(formula));
  const text = String(formula ?? "").trim();
  const flat = text.match(/^(\d+)$/);
  if (flat) return Number(flat[1]);

  const m = text.match(/^(\d*)d(\d+)\s*([+-]\s*\d+)?$/i);
  if (!m) return 1;
  const count = m[1] === "" ? 1 : Number(m[1]);
  const faces = Number(m[2]);
  const bonus = m[3] ? Number(m[3].replace(/\s+/g, "")) : 0;

  let total = bonus;
  for (let i = 0; i < count; i++) total += 1 + Math.floor(rng.next() * faces);
  return Math.max(0, total);
}

(globalThis.GB_RAN ??= new Set()).add("scripts/rng.js");
