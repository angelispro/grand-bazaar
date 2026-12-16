/**
 * grand-bazaar | settings.js
 *
 * Settings and their registration. Loaded early because GB_ID is the module id
 * every other file uses to namespace its flags and settings.
 */

const GB_ID = "grand-bazaar";
const GB_TITLE = "Angel's Emporium";

/**
 * The module's name before 0.137.4 ("for ease of use", the owner). A journal or
 * folder the module made under it, still named exactly that, is renamed once
 * (gbRenameOldDefault); one the GM renamed is theirs.
 */
const GB_OLD_TITLE = "The Grand Bazaar";

/**
 * Every name the module has had, oldest first: "The Grand Bazaar" until
 * 0.137.4, "Grand Bazaar" until 0.158.0 (now Angel's Emporium). The module's
 * id, flags and settings keep the first name; only what is read changed.
 */
const GB_OLD_TITLES = Object.freeze([GB_OLD_TITLE, "Grand Bazaar"]);

/**
 * Rename a document the module made, if it still carries an old default name.
 * @param {object} doc
 * @param {string|string[]} oldName  one old name, or each of them
 * @param {string} newName
 * @returns {Promise<boolean>} whether it was renamed
 */
async function gbRenameOldDefault(doc, oldName, newName) {
  const olds = (Array.isArray(oldName) ? oldName : [oldName]).filter(Boolean);
  if (!doc || !olds.length || !newName || doc.name === newName || !olds.includes(doc.name)) return false;
  await doc.update({ name: newName });
  return true;
}

/**
 * Rules cut in 0.154.0 (owner, "clean up some settings that are not used"):
 * each plays as its default always did, whatever an old world saved. Crafting
 * off still shuts the Workbench, through What this world plays.
 */
const GB_FIXED_RULES = Object.freeze({
  craftEnabled: true, packOverride: "", commissionNameMarker: true, studyAfterRest: true,
  foundRecipesNear: true, salvageRolls: true, harvestDegrees: true
});

/** Three harvest rules that are one since 0.154.0, Extra parts, read by their old names. */
const GB_SETTING_ALIASES = Object.freeze({ featureParts: "extraParts", stomachFinds: "extraParts", swarmsTrophies: "extraParts" });

/**
 * Extra parts for a world that saved the three it replaced: off only when all
 * three were off; null when none was saved, so there is nothing to carry over.
 * @param {Record<string, boolean>} saved
 * @returns {boolean|null}
 */
function gbExtraPartsFrom(saved) {
  const values = Object.keys(GB_SETTING_ALIASES).map(key => saved?.[key]).filter(v => typeof v === "boolean");
  if (!values.length) return null;
  return values.length === 3 && values.every(v => v === false) ? false : true;
}

/**
 * What an SW5E world keeps off whatever it saved (0.137.0, "just for now we can
 * do shops"): harvesting, crafting, scribing and recipe study, none of them yet
 * in Star Wars terms. Read through gbSetting, so every door that asks is shut.
 */
const GB_SW5E_OFF = Object.freeze({
  harvestCall: false, dropOnDefeat: false, craftEnabled: false, craftSelfEnabled: false,
  scribeScrolls: false, discoverRecipes: false, sizeUpTeaches: false
});

/**
 * Whether this world plays Star Wars (SW5E), from the Game setting. Automatic
 * is SW5E when sw5e-module is on and its credits are the coin: its init hook
 * replaces dnd5e's coins with the one credit, gc, so the two together are the
 * module actually at work. Read straight from the setting, never through
 * gbSetting, which asks this.
 * @returns {boolean}
 */
function gbIsSw5e() {
  let kind = null;
  try { kind = game.settings.get(GB_ID, "gameKind"); } catch { kind = null; }
  if (kind === "sw5e") return true;
  if (kind === "fantasy") return false;
  return !!game.modules?.get?.("sw5e-module")?.active && !!globalThis.CONFIG?.DND5E?.currencies?.gc;
}

/**
 * The smallest amount money comes in, in gp (0.137.1): a whole credit in an
 * SW5E world, as dnd5e keeps a coin count whole and SW5E has one coin; a
 * copper otherwise. Every price, offer and payment is rounded to it once,
 * before it moves, so no credit is made or lost in the rounding.
 * @returns {number}
 */
function gbMoneyStep() {
  return gbIsSw5e() ? 1 : 0.01;
}

/**
 * Read a setting without throwing before registration has run, which happens
 * whenever a file is loaded in a test sandbox or during init.
 * @param {string} key
 * @param {*} [fallback]
 * @returns {*}
 */
function gbSetting(key, fallback = null) {
  if (key in GB_SW5E_OFF && gbIsSw5e()) return GB_SW5E_OFF[key];
  // A part this world does not play keeps its doors shut (plays.js, 0.140.0).
  const off = typeof gbPlaysOffValue === "function" ? gbPlaysOffValue(key, gbPlaysOn) : undefined;
  if (off !== undefined) return off;
  if (key in GB_FIXED_RULES) return GB_FIXED_RULES[key];
  key = GB_SETTING_ALIASES[key] ?? key;
  try {
    const value = game.settings.get(GB_ID, key);
    return value === undefined || value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

/**
 * Whether crafting takes days (v0.118.0): on, a craft or a scroll goes on the
 * world clock as it always has; off, it is made the moment it starts, on a
 * check by hand, and its days are only a suggestion for the GM's downtime.
 * @returns {boolean}
 */
function gbCraftClock() {
  return gbSetting("craftClock", true) !== false;
}

/**
 * The GM responsible for writing. Every connected GM sees the same world clock
 * tick, so without this a four-GM table would issue four identical actor
 * updates for every shop.
 * @returns {boolean}
 */
function gbResponsibleGM() {
  const active = game.users?.activeGM;
  return !!active && active.id === game.user?.id;
}

/**
 * A hook only a GM's screen needs, registered only there (0.180.0). Each handler given here does nothing unless this
 * client is the responsible GM (gbResponsibleGM, which only a GM can be), so a player's screen skips it: hit points
 * change in every round of a fight, and every client ran them all. Foundry logs a user out when their own role
 * changes, so whether this screen is a GM's holds for the whole session. Registered at once when the user is known,
 * else at setup, the first hook with game.user, and before any document or the clock can change.
 * @param {string} hook
 * @param {Function} fn
 */
function gbOnGMHook(hook, fn) {
  const add = () => { if (globalThis.game?.user?.isGM) Hooks.on(hook, fn); };
  if (globalThis.game?.user) add();
  else Hooks.once("setup", add);
}

/**
 * The AI reader's settings, removed in 0.112.1 (owner, 2026-10-05). A world
 * that saved them keeps them as Setting documents, which reach every client,
 * players included: a key typed there would go on being sent to them. Forgotten
 * by the GM's client that writes, once at ready; nothing else is touched.
 */
const GB_FORGOTTEN_AI_SETTINGS = Object.freeze(["aiEnabled", "aiProvider", "aiModel", "aiEndpoint", "aiKey"]
  .map(k => `grand-bazaar.${k}`));

/** @returns {Promise<number>} how many were forgotten */
async function gbForgetAiSettings() {
  if (!game.user?.isGM || !gbResponsibleGM()) return 0;
  const saved = [...(game.settings?.storage?.get?.("world") ?? [])].filter(s => GB_FORGOTTEN_AI_SETTINGS.includes(s?.key));
  for (const setting of saved) await setting.delete();
  return saved.length;
}

/**
 * Extra parts carried over from the three rules it replaced (0.154.0), once, by
 * the GM's client that writes: a world that had all three off keeps them off.
 * A world that already saved Extra parts, or kept any of the three on, is left
 * alone. The old settings themselves are left where they are.
 * @returns {Promise<boolean|null>} what was written, or null for nothing
 */
async function gbCarryExtraParts() {
  if (!game.user?.isGM || !gbResponsibleGM()) return null;
  const saved = {};
  for (const doc of game.settings?.storage?.get?.("world") ?? []) {
    const key = String(doc?.key ?? "");
    if (!key.startsWith(`${GB_ID}.`)) continue;
    let value = doc.value;
    try { value = typeof value === "string" ? JSON.parse(value) : value; } catch { /* kept as it is */ }
    saved[key.slice(GB_ID.length + 1)] = value;
  }
  if ("extraParts" in saved || gbExtraPartsFrom(saved) !== false) return null;
  await game.settings.set(GB_ID, "extraParts", false);
  return false;
}

/**
 * The setting pack list: every pack known, by its label, and the one saved
 * even when nothing knows it any more.
 * @param {string|null} [current]
 * @returns {Record<string, string>}
 */
function gbSettingPackChoices(current = null) {
  const choices = {};
  for (const pack of gbPickablePacks()) if (pack?.id) choices[pack.id] = pack.label ?? pack.id;
  if (current && !(current in choices)) choices[current] = String(current);
  return choices;
}

function gbRegisterSettings() {
  game.settings.register(GB_ID, "gameKind", {
    name: "GRAND-BAZAAR.Setting.GameKind.Name",
    hint: "GRAND-BAZAAR.Setting.GameKind.Hint",
    scope: "world", config: false, type: String, default: "auto", requiresReload: true,
    choices: {
      auto: "GRAND-BAZAAR.Setting.GameKind.Auto",
      fantasy: "GRAND-BAZAAR.Setting.GameKind.Fantasy",
      sw5e: "GRAND-BAZAAR.Setting.GameKind.Sw5e"
    }
  });

  game.settings.register(GB_ID, "rulesetOverride", {
    name: "GRAND-BAZAAR.Setting.Ruleset.Name",
    hint: "GRAND-BAZAAR.Setting.Ruleset.Hint",
    scope: "world", config: false, type: String, default: "system",
    choices: {
      system: "GRAND-BAZAAR.Setting.Ruleset.System",
      legacy: "GRAND-BAZAAR.Setting.Ruleset.Legacy",
      modern: "GRAND-BAZAAR.Setting.Ruleset.Modern"
    },
    onChange: () => gbInvalidateCatalog()
  });

  // A list rather than a box to type an id into: a mistyped id quietly fell
  // back to the generic pack (0.135.0). A function, which v13 calls each time
  // Settings is drawn: every pack known by then, and the saved one always
  // among them, so opening Settings never rewrites a pack another module added.
  game.settings.register(GB_ID, "settingPack", {
    name: "GRAND-BAZAAR.Setting.SettingPack.Name",
    hint: "GRAND-BAZAAR.Setting.SettingPack.Hint",
    scope: "world", config: false, type: String, default: "generic",
    choices: () => gbSettingPackChoices(gbSetting("settingPack", "generic"))
  });

  // Not shown in the config sheet: edited through the theme editor menu.
  game.settings.register(GB_ID, "themeOverrides", {
    scope: "world", config: false, type: Object, default: {}
  });

  // The GM's own name lists, laid over whatever pack is active. Edited through
  // the Name lists menu; an empty slot falls back to the pack, so clearing the
  // box is the undo.
  game.settings.register(GB_ID, "nameLists", {
    scope: "world", config: false, type: Object, default: {}
  });

  // Read me first heads the module's settings: menus are drawn in the order
  // they are registered, and it came sixth (0.135.0).
  game.settings.registerMenu(GB_ID, "guide", {
    name: "GRAND-BAZAAR.Setting.Guide.Name",
    label: "GRAND-BAZAAR.Setting.Guide.Label",
    hint: "GRAND-BAZAAR.Setting.Guide.Hint",
    icon: "fas fa-book-open",
    type: GBGuideMenu,
    restricted: true
  });

  // What this world plays (0.140.0): every other rule and window lives in its
  // part's list there (plays.js), so Settings keeps four rows.
  game.settings.registerMenu(GB_ID, "plays", {
    name: "GRAND-BAZAAR.Setting.Plays.Name",
    label: "GRAND-BAZAAR.Setting.Plays.Label",
    hint: "GRAND-BAZAAR.Setting.Plays.Hint",
    icon: "fas fa-toggle-on",
    type: GBPlaysWindow,
    restricted: true
  });
  // Its switches: on until a GM turns one off, so a world from before keeps everything.
  game.settings.register(GB_ID, "playsStealing", { scope: "world", config: false, type: Boolean, default: true, onChange: () => gbPlaysChanged() });
  game.settings.register(GB_ID, "playsHarvest", { scope: "world", config: false, type: Boolean, default: true, onChange: () => gbPlaysChanged() });
  game.settings.register(GB_ID, "playsCraft", { scope: "world", config: false, type: Boolean, default: true, onChange: () => gbPlaysChanged() });
  game.settings.register(GB_ID, "playsLoot", { scope: "world", config: false, type: Boolean, default: true, onChange: () => gbPlaysChanged() });

  // Jobs in flight. World-level so a commission survives the shop being
  // deleted, the character being rebuilt, and a rollback.
  game.settings.register(GB_ID, "commissions", {
    scope: "world", config: false, type: Array, default: [],
    // A job taken, finished or called off: an open Workbench's work in hand,
    // and the ledger, drawn again on every client (0.131.0). A player's Start
    // is written later by the GM's client, so the press alone can't show it.
    onChange: () => gbRedrawWorkbenches()
  });

  // Who the shops of a settlement have been warned about, and when.
  // What a settlement remembers about what the party sold it. Keyed by the
  // folder its shops sit in; see gbMarketKey.
  game.settings.register(GB_ID, "marketMemory", {
    scope: "world", config: false, type: Object, default: {}
  });

  // A price board you can see (idea 4, the owner's look C of 2026-11-27). News that moves a town's prices, as the GM
  // let it: [{ id, source, towns, push, say, why, at, until }]. And which towns each Lorekeeper faction trades in.
  game.settings.register(GB_ID, "marketNews", {
    scope: "world", config: false, type: Array, default: []
  });
  game.settings.register(GB_ID, "factionTowns", {
    scope: "world", config: false, type: Object, default: {}
  });

  game.settings.register(GB_ID, "marketEnabled", {
    name: "GRAND-BAZAAR.Setting.MarketEnabled",
    hint: "GRAND-BAZAAR.Setting.MarketEnabledHint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // Shops with a daily life (the owner's look A, 2026-11-27): signs follow the clock and the calendar. Off is the
  // sign as it always was.
  game.settings.register(GB_ID, "shopsKeepClock", {
    name: "GRAND-BAZAAR.Daily.Setting.Clock.Name",
    hint: "GRAND-BAZAAR.Daily.Setting.Clock.Hint",
    scope: "world", config: false, type: String, default: "greetings",
    choices: { off: "GRAND-BAZAAR.Daily.Setting.Clock.Off", signs: "GRAND-BAZAAR.Daily.Setting.Clock.Signs", greetings: "GRAND-BAZAAR.Daily.Setting.Clock.Greetings" },
    onChange: () => { if (typeof gbRedrawShopSigns === "function") gbRedrawShopSigns(); }
  });
  // A shut shop stays on the map with its shutters down, so players can see why; or its token hides, as before.
  game.settings.register(GB_ID, "shutShopTokens", {
    name: "GRAND-BAZAAR.Daily.Setting.Tokens.Name",
    hint: "GRAND-BAZAAR.Daily.Setting.Tokens.Hint",
    scope: "world", config: false, type: String, default: "stay",
    choices: { stay: "GRAND-BAZAAR.Daily.Setting.Tokens.Stay", hide: "GRAND-BAZAAR.Daily.Setting.Tokens.Hide" },
    onChange: () => { if (typeof gbShutTokensChanged === "function") gbShutTokensChanged().catch(err => console.warn("Angel's Emporium | shut shops' tokens:", err)); }
  });
  // When night falls and ends, for the lantern and the greetings: Foundry's calendar keeps no sunrise.
  game.settings.register(GB_ID, "nightStarts", {
    name: "GRAND-BAZAAR.Daily.Setting.NightStarts.Name",
    hint: "GRAND-BAZAAR.Daily.Setting.NightStarts.Hint",
    scope: "world", config: false, type: Number, default: 20, range: { min: 0, max: 23, step: 1 },
    onChange: () => { if (typeof gbRedrawShopSigns === "function") gbRedrawShopSigns(); }
  });
  game.settings.register(GB_ID, "nightEnds", {
    name: "GRAND-BAZAAR.Daily.Setting.NightEnds.Name",
    hint: "GRAND-BAZAAR.Daily.Setting.NightEnds.Hint",
    scope: "world", config: false, type: Number, default: 6, range: { min: 0, max: 23, step: 1 },
    onChange: () => { if (typeof gbRedrawShopSigns === "function") gbRedrawShopSigns(); }
  });
  // The world's one list of holidays (gbCleanHoliday): a shop that keeps hours shuts for each, as on a closed weekday.
  game.settings.register(GB_ID, "shopHolidays", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => { if (typeof gbHolidaysChanged === "function") gbHolidaysChanged().catch(err => console.warn("Angel's Emporium | holidays:", err)); }
  });
  // While the party is away (2026-11-27): Lorekeeper's Begin tonight offers the
  // shops' changes from the time away. Off until the GM turns it on.
  game.settings.register(GB_ID, "awayShops", {
    name: "GRAND-BAZAAR.Setting.AwayShops",
    hint: "GRAND-BAZAAR.Setting.AwayShopsHint",
    scope: "world", config: false, type: Boolean, default: false
  });

  game.settings.register(GB_ID, "craftSelfEnabled", {
    name: "GRAND-BAZAAR.Setting.CraftSelfEnabled",
    hint: "GRAND-BAZAAR.Setting.CraftSelfEnabledHint",
    scope: "world", config: false, type: Boolean, default: true
  });

  game.settings.register(GB_ID, "craftRecipeJournal", {
    name: "GRAND-BAZAAR.Setting.CraftRecipeJournal",
    hint: "GRAND-BAZAAR.Setting.CraftRecipeJournalHint",
    scope: "world", config: false, type: String, default: "Bazaar Recipes"
  });

  // How long a WANTED poster a player takes stays theirs: see gbClaimPoster.
  game.settings.register(GB_ID, "claimDays", {
    name: "GRAND-BAZAAR.Setting.ClaimDays",
    hint: "GRAND-BAZAAR.Setting.ClaimDaysHint",
    scope: "world", config: false, type: Number, default: 3,
    range: { min: 1, max: 30, step: 1 }
  });

  // Shops post their own bounties (2026-11-27, the owner's pick A): Bestiary's news of a creature met near a town drafts one.
  game.settings.register(GB_ID, "shopBounties", {
    name: "GRAND-BAZAAR.Setting.ShopBounties.Name",
    hint: "GRAND-BAZAAR.Setting.ShopBounties.Hint",
    scope: "world", config: false, type: String, default: "ask",
    choices: { ask: "GRAND-BAZAAR.Setting.ShopBounties.Ask", self: "GRAND-BAZAAR.Setting.ShopBounties.Self", off: "GRAND-BAZAAR.Setting.ShopBounties.Off" }
  });
  game.settings.register(GB_ID, "shopBountyGp", {
    name: "GRAND-BAZAAR.Setting.ShopBountyGp.Name",
    hint: "GRAND-BAZAAR.Setting.ShopBountyGp.Hint",
    scope: "world", config: false, type: Number, default: 10,
    range: { min: 1, max: 50, step: 1 }
  });
  game.settings.register(GB_ID, "shopBountyDays", {
    name: "GRAND-BAZAAR.Setting.ShopBountyDays.Name",
    hint: "GRAND-BAZAAR.Setting.ShopBountyDays.Hint",
    scope: "world", config: false, type: Number, default: 14,
    range: { min: 1, max: 60, step: 1 }
  });

  // A price board you can see (idea 4, the owner's look C of 2026-11-27): each town's notice board prints its going
  // prices, and Lorekeeper's feuds move them on the GM's yes.
  game.settings.register(GB_ID, "priceSheet", {
    name: "GRAND-BAZAAR.PriceBoard.Setting.Sheet.Name",
    hint: "GRAND-BAZAAR.PriceBoard.Setting.Sheet.Hint",
    scope: "world", config: false, type: Boolean, default: true,
    onChange: () => { if (typeof gbPostedBoards === "function" && gbResponsibleGM()) for (const j of gbPostedBoards()) gbQueueBoard(j.getFlag(GB_ID, "noticeBoard")); }
  });
  game.settings.register(GB_ID, "priceNews", {
    name: "GRAND-BAZAAR.PriceBoard.Setting.News.Name",
    hint: "GRAND-BAZAAR.PriceBoard.Setting.News.Hint",
    scope: "world", config: false, type: String, default: "ask",
    choices: { ask: "GRAND-BAZAAR.PriceBoard.Setting.News.Ask", off: "GRAND-BAZAAR.PriceBoard.Setting.News.Off" }
  });
  // Word travels (idea 1, the owner's look A, 2026-11-27): what the party does spreads town to town. The deeds are a
  // list, never a map keyed by uuid (see gbReputationOf); the rest are the GM's rules for it.
  game.settings.register(GB_ID, "wordDeeds", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => { if (typeof gbWordChanged === "function") gbWordChanged(); }
  });
  game.settings.register(GB_ID, "wordTravels", {
    name: "GRAND-BAZAAR.Word.Setting.On.Name",
    hint: "GRAND-BAZAAR.Word.Setting.On.Hint",
    scope: "world", config: false, type: Boolean, default: true,
    onChange: () => { if (typeof gbWordChanged === "function") gbWordChanged(); }
  });
  game.settings.register(GB_ID, "wordAskFirst", {
    name: "GRAND-BAZAAR.Word.Setting.AskFirst.Name",
    hint: "GRAND-BAZAAR.Word.Setting.AskFirst.Hint",
    scope: "world", config: false, type: Boolean, default: true,
    onChange: () => { if (typeof gbWordChanged === "function") gbWordChanged(); }
  });
  game.settings.register(GB_ID, "wordHopDays", {
    name: "GRAND-BAZAAR.Word.Setting.HopDays.Name",
    hint: "GRAND-BAZAAR.Word.Setting.HopDays.Hint",
    scope: "world", config: false, type: Number, default: 2,
    range: { min: 0, max: 14, step: 1 },
    onChange: () => { if (typeof gbWordChanged === "function") gbWordChanged(); }
  });

  // One card after each fight, a Harvest button per body: see gbHarvestCallFor.
  game.settings.register(GB_ID, "harvestCall", {
    name: "GRAND-BAZAAR.Setting.HarvestCall",
    hint: "GRAND-BAZAAR.Setting.HarvestCallHint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // The GM says which bodies the party may harvest, first (0.145.0): see GBHarvestGate.
  game.settings.register(GB_ID, "harvestAsksGM", {
    name: "GRAND-BAZAAR.Setting.HarvestAsksGM",
    hint: "GRAND-BAZAAR.Setting.HarvestAsksGMHint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // Kills recorded for The Lorekeeper (gbTallyKill): on or off, and the kills
  // themselves, which its saga and Deeds tell (api.sagaRecords). Nothing of
  // them is shown here since 0.142.0.
  game.settings.register(GB_ID, "killTally", {
    name: "GRAND-BAZAAR.Setting.KillTally",
    hint: "GRAND-BAZAAR.Setting.KillTallyHint",
    scope: "world", config: false, type: Boolean, default: true
  });
  game.settings.register(GB_ID, "killTallyLog", {
    scope: "world", config: false, type: Array, default: []
  });

  // The Appraiser: price what turns up unpriced, as it appears, and the
  // appraisals it remembers for its undo (appraise-ui.js).
  game.settings.register(GB_ID, "appraiseOnArrival", {
    name: "GRAND-BAZAAR.Setting.AppraiseOnArrival.Name",
    hint: "GRAND-BAZAAR.Setting.AppraiseOnArrival.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });
  game.settings.register(GB_ID, "appraisalLog", {
    scope: "world", config: false, type: Array, default: []
  });

  // The saga's own records, which The Lorekeeper reads since the saga moved there (saga-records.js, 0.140.0).
  game.settings.register(GB_ID, "sagaEvents", { scope: "world", config: false, type: Array, default: [] });
  // Where the sessions stood when the saga was told here: The Lorekeeper reads them once and carries on.
  game.settings.register(GB_ID, "sagaSince", { scope: "world", config: false, type: Number, default: 0 });
  game.settings.register(GB_ID, "sagaCount", { scope: "world", config: false, type: Number, default: 0 });
  game.settings.register(GB_ID, "sagaWorldSince", { scope: "world", config: false, type: Number, default: -1 });
  // The hit points player characters lost, as kept until 0.140.0: The Lorekeeper reads them once.
  game.settings.register(GB_ID, "rollsTaken", { scope: "world", config: false, type: Array, default: [] });
  // Item Piles' coins before Grand Bazaar set it to the credit in an SW5E world (0.144.0), to give back.
  game.settings.register(GB_ID, "itemPilesCoinsBefore", { scope: "world", config: false, type: Array, default: [] });

  // Crafting takes days (v0.118.0): off, Workbench crafts and scrolls are made at once, on a check.
  game.settings.register(GB_ID, "craftClock", {
    name: "GRAND-BAZAAR.Setting.CraftClock.Name",
    hint: "GRAND-BAZAAR.Setting.CraftClock.Hint",
    scope: "world", config: false, type: Boolean, default: true,
    // An open Workbench or scroll picker shows the days and Help it was drawn with: draw it again.
    onChange: () => gbRedrawWorkbenches()
  });

  // A caster scribes their own spells at the Workbench (scribe-ui.js).
  game.settings.register(GB_ID, "scribeScrolls", {
    name: "GRAND-BAZAAR.Setting.ScribeScrolls.Name",
    hint: "GRAND-BAZAAR.Setting.ScribeScrolls.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // A loot pile's magic arrives unidentified (unidentified-ui.js).
  game.settings.register(GB_ID, "lootUnidentified", {
    name: "GRAND-BAZAAR.Setting.LootUnidentified.Name",
    hint: "GRAND-BAZAAR.Setting.LootUnidentified.Hint",
    scope: "world", config: false, type: Boolean, default: false
  });

  // A GM's own harvest table: see gbParseHarvestJournal.
  game.settings.register(GB_ID, "harvestJournal", {
    name: "GRAND-BAZAAR.Setting.HarvestJournal",
    hint: "GRAND-BAZAAR.Setting.HarvestJournalHint",
    scope: "world", config: false, type: String, default: "Bazaar Harvest"
  });

  // Rare parts (a heart, an eye) and the unique crafts they make.
  game.settings.register(GB_ID, "rareParts", {
    name: "GRAND-BAZAAR.Setting.RareParts.Name",
    hint: "GRAND-BAZAAR.Setting.RareParts.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // Extra parts (0.154.0): parts from what a creature can do (its Spider Climb, its
  // Regeneration), coins and a small thing in a biting creature's stomach on a good
  // cut, a swarm's small parts and a trophy from a legendary or renamed creature.
  // One switch for the three that were (GB_SETTING_ALIASES).
  game.settings.register(GB_ID, "extraParts", {
    name: "GRAND-BAZAAR.Setting.ExtraParts.Name",
    hint: "GRAND-BAZAAR.Setting.ExtraParts.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // Soft rare organs spoil after this many days unless a shop preserves them.
  game.settings.register(GB_ID, "rareSpoilDays", {
    name: "GRAND-BAZAAR.Setting.RareSpoilDays.Name",
    hint: "GRAND-BAZAAR.Setting.RareSpoilDays.Hint",
    scope: "world", config: false, type: Number, default: 0,
    range: { min: 0, max: 30, step: 1 },
    // Parts already cut say when they spoil: bring them up to the new days.
    onChange: () => gbRefreshSpoilLines()
  });

  // What a rare craft is worth, as a multiple of dnd5e's prices.
  game.settings.register(GB_ID, "rarePriceScale", {
    name: "GRAND-BAZAAR.Setting.RarePriceScale.Name",
    hint: "GRAND-BAZAAR.Setting.RarePriceScale.Hint",
    scope: "world", config: false, type: Number, default: 1,
    // Up as well as down since 0.108.0: a GM may want magic dearer still.
    range: { min: 0.1, max: 4, step: 0.05 }
  });

  // How many parts a body yields, and how many a recipe asks: see
  // gbHarvestYield and gbWorkbenchRows.
  game.settings.register(GB_ID, "harvestYieldScale", {
    name: "GRAND-BAZAAR.Setting.HarvestYieldScale.Name",
    hint: "GRAND-BAZAAR.Setting.HarvestYieldScale.Hint",
    scope: "world", config: false, type: Number, default: 1,
    range: { min: 0.25, max: 4, step: 0.25 }
  });

  game.settings.register(GB_ID, "recipePartsScale", {
    name: "GRAND-BAZAAR.Setting.RecipePartsScale.Name",
    hint: "GRAND-BAZAAR.Setting.RecipePartsScale.Hint",
    scope: "world", config: false, type: Number, default: 1,
    range: { min: 0.25, max: 4, step: 0.25 }
  });

  // A player's character discovers the special recipes by a knowledge roll
  // when the parts reach them (docs/superpowers/specs/2026-10-03-recipe-discovery-design.md).
  game.settings.register(GB_ID, "discoverRecipes", {
    name: "GRAND-BAZAAR.Setting.DiscoverRecipes.Name",
    hint: "GRAND-BAZAAR.Setting.DiscoverRecipes.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // Sizing up a dead creature with The Lorekeeper teaches the recipes its
  // parts make (docs/superpowers/specs/2026-10-11-lore-recipes-and-bestiary-packs-design.md).
  game.settings.register(GB_ID, "sizeUpTeaches", {
    name: "GRAND-BAZAAR.Setting.SizeUpTeaches.Name",
    hint: "GRAND-BAZAAR.Setting.SizeUpTeaches.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // What a study says, skill by skill, and which skill each kind of creature
  // rolls (docs/superpowers/specs/2026-10-03-discovery-voices-design.md).
  // Each holds only what the GM changed from the shipped defaults.
  game.settings.register(GB_ID, "discoveryWording", {
    scope: "world", config: false, type: Object, default: {}
  });
  game.settings.register(GB_ID, "discoverySkillMap", {
    scope: "world", config: false, type: Object, default: {}
  });
  // The Actor compendiums Bestiary harvest book reads after the world's own
  // creatures (docs/superpowers/specs/2026-10-11-lore-recipes-and-bestiary-packs-design.md).
  game.settings.register(GB_ID, "bestiaryPacks", { scope: "world", config: false, type: Array, default: [] });

  // What crafting by your own hand costs in materials: see gbCraftCost.
  game.settings.register(GB_ID, "selfMaterialsShare", {
    name: "GRAND-BAZAAR.Setting.SelfMaterials.Name",
    hint: "GRAND-BAZAAR.Setting.SelfMaterials.Hint",
    scope: "world", config: false, type: Number, default: 0.5,
    range: { min: 0, max: 1, step: 0.05 }
  });

  game.settings.register(GB_ID, "notices", {
    scope: "world", config: false, type: Array, default: []
  });

  // Where a particular item should be stocked from, once a GM has chosen. Keyed
  // by normalised name, because that is all that is known at both ends.
  // { "<normalised name>": { name, at } } -- items a GM has said there is
  // nothing to automate for. See settled.js.
  // Leave what a creature was carrying, the moment it goes down. Off by
  // default: a module that started dropping piles around somebody's campaign
  // uninvited is a module they turn off.
  game.settings.register(GB_ID, "dropOnDefeat", {
    name: "GRAND-BAZAAR.Setting.DropOnDefeat.Name",
    hint: "GRAND-BAZAAR.Setting.DropOnDefeat.Hint",
    scope: "world", config: false, type: Boolean, default: false
  });

  // Gear off a body is battered: worth half until mended. Only ever applies
  // to what "Drop on defeat" leaves, so it does nothing unless that is on.
  game.settings.register(GB_ID, "batteredGear", {
    name: "GRAND-BAZAAR.Setting.BatteredGear.Name",
    hint: "GRAND-BAZAAR.Setting.BatteredGear.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });

  // Standing orders: things a shop is sending for. See order.js.
  game.settings.register(GB_ID, "orders", {
    scope: "world", config: false, type: Array, default: []
  });

  game.settings.register(GB_ID, "settledItems", {
    scope: "world", config: false, type: Object, default: {}
  });

  game.settings.register(GB_ID, "preferredSources", {
    scope: "world", config: false, type: Object, default: {}
  });

  // What the party did at the markets, until a GM clears it.
  game.settings.register(GB_ID, "journal", {
    scope: "world", config: false, type: Array, default: []
  });

  game.settings.register(GB_ID, "keepJournal", {
    name: "GRAND-BAZAAR.Setting.KeepJournal.Name",
    hint: "GRAND-BAZAAR.Setting.KeepJournal.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });

  game.settings.register(GB_ID, "upgradeConfig", {
    scope: "world", config: false, type: Object, default: {}
  });

  // A campaign's own materials, read from plain text and reviewed before they
  // are saved. { "<id>": <parsed material> }
  // Whether the create dialog shows the dials most shops never change. A GM
  // who opens them once usually wants them next time too.
  game.settings.register(GB_ID, "showAdvanced", {
    scope: "client", config: false, type: Boolean, default: false
  });

  // What this GM picked last in the build windows: wealth, theme and pack
  // (D-AE1, 0.159.0). Client, so two GMs keep their own habits.
  game.settings.register(GB_ID, "lastChoices", {
    scope: "client", config: false, type: Object, default: {}
  });

  // The toolbox: kept open behind what it opens, and the tab last looked at (D-AE3, 0.159.0).
  game.settings.register(GB_ID, "toolsPinned", {
    scope: "client", config: false, type: Boolean, default: false
  });
  game.settings.register(GB_ID, "toolsTab", {
    scope: "client", config: false, type: String, default: ""
  });

  game.settings.register(GB_ID, "materials", {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => gbInvalidateCatalog()
  });

  // Only the differences from the shipped defaults are stored, so a later change
  // to a default still reaches worlds that never retuned that number.
  // { "<packId>": { enabled: true, rarityFloor: "" } }
  game.settings.register(GB_ID, "extraPacks", {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => gbInvalidateCatalog()
  });

  // { "<folderId>": { enabled: true, rarityFloor: "" } }
  game.settings.register(GB_ID, "extraFolders", {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => gbInvalidateCatalog()
  });

  game.settings.register(GB_ID, "stealConfig", {
    scope: "world", config: false, type: Object, default: {}
  });

  game.settings.register(GB_ID, "haggleConfig", {
    scope: "world", config: false, type: Object, default: {}
  });

  // Epic Rolls is a recommendation, not a requirement. When it is absent, or
  // switched off here, the check is routed to whoever owns the character; it
  // never silently becomes the GM rolling somebody else's dice.
  game.settings.register(GB_ID, "useEpicRolls", {
    name: "GRAND-BAZAAR.Setting.EpicRolls.Name",
    hint: "GRAND-BAZAAR.Setting.EpicRolls.Hint",
    scope: "world", config: false, type: Boolean, default: true
  });
  // Let the keeper answer (0.180.0, audit 2026-12-11): a player's haggle over something under this many gold rolls at the
  // suggested DC with no pop-up; the GM gets the card and may step in. 0 is off, and is the default.
  game.settings.register(GB_ID, "keeperAnswers", {
    name: "GRAND-BAZAAR.Setting.KeeperAnswers.Name",
    hint: "GRAND-BAZAAR.Setting.KeeperAnswers.Hint",
    scope: "world", config: false, type: Number, default: 0,
    range: { min: 0, max: 500, step: 5 }
  });

  // Stolen goods. Shown in the sheet rather than buried in a menu, because
  // "will an honest merchant buy hot goods" is a ruling about your table, not
  // a number to tune.
  game.settings.register(GB_ID, "stolenOrdinary", {
    name: "GRAND-BAZAAR.Setting.StolenGoods.Name",
    hint: "GRAND-BAZAAR.Setting.StolenGoods.Hint",
    scope: "world", config: false, type: String, default: "refuse",
    choices: {
      refuse: "GRAND-BAZAAR.Setting.StolenGoods.Refuse",
      notice: "GRAND-BAZAAR.Setting.StolenGoods.Notice",
      ignore: "GRAND-BAZAAR.Setting.StolenGoods.Ignore"
    }
  });

  game.settings.register(GB_ID, "stolenFenceFactor", {
    name: "GRAND-BAZAAR.Setting.FencePays.Name",
    hint: "GRAND-BAZAAR.Setting.FencePays.Hint",
    scope: "world", config: false, type: Number, default: 0.5,
    range: { min: 0.1, max: 1, step: 0.05 }
  });

  game.settings.register(GB_ID, "stolenCoolsAfterDays", {
    name: "GRAND-BAZAAR.Setting.HeatCools.Name",
    hint: "GRAND-BAZAAR.Setting.HeatCools.Hint",
    scope: "world", config: false, type: Number, default: 0,
    range: { min: 0, max: 365, step: 1 }
  });

  // Said once per world, not once per GM, so the flag is world scope.
  game.settings.register(GB_ID, "guideOffered", {
    scope: "world", config: false, type: Boolean, default: false
  });

  // How much of the module this world chose at its first load ("shops",
  // "crafting", "everything"; "skipped" when the GM closed the question, and
  // "existing" for a world that had the Bazaar before 0.135.0). Asked once.
  game.settings.register(GB_ID, "firstRunChoice", {
    scope: "world", config: false, type: String, default: ""
  });

  // Whether the players' guide has been linked from a harvest call and from a
  // study card yet: each says it once per world (0.135.0).
  game.settings.register(GB_ID, "playersGuideTold", {
    scope: "world", config: false, type: Object, default: {}
  });

  // The version a GM was last told about, so What's new is said once each.
  game.settings.register(GB_ID, "lastSeenVersion", {
    scope: "world", config: false, type: String, default: ""
  });

}

/**
 * The pack override: none since 0.154.0, when its JSON box was cut for Extra
 * compendiums, which does the same with a list. Kept as the catalogue's
 * default argument, so a test can still hand it packs.
 * @returns {null}
 */
function gbPackOverride() {
  return null;
}

/**
 * Every setting pack available: the built-ins plus any another module
 * registered.
 * @returns {object[]}
 */
function gbAllPacks() {
  return [...GB_BUILTIN_PACKS, ...(globalThis.GrandBazaar?.packs ?? [])];
}

/**
 * The packs a picker offers: an SW5E pack only where SW5E is played, or its
 * module is on (the Settings list is drawn at init, before SW5E's coin is in
 * place); a shop made from one keeps it either way (gbAllPacks).
 * @returns {object[]}
 */
function gbPickablePacks() {
  const sw5e = gbIsSw5e() || !!game.modules?.get?.("sw5e-module")?.active;
  return gbAllPacks().filter(pack => pack?.game !== "sw5e" || sw5e);
}

/**
 * The active setting pack, falling back to the neutral default if the chosen one
 * has been removed.
 * @returns {object}
 */
function gbActivePack() {
  let id = gbSetting("settingPack", "generic");
  // An SW5E world on the built-in pack is named for the stars (0.137.0).
  if (id === "generic" && gbIsSw5e()) id = "galactic";
  // A pack the pickers no longer offer here (Galactic, left on when the world
  // went back to fantasy) gives way to the plain one (review, 0.139.1).
  return gbPickablePacks().find(p => p.id === id) ?? GB_DEFAULT_PACK;
}

/**
 * The haggle rules in force: the GM's tuning merged over the shipped defaults.
 * @returns {object}
 */
/**
 * Every material in play: the two the SRD ships and whatever this campaign added.
 * @returns {object} keyed by id, in the shape gbMaterialPrices reads
 */
function gbAllMaterials() {
  const custom = gbSetting("materials", {}) ?? {};
  const merged = { ...GB_MATERIALS };
  for (const [id, m] of Object.entries(custom)) {
    if (id && m?.multiplier) merged[id] = { label: m.label ?? id, multiplier: m.multiplier };
  }
  return merged;
}

function gbExtraPacks() {
  return gbSetting("extraPacks", {}) ?? {};
}

/**
 * World Item folders the GM chose to stock from.
 * @returns {object}
 */
function gbExtraFolders() {
  return gbSetting("extraFolders", {}) ?? {};
}

/**
 * The vocabulary shops are named from: the active pack, with the GM's own lists
 * laid over it. Every naming call site goes through this rather than
 * gbPackVocab, or a pasted list would apply in some places and not others.
 *
 * @param {object} [pack]  defaults to the active one
 * @returns {Object<string, string[]>}
 */
function gbActiveVocab(pack = gbActivePack()) {
  return gbMergeVocab(gbPackVocab(pack), gbSetting("nameLists", {}));
}

/**
 * @returns {object} the haggle rules, defaults filled in
 */
function gbHaggleRules() {
  return gbNumericConfig(gbRuleDefaults("haggle"), gbSetting("haggleConfig", {}));
}

/**
 * The haggle and steal numbers keyed to a price: the "dear item" steps, the
 * guarded and treasured steps, and a shop's daily purse for sellers.
 */
const GB_SW5E_PRICE_STEPS = Object.freeze({
  haggle: Object.freeze(["midPriceAt", "highPriceAt", "purseFloor"]),
  steal: Object.freeze(["watchedAt", "guardedAt", "treasuredAt"])
});

/**
 * The shipped haggle or steal rules for this world: in an SW5E world the steps
 * keyed to a price are ten times D&D's (0.137.0), as SW5E's gear costs about
 * ten times as much, so a blaster is not haggled like a Holy Avenger. What a
 * GM saved still wins, and the rules window saves against these.
 * @param {"haggle"|"steal"} kind
 * @returns {object}
 */
function gbRuleDefaults(kind) {
  const base = kind === "steal" ? GB_STEAL_DEFAULTS : GB_HAGGLE_DEFAULTS;
  const out = { ...base };
  if (gbIsSw5e()) for (const key of GB_SW5E_PRICE_STEPS[kind] ?? []) out[key] = base[key] * 10;
  return out;
}

/**
 * The steal rules in force.
 * @returns {object}
 */
function gbStealRules() {
  return gbNumericConfig(gbRuleDefaults("steal"), gbSetting("stealConfig", {}));
}

/**
 * @returns {object} the upgrade rules, defaults filled in
 */
function gbUpgradeRules() {
  return gbUpgradeConfigWithDefaults(gbSetting("upgradeConfig", {}));
}

/**
 * @returns {object} the stolen-goods rules, defaults filled in
 */
function gbStolenRules() {
  return gbStolenConfigWithDefaults({
    ordinary: gbSetting("stolenOrdinary", "refuse"),
    fenceFactor: Number(gbSetting("stolenFenceFactor", 0.5)),
    coolsAfterDays: Number(gbSetting("stolenCoolsAfterDays", 0))
  });
}

Object.assign(globalThis, { GB_FIXED_RULES, GB_SETTING_ALIASES, GB_FORGOTTEN_AI_SETTINGS, GB_ID, GB_TITLE, GB_OLD_TITLE, GB_OLD_TITLES });


/**
 * The party's level: the rounded average of the characters players are
 * assigned, else of the characters in a "Party" actor folder, else null
 * (D-AE1, 0.159.0). Pure.
 *
 * @param {Array<{type?: string, system?: object, folder?: object}>} assigned  users' characters
 * @param {Array<{type?: string, system?: object, folder?: object}>} actors    every actor
 * @returns {number|null} 1 to 20, or null when there is nobody to read
 */
function gbPartyLevel(assigned = [], actors = []) {
  const levelOf = (a) => Number(a?.system?.details?.level) || 0;
  const pcs = (list) => (list ?? []).filter(a => a?.type === "character" && levelOf(a) > 0);
  let party = pcs(assigned);
  if (!party.length) party = pcs(actors).filter(a => gbInPartyFolder(a));
  if (!party.length) return null;
  const avg = party.reduce((sum, a) => sum + levelOf(a), 0) / party.length;
  return Math.max(1, Math.min(20, Math.round(avg)));
}

/** The level a build window opens on: the party's, else 5. */
function gbDefaultLevel() {
  try {
    const assigned = (game.users?.filter?.(u => !u.isGM && u.character) ?? []).map(u => u.character);
    const actors = game.actors?.filter?.(a => a.type === "character") ?? [];
    return gbPartyLevel(assigned, actors) ?? 5;
  } catch { return 5; }
}

/**
 * One remembered choice, or the fallback. Keys: shopWealth, lootWealth,
 * shopTheme, lootTheme, pack, townWealth.
 * @param {string} key
 * @param {*} fallback
 */
function gbLastChoice(key, fallback) {
  const saved = gbSetting("lastChoices", {});
  const value = saved && typeof saved === "object" ? saved[key] : undefined;
  return value === undefined || value === null || value === "" ? fallback : value;
}

/** Remember the given choices for next time; blanks are skipped. */
async function gbRememberChoices(choices = {}) {
  const saved = { ...(gbSetting("lastChoices", {}) ?? {}) };
  for (const [k, v] of Object.entries(choices)) if (v !== undefined && v !== null && v !== "") saved[k] = v;
  try { await game.settings.set(GB_ID, "lastChoices", saved); }
  catch (err) { console.warn("Angel's Emporium | could not remember the last choices:", err); }
}

/** A remembered pack, if the pickers still offer it; else the world's. */
function gbRememberedPackId() {
  const id = gbLastChoice("pack", null);
  return gbPickablePacks().some(p => p.id === id) ? id : gbActivePack().id;
}


/* ---- 0.170.0: the small questions (the owner's pick A of the pop-up looks, 2026-11-27) ----
   Every yes/no, short answer and choice the module asks wears the paper slip under a slim plate: the question's own
   name on the plate, the module's name small in the trim, the real paper, outline buttons, the one that acts in the
   rubric. One door for all of them, so no call can come out in Foundry's grey again. The options are DialogV2's own;
   this only adds the classes and marks the acting button. Foundry is read at call time, never at load. */

/** The classes every small question wears. */
const GB_SLIP_CLASSES = Object.freeze(["grand-bazaar", "gb-dialog", "gb-slip"]);

/**
 * A button marked as the one that acts (drawn in the rubric). Pure.
 * @param {object} [button]
 * @returns {object}
 */
function gbActButton(button = {}) {
  const cls = String(button?.class ?? "").split(/\s+/).filter(Boolean);
  if (!cls.includes("gb-act")) cls.push("gb-act");
  return { ...button, class: cls.join(" ") };
}

/**
 * DialogV2 options dressed as a slip. Pure.
 * confirm: Yes acts. prompt: its one button acts. wait: the button a call marked `act: true`, else the one it made
 * the default, else the first; a button whose action reads as a way out (no, cancel, close, stop, never) is never
 * picked by guess, and a call that marks `act: false` on every button gets none.
 * @param {"confirm"|"prompt"|"wait"} kind
 * @param {object} [options]
 * @returns {object}
 */
function gbSlipOptions(kind, options = {}) {
  const out = { ...options };
  out.classes = [...new Set([...(Array.isArray(options.classes) ? options.classes : []), ...GB_SLIP_CLASSES])];
  if (kind === "confirm") out.yes = gbActButton(options.yes ?? {});
  else if (kind === "prompt") out.ok = gbActButton(options.ok ?? {});
  else if (kind === "wait" && Array.isArray(options.buttons)) {
    const buttons = options.buttons.map((b) => ({ ...b }));
    const wayOut = (b) => /^(no|cancel|close|stop|never|not|later|leave|skip)/i.test(String(b?.action ?? ""));
    let at = buttons.findIndex((b) => b.act === true);
    if (at < 0 && !buttons.some((b) => b.act === false)) {
      at = buttons.findIndex((b) => b.default && !wayOut(b));
      if (at < 0) at = buttons.findIndex((b) => !wayOut(b));
    }
    for (const b of buttons) delete b.act;
    if (at >= 0) buttons[at] = gbActButton(buttons[at]);
    out.buttons = buttons;
    // 0.170.1 (found live): Foundry sizes a choice to its text, so one long line opened a slip 700px wide; confirm and
    // prompt are 400 by Foundry's own default. A choice is 460 unless its call says otherwise.
    if (options.position?.width == null) out.position = { ...(options.position ?? {}), width: 460 };
  }
  return out;
}

/** The module's small questions: DialogV2's confirm, prompt and wait, dressed as slips. */
const gbDialog = Object.freeze({
  confirm: (options) => foundry.applications.api.DialogV2.confirm(gbSlipOptions("confirm", options)),
  prompt: (options) => foundry.applications.api.DialogV2.prompt(gbSlipOptions("prompt", options)),
  wait: (options) => foundry.applications.api.DialogV2.wait(gbSlipOptions("wait", options))
});

(globalThis.GB_RAN ??= new Set()).add("scripts/settings.js");
