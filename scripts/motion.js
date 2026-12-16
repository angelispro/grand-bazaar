/**
 * grand-bazaar | motion.js
 *
 * Inked motion (0.152.0, the owner's pick B of three for every module, values in
 * ~/Game/docs/inked-motion.md): paper and ink. A receipt unrolls, its lines dry
 * in, a wax seal presses down and the coins ink in last; a haggle's verdict is
 * stamped; harvest yields ink in row by row; a finished commission unrolls with
 * a pen line under the item's name. In an Item Piles shop window a row that
 * sells out drains away and the buyer's purse inks to its new value.
 *
 * Only transform, opacity, clip-path and a short blur move. A card plays once,
 * the first time this client draws it and only while it is new (under 4 s
 * old), so a reload, a re-render or an edited message never replays it. The
 * Motion setting (Full / Off) and the device's reduce-motion choice both turn
 * it off through one helper, gbCalm(); off, every card is drawn as it ends.
 *
 * The ink ledger (0.163.0, the owner's pick of three for the shop counter)
 * builds on that in three beats. Buying: the receipt's lines write themselves
 * left to right, each coin of the price stamps on as an ink seal, and the Paid
 * seal lands last. Haggling: a pair of scales is drawn in pen strokes on the
 * verdict's card and tips toward whoever won, further the more they won by.
 * Restocking: in a shop window that is open, a pen runs down the shelf and the
 * new rows ink in behind it.
 *
 * The shop's hand (2026-11, the owner's pick of three for each moment) moves
 * the rest of the counter. A clean steal: the thing lifts off the card's line
 * and drops into the thief's pouch, which pulls shut. A caught one: an eye
 * opens and looks at the thief, red ink bleeds under a Watched stamp, and
 * every open window on that shop gets a band saying it is done haggling. A
 * haggle: the scales rock toward one side and the other before they settle,
 * the winner's weight drops into their pan, and a losing haggler's coin is
 * thrown off. A price a haggle moves on the shelf is struck and written again.
 * Stolen goods refused at the counter: a pen through the thing's name. At the
 * sell counter the offer turns over to its new figure, and a sale's coins
 * slide into the seller's purse.
 *
 * The decision and the timings are pure (tested in tests/motion-0152.test.mjs,
 * tests/ink-ledger-0163.test.mjs and tests/shop-hand.test.mjs); the hooks at
 * the bottom only read the page.
 */

/** The shared values, in seconds (inked-motion.md). */
const GB_INK = Object.freeze({
  fresh: 8000,       // ms: a card older than this is drawn still (a slow screen draws a new card 2 s or more late)
  unroll: 0.6,
  ink: 0.55,
  stagger: 0.25,
  lastRow: 1.2,      // the last row's delay never passes this
  pen: 0.5,
  penAfter: 0.55,    // the pen starts this long after the card
  seal: 0.45,
  drain: 0.4,
  moment: 1.8        // a whole moment stays under this
});

/**
 * The ink ledger's own values (0.163.0), in seconds unless said. The shared
 * ones above stay as the spec has them.
 */
const GB_LEDGER = Object.freeze({
  write: 0.35,       // a receipt's line writing itself, left to right
  writeAt: 0.2,      // the first line
  writeStep: 0.2,    // between lines, closer when there are many
  writeLast: 0.55,   // the last line starts by this
  coin: 0.3,         // a coin's seal landing
  coinAfter: 0.3,    // the first coin, after the last line starts: as it finishes writing
  coinStep: 0.15,    // between coins, closer when there are many
  coinSpan: 0.3,     // every coin starts within this
  sealAfter: 0.2,    // the Paid seal, after the last coin starts
  tipMin: 4,         // degrees: won by nothing
  tipMax: 12,        // degrees: won by tipFull or more
  tipFull: 10,       // the margin that tips it all the way
  sweep: 1.1,        // the pen down the shelf
  sweepAt: 0.05,     // when it starts
  fade: 0.3,         // the pen's line fading once it is done
  armed: 15000       // ms a restock's new rows are waited for (a big shelf on a hosted world takes a while to arrive)
});

/**
 * The shop's hand (2026-11), in seconds: when each part of a steal, a refusal
 * and a haggle's scales starts, and for how long. Each moment ends by 1.8 s.
 */
const GB_HAND = Object.freeze({
  rowStep: 0.15,     // a steal card's lines, closer than a receipt's
  pouchAt: 0.15,     // the thief's pouch drawn, bottom up
  pouch: 0.4,
  flightAt: 0.6,     // the stolen thing lifts off its line, arcs over and drops into the pouch
  flight: 0.85,
  cinch: 0.3,        // the pouch pulls shut as it lands
  lidAt: 0.45,       // a caught thief: the eye drawn
  lid: 0.4,
  openAt: 0.5,       // the eye opening
  open: 0.7,
  irisAt: 0.95,
  iris: 0.28,
  lookAt: 1.15,      // the eye turning to the thief
  look: 0.26,
  bleedAt: 1.25,     // red ink under the stamp
  bleed: 0.5,
  strikeAt: 0.8,     // refused stolen goods: a pen through the thing's name
  strike: 0.35,
  stroke: 0.2,       // the scales drawn quickly: post, beam, pans
  swingAt: 0.4,      // then rocked and settled
  swing: 0.95,
  dropAt: 1.08,      // the winner's weight drops into their pan
  drop: 0.26,
  lostAt: 0.3,       // a losing haggler's coin drops into their own pan, and is thrown off as the beam swings away
  lost: 0.94,
  joltAt: 1.2,       // an insulted shop: the card jolts
  jolt: 0.34,
  verdictSeal: 1.35, // the stamp, as the scales come to rest
  pushAt: 1.45,      // the push for more slides in
  push: 0.3,
  band: 0.7,         // a shop window's band bleeding in
  price: 0.3,        // a shelf price: the pen through the old one
  priceWrite: 0.4,   // the new one writing in
  priceRule: 0.45,   // a double rule under it, then gone
  priceRuleFade: 0.3
});

/** The moments a card can be. `data-gb-moment` on a card names one. */
const GB_INK_MOMENTS = Object.freeze(["paid", "sold", "verdict", "yield", "made", "lifted", "caught", "refused"]);

/** The seal's word, by moment, and by verdict for a haggle. */
const GB_INK_SEALS = Object.freeze({
  paid: "Motion.Seal.Paid",
  sold: "Motion.Seal.Sold",
  ok: "Motion.Seal.Agreed",
  maybe: "Motion.Seal.NoDeal",
  no: "Motion.Seal.Refused",
  caught: "Motion.Seal.Watched",
  refused: "Motion.Seal.Refused"
});

/**
 * Whether motion is off: the Motion setting says Off, or the device asks for
 * reduced motion. Pure; gbCalm reads both.
 *
 * @param {string} choice   "full" | "off"
 * @param {boolean} reduced prefers-reduced-motion: reduce
 * @returns {boolean}
 */
function gbCalmFrom(choice, reduced) {
  return choice === "off" || !!reduced;
}

/** The one off switch: the client's Motion setting and its reduce-motion choice. */
function gbCalm() {
  let reduced = false;
  try { reduced = !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { reduced = false; }
  return gbCalmFrom(typeof gbSetting === "function" ? gbSetting("motion", "full") : "full", reduced);
}

/**
 * Whether a card plays its moment as it is drawn: the first time this client
 * draws it, while it is new, and motion is on. A clock a little behind the
 * server's (a negative age) still counts as new; one far off does not.
 *
 * @param {object} p
 * @param {boolean} p.first  this client has not drawn the message before
 * @param {number} p.age     ms since the message was made
 * @param {boolean} p.calm   gbCalm()
 * @returns {boolean}
 */
function gbInkPlays({ first, age, calm }) {
  const ms = Number(age);
  return !!first && !calm && Number.isFinite(ms) && ms < GB_INK.fresh && ms > -GB_INK.fresh;
}

/**
 * Which moment a card is. Our own cards say so (`data-gb-moment`); an Item
 * Piles trade card is a purchase when one of our shops sold and a sale when one
 * bought. Anything else is no moment and is left alone.
 *
 * @param {object} p
 * @param {string} [p.moment]     the card's data-gb-moment
 * @param {boolean} [p.shopSold]  an Item Piles card whose source is our shop
 * @param {boolean} [p.shopBought] an Item Piles card whose target is our shop
 * @returns {string|null}
 */
function gbInkMomentOf({ moment = "", shopSold = false, shopBought = false } = {}) {
  if (GB_INK_MOMENTS.includes(moment)) return moment;
  if (shopSold) return "paid";
  if (shopBought) return "sold";
  return null;
}

/**
 * The seal's lang key: Paid or Sold on a receipt, the verdict on a haggle,
 * none on the others.
 *
 * @param {string} moment
 * @param {string} [verdict]  "ok" | "maybe" | "no"
 * @returns {string|null}
 */
function gbInkSealKey(moment, verdict = "") {
  if (moment === "paid" || moment === "sold" || moment === "caught" || moment === "refused") return GB_INK_SEALS[moment];
  if (moment === "verdict") return GB_INK_SEALS[verdict] ?? null;
  return null;
}

/** A haggle's outcome as a verdict: struck, held, or the shop insulted. */
function gbInkVerdict(outcome) {
  return { success: "ok", fail: "maybe", botch: "no" }[outcome] ?? "maybe";
}

const gbInkRound = (s) => Math.round(s * 1000) / 1000;

/**
 * When each part of a moment starts, in seconds. Rows stagger by 0.25 s, closer
 * when there are many, so the last row never starts after its cap. Every
 * moment ends by 1.8 s.
 *
 * The shop's hand (2026-11): a verdict with scales draws them quickly, rocks
 * them toward one side and the other and settles them, drops the winner's
 * weight in, and is stamped as they come to rest; a losing haggler's coin is
 * thrown off (`lost`), an insulted shop's card jolts (`jolt`) and a push for
 * more slides in last (`push`). A steal's card unrolls with its lines and
 * then the thing flies into the pouch (`lifted`) or the eye opens on the
 * thief (`caught`); refused stolen goods are struck through (`refused`). The
 * parts that are the hand's own are in `hand`, each [start, seconds].
 *
 * A receipt (0.163.0) unrolls, its lines write themselves one after another,
 * each coin of the price stamps on, and the seal lands last. A receipt that
 * only gained a line (`more`: Item Piles adds a second purchase to the first
 * one's card) writes the new lines and stamps their coins, and nothing else
 * moves. A verdict with scales draws them in three strokes, tips them, and is
 * stamped as they settle; one without is stamped at once, as before.
 *
 * @param {string} moment
 * @param {number} [rows]  how many rows ink in or write
 * @param {object} [extra]
 * @param {number} [extra.coins]   how many coins stamp on (a receipt)
 * @param {boolean} [extra.scales] the card has scales to draw (a verdict)
 * @param {boolean} [extra.more]   only new lines on a receipt already drawn
 * @param {boolean} [extra.lost]   a verdict the shop won: the haggler's coin is thrown off
 * @param {boolean} [extra.jolt]   a verdict that insulted the shop: the card jolts
 * @param {boolean} [extra.push]   a verdict with a push for more: it slides in last
 * @returns {{unroll: boolean, write: boolean, rows: number[], seal: number|null, coins: number[]|null,
 *   pen: number|null, scales: {post: number, beam: number, pans: number, tip: number}|null,
 *   hand?: Object<string, number[]|null>}|null}
 */
function gbInkSchedule(moment, rows = 0, { coins = 0, scales = false, more = false, lost = false, jolt = false, push = false } = {}) {
  const count = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const n = count(rows);
  const spread = (length, start, last, most) => {
    const step = length > 1 ? Math.min(most, (last - start) / (length - 1)) : 0;
    return Array.from({ length }, (_, i) => gbInkRound(start + i * step));
  };
  const staggered = (start, last) => spread(n, start, last, GB_INK.stagger);
  const none = { unroll: false, write: false, rows: [], seal: null, coins: null, pen: null, scales: null };
  switch (moment) {
    case "paid":
    case "sold": {
      const first = more ? GB_LEDGER.sweepAt : GB_LEDGER.writeAt;
      const at = spread(n, first, first + (GB_LEDGER.writeLast - GB_LEDGER.writeAt), GB_LEDGER.writeStep);
      const lastLine = at.at(-1) ?? first;
      const firstCoin = lastLine + GB_LEDGER.coinAfter;
      const stamps = spread(count(coins), firstCoin, firstCoin + GB_LEDGER.coinSpan, GB_LEDGER.coinStep);
      // Without a coin to wait for, the seal follows the lines as it always did.
      const seal = more ? null : gbInkRound(stamps.length ? stamps.at(-1) + GB_LEDGER.sealAfter : lastLine + 0.3);
      return { ...none, unroll: !more, write: true, rows: at, coins: stamps, seal };
    }
    case "verdict": {
      if (!scales) return { ...none, seal: 0.15 };
      // Drawn quickly so the rocking has time: post, beam, pans, then the swing (the owner's pick B, 2026-11).
      const h = GB_HAND;
      const drawn = { post: 0, beam: gbInkRound(0.6 * h.stroke), pans: gbInkRound(1.25 * h.stroke), tip: h.swingAt };
      const hand = {
        drop: [h.dropAt, h.drop],
        lost: lost ? [h.lostAt, h.lost] : null,
        jolt: jolt ? [h.joltAt, h.jolt] : null,
        push: push ? [h.pushAt, h.push] : null
      };
      // Stamped as the beam comes to rest, so the scales say it first.
      return { ...none, scales: drawn, seal: h.verdictSeal, hand };
    }
    case "lifted": {
      const h = GB_HAND;
      return { ...none, unroll: true, rows: spread(n, 0.1, 0.4, h.rowStep),
        hand: { pouch: [h.pouchAt, h.pouch], flight: [h.flightAt, h.flight], cinch: [gbInkRound(h.flightAt + h.flight), h.cinch] } };
    }
    case "caught": {
      const h = GB_HAND;
      return { ...none, unroll: true, rows: spread(n, 0.15, 0.45, h.rowStep), seal: h.bleedAt,
        hand: { lid: [h.lidAt, h.lid], open: [h.openAt, h.open], iris: [h.irisAt, h.iris], look: [h.lookAt, h.look], bleed: [h.bleedAt, h.bleed] } };
    }
    case "refused":
      return { ...none, unroll: true, write: true, rows: spread(n, GB_LEDGER.writeAt, 0.4, GB_LEDGER.writeStep), seal: 1.1,
        hand: { strike: [GB_HAND.strikeAt, GB_HAND.strike] } };
    case "yield":
      return { ...none, rows: staggered(0.1, GB_INK.lastRow) };
    case "made":
      return { ...none, unroll: true, pen: GB_INK.penAfter };
    default:
      return null;
  }
}

/** When a schedule's last part finishes, in seconds. */
function gbInkEnds(schedule) {
  if (!schedule) return 0;
  const row = schedule.write ? GB_LEDGER.write : GB_INK.ink;
  const ends = [schedule.unroll ? GB_INK.unroll : 0,
    ...schedule.rows.map(d => d + row),
    ...(schedule.coins ?? []).map(d => d + GB_LEDGER.coin),
    schedule.seal == null ? 0 : schedule.seal + GB_INK.seal,
    schedule.pen == null ? 0 : schedule.pen + GB_INK.pen,
    schedule.scales ? schedule.scales.tip + GB_HAND.swing : 0,
    ...Object.values(schedule.hand ?? {}).filter(Boolean).map(([at, s]) => at + s)];
  return gbInkRound(Math.max(...ends));
}

/**
 * Each coin of a price in a line of text, so a receipt can stamp them on one
 * by one: "34 gp, 3 sp" is two coins, "15GP 1SP" (Item Piles' own spelling)
 * two, "1,200 gp" one, "15 cr" one. Each with where it sits, [start, end), and
 * which coin it is, in lower case.
 *
 * @param {string} text
 * @returns {Array<{start: number, end: number, coin: string}>}
 */
function gbInkCoinParts(text) {
  const re = /\d[\d,]*(?:\.\d+)?\s?(pp|gp|ep|sp|cp|cr)\b/gi;
  return [...String(text ?? "").matchAll(re)].map(m => ({ start: m.index, end: m.index + m[0].length, coin: m[1].toLowerCase() }));
}

/**
 * How a card plays as it is drawn: whole (`from` 0) the first time, while it
 * is new; only its new lines when a receipt this client has drawn comes back
 * longer; or not at all (null). Calm is always not at all.
 *
 * @param {object} p
 * @param {number} [p.before]  rows this client drew for the message last time; undefined when never
 * @param {number} p.rows      rows it has now
 * @param {number} p.age       ms since the message was made
 * @param {boolean} p.calm     gbCalm()
 * @param {string} p.moment
 * @returns {{from: number}|null}
 */
function gbInkHow({ before, rows, age, calm, moment }) {
  if (gbInkPlays({ first: before === undefined, age, calm })) return { from: 0 };
  const receipt = moment === "paid" || moment === "sold";
  if (receipt && !calm && Number.isInteger(before) && Number(rows) > before) return { from: before };
  return null;
}

/**
 * How far the scales tip, in degrees, and which way: below zero toward the
 * character (the left pan sinks), above toward the shop (the right). A win by
 * nothing still tips a little; a margin of ten or more tips all the way. A
 * card that does not say its margin tips half way.
 *
 * @param {string} verdict  "ok" (the character won) | "maybe" | "no"
 * @param {number} margin   the roll less its DC, either sign
 * @returns {number}
 */
function gbInkTip(verdict, margin) {
  const by = Math.abs(Number(margin));
  const share = margin === null || margin === "" || !Number.isFinite(by) ? 0.5 : Math.min(by, GB_LEDGER.tipFull) / GB_LEDGER.tipFull;
  const degrees = Math.round((GB_LEDGER.tipMin + share * (GB_LEDGER.tipMax - GB_LEDGER.tipMin)) * 10) / 10;
  return verdict === "ok" ? -degrees : degrees;
}

/**
 * The pen's ease (inked-motion.md's pen, cubic-bezier(.5, 0, .3, 1)) read
 * backwards: the share of the sweep's time at which the pen has covered
 * `share` of the shelf. A row inks in when the pen reaches it, so its delay is
 * this share of the sweep.
 *
 * @param {number} share  0 to 1 of the way down
 * @returns {number} 0 to 1 of the sweep's time
 */
function gbInkPenReaches(share) {
  const p = Math.min(1, Math.max(0, Number(share) || 0));
  const bezier = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let low = 0, high = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (bezier(0, 1, mid) < p) low = mid; else high = mid;
  }
  return gbInkRound(bezier(0.5, 0.3, (low + high) / 2));
}

/**
 * Where the pen runs: from the first new row to the last, kept inside the
 * part of the shelf that shows. Null when no new row shows at all.
 *
 * @param {Array<{top: number, bottom: number}>} rows  the new rows, in page pixels
 * @param {{top: number, bottom: number}} shelf        the part of the shelf that shows
 * @returns {{top: number, height: number}|null}
 */
function gbInkSweepSpan(rows, shelf) {
  const list = (rows ?? []).filter(r => Number.isFinite(r?.top) && Number.isFinite(r?.bottom));
  if (!list.length || !shelf) return null;
  const top = Math.max(shelf.top, Math.min(...list.map(r => r.top)));
  const bottom = Math.min(shelf.bottom, Math.max(...list.map(r => r.bottom)));
  return bottom - top >= 4 ? { top, height: bottom - top } : null;
}

/**
 * When each new row inks in, in seconds: as the pen passes its middle. A row
 * above the span starts with the pen, one below (scrolled out of sight) as it
 * finishes. Rows that arrive after the pen set off (`elapsed`) are not kept
 * waiting for a pen that has passed.
 *
 * @param {Array<{top: number, bottom: number}>} rows
 * @param {{top: number, height: number}|null} span  gbInkSweepSpan's
 * @param {number} [elapsed]  seconds since this window's pen set off
 * @returns {number[]}
 */
function gbInkSweepDelays(rows, span, elapsed = 0) {
  const late = Math.max(0, Number(elapsed) || 0);
  return (rows ?? []).map((r) => {
    const share = span ? ((r.top + r.bottom) / 2 - span.top) / span.height : 0;
    return gbInkRound(Math.max(0, GB_LEDGER.sweepAt + GB_LEDGER.sweep * gbInkPenReaches(share) - late));
  });
}

/**
 * Whether a row drawn in a shop window is one a restock just brought: the
 * shop is waiting for new rows, this one was not on the shelf before (or was
 * named as back in stock), and this window has not inked it already.
 *
 * @param {object} p
 * @param {{until: number, known: Set<string>, back: Set<string>}|null} p.restock  the shop's restock, if one is awaited
 * @param {string} p.uuid   the row's item
 * @param {number} p.now    ms
 * @param {boolean} p.done  this window has inked this item for this restock
 * @param {boolean} p.calm  gbCalm()
 * @returns {boolean}
 */
function gbInkRowIsNew({ restock, uuid, now, done, calm }) {
  if (calm || done || !restock || !uuid || now > restock.until) return false;
  return restock.back.has(uuid) || !restock.known.has(uuid);
}

// ── On the page ────────────────────────────────────────────────────────────

/**
 * Messages this client has drawn, each with how many rows it had then, so a
 * re-render never replays one and a receipt that gained a line plays only it.
 */
const GB_INK_DRAWN = new Map();

/** Item Piles' shop rows as drawn, a Set by the item's uuid, for the drain. */
const GB_INK_ROWS = new Map();

/** Whether an actor is one of this module's shops. */
function gbInkIsShop(actor) {
  return !!foundry.utils.getProperty(actor ?? {}, `flags.${GB_ID}.shop`);
}

/** A document by uuid, or null; never throws. */
function gbInkFrom(uuid) {
  try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; }
}

/**
 * A chat card as it is drawn: which moment it is, dressed for it, and played
 * when it is new (or, a receipt that gained a line, its new lines only).
 *
 * @param {ChatMessage} message
 * @param {HTMLElement} html
 */
function gbInkCard(message, html) {
  if (!html?.querySelector) return;
  let card = html.querySelector(".grand-bazaar-report[data-gb-moment]");
  let moment = card ? gbInkMomentOf({ moment: card.dataset.gbMoment }) : null;
  if (!moment) {
    card = html.querySelector(".item-piles-chat-card");
    const trade = foundry.utils.getProperty(message ?? {}, "flags.item-piles.data");
    if (!card || !trade?.source) return;
    moment = gbInkMomentOf({ shopSold: gbInkIsShop(gbInkFrom(trade.source)), shopBought: gbInkIsShop(gbInkFrom(trade.target)) });
  }
  if (!moment) return;

  const id = message?.id ?? "";
  const before = id ? GB_INK_DRAWN.get(id) : undefined;
  if (id) GB_INK_DRAWN.set(id, gbInkRows(card, moment).length);

  const parts = gbInkDress(card, moment);
  const how = gbInkHow({ before, rows: parts.rows.length, age: Date.now() - Number(message?.timestamp ?? 0), calm: gbCalm(), moment });
  if (how) gbInkPlay(card, moment, parts, how.from);
}

/**
 * Dress a card for its moment: the seal, the pen line, each coin marked, the
 * scales on a verdict that says its margin. Drawn still, it keeps them all, so
 * an old card and a played one end the same.
 *
 * @param {HTMLElement} card
 * @param {string} moment
 * @returns {{rows: HTMLElement[], coins: HTMLElement[], scales: HTMLElement|null}}
 */
function gbInkDress(card, moment) {
  card.classList.add("gb-ink", `gb-ink-${moment}`);
  const rows = gbInkRows(card, moment);
  const verdict = card.dataset.gbVerdict || "maybe";
  if (moment === "verdict") card.classList.add(`gb-ink-verdict-${verdict}`);

  const sealKey = gbInkSealKey(moment, card.dataset.gbVerdict);
  if (sealKey) {
    const seal = document.createElement("span");
    seal.className = `gb-ink-seal gb-ink-seal-${moment === "verdict" ? verdict : moment === "caught" || moment === "refused" ? "no" : "wax"}`;
    seal.setAttribute("aria-hidden", "true");
    seal.textContent = gbT(sealKey);
    card.prepend(seal);
  }
  if (moment === "made") card.querySelector("strong")?.classList.add("gb-ink-pen");
  // The shop's hand (2026-11): a pouch for what was lifted, an eye on a thief, a pen through a refused name.
  if (moment === "lifted") gbInkLifted(card);
  if (moment === "caught") card.querySelector(":scope > .gb-ink-seal")?.after(gbInkEye());
  if (moment === "refused") gbInkStruck(card);
  const coins = moment === "paid" || moment === "sold" ? gbInkCoins(card) : [];

  // A haggle's card that says how the roll went (0.163.0); an older one has no scales.
  let scales = null;
  if (moment === "verdict" && card.dataset.gbMargin !== undefined) {
    scales = gbInkScales({
      tip: gbInkTip(verdict, card.dataset.gbMargin), verdict,
      left: card.dataset.gbScaleLeft ?? "", right: card.dataset.gbScaleRight ?? ""
    });
    // Above the push for more, which is the card's last word.
    const push = card.querySelector(".gb-haggle-push");
    push?.classList.add("gb-ink-push");
    const warning = push?.previousElementSibling?.matches?.(".gb-report-meta") ? push.previousElementSibling : push;
    if (warning) warning.before(scales); else card.append(scales);
  }
  return { rows, coins, scales };
}

/**
 * Play a dressed card: each part told when to start, then the play class. It
 * comes off again when the moment has ended, so a card hidden and shown again
 * (the sidebar's tabs) is drawn as it ended and never plays twice.
 *
 * @param {HTMLElement} card
 * @param {string} moment
 * @param {{rows: HTMLElement[], coins: HTMLElement[], scales: HTMLElement|null}} parts
 * @param {number} [from]  rows before this one are already on the page (a receipt that gained a line)
 */
function gbInkPlay(card, moment, parts, from = 0) {
  const rows = parts.rows.slice(from);
  const coins = from ? parts.coins.filter(coin => rows.some(row => row.contains(coin))) : parts.coins;
  const schedule = gbInkSchedule(moment, rows.length, {
    coins: coins.length, scales: !!parts.scales, more: from > 0,
    lost: !!parts.scales?.querySelector(".gb-ink-lost"),
    jolt: card.classList.contains("gb-ink-verdict-no"),
    push: !!card.querySelector(".gb-ink-push")
  });
  if (!schedule) return;
  const began = performance.now();
  const at = (el, s, name = "--gb-ink-at") => { if (el && s != null) el.style.setProperty(name, `${s}s`); };
  rows.forEach((row, i) => { row.classList.add("gb-ink-row"); at(row, schedule.rows[i]); });
  coins.forEach((coin, i) => { coin.classList.add("gb-ink-stamp"); at(coin, schedule.coins[i]); });
  at(card.querySelector(".gb-ink-seal"), schedule.seal);
  at(card.querySelector(".gb-ink-pen"), schedule.pen);
  if (parts.scales && schedule.scales) {
    at(parts.scales.querySelector(".gb-ink-post"), schedule.scales.post);
    at(parts.scales.querySelector(".gb-ink-foot"), schedule.scales.post);
    at(parts.scales.querySelector(".gb-ink-arm"), schedule.scales.beam);
    at(parts.scales.querySelector(".gb-ink-pivot"), schedule.scales.beam);
    for (const pan of parts.scales.querySelectorAll(".gb-ink-pan, .gb-ink-sides")) at(pan, schedule.scales.pans);
    at(parts.scales, schedule.scales.tip, "--gb-ink-tip-at");
  }
  // Each part of the shop's hand reads its own start off the card.
  for (const [part, when] of Object.entries(schedule.hand ?? {})) if (when) at(card, when[0], `--gb-hand-${part}`);
  if (schedule.hand?.flight) gbInkFly(card, schedule.hand.flight[0], began);
  card.classList.add("gb-ink-play");
  if (from > 0) card.classList.add("gb-ink-more");
  // The moment heard as well as seen (sounds, 2026-11-26): every client that plays the card hears it.
  if (typeof gbSound === "function") gbInkSounds(moment, schedule);
  setTimeout(() => card.classList.remove("gb-ink-play", "gb-ink-more", "gb-ink-fly"), Math.round((gbInkEnds(schedule) + 0.3) * 1000));
}

/**
 * What a card's moment sounds like, on the same schedule as it moves: the pen under the lines as they write, a coin
 * set down for each coin of the price, the seal pressed, the scales rocking to rest, the pouch's drawstring.
 * @param {string} moment
 * @param {object} schedule  gbInkSchedule's
 */
function gbInkSounds(moment, schedule) {
  const rows = schedule.write ? schedule.rows : [];
  if (rows.length) gbSound("pen", { delay: rows[0], dur: Math.max(0.5, rows.at(-1) - rows[0] + 0.4) });
  for (const at of schedule.coins ?? []) gbSound("coin", { delay: at });
  if (schedule.scales) gbSound("scales", { delay: schedule.scales.tip });
  if (schedule.hand?.cinch) gbSound("cinch", { delay: schedule.hand.cinch[0] });
  if (schedule.seal != null) gbSound("stamp", { delay: schedule.seal });
}

/** The rows that ink in, by moment. */
function gbInkRows(card, moment) {
  if (moment === "yield") return [...card.querySelectorAll(".gb-harvest-parts > li, .gb-report-rare")];
  if (moment === "lifted" || moment === "caught" || moment === "refused") {
    return [...card.children].filter(el => !el.matches(".gb-ink-seal, .gb-ink-eye, .gb-ink-pouch, .gb-ink-tag"));
  }
  if (moment === "paid" || moment === "sold") {
    // Item Piles' card: its heading, then a line per thing; ours: its lines.
    const lines = card.matches(".item-piles-chat-card")
      ? card.querySelectorAll(":scope > .item-piles-chat-card-title, :scope > ul > li")
      : card.querySelectorAll(":scope > :not(.gb-ink-seal)");
    return [...lines];
  }
  return [];
}

/**
 * Each coin of a receipt's prices, in a span of its own that carries the
 * coin's mark and stamps on: "34 gp, 3 sp" is two. Found in the words, on
 * Item Piles' card and on ours; a price of Item Piles' in a currency this does
 * not know is one coin, whole.
 */
function gbInkCoins(card) {
  const found = [];
  // Item Piles' card keeps its prices in labels of their own; a thing's name there is never read for coins.
  const prices = [...card.querySelectorAll(".item-piles-chat-price")];
  const texts = [];
  for (const root of card.matches(".item-piles-chat-card") ? prices : [card]) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest(".gb-ink-seal, .gb-ink-coin")) texts.push(node);
    }
  }
  for (const node of texts) {
    const here = [];
    for (const { start, end, coin } of gbInkCoinParts(node.nodeValue).reverse()) {
      const amount = node.splitText(start);
      amount.splitText(end - start);
      const span = document.createElement("span");
      span.className = `gb-ink-coin gb-c-${coin}`;
      amount.replaceWith(span);
      span.append(amount);
      here.unshift(span);
    }
    found.push(...here);
  }
  for (const label of prices) {
    if (label.querySelector(".gb-ink-coin")) continue;
    label.classList.add("gb-ink-coin");
    found.push(label);
  }
  // In reading order, so they stamp on down the receipt.
  return found.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

/**
 * A pair of scales in pen strokes: a post on its foot, a beam on a pivot and
 * a pan hung from each end, the character's on the left and the shop's on the
 * right, with their names beneath. The beam is turned by `--gb-tip` and each
 * pan turned back by as much, so the pans hang straight; the stylesheet does
 * both. The winner's pan carries a weight and their name is marked.
 *
 * @param {object} p
 * @param {number} p.tip      gbInkTip's degrees
 * @param {string} p.verdict  "ok" | "maybe" | "no"
 * @param {string} [p.left]   the character's name
 * @param {string} [p.right]  the shop's name
 * @returns {HTMLElement}
 */
function gbInkScales({ tip, verdict, left = "", right = "" }) {
  const svgEl = (name, attrs = {}, cls = "") => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (cls) node.setAttribute("class", cls);
    return node;
  };
  const wrap = document.createElement("div");
  wrap.className = `gb-ink-scales gb-ink-scales-${verdict}`;
  wrap.setAttribute("aria-hidden", "true");
  wrap.style.setProperty("--gb-tip", `${tip}deg`);

  const svg = svgEl("svg", { viewBox: "0 0 120 62", width: 120, height: 62, focusable: "false" });
  svg.append(svgEl("line", { x1: 60, y1: 56, x2: 60, y2: 12 }, "gb-ink-post"), svgEl("line", { x1: 46, y1: 57, x2: 74, y2: 57 }, "gb-ink-foot"));
  const beam = svgEl("g", {}, "gb-ink-beam");
  beam.append(svgEl("line", { x1: 22, y1: 12, x2: 98, y2: 12 }, "gb-ink-arm"), svgEl("circle", { cx: 60, cy: 12, r: 2.6 }, "gb-ink-pivot"));
  const won = tip < 0 ? "left" : "right";
  for (const [side, x] of [["left", 22], ["right", 98]]) {
    const pan = svgEl("g", {}, `gb-ink-pan gb-ink-pan-${side}`);
    pan.append(svgEl("path", { d: `M${x} 12 L${x - 11} 34 M${x} 12 L${x + 11} 34 M${x - 13} 34 L${x + 13} 34 M${x - 13} 34 A13 8 0 0 0 ${x + 13} 34` }));
    if (side === won) pan.append(svgEl("circle", { cx: x, cy: 30, r: 3.4 }, "gb-ink-weight"));
    // A haggler who lost: their coin, thrown off as the beam swings to the shop. Unseen at rest (2026-11).
    else if (side === "left") pan.append(svgEl("circle", { cx: x, cy: 30, r: 3.4 }, "gb-ink-lost gb-c-gp"));
    beam.append(pan);
  }
  svg.append(beam);
  wrap.append(svg);

  if (left || right) {
    const sides = document.createElement("div");
    sides.className = "gb-ink-sides";
    for (const [side, name] of [["left", left], ["right", right]]) {
      const span = document.createElement("span");
      span.className = side === won ? "gb-ink-won" : "";
      span.textContent = name;
      sides.append(span);
    }
    wrap.append(sides);
  }
  return wrap;
}

// ── The shop's hand on a card (2026-11) ─────────────────────────────────────

/** An SVG element with its attributes and class. */
function gbInkSvg(name, attrs = {}, cls = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (cls) node.setAttribute("class", cls);
  return node;
}

/**
 * A clean steal's card: the thief's pouch, drawn in pen, and the stolen thing
 * as a small tag that will fly into it. The tag is never seen at rest.
 *
 * @param {HTMLElement} card
 */
function gbInkLifted(card) {
  const pouch = gbInkSvg("svg", { viewBox: "0 0 44 44", width: 44, height: 44, focusable: "false", "aria-hidden": "true" }, "gb-ink-pouch");
  const bag = gbInkSvg("g", {}, "gb-ink-pouch-bag");
  bag.append(gbInkSvg("path", { d: "M16 16 C6 22 3 41 22 41 C41 41 38 22 28 16" }), gbInkSvg("path", { d: "M17 23 C14 28 14 33 16 36 M25 22 C27 26 27 29 26 32" }, "gb-ink-faint"));
  // The gathered mouth, its cord tied across and the cord's two ends hanging.
  const neck = gbInkSvg("g", {}, "gb-ink-pouch-neck");
  neck.append(gbInkSvg("path", { d: "M16 16 C15 11 13 9 11 6 Q16 8 18 5 Q20 8 22 5 Q24 8 26 5 Q28 8 33 6 C31 9 29 11 28 16" }),
    gbInkSvg("path", { d: "M15 16 Q22 19 29 16 M29 16 Q35 18 34 24 M29 16 Q32 20 30 25" }));
  pouch.append(bag, neck);
  card.prepend(pouch);
  const name = String(card.dataset.gbItem ?? "").trim();
  if (!name) return;
  const tag = document.createElement("span");
  tag.className = "gb-ink-tag";
  tag.setAttribute("aria-hidden", "true");
  tag.textContent = name;
  card.append(tag);
}

/** An eye drawn in pen, open at rest and looking left, toward the thief's name on the card's first line. */
function gbInkEye() {
  const eye = gbInkSvg("svg", { viewBox: "0 0 60 32", width: 58, height: 31, focusable: "false", "aria-hidden": "true" }, "gb-ink-eye");
  const upper = gbInkSvg("g", {}, "gb-ink-lid-upper");
  upper.append(gbInkSvg("path", { d: "M5 16 Q30 0 55 16" }));
  const iris = gbInkSvg("g", {}, "gb-ink-iris");
  iris.append(gbInkSvg("circle", { cx: 30, cy: 16, r: 7 }), gbInkSvg("circle", { cx: 23, cy: 16, r: 3 }, "gb-ink-pupil"));
  eye.append(gbInkSvg("path", { d: "M5 16 Q30 32 55 16" }), upper, iris);
  return eye;
}

/** Refused stolen goods: a pen through the thing's name, the card's first bold. */
function gbInkStruck(card) {
  const name = card.querySelector("strong");
  if (!name || name.querySelector(".gb-ink-strike")) return;
  name.classList.add("gb-ink-struck");
  const line = document.createElement("i");
  line.className = "gb-ink-strike";
  line.setAttribute("aria-hidden", "true");
  name.append(line);
}

/**
 * The stolen thing's flight, from the line that says it was lifted to the
 * thief's pouch. The card is not on the page yet as it is drawn, so its places
 * are measured on the frames after; a card that is not shown (the sidebar is
 * on another tab) gets no flight.
 *
 * @param {HTMLElement} card
 * @param {number} at     seconds after the play began
 * @param {number} began  performance.now() as it began
 */
function gbInkFly(card, at, began) {
  let tries = 0;
  const place = () => {
    const tag = card.querySelector(":scope > .gb-ink-tag");
    const pouch = card.querySelector(":scope > .gb-ink-pouch");
    if (!tag || !pouch) return;
    const own = card.getBoundingClientRect();
    if (!card.isConnected || !own.width) { if (tries++ < 20) requestAnimationFrame(place); return; }
    const late = (performance.now() - began) / 1000 - at;
    if (late > 0.2) return;
    const from = (card.querySelector(".gb-ok") ?? card.lastElementChild).getBoundingClientRect();
    const to = pouch.getBoundingClientRect();
    const route = gbInkFlight(own, from, to, tag.offsetWidth, tag.offsetHeight);
    for (const [key, px] of Object.entries(route)) card.style.setProperty(`--gb-fly-${key}`, `${px}px`);
    card.style.setProperty("--gb-hand-flight", `${gbInkRound(Math.max(0, -late))}s`);
    card.classList.add("gb-ink-fly");
  };
  requestAnimationFrame(place);
}

/**
 * The flight's three places, in the card's own pixels: the start of the line
 * that names the thing, the top of the arc and the pouch's mouth. Pure.
 *
 * @param {{left: number, top: number}} card
 * @param {{left: number, top: number, height: number}} from  the line
 * @param {{left: number, top: number, width: number, height: number}} to  the pouch
 * @param {number} w  the tag's width
 * @param {number} h  the tag's height
 * @returns {{x0: number, y0: number, xm: number, ym: number, x1: number, y1: number}}
 */
function gbInkFlight(card, from, to, w = 0, h = 0) {
  const round = (n) => Math.round(Number(n) || 0);
  const x0 = round(from.left - card.left);
  const y0 = round(from.top - card.top + Math.max(0, ((from.height ?? h) - h) / 2));
  const x1 = round(to.left - card.left + (to.width - w) / 2);
  const y1 = round(to.top - card.top + to.height * 0.35 - h / 2);
  return { x0, y0, xm: round((x0 + x1) / 2), ym: round(Math.min(y0, y1) - 12), x1, y1 };
}

// ── A haggled price, on the shelf (2026-11) ─────────────────────────────────

/**
 * Whether a change to a thing on a shelf is a haggle moving its price: the
 * price and the haggle's own record written together, or the record taken
 * off as a missed push puts the price back. A restock's resets are not.
 *
 * @param {object} changes  updateItem's
 * @param {boolean} [restocking]  this shop's restock is awaited here
 * @returns {boolean}
 */
function gbInkPriceMoved(changes, restocking = false) {
  if (restocking || changes?.system?.price?.value === undefined) return false;
  const flags = changes?.flags?.[GB_ID];
  if (!flags || typeof flags !== "object") return false;
  return (!!flags.haggle && typeof flags.haggle === "object") || "-=haggle" in flags;
}

/** A shelf row's price, as Item Piles 3.2.32 draws it. */
function gbInkPriceCell(row) {
  return row?.querySelector?.(".price-container small") ?? null;
}

/**
 * A haggled price lands on the shelf, in every Item Piles window open on it on
 * this client: the old price is struck and lifts off, the new one writes
 * itself, and a double rule is drawn under it and fades. The old words are
 * read now, before Item Piles has redrawn the row.
 *
 * @param {Item} item
 */
function gbInkPriceLanding(item) {
  if (gbCalm()) return;
  for (const row of GB_INK_ROWS.get(item?.uuid) ?? []) {
    if (!row.isConnected) continue;
    const before = gbInkPriceCell(row);
    const was = before?.textContent?.trim() ?? "";
    const spot = before?.getBoundingClientRect() ?? null;
    let tries = 0;
    const land = () => {
      const cell = gbInkPriceCell(row);
      if (!cell?.isConnected) return;
      if (cell.textContent.trim() === was && ++tries < 12) { setTimeout(land, 50); return; }
      try { gbInkPriceWrite(cell, was, spot); } catch (err) { console.warn("Angel's Emporium | a price's motion failed:", err); }
    };
    setTimeout(land, 30);
  }
}

/** Lay a price's words or its rule over the shop window, at a place on the page, in the price's own hand. */
function gbInkPriceLayer(root, cell, box, child) {
  const frame = root.getBoundingClientRect();
  const scale = root.offsetWidth ? frame.width / root.offsetWidth || 1 : 1;
  const style = getComputedStyle(cell);
  const layer = document.createElement("div");
  layer.className = "gb-ink-price";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    left: `${Math.round((box.left - frame.left) / scale)}px`, top: `${Math.round((box.top - frame.top) / scale)}px`,
    width: `${Math.ceil(box.width / scale)}px`, height: `${Math.ceil(box.height / scale)}px`
  });
  // One by one: the `font` shorthand reads empty where the figures are tabular.
  for (const name of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariantNumeric", "letterSpacing", "lineHeight", "color"]) {
    layer.style[name] = style[name];
    child.style[name] = style[name];
  }
  layer.style.opacity = style.opacity;
  layer.append(child);
  root.append(layer);
  return layer;
}

/**
 * Strike the old price and write the new one. The price is Item Piles' own
 * (Svelte), so nothing in it is changed: the old words and the rule are laid
 * over the window and taken off again, and the price itself only plays. The
 * old words stand where they stood (`spot`: the column may have moved since),
 * and the rule is placed when its turn comes.
 *
 * @param {HTMLElement} cell  Item Piles' price
 * @param {string} was        the price before
 * @param {{left: number, top: number, width: number, height: number}|null} [spot]  where it stood
 */
function gbInkPriceWrite(cell, was, spot = null) {
  const root = cell.closest(".item-piles-merchant-sheet");
  if (!root || !cell.getBoundingClientRect().width || typeof cell.animate !== "function") return;
  const pen = "cubic-bezier(.5, 0, .3, 1)";
  const ms = (s) => Math.round(s * 1000);
  const struck = !!was && was !== cell.textContent.trim();
  const lift = struck ? GB_HAND.price : 0;
  if (struck) {
    const old = document.createElement("span");
    old.className = "gb-ink-price-old";
    old.textContent = was;
    const line = document.createElement("i");
    old.append(line);
    const layer = gbInkPriceLayer(root, cell, spot?.width ? spot : cell.getBoundingClientRect(), old);
    line.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: ms(GB_HAND.price), easing: pen, fill: "both" });
    old.animate([{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(-0.5em)" }],
      { duration: ms(0.3), delay: ms(lift), easing: "ease-out", fill: "both" });
    setTimeout(() => layer.remove(), ms(lift + 0.4));
  }
  cell.animate([{ clipPath: "inset(-0.6em 100% -0.6em -0.6em)" }, { clipPath: "inset(-0.6em)" }],
    { duration: ms(GB_HAND.priceWrite), delay: ms(lift + 0.05), easing: pen, fill: "backwards" });
  setTimeout(() => {
    if (!cell.isConnected || !root.isConnected) return;
    const rule = document.createElement("i");
    rule.className = "gb-ink-price-rule";
    const layer = gbInkPriceLayer(root, cell, cell.getBoundingClientRect(), rule);
    rule.animate([{ opacity: 1, transform: "scaleX(0)" }, { opacity: 1, transform: "scaleX(1)" }],
      { duration: ms(GB_HAND.priceRule), easing: pen, fill: "both" });
    layer.animate([{ opacity: 1 }, { opacity: 0 }],
      { duration: ms(GB_HAND.priceRuleFade), delay: ms(GB_HAND.priceRule + 0.1), easing: "ease-out", fill: "both" });
    setTimeout(() => layer.remove(), ms(GB_HAND.priceRule + GB_HAND.priceRuleFade + 0.3));
  }, ms(lift + 0.05 + GB_HAND.priceWrite));
}

/**
 * A row that sold out drains away. Item Piles takes the row out itself, after
 * a short fade of its own (250 ms), so the drain is laid on that row as it
 * goes: transform and opacity only, front-loaded, so it has all but emptied by
 * the time Item Piles lifts it out. A row kept at none is never drained: only
 * a deleted item is.
 *
 * @param {Item} item
 */
function gbInkDrain(item) {
  const rows = item?.uuid ? GB_INK_ROWS.get(item.uuid) : null;
  GB_INK_ROWS.delete(item?.uuid);
  if (!rows || gbCalm()) return;
  for (const row of rows) if (row.isConnected) row.classList.add("gb-ink-drain", ...(gbInkBoxless(row) ? ["gb-ink-boxless"] : []));
}

/**
 * Item Piles 3.2.32 draws each shelf row as `display: contents`: the row has no box, so it measures 0 by 0 and an
 * animation on it paints nothing. Such a row is marked so the CSS moves its animation to its cells.
 *
 * @param {Element} row
 * @returns {boolean}
 */
function gbInkBoxless(row) {
  try { return globalThis.getComputedStyle?.(row)?.display === "contents"; } catch { return false; }
}

/**
 * A row's place on the page: its own box, or for a row with no box the box round its cells.
 *
 * @param {Element} row
 * @returns {{top: number, bottom: number, left: number, right: number}}
 */
function gbInkRowBox(row) {
  const own = row.getBoundingClientRect();
  if (own.width > 0 && own.height > 0) return own;
  const cells = [...(row.children ?? [])].map(c => c.getBoundingClientRect()).filter(b => b.width > 0 && b.height > 0);
  if (!cells.length) return own;
  return {
    top: Math.min(...cells.map(b => b.top)), bottom: Math.max(...cells.map(b => b.bottom)),
    left: Math.min(...cells.map(b => b.left)), right: Math.max(...cells.map(b => b.right))
  };
}

/**
 * The buyer's purse in an open Item Piles shop window inks to its new value.
 *
 * @param {Actor} actor
 */
function gbInkPurse(actor) {
  if (!actor || gbCalm()) return;
  for (const app of Object.values(globalThis.ui?.windows ?? {})) {
    const recipient = app?.recipient;
    if (!app?.merchant || !recipient) continue;
    const who = recipient.uuid ?? recipient;
    if (who !== actor.uuid && recipient.id !== actor.id) continue;
    const el = app.element?.[0] ?? app.element;
    if (!el?.querySelectorAll) continue;
    // The buyer's row says "Shopping as"; the GM's row for the shop's own coins has an edit link.
    const purse = [...el.querySelectorAll(".merchant-bottom-row")].find(row => !row.querySelector("a"))
      ?.querySelector(".item-piles-currency-list");
    if (!purse) continue;
    // After Item Piles has written the new number.
    setTimeout(() => {
      purse.classList.remove("gb-ink-purse");
      void purse.offsetWidth;
      purse.classList.add("gb-ink-purse");
      purse.addEventListener("animationend", () => purse.classList.remove("gb-ink-purse"), { once: true });
    }, 30);
  }
}

// ── A restock, in a shop window that is open (0.163.0) ───────────────────────

/** The socket's word for "this shop's shelf is about to be restocked". */
const GB_INK_RESTOCK = "inkRestock";

/** Restocks whose new rows are awaited, by the shop's uuid. */
const GB_INK_RESTOCKS = new Map();

/** Each open window's pen while it runs: when it set off, and what it has inked. */
const GB_INK_SWEEPS = new WeakMap();

/** The roots of the Item Piles shop windows open on this client for a shop (any of ours when none is named). */
function gbInkShopWindows(shopUuid = null) {
  const roots = [];
  for (const app of Object.values(globalThis.ui?.windows ?? {})) {
    const merchant = app?.merchant;
    if (!merchant || (shopUuid ? merchant.uuid !== shopUuid : !gbInkIsShop(merchant))) continue;
    const el = app.element?.[0] ?? app.element;
    if (el?.isConnected && el.querySelector) roots.push(el);
  }
  // Should Item Piles' windows ever leave that list: the windows on the page, by the id Item Piles gives them, or
  // (no shop named) those holding a row of one of our shops.
  if (!roots.length && globalThis.document?.querySelectorAll) {
    const ours = [...GB_INK_ROWS.values()].flatMap(set => [...set]);
    const found = shopUuid
      ? document.querySelectorAll(`.item-piles-merchant-sheet[id^="item-pile-merchant-${shopUuid.split(".").at(-1)}-"]`)
      : [...document.querySelectorAll(".item-piles-merchant-sheet")].filter(root => ours.some(row => root.contains(row)));
    roots.push(...found);
  }
  return roots;
}

/**
 * Told by the GM's client just before it rewrites a shelf, to every client
 * and its own. Nothing is written: it is only word that new rows are coming.
 *
 * @param {Actor} actor       the shop
 * @param {object} [options]
 * @param {string[]} [options.back]  ids of rows already on the shelf that are back in stock (a book shop's)
 */
function gbInkRestockSignal(actor, { back = [] } = {}) {
  if (!actor?.uuid) return;
  const data = { kind: GB_INK_RESTOCK, shopUuid: actor.uuid, back: [...back].map(String) };
  try { game.socket?.emit?.(GB_SOCKET, data); } catch (err) { console.warn("Angel's Emporium | could not tell the table of a restock:", err); }
  gbInkRestockArm(data.shopUuid, data.back);
  if (typeof gbMapRestock === "function") gbMapRestock(actor);   // restock day on the map (map-moments.js)
}

/** The same word, arriving from the GM's client. Only a GM's is heard. */
function gbOnInkRestock(data, senderId = null) {
  if (data?.kind !== GB_INK_RESTOCK) return;
  if (!game.users?.get?.(String(senderId ?? ""))?.isGM) return;
  try { gbInkRestockArm(String(data.shopUuid ?? ""), Array.isArray(data.back) ? data.back : []); }
  catch (err) { console.warn("Angel's Emporium | a restock's motion failed:", err); }
}

/**
 * Wait for a restock's new rows, on a client that has the shop's window open
 * and motion on. Anyone else does nothing at all. What is on the shelf now is
 * noted, so only what arrives after it inks in.
 *
 * @param {string} shopUuid
 * @param {string[]} [back]  ids of rows already there that are back in stock
 */
function gbInkRestockArm(shopUuid, back = []) {
  if (!shopUuid || gbCalm()) return;
  const roots = gbInkShopWindows(shopUuid);
  if (!roots.length) return;
  const shop = gbInkFrom(shopUuid);
  if (!gbInkIsShop(shop)) return;
  const restock = {
    until: Date.now() + GB_LEDGER.armed,
    known: new Set([...(shop.items ?? [])].map(i => i.uuid)),
    back: new Set(back.map(id => `${shopUuid}.Item.${id}`))
  };
  GB_INK_RESTOCKS.set(shopUuid, restock);
  setTimeout(() => { if (GB_INK_RESTOCKS.get(shopUuid) === restock) GB_INK_RESTOCKS.delete(shopUuid); }, GB_LEDGER.armed + 50);
  // Rows that are back in stock are on the page already.
  for (const uuid of restock.back) for (const row of GB_INK_ROWS.get(uuid) ?? []) gbInkFreshRow(row, uuid, restock);
}

/**
 * A row Item Piles has just drawn, or drawn again: when a restock brought it,
 * it is hidden at once (before the page is painted) and queued for its
 * window's pen. Each item inks once per window per restock, however often
 * Item Piles draws its row.
 *
 * @param {HTMLElement} row
 * @param {string} uuid  the row's item
 * @param {object|null} restock  GB_INK_RESTOCKS' entry for the shop
 */
function gbInkFreshRow(row, uuid, restock) {
  const root = row?.closest?.(".item-piles-merchant-sheet");
  if (!root || !row.isConnected) return;
  const sweep = GB_INK_SWEEPS.get(root) ?? { restock: null, started: 0, done: new Set(), queue: new Set(), timer: null };
  if (sweep.restock !== restock) { sweep.restock = restock; sweep.started = 0; sweep.done = new Set(); }
  if (!gbInkRowIsNew({ restock, uuid, now: Date.now(), done: sweep.done.has(uuid), calm: gbCalm() })) return;
  GB_INK_SWEEPS.set(root, sweep);
  sweep.done.add(uuid);
  sweep.queue.add(row);
  // Held unseen until the pen is placed: the class alone hides it through its delay.
  row.classList.add("gb-ink-play", "gb-ink-fresh");
  clearTimeout(sweep.timer);
  sweep.timer = setTimeout(() => {
    const rows = [...sweep.queue];
    sweep.queue.clear();
    try { gbInkSweep(root, rows, sweep); } catch (err) {
      for (const one of rows) one.classList.remove("gb-ink-play", "gb-ink-fresh");
      console.warn("Angel's Emporium | a restock's motion failed:", err);
    }
  }, 40);
}

/**
 * Run the pen down a window's shelf and ink the rows in behind it. The pen is
 * one line laid over the window, drawn from the first new row to the last
 * that shows; each row starts as the pen passes it. Rows that arrive while a
 * pen is already running join it. Everything added is taken off again when it
 * has played.
 *
 * @param {HTMLElement} root   the shop window
 * @param {HTMLElement[]} rows the rows to ink in
 * @param {{started: number}} sweep  the window's pen
 */
function gbInkSweep(root, rows, sweep) {
  const live = rows.filter(row => row.isConnected);
  if (!live.length) return;
  const shelf = (root.querySelector(".merchant-tabbed-center") ?? root.querySelector(".merchant-right-pane") ?? root).getBoundingClientRect();
  const boxes = live.map(gbInkRowBox);
  const span = gbInkSweepSpan(boxes, shelf);
  const running = sweep.started && Date.now() - sweep.started < (GB_LEDGER.sweepAt + GB_LEDGER.sweep) * 1000;
  const delays = gbInkSweepDelays(boxes, span, running ? (Date.now() - sweep.started) / 1000 : 0);
  live.forEach((row, i) => {
    // From the top, with its own delay: the class off and on again restarts it unseen.
    row.classList.remove("gb-ink-fresh");
    row.style.setProperty("--gb-ink-at", `${delays[i]}s`);
    void row.offsetWidth;
    row.classList.add("gb-ink-play", "gb-ink-fresh", ...(gbInkBoxless(row) ? ["gb-ink-boxless"] : []));
  });
  const added = [];
  if (!running && span) {
    sweep.started = Date.now();
    const frame = root.getBoundingClientRect();
    // A window drawn smaller or larger than its own pixels (Foundry's scale).
    const scale = root.offsetWidth ? frame.width / root.offsetWidth || 1 : 1;
    const pen = document.createElement("div");
    pen.className = "gb-ink-sweep gb-ink-play";
    pen.setAttribute("aria-hidden", "true");
    // In the gap just left of the shelf (its rows start at its very edge, pictures first), never off the window.
    pen.style.left = `${Math.round((Math.max(frame.left + 2, Math.min(shelf.left, ...boxes.map(b => b.left)) - 5) - frame.left) / scale)}px`;
    pen.style.top = `${Math.round((span.top - frame.top) / scale)}px`;
    pen.style.height = `${Math.round(span.height / scale)}px`;
    pen.style.setProperty("--gb-sweep", `${Math.round(span.height / scale)}px`);
    pen.append(Object.assign(document.createElement("i"), { className: "gb-ink-sweep-line" }),
      Object.assign(document.createElement("i"), { className: "gb-ink-sweep-nib" }));
    root.append(pen);
    added.push(pen);
  }
  const ends = Math.max(0, ...delays) + GB_INK.ink + GB_LEDGER.fade + 0.2;
  setTimeout(() => {
    for (const pen of added) pen.remove();
    for (const row of live) {
      row.classList.remove("gb-ink-play", "gb-ink-fresh", "gb-ink-boxless");
      row.style.removeProperty("--gb-ink-at");
    }
  }, Math.round(Math.max(ends, GB_LEDGER.sweepAt + GB_LEDGER.sweep + GB_LEDGER.fade + 0.2) * 1000));
}

// ── Seeing a beat on demand (0.163.0) ────────────────────────────────────────

/** The beats `GrandBazaar.api.motion.demo` can show. */
const GB_INK_DEMOS = Object.freeze(["buy", "haggle", "restock", "steal", "refused", "price"]);

/** The demo's window, so asking again plays it again in one window. */
let gbInkDemoWindow = null;

/**
 * Show one of the ink ledger's beats, for the GM, without touching the world:
 * no message is posted, nothing is bought, haggled or restocked.
 *
 *   GrandBazaar.api.motion.demo("buy")       a sample receipt, in a small window
 *   GrandBazaar.api.motion.demo("haggle", { outcome: "success", margin: 6 })
 *                                            a sample verdict; outcome "success", "fail" or "botch"
 *   GrandBazaar.api.motion.demo("steal", { outcome: "caught" })
 *                                            a sample steal's card; outcome "clean" or "caught"
 *   GrandBazaar.api.motion.demo("refused")   a sample refusal of stolen goods
 *   GrandBazaar.api.motion.demo("price")     a haggled price landing on every Emporium shop window open here
 *   GrandBazaar.api.motion.demo("restock")   the pen down the shelf of every Emporium shop window
 *                                            open on this screen; or pass { shop: actor } for one
 *
 * With Motion off (or the device's reduce motion on) each is shown as it
 * ends, and the GM is told why nothing moved.
 *
 * @param {string} name  one of GB_INK_DEMOS
 * @param {object} [options]
 * @returns {Promise<boolean>} whether there was something to show
 */
async function gbInkDemo(name, options = {}) {
  if (!game.user?.isGM || !GB_INK_DEMOS.includes(name)) return false;
  const calm = gbCalm();
  if (calm) gbInfo("Motion.Demo.Off");
  if (name === "restock" || name === "price") {
    const shop = options?.shop ?? (options?.uuid ? options : null);
    const roots = gbInkShopWindows(shop?.uuid ?? null);
    if (!roots.length) { gbWarn("Motion.Demo.NoShop"); return false; }
    if (calm) return true;
    for (const root of roots) {
      if (name === "price") {
        const cell = root.querySelector(".price-container small");
        if (cell) gbInkPriceWrite(cell, gbT("Motion.Demo.OldPrice"));
        continue;
      }
      const rows = [...GB_INK_ROWS.values()].flatMap(set => [...set]).filter(row => row.isConnected && root.contains(row));
      if (rows.length) gbInkSweep(root, rows, { started: 0 });
    }
    return true;
  }

  const buyer = gbT("Motion.Demo.Buyer"), shop = gbT("Motion.Demo.Shop");
  const esc = (text) => gbEscapeHtml(String(text ?? ""));
  let content, moment = { buy: "paid", haggle: "verdict", refused: "refused" }[name];
  if (name === "steal") {
    const caught = options?.outcome === "caught";
    const item = gbT("Motion.Demo.Item1");
    moment = caught ? "caught" : "lifted";
    content = `<div class="grand-bazaar-report" data-gb-moment="${moment}" data-gb-item="${esc(item)}">
      <div>${esc(gbT("Motion.Demo.Steals", { buyer, shop }))}</div>
      <div class="gb-report-meta">${esc(gbT("Motion.Demo.StealRoll", { total: caught ? 8 : 17, dc: 14 }))}</div>
      <div class="${caught ? "gb-no" : "gb-ok"}">${esc(caught ? gbT("Card.Steal.Caught", { item }) : gbT("Card.Steal.Success", { item }))}</div>
    </div>`;
  } else if (name === "refused") {
    content = `<div class="grand-bazaar-report" data-gb-moment="refused">
      <div><strong>${esc(gbT("Motion.Demo.Item1"))}</strong></div>
      <div class="gb-no">${esc(gbT("Card.Stolen.Refused", { shop }))}</div>
    </div>`;
  } else if (name === "buy") {
    const lines = [["Motion.Demo.Item1", "15 gp"], ["Motion.Demo.Item2", "2 sp"], ["Motion.Demo.Item3", "1 gp, 5 sp"]];
    content = `<div class="item-piles-chat-card">
      <div class="item-piles-chat-card-title"><p>${esc(gbT("Motion.Demo.Receipt", { buyer, shop }))}</p></div>
      <ul>${lines.map(([key, price]) => `<li><label>${esc(gbT(key))}</label><label class="item-piles-chat-price">${price}</label></li>`).join("")}</ul>
    </div>`;
  } else {
    const outcome = ["success", "fail", "botch"].includes(options?.outcome) ? options.outcome : "success";
    const asked = Number(options?.margin);
    const margin = Number.isFinite(asked) ? Math.abs(asked) * (outcome === "success" ? 1 : -1) : { success: 6, fail: -3, botch: -9 }[outcome];
    const tone = { success: "gb-ok", fail: "gb-maybe", botch: "gb-no" }[outcome];
    content = `<div class="grand-bazaar-report" data-gb-moment="verdict" data-gb-verdict="${gbInkVerdict(outcome)}" data-gb-margin="${margin}" data-gb-scale-left="${esc(buyer)}" data-gb-scale-right="${esc(shop)}">
      <div>${esc(gbT("Motion.Demo.Haggles", { buyer, shop }))}</div>
      <div class="gb-report-meta">${esc(gbT("Motion.Demo.Roll", { total: 14 + margin, dc: 14 }))}</div>
      <div class="${tone}">${esc(gbT({ success: "Motion.Demo.Won", fail: "Motion.Demo.Held", botch: "Motion.Demo.Lost" }[outcome], { shop }))}</div>
    </div>`;
  }

  try { await gbInkDemoWindow?.close?.(); } catch { /* already closed */ }
  const title = {
    buy: "GRAND-BAZAAR.Motion.Demo.Buy", haggle: "GRAND-BAZAAR.Motion.Demo.Haggle",
    steal: "GRAND-BAZAAR.Motion.Demo.Steal", refused: "GRAND-BAZAAR.Motion.Demo.Refused"
  }[name];
  const dialog = new foundry.applications.api.DialogV2({
    window: { title },
    classes: ["gb-ink-demo"],
    position: { width: 340 },
    content: `<div class="gb-ink-demo-card">${content}</div>`,
    buttons: [{ action: "close", label: gbT("Motion.Demo.Close"), default: true }]
  });
  gbInkDemoWindow = dialog;
  await dialog.render({ force: true });
  const card = dialog.element?.querySelector?.(".gb-ink-demo-card > *");
  if (!card) return false;
  const parts = gbInkDress(card, moment);
  if (!calm) gbInkPlay(card, moment, parts);
  return true;
}

/** The client setting and the hooks. */
function gbRegisterMotion() {
  Hooks.once("init", () => {
    game.settings.register(GB_ID, "motion", {
      name: "GRAND-BAZAAR.Setting.Motion.Name",
      hint: "GRAND-BAZAAR.Setting.Motion.Hint",
      scope: "client", config: true, type: String, default: "full",
      choices: { full: "GRAND-BAZAAR.Setting.Motion.Full", off: "GRAND-BAZAAR.Setting.Motion.Off" }
    });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    try { gbInkCard(message, html); } catch (err) { console.warn("Angel's Emporium | a card's motion failed:", err); }
  });
  // Every window's row for the item: the same shop can be open twice.
  Hooks.on("item-piles-renderMerchantItem", (element, item) => {
    if (!element || !item?.uuid || !gbInkIsShop(item.parent)) return;
    const rows = GB_INK_ROWS.get(item.uuid) ?? new Set();
    for (const row of rows) if (!row.isConnected) rows.delete(row);
    GB_INK_ROWS.set(item.uuid, rows.add(element));
    if (GB_INK_ROWS.size > 400) {
      for (const [key, set] of GB_INK_ROWS) if (![...set].some(row => row.isConnected)) GB_INK_ROWS.delete(key);
    }
    // A row a restock brought inks in behind its window's pen (0.163.0).
    const restock = GB_INK_RESTOCKS.get(item.parent?.uuid);
    if (restock) {
      try { gbInkFreshRow(element, item.uuid, restock); } catch (err) { console.warn("Angel's Emporium | a restock's motion failed:", err); }
    }
  });
  Hooks.on("deleteItem", (item) => {
    if (GB_INK_ROWS.has(item?.uuid)) gbInkDrain(item);
  });
  // A haggle moved a price on a shelf that is open here (2026-11).
  Hooks.on("updateItem", (item, changes) => {
    if (!GB_INK_ROWS.has(item?.uuid) || !gbInkIsShop(item.parent)) return;
    if (!gbInkPriceMoved(changes, GB_INK_RESTOCKS.has(item.parent?.uuid))) return;
    try { gbInkPriceLanding(item); } catch (err) { console.warn("Angel's Emporium | a price's motion failed:", err); }
  });
  Hooks.on("updateActor", (actor, changes) => {
    if (foundry.utils.getProperty(changes ?? {}, "system.currency") !== undefined) gbInkPurse(actor);
  });
}

gbRegisterMotion();

Object.assign(globalThis, { GB_INK, GB_LEDGER, GB_HAND, GB_INK_MOMENTS, GB_INK_SEALS, GB_INK_RESTOCK, GB_INK_DEMOS });

(globalThis.GB_RAN ??= new Set()).add("scripts/motion.js");
