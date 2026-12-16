/**
 * grand-bazaar | tools.js
 *
 * What the module offers a GM, as a list rather than as seven toolbar buttons.
 *
 * Every tool here used to be its own icon in the token controls. Seven of them,
 * stacked under Foundry's own, which is the same crowding that got the button
 * bar taken off the Actors tab: a column of icons a GM has to decode, where the
 * one they want is never the one they hover first.
 *
 * Generating a shop is not in this list. It stays on its own button because it
 * is the thing a GM does most, and putting the common act one click further
 * away to tidy the rare ones would be a bad trade.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * The four headings the panel draws its rows under (option A of three, the
 * owner's pick, 2026-10-17): it was 21 buttons in one list. In this order;
 * each row names its own group, and keeps its place in the list within it.
 */
const GB_TOOL_GROUPS = Object.freeze([
  // Read me first was only in Settings and in a notice shown once per world
  // (0.135.0): a new GM opening the toolbox now meets it first.
  { key: "start", title: "Tools.Group.Start" },
  { key: "shops", title: "Tools.Group.Shops" },
  { key: "crafting", title: "Tools.Group.Crafting" },
  { key: "session", title: "Tools.Group.Session" },
  { key: "upkeep", title: "Tools.Group.Upkeep" }
].map(group => Object.freeze(group)));

/**
 * The toolbox's two tabs (the owner's look B of three, 0.143.0): what a GM
 * reaches for in play, and what is set up once or now and then. A row names
 * its tab; within Setting up the headings above still group it.
 */
const GB_TOOL_TABS = Object.freeze([
  { key: "table", title: "Tools.Tab.Table" },
  { key: "setup", title: "Tools.Tab.Setup" }
].map(tab => Object.freeze(tab)));

/** The tab a toolbox opens on: Setting up in a world with no shop yet, At the table once there is one. */
function gbToolsFirstTab({ hasShops = false } = {}) {
  return hasShops ? "table" : "setup";
}

/**
 * The rows, in the order they read.
 *
 * Generating a shop comes first, because it is what a GM does most. Making a
 * place comes before looking something up, and diagnostics comes last
 * because it is the one you want when the others have not worked.
 *
 * `key` is both the row's identity and the name of the handler that opens it,
 * which is what lets a test prove no row is a dead button.
 */
const GB_TOOL_ROWS = Object.freeze([
  { key: "guide", group: "start", tab: "setup", icon: "fas fa-book-open-reader", title: "Setting.Guide.Name", blurb: "Tool.Blurb.Guide" },
  { key: "players", group: "start", tab: "setup", icon: "fas fa-users", title: "PlayersGuide.Row", blurb: "Tool.Blurb.Players" },
  { key: "generate", group: "shops", tab: "table", icon: "fas fa-store", title: "Tool.GenerateShop", blurb: "Tool.Blurb.Generate" },
  { key: "settlement", group: "shops", tab: "setup", icon: "fas fa-city", title: "Tool.BuildSettlement", blurb: "Tool.Blurb.Settlement" },
  { key: "region", group: "shops", tab: "setup", icon: "fas fa-map", title: "Tool.BuildRegion", blurb: "Tool.Blurb.Region" },
  // The party is back in town (E10, 0.160.0): a whole town topped up or restocked at once.
  { key: "backintown", group: "shops", tab: "table", icon: "fas fa-person-walking-luggage", title: "Town.Window", blurb: "Tool.Blurb.BackInTown" },
  { key: "wants", group: "shops", tab: "table", icon: "fas fa-magnifying-glass-dollar", title: "Window.WhoWants", blurb: "Tool.Blurb.Wants" },
  { key: "boards", group: "shops", tab: "table", icon: "fas fa-thumbtack", title: "Tool.Boards", blurb: "Tool.Blurb.Boards" },
  { key: "forge", group: "crafting", tab: "table", icon: "fas fa-clipboard-list", title: "Window.Ledger", blurb: "Tool.Blurb.Forge" },
  { key: "recipes", group: "crafting", tab: "setup", icon: "fas fa-scroll", title: "Tool.FindRecipes", blurb: "Tool.Blurb.Recipes" },
  { key: "import", group: "crafting", tab: "setup", icon: "fas fa-file-import", title: "Tool.ImportRecipes", blurb: "Tool.Blurb.ImportRecipes" },
  { key: "alljournals", group: "crafting", tab: "setup", icon: "fas fa-layer-group", title: "Tool.AllJournals", blurb: "Tool.Blurb.AllJournals" },
  { key: "starters", group: "crafting", tab: "setup", icon: "fas fa-book-open", title: "Tool.StarterJournals", blurb: "Tool.Blurb.Starters" },
  { key: "harvestbook", group: "crafting", tab: "setup", icon: "fas fa-feather-pointed", title: "Tool.SrdBook", blurb: "Tool.Blurb.SrdBook" },
  { key: "bookfiles", group: "crafting", tab: "setup", icon: "fas fa-file-export", title: "Tool.BookFiles", blurb: "Tool.Blurb.BookFiles", sw5e: "also" },
  // The Dawn of Defiance harvest book (0.151.0), for an SW5E world only.
  { key: "bestiarybook", group: "crafting", tab: "setup", icon: "fas fa-paw", title: "Tool.BestiaryBook", blurb: "Tool.Blurb.BestiaryBook" },
  { key: "appraiser", group: "upkeep", tab: "setup", icon: "fas fa-scale-unbalanced", title: "Tool.Appraiser", blurb: "Tool.Blurb.Appraiser" },
  { key: "bodies", group: "session", tab: "table", icon: "fas fa-skull", title: "Tool.Bodies", blurb: "Tool.Blurb.Bodies" },
  { key: "piles", group: "session", tab: "table", icon: "fas fa-location-crosshairs", title: "Tool.FindPile", blurb: "Tool.Blurb.Piles" },
  { key: "treasure", group: "session", tab: "table", icon: "fas fa-sack-dollar", title: "Tool.TreasureLedger", blurb: "Tool.Blurb.Treasure" },
  { key: "market", group: "session", tab: "table", icon: "fas fa-receipt", title: "Tool.MarketLedger", blurb: "Tool.Blurb.Market" },
  { key: "schedule", group: "shops", tab: "setup", icon: "fas fa-clock", title: "Tool.Schedule", blurb: "Tool.Blurb.Schedule" },
  { key: "diagnose", group: "upkeep", tab: "setup", icon: "fas fa-stethoscope", title: "Tool.Diagnostics", blurb: "Tool.Blurb.Diagnose" },
  { key: "rehearse", group: "upkeep", tab: "setup", icon: "fas fa-masks-theater", title: "Tool.Rehearse", blurb: "Tool.Blurb.Rehearse" }
].map(row => Object.freeze(row)));

/**
 * The same idea, on a window: everything this module offers on one sheet or
 * shop window, behind one entry.
 *
 * It used to be one entry each, in a menu every module writes to. Measured in
 * a running world: a shop's sheet menu held eighteen entries from a dozen
 * modules and ran past the bottom of the window, with ours scattered through
 * it, six of them on a shop. Each file still says what it offers; this only
 * decides how that is shown.
 *
 * The groups, in the order a card reads them: what the place is and does
 * first, then what is done to its contents, then keeping a copy.
 */
const GB_SHEET_GROUPS = Object.freeze(["shop", "body", "workbench", "you", "counter", "behind", "fill", "item", "keep"]);

/**
 * The toolbox's rows for this world: in an SW5E world none of Crafting and
 * harvest, which is off there (0.137.0), and none of a part this world does
 * not play (GB_PLAYS_TOOLS, 0.140.0). The harvest book row is the standard
 * SRD book's, in every world (0.141.0; it was one campaign's own book before).
 * @param {{sw5e?: boolean, plays?: (id: string) => boolean}} world
 * @returns {object[]}
 */
function gbToolRowsFor({ sw5e = false, plays = () => true } = {}) {
  // In SW5E the crafting group shows only its harvest rows that work there
  // (0.151.0); an SW5E-only row never shows in a fantasy world.
  const shown = (row) => (sw5e ? row.group !== "crafting" || !!row.sw5e : row.sw5e !== "only");
  return GB_TOOL_ROWS.filter(row => shown(row) && gbPlaysToolShown(row.key, plays));
}

/**
 * Where each file says what it adds to a window: a function handed the window
 * and what it shows, answering with a list of actions. Filled at init by the
 * files that own the actions; read at render time by main.js, which draws them.
 */
const GB_SHEET_CONTRIBUTORS = [];

/** @param {Function} fn  ({ kind, doc, app }) => Array<{key, group, label, hint, icon, onClick}> */
function gbAddSheetActions(fn) {
  if (typeof fn === "function" && !GB_SHEET_CONTRIBUTORS.includes(fn)) GB_SHEET_CONTRIBUTORS.push(fn);
}

/**
 * How a window's actions are shown: not at all, as one plain entry when there
 * is only one (a card with one row in it is a click for nothing), or grouped
 * behind one entry.
 *
 * @param {object[]} actions
 * @returns {{mode: "none"|"single"|"panel", single: object|null, groups: Array<{key: string, actions: object[]}>}}
 */
function gbSheetMenu(actions) {
  const seen = new Set();
  const list = [];
  for (const a of actions ?? []) {
    if (!a?.key || seen.has(a.key)) continue;
    seen.add(a.key);
    list.push(a);
  }
  if (!list.length) return { mode: "none", single: null, groups: [] };
  if (list.length === 1) return { mode: "single", single: list[0], groups: [] };

  const known = new Set(GB_SHEET_GROUPS);
  const groups = [...GB_SHEET_GROUPS, "other"]
    .map(key => ({ key, actions: list.filter(a => (known.has(a.group) ? a.group : "other") === key) }))
    .filter(g => g.actions.length);
  return { mode: "panel", single: null, groups };
}

/**
 * What a window's close button says. The small corner cross was the only way
 * out and a player hunting for it is a player not playing; a word in the same
 * corner says what closing it means where they are.
 */
const GB_EXIT_WORDS = Object.freeze({
  shop: "GRAND-BAZAAR.Exit.LeaveShop",
  body: "GRAND-BAZAAR.Exit.StepAway",
  harvest: "GRAND-BAZAAR.Exit.StepAway"
});

/** @param {string|null} kind  "shop", "body", "harvest", or anything else for plain Close */
function gbExitWord(kind) {
  return GB_EXIT_WORDS[kind] ?? "GRAND-BAZAAR.Exit.Close";
}

/**
 * The icon before that word, saying where the way out goes (owner's pick 1A,
 * 0.136.0): a door out of a shop, an arrow out from a body or a harvest, and
 * the plain cross everywhere else.
 */
const GB_EXIT_ICONS = Object.freeze({
  shop: "fa-door-open",
  body: "fa-arrow-right-from-bracket",
  harvest: "fa-arrow-right-from-bracket"
});

/** @param {string|null} kind */
function gbExitIcon(kind) {
  return GB_EXIT_ICONS[kind] ?? "fa-xmark";
}

Object.assign(globalThis, { GB_EXIT_WORDS, GB_EXIT_ICONS, GB_TOOL_ROWS, GB_TOOL_GROUPS, GB_TOOL_TABS, GB_SHEET_GROUPS, GB_SHEET_CONTRIBUTORS });

(globalThis.GB_RAN ??= new Set()).add("scripts/tools.js");
