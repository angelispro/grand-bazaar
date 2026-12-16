/**
 * grand-bazaar | haggle.js
 *
 * The haggling rules: what the DC should be, which skill fits the shop, and
 * what a roll does to a price.
 *
 * All of it is pure, because these are the parts worth arguing about and the
 * parts that must behave identically on every client. The socket relay, the GM
 * prompt and the Epic Rolls call live in haggle-ui.js.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Every number the haggle rules turn on, in one place.
 *
 * These are defaults, not law: a GM can retune all of them in settings without
 * touching code, and the functions below take a config so they stay pure and
 * testable against any tuning rather than only the shipped one.
 *
 * The baseline is 5e's medium DC. A level-5 face with proficiency clears it
 * about half the time, which is the point: haggling should be a gamble.
 *
 * Note what is deliberately absent: party level. A DC describes the task, not
 * the challenger, and scaling it with level would cancel exactly the investment
 * that makes a face character good at this. What actually changes as a party
 * levels is what they are buying, and `price` already reads that.
 */
const GB_HAGGLE_DEFAULTS = {
  baseDC: 15,
  dcMin: 5,
  dcMax: 30,

  // Greed, measured by the merchant's own price-to-players multiplier.
  generousBelow: 1.0,   generousAdj: -3,
  steepAt: 1.25,        steepAdj: 3,
  gougingAt: 1.5,       gougingAdj: 5,

  // The other side of the counter. A shop that already pays well is harder to
  // push further; one that lowballs is easier to shame. Measured against its
  // sell modifier, which is the fraction of list it offers a seller.
  paysWellAt: 0.6,      paysWellAdj: 3,
  paysPoorlyBelow: 0.4, paysPoorlyAdj: -3,

  // Competition. A hamlet has none and the merchant knows it.
  smallSettlementAdj: 2,
  largeSettlementAdj: -2,

  // Stakes. Nobody discounts a Holy Avenger the way they discount a torch.
  midPriceAt: 1000,     midPriceAdj: 2,
  highPriceAt: 10000,   highPriceAdj: 5,

  // Who you are to them. The module has tracked a standing from -5 to +5 since
  // v0.30 and fed it into Item Piles prices at two per cent a point, and the DC
  // ignored it entirely: a merchant who had known and liked the party for a year
  // was exactly as hard to talk down as a stranger who walked in that morning.
  standingAdj: 1,

  // Which way you ask. Persuasion is the honest baseline and moves nothing.
  // The other two are easier in the moment and are paid for afterwards, in
  // gbHaggleReputationDelta and in the doubled botch below.
  intimidationAdj: -2,
  deceptionAdj: -2,

  // What a success is worth, and what a botch costs.
  deceptionBotchFactor: 2,

  // The rungs. A haggle is a ladder rather than a single roll: land one and
  // you may take what it gives or push for the next, and a miss on a push
  // loses the lot and ends it. That is what makes the rung a decision instead
  // of a formality -- risking 10 to win 10, then 20 to win 15, against a DC
  // that climbs each time.
  //
  // These replaced a margin ladder that paid an extra 5% per 5 points over the
  // DC. Your reward comes from choosing to push now, not from the dice being
  // generous twice in one roll.
  rung1: 0.10,
  rung2: 0.20,
  rung3: 0.35,
  rungDC: 5,

  // Selling. A sale opens at the shop's own rate and a won haggle climbs these,
  // as points of the LIST price above that rate: 0.05 is five points, so a shop
  // that pays half opens at 50% and climbs to 55, 65 and 70. A miss at any rung
  // leaves the offer where it stood; there is no botch on this side.
  sellRung1: 0.05,
  sellRung2: 0.15,
  sellRung3: 0.20,

  // What a shop can pay sellers in a day before its town's size and its trade
  // multiply it. Not coin on the shop, so a thief cannot take it.
  purseFloor: 10000,
  botchMargin: 5,
  botchPenalty: 0.10
};

/** Settlements with nobody else to buy from. */
const GB_SMALL_SETTLEMENTS = ["hamlet", "village"];

/** Settlements with a rival two streets away. */
const GB_LARGE_SETTLEMENTS = ["city", "metropolis"];

/**
 * Merge a partial config over the defaults, ignoring anything unusable so a
 * half-filled or corrupt setting degrades to the shipped behaviour rather than
 * producing NaN DCs.
 * @param {object} [config]
 * @returns {object}
 */
function gbHaggleConfigWithDefaults(config) {
  return gbNumericConfig(GB_HAGGLE_DEFAULTS, config);
}

/**
 * A GM's numbers over the defaults: only keys the defaults know, and only a
 * real number or a string that is wholly one. Steal's rules read it too.
 *
 * @param {object} defaults
 * @param {object} config
 * @returns {object}
 */
function gbNumericConfig(defaults, config) {
  const merged = { ...defaults };
  for (const [k, v] of Object.entries(config ?? {})) {
    if (!(k in defaults)) continue;
    // Number(null), Number("") and Number(false) are all 0, so a blank or
    // cleared setting would otherwise silently become a base DC of zero.
    // Only a real number, or a string that is entirely one, is accepted.
    const usable = typeof v === "number"
      ? Number.isFinite(v)
      : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v));
    if (usable) merged[k] = Number(v);
  }
  return merged;
}

/**
 * The skill each theme's merchant respects.
 *
 * Persuasion is the default because haggling is persuasion. The exceptions are
 * shops where a different currency of credibility applies: you do not sweet-talk
 * a fence, you convince them you are not worth crossing; and a magic dealer is
 * moved by someone who can prove they know what the thing is worth.
 */
const GB_HAGGLE_SKILLS = {
  "black-market": "dec",
  fence: "dec",
  "magic-shop": "arc",
  scribe: "arc",
  "necromancers-curio": "arc",
  temple: "rel",
  // SW5E's (0.137.0): its Technology is the tech dealer's Arcana, proof you
  // know what the thing is worth.
  "tech-shop": "tec",
  "droid-shop": "tec"
};

/**
 * The skills a GM may pick for a haggle, in the prompt's order. SW5E has no
 * Arcana or Religion; sw5e-module puts Lore and Technology in their place
 * (0.137.0).
 * @param {boolean} sw5e
 * @returns {string[]} dnd5e skill keys
 */
function gbHaggleSkillChoices(sw5e) {
  return sw5e ? ["per", "dec", "lor", "tec", "ins", "itm"] : ["per", "dec", "arc", "rel", "ins", "itm"];
}

/** The default when a theme has no opinion. */
const GB_HAGGLE_DEFAULT_SKILL = "per";

/**
 * The skill to roll against this shop.
 * @param {string} themeId
 * @returns {string} a dnd5e skill key: per, dec, arc, rel, tec
 */
function gbHaggleSkill(themeId, sw5e = false) {
  const skill = GB_HAGGLE_SKILLS[themeId] ?? GB_HAGGLE_DEFAULT_SKILL;
  // SW5E has no Arcana or Religion: a fantasy shop carried into an SW5E world
  // asks for Lore, which sw5e-module puts in their place (0.137.1).
  if (sw5e && (skill === "arc" || skill === "rel")) return "lor";
  return skill;
}

/**
 * A suggested DC, pre-filled for the GM to accept or overrule.
 *
 * Three things make a merchant hard to move, and each maps to something the shop
 * already knows about itself:
 *
 *   greed        a gouging shop has already decided what it thinks the thing is
 *                worth, so its own buy modifier is the honest measure
 *   competition  in a hamlet there is nowhere else to go and the merchant knows it;
 *                in a city there is a rival two streets away
 *   stakes       nobody discounts a Holy Avenger the way they discount a torch
 *
 * @param {object} args
 * @param {number} args.buyMod       the merchant's price-to-players multiplier
 * @param {string} args.wealth       settlement key
 * @param {number} args.priceGp      the item's current price
 * @returns {number} a DC between 5 and 30
 */
function gbSuggestedHaggleDC({ buyMod = 1, wealth = "town", priceGp = 0, keeperAdj = 0,
                              standing = 0, skill = "" } = {}, config) {
  const c = gbHaggleConfigWithDefaults(config);
  let dc = c.baseDC;

  // Selling at list price is FAIR, not generous, so the discount band is
  // strictly below list.
  const greed = Number(buyMod) || 1;
  if (greed < c.generousBelow) dc += c.generousAdj;
  else if (greed >= c.gougingAt) dc += c.gougingAdj;
  else if (greed >= c.steepAt) dc += c.steepAdj;

  if (GB_SMALL_SETTLEMENTS.includes(wealth)) dc += c.smallSettlementAdj;
  else if (GB_LARGE_SETTLEMENTS.includes(wealth)) dc += c.largeSettlementAdj;

  // The high-value bonus replaces the mid one; they never stack.
  const price = Number(priceGp) || 0;
  if (price >= c.highPriceAt) dc += c.highPriceAdj;
  else if (price >= c.midPriceAt) dc += c.midPriceAdj;

  // Who is behind the counter, and how they take being pushed.
  dc += Number(keeperAdj) || 0;

  // And who you are to them. Positive standing lowers the DC, negative raises
  // it, so the whole range is worth ten points at the default of one a point.
  dc -= (Number(c.standingAdj) || 0) * (Number(standing) || 0);

  dc += gbHaggleSkillAdjustment(skill, c);

  return Math.max(c.dcMin, Math.min(c.dcMax, Math.round(dc)));
}

/**
 * The DC to talk a shop UP, rather than down.
 *
 * The mirror of gbSuggestedHaggleDC, and the half of the counter that had no
 * game in it: a party arrives with a dead bandit's armour and six daggers and
 * takes whatever is offered. Everything that made buying hard makes selling
 * hard for the same reasons, which is why the settlement, stakes, keeper,
 * standing and skill terms are shared verbatim.
 *
 * Only the greed term flips, and it flips its meaning rather than its sign. A
 * shop already paying six tenths of list has little room and knows it; one
 * offering three tenths is being shameless and can be told so.
 *
 * @param {object} args
 * @param {number} args.sellMod   what the shop offers, as a fraction of list
 * @param {string} args.wealth
 * @param {number} args.priceGp   the offer being argued over
 * @param {number} [args.keeperAdj]
 * @param {number} [args.standing]
 * @param {string} [args.skill]
 * @param {object} [config]
 * @returns {number}
 */
function gbSuggestedSellDC({ sellMod = 0.5, wealth = "town", priceGp = 0, keeperAdj = 0,
                             standing = 0, skill = "" } = {}, config) {
  const c = gbHaggleConfigWithDefaults(config);
  let dc = c.baseDC;

  const pays = Number(sellMod) || 0;
  if (pays >= c.paysWellAt) dc += c.paysWellAdj;
  else if (pays < c.paysPoorlyBelow) dc += c.paysPoorlyAdj;

  // Nowhere else to sell it is the seller's problem, exactly as nowhere else to
  // buy it is the buyer's.
  if (GB_SMALL_SETTLEMENTS.includes(wealth)) dc += c.smallSettlementAdj;
  else if (GB_LARGE_SETTLEMENTS.includes(wealth)) dc += c.largeSettlementAdj;

  const price = Number(priceGp) || 0;
  if (price >= c.highPriceAt) dc += c.highPriceAdj;
  else if (price >= c.midPriceAt) dc += c.midPriceAdj;

  dc += Number(keeperAdj) || 0;
  dc -= (Number(c.standingAdj) || 0) * (Number(standing) || 0);
  dc += gbHaggleSkillAdjustment(skill, c);

  return Math.max(c.dcMin, Math.min(c.dcMax, Math.round(dc)));
}

/**
 * What asking a different way is worth.
 *
 * Persuasion is the baseline and moves nothing. Leaning on somebody or lying to
 * them is easier in the moment, which is the whole reason a player reaches for
 * it, and both are paid for afterwards rather than here: intimidation costs a
 * point of standing even when it works, and a deception that botches costs
 * double, because being caught lying is worse than being caught pushing.
 *
 * dnd5e's own skill keys, which is what the prompt's dropdown hands back.
 *
 * @param {string} skill
 * @param {object} [config]
 * @returns {number}
 */
function gbHaggleSkillAdjustment(skill, config) {
  const c = gbHaggleConfigWithDefaults(config);
  switch (String(skill ?? "")) {
    case "itm": return Number(c.intimidationAdj) || 0;
    case "dec": return Number(c.deceptionAdj) || 0;
    default: return 0;
  }
}

/**
 * Which rung, clamped to the ladder that exists.
 *
 * @param {number} rung  1-based
 * @param {object} config
 * @returns {number}
 */
function gbRungLadder(config) {
  const c = { ...GB_HAGGLE_DEFAULTS, ...(config ?? {}) };
  // Three flat dials rather than one list, so every rung is a field the rules
  // screen can show and the config merge can vet like any other number. A list
  // would have been the tidier shape and unreachable from the UI.
  const out = [];
  for (const value of [c.rung1, c.rung2, c.rung3]) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) continue;
    // A rung that is no better than the one below it is not a rung, it is the
    // same offer again. This is also how a GM shortens the ladder: set the
    // third equal to the second and there are two.
    if (out.length && n <= out[out.length - 1]) continue;
    out.push(n);
  }
  return out.length ? out : [Number(GB_HAGGLE_DEFAULTS.rung1)];
}

function gbRungNumber(rung, config) {
  const rungs = gbRungLadder(config);
  const n = Math.round(Number(rung) || 1);
  return Math.max(1, Math.min(Math.max(1, rungs.length), n));
}

/**
 * What that rung is worth.
 *
 * @param {number} rung
 * @param {object} config
 * @returns {number} a fraction of the list price
 */
function gbRungDiscount(rung, config) {
  const rungs = gbRungLadder(config);
  return Math.max(0, Number(rungs[gbRungNumber(rung, config) - 1]) || 0);
}

/**
 * The DC of a rung, given the DC the situation set for the first one.
 *
 * Each rung above the first is harder by a fixed step, so the decision to
 * push gets worse as the prize gets better, which is the whole shape of it.
 *
 * @param {number} baseDC  what the situation asked for at rung one
 * @param {number} rung
 * @param {object} config
 * @returns {number}
 */
function gbRungDC(baseDC, rung, config) {
  const c = { ...GB_HAGGLE_DEFAULTS, ...(config ?? {}) };
  const steps = gbRungNumber(rung, c) - 1;
  const dc = (Number(baseDC) || 0) + steps * (Number(c.rungDC) || 0);
  return Math.max(c.dcMin, Math.min(c.dcMax, dc));
}

/**
 * Is there another rung to push for?
 *
 * @param {number} rung
 * @param {object} config
 * @returns {boolean}
 */
function gbHasNextRung(rung, config) {
  const c = { ...GB_HAGGLE_DEFAULTS, ...(config ?? {}) };
  return gbRungNumber(rung, c) < gbRungLadder(c).length;
}

/**
 * What a roll does to a price.
 *
 * Success scales with the margin so a good roll is worth more than a bare pass,
 * but is capped: a natural 20 should feel great without gutting the merchant.
 * A botch moves the price the other way and shuts the shop to further haggling,
 * which is what stops a party rerolling until it works.
 *
 * @param {object} args
 * @param {number} args.total    the check total
 * @param {number} args.dc
 * @param {number} args.priceGp  the price being haggled
 * @returns {{outcome: "success"|"fail"|"botch", margin: number, adjustment: number,
 *            newPriceGp: number, locksShop: boolean}}
 */
function gbHaggleOutcome({ total, dc, priceGp, skill = "", rung = 1 }, config) {
  const c = gbHaggleConfigWithDefaults(config);
  const roll = Number(total) || 0;
  const target = Number(dc) || 0;
  const price = Math.max(0, Number(priceGp) || 0);
  const margin = roll - target;

  // Buying argues a price down. Selling has its own rule: see gbSellHaggle.
  const up = -1;

  if (margin >= 0) {
    // Rounded to whole percentage points: a rung read out of a GM's own config
    // can be 0.30000000000000004, which is harmless in the arithmetic and ugly
    // to anyone reading `adjustment` back out.
    const discount = Math.round(gbRungDiscount(rung, c) * 100) / 100;
    return {
      outcome: "success",
      margin,
      rung: gbRungNumber(rung, c),
      lastRung: !gbHasNextRung(rung, c),
      adjustment: up * discount,
      // Always off the ORIGINAL price, never off the last rung's figure, or
      // the rungs would compound and 10/20/35 would quietly become 10/28/53.
      newPriceGp: gbRoundPrice(price * (1 + up * discount)),
      locksShop: false
    };
  }

  if (margin <= -c.botchMargin) {
    // A lie that fails is worse than a push that fails: they know what you tried.
    const factor = String(skill ?? "") === "dec" ? (Number(c.deceptionBotchFactor) || 1) : 1;
    const penalty = Math.round(c.botchPenalty * factor * 100) / 100;
    return {
      outcome: "botch",
      margin,
      adjustment: -up * penalty,
      newPriceGp: gbRoundPrice(price * (1 - up * penalty)),
      locksShop: true
    };
  }

  return { outcome: "fail", margin, adjustment: 0, newPriceGp: price, locksShop: false };
}

/**
 * The selling ladder: points of list above the shop's own rate, each rung
 * higher than the last. A rung no higher than the one below it ends the ladder,
 * which is also how a GM shortens it.
 *
 * @param {object} [config]
 * @returns {number[]}
 */
function gbSellLadder(config) {
  const c = gbHaggleConfigWithDefaults(config);
  const out = [];
  for (const value of [c.sellRung1, c.sellRung2, c.sellRung3]) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= (out.at(-1) ?? 0)) break;
    out.push(n);
  }
  return out;
}

/**
 * The share of list a shop pays at a rung: its own rate at rung 0, the rate
 * plus the ladder above that, and never more than `max` of list. The counter
 * lifts that to the shelf price when it knows one (review, 0.130.0: Item
 * Piles' Sell tab paid 1.2 of list where the counter stopped at list).
 *
 * @param {number} rate  the shop's sell rate, a fraction of list
 * @param {number} rung  0 for the opening offer
 * @param {object} [config]
 * @param {number} [max]  the most of list it pays: list itself unless told
 * @returns {number}
 */
function gbSellShare(rate, rung, config, max = 1) {
  const ladder = gbSellLadder(config);
  const r = Math.max(0, Math.min(ladder.length, Math.round(Number(rung) || 0)));
  const base = Number(rate) > 0 ? Number(rate) : 0.5;
  return Math.min(max, Math.round((base + (r ? ladder[r - 1] : 0)) * 10000) / 10000);
}

/**
 * What a shop pays, in gp, for one of something at a rung.
 *
 * @param {number} listGp
 * @param {number} rate
 * @param {number} rung
 * @param {object} [config]
 * @param {number} [max]  see gbSellShare
 * @returns {number}
 */
function gbSellOfferGp(listGp, rate, rung, config, max = 1) {
  // Paid to the player, so a split copper rounds up.
  return gbRoundPrice((Number(listGp) || 0) * gbSellShare(rate, rung, config, max), "up");
}

/**
 * The next rung worth haggling for, or null: none left, or one that would pay
 * no more (a shop that already pays near the list price runs out early).
 *
 * @param {number} rate
 * @param {number} rung
 * @param {object} [config]
 * @param {number} [max]  see gbSellShare
 * @returns {number|null}
 */
function gbSellNextRung(rate, rung, config, max = 1) {
  const r = Math.max(0, Math.round(Number(rung) || 0));
  if (r >= gbSellLadder(config).length) return null;
  return gbSellShare(rate, r + 1, config, max) > gbSellShare(rate, r, config, max) ? r + 1 : null;
}

/**
 * A haggle over a sale. A success climbs one rung. A miss, by one or by ten,
 * leaves the offer where it stood, ends the haggling over this item, and shuts
 * the shop to haggling for the day, but the party can still sell at the price
 * it reached. There is no botch: a shop that talks its own offer down is a shop
 * nobody sells to.
 *
 * @param {{total: number, dc: number, rung: number, rate: number, max?: number}} args
 *   max: the offer's own cap (gbSellOffer), so a rung above list the counter
 *   offered is one the haggle knows (review, 0.131.2)
 * @param {object} [config]
 * @returns {{outcome: "success"|"fail", rung: number, done: boolean, locksShop: boolean}}
 */
function gbSellHaggle({ total, dc, rung, rate, max = 1 }, config) {
  const at = Math.max(0, Math.round(Number(rung) || 0));
  const next = gbSellNextRung(rate, at, config, max);
  if (next !== null && (Number(total) || 0) >= (Number(dc) || 0)) {
    return { outcome: "success", rung: next, done: gbSellNextRung(rate, next, config, max) === null, locksShop: false };
  }
  return { outcome: "fail", rung: at, done: true, locksShop: next !== null };
}

/**
 * Today's offer for an item at a shop: the one stored, when it was this shop
 * and this day, or the opening offer again.
 *
 * @param {object|null} stored  {shopUuid, day, rung, done}
 * @param {string} shopUuid
 * @param {number} day
 * @returns {{rung: number, done: boolean}}
 */
function gbSellOfferState(stored, shopUuid, day) {
  if (stored && stored.shopUuid === shopUuid && Number(stored.day) === Number(day)) {
    // The rate the first haggle was quoted on (0.130.0): a haggle moves standing,
    // and standing is in the rate, so the offer would move under its own card.
    const rate = Number(stored.rate);
    return { rung: Math.max(0, Math.round(Number(stored.rung) || 0)), done: !!stored.done,
             rate: Number.isFinite(rate) && rate > 0 ? rate : null };
  }
  return { rung: 0, done: false, rate: null };
}

/** How much bigger a purse is in a bigger place. */
const GB_PURSE_SIZE = Object.freeze({ hamlet: 1, village: 1, town: 1.5, city: 2.5, metropolis: 4 });

/** Trades in costly goods, whose purses are twice the size. */
const GB_PURSE_RICH_TRADES = Object.freeze(["magic-shop", "jeweler", "fence"]);

/**
 * What a shop can pay sellers in a day: the floor, times its town's size,
 * times two for a trade in costly goods. Never below the floor.
 *
 * @param {{wealth?: string, themeId?: string}} shop
 * @param {object} [config]
 * @returns {number}
 */
function gbShopPurseGp({ wealth = "town", themeId = "" } = {}, config) {
  const c = gbHaggleConfigWithDefaults(config);
  const floor = Math.max(0, Number(c.purseFloor) || 0);
  const size = GB_PURSE_SIZE[wealth] ?? GB_PURSE_SIZE.town;
  const trade = GB_PURSE_RICH_TRADES.includes(themeId) ? 2 : 1;
  return Math.round(floor * size * trade);
}

/**
 * What is left of a purse today. It refills each day, so yesterday's spending
 * counts for nothing.
 *
 * @param {number} purseGp
 * @param {{day: number, spent: number}|null} record
 * @param {number} day
 * @returns {number}
 */
function gbPurseLeft(purseGp, record, day) {
  const spent = record && Number(record.day) === Number(day) ? Math.max(0, Number(record.spent) || 0) : 0;
  return Math.max(0, Math.round(((Number(purseGp) || 0) - spent) * 100) / 100);
}

/**
 * The sentence for a sale haggle's card, as a key and its values.
 *
 * @param {{outcome: string, done: boolean}} result  from gbSellHaggle
 * @param {object} data  {item, shop, gp, list, percent}
 * @returns {{key: string, data: object}}
 */
function gbSellCardLine(result, data) {
  if (result?.outcome !== "success") return { key: "Card.Sell.Held", data };
  return { key: result.done ? "Card.Sell.Top" : "Card.Sell.Up", data };
}

/**
 * A price to the copper, the smallest coin there is, so a 10% haggle is 10%
 * off whatever the price. It used to keep whole gold above ten, which made a
 * 15 gp sword's 10% haggle 14 gp: 6.7% off.
 *
 * Where a copper has to be split, it goes the player's way: "down" for a
 * price they pay (the default), "up" for an offer they are paid.
 *
 * @param {number} gp
 * @param {"down"|"up"} [favour]
 * @returns {number}
 */
function gbRoundPrice(gp, favour = "down") {
  // To the copper, or in an SW5E world to the whole credit (gbMoneyStep).
  const per = typeof gbMoneyStep === "function" ? Math.round(1 / gbMoneyStep()) : 100;
  const copper = Math.max(0, Number(gp) || 0) * per;
  const below = Math.floor(copper + 1e-9);
  // Float is close, never exact: 1.005 gp is 100.49999999999999 copper, which
  // is a split copper all the same.
  const split = Math.abs(copper - below - 0.5) < 1e-6;
  const whole = split ? (favour === "up" ? below + 1 : below) : Math.round(copper);
  return whole / per;
}

/**
 * A one-line summary for the chat card.
 * @param {object} result  from gbHaggleOutcome
 * @param {string} itemName
 * Returned as a key and its values rather than a finished sentence, because
 * this file never touches game.i18n: the shell says it, this decides what is
 * said. The same reason the rest of the core hands back data.
 *
 * @returns {{key: string, data: object}}
 */
function gbHaggleSummary(result, itemName, shownGp = null) {
  const data = {
    item: itemName,
    percent: Math.round(Math.abs(result.adjustment) * 100),
    // The price on the shelf when it is known (playtest, 0.130.0): the list
    // figure under it is not what the player pays once the shop's markup is on.
    price: Number.isFinite(Number(shownGp)) && shownGp !== null ? Number(shownGp) : result.newPriceGp
  };
  switch (result.outcome) {
    case "success": return { key: "Card.Haggle.Success", data };
    case "botch": return { key: "Card.Haggle.Botch", data };
    default: return { key: "Card.Haggle.NoMovement", data };
  }
}

/**
 * A note on who rolls, kept because it cost two wrong fixes to learn.
 *
 * It is NOT this module's decision. Epic Rolls shows its roll UI on every
 * client and lets the character's owner roll their own dice; the `users` target
 * of Socket.routeRequest only picks who HOSTS the ceremony, and hosting must be
 * a GM because the Conclude button is hidden from players.
 *
 * The symptom that looked like "the GM is being asked to roll" was neither of
 * those: the response came back in a shape the module could not read, and it
 * fell through to a GM-side actor.rollSkill(). See gbReadRollResponse.
 */

/**
 * Who is at the counter: the first candidate who is not a shop.
 *
 * Asked in order (the user's own character, then the tokens they have
 * selected), and a shop is never the answer. Found live: a GM who opens a shop
 * by double-clicking its token has selected the shop, and the counter took the
 * shop for the character. It haggled with itself.
 *
 * @param {object} merchant  the shop being shopped at
 * @param {Array<{actor: object, isShop: boolean}>} candidates  in the order they are asked
 * @returns {object|null} the actor, or null when there is nobody but shops
 */
function gbShopperFrom(merchant, candidates) {
  for (const candidate of candidates ?? []) {
    const actor = candidate?.actor;
    if (!actor || candidate.isShop) continue;
    if (actor === merchant || (actor.id && actor.id === merchant?.id)) continue;
    return actor;
  }
  return null;
}

Object.assign(globalThis, {
  GB_HAGGLE_DEFAULTS, GB_SMALL_SETTLEMENTS, GB_LARGE_SETTLEMENTS, GB_HAGGLE_SKILLS, GB_HAGGLE_DEFAULT_SKILL,
  GB_PURSE_SIZE, GB_PURSE_RICH_TRADES
});

(globalThis.GB_RAN ??= new Set()).add("scripts/haggle.js");
