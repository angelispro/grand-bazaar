/**
 * grand-bazaar | appraise-ui.js
 *
 * The Appraiser in a running world: where unpriced things are, writing their
 * prices, remembering what was written so it can be undone, and the GM's
 * window. What an item is worth is decided in appraise.js; this decides where
 * to look, who writes, and when.
 *
 * Only the responsible GM's client writes. An item that turns up while no GM
 * is connected waits in the window, ready to price.
 */

/**
 * Whether the Appraiser looks in an actor: a player's character (or anything
 * a player owns), or an Item Piles pile of any kind (a body, a vault, a
 * shop). Never a living NPC: its gear is appraised when its body becomes a pile.
 *
 * @param {Actor} actor
 * @returns {boolean}
 */
function gbAppraisesHolder(actor) {
  if (!actor) return false;
  return !!actor.hasPlayerOwner || !!game.itempiles?.API?.isValidItemPile?.(actor);
}

/**
 * Everywhere the Appraiser looks, each with its items: the world's actors it
 * appraises, every unlinked token on every scene whose own actor it
 * appraises (a body is priced on its token, never on the actor it came
 * from), and the Items sidebar.
 *
 * @returns {Array<{holder: Actor|null, name: string, items: Item[]}>}
 */
function gbAppraisalHolders() {
  const out = [];
  for (const actor of game.actors ?? []) {
    if (gbAppraisesHolder(actor)) out.push({ holder: actor, name: actor.name, items: [...(actor.items ?? [])] });
  }
  for (const scene of game.scenes ?? []) {
    for (const token of scene.tokens ?? []) {
      if (token.actorLink || !token.actor || !gbAppraisesHolder(token.actor)) continue;
      out.push({ holder: token.actor, name: token.name ?? token.actor.name, items: [...(token.actor.items ?? [])] });
    }
  }
  out.push({ holder: null, name: gbT("Appraiser.Sidebar"), items: [...(game.items ?? [])] });
  return out;
}

/** The last reading of the compendiums, shared by the arrivals of a moment (a "take all", an import). */
let GB_APPRAISAL_CONTEXT = null;

/** How long one reading of the compendiums serves the arrivals after it, in ms. */
const GB_APPRAISAL_CONTEXT_MS = 5000;

/**
 * What appraising needs: the ruleset, and the catalogue the shops are stocked
 * from, read by name and by base item. One reading serves every arrival of
 * the next few seconds, and those arriving while it is being read. A
 * catalogue that cannot be built costs only the compendium and base-item steps.
 *
 * @returns {Promise<{rulesVersion: string, catalog: {byName: Map, byBase: Map}}>}
 */
async function gbAppraisalContext() {
  const now = Date.now();
  if (GB_APPRAISAL_CONTEXT && now - GB_APPRAISAL_CONTEXT.at < GB_APPRAISAL_CONTEXT_MS) return GB_APPRAISAL_CONTEXT.promise;
  const promise = gbReadAppraisalContext();
  GB_APPRAISAL_CONTEXT = { promise, at: now };
  return promise;
}

/** One reading of the compendiums for gbAppraisalContext. Never rejects. */
async function gbReadAppraisalContext() {
  const rulesVersion = gbCurrentRuleset();
  let entries = [];
  try {
    ({ entries } = await gbBuildCatalog({ rulesVersion, includeSpells: false, settingPack: gbActivePack() }));
  } catch (err) {
    console.warn("Angel's Emporium | the Appraiser could not read the compendiums, so it prices without them:", err);
  }
  return { rulesVersion, catalog: gbAppraisalCatalog(entries ?? []) };
}

/** A row for the window and the press: the item, who holds it, and its price and source when it has one. */
function gbAppraisalRow(item, holder, verdict) {
  return { uuid: item.uuid, name: item.name, holder,
    ...(verdict.status === "ready" ? { gp: verdict.gp, writes: gbAppraisalWrittenGp(item, verdict.gp), source: verdict.source } : {}),
    ...(verdict.source === "base" ? { base: String(item.system?.type?.baseItem ?? "") } : {}) };
}

/** Holder, then item, as a reader scans a list. */
function gbAppraisalSort(rows) {
  return rows.sort((a, b) => String(a.holder).localeCompare(String(b.holder)) || String(a.name).localeCompare(String(b.name)));
}

/**
 * Every unpriced thing the Appraiser can see, by what it needs: ready to
 * price, needs the GM, or waiting to be identified.
 *
 * @returns {Promise<{ready: object[], needs: object[], wait: object[]}>}
 */
async function gbAppraiseWorld() {
  const ctx = await gbAppraisalContext();
  const out = { ready: [], needs: [], wait: [] };
  for (const { name, items } of gbAppraisalHolders()) {
    for (const item of items) {
      const verdict = gbAppraise(item, ctx);
      if (verdict) out[verdict.status].push(gbAppraisalRow(item, name, verdict));
    }
  }
  for (const rows of Object.values(out)) gbAppraisalSort(rows);
  return out;
}

/** The appraisals the world remembers, newest first. */
function gbAppraisalLog() {
  const log = gbSetting("appraisalLog", []);
  return Array.isArray(log) ? log : [];
}

/**
 * Change the log, one change at a time, each reading the log as the last left
 * it: arrivals at once (a "take all", an import) would otherwise each write
 * over the others.
 *
 * @param {function(object[]): object[]} change
 * @returns {Promise<void>}
 */
function gbChangeAppraisalLog(change) {
  return gbOneAtATime("appraisal-log", () => game.settings.set(GB_ID, "appraisalLog", change(gbAppraisalLog())));
}

/** Remember appraisals just written (each {uuid, name, holder, gp, source, at, press, rehearsal}), newest first. */
async function gbRememberAppraisals(rows) {
  if (!rows.length) return;
  await gbChangeAppraisalLog(log => gbAppraisalLogAdd(log, rows));
}

/**
 * Who may write now: anyone a GM, for what a GM asked for in the window;
 * only the one GM who writes for the world, for what happens on its own
 * (an arrival, a body), so two GMs never write it twice.
 */
function gbAppraisalMayWrite(deliberate) {
  return deliberate ? !!game.user?.isGM : gbResponsibleGM();
}

/** The rehearsal a holder belongs to, if any, so a rehearsal's appraisals go with it. */
function gbAppraisalRehearsal(holder) {
  return holder && typeof gbRehearsalRun === "function" ? String(gbRehearsalRun(holder) ?? "") : "";
}

/**
 * Write item updates, one batch per holder (the Items sidebar's as one), then
 * remember every one that landed in a single change to the log. A holder whose
 * write fails is noted in the console and skipped, and the others' records are
 * kept; a log that cannot be written is noted too, and never undoes a price.
 *
 * @param {Map<object|null, {updates: object[], rows: object[]}>} groups
 * @returns {Promise<number>} how many were written
 */
async function gbAppraisalBatches(groups) {
  const landed = [];
  for (const [parent, { updates, rows }] of groups) {
    if (!updates.length) continue;
    try {
      if (parent) await parent.updateEmbeddedDocuments("Item", updates);
      else await Item.updateDocuments(updates);
      landed.push(...rows);
    } catch (err) {
      console.warn(`Angel's Emporium | could not price ${parent?.name ?? gbT("Appraiser.Sidebar")}'s items:`, err);
    }
  }
  try { await gbRememberAppraisals(landed); } catch (err) { console.warn("Angel's Emporium | could not remember the appraisals for undo:", err); }
  return landed.length;
}

/**
 * Price the rows given (gbAppraiseWorld's ready rows, or one row), each read
 * again first: an item priced, left, deleted or otherwise changed since the
 * list was drawn is skipped, never overwritten. One batch per holder, and
 * every price written remembered for the undo. On the responsible GM's
 * client only.
 *
 * @param {object[]} rows  each {uuid, name, holder, gp, source}
 * @param {{press?: string, deliberate?: boolean}} [opts]  the press's id, "" for an item priced as it
 *   appeared; deliberate, a GM's own press (any GM), else an automatic write (the writing GM only)
 * @returns {Promise<number>} how many were written
 */
async function gbWriteAppraisals(rows, { press = "", deliberate = false } = {}) {
  if (!gbAppraisalMayWrite(deliberate)) return 0;
  // One writer at a time: a pile token and its item, or a press and an
  // arrival, each read the item again after the last has written it, so it
  // is priced, and remembered, once.
  return gbOneAtATime("appraisal-write", () => gbWriteAppraisalsNow(rows, press));
}

/** gbWriteAppraisals' work, in turn. */
async function gbWriteAppraisalsNow(rows, press) {
  const groups = new Map();
  const at = Date.now();
  for (const row of rows ?? []) {
    if (!(Number(row?.gp) > 0)) continue;
    let item = null;
    try { item = await fromUuid(row.uuid); } catch { item = null; }
    if (!item || gbAppraisalState(item) !== "open") continue;
    const parent = item.parent ?? null;
    if (!groups.has(parent)) groups.set(parent, { updates: [], rows: [] });
    const update = gbAppraisalUpdate(item, { gp: row.gp, source: row.source, at, press });
    groups.get(parent).updates.push({ _id: item.id, ...update });
    groups.get(parent).rows.push({ uuid: row.uuid, name: item.name, holder: row.holder, gp: update["flags.grand-bazaar.appraised"].gp,
      source: row.source, at, press, rehearsal: gbAppraisalRehearsal(parent), ...(row.base ? { base: row.base } : {}) });
  }
  return gbAppraisalBatches(groups);
}

/**
 * Price everything ready in one actor, whatever kind of actor it is: a body
 * the moment it becomes a pile, or a rehearsal's throwaway.
 *
 * @param {Actor} actor
 * @param {{press?: string}} [opts]
 * @returns {Promise<number>} how many were written
 */
async function gbAppraiseHolder(actor, { press = "" } = {}) {
  if (!actor || !gbResponsibleGM()) return 0;
  const ctx = await gbAppraisalContext();
  const rows = [];
  const holder = actor.token?.name ?? actor.name;
  for (const item of actor.items ?? []) {
    const verdict = gbAppraise(item, ctx);
    if (verdict?.status === "ready") rows.push(gbAppraisalRow(item, holder, verdict));
  }
  return gbWriteAppraisals(rows, { press });
}

/** An item by uuid, or null however the lookup fails. */
async function gbAppraisalItem(uuid) {
  try { return (await fromUuid(uuid)) ?? null; } catch { return null; }
}

/** The holder's name a log row gives an item. */
function gbAppraisalHolderName(item) {
  return item?.parent?.token?.name ?? item?.parent?.name ?? gbT("Appraiser.Sidebar");
}

/**
 * The GM's own price for an item that needs one: written, and remembered as
 * theirs ("gm").
 *
 * @param {string} uuid
 * @param {number} gp
 * @returns {Promise<boolean>}
 */
async function gbSetPriceByGM(uuid, gp) {
  const price = Number(gp);
  if (!gbAppraisalMayWrite(true) || !(price > 0)) return false;
  const item = await gbAppraisalItem(uuid);
  const state = item ? gbAppraisalState(item) : "";
  if (state !== "open" && state !== "undone") return false;
  const at = Date.now();
  const update = gbAppraisalUpdate(item, { gp: price, source: "gm", at });
  await item.update(update);
  await gbRememberAppraisals([{ uuid, name: item.name, holder: gbAppraisalHolderName(item), gp: update["flags.grand-bazaar.appraised"].gp,
    source: "gm", at, press: "", rehearsal: gbAppraisalRehearsal(item.parent) }]);
  return true;
}

/**
 * Leave an item unpriced on purpose (a quest's idol): never listed again.
 *
 * @param {string} uuid
 * @returns {Promise<boolean>}
 */
async function gbLeaveUnpriced(uuid) {
  if (!gbAppraisalMayWrite(true)) return false;
  const item = await gbAppraisalItem(uuid);
  if (!item || gbAppraisalState(item) === "priced") return false;
  await item.update({ "flags.grand-bazaar.appraised": { leave: true } });
  return true;
}

/**
 * Undo one appraisal: unpriced again and marked undone, only while the item
 * still carries the price written. The log row records what came of it.
 *
 * @param {object} row  a log row
 * @returns {Promise<"undo"|"changed"|"gone">}
 */
async function gbUndoAppraisal(row) {
  if (!gbAppraisalMayWrite(true)) return "gone";
  const verdict = await gbUndoOne(row);
  await gbMarkUndone([{ row, verdict }]);
  return verdict;
}

/** Undo one without touching the log. */
async function gbUndoOne(row) {
  const item = await gbAppraisalItem(row?.uuid);
  const verdict = gbUndoVerdict(item, row);
  if (verdict === "undo") await item.update(gbUndoUpdate(item));
  return verdict;
}

/** Note on the log what each undo came to, so the window can say it. */
async function gbMarkUndone(results) {
  await gbChangeAppraisalLog(log => log.map(entry => {
    const hit = results.find(r => r.row.uuid === entry.uuid && r.row.at === entry.at);
    return hit ? { ...entry, undo: hit.verdict } : entry;
  }));
}

/**
 * Undo the last press: every appraisal it wrote that still carries its price.
 *
 * @returns {Promise<{undone: number, changed: number}>}
 */
async function gbUndoLastPress() {
  const out = { undone: 0, changed: 0 };
  if (!gbAppraisalMayWrite(true)) return out;
  const press = gbAppraisalLog().find(row => row.press && !row.undo)?.press;
  if (!press) return out;
  const results = [];
  for (const row of gbAppraisalLog().filter(r => r.press === press && !r.undo)) {
    const verdict = await gbUndoOne(row);
    results.push({ row, verdict });
    if (verdict === "undo") out.undone++;
    else if (verdict === "changed") out.changed++;
  }
  await gbMarkUndone(results);
  return out;
}

/**
 * An item that has just turned up (made, moved in, or identified), priced if
 * the setting is on, this is the responsible GM's client, it sits in a place
 * the Appraiser looks (never a compendium, never a living NPC), and a source
 * gives it a price. Anything else waits in the window.
 *
 * @param {Item} item
 * @returns {Promise<boolean>} whether a price was written
 */
async function gbAppraiseOnArrival(item) {
  if (!item || !gbSetting("appraiseOnArrival", true) || !gbResponsibleGM()) return false;
  if (item.pack || item.parent?.pack) return false;
  const holder = item.parent ?? null;
  if (holder && !gbAppraisesHolder(holder)) return false;
  // Cheap first: most items that arrive already have a price.
  if (gbAppraisalState(item) !== "open") return false;
  const verdict = gbAppraise(item, await gbAppraisalContext());
  if (verdict?.status !== "ready") return false;
  const name = holder ? (holder.token?.name ?? holder.name) : gbT("Appraiser.Sidebar");
  return (await gbWriteAppraisals([gbAppraisalRow(item, name, verdict)])) > 0;
}

/** A failure to appraise never stops what made the item. */
function gbAppraiseQuietly(item) {
  gbAppraiseOnArrival(item).catch(err => console.warn(`Angel's Emporium | could not appraise ${item?.name}:`, err));
}

// ── the window ───────────────────────────────────────────────────────────

const { ApplicationV2: GBApprAppV2, HandlebarsApplicationMixin: GBApprHbs } = foundry.applications.api;

/** What the window calls each source. */
const GB_APPRAISAL_SOURCE_KEYS = Object.freeze({
  list: "Appraiser.Source.list", description: "Appraiser.Source.description", compendium: "Appraiser.Source.compendium",
  rarity: "Appraiser.Source.rarity", gm: "Appraiser.Source.gm"
});

/** Where a price came from, as the window says it. */
function gbAppraisalSourceText(row) {
  const source = String(row?.source ?? "");
  if (source === "base") return gbT("Appraiser.Source.base", { item: gbMundaneName({ baseItem: row.base }) || row.base || "" });
  return gbT(GB_APPRAISAL_SOURCE_KEYS[source] ?? GB_APPRAISAL_SOURCE_KEYS.gm);
}

/**
 * How many unpriced things want the GM: ready to price, or needing a price.
 * For the toolbox, which opens often: read from the items alone, never the
 * compendiums (ready and needs together are every open or undone item).
 */
async function gbAppraiserCount() {
  let count = 0;
  for (const { items } of gbAppraisalHolders()) {
    for (const item of items) if (["open", "undone"].includes(gbAppraisalState(item))) count++;
  }
  return count;
}

/**
 * The Appraiser: a ledger of every unpriced thing in three sections (ready to
 * price, needs you, waiting to be identified), and the appraisals written,
 * with undo. GM only.
 */
/** An appraised thing's picture, when it can be found without a fetch. */
function gbAppraisalPicture(uuid) {
  try { return fromUuidSync(uuid)?.img || ""; } catch { return ""; }
}

/** The appraisals this screen has already washed in, so each comes in once. */
const GB_APPRAISAL_WASHED = new Set();

/** Whether a recent appraisal's picture washes in now: priced in the last quarter minute, not yet shown here. */
function gbAppraisalWashes(row) {
  const key = `${row?.uuid}@${row?.at}`;
  if (!row?.uuid || GB_APPRAISAL_WASHED.has(key) || !(Date.now() - Number(row.at) < 15000)) return false;
  GB_APPRAISAL_WASHED.add(key);
  return !(typeof gbCalm === "function" && gbCalm());
}

class GBAppraiser extends GBApprHbs(GBApprAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-appraiser",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Appraiser.Window", icon: "fas fa-scale-unbalanced", resizable: true },
    position: { width: 640, height: 540 },
    classes: ["grand-bazaar", "gb-dialog", "gb-appraiser"],
    actions: {
      price: GBAppraiser.#onPrice, toggle: GBAppraiser.#onToggle, setPrice: GBAppraiser.#onSetPrice,
      leave: GBAppraiser.#onLeave, undo: GBAppraiser.#onUndo, undoPress: GBAppraiser.#onUndoPress, view: GBAppraiser.#onView
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/appraiser.hbs" } };

  constructor(options = {}) {
    super(options);
    this.view = "ledger";
    this.unticked = new Set();
    this.world = null;
  }

  async _prepareContext() {
    // A tick redraws the list on screen; anything else reads the world afresh.
    const world = this.reuse && this.world ? this.world : await gbAppraiseWorld();
    this.reuse = false;
    this.world = world;
    const ready = world.ready.map(r => ({ ...r, ticked: !this.unticked.has(r.uuid), gpText: gbAppraisalPriceText(r.writes ?? r.gp),
      sourceText: gbAppraisalSourceText(r) }));
    const count = ready.filter(r => r.ticked).length;
    const when = (at) => { try { return new Date(at).toLocaleString(); } catch { return ""; } };
    const log = gbAppraisalLog();
    return {
      ledger: this.view === "ledger",
      ready, needs: world.needs, wait: world.wait,
      empty: !ready.length && !world.needs.length && !world.wait.length,
      count, priceLabel: gbCount("Appraiser.PriceThese", count),
      footer: gbT(gbSetting("appraiseOnArrival", true) ? "Appraiser.Auto" : "Appraiser.Manual"),
      recent: log.map(r => ({
        ...r, gpText: gbAppraisalPriceText(r.gp), sourceText: gbAppraisalSourceText(r), whenText: when(r.at),
        // Its picture, washed in the first time this screen shows it just priced (moments, the owner's pick B, 2026-11-26).
        img: gbAppraisalPicture(r.uuid), wash: gbAppraisalWashes(r),
        statusText: r.undo === "undo" ? gbT("Appraiser.Undone") : r.undo === "changed" ? gbT("Appraiser.Changed")
          : r.undo === "gone" ? gbT("Appraiser.Gone") : ""
      })),
      hasPress: log.some(r => r.press && !r.undo)
    };
  }

  /** A picture washing in is heard as a blot of ink. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    // Its two views, from the keyboard too (0.180.0).
    gbWireTabStrip(this.element?.querySelector?.(".gb-appraise-views"), { name: "appraiser", panelId: "gb-appraise-panel" });
    if (this.element?.querySelector?.(".gb-wash") && typeof gbSound === "function") gbSound("blot", { delay: 0.1 });
  }

  /** Leave a ready row out of the press, or put it back, and redraw the list on screen. */
  toggle(uuid) {
    this.untick(uuid);
    this.reuse = true;
    this.render();
  }

  /** Leave a ready row out of the press, or put it back. */
  untick(uuid) {
    if (!uuid) return;
    if (this.unticked.has(uuid)) this.unticked.delete(uuid); else this.unticked.add(uuid);
  }

  /** Price every ticked ready row, as one press. */
  async pressPrice() {
    const ready = (this.world ?? await gbAppraiseWorld()).ready.filter(r => !this.unticked.has(r.uuid));
    const written = await gbWriteAppraisals(ready, { press: foundry.utils.randomID(), deliberate: true });
    this.unticked.clear();
    // Turn to what was just priced, so its pictures come in (moments, 2026-11-26).
    if (written?.length ?? written) this.view = "recent";
    this.render();
    return written;
  }

  static async #onPrice() {
    await this.pressPrice();
  }

  static #onToggle(event, target) {
    this.toggle(target?.dataset?.uuid);
  }

  static async #onSetPrice(event, target) {
    const row = target?.closest?.("[data-row]");
    const gp = Number(row?.querySelector?.('input[name="price"]')?.value);
    if (!(gp > 0)) { gbWarn("Appraiser.NeedPrice"); return; }
    await gbSetPriceByGM(target.dataset.uuid, gp);
    this.render();
  }

  static async #onLeave(event, target) {
    await gbLeaveUnpriced(target?.dataset?.uuid);
    this.render();
  }

  static async #onUndo(event, target) {
    const at = Number(target?.dataset?.at);
    const row = gbAppraisalLog().find(r => r.uuid === target?.dataset?.uuid && r.at === at);
    if (!row) return;
    const verdict = await gbUndoAppraisal(row);
    if (verdict === "changed") gbInfo("Appraiser.Changed");
    this.render();
  }

  static async #onUndoPress() {
    const out = await gbUndoLastPress();
    gbInfo("Appraiser.UndonePress", out);
    this.render();
  }

  static #onView(event, target) {
    this.view = target?.dataset?.view === "recent" ? "recent" : "ledger";
    this.render();
  }
}

/** Open the Appraiser, for a GM. Players never see it. */
function gbOpenAppraiser() {
  if (!game.user?.isGM) return null;
  const open = gbOpenWindow("grand-bazaar-appraiser");
  if (open) { open.render({ force: true }); open.bringToFront?.(); return open; }
  return new GBAppraiser().render(true);
}

/**
 * An actor that has just appeared with its items already in it: a pile token
 * copied and pasted with its items, an actor imported or duplicated whole. (A
 * drop from a bag arrives item by item, which the createItem hook prices.) It
 * is appraised here, on the writing GM's client, with the setting on, in a
 * place the Appraiser looks, never in a compendium. Priced only: a pile made
 * from a player's own drop is never hidden. Passed over at once when it holds
 * nothing unpriced, before the compendiums are read.
 *
 * @param {Actor} actor
 * @returns {Promise<number>} how many were written
 */
async function gbAppraiseArrivedHolder(actor) {
  if (!actor || actor.pack || actor.token?.parent?.pack) return 0;
  if (!gbSetting("appraiseOnArrival", true) || !gbResponsibleGM() || !gbAppraisesHolder(actor)) return 0;
  if (![...(actor.items ?? [])].some(i => gbAppraisalState(i) === "open")) return 0;
  return gbAppraiseHolder(actor);
}

/** A failure to appraise a new holder never stops what made it. */
function gbAppraiseHolderQuietly(actor) {
  gbAppraiseArrivedHolder(actor).catch(err => console.warn(`Angel's Emporium | could not appraise ${actor?.name}:`, err));
}

// A pile token placed with its own items already on it, or an actor made
// with its items.
// Their hidden items noted first: an actor imported mid-session, or a token
// placed after the world opened, never fires createItem (review, 0.139.2).
Hooks.on("createToken", (token) => { if (!token?.actorLink && token?.actor && !token.parent?.pack) { gbSeeHolder(token.actor); gbAppraiseHolderQuietly(token.actor); } });
Hooks.on("createActor", (actor) => { if (!actor?.pack) gbSeeHolder(actor); gbAppraiseHolderQuietly(actor); });

/**
 * Items this game has seen unidentified, by uuid. Only one of these becoming
 * identified is "just identified": found live (0.139.2), a system's migration
 * rewrote every item of a world with identified: true in the update, and the
 * Appraiser priced 286 items that had never been hidden.
 */
const GB_SEEN_UNIDENTIFIED = new Set();

/** Note the hidden items an actor holds. */
function gbSeeHolder(actor) {
  for (const item of actor?.items ?? []) gbSeeIdentity(item);
}

/** Note an item's state as this game sees it now. */
function gbSeeIdentity(item) {
  if (!item?.uuid) return;
  if (item.system?.identified === false) GB_SEEN_UNIDENTIFIED.add(item.uuid);
}

/**
 * The uuids of the hidden items an unlinked token holds, read from stored data alone: the actor's own items with the
 * token's changes laid over them (an item the token removed is a tombstone). Pure.
 * @param {object} token       a token's stored data
 * @param {string} sceneId
 * @param {object[]} baseItems the stored items of the token's actor
 * @returns {string[]}
 */
function gbHiddenTokenItems(token, sceneId, baseItems = []) {
  if (!token?._id || token.actorLink || !token.actorId) return [];
  const items = new Map();
  for (const item of baseItems ?? []) if (item?._id) items.set(item._id, item);
  for (const item of token.delta?.items ?? []) {
    if (!item?._id) continue;
    if (item._tombstone) items.delete(item._id); else items.set(item._id, item);
  }
  const out = [];
  for (const [id, item] of items) {
    if (item.system?.identified === false) out.push(`Scene.${sceneId}.Token.${token._id}.Actor.${token.actorId}.Item.${id}`);
  }
  return out;
}

/**
 * Whether this update identified an item this game saw hidden. An update that
 * hides one is noted for later.
 * @param {Item} item
 * @param {object} changes
 * @returns {boolean}
 */
function gbJustIdentified(item, changes) {
  const identified = changes?.system?.identified;
  if (identified === false) { gbSeeIdentity({ uuid: item?.uuid, system: { identified: false } }); return false; }
  if (identified !== true) return false;
  return GB_SEEN_UNIDENTIFIED.delete(item?.uuid);
}

// What is hidden when the world opens: the sidebar, every actor, and the
// unlinked tokens on the scenes. Never a compendium.
// 0.179.0: read only where it is used. Appraising on arrival is the responsible GM's job (gbAppraiseOnArrival), so
// players' screens no longer walk every item of every actor as the world opens. A GM who becomes responsible later
// reads it at the first identify it sees (that one item may go unpriced; the Appraiser window still prices it).
let GB_HIDDEN_READ = false;
function gbReadHiddenItems() {
  if (GB_HIDDEN_READ) return;
  GB_HIDDEN_READ = true;
  try {
    for (const item of game.items ?? []) gbSeeIdentity(item);
    for (const actor of game.actors ?? []) for (const item of actor.items ?? []) gbSeeIdentity(item);
    // From stored data, never by asking a token for its actor (0.162.4): that builds an actor for every unlinked token of every scene,
    // and a world with a thousand of them stood frozen for seconds as it opened.
    for (const scene of game.scenes ?? []) for (const token of scene.tokens ?? []) {
      const base = game.actors?.get?.(token?._source?.actorId)?._source?.items ?? [];
      for (const uuid of gbHiddenTokenItems(token?._source, scene.id, base)) GB_SEEN_UNIDENTIFIED.add(uuid);
    }
  } catch (err) { console.warn("Angel's Emporium | could not read which items are unidentified:", err); }
}
Hooks.once("ready", () => { if (gbResponsibleGM()) gbReadHiddenItems(); });

// Made in, or moved into, a place the Appraiser looks; and a magic item the
// moment it is identified, whose price had been held back.
Hooks.on("createItem", (item) => { gbSeeIdentity(item); gbAppraiseQuietly(item); });
Hooks.on("updateItem", (item, changes) => {
  if (!GB_HIDDEN_READ && changes?.system?.identified !== undefined && gbResponsibleGM()) gbReadHiddenItems();
  if (gbJustIdentified(item, changes)) gbAppraiseQuietly(item);
});

Object.assign(globalThis, { GBAppraiser });

(globalThis.GB_RAN ??= new Set()).add("scripts/appraise-ui.js");
