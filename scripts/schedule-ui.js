/**
 * grand-bazaar | schedule-ui.js
 *
 * The two windows that change when a shop is open, and the one write they share.
 *
 * Two, because the question comes in two shapes. Standing on a shop, "this one,
 * and maybe the rest of its town" is the whole thought, and the shop's own sheet
 * is where you already are. Standing on a world where nothing keeps hours, the
 * thought is "which of these should", and that wants a list with the current
 * answer beside every name.
 *
 * Both write through gbWriteSchedule, which touches two flag blocks and nothing
 * else. That is the point of the feature: the generate dialog can already set
 * these, and it rebuilds the shelf to do it.
 */

const { ApplicationV2: GBSchedAppV2, HandlebarsApplicationMixin: GBSchedHbs } = foundry.applications.api;

/** Every shop in the world, as the pure side wants them. */
function gbScheduleShops() {
  const out = [];
  for (const actor of game.actors) {
    const shop = gbShopData(actor);
    if (!shop) continue;
    out.push({ id: actor.id, name: actor.name, folder: actor.folder?.name ?? null, actor, shop });
  }
  return out.sort((a, b) =>
    String(a.folder ?? "").localeCompare(String(b.folder ?? "")) || a.name.localeCompare(b.name));
}

/**
 * Write the schedule onto some shops, and nothing else onto them.
 *
 * Each shop keeps its own restock stamp, so a town given one set of hours does
 * not have twenty-three shelves rebuild on the next tick.
 *
 * @param {Actor[]} actors
 * @param {object} hours
 * @param {object} form  the raw form, for the restock half
 * @returns {Promise<number>}
 */
async function gbWriteSchedule(actors, hours, form) {
  const worldTime = game.time?.worldTime ?? 0;
  let written = 0;

  for (const actor of actors ?? []) {
    const shop = gbShopData(actor);
    if (!shop) continue;
    const restock = gbRestockFromForm(form, shop.restock ?? {}, worldTime);
    await actor.update({
      [`flags.${GB_ID}.shop.hours`]: hours,
      [`flags.${GB_ID}.shop.restock`]: restock
    });
    written++;
  }

  await gbRefreshOpenStatus(actors);
  return written;
}

/**
 * A shop given hours (or a holiday) goes on showing whatever it showed until
 * the clock next moves, which for a GM who just set them looks like nothing
 * happened.
 *
 * Deliberately not the world-time handler: that also restocks anything it
 * finds due, and this is the one moment when a shop is most likely to look
 * due for reasons the GM did not intend. Only the open sign is touched.
 * @param {Actor[]} actors
 */
async function gbRefreshOpenStatus(actors) {
  const worldTime = game.time?.worldTime ?? 0;
  const holiday = gbHolidayAt(game.time?.components);
  for (const actor of actors ?? []) {
    try {
      const shop = gbShopData(actor);
      if (!shop) continue;
      const verdict = gbEvaluateSchedule(game.time?.components, worldTime, shop.hours, shop.restock, holiday);
      verdict.closed = gbHeldClosed(shop.held, verdict.closed);
      const showing = foundry.utils.getProperty(actor, `flags.${GB_IP}.data.openTimes.status`);
      const wanted = verdict.closed ? "closed" : "open";
      if (showing === wanted) continue;
      await actor.update({ [`flags.${GB_IP}.data.openTimes.status`]: wanted });
      if (typeof gbSetShopTokensHidden === "function") await gbSetShopTokensHidden(actor, verdict.closed);
    } catch (err) {
      console.warn(`Angel's Emporium | could not refresh ${actor?.name} after a schedule change:`, err);
    }
  }
}

/** The form fields both windows share, prepared once. */
function gbScheduleFieldContext(shop) {
  const hours = shop?.hours ?? {};
  return {
    hours: {
      enabled: !!hours.enabled,
      open: { hour: hours.open?.hour ?? 9, minute: hours.open?.minute ?? 0 },
      close: { hour: hours.close?.hour ?? 18, minute: hours.close?.minute ?? 0 },
      keepsHolidays: hours.keepsHolidays !== false
    },
    weekdays: gbWeekdayChoices(hours.closedWeekdays ?? []),
    restock: { mode: shop?.restock?.mode ?? "manual" },
    // Never zero in the box: a GM switching to a schedule should find a sane
    // number waiting rather than one the form would reject.
    restockDays: Number(shop?.restock?.intervalDays) || 7
  };
}

/** Read both fieldsets out of a rendered window. */
function gbReadScheduleForm(element) {
  const value = (name) => element.querySelector(`[name="${name}"]`);
  return {
    hoursEnabled: !!value("hoursEnabled")?.checked,
    openHour: value("openHour")?.value,
    openMinute: value("openMinute")?.value,
    closeHour: value("closeHour")?.value,
    closeMinute: value("closeMinute")?.value,
    closedWeekdays: [...element.querySelectorAll('[name="closedWeekdays"]:checked')].map(el => Number(el.value)),
    keepsHolidays: value("keepsHolidays") ? !!value("keepsHolidays").checked : true,
    restockMode: element.querySelector('[name="restockMode"]:checked')?.value,
    restockDays: value("restockDays")?.value
  };
}

/**
 * One shop, and how far the change should reach.
 */
class GBScheduleDialog extends GBSchedHbs(GBSchedAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-schedule",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Schedule.Window", icon: "fas fa-clock", resizable: true },
    position: { width: 560, height: 620 },
    classes: ["grand-bazaar", "gb-dialog", "gb-schedule"],
    actions: { save: GBScheduleDialog.#onSave }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/schedule.hbs" } };

  constructor(options = {}) {
    super(options);
    this.actor = options.actor ?? null;
    this.scope = "shop";
  }

  async _prepareContext() {
    const shops = gbScheduleShops();
    const anchor = shops.find(s => s.id === this.actor?.id) ?? null;
    const scopes = gbScheduleScopes(shops, anchor).map(s => ({
      id: s.id,
      selected: s.id === this.scope,
      label: s.id === "folder"
        ? gbCount("Schedule.Scope.Folder", s.count, { folder: s.folder ?? "" })
        : gbCount(s.id === "world" ? "Schedule.Scope.World" : "Schedule.Scope.Shop", s.count)
    }));

    const reach = gbScheduleTargets(shops, this.scope, anchor).length;
    return {
      ...gbScheduleFieldContext(anchor?.shop ?? {}),
      actorName: this.actor?.name ?? "",
      scopes,
      manyScopes: scopes.length > 1,
      saveLabel: gbCount("Schedule.Save", reach)
    };
  }

  /** As tall as what is in it (0.156.0): at its fixed height half the window was empty. */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFitToContent(this);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    gbWireDials(this.element);
    // The reach select changes the button's own promise, so it has to re-render
    // on change rather than on click: a keyboard user arrowing past an option
    // would otherwise save to a set of shops the button never named.
    const select = this.element.querySelector('[name="scope"]');
    select?.addEventListener("change", (event) => {
      const chosen = event.target.value;
      if (!chosen || chosen === this.scope) return;
      this.scope = chosen;
      this.render();
    });
  }

  static async #onSave() {
    const form = gbReadScheduleForm(this.element);
    const hours = gbHoursFromForm(form);

    const shops = gbScheduleShops();
    const anchor = shops.find(s => s.id === this.actor?.id) ?? null;
    const ids = new Set(gbScheduleTargets(shops, this.scope, anchor));
    const actors = shops.filter(s => ids.has(s.id)).map(s => s.actor);

    // Never a silent write across a town. Anything past the shop in front of
    // the GM says which shops, by name.
    if (actors.length > 1) {
      const names = actors.map(a => a.name).sort();
      const shown = names.slice(0, 8).join(", ");
      const yes = await gbDialog.confirm({
        window: { title: "GRAND-BAZAAR.Schedule.Window", icon: "fas fa-clock" },
        content: `<p>${gbCount("Schedule.Confirm", actors.length)}</p><p class="hint">${shown}${
          names.length > 8 ? " " + gbCount("Art.AndMore", names.length - 8) : ""}</p>`,
        rejectClose: false
      });
      if (!yes) return;
    }

    const written = await gbWriteSchedule(actors, hours, form);
    gbInfoCount("Schedule.Done", written);
    await this.close();
  }
}

/**
 * Every shop, what it does now, and a form for the ticked ones.
 */
class GBScheduleBoard extends GBSchedHbs(GBSchedAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-schedule-board",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Schedule.Across", icon: "fas fa-clock", resizable: true },
    position: { width: 620, height: 700 },
    classes: ["grand-bazaar", "gb-dialog", "gb-schedule"],
    actions: {
      save: GBScheduleBoard.#onSave,
      pick: GBScheduleBoard.#onPick,
      all: GBScheduleBoard.#onAll,
      none: GBScheduleBoard.#onNone,
      town: GBScheduleBoard.#onTown
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/schedule-board.hbs" } };

  /** The dials wired as the board draws (0.156.0). */
  _onRender(context, options) {
    super._onRender?.(context, options);
    gbWireDials(this.element);
  }

  /** Ids the GM has ticked. Not persisted: it is a selection, not a setting. */
  picked = new Set();

  async _prepareContext() {
    const shops = gbScheduleShops();

    // The form shows the first ticked shop's settings, so opening the board and
    // ticking one thing does not present a blank slate that would wipe it.
    const first = shops.find(s => this.picked.has(s.id)) ?? shops[0];
    const chosen = this.picked.size;

    return {
      ...gbScheduleFieldContext(first?.shop ?? {}),
      shops: shops.map(s => ({
        id: s.id,
        name: s.name,
        folder: s.folder,
        picked: this.picked.has(s.id),
        line: gbT(gbScheduleLine(s.shop?.hours, s.shop?.restock))
      })),
      total: shops.length,
      // Each town once, with how many of its shops are shut (D-AE2).
      towns: gbScheduleTowns(shops.map(s => ({ folder: s.folder, closed: gbShopShowsClosed(s.actor) }))),
      chosen,
      keeping: shops.filter(s => s.shop?.hours?.enabled || s.shop?.restock?.mode === "interval").length,
      // Never "Save to 0 shops" (0.156.0): the button is off until a shop is ticked, and says so.
      saveLabel: chosen ? gbCount("Schedule.Save", chosen) : gbT("Schedule.TickFirst")
    };
  }

  static #onPick(event, target) {
    const id = target?.dataset?.shop;
    if (!id) return;
    if (target.checked) this.picked.add(id);
    else this.picked.delete(id);
    this.render();
  }

  static #onAll() {
    for (const shop of gbScheduleShops()) this.picked.add(shop.id);
    this.render();
  }

  static #onNone() {
    this.picked.clear();
    this.render();
  }

  /** Close or open every shop in one town at once, asked first (D-AE2). */
  static async #onTown(event, target) {
    const folder = target?.dataset?.folder ?? "";
    const open = target?.dataset?.open === "1";
    const actors = gbScheduleShops().filter(s => (s.folder ?? "") === folder).map(s => s.actor);
    if (!actors.length) return;
    const town = folder || gbT("Schedule.Town.NoFolder");
    const yes = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Schedule.Across", icon: "fas fa-clock" },
      content: `<p>${gbEscapeHtml(open ? gbCount("Schedule.Town.OpenAsk", actors.length, { town }) : gbCount("Schedule.Town.CloseAsk", actors.length, { town }))}</p>`,
      rejectClose: false
    });
    if (!yes) return;
    let done = 0;
    for (const actor of actors) if (await gbSetShopOpen(actor, open)) done++;
    if (open) gbInfoCount("Schedule.Town.Opened", done, { town });
    else gbInfoCount("Schedule.Town.Closed", done, { town });
    this.render();
  }

  static async #onSave() {
    if (!this.picked.size) return;
    const form = gbReadScheduleForm(this.element);
    const hours = gbHoursFromForm(form);
    const actors = gbScheduleShops().filter(s => this.picked.has(s.id)).map(s => s.actor);

    const names = actors.map(a => a.name).sort();
    const yes = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Schedule.Across", icon: "fas fa-clock" },
      content: `<p>${gbCount("Schedule.Confirm", actors.length)}</p><p class="hint">${
        names.slice(0, 8).join(", ")}${names.length > 8 ? " " + gbCount("Art.AndMore", names.length - 8) : ""}</p>`,
      rejectClose: false
    });
    if (!yes) return;

    const written = await gbWriteSchedule(actors, hours, form);
    gbInfoCount("Schedule.Done", written);
    this.render();
  }
}

/**
 * The dials (0.156.0, the owner's look A of three): what their buttons do and
 * what their labels say as a GM changes them, in Generate a shop and both
 * Hours windows. Every value stays in the field it always had, so what reads
 * the form is unchanged.
 * @param {HTMLElement} root
 */
function gbWireDials(root) {
  if (!root?.querySelector) return;
  const field = (name) => root.querySelector(`[name="${name}"]`);

  const prices = root.querySelector("[data-gb-prices]");
  const buy = field("buyMod"), sell = field("sellMod");
  if (prices && buy && sell) {
    const show = () => {
      prices.querySelector('[data-gb-show="buy"]').textContent = gbDialPercent(buy.value);
      prices.querySelector('[data-gb-show="sell"]').textContent = gbDialPercent(sell.value);
      prices.querySelector("[data-gb-example]").textContent = gbDialExample(buy.value, sell.value);
      for (const chip of prices.querySelectorAll("[data-gb-buy]")) chip.classList.toggle("gb-on", Number(chip.dataset.gbBuy) === Number(buy.value));
    };
    buy.addEventListener("input", show);
    sell.addEventListener("input", show);
    for (const chip of prices.querySelectorAll("[data-gb-buy]")) chip.addEventListener("click", () => { buy.value = chip.dataset.gbBuy; show(); });
    show();
  }

  const hours = root.querySelector("[data-gb-hours]");
  if (hours) {
    const time = (which) => ({ hour: Number(field(`${which}Hour`)?.value) || 0, minute: Number(field(`${which}Minute`)?.value) || 0 });
    const draw = () => {
      for (const which of ["open", "close"]) {
        const shown = hours.querySelector(`[data-gb-show="${which}"]`);
        if (shown) shown.textContent = gbTimeText(time(which));
      }
      hours.querySelector(".gb-hours-open")?.replaceChildren(...gbHoursSpans(time("open"), time("close")).map(span => {
        const piece = document.createElement("span");
        piece.style.left = `${span.from}%`;
        piece.style.width = `${span.width}%`;
        return piece;
      }));
    };
    for (const button of hours.querySelectorAll("[data-gb-step]")) button.addEventListener("click", () => {
      const which = button.dataset.gbStep;
      const next = gbStepTime(time(which), Number(button.dataset.gbBy));
      field(`${which}Hour`).value = next.hour;
      field(`${which}Minute`).value = next.minute;
      draw();
    });
    draw();
  }

  for (const button of root.querySelectorAll("[data-gb-days]")) button.addEventListener("click", () => {
    const box = field("restockDays");
    if (box) box.value = Math.max(1, (Math.round(Number(box.value)) || 1) + Number(button.dataset.gbDays));
  });
}

/** The price dials, registered once like the schedule fields (0.156.0). */
function gbRegisterPricePartial() {
  foundry.applications.handlebars.getTemplate?.("modules/grand-bazaar/templates/price-dials.hbs")
    ?.then?.(fn => Handlebars.registerPartial("priceDials", fn))
    ?.catch?.(err => console.error("Angel's Emporium | could not register the price dials:", err));
}

/** The shared fieldsets, registered once so both windows can include them. */
function gbRegisterSchedulePartial() {
  foundry.applications.handlebars.getTemplate?.("modules/grand-bazaar/templates/schedule-fields.hbs")
    ?.then?.(fn => Handlebars.registerPartial("scheduleFields", fn))
    ?.catch?.(err => console.error("Angel's Emporium | could not register the schedule fields:", err));
}

/**
 * The world's holidays (shops with a daily life, the owner's look A, 2026-11-27): one list for the world, each a
 * name, a date in the world's calendar, how many days it lasts and what the shutters' notice says. A shop that keeps
 * hours shuts for each. GM only.
 */
class GBHolidays extends GBSchedHbs(GBSchedAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-holidays",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Daily.Holidays.Window", icon: "fas fa-holly-berry", resizable: true },
    position: { width: 640, height: 560 },
    form: { handler: GBHolidays.#onSubmit, closeOnSubmit: true },
    classes: ["grand-bazaar", "gb-dialog", "gb-holidays"],
    actions: { add: GBHolidays.#onAdd, remove: GBHolidays.#onRemove }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/holidays.hbs" } };

  /** The rows being edited, kept through a redraw; null until first drawn from the world's list. */
  rows = null;

  async _prepareContext() {
    this.rows ??= (gbSetting("shopHolidays", []) ?? []).map(gbCleanHoliday).filter(Boolean);
    const months = gbCalendarMonths();
    return {
      rows: this.rows.map((h, index) => ({
        index, name: h.name, day: h.day, days: h.days, notice: h.notice,
        months: months.map(m => ({ ...m, selected: m.index === h.month }))
      })),
      empty: !this.rows.length
    };
  }

  /** What the form holds now, so Add and Remove keep what was typed. */
  #readRows() {
    const form = this.element instanceof HTMLFormElement ? this.element : this.element?.querySelector?.("form");
    if (!form) return this.rows ?? [];
    return gbHolidaysFromForm(Object.fromEntries(new FormData(form).entries()), { keepBlank: true });
  }

  static #onAdd() {
    this.rows = [...this.#readRows(), { name: "", month: 0, day: 1, days: 1, notice: "" }];
    this.render();
  }

  static #onRemove(event, target) {
    const at = Number(target?.dataset?.index);
    this.rows = this.#readRows().filter((_, i) => i !== at);
    this.render();
  }

  static async #onSubmit(event, form) {
    await game.settings.set(GB_ID, "shopHolidays", gbHolidaysFromForm(Object.fromEntries(new FormData(form).entries())));
    gbInfo("Daily.Holidays.Saved");
  }
}

/**
 * The holidays a form holds, in its order: name-N, month-N, day-N, days-N, notice-N for each row N. Rows with no
 * name are dropped unless keepBlank (a row just added, still being typed). Pure.
 * @param {object} form
 * @param {{keepBlank?: boolean}} [opts]
 * @returns {Array<{name: string, month: number, day: number, days: number, notice: string}>}
 */
function gbHolidaysFromForm(form, { keepBlank = false } = {}) {
  const rows = new Set(Object.keys(form ?? {}).map(k => /^name-(\d+)$/.exec(k)?.[1]).filter(Boolean));
  return [...rows].map(Number).sort((a, b) => a - b).map(n => {
    const raw = { name: form[`name-${n}`], month: form[`month-${n}`], day: form[`day-${n}`], days: form[`days-${n}`], notice: form[`notice-${n}`] };
    const blank = keepBlank ? { ...gbCleanHoliday({ ...raw, name: "-" }), name: "" } : null;
    return gbCleanHoliday(raw) ?? blank;
  }).filter(Boolean);
}

/** The world calendar's months, intercalary days among them, for the holidays' date; twelve plain ones without one. */
function gbCalendarMonths() {
  let months = [];
  try {
    months = (game.time?.calendar?.months?.values ?? []).map((m, index) => ({
      index, label: String(game.i18n.localize(m?.name ?? "") || m?.abbreviation || index + 1)
    }));
  } catch { months = []; }
  if (!months.length) months = Array.from({ length: 12 }, (_, index) => ({ index, label: gbT("Daily.Holidays.MonthN", { n: index + 1 }) }));
  return months;
}

/** Open the holidays, for a GM. */
function gbOpenHolidays() {
  if (!game.user?.isGM) return null;
  const open = gbOpenWindow("grand-bazaar-holidays");
  if (open) { open.bringToFront?.(); return open; }
  return new GBHolidays().render(true);
}

Object.assign(globalThis, { GBScheduleDialog, GBScheduleBoard, GBHolidays });

/**
 * The towns on the Hours board: each folder once, in board order, with its
 * shop count and how many are shut. Pure.
 * @param {Array<{folder: string|null, closed: boolean}>} rows
 * @returns {Array<{folder: string, count: number, closed: number, allClosed: boolean}>}
 */
function gbScheduleTowns(rows) {
  const towns = new Map();
  for (const r of rows ?? []) {
    const key = r?.folder ?? "";
    const t = towns.get(key) ?? { folder: key, count: 0, closed: 0 };
    t.count++;
    if (r?.closed) t.closed++;
    towns.set(key, t);
  }
  return [...towns.values()].map(t => ({ ...t, allClosed: t.count > 0 && t.closed === t.count }));
}

(globalThis.GB_RAN ??= new Set()).add("scripts/schedule-ui.js");
