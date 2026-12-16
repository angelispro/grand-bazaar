/**
 * grand-bazaar | scheduler.js
 *
 * Opening hours and restock timing, as a pure function of Foundry core time.
 *
 * Item Piles can do this itself, but only through its Simple Calendar plugin:
 * with no Simple Calendar the plugin never loads and openTimes / refreshItemsOnOpen
 * are inert flags. Rather than take a dependency on a module for a clock, this
 * reads game.time.components in the shell and does the arithmetic here, where it
 * can be tested without a running world.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

const GB_SECONDS_PER_DAY = 86400;

/**
 * Minutes since midnight, so open/close comparisons are one subtraction rather
 * than a pair of nested hour/minute conditionals.
 * @param {{hour: number, minute: number}} t
 * @returns {number}
 */
function gbMinuteOfDay(t) {
  return (Number(t?.hour) || 0) * 60 + (Number(t?.minute) || 0);
}

/**
 * Decide whether a shop is currently closed and whether it is due a restock.
 *
 * @param {{year:number, day:number, hour:number, minute:number, dayOfWeek:number}} components
 *        game.time.components
 * @param {number} worldTime  game.time.worldTime, in seconds
 * @param {{enabled:boolean, open:{hour,minute}, close:{hour,minute}, closedWeekdays:number[]}} [hours]
 * @param {{mode:"manual"|"interval", intervalDays:number, lastRestockWorldTime:number|null}} [restock]
 * @param {object|null} [holiday]  the world's holiday today, if any (gbHolidayOn); a shop that keeps hours shuts for it
 *        unless its hours say keepsHolidays: false
 * @returns {{closed:boolean, shouldRestock:boolean, needsStamp:boolean, why:null|"holiday"|"weekday"|"hours"}}
 */
function gbEvaluateSchedule(components, worldTime, hours, restock, holiday = null) {
  const result = { closed: false, shouldRestock: false, needsStamp: false, why: null };
  const now = components ?? {};

  // ── hours ────────────────────────────────────────────────────────────────
  if (hours?.enabled) {
    const closedWeekdays = Array.isArray(hours.closedWeekdays) ? hours.closedWeekdays : [];
    if (holiday && hours.keepsHolidays !== false) {
      // A holiday shuts the shop for the day, as a closed weekday does (shops with a daily life, 2026-11-27).
      result.closed = true;
      result.why = "holiday";
    } else if (closedWeekdays.includes(now.dayOfWeek)) {
      result.closed = true;
      result.why = "weekday";
    } else {
      const open = gbMinuteOfDay(hours.open);
      const close = gbMinuteOfDay(hours.close);
      const current = gbMinuteOfDay(now);

      // Open is inclusive, close is exclusive: a shop that closes at 18:00 is
      // shut at 18:00, which is how a sign reading "9-6" actually behaves.
      if (open === close) {
        // Degenerate config. Treat as always open rather than always closed,
        // because a shop nobody can ever enter reads as a bug, not a choice.
        result.closed = false;
      } else if (open < close) {
        result.closed = !(current >= open && current < close);
      } else {
        // Spans midnight: open 20:00, close 04:00.
        result.closed = !(current >= open || current < close);
      }
      if (result.closed) result.why = "hours";
    }
  }

  // ── restock ──────────────────────────────────────────────────────────────
  if (restock?.mode === "interval") {
    const intervalDays = Number(restock.intervalDays) || 0;
    const last = restock.lastRestockWorldTime;

    if (intervalDays > 0) {
      if (last === null || last === undefined) {
        // Never stocked on a clock before. Stamp it now rather than treating
        // "no record" as "infinitely overdue", which would restock every shop
        // the first time the world clock moved.
        result.needsStamp = true;
      } else {
        const elapsed = Number(worldTime) - Number(last);
        // A negative elapsed means the GM rewound the clock. Do not restock;
        // the shell re-stamps so the shop is not stuck waiting out the rewind.
        if (elapsed < 0) result.needsStamp = true;
        else if (elapsed >= intervalDays * GB_SECONDS_PER_DAY) result.shouldRestock = true;
      }
    }
  }

  return result;
}

/**
 * Whether a shop is shut, once the GM's own hand is counted (D-AE2, 0.159.0):
 * "closed" or "open" set by Close now / Open now wins over the hours until the
 * GM presses the other. Pure.
 * @param {"open"|"closed"|null|undefined} held
 * @param {boolean} closedByHours
 * @returns {boolean}
 */
function gbHeldClosed(held, closedByHours) {
  if (held === "closed") return true;
  if (held === "open") return false;
  return !!closedByHours;
}

/**
 * What Close now / Open now writes as the hold: nothing when the hours already
 * agree (the shop goes back on its hours), else the GM's word. Pure.
 * @param {boolean} open           what the GM asked for
 * @param {boolean} closedByHours  what the hours say right now
 * @returns {"open"|"closed"|null}
 */
function gbHoldFor(open, closedByHours) {
  if (open === !closedByHours) return null;
  return open ? "open" : "closed";
}

/* ── Shops with a daily life (idea 5, the owner's look A "Lantern and shutters", 2026-11-27) ──────────────────────
 * The pure half: which part of the day it is, whether a date is one of the world's holidays, why a shop is shut and
 * when it opens again. The sign that shows it is shop-sign.js; the greeting is keeper.js.
 */

/** The parts of a day a keeper greets by, in order. */
const GB_DAY_BANDS = Object.freeze(["morning", "day", "evening", "night"]);

/**
 * The part of the day an hour falls in. Night runs from `from` to `until` (the world's setting, 20 to 6 by
 * default, as Foundry's calendar keeps no sunrise); the rest is morning until noon, day until 17, then evening.
 *
 * @param {number} hour
 * @param {{from?: number, until?: number}} [night]
 * @returns {"morning"|"day"|"evening"|"night"}
 */
function gbDayBand(hour, { from = 20, until = 6 } = {}) {
  const h = Number(hour) || 0;
  const a = Number.isFinite(Number(from)) ? Number(from) : 20;
  const b = Number.isFinite(Number(until)) ? Number(until) : 6;
  const night = a === b ? false : a < b ? (h >= a && h < b) : (h >= a || h < b);
  if (night) return "night";
  if (h < 12) return "morning";
  if (h < 17) return "day";
  return "evening";
}

/**
 * A holiday as the world keeps it, made safe to read: a name, the month (an index into the calendar's months,
 * intercalary ones included), the day of that month counted from 1, how many days it lasts, and the keeper's words
 * for the day (optional). Null when it has no name.
 *
 * @param {object} raw
 * @returns {{name: string, month: number, day: number, days: number, notice: string}|null}
 */
function gbCleanHoliday(raw) {
  const name = String(raw?.name ?? "").trim();
  if (!name) return null;
  const whole = (v, d, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  return {
    name,
    month: whole(raw?.month, 0, 0, 99),
    day: whole(raw?.day, 1, 1, 999),
    days: whole(raw?.days, 1, 1, 31),
    notice: String(raw?.notice ?? "").trim()
  };
}

/**
 * The world's holiday on a date, or null. A holiday of several days runs on into the next month when its own runs
 * out, by the calendar's month lengths.
 *
 * @param {object[]} holidays  the world's list (gbCleanHoliday reads each)
 * @param {{month: number, dayOfMonth: number}} date  game.time.components: both counted from 0
 * @param {number[]} [monthDays]  how many days each month of the calendar has
 * @returns {{name: string, month: number, day: number, days: number, notice: string}|null}
 */
function gbHolidayOn(holidays, date, monthDays = []) {
  const month = Number(date?.month), dom = Number(date?.dayOfMonth);
  if (!Number.isFinite(month) || !Number.isFinite(dom)) return null;
  for (const raw of Array.isArray(holidays) ? holidays : []) {
    const h = gbCleanHoliday(raw);
    if (!h) continue;
    let m = h.month, d = h.day - 1;
    for (let k = 0; k < h.days; k++) {
      if (m === month && d === dom) return h;
      d++;
      const len = Number(monthDays?.[m]);
      if (Number.isFinite(len) && len > 0 && d >= len) {
        d = 0;
        m = monthDays.length ? (m + 1) % monthDays.length : m + 1;
      }
    }
  }
  return null;
}

/**
 * Why a shop is shut, with the GM's hand counted first: "held" for Close now, else what the hours say, else
 * "closed" for a shop Item Piles shows shut for a reason this module did not give. "" while it is open.
 *
 * @param {{shut: boolean, held?: string|null, why?: string|null}} facts
 * @returns {""|"held"|"holiday"|"weekday"|"hours"|"closed"}
 */
function gbShutReason({ shut = false, held = null, why = null } = {}) {
  if (!shut) return "";
  if (held === "closed") return "held";
  return ["holiday", "weekday", "hours"].includes(why) ? why : "closed";
}

/**
 * The first moment after `from` at which `isClosedAt` says open, stepping `step` seconds at a time, or null when it
 * is not open within `limit` steps. Pure: the caller's isClosedAt reads the calendar.
 *
 * @param {(t: number) => boolean} isClosedAt
 * @param {number} from
 * @param {number} step
 * @param {number} [limit]
 * @returns {number|null}
 */
function gbFirstOpenAfter(isClosedAt, from, step, limit = 24 * 15) {
  const s = Number(step);
  if (!(s > 0) || typeof isClosedAt !== "function") return null;
  for (let k = 1; k <= limit; k++) {
    const t = Number(from) + k * s;
    if (!isClosedAt(t)) return t;
  }
  return null;
}

/**
 * What a shop's sign shows, from the clock and why it is shut (look A): darkened by night, its lantern lit while it
 * is open after dark, shutters down over the price list whenever it is shut, and the holiday's greenery on a
 * holiday. "off" (Shops keep the clock: Off) is the sign as it always was.
 *
 * @param {{mode?: string, band?: string, reason?: string}} p
 * @returns {{dressed: boolean, night: boolean, lit: boolean, shut: boolean, holiday: boolean, greets: boolean}}
 */
function gbSignState({ mode = "greetings", band = "day", reason = "" } = {}) {
  if (mode === "off") return { dressed: false, night: false, lit: false, shut: false, holiday: false, greets: false };
  const night = band === "night";
  const shut = !!reason;
  return { dressed: true, night, lit: night && !shut, shut, holiday: reason === "holiday", greets: mode === "greetings" };
}

/**
 * Whether a shut shop's tokens hide (World setting When a shop is shut): only when the GM chose to hide them, as
 * every shop did before 2026-11-27. Left on the map, the shutters say why.
 *
 * @param {boolean} closed
 * @param {"stay"|"hide"|string} choice
 * @returns {boolean}
 */
function gbShutTokenHides(closed, choice) {
  return !!closed && choice === "hide";
}

Object.assign(globalThis, { GB_DAY_BANDS });

(globalThis.GB_RAN ??= new Set()).add("scripts/scheduler.js");
