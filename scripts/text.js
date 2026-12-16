/**
 * grand-bazaar | text.js
 *
 * Name normalisation and string similarity, shared by three callers that must
 * agree: the catalogue (which computes normName once per item), the generator
 * (which resolves signature items by name), and the importer (which matches
 * whatever an LLM wrote against the same names).
 *
 * If these three disagreed about what "Thieves' Tools" folds to, signature items
 * would silently vanish and imports would silently miss. So it lives in one file
 * rather than being reimplemented per caller.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Fold a display name to a comparison key.
 *
 * Deliberately aggressive: LLM output and compendium names disagree about
 * apostrophes, parentheticals and plurals far more often than about words.
 *
 * @param {string} str
 * @returns {string}
 */
function gbNormalizeName(str) {
  let s = String(str ?? "").toLowerCase().trim();

  // Parenthetical content is KEPT, not dropped.
  //
  // Dropping it looks tidier and is actively dangerous: compendiums use
  // parentheses for meaningful distinctions, not annotations. The SRD ships both
  // "Potion of Healing" and "Potion of Healing (Greater)", and stripping the
  // aside collapsed them to one key, so an import asking for a 50 gp potion
  // silently resolved to the 500 gp one. That is the exact failure this module
  // promises not to have.
  //
  // Keeping the content means such a pair no longer matches exactly, so it goes
  // to the GM as a candidate list instead. A visible choice beats a silent
  // upgrade.
  s = s.replace(/[([{]/g, " ").replace(/[)\]}]/g, " ");

  // Apostrophes are removed rather than turned into spaces, so a possessive does
  // not split into a stray token: "Nolzur's" and "Nolzurs" must fold alike, and
  // via a space the first became "nolzur s" and the second "nolzur", which never
  // matched. Other punctuation becomes a space as usual.
  s = s.replace(/['’ʼ]/g, "");
  s = s.replace(/[^a-z0-9]+/g, " ").trim();

  // Singularisation, per word, following the actual English rule rather than a
  // blanket "es" strip. The blanket version folded "robes" to "rob" and "gloves"
  // to "glov", which invites collisions with unrelated items, and left "glasses"
  // as "glasse", which is not even self-consistent.
  //
  //   "-ies"                     -> "-y"     supplies  -> supply
  //   "-es" after s x z ch sh    -> ""       torches   -> torch, boxes -> box
  //   "-s" otherwise             -> ""       potions   -> potion, robes -> robe
  //
  // Both sides of a comparison run through this, so an imperfect stem is
  // harmless as long as it is deterministic. A stem that eats real letters is not.
  s = s.split(" ").map(word => {
    if (word.length > 3 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
    if (word.length > 3 && /(?:s|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2);
    if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
    return word;
  }).join(" ");

  return s.replace(/\s{2,}/g, " ").trim();
}

/**
 * Dice coefficient over character bigrams. Cheap, order-sensitive enough to
 * separate "Longsword" from "Shortsword", and bounded 0..1 so a threshold means
 * something stable across name lengths.
 *
 * @param {string} a  already normalised
 * @param {string} b  already normalised
 * @returns {number} 0..1
 */
function gbSimilarity(a, b) {
  const s1 = String(a ?? ""), s2 = String(b ?? "");
  if (!s1.length || !s2.length) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams = (s) => {
    const out = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      out.set(g, (out.get(g) ?? 0) + 1);
    }
    return out;
  };

  const b1 = bigrams(s1), b2 = bigrams(s2);
  let shared = 0, total = 0;
  for (const n of b1.values()) total += n;
  for (const n of b2.values()) total += n;
  for (const [g, n] of b1) if (b2.has(g)) shared += Math.min(n, b2.get(g));

  return (2 * shared) / total;
}

/**
 * Read a number written by a person, in whichever convention they use.
 *
 * "1,000" and "1.000" are both a thousand to somebody, and "1,5" and "1.5" are
 * both one and a half to somebody else. Guessing silently is how a shop ends up
 * holding one gold piece instead of a thousand, so this decides by an explicit
 * rule and says when the rule had to guess.
 *
 * The rule, in order:
 *
 *   Both separators present   the LAST one is the decimal, the other groups
 *                             thousands. Covers 1,234.56 and 1.234,56 alike.
 *   One kind, repeated        thousands. 1.234.567 is not a number with two
 *                             decimal points.
 *   One kind, 3 digits after  thousands. 1,000 and 1.000 are a thousand;
 *                             nobody writes 1.000 meaning one.
 *   One kind, otherwise       decimal. 1.5, 1,5, 0.25.
 *
 * Spaces between digit groups are thousands separators too, which is how much
 * of the world writes 1 000.
 *
 * @param {string|number} raw
 * @returns {{value: number, ambiguous: boolean, reading: string}|null}
 *          null when there is no number here at all
 */
function gbParseNumber(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;

  // A space is only a separator between digit groups, never anywhere else.
  const spaced = text.replace(/(\d) (?=\d{3}\b)/g, "$1");
  if (!/^\d[\d.,]*$/.test(spaced)) return null;

  const lastComma = spaced.lastIndexOf(",");
  const lastDot = spaced.lastIndexOf(".");
  const commas = (spaced.match(/,/g) ?? []).length;
  const dots = (spaced.match(/\./g) ?? []).length;

  let decimalAt = -1;
  let ambiguous = false;

  if (commas && dots) {
    // Whichever comes last is the decimal point; the other groups thousands.
    decimalAt = Math.max(lastComma, lastDot);
  } else if (commas + dots === 0) {
    decimalAt = -1;
  } else if (commas > 1 || dots > 1) {
    decimalAt = -1;                       // repeated: grouping, not a point
  } else {
    const at = commas ? lastComma : lastDot;
    const after = spaced.length - at - 1;
    const before = spaced.slice(0, at);
    // A thousands group never follows a bare zero: "0.005" is five thousandths,
    // not five. Nor does one follow more than three digits without another
    // separator, which the repeated-separator branch above has already caught.
    const groupable = /^[1-9]\d{0,2}$/.test(before);
    if (after === 3 && groupable) {
      decimalAt = -1;                     // 1,000 / 1.000 -> a thousand
      // A dot with three digits after it is the one case where a decimal
      // reading is conceivable, so it is worth telling the GM about.
      ambiguous = dots === 1;
    } else {
      decimalAt = at;                     // 1.5 / 1,5 / 0.25
    }
  }

  const digitsOnly = (str) => str.replace(/[.,]/g, "");
  const value = decimalAt === -1
    ? Number(digitsOnly(spaced))
    : Number(`${digitsOnly(spaced.slice(0, decimalAt))}.${digitsOnly(spaced.slice(decimalAt + 1))}`);

  if (!Number.isFinite(value)) return null;

  return {
    value,
    ambiguous,
    reading: ambiguous ? `read "${text}" as ${value.toLocaleString("en-US")}` : ""
  };
}

/**
 * Text made safe to write into HTML: & < > and ", the apostrophe left as
 * typed. The one escaper for the module's pure files. Pure.
 *
 * @param {*} text
 * @returns {string}
 */
function gbEscapeHtml(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * A sentence key and its values, with every text value made safe for HTML: for a line whose names (a hero's, an
 * item's, a shop's) go into a chat card or a dialog as markup. Numbers are left as they are. Pure.
 *
 * @param {{key: string, data?: object}} line
 * @returns {{key: string, data?: object}}
 */
function gbEscapeLine(line) {
  if (!line || typeof line !== "object" || !line.data) return line;
  const data = {};
  for (const [k, v] of Object.entries(line.data)) data[k] = typeof v === "string" ? gbEscapeHtml(v) : v;
  return { ...line, data };
}

/**
 * Words as English lists them: "a", "a and b", "a, b and c" (or "a, b or c"
 * for a disjunction), with no Oxford comma. Pure.
 *
 * @param {Iterable<*>} words
 * @param {"conjunction"|"disjunction"} [type]
 * @returns {string}
 */
function gbListWords(words, type = "conjunction") {
  return new Intl.ListFormat("en-GB", { type }).format([...(words ?? [])].map(String));
}

/** A count in words up to twelve ("no", "one" ... "twelve"), then in figures. Pure. */
function gbCountWord(n) {
  const count = Math.max(0, Math.round(Number(n) || 0));
  return ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"][count] ?? String(count);
}

globalThis.GrandBazaar ??= {};

(globalThis.GB_RAN ??= new Set()).add("scripts/text.js");
