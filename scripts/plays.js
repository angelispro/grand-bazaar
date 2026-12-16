/**
 * grand-bazaar | plays.js
 *
 * What this world plays (0.140.0, the owner's look C of three): the module in
 * six parts, four of them a switch. A part switched off is off at the table,
 * its doors shut through gbSetting the way an SW5E world shuts harvesting,
 * and out of sight: its rules leave Settings and its tools leave the toolbox.
 * Its own settings keep their values, so switching it on again finds them as
 * they were. Settings itself keeps only Read me first, What this world plays,
 * the ruleset and the setting pack; every other rule is in its part's list.
 *
 * Pure but for gbPlaysOn, which reads the world at call time.
 */

/**
 * The parts, in the order the window shows them. `setting` is the switch (none:
 * always on); `keys` are the part's own settings, shown under its finer rules;
 * `menus` its windows; `off` what gbSetting answers for a key while the part is
 * off, the switches that open its doors.
 */
const GB_PLAYS = Object.freeze([
  { id: "shops", name: "Plays.Shops.Name", line: "Plays.Shops.Line",
    keys: ["marketEnabled", "awayShops", "claimDays", "appraiseOnArrival", "keepJournal", "useEpicRolls",
      "shopsKeepClock", "shutShopTokens", "nightStarts", "nightEnds", "shopBounties", "shopBountyGp", "shopBountyDays",
      "priceSheet", "priceNews", "wordTravels", "wordAskFirst", "wordHopDays", "keeperAnswers"],
    menus: ["themeEditor", "nameLists", "haggleRules", "extraCompendiums", "materials", "merchantArt", "shopHolidays"] },
  { id: "stealing", setting: "playsStealing", name: "Plays.Stealing.Name", line: "Plays.Stealing.Line",
    keys: ["stolenOrdinary", "stolenFenceFactor", "stolenCoolsAfterDays"], menus: [] },
  { id: "harvest", setting: "playsHarvest", name: "Plays.Harvest.Name", line: "Plays.Harvest.Line",
    keys: ["harvestCall", "harvestAsksGM", "rareParts", "extraParts", "rareSpoilDays", "killTally", "harvestYieldScale", "harvestJournal"],
    menus: ["bestiaryPacksMenu"],
    // The kill tally is listed here but counts on its own switch: an SW5E world, which
    // plays no harvesting, keeps its tally (0.137.0).
    off: { harvestCall: false } },
  { id: "craft", setting: "playsCraft", name: "Plays.Craft.Name", line: "Plays.Craft.Line",
    keys: ["craftSelfEnabled", "craftClock", "scribeScrolls", "discoverRecipes", "sizeUpTeaches",
      "recipePartsScale", "rarePriceScale", "selfMaterialsShare", "craftRecipeJournal"],
    menus: ["discoveryWording"],
    // Sizing up a body teaches recipes, which only crafting has a use for. The
    // Workbench itself (craftEnabled) is no rule of its own since 0.154.0: it is this switch.
    off: { craftEnabled: false, craftSelfEnabled: false, scribeScrolls: false, discoverRecipes: false, sizeUpTeaches: false } },
  { id: "loot", setting: "playsLoot", name: "Plays.Loot.Name", line: "Plays.Loot.Line",
    keys: ["dropOnDefeat", "lootUnidentified", "batteredGear"], menus: [],
    off: { dropOnDefeat: false, lootUnidentified: false, batteredGear: false } },
  { id: "game", name: "Plays.Game.Name", line: "Plays.Game.Line",
    keys: ["gameKind", "rulesetOverride", "settingPack"], menus: ["makeYourOwn"] }
].map(part => Object.freeze({ ...part, keys: Object.freeze([...part.keys]), menus: Object.freeze([...part.menus]),
  off: part.off ? Object.freeze({ ...part.off }) : null })));

/**
 * The settings Settings itself still shows: everything else is in its part's list. None since 0.174.0 (the owner's pick A, asked
 * once): the ruleset and the setting pack are The game's rules in What this world plays, which Settings opens.
 */
const GB_PLAYS_SHOWN = Object.freeze([]);

/** The parts an SW5E world never plays (0.137.0): their switch is shown off and cannot be turned. */
// Harvesting is played in SW5E since 0.151.0 (salvage by Technology, parts in credits).
const GB_PLAYS_SW5E_OFF = Object.freeze(["craft"]);

/** Which part a setting belongs to, by key (its rules and its off answers); null for one in none. */
const GB_PLAYS_BY_KEY = Object.freeze(Object.fromEntries(GB_PLAYS.flatMap(part =>
  [...part.keys, ...Object.keys(part.off ?? {})].map(key => [key, part.id]))));

/**
 * Rules shown only with the module they feed (0.154.0): the kill record and
 * sizing up a body are Lorekeeper's to tell, and do nothing without it.
 */
const GB_PLAYS_NEEDS = Object.freeze({ killTally: "the-lorekeeper", sizeUpTeaches: "the-lorekeeper" });

/** The journal names and multipliers, drawn under Finer numbers after a part's plain rules (0.154.0). */
// The trim (0.174.0, the owner's pick A, "it reads with a bunch of stuff"): the rules a table rarely changes join them,
// under More: the numbers of days, hours and gold, the journals, and switches nearly nobody turns off.
const GB_PLAYS_FINER = Object.freeze(["harvestYieldScale", "harvestJournal", "recipePartsScale", "rarePriceScale",
  "selfMaterialsShare", "craftRecipeJournal",
  "claimDays", "keepJournal", "shutShopTokens", "nightStarts", "nightEnds", "shopBountyGp", "shopBountyDays", "priceSheet",
  "wordHopDays", "stolenFenceFactor", "stolenCoolsAfterDays", "rareSpoilDays", "extraParts", "useEpicRolls"]);

/**
 * A rule that only matters while another is on shows only then (0.174.0): asking first, word's days, the night hours and
 * shut-shop choice, a bounty's gold and days, rare parts' spoiling, the cost of crafting by hand. Pure: `value` is the other
 * rule's saved value.
 */
const GB_PLAYS_WHEN = Object.freeze({
  wordAskFirst: ["wordTravels", (v) => v !== false], wordHopDays: ["wordTravels", (v) => v !== false],
  harvestAsksGM: ["harvestCall", (v) => v !== false],
  shutShopTokens: ["shopsKeepClock", (v) => v !== "off"], nightStarts: ["shopsKeepClock", (v) => v !== "off"], nightEnds: ["shopsKeepClock", (v) => v !== "off"],
  shopBountyGp: ["shopBounties", (v) => v !== "off"], shopBountyDays: ["shopBounties", (v) => v !== "off"],
  rareSpoilDays: ["rareParts", (v) => v !== false],
  selfMaterialsShare: ["craftSelfEnabled", (v) => v !== false]
});

/** Whether a rule shows, given what the world saved for the rule it hangs on. Pure. */
function gbPlaysRuleShown(key, saved = () => undefined) {
  const when = GB_PLAYS_WHEN[key];
  return !when || when[1](saved(when[0]));
}

/** A part's rules the window shows here: those whose module is on. */
function gbPlaysShownKeys(part) {
  return (part?.keys ?? []).filter(key => !GB_PLAYS_NEEDS[key] || !!game.modules?.get?.(GB_PLAYS_NEEDS[key])?.active);
}

/** @param {string} id @returns {object|null} */
function gbPlaysPart(id) {
  return GB_PLAYS.find(part => part.id === id) ?? null;
}

/**
 * What gbSetting answers for a key while its part is off; undefined when the
 * part is on, has no answer for the key, or the key is in no part.
 * @param {string} key
 * @param {(id: string) => boolean} isOn
 * @returns {*}
 */
function gbPlaysOffValue(key, isOn) {
  const part = gbPlaysPart(GB_PLAYS_BY_KEY[key]);
  if (!part?.off || !(key in part.off) || isOn(part.id)) return undefined;
  return part.off[key];
}

/**
 * The toolbox rows each part keeps out of sight while it is off. A row in none
 * is shown whatever this world plays.
 */
const GB_PLAYS_TOOLS = Object.freeze({
  harvest: Object.freeze(["harvestbook", "bookfiles", "bestiarybook", "bodies"]),
  craft: Object.freeze(["recipes", "import", "alljournals", "starters"])
});

/** Whether a toolbox row shows, given what this world plays. */
function gbPlaysToolShown(key, isOn) {
  return Object.entries(GB_PLAYS_TOOLS).every(([id, keys]) => !keys.includes(key) || isOn(id));
}

/** The parts each Rehearsal run needs: a run whose part is off is left out, as it would test a shut door. */
const GB_PLAYS_RUNS = Object.freeze({
  harvest: Object.freeze(["harvest"]),
  forge: Object.freeze(["craft"]),
  rare: Object.freeze(["harvest", "craft"]),
  scribe: Object.freeze(["craft"]),
  study: Object.freeze(["craft"]),
  hand: Object.freeze(["craft"]),
  unid: Object.freeze(["loot"])
});

/** Whether a Rehearsal run is played here. */
function gbPlaysRunShown(key, isOn) {
  return (GB_PLAYS_RUNS[key] ?? []).every(isOn);
}

/** The steps of a run that test a part of their own: left out of its report while that part is off. */
const GB_PLAYS_STEPS = Object.freeze({
  rolls: Object.freeze({ stealPick: "stealing", stealRoll: "stealing" })
});

/** Whether a run's step is played here. */
function gbPlaysStepShown(run, key, isOn) {
  const part = GB_PLAYS_STEPS[run]?.[key];
  return !part || isOn(part);
}

/**
 * Whether this world plays a part: always for one with no switch; else its
 * switch, read straight from the world (never through gbSetting, which asks
 * this), on until a GM turns it off.
 * @param {string} id
 * @returns {boolean}
 */
function gbPlaysOn(id) {
  const part = gbPlaysPart(id);
  if (!part) return false;
  if (!part.setting) return true;
  if (GB_PLAYS_SW5E_OFF.includes(id) && typeof gbIsSw5e === "function" && gbIsSw5e()) return false;
  try { return game.settings.get(GB_ID, part.setting) !== false; } catch { return true; }
}

/**
 * One of a part's rules as the window draws it, from what the setting was
 * registered with and what the world saved: a tick, a list, a slider, a
 * number or a box of text. Type is read by name, so a constructor (Boolean)
 * and a v13 data field (BooleanField) both answer.
 *
 * @param {string} key
 * @param {object} meta  the registered setting: name, hint, type, choices, range, requiresReload
 * @param {*} value  what the world saved
 * @param {(text: string) => string} [localize]
 * @returns {object}
 */
function gbPlaysRule(key, meta, value, localize = (text) => text) {
  const type = meta?.type;
  const typeName = typeof type === "function" ? type.name : type?.constructor?.name ?? "";
  const listed = typeof meta?.choices === "function" ? meta.choices() : meta?.choices;
  const row = { key, name: localize(meta?.name ?? key), hint: meta?.hint ? localize(meta.hint) : "", reload: !!meta?.requiresReload };
  if (/Boolean/.test(typeName)) return { ...row, kind: "check", checked: !!value };
  if (/Number/.test(typeName)) {
    const range = meta?.range ?? null;
    return { ...row, kind: range ? "range" : "number", value: Number(value) || 0,
      min: range?.min ?? null, max: range?.max ?? null, step: range?.step ?? "any" };
  }
  if (listed && Object.keys(listed).length) {
    return { ...row, kind: "select",
      choices: Object.entries(listed).map(([id, label]) => ({ value: id, label: localize(String(label)), selected: id === String(value ?? "") })) };
  }
  return { ...row, kind: "text", value: String(value ?? "") };
}

/** What a rule's control holds, as the setting keeps it. */
function gbPlaysRuleValue(kind, input) {
  if (kind === "check") return !!input?.checked;
  if (kind === "range" || kind === "number") return Number(input?.value) || 0;
  return String(input?.value ?? "");
}

/**
 * The guide's pages a part takes with it (0.143.0): a page shows while any of
 * its parts is played. Harvesting and salvage is both harvesting's and
 * crafting's (salvage is the Workbench's).
 */
const GB_PLAYS_PAGES = Object.freeze({
  "harvesting-and-salvage": Object.freeze(["harvest", "craft"]),
  "recipes-from-your-world": Object.freeze(["craft"]),
  "make-your-own-recipes": Object.freeze(["craft"])
});

/** Whether a guide page shows, given what this world plays. */
function gbPlaysPageShown(id, isOn) {
  const parts = GB_PLAYS_PAGES[id];
  return !parts || parts.some(isOn);
}

/** What this world plays, as one word a guide keeps to know when it was written for something else. */
function gbPlaysKey() {
  return GB_PLAYS.filter(part => part.setting).map(part => `${part.id}:${gbPlaysOn(part.id) ? 1 : 0}`).join(",");
}

/** Whether every harvest door stays shut: an SW5E world, or one that does not play harvesting. */
function gbHarvestOff() {
  return !gbPlaysOn("harvest");
}

/**
 * A part switched on or off: the toolbox and this window drawn again, wherever
 * they are open, so what shows is what this world now plays.
 */
function gbPlaysChanged() {
  for (const id of ["grand-bazaar-tools", "grand-bazaar-plays"]) {
    const open = typeof gbOpenWindow === "function" ? gbOpenWindow(id) : null;
    open?.render?.();
  }
}

Object.assign(globalThis, { GB_PLAYS_WHEN, gbPlaysRuleShown, GB_PLAYS, GB_PLAYS_NEEDS, GB_PLAYS_FINER, GB_PLAYS_SHOWN, GB_PLAYS_SW5E_OFF, GB_PLAYS_TOOLS, GB_PLAYS_RUNS, GB_PLAYS_STEPS, GB_PLAYS_PAGES });

(globalThis.GB_RAN ??= new Set()).add("scripts/plays.js");
