/**
 * grand-bazaar | stolen.js
 *
 * What happens to an item after somebody takes it.
 *
 * Stealing already worked, in that the item moved. What it did not do was leave
 * a mark, so a stolen sword was indistinguishable from a bought one the moment
 * the chat card scrolled away, and the obvious next scene -- selling it -- had
 * nothing to push against.
 *
 * Three rules, and they are all consequences of the same idea:
 *
 *   1. The shop you robbed recognises its own goods. Always. This is not a
 *      setting, because a merchant who cannot recognise the sword off their own
 *      wall is not a character.
 *   2. An honest merchant will not touch hot goods.
 *   3. A fence will, and pays what a fence pays.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

const GB_STOLEN_DEFAULTS = {
  /** What a fence pays, as a fraction of the item's real value. */
  fenceFactor: 0.5,
  /**
   * How an ordinary merchant reacts to hot goods.
   *   "refuse" -- will not buy it, and says why
   *   "notice" -- buys it, but the GM is told
   *   "ignore" -- no one is any the wiser
   */
  ordinary: "refuse",
  /** Whether a mark ever wears off, in days. 0 means never. */
  coolsAfterDays: 0
};

/**
 * @param {object} [config]
 * @returns {object}
 */
function gbStolenConfigWithDefaults(config) {
  return { ...GB_STOLEN_DEFAULTS, ...(config ?? {}) };
}

/**
 * The mark left on a stolen item.
 *
 * The original price is recorded rather than merely discounted, because the
 * item is worth what it is worth; it is only worth less *to a buyer who knows*.
 * Keeping the true figure means a GM can undo this, and means an item stolen
 * twice does not compound its own discount.
 *
 * @param {object} args
 * @param {string} args.merchantUuid
 * @param {string} args.merchantName
 * @param {string} [args.thiefName]
 * @param {number} [args.priceGp]  the item's real value before the mark
 * @param {number} [args.worldTime]
 * @returns {object}
 */
function gbStolenRecord({ merchantUuid, merchantName, thiefName = "", priceGp = 0, worldTime = 0 }) {
  return {
    fromUuid: String(merchantUuid ?? ""),
    fromName: String(merchantName ?? ""),
    thiefName: String(thiefName ?? ""),
    truePriceGp: Number(priceGp) || 0,
    at: Number(worldTime) || 0
  };
}

/**
 * What a fence will offer, rounded to something a person would say out loud.
 * @param {number} priceGp
 * @param {object} [config]
 * @returns {number}
 */
function gbStolenValue(priceGp, config) {
  const c = gbStolenConfigWithDefaults(config);
  const value = (Number(priceGp) || 0) * c.fenceFactor;
  return Math.max(0, Math.round(value * 100) / 100);
}

/**
 * Has the heat gone off?
 * @param {object} record
 * @param {number} worldTime
 * @param {object} [config]
 * @returns {boolean}
 */
function gbStolenHasCooled(record, worldTime, config) {
  const c = gbStolenConfigWithDefaults(config);
  if (!c.coolsAfterDays) return false;
  const elapsed = (Number(worldTime) || 0) - (Number(record?.at) || 0);
  return elapsed >= c.coolsAfterDays * 86400;
}

/**
 * Will this merchant buy this item?
 *
 * @param {object} args
 * @param {object|null} args.record        the mark, or null for honest goods
 * @param {string} args.merchantUuid       who is being offered it
 * @param {boolean} [args.launders]        does this shop deal in hot goods
 * @param {number} [args.worldTime]
 * @param {object} [config]
 * @returns {{allow: boolean, kind: "clean"|"cooled"|"owner"|"fenced"|"refused"|"noticed",
 *            line: string}}
 */
function gbFenceVerdict({ record, merchantUuid, launders = false, worldTime = 0 }, config) {
  const c = gbStolenConfigWithDefaults(config);

  if (!record?.fromUuid) return { allow: true, kind: "clean", line: null };

  // The shop you robbed knows its own stock. Nothing overrides this: not a
  // setting, not a fence, not time. It is the point of marking the item.
  if (record.fromUuid === merchantUuid) {
    return {
      allow: false, kind: "owner",
      line: record.fromName
        ? { key: "Card.Stolen.OwnShelf", data: { shop: record.fromName } }
        : { key: "Card.Stolen.OwnShelfUnknown", data: {} }
    };
  }

  if (gbStolenHasCooled(record, worldTime, c)) {
    return { allow: true, kind: "cooled", line: null };
  }

  if (launders) {
    return {
      allow: true, kind: "fenced",
      line: { key: "Card.Stolen.NoQuestions", data: {} }
    };
  }

  if (c.ordinary === "ignore") return { allow: true, kind: "clean", line: null };
  if (c.ordinary === "notice") {
    return {
      allow: true, kind: "noticed",
      line: record.fromName
      ? { key: "Card.Stolen.Recognised", data: { shop: record.fromName } }
      : { key: "Card.Stolen.RecognisedUnknown", data: {} }
    };
  }

  return {
    allow: false, kind: "refused",
    line: record.fromName
      ? { key: "Card.Stolen.Refused", data: { shop: record.fromName } }
      : { key: "Card.Stolen.RefusedUnknown", data: {} }
  };
}

/**
 * Which of a batch of items a merchant will not take, and why.
 *
 * Batched because Item Piles trades a cart at a time, and refusing the whole
 * sale over one hot item -- while telling the GM which one -- is the behaviour
 * that keeps the transaction and the fiction in agreement.
 *
 * @param {Array<{name: string, record: object|null}>} items
 * @param {object} args
 * @param {object} [config]
 * @returns {{allow: boolean, blocked: Array<{name: string, line: string}>,
 *            noticed: Array<{name: string, line: string}>}}
 */
function gbScreenSale(items, { merchantUuid, launders = false, worldTime = 0 } = {}, config) {
  const blocked = [];
  const noticed = [];

  for (const entry of items ?? []) {
    const verdict = gbFenceVerdict(
      { record: entry?.record, merchantUuid, launders, worldTime }, config);
    if (!verdict.allow) blocked.push({ name: entry?.name ?? "an item", line: verdict.line });
    // Anything allowed that still has something to say. Keyed on the line
    // rather than on the kind, because the kind that was missing here was
    // "fenced": a fence bought hot goods, the line saying so was built, and
    // nothing ever showed it. Measured live -- the GM set up a fence and was
    // never told when it was used, which is the one scene it exists for.
    // "clean" and "cooled" carry no line, so they stay silent by construction.
    else if (verdict.line) noticed.push({ name: entry?.name ?? "an item", line: verdict.line });
  }

  return { allow: blocked.length === 0, blocked, noticed };
}

Object.assign(globalThis, { GB_STOLEN_DEFAULTS });

(globalThis.GB_RAN ??= new Set()).add("scripts/stolen.js");
