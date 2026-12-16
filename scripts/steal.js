/**
 * grand-bazaar | steal.js
 *
 * Pocketing something instead of paying for it.
 *
 * Two things decide whether you can: how easily the thing hides, and how closely
 * it is watched. Weight is the honest measure of the first and price of the
 * second, which is why those are the terms. Both are already on every item.
 *
 * The settlement term deliberately INVERTS the haggle one. A hamlet shopkeeper
 * knows every face in the village, which makes them easy to bargain with and
 * hard to rob; a metropolis is full of strangers and distraction, which is the
 * reverse. Reusing haggle's modifier here would have been convenient and wrong.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Every number the steal rules turn on. Defaults, not law: the settings screen
 * edits all of them, and the functions take a config so any tuning is testable.
 */
const GB_STEAL_DEFAULTS = {
  // Higher than haggling's 15. Talking your way to a discount is ordinary;
  // stealing in front of the owner is not.
  baseDC: 18,
  dcMin: 10,
  dcMax: 35,

  // Concealment, by weight in pounds. A ring is palmed, plate armour is not.
  palmWeight: 1,      palmAdj: 0,
  pocketWeight: 5,    pocketAdj: 3,
  carryWeight: 20,    carryAdj: 7,
  haulAdj: 12,

  // How closely it is watched, by price.
  watchedAt: 100,     watchedAdj: 2,
  guardedAt: 1000,    guardedAdj: 5,
  treasuredAt: 10000, treasuredAdj: 8,

  // Attention. Note the signs are the opposite of haggling's.
  smallSettlementAdj: 3,
  largeSettlementAdj: -2,

  // Who you are to them, and this one is a little dark. A trusted regular is
  // watched less closely than a stranger, so standing makes theft easier as
  // well as haggling. It is true to how shops actually work, and betraying it
  // costs three points, which is the steepest swing in the module.
  standingAdj: 1,

  // Word travelling. A character caught stealing is watched by every other shop
  // in the settlement until the notice against them lapses. Set noticeDays to 0
  // and word never gets round at all, which is how this whole rule is turned
  // off without a switch of its own.
  noticeAdj: 5,
  noticeDays: 7
};

/** The skill a shopkeeper's guard is beaten with. Sleight of Hand, mostly. */
const GB_STEAL_SKILLS = {
  // A crowded bazaar is worked by misdirection more than fingers.
  "exotic-bazaar": "ste",
  tavern: "ste"
};

const GB_STEAL_DEFAULT_SKILL = "slt";

/**
 * @param {string} themeId
 * @returns {string} a dnd5e skill key
 */
function gbStealSkill(themeId) {
  return GB_STEAL_SKILLS[themeId] ?? GB_STEAL_DEFAULT_SKILL;
}

/**
 * Merge a partial config over the defaults, ignoring anything unusable.
 * @param {object} [config]
 * @returns {object}
 */
function gbStealConfigWithDefaults(config) {
  return gbNumericConfig(GB_STEAL_DEFAULTS, config);
}

/**
 * A suggested DC, pre-filled for the GM to accept or overrule.
 *
 * @param {object} args
 * @param {number} args.priceGp
 * @param {number} args.weightLb   an unset weight reads as 0, which is the
 *                                 forgiving direction: rings and gems really do
 *                                 weigh nothing, and price still guards them
 * @param {string} args.wealth
 * @param {object} [config]
 * @returns {number}
 */
function gbSuggestedStealDC({ priceGp = 0, weightLb = 0, wealth = "town", keeperAdj = 0, noticed = false , standing = 0 } = {}, config) {
  const c = gbStealConfigWithDefaults(config);
  let dc = c.baseDC;

  const weight = Math.max(0, Number(weightLb) || 0);
  if (weight <= c.palmWeight) dc += c.palmAdj;
  else if (weight <= c.pocketWeight) dc += c.pocketAdj;
  else if (weight <= c.carryWeight) dc += c.carryAdj;
  else dc += c.haulAdj;

  // The higher price band replaces the lower; they never stack.
  const price = Math.max(0, Number(priceGp) || 0);
  if (price >= c.treasuredAt) dc += c.treasuredAdj;
  else if (price >= c.guardedAt) dc += c.guardedAdj;
  else if (price >= c.watchedAt) dc += c.watchedAdj;

  if (GB_SMALL_SETTLEMENTS.includes(wealth)) dc += c.smallSettlementAdj;
  else if (GB_LARGE_SETTLEMENTS.includes(wealth)) dc += c.largeSettlementAdj;

  // A suspicious keeper watches your hands; a kindly one does not.
  dc += Number(keeperAdj) || 0;

  // And everyone watches the hands of someone they have been warned about.
  if (noticed) dc += Number(c.noticeAdj) || 0;

  // A face they know is a face they stop watching.
  dc -= (Number(c.standingAdj) || 0) * (Number(standing) || 0);

  return Math.max(c.dcMin, Math.min(c.dcMax, Math.round(dc)));
}

/**
 * What the roll means.
 *
 * There is no safe margin: any failure is noticed. That makes stealing a real
 * decision rather than a free attempt, which is the point of having it at all.
 *
 * @param {object} args
 * @param {number} args.total
 * @param {number} args.dc
 * @returns {{outcome: "success"|"caught", margin: number, takesItem: boolean, locksShop: boolean}}
 */
function gbStealOutcome({ total, dc }) {
  const margin = (Number(total) || 0) - (Number(dc) || 0);
  return margin >= 0
    ? { outcome: "success", margin, takesItem: true, locksShop: false }
    : { outcome: "caught", margin, takesItem: false, locksShop: true };
}

/**
 * A line for the chat card.
 * @param {object} result
 * @param {string} itemName
 * @returns {string}
 */
function gbStealSummary(result, itemName) {
  return result.outcome === "success"
    ? { key: "Card.Steal.Success", data: { item: itemName } }
    : { key: "Card.Steal.Caught", data: { item: itemName } };
}

Object.assign(globalThis, { GB_STEAL_DEFAULTS, GB_STEAL_SKILLS, GB_STEAL_DEFAULT_SKILL });

(globalThis.GB_RAN ??= new Set()).add("scripts/steal.js");
