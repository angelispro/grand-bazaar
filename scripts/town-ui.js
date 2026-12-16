/**
 * grand-bazaar | town-ui.js
 *
 * The party is back in town (E10, the owner's pick B, 0.160.0): one window for
 * a whole town after downtime. Step one picks the town, the party's level and
 * how (top up or fresh shelves); step two shows what each shop would get, with
 * a tick each, and one button does them all.
 *
 * Built on the two paths a single shop already has: gbPlanRevisit and
 * gbTopUpShop for a top-up, gbRestockShop for a fresh shelf. Each shop keeps a
 * copy of its old shelf and dials first, so Undo the last restock covers every
 * one, its party level included.
 */

const { ApplicationV2: GBTownBoardAppV2, HandlebarsApplicationMixin: GBTownBoardHbs } = foundry.applications.api;

/**
 * The towns the shops stand in: each folder once with how many merchants are
 * in it, largest first. A shop in no folder is under "". Pure.
 * @param {Array<{folder: string|null, shop: object}>} shops
 * @returns {Array<{folder: string, count: number}>}
 */
function gbTownChoices(shops) {
  const towns = new Map();
  for (const s of shops ?? []) {
    if (!gbTownCanRestock(s.shop)) continue;
    const key = s.folder ?? "";
    towns.set(key, (towns.get(key) ?? 0) + 1);
  }
  return [...towns.entries()].map(([folder, count]) => ({ folder, count }))
    .sort((a, b) => b.count - a.count || a.folder.localeCompare(b.folder));
}

/** A merchant made from a theme: what this board can top up or restock. Pure. */
function gbTownCanRestock(shop) {
  return !!shop && !shop.book && (!shop.pileKind || shop.pileKind === "merchant");
}

/**
 * The line a shop gets on step two. Pure.
 * @param {{how: string, arrivals?: object[]|null}} row
 * @returns {{key: string, data: object}}
 */
function gbTownLine({ how, arrivals = null }) {
  if (how === "fresh") return { key: "Town.LineFresh", data: {} };
  const list = arrivals ?? [];
  if (!list.length) return { key: "Town.LineNothing", data: {} };
  const names = list.slice(0, 3).map(a => a.name).filter(Boolean).join(", ");
  return { key: "Town.LineAdds", data: { count: list.length, names: list.length > 3 ? `${names}...` : names } };
}

class GBTownBoard extends GBTownBoardHbs(GBTownBoardAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-town-board",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Town.Window", icon: "fas fa-person-walking-luggage", resizable: true },
    position: { width: 520, height: 560 },
    classes: ["grand-bazaar", "gb-dialog", "gb-town-board"],
    actions: { next: GBTownBoard.#onNext, back: GBTownBoard.#onBack, pick: GBTownBoard.#onPick, go: GBTownBoard.#onGo }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/town-board.hbs" } };

  step = 1;
  town = null;
  level = null;
  how = "topup";
  /** Step two's rows: the actor, its plan when topping up, and whether it is ticked. */
  rows = [];
  busy = false;

  async _prepareContext() {
    const shops = gbScheduleShops();
    const towns = gbTownChoices(shops);
    if (this.town === null || !towns.some(t => t.folder === this.town)) this.town = towns[0]?.folder ?? null;
    this.level ??= gbDefaultLevel();
    const noFolder = gbT("Schedule.Town.NoFolder");
    const ticked = this.rows.filter(r => r.ticked).length;
    return {
      step1: this.step === 1,
      step2: this.step === 2,
      busy: this.busy,
      none: !towns.length,
      towns: towns.map(t => ({ folder: t.folder, label: gbCount("Town.Choice", t.count, { town: t.folder || noFolder }), selected: t.folder === this.town })),
      level: this.level,
      topup: this.how === "topup",
      fresh: this.how === "fresh",
      levelHint: gbT("Town.HowTopUpHint", { level: this.level }),
      rows: this.rows.map(r => ({ id: r.actor.id, name: r.actor.name, ticked: r.ticked, line: say(gbTownLine(r)) })),
      goLabel: ticked ? gbCount("Town.Go", ticked) : gbT("Town.TickFirst"),
      canGo: ticked > 0 && !this.busy
    };
    function say(r) { return gbT(r.key, r.data); }
  }

  /** Read step one's choices out of the window. */
  #readStepOne() {
    const el = this.element;
    const town = el?.querySelector("[name=town]")?.value;
    if (town !== undefined) this.town = town;
    const level = Number(el?.querySelector("[name=level]")?.value);
    if (Number.isFinite(level) && level > 0) this.level = Math.max(1, Math.min(20, Math.floor(level)));
    this.how = el?.querySelector("[name=how]:checked")?.value === "fresh" ? "fresh" : "topup";
  }

  /** Step two: plan each shop of the town, ticked unless it would get nothing. */
  static async #onNext() {
    this.#readStepOne();
    const actors = gbScheduleShops().filter(s => (s.folder ?? "") === (this.town ?? "") && gbTownCanRestock(s.shop)).map(s => s.actor);
    this.busy = true;
    this.render();
    const rows = [];
    for (const actor of actors) {
      if (this.how === "fresh") { rows.push({ actor, how: "fresh", ticked: true }); continue; }
      let planned = null;
      try { planned = await gbPlanRevisit(actor, this.level); } catch (err) { console.warn(`Angel's Emporium | could not plan ${actor.name}:`, err); }
      rows.push({ actor, how: "topup", arrivals: planned?.arrivals ?? [], plan: planned?.plan ?? null, ticked: !!planned?.arrivals?.length });
    }
    this.rows = rows;
    this.busy = false;
    this.step = 2;
    this.render();
  }

  static #onBack() {
    this.step = 1;
    this.rows = [];
    this.render();
  }

  static #onPick(event, target) {
    const row = this.rows.find(r => r.actor.id === target?.dataset?.id);
    if (row) row.ticked = !!target.checked;
    this.render();
  }

  /** Every ticked shop, one after another; each keeps its old shelf for Undo first. */
  static async #onGo() {
    const chosen = this.rows.filter(r => r.ticked);
    if (!chosen.length || this.busy) return;
    this.busy = true;
    this.render();
    let done = 0;
    for (const row of chosen) {
      try {
        if (row.how === "fresh") {
          // Kept before the level changes, so Undo puts the old level back too.
          await gbKeepLastShelf(row.actor);
          await row.actor.update({ [`flags.${GB_ID}.shop.dials.level`]: this.level });
          if (await gbRestockShop(row.actor, { keepShelf: false })) done++;
        } else if (row.arrivals?.length && row.plan) {
          await gbKeepLastShelf(row.actor);
          if (await gbTopUpShop(row.actor, this.level, row.arrivals, row.plan)) done++;
        }
        if (typeof gbBoardNews === "function") await gbBoardNews(row.actor, "Board.News.Restocked");
      } catch (err) {
        console.error(`Angel's Emporium | back in town: ${row.actor?.name} failed:`, err);
      }
    }
    gbInfoCount("Town.Done", done, { town: this.town || gbT("Schedule.Town.NoFolder") });
    this.busy = false;
    await this.close();
  }
}

Object.assign(globalThis, { GBTownBoard });

(globalThis.GB_RAN ??= new Set()).add("scripts/town-ui.js");
