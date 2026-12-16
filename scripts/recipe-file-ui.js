/**
 * grand-bazaar | recipe-file-ui.js
 *
 * Importing a recipes file (recipe-file.js reads it): its items made in a
 * folder of their own, its recipe lines and part lines each on a page named
 * for the file in Bazaar Recipes and Bazaar Harvest. All or nothing: a file
 * with any problem writes nothing at all.
 */

const { ApplicationV2: GBRecipeImportAppV2, HandlebarsApplicationMixin: GBRecipeImportHbs } = foundry.applications.api;


/**
 * Every part a recipe may name: harvesting's own, and those the world's
 * harvest journal adds ("Werewolf: Entrails" makes Entrails a part).
 *
 * @returns {string[]}
 */
function gbRecipeFileKnownParts() {
  const table = typeof gbWorldHarvestTable === "function" ? gbWorldHarvestTable().rows ?? [] : [];
  return [...new Set([...gbHarvestPartNames(), ...table.map(r => r.part).filter(Boolean)])];
}

/** The folder a file's items are made in, found by its flag so a GM may rename it. */
function gbRecipeItemsFolder() {
  return gbOneAtATime("recipe-items-folder", async () => {
    const found = game.folders?.find?.(f => f.type === "Item" && f.flags?.[GB_ID]?.recipeItems);
    if (found) return found;
    return Folder.create({ name: gbT("RecipeFile.Folder"), type: "Item", flags: { [GB_ID]: { recipeItems: true } } });
  });
}

/** Where a weapon or armour's base item is, by dnd5e's own tables; null when it names none. */
function gbRecipeFileBaseUuid(item) {
  const dnd = CONFIG.DND5E ?? {};
  const id = item.kind === "weapon" ? dnd.weaponIds?.[item.base] : dnd.armorIds?.[item.base] ?? dnd.shieldIds?.[item.base];
  if (!id) return null;
  return String(id).includes(".") ? String(id) : `Compendium.dnd5e.items.Item.${id}`;
}

/**
 * Import a recipes file. A GM's, one import at a time with Starter journals
 * (the same journals).
 *
 * @param {string} text
 * @param {string} fileName
 * @returns {Promise<{parts: number, items: number, recipes: number, problems: object[]}|null>}
 */
function gbImportRecipeFile(text, fileName) {
  if (!game.user?.isGM) return Promise.resolve(null);
  return gbOneAtATime("recipe-journals", () => gbImportRecipeFileNow(text, String(fileName ?? "").trim() || "recipes.txt"));
}

async function gbImportRecipeFileNow(text, fileName) {
  const read = gbParseRecipeFile(text, { knownParts: gbRecipeFileKnownParts(), knownTools: GB_DND5E_TOOL_IDS });
  const problems = [...read.problems];
  const none = (list) => ({ parts: 0, items: 0, recipes: 0, problems: list.sort((a, b) => a.line - b.line) });
  if (problems.length) return none(problems);

  // Each base item fetched before anything is written: one the packs lack is a problem too.
  const bases = new Map();
  for (const item of read.items.filter(i => i.base)) {
    const uuid = gbRecipeFileBaseUuid(item);
    let doc = null;
    try { doc = uuid ? await fromUuid(uuid) : null; } catch { doc = null; }
    if (doc) bases.set(item.name, doc.toObject());
    else problems.push({ line: item.baseLine, text: `base: ${item.base}`, reason: `dnd5e has no ${item.kind === "weapon" ? "weapon" : "armour"} "${item.base}"` });
  }
  if (problems.length) return none(problems);

  // The items, made in the folder or made over there: never one of the same name elsewhere.
  // No folder for a file with no items of its own (found live: it left an empty one).
  const folder = read.items.length ? await gbRecipeItemsFolder() : null;
  const uuids = new Map();
  for (const item of read.items) {
    // Its worth, as a recipe that makes it says.
    const worthGp = read.recipes.find(r => r.fileItem === item.name && r.worthGp)?.worthGp ?? 0;
    const data = gbRecipeFileItemData(item, { base: bases.get(item.name) ?? null, worthGp });
    let existing = game.items?.find?.(i => i.folder?.id === folder.id && i.name === item.name);
    // A kind changed in the file is a new item: a document's type is not changed in place.
    if (existing && existing.type !== data.type) { await existing.delete(); existing = null; }
    if (existing) {
      const old = [...(existing.effects ?? [])].map(e => e.id ?? e._id);
      if (old.length) await existing.deleteEmbeddedDocuments("ActiveEffect", old);
      // Its system replaced whole; its flags, other modules' among them, left as they are.
      await existing.update({ name: data.name, img: data.img, system: data.system }, { recursive: false });
      if (data.effects.length) await existing.createEmbeddedDocuments("ActiveEffect", data.effects, { keepId: true });
      uuids.set(item.name, existing.uuid);
    } else {
      const made = await Item.create({ ...data, folder: folder.id });
      uuids.set(item.name, made.uuid);
    }
  }

  // The lines, each journal's page for this file replaced.
  const page = gbT("RecipeFile.Page", { file: fileName });
  const recipes = await gbEnsureRecipeJournal();
  if (recipes.created) await gbFileJournal(recipes.entry);
  await gbRecipeFilePage(recipes.entry, page, read.recipes.map(r => gbRecipeFileLine(r, uuids.get(r.fileItem) ?? null)));
  const harvest = await gbEnsureJournal(await gbHarvestJournalName(), GB_HARVEST_GUIDE_PAGE, gbStarterHarvestHtml());
  if (harvest.created) await gbFileJournal(harvest.entry);
  await gbRecipeFilePage(harvest.entry, page, read.parts.map(p => p.text));
  return { parts: read.parts.length, items: read.items.length, recipes: read.recipes.length, problems: [] };
}

/** A journal's page for one file: written anew, or taken away when the file has no such lines now. */
async function gbRecipeFilePage(entry, name, lines) {
  const page = entry?.pages?.getName?.(name);
  if (!lines.length) { if (page) await page.delete(); return; }
  const html = lines.map(line => `<p>${gbEscapeHtml(line)}</p>`).join("");
  if (page) await page.update({ "text.content": html });
  else await entry.createEmbeddedDocuments("JournalEntryPage", [{ name, type: "text", text: { content: html, format: 1 } }]);
}

/** The report a window shows after an import. */
function gbRecipeFileReport(got, fileName) {
  if (!got) return null;
  if (got.problems.length) return { ok: false, lines: got.problems.map(p => gbT("RecipeFile.Line", { line: p.line, reason: p.reason })) };
  // Only what the file had: "3 items and 3 recipes", never "0 parts".
  const what = [got.parts ? gbCount("RecipeFile.Parts", got.parts) : "", got.items ? gbCount("RecipeFile.Items", got.items) : "",
    got.recipes ? gbCount("RecipeFile.Recipes", got.recipes) : ""].filter(Boolean);
  return { ok: true, lines: [what.length ? gbT("RecipeFile.Done", { file: fileName, what: gbListWords(what) }) : gbT("RecipeFile.Nothing", { file: fileName })] };
}

class GBRecipeImport extends GBRecipeImportHbs(GBRecipeImportAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-recipe-import",
    tag: "div",
    window: { title: "GRAND-BAZAAR.RecipeFile.Window", icon: "fas fa-file-import", resizable: true },
    // Taller since 0.138.0, for the paste box.
    position: { width: 520, height: 560 },
    classes: ["grand-bazaar", "gb-dialog", "gb-recipe-import"],
    actions: { import: GBRecipeImport.#onImport, paste: GBRecipeImport.#onPaste }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/recipe-import.hbs" } };

  /** What the last import said, and what was pasted (kept across a render). */
  report = null;
  pasted = "";

  async _prepareContext() {
    return { report: this.report, pasted: this.pasted };
  }

  /** The paste box kept as typed, so the file Import button's redraw keeps it (review, 0.138.0). */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element?.querySelector?.('textarea[name="pasted"]')?.addEventListener("input", (event) => {
      this.pasted = event.currentTarget.value;
    });
  }

  /** A recipes file pasted in, an LLM's answer as it came (0.138.0). */
  static async #onPaste() {
    this.pasted = this.element?.querySelector?.('textarea[name="pasted"]')?.value ?? "";
    const report = await gbImportPastedRecipes(this.pasted);
    if (!report) { gbWarn("RecipeFile.NothingPasted"); return; }
    this.report = report;
    this.render();
  }

  static async #onImport(event, target) {
    const file = this.element?.querySelector?.('input[type="file"]')?.files?.[0];
    if (!file) { gbWarn("RecipeFile.NoFile"); return; }
    const got = await gbImportRecipeFile(await file.text(), file.name);
    this.report = gbRecipeFileReport(got, file.name);
    this.render();
  }
}

/**
 * Import a pasted recipes file under a name of the day, as a file is imported.
 * @param {string} text
 * @returns {Promise<{ok: boolean, lines: string[]}|null>} null when nothing was pasted
 */
async function gbImportPastedRecipes(text) {
  if (!String(text ?? "").trim()) return null;
  const file = gbTrimRecipeReply(text);
  // Named for what it holds: a second paste never replaces the first (review).
  const name = gbRecipeImportName("Pasted", file);
  return gbRecipeFileReport(await gbImportRecipeFile(file, name), name);
}

Object.assign(globalThis, { GBRecipeImport });

(globalThis.GB_RAN ??= new Set()).add("scripts/recipe-file-ui.js");
