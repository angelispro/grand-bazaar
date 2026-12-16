/**
 * grand-bazaar | market.js
 *
 * What a settlement remembers about what you sold it.
 *
 * Every shop in this module has been a fresh slate. Sell forty longswords to
 * one village and the fortieth fetched what the first did, which is the one
 * place the shops stopped behaving like a place. A market that has just bought
 * forty swords does not want a forty-first at the same price, and a market
 * stripped of healing potions charges more for the next one.
 *
 * So: a running total per settlement per item type, in gold, positive when the
 * party has been selling into it and negative when they have been buying it
 * out. It decays toward zero on the world clock, and it is expressed as the
 * per-type price modifiers Item Piles already understands, so nothing new
 * touches pricing.
 *
 * The decay is computed when the number is READ rather than stored as a
 * countdown. A countdown would drift if the GM rewound the clock and would
 * write to a world setting every time anything moved. Storing the moment
 * alongside the figure costs one field and answers correctly for any clock.
 *
 * Reading it is not enough on its own, which took a live run to see: nothing
 * read it between trades, so a glutted town stayed glutted until somebody
 * traded there again. A fortnight passed, the memory correctly halved, and the
 * smith went on offering the old figure. gbRefreshMarkets rereads every market
 * on updateWorldTime, and writes only where a row would actually change.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How a market reacts, all of it a GM's to retune. */
const GB_MARKET_DEFAULTS = {
  // Selling a settlement's own trading capacity in one item type moves that
  // type this far against you. A whole settlement's worth is a lot of swords.
  share: 0.20,

  // However much you dump, a keeper still has to eat. Reached at 1.75x.
  cap: 0.35,

  // Halves every fortnight of world time, so a month is most of the way back
  // and a season is gone. Long enough that a party notices and spreads its
  // selling around, short enough that it is never a permanent scar.
  halfLifeDays: 14,

  // A settlement trades through more than one keeper's till, and GB_WEALTH
  // records the till rather than the town. This is the multiplier between
  // them: a village keeper carries 200 gp, and the village is reckoned to
  // move about two and a half times that before it is glutted.
  tillsPerSettlement: 2.5,

  // Below this the pressure is not worth the arithmetic or the sentence.
  // It also stops a rounding tail keeping a settlement "remembered" forever.
  deadZone: 0.02
};

/** Seconds in a day of world time, which Foundry counts in seconds. */
const GB_MARKET_DAY = 86400;

/**
 * What one settlement can absorb before it is glutted.
 *
 * @param {number} purseGp  the wealth tier's per-keeper purse
 * @param {object} [config]
 * @returns {number} gold, never zero, because dividing by it is the point
 */
function gbMarketReference(purseGp, config) {
  const c = { ...GB_MARKET_DEFAULTS, ...(config ?? {}) };
  const purse = Math.max(1, Number(purseGp) || 0);
  return Math.max(1, purse * c.tillsPerSettlement);
}

/**
 * What a running total is worth after some days of not being added to.
 *
 * @param {number} gp
 * @param {number} days
 * @param {object} [config]
 * @returns {number}
 */
function gbMarketDecay(gp, days, config) {
  const c = { ...GB_MARKET_DEFAULTS, ...(config ?? {}) };
  const amount = Number(gp) || 0;
  const elapsed = Math.max(0, Number(days) || 0);
  const half = Math.max(0.0001, Number(c.halfLifeDays) || 1);
  return amount * Math.pow(0.5, elapsed / half);
}

/**
 * How far a type's price has moved, as a fraction.
 *
 * Positive means the party has been SELLING this type here, so the market is
 * glutted and a keeper offers less for the next one. Negative means they have
 * been buying it out, so it is scarce and costs more.
 *
 * @param {number} netGp      decayed running total for this type
 * @param {number} referenceGp
 * @param {object} [config]
 * @returns {number} between -cap and +cap
 */
function gbMarketPressure(netGp, referenceGp, config) {
  const c = { ...GB_MARKET_DEFAULTS, ...(config ?? {}) };
  const reference = Math.max(1, Number(referenceGp) || 1);
  const ratio = (Number(netGp) || 0) / reference;
  const raw = ratio * c.share;
  const capped = Math.max(-c.cap, Math.min(c.cap, raw));
  return Math.abs(capped) < c.deadZone ? 0 : Math.round(capped * 1000) / 1000;
}

/**
 * Fold a completed trade into a settlement's memory.
 *
 * Decays what is already there to the moment of the trade BEFORE adding, or a
 * total from a year ago would be added to at full weight and the decay would
 * never catch up.
 *
 * @param {object} memory     { [type]: { gp, at } }
 * @param {object} args
 * @param {string} args.type      an item type
 * @param {number} args.gp        positive when the party sold into the market
 * @param {number} args.worldTime seconds
 * @param {object} [config]
 * @returns {object} a new memory; the old one is not touched
 */
function gbMarketRecord(memory, { type, gp, worldTime } = {}, config) {
  const key = String(type ?? "").trim();
  const amount = Number(gp) || 0;
  if (!key || !amount) return { ...(memory ?? {}) };

  const now = Number(worldTime) || 0;
  const previous = (memory ?? {})[key];
  const days = previous ? Math.max(0, (now - (Number(previous.at) || 0)) / GB_MARKET_DAY) : 0;
  const carried = previous ? gbMarketDecay(previous.gp, days, config) : 0;

  return { ...(memory ?? {}), [key]: { gp: Math.round((carried + amount) * 100) / 100, at: now } };
}

/**
 * The whole memory of one settlement, read at a moment.
 *
 * @param {object} memory
 * @param {number} worldTime
 * @param {number} referenceGp
 * @param {object} [config]
 * @returns {Object<string, number>} type to pressure, only the ones that moved
 */
function gbMarketState(memory, worldTime, referenceGp, config) {
  const now = Number(worldTime) || 0;
  const out = {};

  for (const [type, entry] of Object.entries(memory ?? {})) {
    const days = Math.max(0, (now - (Number(entry?.at) || 0)) / GB_MARKET_DAY);
    const pressure = gbMarketPressure(gbMarketDecay(entry?.gp, days, config), referenceGp, config);
    if (pressure) out[type] = pressure;
  }
  return out;
}

/**
 * Turn pressure into the per-type modifiers Item Piles reads.
 *
 * Composed onto the theme's own table rather than replacing it, because a
 * blacksmith paying well for iron is a fact about the blacksmith and a glut of
 * iron is a fact about the town, and both are true at once.
 *
 * `category` is not optional and an entry without one throws while the
 * merchant sheet is still initialising. See gbItemTypePriceModifiers, which
 * this deliberately mirrors rather than reimplements.
 *
 * @param {Array} themeRows   the theme's own modifiers
 * @param {Object<string, number>} pressures
 * @param {string[]} knownTypes
 * @returns {Array} rows ready for flags.item-piles.data.itemTypePriceModifiers
 */
function gbMarketModifiers(themeRows, pressures, knownTypes = []) {
  const byType = new Map();
  for (const row of themeRows ?? []) {
    const key = row?.type === "custom" ? row?.category : row?.type;
    if (key) byType.set(String(key), { ...row });
  }

  for (const [type, pressure] of Object.entries(pressures ?? {})) {
    if (!pressure) continue;
    const known = knownTypes.includes(type);
    const existing = byType.get(type);

    // A glut lowers what a keeper PAYS; scarcity raises what they CHARGE.
    // One number, two sides, and only one of them moves for a given sign.
    const sellFactor = pressure > 0 ? 1 - pressure : 1;
    const buyFactor = pressure < 0 ? 1 - pressure : 1;

    const sell = Number(existing?.sellPriceModifier);
    const buy = Number(existing?.buyPriceModifier);

    byType.set(type, {
      type: known ? type : "custom",
      category: known ? "" : type,
      // Item Piles multiplies these by the merchant's own rates, so a missing
      // side is 1 rather than 0: writing 0 would make the shop pay nothing.
      sellPriceModifier: Math.max(0.01, Math.round((Number.isFinite(sell) && sell > 0 ? sell : 1) * sellFactor * 1000) / 1000),
      buyPriceModifier: Math.max(0.01, Math.round((Number.isFinite(buy) && buy > 0 ? buy : 1) * buyFactor * 1000) / 1000)
    });
  }

  return [...byType.values()];
}

/**
 * Are two modifier tables the same, for the purpose of deciding to write?
 *
 * By value rather than by reference, and order-insensitively, because the rows
 * are rebuilt from a Map every time and their order is not meaningful.
 *
 * @param {Array} a
 * @param {Array} b
 * @returns {boolean}
 */
function gbSameModifiers(a, b) {
  const key = (r) => `${r?.type === "custom" ? r?.category : r?.type}`;
  const one = new Map((a ?? []).map(r => [key(r), `${r?.buyPriceModifier}|${r?.sellPriceModifier}`]));
  const two = new Map((b ?? []).map(r => [key(r), `${r?.buyPriceModifier}|${r?.sellPriceModifier}`]));
  if (one.size !== two.size) return false;
  for (const [k, v] of one) if (two.get(k) !== v) return false;
  return true;
}

/**
 * Whether a shop's per-type price rows are the market's to rewrite (0.153.0):
 * none yet, the theme's own (a fresh or restocked shelf), what the market
 * itself last wrote there, or rows from before the market remembered what it
 * wrote. Anything else is the GM's own, and is left alone. Pure.
 *
 * @param {Array} current  the shop's rows now
 * @param {Array} base     its theme's rows
 * @param {Array|null|undefined} last  what the market last wrote, if it said
 * @returns {boolean}
 */
function gbMarketOwnsRows(current, base, last) {
  if (!Array.isArray(current) || !current.length) return true;
  if (gbSameModifiers(current, base)) return true;
  if (!Array.isArray(last)) return true;
  return gbSameModifiers(current, last);
}

// ── one meaning of "town" (idea 4) ──────────────────────────────────────

/** A shop the GM said is in no town (the Towns page, 0.173.0): its own little market, whatever its folder. */
const GB_NO_TOWN = "!no-town";

/**
 * Folders that file shops but are no place (0.173.0): a book's chapters, acts and parts ("Chapter 6", "Act II",
 * "Appendix F"), handouts, and the Loot and Shops folders new piles file themselves into (0.164.0).
 */
const GB_NOT_A_TOWN = Object.freeze([
  /^(?:chapter|ch\.|act|part|session|appendix)\s*(?:[0-9]+|[ivxlc]+|[a-z])\b/i,
  /^handouts?\b/i,
  /^(?:shops|other shops|loot|loot piles|merchants)$/i
]);

/**
 * Whether a folder's name can be a shop's town: not one of the above, and not the shop's own name (a folder made for
 * one shop, "Xisa's Initial Offerings"). Pure.
 * @param {string} folderName
 * @param {string} [shopName]
 * @returns {boolean}
 */
function gbFolderIsTown(folderName, shopName = "") {
  const f = String(folderName ?? "").trim();
  if (!f) return false;
  if (GB_NOT_A_TOWN.some(re => re.test(f))) return false;
  const own = String(shopName ?? "").trim().toLowerCase();
  return !(own && f.toLowerCase() === own);
}

/**
 * The town a shop is in: the settlement it was made for (or the GM put it in) when it says one, else the folder it
 * sits in when that folder can be a town, else none. The market and the notice boards both read this, so a shop's
 * prices and its town's board are always the same town. Pure.
 *
 * @param {{settlement?: string, folderName?: string, shopName?: string}} shop
 * @returns {string} "" when the shop is in no town
 */
function gbTownName({ settlement, folderName, shopName } = {}) {
  const set = String(settlement ?? "").trim();
  if (set === GB_NO_TOWN) return "";
  if (set) return set;
  const folder = String(folderName ?? "").trim();
  return gbFolderIsTown(folder, shopName) ? folder : "";
}

/**
 * The Towns page (0.173.0, the owner's pick B): every town with its shops, largest first, and the shops in none.
 * Pure.
 * @param {Array<{id: string, name: string, town: string, folder?: string, settlement?: string}>} shops
 * @returns {{towns: Array<{name: string, shops: object[]}>, loose: object[]}}
 */
function gbTownsPlan(shops = []) {
  const byTown = new Map();
  const loose = [];
  for (const s of shops ?? []) {
    const town = String(s?.town ?? "").trim();
    if (!town) { loose.push(s); continue; }
    if (!byTown.has(town)) byTown.set(town, []);
    byTown.get(town).push(s);
  }
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  return {
    towns: [...byTown].map(([name, list]) => ({ name, shops: list.sort(byName) }))
      .sort((a, b) => b.shops.length - a.shops.length || a.name.localeCompare(b.name)),
    loose: loose.sort(byName)
  };
}

/**
 * A town renamed through what the world keeps about it (0.173.0): every string that is exactly the old name, and
 * every key that is the old name or its market key ("town:Old"), becomes the new. Used on the market memory, price
 * news, faction towns, steal notices and word deeds, which all name towns as plain strings. Pure: a new value.
 * @param {*} value
 * @param {string} from
 * @param {string} to
 * @returns {*}
 */
function gbTownRenameIn(value, from, to) {
  const a = String(from ?? "").trim(), b = String(to ?? "").trim();
  if (!a || !b || a === b) return value;
  const walk = (v) => {
    if (typeof v === "string") return v === a ? b : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out = {};
      for (const [k, x] of Object.entries(v)) out[k === a ? b : k === `town:${a}` ? `town:${b}` : k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(value);
}

/**
 * Which market a shop trades in, from its town: one market a town, and a
 * shop with no town is its own little market. Pure.
 *
 * @param {{settlement?: string, folderName?: string, id?: string}} shop
 * @returns {string}
 */
function gbMarketKeyFor(shop = {}) {
  const town = gbTownName(shop);
  return town ? `town:${town}` : `actor:${shop?.id ?? ""}`;
}

/** The town a market key names, or "" for a lone shop's. Pure. */
function gbMarketKeyTown(key) {
  const k = String(key ?? "");
  return k.startsWith("town:") ? k.slice(5) : "";
}

/**
 * Two memories of one market folded into one, each faded to the moment
 * first, so an old total is not added at full weight. For a world whose
 * markets were kept by folder before they were kept by town. Pure.
 *
 * @param {object} a  { [type]: { gp, at } }
 * @param {object} b
 * @param {number} worldTime
 * @param {object} [config]
 * @returns {object}
 */
function gbMarketMerge(a, b, worldTime, config) {
  const now = Number(worldTime) || 0;
  const out = {};
  for (const memory of [a, b]) {
    for (const [type, entry] of Object.entries(memory ?? {})) {
      const days = Math.max(0, (now - (Number(entry?.at) || 0)) / GB_MARKET_DAY);
      const gp = gbMarketDecay(entry?.gp, days, config) + (out[type]?.gp ?? 0);
      out[type] = { gp: Math.round(gp * 100) / 100, at: now };
    }
  }
  return out;
}

// ── news that moves prices: a feud in Lorekeeper (idea 4, look C) ───────

/**
 * What a feud does to a town's prices, a fraction dearer per item type. Kept
 * small: a feud is felt, it does not ruin a town. Enemies push harder than
 * rivals; allies and the sworn push nothing, and a feud turned to either
 * lets its push go.
 */
const GB_PRICE_FEUD_PUSH = Object.freeze({
  enemy: Object.freeze({ weapon: 0.10, equipment: 0.10 }),
  rival: Object.freeze({ weapon: 0.05, equipment: 0.05 })
});

/**
 * However much news there is, one kind of goods in one town moves at most a
 * fifth from news alone, and the news lapses after a month of world time if
 * nothing ended it sooner. Trade and news together still stop at the
 * market's own cap.
 */
const GB_PRICE_NEWS = Object.freeze({ cap: 0.20, days: 30 });

/** The kinds of goods every price sheet lists, steady or not, in order. */
const GB_PRICE_SHEET_KINDS = Object.freeze(["weapon", "equipment", "consumable", "tool", "loot"]);

/**
 * How Lorekeeper's feuds changed between two copies of its record: a feud
 * begun or turned to enemies or rivals starts a push, one turned to allies
 * or sworn, or gone, ends one. A feud only shown or hidden changes nothing
 * here. Pure.
 *
 * @param {Array} before  the record's feuds as last seen
 * @param {Array} after   the record's feuds now
 * @returns {Array<{kind: "start"|"end", feud: object, was: string|null}>}
 */
function gbPriceFeudChanges(before, after) {
  const was = new Map((Array.isArray(before) ? before : []).filter(f => f?.id).map(f => [f.id, f]));
  const now = new Map((Array.isArray(after) ? after : []).filter(f => f?.id).map(f => [f.id, f]));
  const out = [];
  for (const [id, f] of now) {
    const p = was.get(id);
    const pushes = !!GB_PRICE_FEUD_PUSH[f.bond];
    if (!p) { if (pushes) out.push({ kind: "start", feud: f, was: null }); continue; }
    if (p.bond === f.bond) continue;
    if (pushes) out.push({ kind: "start", feud: f, was: p.bond ?? null });
    else if (GB_PRICE_FEUD_PUSH[p.bond]) out.push({ kind: "end", feud: f, was: p.bond ?? null });
  }
  for (const [id, p] of was) {
    if (!now.has(id) && GB_PRICE_FEUD_PUSH[p.bond]) out.push({ kind: "end", feud: { ...p, gone: true }, was: p.bond ?? null });
  }
  return out;
}

/**
 * The towns a feud is felt in: every town either faction is tied to. Pure.
 *
 * @param {object} feud            { a, b }
 * @param {object} factionTowns    { [factionId]: [town] }
 * @returns {string[]}
 */
function gbPriceFeudTowns(feud, factionTowns) {
  const map = factionTowns && typeof factionTowns === "object" ? factionTowns : {};
  const towns = [...(map[feud?.a] ?? []), ...(map[feud?.b] ?? [])].map(t => String(t ?? "").trim()).filter(Boolean);
  return [...new Set(towns)].sort((x, y) => x.localeCompare(y));
}

/**
 * What the players read as the reason, and what the GM reads. A feud the
 * players do not know of yet is never named to them: they read the cover
 * words. Lang keys and their values, so the core says no English. Pure.
 *
 * @param {object} feud      { bond, shown, gone }
 * @param {"start"|"end"} kind
 * @param {{a: string, b: string}} names  the two factions' names
 * @returns {{say: {key: string, data: object}, why: {key: string, data: object}}}
 */
function gbPriceFeudWords(feud, kind, names) {
  const data = { a: String(names?.a ?? ""), b: String(names?.b ?? "") };
  let why;
  if (kind === "start") why = feud?.bond === "rival" ? "PriceBoard.Why.Rivals" : "PriceBoard.Why.Feud";
  else why = feud?.gone ? "PriceBoard.Why.Gone" : feud?.bond === "ally" ? "PriceBoard.Why.Allies" : "PriceBoard.Why.Sworn";
  const hidden = !feud?.shown;
  const say = hidden ? (kind === "start" ? "PriceBoard.Cover.Start" : "PriceBoard.Cover.End") : why;
  return { say: { key: say, data: hidden ? {} : data }, why: { key: why, data } };
}

/**
 * A draft for the GM's card from one change: which towns, which goods, how
 * much, and until when. Null when a start would push nothing. Pure.
 *
 * @param {{kind: string, feud: object, was: string|null}} change
 * @param {{factionTowns?: object, now?: number, dayLength?: number, days?: number}} [opts]
 * @returns {object|null}
 */
function gbPriceFeudDraft(change, { factionTowns = {}, now = 0, dayLength = GB_MARKET_DAY, days = GB_PRICE_NEWS.days } = {}) {
  const feud = change?.feud;
  if (!feud?.id) return null;
  const push = change.kind === "start" ? { ...(GB_PRICE_FEUD_PUSH[feud.bond] ?? {}) } : {};
  if (change.kind === "start" && !Object.keys(push).length) return null;
  const at = Number(now) || 0;
  return {
    feudId: String(feud.id), kind: change.kind, bond: String(feud.bond ?? ""), was: change.was ?? null,
    a: String(feud.a ?? ""), b: String(feud.b ?? ""), shown: !!feud.shown, gone: !!feud.gone,
    towns: gbPriceFeudTowns(feud, factionTowns), push, at,
    until: change.kind === "start" ? at + Math.max(1, Number(days) || GB_PRICE_NEWS.days) * (Number(dayLength) || GB_MARKET_DAY) : null
  };
}

/** News still running at a moment. Pure. */
function gbPriceNewsActive(news, now) {
  const t = Number(now) || 0;
  return (Array.isArray(news) ? news : []).filter(n => n && Array.isArray(n.towns) && !(Number(n.until) > 0 && Number(n.until) <= t));
}

/**
 * The news list with one feud's news put in, replacing any it had. Pure.
 *
 * @param {Array} news
 * @param {object} entry  { id, source, towns, push, say, why, at, until }
 * @returns {Array}
 */
function gbPriceNewsPut(news, entry) {
  const list = (Array.isArray(news) ? news : []).filter(n => n?.id !== entry?.id);
  return entry?.id ? [...list, entry] : list;
}

/** The news list without one entry. Pure. */
function gbPriceNewsDrop(news, id) {
  return (Array.isArray(news) ? news : []).filter(n => n?.id !== id);
}

/* ── price news by hand, and ending news early (2026-11-27) ── */

/** How much news put on by hand may move one kind of goods: steps of 5, up to the news cap. */
const GB_PRICE_NEWS_STEPS = Object.freeze([0.05, 0.10, 0.15, 0.20]);

/** The longest news by hand may run, in days. */
const GB_PRICE_NEWS_HAND_DAYS = 90;

/**
 * One piece of news the GM writes for a town: one kind of goods, dearer or cheaper by up to the news cap, for a
 * number of days, with the reason players read. Errors are lang keys. Pure.
 *
 * @param {{id: string, town: string, type: string, dir: "dearer"|"cheaper", pct: number, days: number, reason: string, now?: number, dayLength?: number}} f
 * @returns {{news: object}|{error: string}}
 */
function gbPriceNewsHand({ id, town, type, dir, pct, days, reason, now = 0, dayLength = GB_MARKET_DAY } = {}) {
  const where = String(town ?? "").trim();
  if (!where) return { error: "PriceNews.Need.Town" };
  if (!GB_PRICE_SHEET_KINDS.includes(type)) return { error: "PriceNews.Need.Kind" };
  const size = Number(pct);
  if (!(size > 0) || size > GB_PRICE_NEWS.cap + 1e-9) return { error: "PriceNews.Need.Size" };
  const n = Math.floor(Number(days));
  if (!(n >= 1) || n > GB_PRICE_NEWS_HAND_DAYS) return { error: "PriceNews.Need.Days" };
  const why = String(reason ?? "").trim();
  if (!why) return { error: "PriceNews.Need.Reason" };
  const at = Number(now) || 0;
  const push = Math.round((dir === "cheaper" ? -size : size) * 1000) / 1000;
  return { news: { id: String(id ?? ""), source: { kind: "hand" }, towns: [where], push: { [type]: push }, say: why, why, at,
    until: at + n * (Number(dayLength) || GB_MARKET_DAY) } };
}

/**
 * A town's news running now, one line per piece, for the GM: each kind it moves and how much (dearer 1, cheaper -1),
 * until when, what players read, the GM's own reason, and whether it came from a feud or by hand. Pure.
 *
 * @param {Array} news
 * @param {string} town
 * @param {number} now
 * @returns {Array<{id: string, source: string, sizes: Array<{type: string, pct: number, dir: number}>, until: number|null, say: string, why: string}>}
 */
function gbPriceNewsLines(news, town, now) {
  if (!town) return [];
  return gbPriceNewsActive(news, now).filter(n => n.towns.includes(town)).map(n => ({
    id: String(n.id ?? ""), source: n.source?.kind === "feud" ? "feud" : "hand",
    sizes: Object.entries(n.push ?? {}).filter(([, p]) => Number(p))
      .map(([type, p]) => ({ type, pct: Math.round(Math.abs(Number(p)) * 100), dir: Number(p) > 0 ? 1 : -1 })),
    until: Number(n.until) > 0 ? Number(n.until) : null, say: String(n.say ?? ""), why: String(n.why ?? n.say ?? "")
  })).filter(l => l.id && l.sizes.length);
}

/**
 * Ending news early in one town: that town taken out of it, and the news gone when no town is left. Other towns a
 * feud is felt in keep it. Pure.
 *
 * @param {Array} news
 * @param {string} id
 * @param {string} town
 * @returns {Array}
 */
function gbPriceNewsEndIn(news, id, town) {
  return (Array.isArray(news) ? news : []).flatMap(n => {
    if (n?.id !== id) return [n];
    const towns = (Array.isArray(n.towns) ? n.towns : []).filter(t => t !== town);
    return town && towns.length ? [{ ...n, towns }] : [];
  });
}

/**
 * The news a town is feeling, as market pressure per item type: negative,
 * because news makes goods dearer and dearer is the market's scarce side.
 * Added up per type and held to the news cap. Pure.
 *
 * @param {Array} news
 * @param {string} town
 * @param {number} now
 * @param {number} [cap]
 * @returns {Object<string, number>}
 */
function gbPriceNewsPressures(news, town, now, cap = GB_PRICE_NEWS.cap) {
  const out = {};
  if (!town) return out;
  for (const n of gbPriceNewsActive(news, now)) {
    // A market day moves both sides of a price by its own rule (gbMarketDayFactors), not as market pressure.
    if (!n.towns.includes(town) || n.source?.kind === "day") continue;
    for (const [type, push] of Object.entries(n.push ?? {})) {
      const p = Number(push) || 0;
      if (p) out[type] = (out[type] ?? 0) - p;
    }
  }
  const c = Math.abs(Number(cap) || 0);
  for (const type of Object.keys(out)) out[type] = Math.round(Math.max(-c, Math.min(c, out[type])) * 1000) / 1000;
  return out;
}

/**
 * Trade and news together, one pressure per type, held to the market's cap
 * and its dead zone, so the shelf and the board read the same number. Pure.
 *
 * @param {Object<string, number>} trade  from gbMarketState
 * @param {Object<string, number>} news   from gbPriceNewsPressures
 * @param {object} [config]
 * @returns {Object<string, number>}
 */
function gbMarketCombine(trade, news, config) {
  const c = { ...GB_MARKET_DEFAULTS, ...(config ?? {}) };
  const out = {};
  for (const source of [trade, news]) {
    for (const [type, p] of Object.entries(source ?? {})) out[type] = (out[type] ?? 0) + (Number(p) || 0);
  }
  for (const type of Object.keys(out)) {
    const capped = Math.max(-c.cap, Math.min(c.cap, out[type]));
    if (Math.abs(capped) < c.deadZone) delete out[type];
    else out[type] = Math.round(capped * 1000) / 1000;
  }
  return out;
}

/**
 * A pressure as the sheet prints it: percent, rounded to 5, positive when
 * dearer (the shop charges more) and negative when cheaper (it pays less).
 * Under the dead zone it is steady, 0; over it, never less than 5. Pure.
 *
 * @param {number} pressure
 * @param {object} [config]
 * @returns {number}
 */
function gbPricePercent(pressure, config) {
  const c = { ...GB_MARKET_DEFAULTS, ...(config ?? {}) };
  const p = Number(pressure) || 0;
  if (Math.abs(p) < c.deadZone) return 0;
  const r = Math.max(5, Math.round(Math.abs(p) * 100 / 5) * 5);
  return p < 0 ? r : -r;
}

/** Every pressure as the sheet prints it, steady ones left off. Pure. */
function gbPricePercents(pressures, config) {
  const out = {};
  for (const [type, p] of Object.entries(pressures ?? {})) {
    const pct = gbPricePercent(p, config);
    if (pct) out[type] = pct;
  }
  return out;
}

/**
 * The town's price sheet: printed each morning, corrected by hand in the
 * day. `state` is what the board keeps: the day it was printed, the figures
 * printed, and each correction since with when it was made. A new day
 * prints what the sheet last said, corrections and all, so a change the
 * board had not been rewritten for is still a correction, not a quiet
 * reprint. `told` is each kind whose price turned (dearer, cheaper or back
 * to usual) for the first time, for a line in Around the market. Pure.
 *
 * @param {object|null} state  { day, printed: {type: pct}, marks: {type: {pct, at}} }
 * @param {Object<string, number>} current  from gbPricePercents
 * @param {{day: number, at: number, kinds?: string[]}} when
 * @returns {{state: object, lines: Array<{type: string, pct: number, was?: number, at?: number}>, steady: string[], told: Array<{type: string, dir: number}>}}
 */
function gbPriceSheet(state, current, { day, at, kinds = GB_PRICE_SHEET_KINDS } = {}) {
  const cur = {};
  for (const [t, v] of Object.entries(current ?? {})) if (Number(v)) cur[t] = Number(v);
  let printed, marks;
  if (!state || typeof state !== "object") { printed = { ...cur }; marks = {}; }
  else if (Number(state.day) !== Number(day)) {
    printed = { ...(state.printed ?? {}) };
    for (const [t, m] of Object.entries(state.marks ?? {})) { if (Number(m?.pct)) printed[t] = Number(m.pct); else delete printed[t]; }
    marks = {};
  } else { printed = { ...(state.printed ?? {}) }; marks = { ...(state.marks ?? {}) }; }

  const order = (t) => { const i = kinds.indexOf(t); return i < 0 ? kinds.length : i; };
  const types = [...new Set([...Object.keys(printed), ...Object.keys(cur)])]
    .sort((x, y) => (order(x) - order(y)) || x.localeCompare(y));
  const nextMarks = {};
  const told = [];
  const lines = types.map(type => {
    const pct = cur[type] ?? 0, was = Number(printed[type]) || 0;
    if (pct === was) return { type, pct };
    const old = marks[type];
    const mark = old && Number(old.pct) === pct ? { pct, at: Number(old.at) || 0 } : { pct, at: Number(at) || 0 };
    nextMarks[type] = mark;
    if (!(old && Number(old.pct) === pct) && Math.sign(pct) !== Math.sign(Number(old?.pct ?? was))) told.push({ type, dir: Math.sign(pct) });
    return { type, pct, was, at: mark.at };
  });
  return {
    state: { day: Number(day) || 0, printed, marks: nextMarks },
    lines,
    steady: kinds.filter(k => !types.includes(k)),
    told
  };
}

/**
 * Whether two sheet states would print the same, for deciding to write. The
 * day matters only while a correction stands. Pure.
 */
function gbPriceSheetSame(a, b) {
  const same = (x, y) => JSON.stringify(Object.entries(x ?? {}).sort()) === JSON.stringify(Object.entries(y ?? {}).sort());
  if (!a || !b) return !a && !b;
  if (!same(a.printed, b.printed)) return false;
  const ma = Object.fromEntries(Object.entries(a.marks ?? {}).map(([k, v]) => [k, `${v?.pct}|${v?.at}`]));
  const mb = Object.fromEntries(Object.entries(b.marks ?? {}).map(([k, v]) => [k, `${v?.pct}|${v?.at}`]));
  if (!same(ma, mb)) return false;
  return !Object.keys(ma).length || Number(a.day) === Number(b.day);
}

Object.assign(globalThis, { GB_NO_TOWN, GB_NOT_A_TOWN, GB_MARKET_DEFAULTS, GB_MARKET_DAY, GB_PRICE_FEUD_PUSH, GB_PRICE_NEWS, GB_PRICE_SHEET_KINDS, GB_PRICE_NEWS_STEPS, GB_PRICE_NEWS_HAND_DAYS });

// ── While the party is away (2026-11-27, Lorekeeper's "While you were away", the owner's look A) ──
//
// Lorekeeper asks, this answers; it never shows a page of its own. When the
// GM's Begin tonight page is built, Lorekeeper calls Hooks "lorekeeper.whileAway"
// with how long the party was away (world time, whole weeks, at most eight),
// the faction clocks that moved and the feuds that flared, and a seed. A shop
// that answers to a faction whose clock moved offers a price change; a shop
// the GM said may shut offers a closure, by chance; restocks that ran on their
// own days and gluts that eased are only said. Off unless the world setting
// "Shops change while the party is away" is on.
//
// The dice come from Lorekeeper's seed, so the page shows the same rolls each
// time it opens. The price change sits on the shop's own buy price, on top of
// the market's per-type rows and whatever the haggle does, and comes off by
// itself when its days are up. Pure, this half.

/** The rules, all of them the GM's to see on the page. */
const GB_AWAY = Object.freeze({
  // A step moved is a sixth on the price, never more than a third either way.
  maxSixths: 2,
  priceDays: 14,
  // A shop that may shut rolls a d6 a week and shuts on a 1, for 1d6 days.
  shutOn: 1,
  // At most this much on one page.
  maxChanges: 3,
  maxNotes: 2
});

/** One die from a seed and a key, the same every time (pure). */
function gbAwayDie(seed, key, sides = 6) {
  let h = 2166136261;
  for (const ch of `${seed}|${key}`) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return ((h >>> 0) % Math.max(1, Math.round(Number(sides)) || 6)) + 1;
}

/** A shop's tie to a faction, or null: { faction, way: "up"|"down" } (pure). */
function gbAwayTie(shop) {
  const tie = shop?.tiedTo;
  if (!tie || typeof tie !== "object" || !String(tie.faction ?? "").trim()) return null;
  return { faction: String(tie.faction), way: tie.way === "down" ? "down" : "up" };
}

/** Sixths held between a third down and a third up (pure). */
function gbAwayClampSixths(n) {
  return Math.max(-GB_AWAY.maxSixths, Math.min(GB_AWAY.maxSixths, Math.round(Number(n) || 0)));
}

/** What a price change multiplies the shop's buy price by: 1 and a sixth, 5/6, and so on (pure). */
function gbAwayMultiplier(sixths) {
  return 1 + gbAwayClampSixths(sixths) / 6;
}

/**
 * The shops' changes for one time away (pure). `shops` are plain records
 * { id, name, town, market, shop } (shop: the grand-bazaar shop flag);
 * `away` is Lorekeeper's payload. Price changes first (a shop whose faction's
 * clock moved: a sixth a step, a third at most), then closures (a d6 a week,
 * shut on a 1, for 1d6 days), at most three in all, one of each kind a shop.
 *
 * @returns {Array<{kind: "price"|"shut", shopId: string, name: string, town: string, faction?: string, sixths?: number, days: number, week?: number}>}
 */
function gbAwayPlan(shops, away) {
  const weeks = Math.max(0, Math.min(8, Math.floor(Number(away?.weeks) || 0)));
  if (!weeks) return [];
  const out = [];
  const moved = new Map();
  for (const m of away?.moves ?? []) {
    const steps = (Number(m?.to) || 0) - (Number(m?.from) || 0);
    if (m?.factionId && steps > 0) moved.set(m.factionId, { name: String(m.name ?? ""), steps: (moved.get(m.factionId)?.steps ?? 0) + steps });
  }
  for (const s of shops ?? []) {
    const tie = gbAwayTie(s?.shop);
    const move = tie ? moved.get(tie.faction) : null;
    if (!move) continue;
    const sixths = (tie.way === "down" ? -1 : 1) * Math.min(GB_AWAY.maxSixths, move.steps);
    out.push({ kind: "price", shopId: s.id, name: s.name, town: s.town ?? "", faction: move.name, sixths, days: GB_AWAY.priceDays });
  }
  for (const s of shops ?? []) {
    if (!s?.shop?.mayShut) continue;
    let week = 0;
    for (let w = 1; w <= weeks && !week; w += 1) if (gbAwayDie(away.seed, `shut|${s.id}|w${w}`) === GB_AWAY.shutOn) week = w;
    if (!week) continue;
    out.push({ kind: "shut", shopId: s.id, name: s.name, town: s.town ?? "", days: gbAwayDie(away.seed, `shut|${s.id}|days`), week });
  }
  return out.slice(0, GB_AWAY.maxChanges);
}

/**
 * What is already so, for the page's notes (pure): the shops that restocked
 * on their own days inside the time away, and the gluts that eased back under
 * the dead zone. `markets` are { town, memory, referenceGp }.
 *
 * @returns {{restocked: string[], eased: Array<{town: string, type: string}>}}
 */
function gbAwayAlreadySo(shops, markets, { worldFrom = 0, worldTo = 0 } = {}, config) {
  const from = Number(worldFrom), to = Number(worldTo);
  const restocked = (shops ?? []).filter(s => {
    const at = Number(s?.shop?.restock?.lastRestockWorldTime);
    return s?.shop?.restock?.mode === "interval" && Number.isFinite(at) && at > from && at <= to;
  }).map(s => s.name);
  const eased = [];
  for (const m of markets ?? []) {
    for (const [type, entry] of Object.entries(m?.memory ?? {})) {
      const at = (when) => gbMarketPressure(gbMarketDecay(entry?.gp, Math.max(0, (when - (Number(entry?.at) || 0)) / GB_MARKET_DAY), config), m.referenceGp, config);
      if (at(from) > 0 && at(to) === 0) eased.push({ town: m.town ?? "", type });
    }
  }
  return { restocked, eased };
}

/**
 * A price change put on a shop (pure): its buy price before (kept, so a second
 * change while one runs never compounds), the sixths in force (a third at most
 * either way, added to one still running) and when it comes off.
 *
 * @param {{sixths: number, until: number, base: number}|null} running  the shop's awayPrice, if any
 * @param {number} current  the shop's buy price modifier now
 * @returns {{awayPrice: {sixths: number, until: number, base: number}, buy: number}}
 */
function gbAwayPriceOn(running, current, sixths, worldTime, days) {
  const live = running && Number(running.until) > Number(worldTime);
  const base = live && Number(running.base) > 0 ? Number(running.base) : (Number(current) > 0 ? Number(current) : 1);
  const total = gbAwayClampSixths((live ? Number(running.sixths) || 0 : 0) + (Number(sixths) || 0));
  const awayPrice = { sixths: total, until: Number(worldTime) + Math.max(1, Number(days) || GB_AWAY.priceDays) * GB_MARKET_DAY, base };
  return { awayPrice, buy: Math.max(0.01, Math.round(base * gbAwayMultiplier(total) * 1000) / 1000) };
}

/**
 * The world clock moved: what a price change asks of the shop (pure). While
 * it runs, a restock that wrote the shop's dial price back is put right again;
 * once its days are up, the price goes back, unless the GM changed it by hand
 * meanwhile, which is theirs. { buy: number|null, drop: boolean }.
 */
function gbAwayPriceStep(awayPrice, current, worldTime) {
  if (!awayPrice) return { buy: null, drop: false };
  const base = Number(awayPrice.base) || 1;
  const wanted = Math.max(0, Math.round(base * gbAwayMultiplier(awayPrice.sixths) * 1000) / 1000);
  const now = Number(current);
  const near = (a, b) => Math.abs(a - b) < 0.0015;
  if (Number(worldTime) >= Number(awayPrice.until)) return { buy: near(now, wanted) ? base : null, drop: true };
  return { buy: near(now, base) && !near(base, wanted) ? wanted : null, drop: false };
}

/**
 * The world clock moved: whether a closure is over (pure). Its days up, a shop
 * still held shut opens; one the GM opened by hand meanwhile is only let go.
 */
function gbAwayShutStep(awayShut, held, worldTime) {
  if (!awayShut) return { open: false, drop: false };
  if (held !== "closed") return { open: false, drop: true };
  if (Number(worldTime) >= Number(awayShut.until)) return { open: true, drop: true };
  return { open: false, drop: false };
}

Object.assign(globalThis, { GB_AWAY });

/* ── market days (idea 9, the owner's look B, 0.180.0): chalked on a slate, corrected by hand ── */

/**
 * The market days a GM can start from. Each moves several kinds of goods (+ dearer, - cheaper), with the line players
 * read on the board and the short word chalked on a shop's slate.
 */
const GB_MARKET_DAY_PRESETS = Object.freeze([
  Object.freeze({ id: "fair", name: "MarketDay.Preset.Fair.Name", say: "MarketDay.Preset.Fair.Say", slate: "MarketDay.Preset.Fair.Slate",
    push: Object.freeze({ consumable: -0.15, tool: -0.10 }), days: 7 }),
  Object.freeze({ id: "shortage", name: "MarketDay.Preset.Shortage.Name", say: "MarketDay.Preset.Shortage.Say", slate: "MarketDay.Preset.Shortage.Slate",
    push: Object.freeze({ weapon: 0.20, equipment: 0.10 }), days: 14 }),
  Object.freeze({ id: "feast", name: "MarketDay.Preset.Feast.Name", say: "MarketDay.Preset.Feast.Say", slate: "MarketDay.Preset.Feast.Slate",
    push: Object.freeze({ consumable: 0.10, loot: 0.10 }), days: 5 })
]);

/** How far ahead a market day may start, and the most a market day may move one kind (both ways). */
const GB_MARKET_DAY_LIMITS = Object.freeze({ aheadDays: 60, cap: 0.30, slateLen: 12, soonDays: 7 });

/**
 * One market day the GM writes for a town: a name, a short slate word, several kinds of goods each dearer or cheaper,
 * a start (days from today) and a length. Errors are lang keys. Pure.
 *
 * @param {{id: string, town: string, name: string, slate?: string, push: Object<string, number>, startDays?: number, days: number, say: string, now?: number, dayLength?: number}} f
 * @returns {{news: object}|{error: string}}
 */
function gbMarketDayMake({ id, town, name, slate = "", push, startDays = 0, days, say, now = 0, dayLength = GB_MARKET_DAY } = {}) {
  const where = String(town ?? "").trim();
  if (!where) return { error: "PriceNews.Need.Town" };
  const title = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!title) return { error: "MarketDay.Need.Name" };
  const moved = {};
  for (const [type, p] of Object.entries(push ?? {})) {
    const v = Math.round((Number(p) || 0) * 1000) / 1000;
    if (!GB_PRICE_SHEET_KINDS.includes(type) || !v) continue;
    if (Math.abs(v) > GB_MARKET_DAY_LIMITS.cap + 1e-9) return { error: "MarketDay.Need.Size" };
    moved[type] = v;
  }
  if (!Object.keys(moved).length) return { error: "MarketDay.Need.Goods" };
  const start = Math.floor(Number(startDays) || 0);
  if (start < 0 || start > GB_MARKET_DAY_LIMITS.aheadDays) return { error: "MarketDay.Need.Start" };
  const n = Math.floor(Number(days));
  if (!(n >= 1) || n > GB_PRICE_NEWS_HAND_DAYS) return { error: "PriceNews.Need.Days" };
  const line = String(say ?? "").trim();
  if (!line) return { error: "PriceNews.Need.Reason" };
  const len = Number(dayLength) || GB_MARKET_DAY;
  const t = Number(now) || 0;
  // A day that starts later starts at that day's dawn of the world clock (its midnight), and runs whole days.
  const from = start ? (Math.floor(t / len) + start) * len : t;
  const word = String(slate ?? "").replace(/\s+/g, " ").trim().slice(0, GB_MARKET_DAY_LIMITS.slateLen) || title.split(" ")[0].slice(0, GB_MARKET_DAY_LIMITS.slateLen);
  return { news: { id: String(id ?? ""), source: { kind: "day" }, name: title, slate: word, towns: [where], push: moved, say: line, why: line,
    at: t, from, until: (start ? from : Math.floor(t / len) * len) + n * len } };
}

/**
 * The market day a town's signs show now: the live one, else the next to start within a week. Pure.
 * @returns {{entry: object, live: boolean, left: number, startsIn: number}|null}  left / startsIn in whole days
 */
function gbMarketDayFor(news, town, now, dayLength = GB_MARKET_DAY) {
  if (!town) return null;
  const len = Number(dayLength) || GB_MARKET_DAY;
  const t = Number(now) || 0;
  const days = (Array.isArray(news) ? news : []).filter(n => n?.source?.kind === "day" && (n.towns ?? []).includes(town) && Number(n.until) > t);
  const live = days.filter(n => !(Number(n.from) > t)).sort((a, b) => Number(a.until) - Number(b.until))[0];
  if (live) return { entry: live, live: true, left: Math.max(1, Math.ceil((Number(live.until) - t) / len)), startsIn: 0 };
  const next = days.sort((a, b) => Number(a.from) - Number(b.from))[0];
  if (!next) return null;
  const startsIn = Math.max(1, Math.floor(Number(next.from) / len) - Math.floor(t / len));
  return startsIn <= GB_MARKET_DAY_LIMITS.soonDays ? { entry: next, live: false, left: 0, startsIn } : null;
}

/** What the town's live market days do to each kind's price, as a factor on both sides (1.2 dearer, 0.85 cheaper). Pure. */
function gbMarketDayFactors(news, town, now) {
  const out = {};
  const t = Number(now) || 0;
  for (const n of Array.isArray(news) ? news : []) {
    if (n?.source?.kind !== "day" || !(n.towns ?? []).includes(town) || Number(n.from) > t || !(Number(n.until) > t)) continue;
    for (const [type, p] of Object.entries(n.push ?? {})) out[type] = (out[type] ?? 1) * (1 + (Number(p) || 0));
  }
  for (const type of Object.keys(out)) {
    out[type] = Math.round(Math.max(1 - GB_MARKET_DAY_LIMITS.cap, Math.min(1 + GB_MARKET_DAY_LIMITS.cap, out[type])) * 1000) / 1000;
    if (out[type] === 1) delete out[type];
  }
  return out;
}

/**
 * A shop's per-type price rows with the market days on them: what the shop charges and what it pays both move, so a
 * fair's cheaper tools are cheaper on the shelf. Pure, and mirrors gbMarketModifiers' rows.
 */
function gbMarketDayRows(rows, factors, knownTypes = []) {
  const byType = new Map((rows ?? []).map(r => [String(r?.type === "custom" ? r?.category : r?.type), { ...r }]));
  for (const [type, f] of Object.entries(factors ?? {})) {
    if (!(f > 0) || f === 1) continue;
    const known = knownTypes.includes(type);
    const row = byType.get(type) ?? { type: known ? type : "custom", category: known ? "" : type, sellPriceModifier: 1, buyPriceModifier: 1 };
    const side = (v) => Math.max(0.01, Math.round((Number(v) > 0 ? Number(v) : 1) * f * 1000) / 1000);
    byType.set(type, { ...row, sellPriceModifier: side(row.sellPriceModifier), buyPriceModifier: side(row.buyPriceModifier) });
  }
  return [...byType.values()];
}

Object.assign(globalThis, { GB_MARKET_DAY_PRESETS, GB_MARKET_DAY_LIMITS });

(globalThis.GB_RAN ??= new Set()).add("scripts/market.js");
