/**
 * recipe-finder-ui.js
 *
 * The shell for recipes drawn from the world: the starter journals, and
 * writing the recipes a GM ticks into the recipe journal. Everything it
 * decides is in recipe-finder.js; this only reads and writes documents.
 */

const GB_RECIPES_JOURNAL = "Bazaar Recipes";
const GB_HARVEST_JOURNAL = "Bazaar Harvest";
const GB_RECIPES_GUIDE_PAGE = "How recipes work";
const GB_HARVEST_GUIDE_PAGE = "How harvest lines work";
/** The reference journal Starter journals also makes: what each creature yields. */
const GB_CREATURE_PARTS_JOURNAL = "Bazaar Creature Parts";
const GB_CREATURE_PARTS_PAGE = "What each creature yields";
const GB_FOUND_RECIPES_PAGE = "Found recipes";
/** The page in the recipe journal listing every recipe the module comes with. */
const GB_BUILT_INS_PAGE = "Built-in recipes";

/**
 * The journal a name points at, made with its guide page if there is none,
 * and any more pages a new one is given. An existing journal is returned
 * untouched, whatever is in it.
 *
 * @param {{pages?: object[]}} [more]
 * @returns {Promise<{entry: JournalEntry, created: boolean}>}
 */
async function gbEnsureJournal(name, pageName, html, { pages = [] } = {}) {
  const existing = game.journal?.getName?.(name);
  if (existing) return { entry: existing, created: false };
  const entry = await JournalEntry.create({
    name,
    pages: [{ name: pageName, type: "text", text: { content: html, format: 1 },
              flags: { [GB_ID]: { guide: true } } }, ...pages]
  });
  return { entry, created: true };
}

/**
 * The journal folder the module's journals live in (Bazaar Recipes, Bazaar
 * Harvest, Bazaar Creature Parts and the two harvest books), made once and
 * found by its flag, so a GM may rename it. The notice boards keep their own.
 *
 * @returns {Promise<Folder|null>}
 */
function gbJournalFolder() {
  return gbOneAtATime("journal-folder", async () => {
    const found = game.folders?.find?.(f => f.type === "JournalEntry" && f.flags?.[GB_ID]?.journalFolder);
    // Made under one of the module's old names and never renamed: the new one (0.137.4, 0.158.0).
    if (found) { await gbRenameOldDefault(found, GB_OLD_TITLES, gbT("JournalFolder.Name")); return found; }
    return Folder.create({ name: gbT("JournalFolder.Name"), type: "JournalEntry", flags: { [GB_ID]: { journalFolder: true } } });
  });
}

/** One of the module's journals put in its folder, unless the GM has filed it somewhere of their own. */
async function gbFileJournal(entry) {
  if (!entry || entry.folder) return;
  const folder = await gbJournalFolder();
  if (folder?.id) await entry.update({ folder: folder.id });
}

/** The Built-in recipes page as it is written: the page players see (gbBuiltInsPageHtml). */
function gbBuiltInsPageData(html, extra = {}) {
  return { name: GB_BUILT_INS_PAGE, type: "text", text: { content: html, format: 1 },
    flags: { [GB_ID]: { guide: true, builtIns: true } }, ...extra };
}

/**
 * Stamp a reference page (Built-in recipes, Bazaar Creature Parts) with what
 * the module wrote and what Foundry stored, and with its words
 * (gbReferencePageEdited), so an editor save that changes none is not taken
 * for the GM's edit.
 */
async function gbStampReferencePage(page, html) {
  await gbStampGuidePage(page, html);
  await page.update({ [`flags.${GB_ID}.textHash`]: gbBookTextHash(page.text?.content ?? "") });
}

/**
 * The recipe journal, made with its guide page and its Built-in recipes page
 * if there is none. Like the guide, Built-in recipes is never read as lines.
 *
 * @returns {Promise<{entry: JournalEntry, created: boolean}>}
 */
async function gbEnsureRecipeJournal() {
  const html = gbBuiltInsPageHtml();
  const made = await gbEnsureJournal(await gbRecipeJournalName(), GB_RECIPES_GUIDE_PAGE, gbStarterRecipesHtml(),
    { pages: [gbBuiltInsPageData(html)] });
  const page = made.created ? [...(made.entry?.pages ?? [])].find(p => p?.flags?.[GB_ID]?.builtIns) : null;
  if (page) await gbStampReferencePage(page, html);
  return made;
}

/**
 * A recipe journal without a Built-in recipes page given one, after its own
 * pages: one made before the page existed, or one whose page the GM deleted
 * to have the module's back. A page older than this version is brought up to
 * it, unless the GM has changed its words.
 *
 * @param {JournalEntry} entry
 * @returns {Promise<""|"added"|"refreshed"|"kept">}
 */
async function gbPlaceBuiltInsPage(entry) {
  const html = gbBuiltInsPageHtml();
  const pages = [...(entry?.pages ?? [])];
  const page = pages.find(p => p?.flags?.[GB_ID]?.builtIns);
  if (!page) {
    // Last, as Foundry's own Add page places one: a journal sorted by hand
    // numbers its pages from the density up, so sort 0 would put it first.
    const step = Number(globalThis.CONST?.SORT_INTEGER_DENSITY) || 100000;
    const last = Math.max(0, ...pages.map(p => Number(p?.sort) || 0));
    const [made] = await entry.createEmbeddedDocuments("JournalEntryPage", [gbBuiltInsPageData(html, { sort: last + step })]);
    if (made) await gbStampReferencePage(made, html);
    return "added";
  }
  const fate = gbReferencePageFate(page.flags?.[GB_ID], page.text?.content ?? "", html);
  if (fate === "refresh") {
    await page.update({ "text.content": html });
    await gbStampReferencePage(page, html);
    return "refreshed";
  }
  return fate === "edited" ? "kept" : "";
}

/**
 * The recipe journal's name. A GM who blanked the setting has turned journal
 * recipes off, and recipes written somewhere nothing reads would be lost
 * silently, so pressing Add names the default journal again.
 */
async function gbRecipeJournalName() {
  const name = String(gbSetting("craftRecipeJournal", GB_RECIPES_JOURNAL) ?? "").trim();
  if (name) return name;
  await game.settings.set(GB_ID, "craftRecipeJournal", GB_RECIPES_JOURNAL);
  return GB_RECIPES_JOURNAL;
}

/** The harvest journal's name, named again if a GM blanked it, as the recipe one is. */
async function gbHarvestJournalName() {
  const name = String(gbSetting("harvestJournal", GB_HARVEST_JOURNAL) ?? "").trim();
  if (name) return name;
  await game.settings.set(GB_ID, "harvestJournal", GB_HARVEST_JOURNAL);
  return GB_HARVEST_JOURNAL;
}

/**
 * Write recipe lines onto the recipe journal's Found recipes page, skipping
 * any whose id the journal already has.
 *
 * @param {string[]} lines  as gbRecipeLine writes them
 * @returns {Promise<{added: number, skipped: number}>}
 */
async function gbAddRecipeLines(lines) {
  // One at a time, with Starter journals too: a second press landing while the
  // first waits on the server would otherwise make a second journal.
  return gbOneAtATime("recipe-journals", () => gbAddRecipeLinesNow(lines));
}

async function gbAddRecipeLinesNow(lines) {
  const list = [...(lines ?? [])];
  const { entry, created } = await gbEnsureRecipeJournal();
  if (created) await gbFileJournal(entry);
  const fresh = gbNewRecipeLines(gbJournalText(entry), list);

  if (fresh.length) {
    const esc = (s) => foundry.utils.escapeHTML?.(s) ?? String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
    const html = fresh.map(line => `<p>${esc(line)}</p>`).join("");
    const page = entry.pages.getName?.(GB_FOUND_RECIPES_PAGE);
    if (page) await page.update({ "text.content": `${page.text?.content ?? ""}${html}` });
    else await entry.createEmbeddedDocuments("JournalEntryPage", [{ name: GB_FOUND_RECIPES_PAGE, type: "text", text: { content: html, format: 1 } }]);
  }
  return { added: fresh.length, skipped: list.length - fresh.length };
}

/**
 * The recipe and harvest journals, each with its guide page, made only where
 * missing. A journal that already exists is never touched, except the
 * module's own reference pages: Bazaar Creature Parts' and the recipe
 * journal's Built-in recipes, brought up to this version unless the GM has
 * changed them (gbPlaceBuiltInsPage).
 *
 * @returns {Promise<{made: string[], refreshed: string[], kept: string[], added: string[]}>}
 *   the journals made, the reference pages brought up to date or kept, and the recipe journals given Built-in recipes
 */
async function gbMakeStarterJournals() {
  return gbOneAtATime("recipe-journals", gbMakeStarterJournalsNow);
}

async function gbMakeStarterJournalsNow() {
  const made = [], refreshed = [], kept = [], added = [], restored = [];
  const recipes = await gbEnsureRecipeJournal();
  await gbFileJournal(recipes.entry);
  if (recipes.created) made.push(recipes.entry.name);
  else {
    const fate = await gbPlaceBuiltInsPage(recipes.entry);
    const where = `${GB_BUILT_INS_PAGE} in ${recipes.entry.name}`;
    if (fate === "added") added.push(recipes.entry.name);
    else if (fate === "refreshed") refreshed.push(where);
    else if (fate === "kept") kept.push(where);
  }
  const harvest = await gbEnsureJournal(await gbHarvestJournalName(), GB_HARVEST_GUIDE_PAGE, gbStarterHarvestHtml());
  await gbFileJournal(harvest.entry);
  if (harvest.created) made.push(harvest.entry.name);
  // GM only, as JournalEntry.create leaves it; shared from its sheet when the
  // GM chooses. One already there has its own reference page brought up to
  // this version's tables, unless the GM has changed that page; any page the
  // GM added is never touched.
  const html = gbCreaturePartsHtml();
  const parts = await gbEnsureJournal(GB_CREATURE_PARTS_JOURNAL, GB_CREATURE_PARTS_PAGE, html);
  await gbFileJournal(parts.entry);
  // The module's page, whatever the GM has renamed it: its name, or the stamp
  // the module writes on it; never another guide page a GM's settings put here.
  const page = [...(parts.entry?.pages ?? [])].find(p => gbIsCreaturePartsPage(p));
  if (parts.created) {
    made.push(parts.entry.name);
    if (page) await gbStampReferencePage(page, html);
  } else if (!page) {
    // Deleted: put back, as Built-in recipes is (gbPlaceBuiltInsPage).
    const [back] = await parts.entry.createEmbeddedDocuments("JournalEntryPage", [{ name: GB_CREATURE_PARTS_PAGE, type: "text",
      text: { content: html, format: 1 }, flags: { [GB_ID]: { guide: true } } }]);
    if (back) await gbStampReferencePage(back, html);
    restored.push(parts.entry.name);
  } else if (page) {
    const fate = gbReferencePageFate(page.flags?.[GB_ID], page.text?.content ?? "", html);
    if (fate === "refresh") {
      await page.update({ "text.content": html });
      await gbStampReferencePage(page, html);
      refreshed.push(parts.entry.name);
    } else if (fate === "edited") kept.push(parts.entry.name);
  }
  return { made, refreshed, kept, added, restored };
}

/** Whether a page is Bazaar Creature Parts' own: a guide page by its name, or by the module's stamp on it. */
function gbIsCreaturePartsPage(page) {
  const f = page?.flags?.[GB_ID] ?? {};
  return !!f.guide && !f.builtIns && (page?.name === GB_CREATURE_PARTS_PAGE || !!(f.guideSource || f.guideHash || f.textHash));
}

/** Stamp a reference page with what the module wrote and what Foundry stored. */
async function gbStampGuidePage(page, html) {
  await page.update({ [`flags.${GB_ID}.guideSource`]: gbHashSeed(html),
                      [`flags.${GB_ID}.guideHash`]: gbHashSeed(page.text?.content ?? "") });
}

/**
 * Why a proposal's creature cannot yield its part, and the fix: "An aboleth
 * never yields ichor. Add a Bazaar Harvest line to make it one." Empty when it
 * can.
 *
 * @param {object} p  a proposal
 * @returns {string}
 */
function gbFinderNoYieldText(p) {
  if (p?.yieldable !== false) return "";
  const creature = String(p.creature ?? "");
  const an = /^[aeiou]/i.test(creature) ? "An" : "A";
  const part = String(p.parts?.[0] ?? "").toLowerCase();
  const why = p.yieldWhy?.kind === "weak"
    ? gbT("RecipeFinder.TooWeak", { an, creature, part, cr: gbCrText(p.yieldWhy.cr), minCr: gbCrText(p.yieldWhy.minCr) })
    : gbT("RecipeFinder.NoYield", { an, creature, part });
  return `${why} ${gbT("RecipeFinder.NoYieldFix")}`;
}

/** Where a pack's items are grouped: its module's title, the system's, or the world's. */
function gbFinderSourceOf(pack) {
  const meta = pack?.metadata ?? {};
  if (meta.packageType === "system") return game.system?.title ?? meta.label ?? "";
  if (meta.packageType === "world") return game.world?.title ?? meta.label ?? "";
  return game.modules?.get?.(meta.packageName)?.title ?? meta.label ?? String(pack?.collection ?? "");
}

/**
 * Every recipe the world's items suggest: the Items tab and every item
 * compendium, read against every creature the world knows (its NPCs and every
 * Actor compendium) and every price harvesting puts on a part. A pack that
 * will not index is named in the console and skipped, never the whole scan.
 *
 * @returns {Promise<Array>} proposals, as gbFinderProposals returns
 */
async function gbFinderScan() {
  const items = [];
  const creatureVocab = new Set();
  // What type each creature is, for telling which parts it can yield.
  const creatureTypes = new Map();
  // And its challenge, for whether it is tough enough to have a rare part.
  const creatureCrs = new Map();
  const know = (name, type, cr) => {
    // People are not harvested (harvesting has no humanoid parts), so a
    // merchant or an assassin in the world is never a recipe's creature.
    if (String(type ?? "").toLowerCase() === "humanoid") return;
    const key = String(name).toLowerCase();
    creatureVocab.add(key);
    if (type) creatureTypes.set(key, String(type));
    if (Number.isFinite(Number(cr)) && cr !== null && cr !== undefined && cr !== "") creatureCrs.set(key, Number(cr));
  };
  const packs = [...(game.packs ?? [])];

  for (const doc of game.items ?? []) {
    const item = gbFinderScanItem(doc, { source: gbT("RecipeFinder.World"), world: true });
    if (item) items.push(item);
  }
  for (const actor of game.actors ?? []) {
    if (actor?.type === "npc" && actor.name) know(actor.name, actor.system?.details?.type?.value, actor.system?.details?.cr);
  }

  // Every pack at once. An item pack is asked for descriptions only when its
  // plain index holds something craftable: a spell or class-feature pack's
  // descriptions are large, can never be a recipe, and would stay in that
  // pack's index for the rest of the session.
  // Collected per pack and joined in pack order, so which copy of a duplicate
  // wins never depends on which pack answered first.
  const perPack = await Promise.all(packs.map(async (pack) => {
    const found = [];
    if (pack?.documentName !== "Item" && pack?.documentName !== "Actor") return found;
    try {
      if (pack.documentName === "Item") {
        const plain = await pack.getIndex();
        if (![...(plain ?? [])].some(e => GB_FINDER_TYPES.has(String(e?.type ?? "")))) return found;
        const source = gbFinderSourceOf(pack);
        for (const entry of await pack.getIndex({ fields: [...GB_FINDER_INDEX_FIELDS] })) {
          const item = gbFinderScanItem(entry, { source, world: false });
          if (item) found.push(item);
        }
      } else {
        for (const entry of await pack.getIndex({ fields: ["type", "system.details.type.value", "system.details.cr"] })) {
          if ((!entry.type || entry.type === "npc") && entry.name) know(entry.name, entry.system?.details?.type?.value, entry.system?.details?.cr);
        }
      }
    } catch (err) {
      console.warn(`Angel's Emporium | Find recipes skipped ${pack.metadata?.label ?? pack.collection}:`, err);
    }
    return found;
  }));
  items.push(...perPack.flat());

  // Every price harvesting puts on a part, the GM's own harvest lines included.
  const rows = [...Object.values(GB_HARVEST_BY_TYPE).flat(), ...GB_HARVEST_ANATOMY,
                GB_HARVEST_VENOM, GB_HARVEST_BREATH, GB_HARVEST_SILK, ...Object.values(GB_HARVEST_RARE).flat(),
                ...GB_HARVEST_FEATURES];
  let harvestRows = [];
  try { harvestRows = gbWorldHarvestTable().rows; } catch (err) { /* no harvest journal is no extra lines */ }
  rows.push(...harvestRows);

  return gbFinderProposals(items, { partGp: gbFinderPartPrices(rows), creatureVocab, creatureTypes, creatureCrs, harvestRows,
    rareParts: !!gbSetting("rareParts", true),
    rules: typeof gbCraftRules === "function" ? gbCraftRules() : null });
}

/**
 * Proposals as the review window shows them: grouped by source, each with
 * what it costs to make on this world's own ladder, and whether the recipe
 * journal has it already.
 *
 * @param {Array} proposals  as gbFinderScan returns
 * @param {{existingText: string, rules: object}} opts
 * @returns {Array<{index: number, source: string, count: number, rows: Array}>}
 */
function gbRecipeFinderGroups(proposals, { existingText = "", rules = {} } = {}) {
  const groups = [];
  (proposals ?? []).forEach((p, index) => {
    let group = groups.at(-1);
    if (!group || group.source !== p.source) {
      group = { index: groups.length, source: p.source, count: 0, rows: [] };
      groups.push(group);
    }
    const { dc, days } = gbCraftCost(p, { tier: "mundane", venue: "shop", outputPriceGp: p.worthGp, rarity: p.rarity }, rules);
    group.count++;
    group.rows.push({
      index, id: p.id, name: p.name, creature: p.creature, count: p.count,
      partsText: (p.parts ?? []).join(" / "), tools: p.tools,
      toolLabel: typeof gbToolLabel === "function" ? gbToolLabel(p.tools) : p.tools,
      grade: gbCount("RecipeFinder.Grade", days, { dc }),
      worth: Number(p.worthGp).toLocaleString(game.i18n?.lang),
      sentence: p.sentence,
      noYield: gbFinderNoYieldText(p),
      inJournal: gbNewRecipeLines(existingText, [gbRecipeLine(p)]).length === 0
    });
  });
  return groups;
}

/**
 * The recipe lines for what a GM ticked, at the counts they typed, one to
 * ninety-nine.
 *
 * @param {Array} proposals
 * @param {Array<{index: number, count: string|number}>} picks
 * @returns {string[]}
 */
function gbRecipeFinderLines(proposals, picks) {
  const lines = [];
  for (const { index, count } of picks ?? []) {
    const p = proposals?.[Number(index)];
    if (!p) continue;
    // A count cleared and never retyped keeps the proposal's own.
    const typed = String(count ?? "").trim();
    const n = typed === "" || !Number.isFinite(Number(typed))
      ? p.count : Math.min(99, Math.max(1, Math.round(Number(typed))));
    lines.push(gbRecipeLine({ ...p, count: n }));
  }
  return lines;
}

const { ApplicationV2: GBRFAppV2, HandlebarsApplicationMixin: GBRFHbs } = foundry.applications.api;

/**
 * Find recipes: every proposal, grouped by where it came from, with the
 * sentence it was read from, so a GM can judge each one before ticking it.
 * Nothing is written until Add is pressed.
 */
class GBRecipeFinder extends GBRFHbs(GBRFAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-recipe-finder",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.RecipeFinder", icon: "fas fa-scroll", resizable: true },
    position: { width: 640, height: 680 },
    classes: ["grand-bazaar", "gb-dialog", "gb-recipe-finder"],
    actions: { add: GBRecipeFinder.#onAdd, all: GBRecipeFinder.#onAll }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/recipe-finder.hbs" } };

  /** Null until the scan is back; the window opens straight away and says it is reading. */
  proposals = null;

  async _prepareContext() {
    if (this.failed) return { failed: true, whereTo: gbT("RecipeFinder.WhereTo", { journal: GB_RECIPES_JOURNAL }) };
    if (!this.proposals) return { loading: true };
    const entry = game.journal?.getName?.(String(gbSetting("craftRecipeJournal", GB_RECIPES_JOURNAL) ?? "").trim() || GB_RECIPES_JOURNAL);
    return {
      total: this.proposals.length,
      groups: gbRecipeFinderGroups(this.proposals, { existingText: entry ? gbJournalText(entry) : "", rules: gbCraftRules() }),
      whereTo: gbT("RecipeFinder.WhereTo", { journal: String(gbSetting("craftRecipeJournal", "") ?? "").trim() || GB_RECIPES_JOURNAL }),
      addLabel: gbT("RecipeFinder.AddNone")
    };
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFinderScan().then(found => { this.proposals = found; this.render(); })
      .catch(err => { console.error("Angel's Emporium | Find recipes could not read the world:", err); this.proposals = []; this.failed = true; this.render(); });
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // The button says how many will be added, kept in step without a redraw
    // so a half-typed count is never thrown away.
    const update = () => {
      const n = this.element.querySelectorAll("input[name=pick]:checked").length;
      const button = this.element.querySelector("[data-action=add]");
      if (button) button.lastChild.textContent = ` ${n ? gbCount("RecipeFinder.AddPress", n) : gbT("RecipeFinder.AddNone")}`;
    };
    // The window's root outlives its redraws, so it is listened to once.
    if (!this.listening) { this.element.addEventListener("change", update); this.listening = true; }
    update();
  }

  static #onAll(event, target) {
    const boxes = [...this.element.querySelectorAll(`[data-gb-group="${target.dataset.group}"] input[name=pick]`)];
    const tick = boxes.some(b => !b.checked);
    for (const b of boxes) b.checked = tick;
    this.element.dispatchEvent(new Event("change"));
  }

  static async #onAdd() {
    const picks = [...this.element.querySelectorAll("input[name=pick]:checked")].map(box => ({
      index: Number(box.value),
      count: this.element.querySelector(`input[name="count-${box.value}"]`)?.value
    }));
    if (!picks.length) { gbWarn("RecipeFinder.PickFirst"); return; }
    const { added, skipped } = await gbAddRecipeLines(gbRecipeFinderLines(this.proposals, picks));
    const journal = await gbRecipeJournalName();
    ui.notifications.info([gbCount("RecipeFinder.Added", added, { journal }),
                           skipped ? gbCount("RecipeFinder.AlreadyThere", skipped) : ""].filter(Boolean).join(" "));
    this.render();
  }
}

function gbOpenRecipeFinder() {
  return new GBRecipeFinder().render(true);
}

/** The Starter journals row: make whichever is missing, and say what happened. */
async function gbPressStarterJournals() {
  const { made, refreshed = [], kept = [], added = [], restored = [] } = await gbMakeStarterJournals();
  const said = [
    made.length ? gbT("RecipeFinder.StartersMade", { names: made.join(", ") }) : "",
    added.length ? gbT("RecipeFinder.StartersAdded", { names: added.join(", ") }) : "",
    restored.length ? gbT("RecipeFinder.StartersRestored", { names: restored.join(", ") }) : "",
    refreshed.length ? gbT("RecipeFinder.StartersRefreshed", { names: refreshed.join(", ") }) : "",
    kept.length ? gbT("RecipeFinder.StartersKept", { names: kept.join(", ") }) : ""
  ].filter(Boolean);
  ui.notifications.info(said.length ? said.join(" ") : gbT("RecipeFinder.StartersThere"));
}

Object.assign(globalThis, {
  GB_CREATURE_PARTS_JOURNAL, GB_CREATURE_PARTS_PAGE, GB_RECIPES_JOURNAL, GB_HARVEST_JOURNAL, GB_BUILT_INS_PAGE,
  GBRecipeFinder
});

(globalThis.GB_RAN ??= new Set()).add("scripts/recipe-finder-ui.js");
