/**
 * grand-bazaar | describe.js
 *
 * Reading an item's own description when its fields are silent.
 *
 * A 5e statblock opens with a line that says exactly what the rarity field
 * should have said: "Wondrous item, very rare (requires attunement)", "Weapon
 * (longsword), rare". Packs that never filled the rarity field very often still
 * carry that line, so the information is present and simply unread.
 *
 * Two rules keep this from doing damage:
 *
 *   1. It only ever runs on items whose rarity is ABSENT. An item the pack
 *      rated is never second-guessed.
 *   2. It only reads the OPENING of a description. A rarity word further down is
 *      almost always prose -- "rare among giants", "a common sight" -- and
 *      matching it would promote ordinary gear into treasure.
 *
 * That second rule is why this reads a window rather than the whole text, and
 * why spell descriptions (which is what most unrated entries in a magic-item
 * pack turn out to be) do not trip it.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How much of a description can carry the statblock line. */
const GB_DESC_WINDOW = 160;

/**
 * Rarity words, longest first so "very rare" is never read as "rare".
 * Artifact folds to legendary, as it does everywhere else in the module.
 */
const GB_DESC_RARITIES = [
  { re: /\bvery\s+rare\b/i, rarity: "veryRare" },
  { re: /\buncommon\b/i, rarity: "uncommon" },
  { re: /\blegendary\b/i, rarity: "legendary" },
  { re: /\bartifact\b/i, rarity: "legendary" },
  { re: /\brare\b/i, rarity: "rare" },
  { re: /\bcommon\b/i, rarity: "common" }
];

/**
 * The statblock line proper: a category, then a rarity. Matching this rather
 * than a bare rarity word is what separates data from prose.
 */
const GB_DESC_STATBLOCK = /\b(wondrous\s+item|weapon|armou?r|staff|wand|rod|ring|potion|scroll|ammunition)\b[^.]{0,60}?\b(very\s+rare|uncommon|legendary|artifact|rare|common)\b/i;

/** "worth 500 gp", "value: 1,200gp". */
const GB_DESC_PRICE = /\b(?:worth|valued\s+at|value[:\s]+|costs?)\s*([\d,]+)\s*(cp|sp|ep|gp|pp)\b/i;

/**
 * Strip markup to plain text.
 * @param {string} html
 * @returns {string}
 */
function gbPlainText(html) {
  return String(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    // A closing tag before punctuation leaves "item , rare"; harmless for
    // matching, but the text is also shown to a GM in the readiness readout.
    .replace(/\s+([,.;:)\]])/g, "$1")
    .trim();
}

/**
 * A rarity read out of a description, or null.
 *
 * @param {string} html
 * @param {object} [options]
 * @param {boolean} [options.strict=true]  require the statblock shape rather
 *   than a bare rarity word. Loose matching roughly doubles the yield and
 *   introduces false positives, so it is off unless asked for.
 * @returns {string|null}
 */
function gbRarityFromDescription(html, { strict = true } = {}) {
  const window = gbPlainText(html).slice(0, GB_DESC_WINDOW);
  if (!window) return null;

  const statblock = window.match(GB_DESC_STATBLOCK);
  if (statblock) {
    const word = statblock[2].toLowerCase().replace(/\s+/g, " ");
    return GB_DESC_RARITIES.find(r => r.re.test(word))?.rarity ?? null;
  }
  if (strict) return null;

  return GB_DESC_RARITIES.find(r => r.re.test(window))?.rarity ?? null;
}

/**
 * A price read out of a description, in gp, or null.
 * @param {string} html
 * @returns {number|null}
 */
function gbPriceFromDescription(html) {
  // "worth 500 cr" in an SW5E world as well (review, 0.139.1).
  const units = typeof gbPriceUnits === "function" ? gbPriceUnits() : { pattern: "cp|sp|ep|gp|pp", rate: {} };
  const re = new RegExp(GB_DESC_PRICE.source.replace("(cp|sp|ep|gp|pp)", `(${units.pattern})`), "i");
  const m = gbPlainText(html).slice(0, GB_DESC_WINDOW * 2).match(re);
  if (!m) return null;

  const value = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(value) || value <= 0) return null;

  const rate = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10, ...units.rate }[m[2].toLowerCase()] ?? 1;
  return Math.round(value * rate * 100) / 100;
}

Object.assign(globalThis, { GB_DESC_WINDOW, GB_DESC_RARITIES, GB_DESC_STATBLOCK, GB_DESC_PRICE });

(globalThis.GB_RAN ??= new Set()).add("scripts/describe.js");
