/**
 * grand-bazaar | schedule-edit.js
 *
 * Changing when a shop is open, on a shop that already exists.
 *
 * Opening hours and scheduled restocking are two of this module's oldest
 * features. They are tested, they work, and in the campaign they were built for
 * all twenty-three shops are on manual with no hours at all. The reason is not
 * taste: the only place either is set is the generate dialog, and running that
 * on an existing shop passes `replace: true`, so changing the opening hours
 * costs you the shelf. A GM who wanted a town to keep daytime hours had to
 * rebuild the town.
 *
 * Everything here decides what to write. Writing it is two flag blocks and
 * nothing else: no stock, no keeper, no prices, no seed. The revisit dialog is
 * the precedent, for the same reason.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How far a change reaches. */
const GB_SCHEDULE_SCOPES = Object.freeze(["shop", "folder", "world"]);

/**
 * Normalise a form's idea of opening hours.
 *
 * Clamped rather than rejected. A GM typing 25 in the hour box means the end of
 * the day, and refusing the whole form over it would be the wrong lesson.
 *
 * @param {object} form
 * @returns {{enabled: boolean, open: object, close: object, closedWeekdays: number[]}}
 */
function gbHoursFromForm(form = {}) {
  const clamp = (value, max) => {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(max, n));
  };

  const days = Array.isArray(form.closedWeekdays) ? form.closedWeekdays
             : form.closedWeekdays == null ? []
             : [form.closedWeekdays];

  return {
    enabled: !!form.hoursEnabled,
    open: { hour: clamp(form.openHour, 23), minute: clamp(form.openMinute, 59) },
    close: { hour: clamp(form.closeHour, 23), minute: clamp(form.closeMinute, 59) },
    closedWeekdays: [...new Set(days.map(d => clamp(d, 6)))].sort((a, b) => a - b),
    // Shut on the world's holidays unless the box was cleared (shops with a daily life, 2026-11-27).
    keepsHolidays: form.keepsHolidays !== false
  };
}

/**
 * Normalise a form's idea of restocking, keeping what the clock already knows.
 *
 * `lastRestockWorldTime` is not the GM's to set and must survive: it is the
 * stamp the scheduler measures the interval from, and dropping it would make
 * every shop think it had never restocked and fire on the next tick.
 *
 * @param {object} form
 * @param {object} [current]  the shop's existing restock block
 * @param {number} [worldTime]  for stamping a shop that has never restocked
 * @returns {{mode: string, intervalDays: number, lastRestockWorldTime: number|null}}
 */
function gbRestockFromForm(form = {}, current = {}, worldTime = 0) {
  const mode = form.restockMode === "interval" ? "interval" : "manual";
  const days = Math.max(1, Math.round(Number(form.restockDays)) || 1);

  let stamp = current?.lastRestockWorldTime ?? null;

  // "Every seven days" means starting now, and this is the line that makes it
  // true. A shop moved onto a schedule keeps a stamp from whenever it last
  // restocked, which in a campaign is usually months of world time ago, so
  // without this the very next clock tick would find twenty-three shelves
  // overdue and rebuild all of them. Only a shop already on a schedule keeps
  // its stamp, because there the GM is changing the interval and not starting
  // the clock over.
  const wasScheduled = current?.mode === "interval";
  if (mode === "interval" && (!wasScheduled || stamp == null)) stamp = Number(worldTime) || 0;

  return {
    mode,
    intervalDays: mode === "interval" ? days : 0,
    lastRestockWorldTime: stamp
  };
}

/**
 * Which shops a change reaches.
 *
 * @param {Array<{id: string, folder: string|null}>} shops
 * @param {string} scope
 * @param {object} [anchor]  the shop the dialog was opened on
 * @returns {string[]} ids
 */
function gbScheduleTargets(shops, scope, anchor = null) {
  const all = shops ?? [];
  if (scope === "world") return all.map(s => s.id);
  if (scope === "folder") {
    // A shop in no folder is its own company: fanning out to "everything else
    // with no folder" would reach shops that have nothing to do with it.
    if (!anchor?.folder) return anchor ? [anchor.id] : [];
    return all.filter(s => s.folder === anchor.folder).map(s => s.id);
  }
  return anchor ? [anchor.id] : [];
}

/**
 * What a shop currently does, in a few words.
 *
 * Returned as a key and its values rather than a sentence, because this file
 * has no way to localise one.
 *
 * @param {object} hours
 * @param {object} restock
 * @returns {{key: string, data: object}}
 */
function gbScheduleLine(hours, restock) {
  const pad = (n) => String(Math.max(0, Number(n) || 0)).padStart(2, "0");
  const open = `${pad(hours?.open?.hour)}:${pad(hours?.open?.minute)}`;
  const close = `${pad(hours?.close?.hour)}:${pad(hours?.close?.minute)}`;
  const days = Number(restock?.intervalDays) || 0;

  if (hours?.enabled && restock?.mode === "interval") {
    return { key: "Schedule.Line.Both", data: { open, close, days }, count: days };
  }
  if (hours?.enabled) return { key: "Schedule.Line.Hours", data: { open, close } };
  if (restock?.mode === "interval") return { key: "Schedule.Line.Restock", data: { days }, count: days };
  return { key: "Schedule.Line.Neither", data: {} };
}

/**
 * The scopes worth offering, with what each would reach.
 *
 * A scope that reaches the same shops as a narrower one is not offered: on a
 * shop filed alone, "this settlement" and "this shop" are the same sentence
 * twice.
 *
 * @param {Array<{id: string, folder: string|null}>} shops
 * @param {object} anchor
 * @returns {Array<{id: string, count: number, folder: string|null}>}
 */
function gbScheduleScopes(shops, anchor) {
  const out = [];
  let last = -1;
  for (const id of GB_SCHEDULE_SCOPES) {
    const count = gbScheduleTargets(shops, id, anchor).length;
    if (count <= last) continue;
    out.push({ id, count, folder: id === "folder" ? (anchor?.folder ?? null) : null });
    last = count;
  }
  return out;
}

/**
 * A time stepped by half an hour (0.156.0, the dials): to the next half hour
 * first, so 9:10 goes to 9:30 or 9:00, and never out of the day. The last step
 * up stops at 23:59, the latest the form keeps.
 * @param {{hour: number, minute: number}} time
 * @param {number} by  minutes, its sign the direction
 * @returns {{hour: number, minute: number}}
 */
function gbStepTime(time, by) {
  const now = (Number(time?.hour) || 0) * 60 + (Number(time?.minute) || 0);
  const next = by > 0 ? Math.floor(now / 30) * 30 + 30 : Math.ceil(now / 30) * 30 - 30;
  const minute = Math.max(0, Math.min(1439, next));
  return { hour: Math.floor(minute / 60), minute: minute % 60 };
}

/** "9:00", "18:05". */
function gbTimeText(time) {
  return `${Number(time?.hour) || 0}:${String(Number(time?.minute) || 0).padStart(2, "0")}`;
}

/**
 * The open hours on the day bar, as percents of the day: one piece, or two
 * when they run past midnight. Open and close the same is open all day, as
 * gbEvaluateSchedule reads it.
 * @returns {Array<{from: number, width: number}>}
 */
function gbHoursSpans(open, close) {
  const pct = (t) => ((Number(t?.hour) || 0) * 60 + (Number(t?.minute) || 0)) / 1440 * 100;
  const from = pct(open), to = pct(close);
  if (from === to) return [{ from: 0, width: 100 }];
  if (from < to) return [{ from, width: to - from }];
  return [{ from: 0, width: to }, { from, width: 100 - from }];
}

Object.assign(globalThis, { GB_SCHEDULE_SCOPES });

(globalThis.GB_RAN ??= new Set()).add("scripts/schedule-edit.js");
