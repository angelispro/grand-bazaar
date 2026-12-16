/**
 * grand-bazaar | importer-resolve.js
 *
 * Matches parsed lines against the catalogue.
 *
 * The rule this file exists to enforce: a near miss is never silently accepted.
 * "Cloak of Elvenkind" must not quietly become "Cloak". Anything short of an
 * exact fold goes to the GM as a candidate list, and anything below the
 * threshold goes to the GM as unmatched. Nothing is written here.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Below this, a candidate is not worth showing: it is noise rather than a near
 * miss, and offering it invites a wrong click. Tuned so "Long Sword" still
 * reaches "Longsword" while a sign-off line reaches nothing.
 */
const GB_FUZZY_THRESHOLD = 0.62;

/** Most candidates worth offering for one line. More is a menu, not a decision. */
const GB_MAX_CANDIDATES = 5;

/**
 * Resolve parsed lines into matched / fuzzy / unmatched buckets.
 *
 * Every input line lands in exactly one bucket, so the review UI can account for
 * all of them and the GM can see nothing was quietly dropped.
 *
 * @param {Array<{rawName: string, qty: number, priceOverrideGp: number|undefined}>} lines
 * @param {object[]} catalog
 * @returns {{matched: Array, fuzzy: Array, unmatched: Array}}
 */
function gbResolveLines(lines, catalog) {
  const result = { matched: [], fuzzy: [], unmatched: [] };
  const entries = catalog ?? [];

  // One pass to build the exact-match index; resolution is otherwise O(lines x catalog).
  const exact = new Map();
  for (const entry of entries) {
    if (!exact.has(entry.normName)) exact.set(entry.normName, entry);
  }

  for (const line of lines ?? []) {
    const wanted = gbNormalizeName(line.rawName);

    if (!wanted) { result.unmatched.push(line); continue; }

    const hit = exact.get(wanted);
    if (hit) { result.matched.push({ line, entry: hit }); continue; }

    const scored = [];
    for (const entry of entries) {
      const score = gbSimilarity(wanted, entry.normName);
      if (score >= GB_FUZZY_THRESHOLD) scored.push({ entry, score });
    }

    // Nothing cleared the bigram threshold. Before giving up, try a word overlap:
    // "Rope, Hempen (50 feet)" scores only 0.29 against "Rope" because length
    // dominates the coefficient, yet Rope is obviously the thing meant. Offering
    // it as a choice is strictly better than dropping the line, and it is still
    // a choice rather than a match.
    if (!scored.length) {
      const words = wanted.split(" ").filter(w => w.length >= 3);
      if (words.length) {
        for (const entry of entries) {
          const entryWords = new Set(entry.normName.split(" "));
          const shared = words.filter(w => entryWords.has(w)).length;
          if (!shared) continue;
          // Favour entries that are mostly the shared words, so "Rope" beats
          // "Rope of Entanglement" for an input whose only real word is "rope".
          scored.push({ entry, score: shared / Math.max(words.length, entryWords.size) });
        }
      }
    }

    if (!scored.length) { result.unmatched.push(line); continue; }

    scored.sort((a, b) => b.score - a.score);
    result.fuzzy.push({ line, candidates: scored.slice(0, GB_MAX_CANDIDATES).map(s => s.entry) });
  }

  return result;
}

/**
 * Turn a reviewed resolution into StockPlan entries.
 *
 * `decisions` is what the review UI produced: one record per line, already
 * settled by the GM. Lines marked skip simply do not appear.
 *
 * @param {Array<{action: "include"|"skip", uuid: string|undefined, qty: number, priceOverrideGp: number|undefined}>} decisions
 * @returns {Array<{uuid: string, qty: number, priceOverrideGp: number|undefined}>}
 */
function gbEntriesFromDecisions(decisions) {
  const out = [];
  const seen = new Map();

  for (const d of decisions ?? []) {
    if (d.action !== "include" || !d.uuid) continue;
    const qty = Math.max(1, Math.floor(Number(d.qty) || 1));

    // The same item listed twice should stack, not appear twice: Item Piles
    // would otherwise show two rows of the same thing on one shelf.
    if (seen.has(d.uuid)) {
      seen.get(d.uuid).qty += qty;
      continue;
    }
    const entry = { uuid: d.uuid, qty };
    if (d.priceOverrideGp != null) entry.priceOverrideGp = Number(d.priceOverrideGp);
    seen.set(d.uuid, entry);
    out.push(entry);
  }
  return out;
}

Object.assign(globalThis, { GB_FUZZY_THRESHOLD, GB_MAX_CANDIDATES });

(globalThis.GB_RAN ??= new Set()).add("scripts/importer-resolve.js");
