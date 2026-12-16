/**
 * grand-bazaar | revisit.js
 *
 * The party comes back, three levels later, to the same shop.
 *
 * A restock rebuilds a shelf: it is the right model for a week passing, and the
 * wrong one for a party returning. Rebuilding throws away the thing they were
 * saving up for, and rebuilding at the shop's original level means the place
 * never moves on however far they have.
 *
 * A top-up is the other half. Everything already on the shelf stays. A plan is
 * generated at the level the party is at NOW, and only what the shop does not
 * already carry is added. The shop grew rather than swapped.
 *
 * What it deliberately does not do is churn identity. The keeper stays, the
 * standing stays, the shopfront stays, the prices already on the shelf stay.
 * Those are the things a returning party would recognise, and they are exactly
 * what the dialog path silently replaced.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * The entries worth adding: what the plan offers, minus what is already there.
 *
 * Matched on NAME, which took a live check to get right. A plan entry is
 * {uuid, qty, priceGp} and nothing else, and a stocked document keeps no record
 * of the uuid it came from: not a module flag, not `_stats.compendiumSource`,
 * not `flags.core.sourceId`. Matching on uuid would therefore have found every
 * shelf empty and added a second copy of the entire shop.
 *
 * Names are the right key here anyway. "Do we already carry this" is a question
 * about the goods, not about which pack they were indexed from, and a shopkeeper
 * with a longsword does not want another longsword because it came from a
 * different book.
 *
 * Quantities are not topped up. A shop with one longsword left keeps one
 * longsword: refilling stock to its original depth is what a restock is for,
 * and doing it here would quietly undo a party's shopping.
 *
 * @param {object[]} entries   plan entries, each decorated with a `name`
 * @param {string[]} stocked   names already on the shelf
 * @returns {object[]}
 */
function gbNewArrivals(entries, stocked) {
  const already = new Set((stocked ?? []).filter(Boolean).map(n => gbNormalizeName(n)));
  const taken = new Set();

  return (entries ?? []).filter(e => {
    const key = gbNormalizeName(e?.name ?? "");
    // A plan can offer the same thing twice; the shelf should not gain it twice.
    if (!key || already.has(key) || taken.has(key)) return false;
    taken.add(key);
    return true;
  });
}

/**
 * The levels worth offering, and where the slider should start.
 *
 * It never offers less than the shop already stands at. Lowering a shop's tier
 * is a real thing a GM might want and it is not this: nothing here removes
 * stock, so a lower level would add worse items to a better shop and read as a
 * bug. The shop dialog is where a shop gets rebuilt downward.
 *
 * @param {number} current  the shop's stored level
 * @param {number} [max]
 * @returns {{min: number, max: number, value: number}}
 */
function gbRevisitRange(current, max = 20) {
  const level = Math.max(1, Math.min(max, Math.round(Number(current) || 1)));
  return { min: level, max, value: level };
}

/**
 * How much richer the party's purse has to be for this to be worth a trip.
 *
 * A shop that has climbed four levels and gained nothing but two daggers has
 * not moved on, and the GM should be told before they close the window rather
 * than left to count the shelf.
 *
 * @param {object[]} arrivals
 * @returns {{count: number, gp: number}}
 */
function gbArrivalSummary(arrivals) {
  const rows = arrivals ?? [];
  const gp = rows.reduce((total, e) =>
    total + (Number(e?.priceOverrideGp ?? e?.priceGp) || 0) * (Number(e?.qty) || 1), 0);
  return { count: rows.length, gp: Math.round(gp * 100) / 100 };
}

(globalThis.GB_RAN ??= new Set()).add("scripts/revisit.js");
