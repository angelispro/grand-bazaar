/**
 * grand-bazaar | scrolls.js
 *
 * A spell is not a thing a shop can sell.
 *
 * The catalogue carries spells on purpose: 476 of its 1,536 rows in a live
 * world. The generator filters them out of its pool, so a shop dialled in from
 * the dialog never sees one, and for a long time that was the whole story. The
 * importer matches against the same catalogue and does not filter, so a GM
 * pasting "Bless" into a stock list got the spell document itself: no price, no
 * quantity, nothing a buyer can use. Twenty-nine of them across eight shops in
 * one campaign, and the shops looked fine, because a spell on a shelf renders
 * exactly like anything else on a shelf.
 *
 * The stocking code has always had a branch that turns a spell into a proper
 * scroll. It hung off a flag called `fromScroll` that nothing anywhere ever
 * set, so it had never run once. It was also wrong: it called dnd5e's
 * createScrollFromCompendiumSpell with an empty config, and that opens a modal
 * asking about scroll level unless `dialog: false` is passed, so the first time
 * it ever did run it would have thrown one dialog per spell at a GM in the
 * middle of generating a town.
 *
 * What is here is the part that can be decided without Foundry: whether a thing
 * needs converting, and what the result should cost. The conversion itself is
 * dnd5e's, and lives in the adapter.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * @param {object} data  item data, as a document's toObject
 * @returns {boolean}
 */
function gbIsSpellData(data) {
  return String(data?.type ?? "") === "spell";
}

/**
 * The level to build a scroll at.
 *
 * Cantrips are level 0 and that is a real answer, not a missing one, so this
 * cannot use `||`.
 *
 * @param {object} data
 * @returns {number}
 */
function gbSpellLevel(data) {
  const level = Number(data?.system?.level);
  return Number.isFinite(level) && level >= 0 ? level : 0;
}

/**
 * What a scroll costs.
 *
 * Three sources, in order. The module's own curated table wins, because that is
 * the whole point of having one and it is what every other price on the shelf
 * came from. Then whatever dnd5e built the scroll with. Last, the plan's own
 * price, which for a spell entry is zero and is why this function exists: the
 * stocking code writes the plan's price over the document's, so without this a
 * converted scroll would reach the shelf at 0 gp having just been given a real
 * one.
 *
 * The second source is NOT interchangeable with the first, which this comment
 * used to claim. Measured against the 2024 packs, all ten levels:
 *
 *   level   0     1    2    3     4     5      6      7      8       9
 *   table   10    50   150  300   600   3200   7500   10000  20000   50000
 *   dnd5e   30    50   200  300   2000  3000   20000  25000  30000   100000
 *
 * They agree at two levels out of ten and differ by as much as 3.3x. The table
 * is the 2014 pricing and the packs are the 2024 pricing, and the order above
 * is what decides which a shelf shows: the table, deliberately. The fallback
 * matters only for a level the table has no row for, and then it is a
 * different economy's number rather than the same one.
 *
 * @param {object} args
 * @param {number|null} [args.curatedGp]  the table's answer for this level
 * @param {number|null} [args.scrollGp]   what dnd5e priced the scroll at
 * @param {number|null} [args.entryGp]    the plan's price for the spell entry
 * @returns {number}
 */
function gbScrollPriceGp({ curatedGp = null, scrollGp = null, entryGp = null } = {}) {
  for (const candidate of [curatedGp, scrollGp, entryGp]) {
    const gp = Number(candidate);
    if (Number.isFinite(gp) && gp > 0) return gp;
  }
  return 0;
}

/**
 * The name of the curated price row for a scroll of this level.
 *
 * Built here so the adapter and any report agree on the spelling, and so the
 * string appears in one place if the table is ever renamed.
 *
 * @param {number} level
 * @returns {string}
 */
function gbScrollPriceKey(level) {
  return `Spell Scroll Level ${Number(level) || 0}`;
}

/**
 * Raw spells sitting on shelves, as a report.
 *
 * @param {Array<{name: string, items: Array<{name: string, type: string}>}>} shops
 * @returns {{names: string[], count: number, shops: string[]}}
 */
function gbShelvedSpells(shops) {
  const names = [];
  const where = [];
  for (const shop of shops ?? []) {
    let any = false;
    for (const item of shop?.items ?? []) {
      if (!gbIsSpellData(item)) continue;
      names.push(String(item?.name ?? ""));
      any = true;
    }
    if (any && shop?.name) where.push(shop.name);
  }
  return { names, count: names.length, shops: where };
}

(globalThis.GB_RAN ??= new Set()).add("scripts/scrolls.js");
