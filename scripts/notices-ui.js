/**
 * grand-bazaar | notices-ui.js
 *
 * Where notices live, and who writes them.
 *
 * World-level rather than a flag on the shop, for the same reason commissions
 * are: a notice is about a settlement, not about one merchant, and it has to
 * outlive the shop that raised it. Delete the fishmonger you were caught in and
 * the street still remembers you.
 */

/**
 * @returns {object[]}
 */
function gbAllNotices() {
  const list = gbSetting("notices", []);
  return Array.isArray(list) ? list : [];
}

/**
 * @param {object[]} list
 * @returns {Promise<void>}
 */
async function gbSaveNotices(list) {
  await game.settings.set(GB_ID, "notices", Array.isArray(list) ? list : []);
}

/**
 * Put out word about a character, after they were caught.
 *
 * Silent when the shop does not say where it is: a notice with no settlement
 * would apply nowhere and match nothing, so writing one would only grow the
 * list. Silent too when the rule is switched off.
 *
 * @param {Actor} merchant
 * @param {Actor} actor
 * @returns {Promise<object|null>} the notice, if one went out
 */
async function gbPostNotice(merchant, actor) {
  if (!gbResponsibleGM()) return null;

  const rules = gbStealRules();
  if (!(Number(rules.noticeDays) || 0)) return null;

  const settlement = gbShopTown(merchant); // one meaning of town (0.173.0): never the no-town mark
  if (!settlement || !actor?.uuid) return null;

  const worldTime = game.time?.worldTime ?? 0;
  const notice = gbNoticeRecord({
    settlement, actorUuid: actor.uuid, actorName: actor.name,
    shopName: merchant?.name ?? "", worldTime
  });

  // Pruned on the way in, because nothing else ever removes one and a long
  // campaign would otherwise carry every theft it had ever seen.
  await gbSaveNotices([...gbPrunedNotices(gbAllNotices(), worldTime, rules), notice]);
  return notice;
}

/**
 * The notice standing against this character at this shop, or null.
 *
 * @param {Actor} merchant
 * @param {Actor} actor
 * @returns {object|null}
 */
function gbNoticeAtShop(merchant, actor) {
  const settlement = gbShopTown(merchant); // one meaning of town (0.173.0): never the no-town mark
  if (!settlement || !actor?.uuid) return null;

  return gbNoticeAgainst(gbAllNotices(), { settlement, actorUuid: actor.uuid },
                         game.time?.worldTime ?? 0, gbStealRules());
}

/**
 * Every notice still standing, for the GM to look at in one place.
 *
 * Gathered by settlement, because that is the unit a GM forgives: the street
 * stops talking about it, not one shop at a time.
 *
 * @returns {Array<{settlement: string, who: string[], days: number}>}
 */
function gbStandingNotices() {
  const worldTime = game.time?.worldTime ?? 0;
  const rules = gbStealRules();
  const standing = gbAllNotices().filter(r => gbNoticeStands(r, worldTime, rules));

  const bySettlement = new Map();
  for (const r of standing) {
    if (!bySettlement.has(r.settlement)) bySettlement.set(r.settlement, []);
    bySettlement.get(r.settlement).push(r);
  }

  return [...bySettlement.entries()].map(([settlement, rows]) => ({
    settlement,
    who: [...new Set(rows.map(r => r.actorName).filter(Boolean))],
    // The longest memory in the place is the one that decides when it is over.
    days: Math.max(...rows.map(r => gbNoticeDaysLeft(r, worldTime, rules)))
  })).sort((a, b) => a.settlement.localeCompare(b.settlement));
}

/**
 * The line the GM reads above the DC, explaining where the extra came from.
 *
 * Worth the sentence: a DC that silently moved by five is a DC the GM will
 * overrule, because from their side it just looks wrong.
 *
 * @param {object} notice
 * @returns {string} already localised, or "" when nothing is standing
 */
function gbNoticeLine(notice) {
  if (!notice) return "";

  const days = gbNoticeDaysLeft(notice, game.time?.worldTime ?? 0, gbStealRules());
  // The shop where it happened may since have been deleted or renamed, so the
  // sentence has to work without it.
  return notice.shopName
    ? gbT("Steal.Noticed", { shop: notice.shopName, days })
    : gbT("Steal.NoticedElsewhere", { days });
}

/**
 * Clear every notice in a settlement, or all of them.
 *
 * Offered because a GM will want it: the party makes amends, the guard is
 * bribed, a season passes off screen.
 *
 * @param {string} [settlement]  all settlements when omitted
 * @returns {Promise<number>} how many were dropped
 */
async function gbClearNotices(settlement = null) {
  const list = gbAllNotices();
  const kept = settlement ? list.filter(r => r?.settlement !== settlement) : [];
  const dropped = list.length - kept.length;
  if (dropped) await gbSaveNotices(kept);
  return dropped;
}

(globalThis.GB_RAN ??= new Set()).add("scripts/notices-ui.js");
