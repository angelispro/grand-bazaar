/**
 * grand-bazaar | journal.js
 *
 * What the party did at the markets, in one list.
 *
 * Every system in this module already tells the GM things, and every one of
 * them tells it in chat, once, and then it scrolls away. By the end of a
 * session nobody can answer "how much did they spend in Tvar", "who has been
 * haggling", or "did anyone ever sell that sword" without reading back through
 * four hundred messages, most of which are attack rolls.
 *
 * So the same moments are also written here: bought, sold, haggled, stolen,
 * refused, commissioned. One flat list, world-level, capped, and cleared when
 * the GM says so rather than on any schedule the module invents. A "session" is
 * whatever the GM has not cleared yet, which is the only definition that does
 * not require the module to guess when people sat down.
 *
 * Money is stored in gp as a single signed number from the PARTY's side:
 * negative when they paid, positive when they were paid. That way the totals
 * are a sum rather than a set of special cases, and a refund is just a sale.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How many entries to keep. Old ones fall off the end. */
const GB_JOURNAL_MAX = 300;

/** The kinds of thing that get written down. */
const GB_JOURNAL_KINDS = Object.freeze([
  "buy", "sell", "haggle", "steal", "refused", "commission"
]);

/**
 * One line in the ledger.
 *
 * Names rather than uuids for the shop and the character, because this is a
 * record of what happened and it has to stay readable after the shop is deleted
 * at the end of the chapter. The uuids ride along for the ones that can still
 * be opened.
 *
 * @param {object} args
 * @param {string} args.kind        one of GB_JOURNAL_KINDS
 * @param {string} [args.actorName]
 * @param {string} [args.actorUuid]
 * @param {string} [args.shopName]
 * @param {string} [args.shopUuid]
 * @param {string} [args.itemName]
 * @param {number} [args.qty]
 * @param {number} [args.gp]        signed, from the party's side
 * @param {string} [args.detail]    a short already-localised phrase, or ""
 * @param {number} [args.worldTime]
 * @param {number} [args.at]        real time, for ordering within one day
 * @returns {object}
 */
function gbJournalEntry({ kind, actorName = "", actorUuid = "", shopName = "", shopUuid = "",
                          itemName = "", qty = 1, gp = 0, detail = "", outcome = "",
                          worldTime = 0, at = 0, undo = null, undone = null } = {}) {
  const receipt = gbTradeUndoReceipt(undo);
  return {
    kind: GB_JOURNAL_KINDS.includes(kind) ? kind : "buy",
    actorName: String(actorName ?? ""),
    actorUuid: String(actorUuid ?? ""),
    shopName: String(shopName ?? ""),
    shopUuid: String(shopUuid ?? ""),
    itemName: String(itemName ?? ""),
    qty: Math.max(1, Math.round(Number(qty) || 1)),
    // Rounded to copper. Item Piles works in fractions of a gold piece and an
    // unrounded 15.899999999999999 in a total is not a number anyone wants to
    // read back to a table.
    gp: Math.round((Number(gp) || 0) * 100) / 100,
    detail: String(detail ?? ""),
    // How a haggle or a theft went ("success", "caught"), for the saga.
    outcome: String(outcome ?? ""),
    worldTime: Number(worldTime) || 0,
    at: Number(at) || 0,
    // 0.180.0: what an Undo needs to put a buy or a sale back, and whether it was.
    ...(receipt ? { undo: receipt } : {}),
    ...(undone && typeof undone === "object" ? { undone: { at: Number(undone.at) || 0, by: String(undone.by ?? "") } } : {})
  };
}

/* ---------- Undo a trade from the ledger (0.180.0) ---------- */

/**
 * A trade's receipt, as the ledger keeps it: which trade the line belongs to, which way the money went, and where the
 * goods were put. Null for anything else.
 *
 * via "piles": an Item Piles trade (Buy, or its own Sell tab, which pays from the till).
 * via "counter": the sell counter, which pays from the shop's daily purse.
 *
 * @param {object|null} undo
 * @returns {object|null}
 */
function gbTradeUndoReceipt(undo) {
  if (!undo || typeof undo !== "object" || !undo.trade) return null;
  const via = undo.via === "counter" ? "counter" : "piles";
  const g = undo.goods ?? {};
  return {
    trade: String(undo.trade),
    via,
    goods: { uuid: String(g.uuid ?? ""), name: String(g.name ?? ""), qty: Math.max(1, Math.round(Number(g.qty) || 1)),
             ...(g.infinite ? { infinite: true } : {}) },
    ...(undo.lead ? { lead: true } : {}),
    ...(undo.tillMoved === false ? { tillMoved: false } : {}),
    ...(Number.isFinite(Number(undo.purseDay)) && undo.purseDay !== null && undo.purseDay !== undefined ? { purseDay: Number(undo.purseDay) } : {}),
    ...(undo.wordId ? { wordId: String(undo.wordId) } : {})
  };
}

/**
 * Every line of one trade, newest list order kept. A cart of three is three lines and one undo.
 * @param {object[]} list
 * @param {string} trade
 * @returns {object[]}
 */
function gbJournalTradeLines(list, trade) {
  if (!trade) return [];
  return (list ?? []).filter(e => e?.undo?.trade === trade);
}

/**
 * Whether a line offers Undo: a buy or a sale with a receipt, its trade's lead line (the one that carries the money),
 * not yet undone.
 * @param {object} entry
 * @returns {boolean}
 */
function gbJournalCanUndo(entry) {
  return !!(entry && (entry.kind === "buy" || entry.kind === "sell") && entry.undo?.trade && entry.undo.lead && !entry.undone);
}

/**
 * Whether an undo may go ahead, from what was found in the world. Pure: the caller looks, this decides. Every answer
 * comes from a definite state (present, absent, unknown, as gbUuidState gives it): anything unknown or gone stops it,
 * and says which.
 *
 * @param {object} f
 * @param {boolean} f.undone                     already undone
 * @param {"present"|"absent"|"unknown"} f.shop
 * @param {"present"|"absent"|"unknown"} f.actor
 * @param {Array<{name: string, qty: number, state: "present"|"absent"|"unknown"|"moved"|"short"|"untracked", have?: number}>} f.goods
 * @param {{gp: number, payer: "shop"|"party", enough: boolean|null}} f.money
 * @returns {{ok: boolean, key: string, data: object}}
 */
function gbTradeUndoVerdict(f) {
  if (f?.undone) return { ok: false, key: "Journal.Undo.No.Done", data: {} };
  if (f?.shop === "unknown") return { ok: false, key: "Journal.Undo.No.UnknownShop", data: {} };
  if (f?.shop !== "present") return { ok: false, key: "Journal.Undo.No.ShopGone", data: {} };
  if (f?.actor === "unknown") return { ok: false, key: "Journal.Undo.No.UnknownActor", data: {} };
  if (f?.actor !== "present") return { ok: false, key: "Journal.Undo.No.ActorGone", data: {} };
  // The party's stash (0.180.0): Party Stash keeps its own log of what came and went, which the Emporium cannot
  // unwrite, so its trades are put right by hand.
  if (f?.stash) return { ok: false, key: "Journal.Undo.No.Stash", data: {} };
  const goods = Array.isArray(f?.goods) ? f.goods : [];
  if (!goods.length) return { ok: false, key: "Journal.Undo.No.Untracked", data: { item: "" } };
  for (const g of goods) {
    const item = String(g?.name ?? "");
    switch (g?.state) {
      case "present": break;
      case "unknown": return { ok: false, key: "Journal.Undo.No.UnknownItem", data: { item } };
      case "untracked": return { ok: false, key: "Journal.Undo.No.Untracked", data: { item } };
      case "short": return { ok: false, key: "Journal.Undo.No.Short", data: { item, qty: Number(g.qty) || 1, have: Number(g.have) || 0 } };
      default: return { ok: false, key: "Journal.Undo.No.Moved", data: { item } };
    }
  }
  const gp = Math.max(0, Number(f?.money?.gp) || 0);
  if (gp > 0 && f?.money?.enough == null) return { ok: false, key: "Journal.Undo.No.UnknownCoins", data: {} };
  if (gp > 0 && !f?.money?.enough) {
    return { ok: false, key: f?.money?.payer === "shop" ? "Journal.Undo.No.TillShort" : "Journal.Undo.No.PartyShort", data: { gp } };
  }
  return { ok: true, key: "", data: {} };
}

/**
 * The word deed a trade made, when a sale's word was not kept with it: a deed of kind "trade" for this character at
 * this shop, the same way round and for the same money, kept no earlier than the trade. Exactly one or none: two
 * that fit are not this one's to choose between.
 * @param {object[]} deeds
 * @param {{actorUuid: string, shopUuid: string, bought: boolean, gp: number, worldTime: number}} t
 * @returns {{id: string|null, many: boolean}}
 */
function gbTradeUndoDeed(deeds, t) {
  const gp = Math.round(Math.abs(Number(t?.gp) || 0) * 100);
  const fits = (deeds ?? []).filter(d => d?.kind === "trade" && d.actorUuid === t?.actorUuid && d.shopUuid === t?.shopUuid
    && !!d.bought === !!t?.bought && Math.round(Math.abs(Number(d.gp) || 0) * 100) === gp && (Number(d.at) || 0) >= (Number(t?.worldTime) || 0));
  return fits.length === 1 ? { id: String(fits[0].id ?? ""), many: false } : { id: null, many: fits.length > 1 };
}

/**
 * The want a sale met, as wants-ui marks it: met by this character, for this thing, within two minutes of the trade.
 * Exactly one, or none.
 * @param {object[]} wants
 * @param {{actorUuid: string, itemName: string, at: number}} t
 * @returns {{index: number, many: boolean}}
 */
function gbTradeUndoWant(wants, t) {
  const at = Number(t?.at) || 0;
  const hits = [];
  (wants ?? []).forEach((w, i) => {
    if (w?.met && w.metBy && w.metBy === t?.actorUuid && w.metItem === t?.itemName && Math.abs((Number(w.metAt) || 0) - at) <= 120000) hits.push(i);
  });
  return hits.length === 1 ? { index: hits[0], many: false } : { index: -1, many: hits.length > 1 };
}

/**
 * Newest first, and stable.
 *
 * By real time rather than world time, because a GM who rewinds the clock has
 * not rewound the session, and the order things were actually done in is the
 * order that makes the list readable.
 *
 * @param {object[]} list
 * @returns {object[]} a new array
 */
function gbJournalNewestFirst(list) {
  return [...(list ?? [])].sort((a, b) => (Number(b?.at) || 0) - (Number(a?.at) || 0));
}

/**
 * Keep the newest, drop the rest.
 * @param {object[]} list
 * @param {number} [max]
 * @returns {object[]}
 */
function gbPrunedJournal(list, max = GB_JOURNAL_MAX) {
  const limit = Math.max(1, Number(max) || GB_JOURNAL_MAX);
  const ordered = gbJournalNewestFirst(list);
  return ordered.slice(0, limit);
}

/**
 * The numbers at the top of the panel.
 *
 * Spent and earned are reported separately as well as netted, because "they
 * spent 900 and made 850" and "they are down 50" are different facts and a GM
 * setting the next shop's stock wants the first one.
 *
 * @param {object[]} list
 * @returns {{spent: number, earned: number, net: number, counts: object, entries: number}}
 */
function gbJournalTotals(list) {
  const rows = list ?? [];
  let spent = 0;
  let earned = 0;
  const counts = {};

  for (const e of rows) {
    // An undone trade put the money back (0.180.0): it is in the list, struck through, and in no total.
    if (e?.undone) continue;
    const gp = Number(e?.gp) || 0;
    if (gp < 0) spent += -gp;
    else earned += gp;
    const kind = String(e?.kind ?? "");
    if (kind) counts[kind] = (counts[kind] ?? 0) + 1;
  }

  const round = (n) => Math.round(n * 100) / 100;
  return { spent: round(spent), earned: round(earned), net: round(earned - spent),
           counts, entries: rows.filter(e => !e?.undone).length };
}

/**
 * The same list, gathered by shop, for a GM who thinks in places.
 *
 * Shops with no name fall into one bucket rather than one bucket each, which is
 * what a naive groupBy does with "".
 *
 * @param {object[]} list
 * @returns {Array<{shopName: string, entries: object[], spent: number, earned: number}>}
 */
function gbJournalByShop(list) {
  const buckets = new Map();

  for (const e of gbJournalNewestFirst(list)) {
    const key = e?.shopName || "";
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(e);
  }

  return [...buckets.entries()]
    .map(([shopName, entries]) => {
      const totals = gbJournalTotals(entries);
      return { shopName, entries, spent: totals.spent, earned: totals.earned };
    })
    // Busiest first: the shop the party actually used is the one worth reading.
    .sort((a, b) => b.entries.length - a.entries.length);
}

/**
 * The word for a kind, in the counts line under the totals.
 *
 * A switch rather than `Journal.Kind.${kind}`, so every key this module can ask
 * for appears literally in the source. The i18n test walks the source looking
 * for exactly that, and a key it cannot see reads to it as an orphan a
 * translator will waste time on.
 *
 * @param {string} kind
 * @returns {string}
 */
function gbJournalKindKey(kind) {
  switch (kind) {
    case "sell":       return "Journal.Kind.sell";
    case "haggle":     return "Journal.Kind.haggle";
    case "steal":      return "Journal.Kind.steal";
    case "refused":    return "Journal.Kind.refused";
    case "commission": return "Journal.Kind.commission";
    default:           return "Journal.Kind.buy";
  }
}

/**
 * The sentence for one entry, as a key and its values.
 * @param {object} entry
 * @returns {{key: string, data: object}}
 */
function gbJournalLine(entry) {
  const data = {
    actor: entry?.actorName || "Someone",
    shop: entry?.shopName || "a shop",
    item: entry?.itemName || "something",
    qty: Number(entry?.qty) || 1,
    gp: Math.abs(Number(entry?.gp) || 0)
  };
  const many = data.qty > 1;

  switch (entry?.kind) {
    case "buy":        return { key: many ? "Journal.Line.BuyMany" : "Journal.Line.Buy", data };
    case "sell":       return { key: many ? "Journal.Line.SellMany" : "Journal.Line.Sell", data };
    case "haggle":     return { key: "Journal.Line.Haggle", data };
    case "steal":      return { key: "Journal.Line.Steal", data };
    case "refused":    return { key: "Journal.Line.Refused", data };
    case "commission": return { key: "Journal.Line.Commission", data };
    default:           return { key: "Journal.Line.Buy", data };
  }
}

Object.assign(globalThis, { GB_JOURNAL_MAX, GB_JOURNAL_KINDS });

(globalThis.GB_RAN ??= new Set()).add("scripts/journal.js");
