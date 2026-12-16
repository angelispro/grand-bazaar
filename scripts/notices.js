/**
 * grand-bazaar | notices.js
 *
 * Word travelling after a theft.
 *
 * Being caught stealing already cost you the shop you were caught in: it locks,
 * and the keeper's standing towards you drops. What it did not cost you was
 * anything anywhere else, so a party could work their way along a street
 * getting caught in every shop in turn, each one surprised afresh. A market is
 * a place where people talk to each other. That is most of what a market is.
 *
 * So a caught theft posts a notice against that character in that settlement.
 * While it stands, every other shop in the same settlement watches them: the
 * suggested DC goes up, and the GM is told why rather than left to wonder where
 * the number came from.
 *
 * Three deliberate limits:
 *
 *   1. It is per CHARACTER, not per party. The rogue got caught; the cleric did
 *      not. Sharing the blame would be a different and much harsher rule, and
 *      the GM can always apply it by hand.
 *   2. It is per SETTLEMENT. A shop that does not say where it is cannot hear
 *      anything, and nothing travels between towns.
 *   3. It LAPSES. A permanent mark is a punishment; a temporary one is a
 *      complication, and a complication is what makes the next scene.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * One notice: this character, in this settlement, from this day.
 *
 * The shop is recorded for the sentence the GM reads, not for any rule. Which
 * shop it was stops mattering the moment word is out.
 *
 * @param {object} args
 * @param {string} args.settlement
 * @param {string} args.actorUuid
 * @param {string} [args.actorName]
 * @param {string} [args.shopName]   where it happened
 * @param {number} [args.worldTime]
 * @returns {object}
 */
function gbNoticeRecord({ settlement, actorUuid, actorName = "", shopName = "", worldTime = 0 }) {
  return {
    settlement: String(settlement ?? ""),
    actorUuid: String(actorUuid ?? ""),
    actorName: String(actorName ?? ""),
    shopName: String(shopName ?? ""),
    at: Number(worldTime) || 0
  };
}

/**
 * Whether a notice still stands.
 *
 * A `noticeDays` of 0 means word never gets round at all, which is how a GM
 * turns the whole rule off without a separate switch.
 *
 * @param {object} record
 * @param {number} worldTime
 * @param {object} [config]  the steal config; noticeDays lives there
 * @returns {boolean}
 */
function gbNoticeStands(record, worldTime, config) {
  const days = Number(gbStealConfigWithDefaults(config).noticeDays) || 0;
  if (!days) return false;
  if (!record?.settlement || !record?.actorUuid) return false;

  const elapsed = (Number(worldTime) || 0) - (Number(record.at) || 0);
  // A notice from the future is a clock that was wound back. Treat it as
  // standing rather than lapsed: the GM moved the clock, not the thief.
  return elapsed < days * 86400;
}

/**
 * The notice against this character here, or null.
 *
 * The most recent one wins when there are several, because that is the one
 * whose clock has run least and the one the GM most likely means.
 *
 * @param {object[]} list
 * @param {object} args
 * @param {string} args.settlement
 * @param {string} args.actorUuid
 * @param {number} [worldTime]
 * @param {object} [config]
 * @returns {object|null}
 */
function gbNoticeAgainst(list, { settlement, actorUuid } = {}, worldTime = 0, config) {
  if (!settlement || !actorUuid) return null;

  const standing = (list ?? []).filter(r =>
    r?.settlement === settlement &&
    r?.actorUuid === actorUuid &&
    gbNoticeStands(r, worldTime, config));

  if (!standing.length) return null;
  return standing.reduce((newest, r) => (r.at > newest.at ? r : newest));
}

/**
 * Drop the notices nobody remembers any more.
 *
 * Called on the way out of writing one, so the list cannot grow without limit
 * over a long campaign. Nothing else ever removes a record.
 *
 * @param {object[]} list
 * @param {number} worldTime
 * @param {object} [config]
 * @returns {object[]}
 */
function gbPrunedNotices(list, worldTime, config) {
  return (list ?? []).filter(r => gbNoticeStands(r, worldTime, config));
}

/**
 * How many days a notice has left to run, for the GM's sentence.
 * @param {object} record
 * @param {number} worldTime
 * @param {object} [config]
 * @returns {number} whole days, at least 1 while it still stands
 */
function gbNoticeDaysLeft(record, worldTime, config) {
  const days = Number(gbStealConfigWithDefaults(config).noticeDays) || 0;
  if (!days) return 0;
  const elapsed = (Number(worldTime) || 0) - (Number(record?.at) || 0);
  const left = (days * 86400 - elapsed) / 86400;
  return left > 0 ? Math.max(1, Math.ceil(left)) : 0;
}

(globalThis.GB_RAN ??= new Set()).add("scripts/notices.js");
