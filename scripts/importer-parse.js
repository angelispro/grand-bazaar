/**
 * grand-bazaar | importer-parse.js
 *
 * Turns whatever an LLM wrote into structured lines.
 *
 * The input is not a format, it is a habit: bullets, numbered lists, markdown
 * tables, bold names, em dashes before prices, quantities written four different
 * ways. This is deliberately permissive, because the review step downstream is
 * where mistakes get caught. Being strict here would just move the failure to a
 * place the GM cannot correct it.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** gp per unit, for normalising written prices. */
const GB_COIN_IN_GP = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 };

/**
 * Strip list decoration and markdown emphasis from a line.
 * @param {string} line
 * @returns {string}
 */
function gbStripDecoration(line) {
  return String(line ?? "")
    .replace(/^\s*[-*+•]\s+/, "")        // - * + bullet
    .replace(/^\s*\d+[.)]\s+/, "")            // 1. or 2)
    .replace(/\*\*/g, "").replace(/__/g, "")  // bold
    .replace(/(^|\s)[*_]([^*_]+)[*_](\s|$)/g, "$1$2$3") // italics
    .trim();
}

/**
 * Pull a price off the end of a line, in any of the notations that show up.
 * @param {string} text
 * @returns {{text: string, priceGp: number|undefined}}
 */
function gbExtractPrice(text) {
  // "— 15 gp", ": 10gp", "(50 gp)", "- 100 sp", "15gp"
  // The world's price words (credits too, in SW5E); the five coins where coins.js is not loaded.
  const units = typeof gbPriceUnits === "function" ? gbPriceUnits() : { pattern: "cp|sp|ep|gp|pp", rate: GB_COIN_IN_GP };
  const re = new RegExp(String.raw`\s*[\u2013\u2014\-:(]?\s*(\d[\d.,]*(?:\s\d{3})*)\s*(${units.pattern})\b\s*\)?\s*$`, "i");
  const m = text.match(re);
  if (!m) return { text: text.trim(), priceGp: undefined };
  // The same convention problem as coins: "1.000 gp" used to price a longsword
  // at one gold. See gbParseNumber.
  const value = gbParseNumber(m[1])?.value;
  if (value == null) return { text: text.trim(), priceGp: undefined };
  const rate = units.rate[m[2].toLowerCase()] ?? 1;
  const priceGp = Math.round(value * rate * 100) / 100;
  return { text: text.slice(0, m.index).trim(), priceGp };
}

/**
 * Pull a quantity off a line, leading or trailing.
 * @param {string} text
 * @returns {{text: string, qty: number}}
 */
function gbExtractQty(text) {
  let s = text;

  // Trailing "(x4)" or "x2" or "×2"
  let m = s.match(/\s*\(?\s*[x×]\s*(\d+)\s*\)?\s*$/i);
  if (m) return { text: s.slice(0, m.index).trim(), qty: Number(m[1]) };

  // Leading "3x " or "3 x "
  m = s.match(/^\s*(\d+)\s*[x×]\s+/i);
  if (m) return { text: s.slice(m[0].length).trim(), qty: Number(m[1]) };

  // Leading bare "3 ", which is what a language model writes far more often
  // than "3x": "2 Longsword", "3 Potion of Healing", "12 Arrows". Without this
  // every such line kept the digit in its name, missed the exact match and
  // arrived as a fuzzy candidate the GM had to click. Swept across all 702
  // non-spell rows in the packs: 697 of them.
  //
  // Safe because NO catalogue name begins with a digit -- checked across all
  // 1,179 rows. Anchored to the start for the same reason names like "Spell
  // Scroll, 1st Level" and "Armor, +1, +2, or +3" must survive untouched.
  m = s.match(/^\s*(\d+)\s+(?=[A-Za-z])/);
  if (m) return { text: s.slice(m[0].length).trim(), qty: Number(m[1]) };

  return { text: s.trim(), qty: 1 };
}

/**
 * A line that carries no item: blank, a horizontal rule, or prose introducing
 * the list ("Here is the stock:").
 * @param {string} text
 * @returns {boolean}
 */
function gbIsNoiseLine(text) {
  if (!text) return true;
  if (/^[-=_*\s|]+$/.test(text)) return true;   // rules and table separators
  if (/:$/.test(text)) return true;             // "Here is the stock:"
  if (/^#+\s/.test(text)) return true;          // markdown heading
  return false;
}

/**
 * Parse a markdown table. Column order is read from the header when present,
 * because LLMs put price and quantity in either order about equally often.
 * @param {string[]} lines
 * @returns {Array|null} null when this is not a table
 */
function gbParseTable(lines) {
  const rows = lines.filter(l => l.trim().startsWith("|"));
  if (rows.length < 2) return null;

  const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());

  let header = null;
  let start = 0;
  const first = cells(rows[0]).map(c => c.toLowerCase());
  const looksLikeHeader = first.some(c => /item|name|qty|quantity|price|cost/.test(c));
  if (looksLikeHeader) {
    header = first;
    start = 1;
    // Skip the |---|---| separator if present.
    if (rows[1] && /^[\s|:-]+$/.test(rows[1])) start = 2;
  }

  const nameIdx = header ? header.findIndex(c => /item|name/.test(c)) : 0;
  const qtyIdx = header ? header.findIndex(c => /qty|quantity|count|#/.test(c)) : 1;
  const priceIdx = header ? header.findIndex(c => /price|cost|value/.test(c)) : 2;

  const out = [];
  for (const row of rows.slice(start)) {
    if (/^[\s|:-]+$/.test(row)) continue;
    const c = cells(row);
    const rawName = gbStripDecoration(c[nameIdx >= 0 ? nameIdx : 0] ?? "");
    if (!rawName) continue;

    const qtyCell = qtyIdx >= 0 ? c[qtyIdx] : undefined;
    const priceCell = priceIdx >= 0 ? c[priceIdx] : undefined;

    const qty = qtyCell != null && /\d/.test(qtyCell) ? Number(String(qtyCell).match(/\d+/)[0]) : 1;
    const priceGp = priceCell ? gbExtractPrice(String(priceCell)).priceGp : undefined;

    out.push({ rawName, qty: qty || 1, priceOverrideGp: priceGp });
  }
  return out.length ? out : null;
}

/**
 * Parse a pasted item list.
 * @param {string} text
 * @returns {Array<{rawName: string, qty: number, priceOverrideGp: number|undefined}>}
 */
function gbParseItemList(text) {
  const input = String(text ?? "").trim();
  if (!input) return [];

  // JSON first: unambiguous when it parses, so there is no reason to guess.
  if (input.startsWith("[") || input.startsWith("{")) {
    try {
      const data = JSON.parse(input);
      const list = Array.isArray(data) ? data : [data];
      const out = list.map(row => ({
        rawName: String(row.name ?? row.item ?? row.rawName ?? "").trim(),
        qty: Number(row.qty ?? row.quantity ?? 1) || 1,
        priceOverrideGp: row.price != null ? Number(row.price) : (row.priceGp != null ? Number(row.priceGp) : undefined)
      })).filter(r => r.rawName);
      if (out.length) return out;
    } catch { /* not JSON after all; fall through to line parsing */ }
  }

  const lines = input.split(/\r?\n/);

  const table = gbParseTable(lines);
  if (table) return table;

  const out = [];
  for (const raw of lines) {
    const stripped = gbStripDecoration(raw);
    if (gbIsNoiseLine(stripped)) continue;
    // "250 gp" on its own is the purse, not a compendium entry called "gp".
    // gbReadCoins collects these; here they are simply not items.
    if (typeof gbIsMoneyOnly === "function" && gbIsMoneyOnly(stripped)) continue;

    const priced = gbExtractPrice(stripped);
    const counted = gbExtractQty(priced.text);
    const rawName = counted.text.replace(/[\s,;.]+$/, "").trim();
    if (!rawName) continue;

    out.push({ rawName, qty: counted.qty, priceOverrideGp: priced.priceGp });
  }
  return out;
}

Object.assign(globalThis, { GB_COIN_IN_GP });

(globalThis.GB_RAN ??= new Set()).add("scripts/importer-parse.js");
