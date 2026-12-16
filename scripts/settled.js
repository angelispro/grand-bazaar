/**
 * grand-bazaar | settled.js
 *
 * The items that do nothing, and never will.
 *
 * The inert report has been accurate since v0.38.0 and, in its own words,
 * useless: a list of problems with no next step. Two of the nine it found had a
 * working twin somewhere in the world's compendiums and were adopted. The rest
 * do not, and several never can, because what they do is not a thing dnd5e
 * runs. A Ring of Feather Falling reduces falling damage the system does not
 * apply. An Amulet of Proof against Detection and Location is a ruling. Writing
 * an ActiveEffect for either would be automation that automates nothing, which
 * is worse than the honest gap.
 *
 * So a GM can settle one: say out loud that there is nothing here to automate.
 * A settled item stays in the report rather than vanishing from it, marked and
 * with its reason, because a list you can make things disappear from is a list
 * nobody can audit. What changes is the count at the top, which is then the
 * number of items that still want attention, and can reach zero.
 *
 * Keyed by normalised name, like every other cross-shop judgement in this
 * module: the same ring on four counters is one decision, not four.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * @param {string} name
 * @returns {string}
 */
function gbSettledKey(name) {
  return gbNormalizeName(name ?? "");
}

/**
 * @param {string} name
 * @param {object} [settled]
 * @returns {boolean}
 */
function gbIsSettled(name, settled = {}) {
  const key = gbSettledKey(name);
  return !!key && !!(settled ?? {})[key];
}

/**
 * Settle one, without touching the rest.
 *
 * @param {object} settled
 * @param {string} name   as the item is actually called, which is what is shown
 * @param {number} at     Date.now(), so a GM can see how old a decision is
 * @returns {object} a new map
 */
function gbSettleName(settled, name, at = 0) {
  const key = gbSettledKey(name);
  if (!key) return { ...(settled ?? {}) };
  return { ...(settled ?? {}), [key]: { name: String(name ?? ""), at: Number(at) || 0 } };
}

/**
 * @param {object} settled
 * @param {string} name
 * @returns {object} a new map
 */
function gbUnsettleName(settled, name) {
  const key = gbSettledKey(name);
  const next = { ...(settled ?? {}) };
  delete next[key];
  return next;
}

/**
 * The report: one row per distinct item, settled ones last.
 *
 * Takes what each shop has rather than a flat list, so a row can say where the
 * thing is without the caller having to work it out twice. Shops are counted
 * because "stocked in four shops" is the difference between a curiosity and
 * something worth solving.
 *
 * @param {Array<{name: string, items: string[]}>} shops
 * @param {object} [settled]
 * @returns {{rows: object[], open: number, settled: number, total: number}}
 */
function gbSettledReport(shops, settled = {}) {
  const byKey = new Map();

  for (const shop of shops ?? []) {
    for (const item of shop?.items ?? []) {
      const key = gbSettledKey(item);
      if (!key) continue;
      if (!byKey.has(key)) byKey.set(key, { key, name: item, shops: [] });
      const row = byKey.get(key);
      if (shop?.name && !row.shops.includes(shop.name)) row.shops.push(shop.name);
    }
  }

  const rows = [...byKey.values()].map(row => ({
    ...row,
    settled: gbIsSettled(row.name, settled),
    shopCount: row.shops.length
  }));

  // Open first, because those are the ones with something left to do, then by
  // how many shelves the problem is on, then by name so the same world reports
  // the same order twice.
  rows.sort((a, b) =>
    Number(a.settled) - Number(b.settled) ||
    b.shopCount - a.shopCount ||
    a.name.localeCompare(b.name));

  return {
    rows,
    open: rows.filter(r => !r.settled).length,
    settled: rows.filter(r => r.settled).length,
    total: rows.length
  };
}

(globalThis.GB_RAN ??= new Set()).add("scripts/settled.js");
