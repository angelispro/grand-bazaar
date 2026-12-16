/**
 * grand-bazaar | order.js
 *
 * Asking a shop to get something in.
 *
 * The want list runs one way: the shop wants a thing and the party carries it
 * there. The inverse is what a party actually asks for at a counter, and the
 * module had no answer to it. "I need a Cloak of Elvenkind" got a shrug.
 *
 * This is the other half of the counter for goods, the way selling was the
 * other half for money. A shop quotes a price and a number of days, takes a
 * deposit up front, and the thing arrives on the clock.
 *
 * What a shop can get is not what a shop has. A hamlet smith can send word
 * downriver for a breastplate; it cannot conjure a Holy Avenger, and the
 * settlement's own rarity ceiling is what says so. Reach beyond that ceiling
 * and the answer is no, which is a better scene than a number.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How ordering behaves, all of it a GM's to retune. */
const GB_ORDER_DEFAULTS = {
  // A special order costs more than something already on the shelf. The shop is
  // sending word, fronting money and taking the risk of being left with it.
  markup: 1.25,

  // Taken up front and kept if the party never comes back. A quarter is enough
  // to make the decision real without being a second purchase.
  depositFraction: 0.25,

  // Days before it arrives, by how hard the thing is to find.
  daysCommon: 3,
  daysUncommon: 7,
  daysRare: 14,
  daysVeryRare: 30,
  daysLegendary: 60,

  // Somewhere with roads and rivals gets things faster.
  hamletDays: 6, villageDays: 3, townDays: 0, cityDays: -2, metropolisDays: -3,

  // A shop that likes you puts your order at the top of the pile.
  standingDays: -1,

  // Never instant, however well liked and however common.
  minDays: 1
};

/** The ladder, worst to best, so a ceiling can be compared against. */
const GB_RARITY_ORDER = Object.freeze(["", "common", "uncommon", "rare", "veryRare", "legendary", "artifact"]);

/**
 * Can this settlement's shops source that at all?
 *
 * @param {string} rarity
 * @param {string} ceiling  the settlement's maxRarity
 * @returns {boolean}
 */
function gbWithinReach(rarity, ceiling) {
  const want = GB_RARITY_ORDER.indexOf(String(rarity ?? "").trim() || "common");
  const most = GB_RARITY_ORDER.indexOf(String(ceiling ?? "legendary").trim() || "legendary");
  if (want < 0 || most < 0) return true;
  return want <= most;
}

/**
 * Is this catalogue row a thing a shop could actually send for?
 *
 * Three gates. The settlement's rarity ceiling is the hard one: a hamlet cannot
 * find a Holy Avenger however much a party offers. The theme's own item types
 * are the soft one, because a blacksmith sending downriver for a spellbook is a
 * different shop.
 *
 * The third gate is a price, and it is the one the generator has always had and
 * this list did not. An item the compendium prices at nothing is never a bargain
 * -- it is a trap ("Collapsing Roof"), a parent entry standing in for a family
 * ("Belt of Giant Strength", "Ammunition (Varies)"), a part of another item (the
 * Handy Haversack's pouches), a Deck of Many Things card, or an Unarmed Strike.
 * Sixty-four of them sit in the 2024 packs. Ordering one costs a deposit of a
 * quarter of nothing, so it arrives free, and a Belt of Giant Strength for free
 * is not a shop.
 *
 * @param {object} entry     catalogue row
 * @param {Set<string>} types  the theme's item types; empty means no opinion
 * @param {string} ceiling   the settlement's maxRarity
 * @returns {boolean}
 */
function gbIsOrderable(entry, types, ceiling, kinds = null) {
  if (!entry || entry.isSpell) return false;
  if (!((Number(entry.priceGp) || 0) > 0)) return false;
  if (types?.size && !types.has(entry.type)) return false;
  // A theme that names the kinds it sells within a type orders only those
  // (0.137.1): an SW5E arms dealer sends for blasters, not lightsabers.
  const within = kinds?.[entry.type];
  if (within && typeof within === "object" && !(String(entry.subtype ?? "").toLowerCase() in within)) return false;
  return gbWithinReach(entry.rarity, ceiling);
}

/**
 * What a shop could plausibly send for, in the order a list wants them.
 *
 * @param {object[]} entries  catalogue rows
 * @param {string[]} itemTypes  the theme's item types
 * @param {string} ceiling    the settlement's maxRarity
 * @returns {object[]}
 */
function gbOrderable(entries, itemTypes, ceiling, kinds = null) {
  const types = new Set(itemTypes ?? []);
  // The same thing at the same price once (0.150.0): dnd5e's items pack has
  // two Bags of Sand, and the list showed both.
  const seen = new Set();
  return (entries ?? [])
    .filter(e => gbIsOrderable(e, types, ceiling, kinds))
    .filter(e => {
      const key = `${e.normName ?? String(e.name ?? "").toLowerCase()}|${Number(e.priceGp) || 0}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/**
 * The quote: what it costs, what is wanted now, and how long.
 *
 * @param {object} args
 * @param {number} args.priceGp   the item's list price
 * @param {string} [args.rarity]
 * @param {string} [args.wealth]  the settlement
 * @param {number} [args.standing]
 * @param {object} [config]
 * @returns {{priceGp: number, depositGp: number, balanceGp: number, days: number}}
 */
function gbOrderQuote({ priceGp = 0, rarity = "common", wealth = "town", standing = 0 } = {}, config) {
  const c = { ...GB_ORDER_DEFAULTS, ...(config ?? {}) };

  const list = Math.max(0, Number(priceGp) || 0);
  // To the copper, or the whole credit in an SW5E world (gbMoneyStep, 0.137.1).
  const per = typeof gbMoneyStep === "function" ? Math.round(1 / gbMoneyStep()) : 100;
  const total = Math.round(list * (Number(c.markup) || 1) * per) / per;
  const deposit = Math.round(total * (Number(c.depositFraction) || 0) * per) / per;

  const byRarity = {
    common: c.daysCommon, uncommon: c.daysUncommon, rare: c.daysRare,
    veryRare: c.daysVeryRare, legendary: c.daysLegendary
  }[String(rarity ?? "").trim() || "common"] ?? c.daysCommon;

  const byPlace = {
    hamlet: c.hamletDays, village: c.villageDays, town: c.townDays,
    city: c.cityDays, metropolis: c.metropolisDays
  }[String(wealth ?? "town")] ?? 0;

  const days = Math.max(
    Number(c.minDays) || 1,
    Math.round(byRarity + byPlace + (Number(c.standingDays) || 0) * (Number(standing) || 0))
  );

  return {
    priceGp: total,
    depositGp: deposit,
    balanceGp: Math.round((total - deposit) * per) / per,
    days
  };
}

/**
 * A standing order, in the shape the ledger and the clock already read.
 *
 * Deliberately the same field names as a commission where they mean the same
 * thing: `state`, `dueWorldTime` and `actorUuid` are what the sweep and the
 * ledger key off, and an order that spelled them differently would need a
 * second sweep and a second ledger.
 *
 * @param {object} args
 * @returns {object}
 */
function gbOrderRecord({
  id, actorUuid, actorName, merchantUuid, merchantName,
  itemUuid, itemName, rarity, quote, dueWorldTime
} = {}) {
  return {
    id: String(id ?? ""),
    kind: "order",
    actorUuid: String(actorUuid ?? ""),
    actorName: String(actorName ?? ""),
    merchantUuid: String(merchantUuid ?? ""),
    merchantName: String(merchantName ?? ""),
    itemUuid: String(itemUuid ?? ""),
    itemName: String(itemName ?? ""),
    rarity: String(rarity ?? ""),
    priceGp: Number(quote?.priceGp) || 0,
    depositGp: Number(quote?.depositGp) || 0,
    balanceGp: Number(quote?.balanceGp) || 0,
    days: Number(quote?.days) || 0,
    dueWorldTime: Number(dueWorldTime) || 0,
    state: "in-progress"
  };
}

/**
 * Which orders the clock has caught up with.
 * @param {object[]} records
 * @param {number} worldTime
 * @returns {object[]}
 */
function gbOrdersDue(records, worldTime) {
  const now = Number(worldTime) || 0;
  return (Array.isArray(records) ? records : []).filter(r =>
    r?.kind === "order" && r?.state === "in-progress" && (Number(r.dueWorldTime) || 0) <= now);
}

Object.assign(globalThis, { GB_ORDER_DEFAULTS, GB_RARITY_ORDER });

(globalThis.GB_RAN ??= new Set()).add("scripts/order.js");
