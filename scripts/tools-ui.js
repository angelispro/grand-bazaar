/**
 * grand-bazaar | tools-ui.js
 *
 * One button in the token controls, and the panel behind it.
 *
 * The seven this replaced were each a fair idea on its own and a bad column
 * together. What a GM actually needs from a toolbar is one place that is
 * obviously this module, and a list inside it that says what each thing does
 * before they click it, which is the part seven icons could never do.
 */

const { ApplicationV2: GBToolsAppV2, HandlebarsApplicationMixin: GBToolsHbs } = foundry.applications.api;

/**
 * What each row opens.
 *
 * Arrow functions, so the windows they name do not have to be defined yet when
 * this file loads. Keyed by the row's own key, which is what lets a test prove
 * there is no row here that opens nothing.
 */
const GB_TOOL_OPENS = {
  guide: () => gbOpenGuide(),
  players: () => gbOpenPlayersGuide(),
  generate: () => new GBShopDialog().render(true),
  settlement: () => new GBSettlementDialog().render(true),
  region: () => new GBRegionDialog().render(true),
  wants: () => gbOpenWantLookup(),
  boards: () => new GBNoticeBoards().render(true),
  forge: () => gbOpenLedger(),
  recipes: () => gbOpenRecipeFinder(),
  alljournals: () => gbBuildAllJournals(),
  starters: () => gbPressStarterJournals(),
  import: () => new GBRecipeImport().render(true),
  harvestbook: () => gbPressSrdBook(),
  bookfiles: () => gbOpenBookFiles(),
  bestiarybook: () => gbPressBestiaryBook(),
  appraiser: () => gbOpenAppraiser(),
  bodies: () => gbOpenBodiesWindow(),
  piles: () => new GBPileFinder().render(true),
  treasure: () => new GBTreasureLedger().render(true),
  market: () => new GBMarketLedger().render(true),
  schedule: () => new GBScheduleBoard().render(true),
  backintown: () => new GBTownBoard().render(true),
  diagnose: () => new GBDiagnostics().render(true),
  rehearse: () => gbOpenRehearsal()
};

/* ---------- Tab strips a keyboard can reach (0.180.0) ---------- */

/** Which strip a keyboard press turned, and until when its next drawing takes the focus back to the chosen tab. */
let gbTabRefocus = null;

/**
 * Make a strip of role="tab" buttons work from the keyboard, the way a tab list does: one tab in the Tab order (the
 * chosen one), the arrow keys move along the strip (round from the end to the start), Home and End to either end,
 * Enter or Space chooses. Each tab names the panel it shows (aria-controls) and says whether it is chosen
 * (aria-selected). Choosing a tab draws the window again, or opens another; a tab chosen from the keyboard keeps the
 * focus on the strip when it is drawn.
 *
 * @param {HTMLElement} strip     the role="tablist" element
 * @param {object} [o]
 * @param {string} [o.name]       the strip's name, the same across its windows (the account book's three are one)
 * @param {string} [o.panelId]    the id of the element the tabs show
 * @returns {number} how many tabs it found
 */
function gbWireTabStrip(strip, { name = "", panelId = "" } = {}) {
  if (!strip?.querySelectorAll) return 0;
  const tabs = () => [...strip.querySelectorAll('[role="tab"]')];
  const all = tabs();
  if (!all.length) return 0;
  const chosen = all.find(t => t.getAttribute("aria-selected") === "true") ?? all[0];
  for (const tab of all) {
    tab.setAttribute("aria-selected", tab === chosen ? "true" : "false");
    tab.tabIndex = tab === chosen ? 0 : -1;
    if (panelId) tab.setAttribute("aria-controls", panelId);
  }
  if (!strip.dataset.gbTabKeys) {
    strip.dataset.gbTabKeys = "1";
    strip.addEventListener("keydown", (event) => {
      const list = tabs();
      const at = list.indexOf(event.target?.closest?.('[role="tab"]'));
      if (at < 0) return;
      const to = gbTabKeyTarget(event.key, at, list.length);
      if (to === null) return;
      event.preventDefault();
      event.stopPropagation();
      list[to].focus();
    });
    // A click with no pointer behind it (detail 0) came from Enter or Space.
    strip.addEventListener("click", (event) => {
      if (event.detail === 0 && event.target?.closest?.('[role="tab"]')) gbTabRefocus = { name, until: Date.now() + 3000 };
    }, true);
  }
  if (gbTabRefocus && gbTabRefocus.name === name && Date.now() < gbTabRefocus.until) {
    gbTabRefocus = null;
    chosen.focus({ preventScroll: true });
  }
  return all.length;
}

/**
 * Where a key moves the focus along a strip of tabs, or null for a key a strip does not take. Pure.
 * @param {string} key
 * @param {number} at     the focused tab
 * @param {number} count
 * @returns {number|null}
 */
function gbTabKeyTarget(key, at, count) {
  if (!(count > 0)) return null;
  switch (key) {
    case "ArrowRight": case "ArrowDown": return (at + 1) % count;
    case "ArrowLeft": case "ArrowUp": return (at - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}

class GBToolsPanel extends GBToolsHbs(GBToolsAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-tools",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.Tools", icon: "fas fa-scale-balanced", resizable: true },
    position: { width: 520, height: 400 },
    classes: ["grand-bazaar", "gb-dialog", "gb-tools"],
    // Not "tab": ApplicationV2 keeps that action for its own tab groups.
    actions: { open: GBToolsPanel.#onOpen, pickTab: GBToolsPanel.#onTab, pin: GBToolsPanel.#onPin }
  };

  /** The tab last looked at, kept for the rest of the session (look B, 0.143.0). */
  static lastTab = null;

  /**
   * This window's tab: the one last looked at, this session or the last one
   * (D-AE3, 0.159.0), else the one the world's first tab rule names.
   */
  tab = GBToolsPanel.lastTab ?? gbSavedToolsTab() ?? gbToolsFirstTab({ hasShops: !!game.actors?.some?.(a => !!gbShopData(a)) });

  static PARTS = { body: { template: "modules/grand-bazaar/templates/tools.hbs" } };

  /**
   * Tall enough for every row of the tab it opens on (owner, 2026-10-30, look
   * A of three): at 400 the last At the table row needed a scroll.
   */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFitToContent(this);
  }

  /** The two tabs, from the keyboard too (0.180.0). */
  _onRender(context, options) {
    super._onRender?.(context, options);
    gbWireTabStrip(this.element?.querySelector?.(".gb-tool-tabs"), { name: "tools", panelId: "gb-tools-panel" });
  }

  async _prepareContext() {
    // The creatures Bestiary harvest book would add now: a quiet count beside
    // its name, the names on hover. Read fresh each time the toolbox opens; a
    // failure costs the count, never the toolbox.
    let news = [];
    try { news = gbBestiaryWhatsNew() ?? []; } catch (err) { console.warn("Angel's Emporium | could not count new creatures:", err); }
    // What the Appraiser has for the GM: ready to price, or needing a price.
    let unpriced = 0;
    try { unpriced = await gbAppraiserCount(); } catch (err) { console.warn("Angel's Emporium | could not count unpriced items:", err); }
    // The bodies on this scene waiting for the GM's word (0.147.0).
    let waiting = 0;
    try { waiting = globalThis.canvas?.scene && typeof gbBodiesOnScene === "function" ? gbBodiesOnScene(canvas.scene).waiting.length : 0; }
    catch (err) { console.warn("Angel's Emporium | could not count the bodies waiting:", err); }
    // Twelve named on hover; past that, the rest counted.
    const and = (words) => (words.length > 12 ? `${words.slice(0, 12).join(", ")} and ${words.length - 12} more`
      : words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "");
    // Localised here rather than in the template, because the rows carry short
    // key names and the template should not have to know the namespace.
    const rows = gbToolRowsFor({ sw5e: gbIsSw5e(), plays: gbPlaysOn }).map(row => ({
      ...row,
      label: gbT(row.title),
      blurbText: gbT(row.blurb),
      ...(row.key === "bestiarybook" && news.length ? { badge: gbCount("Tool.New", news.length), badgeTitle: and(news) } : {}),
      ...(row.key === "appraiser" && unpriced ? { badge: gbCount("Tool.Unpriced", unpriced), badgeTitle: gbT("Tool.UnpricedTitle") } : {}),
      ...(row.key === "bodies" && waiting ? { badge: gbCount("Tool.Waiting", waiting), badgeTitle: gbT("Tool.WaitingTitle") } : {})
    }));
    // Two tabs (look B, 0.143.0): this one's rows, At the table as one list,
    // Setting up under its headings (option A of three, 0.133.0); a count
    // waiting in the other tab marks it.
    const tab = GB_TOOL_TABS.some(t => t.key === this.tab) ? this.tab : GB_TOOL_TABS[0].key;
    const here = rows.filter(r => r.tab === tab);
    return {
      rows: here,
      tab,
      pinned: !!gbSetting("toolsPinned", false),
      flat: tab === "table",
      tabs: GB_TOOL_TABS.map(t => ({ key: t.key, label: gbT(t.title), active: t.key === tab,
        badge: t.key !== tab && rows.some(r => r.tab === t.key && r.badge) })),
      groups: GB_TOOL_GROUPS.map(group => ({ title: gbT(group.title), rows: here.filter(r => r.group === group.key) }))
        .filter(g => g.rows.length)
    };
  }

  static #onTab(event, target) {
    const key = target?.dataset?.tab;
    if (!GB_TOOL_TABS.some(t => t.key === key) || key === this.tab) return;
    this.tab = GBToolsPanel.lastTab = key;
    game.settings.set(GB_ID, "toolsTab", key).catch(() => {});
    this.render();
  }

  /** Keep the toolbox open behind what it opens, or not (D-AE3, 0.159.0). */
  static async #onPin() {
    await game.settings.set(GB_ID, "toolsPinned", !gbSetting("toolsPinned", false));
    this.render();
  }

  /**
   * A launcher that stays open behind the thing it launched is clutter, unless
   * the GM pinned it to work down its rows (D-AE3).
   */
  static async #onOpen(event, target) {
    const open = GB_TOOL_OPENS[target?.dataset?.tool];
    if (!open) return;
    if (!gbSetting("toolsPinned", false)) await this.close();
    open();
  }
}

/** The toolbox tab saved from the last session, if it is still a tab. */
function gbSavedToolsTab() {
  const key = gbSetting("toolsTab", "");
  return GB_TOOL_TABS.some(t => t.key === key) ? key : null;
}

Object.assign(globalThis, { GBToolsPanel, GB_TOOL_OPENS });

(globalThis.GB_RAN ??= new Set()).add("scripts/tools-ui.js");
