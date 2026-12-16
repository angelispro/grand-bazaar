/**
 * grand-bazaar | settlement-ui.js
 *
 * Building a whole settlement, and writing down what was built.
 *
 * The orchestration is deliberately thin: it chooses trades and seeds, then
 * calls the same generation path a single shop uses. Anything clever here would
 * be a second implementation of shop-making that could drift from the first.
 */

const { ApplicationV2: GBTownAppV2, HandlebarsApplicationMixin: GBTownHbs } = foundry.applications.api;

/** The trades a settlement of each step has: SW5E's in an SW5E world (0.137.0). */
function gbSettlementPlans() {
  return gbIsSw5e() ? GB_SETTLEMENT_PLANS_SW5E : GB_SETTLEMENT_PLANS;
}

class GBSettlementDialog extends GBTownHbs(GBTownAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-settlement",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.Settlement", icon: "fas fa-city", resizable: true },
    position: { width: 620, height: 600 },
    form: { handler: GBSettlementDialog.#onSubmit, closeOnSubmit: true },
    classes: ["grand-bazaar", "gb-dialog"],
    actions: { rollName: GBSettlementDialog.#onRollName, pickImage: GBSettlementDialog.#onPickImage,
               // Its name and its trades before anything is built (VI, owner's pick A, 2026-11-26).
               sample: function () { return gbDrawTownSample(this); } }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/settlement.hbs" } };

  async _prepareContext() {
    const remembered = gbLastChoice("townWealth", "town");
    const wealth = this.wealth ?? (gbSettlementPlans()[remembered] ? remembered : "town");
    const plan = gbSettlementPlans()[wealth];

    return {
      name: this.rolledName ?? "",
      img: this.img ?? "",
      imgPreview: this.img || "icons/environment/settlement/house-farmland.webp",
      wealths: Object.entries(gbSettlementPlans()).map(([id, p]) => ({
        id, label: gbTierLabel(id),
        hint: gbT("Settlement.ShopRange", { from: p.shops[0], to: p.shops[1] }), selected: id === wealth
      })),
      level: this.level ?? gbDefaultLevel(),
      count: "",
      countHint: `${plan.shops[0]}-${plan.shops[1]} for a ${gbTierLabel(wealth).toLowerCase()}`,
      packs: gbPickablePacks().map(p => ({
        id: p.id, label: gbLabel("Pack", p.id, p.label), selected: p.id === gbRememberedPackId()
      })),
      seed: this.sample?.seed ?? ""
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    gbWireSample(this);
  }

  /** A picture for the town itself, shown at the head of its index journal. */
  static #onPickImage() {
    const field = this.element.querySelector("[name=img]");
    const preview = this.element.querySelector(".gb-art-preview");
    const picker = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
    new picker({
      type: "image", current: field?.value ?? "", displayMode: "tiles",
      callback: (path) => {
        this.img = path;
        if (field) field.value = path;
        // In place, not a re-render: a render would discard the other dials.
        if (preview) preview.src = path;
      }
    }).render(true);
  }

  static #onRollName(event, target) {
    const field = this.element.querySelector("[name=name]");
    if (!field) return;
    this.rolledName = gbSettlementName(gbActiveVocab(), gbMakeRng(`town:${Date.now()}:${Math.random()}`));
    field.value = this.rolledName;
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    await gbRememberChoices({ townWealth: data.wealth, pack: data.settingPack });
    await gbGenerateSettlement({
      name: String(data.name ?? "").trim() || null,
      wealth: data.wealth ?? "town",
      level: Math.max(1, Math.min(20, Number(data.level) || 5)),
      count: Number(data.count) || null,
      packId: data.settingPack,
      seed: String(data.seed ?? "").trim() || `${Date.now()}`,
      journal: !!data.journal,
      archive: !!data.archive,
      img: String(data.img ?? "").trim() || null
    });
  }
}

/**
 * Build a settlement.
 *
 * The catalogue is read once and handed to every shop, because building it is
 * by far the most expensive thing here and it does not change between shops.
 *
 * @param {object} args
 * @returns {Promise<Actor[]>}
 */
async function gbGenerateSettlement({
  name, wealth, level, count, packId, seed, journal = true, archive = false, img = null,
  // A region builds several settlements and wants them to share one set of
  // names, so a barony does not hand three towns the same blacksmith.
  taken = null, parentFolder = null, quiet = false
}) {
  const pack = gbAllPacks().find(p => p.id === packId) ?? gbActivePack();
  const vocab = gbActiveVocab(pack);
  const rng = gbMakeRng(`settlement:${seed}`);

  // Rerolled against the region's own set, so a barony cannot hold two places
  // called The Harbour. A settlement built on its own passes no set and keeps
  // the first name it draws.
  const townName = name ?? gbUnusedSettlementName(vocab, seed, taken?.places);
  const overrides = gbSetting("themeOverrides", {});
  const available = gbThemesOfKind(gbAllThemes(overrides), "shop").map(t => t.id);
  const trades = gbSettlementTrades(wealth, rng, { count, available, plans: gbSettlementPlans() });

  if (!trades.length) {
    gbError("Settlement.NoThemes");
    return [];
  }

  // Read once. Rebuilding this per shop turned a seven-shop town into seven
  // full compendium sweeps.
  const { entries: catalog, skippedPacks } = await gbBuildCatalog({ includeSpells: true, settingPack: pack });
  if (skippedPacks.length) gbWarn("Settlement.PacksUnreadable", { packs: skippedPacks.join(", ") });

  const folder = await gbSettlementFolder(townName, parentFolder);
  const made = [];
  const failed = [];

  // One town, one set of names. Vocabulary lists are small by design, so
  // without this a five-shop village routinely came out with three shops kept
  // by the same person and two named after them -- which reads as a bug in the
  // generator rather than as a coincidence.
  const shared = taken ?? { names: new Set(), keepers: new Set(), art: new Set() };

  for (const [index, themeId] of trades.entries()) {
    try {
      const actor = await gbBuildSettlementShop({
        themeId, index, townName, wealth, level, pack, vocab, catalog, skippedPacks, folder, seed, taken: shared
      });
      if (actor) made.push(actor);
      else failed.push(themeId);
    } catch (err) {
      console.error(`Angel's Emporium | ${townName}: ${themeId} failed:`, err);
      failed.push(themeId);
    }
  }

  if (!made.length) {
    gbError("Settlement.Failed", { town: townName });
    return [];
  }

  if (journal) await gbSettlementJournalEntry({ name: townName, wealth, level, actors: made, seed, img });
  if (archive) await gbArchiveShops(made, { folder: townName });

  // Two keys rather than a plural built by hand: a language that does not
  // pluralise with an "s" cannot be served by appending one.
  if (!quiet) {
    if (failed.length) gbInfoCount("Settlement.BuiltWithSkipped", made.length, { town: townName, skipped: failed.length });
    else gbInfoCount("Settlement.Built", made.length, { town: townName });
  }

  return made;
}

/**
 * One shop of the settlement, through the ordinary generation path.
 * @returns {Promise<Actor|null>}
 */
async function gbBuildSettlementShop({ themeId, index, townName, wealth, level, pack, vocab, catalog, skippedPacks, folder, seed, taken = null }) {
  const theme = gbApplyPack(gbResolveTheme(themeId, gbSetting("themeOverrides", {})), pack);
  if (!theme) return null;

  // Re-roll a shop whose name or keeper is already used in this town. Bounded,
  // and the last attempt is accepted whatever it says: a repeated name is a
  // blemish, and refusing to build the shop over one is worse.
  let dials = null;
  let plan = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const variant = attempt ? `${gbShopSeed(seed, themeId, index)}:${attempt}` : gbShopSeed(seed, themeId, index);
    dials = { level, wealth, seed: variant };
    plan = gbGenerateStock({ theme, dials, catalog, vocab, skippedPacks });
    if (!plan.entries.length) return null;
    if (!gbNameClashes(plan, taken)) break;
  }
  if (!plan?.entries.length) return null;

  if (taken) {
    taken.names.add(plan.name);
    if (plan.keeper?.name) taken.keepers.add(plan.keeper.name);
  }

  await gbShelfRarePart(plan, theme, dials);

  const hours = { enabled: false, open: { hour: 9, minute: 0 }, close: { hour: 18, minute: 0 }, closedWeekdays: [] };
  const restock = { mode: "manual", intervalDays: 0, lastRestockWorldTime: null };

  const { actor } = await gbCreateShopActor(plan, {
    dials, hours, restock, theme, settingPackId: pack.id,
    launders: !!theme.launders, pileKind: "merchant",
    takenArt: taken?.art ?? null
  });

  // Filed under the town, so a GM can find, move or delete the whole place.
  if (folder) await actor.update({ folder: folder.id, [`flags.${GB_ID}.shop.settlement`]: townName });
  return actor;
}

/**
 * An Actors folder named after the settlement.
 * @param {string} name
 * @returns {Promise<Folder|null>}
 */
async function gbSettlementFolder(name, parent = null) {
  const parentId = parent?.id ?? null;
  const existing = game.folders.find(f =>
    f.type === "Actor" && f.name === name && (f.folder?.id ?? null) === parentId);
  if (existing) return existing;
  try {
    return await Folder.implementation.create({ name, type: "Actor", folder: parentId });
  } catch (err) {
    // Cosmetic. A settlement with its shops loose in the directory still works.
    console.warn("Angel's Emporium | could not create the settlement folder:", err);
    return null;
  }
}

/**
 * Write down what is here, so the GM has something to read at the table.
 * @param {object} args
 * @returns {Promise<JournalEntry|null>}
 */
async function gbSettlementJournalEntry({ name, wealth, level, actors, seed, img = null }) {
  const shops = actors.map(actor => {
    const shop = gbShopData(actor) ?? {};
    const theme = gbResolveTheme(shop.themeId, gbSetting("themeOverrides", {}));
    return {
      name: actor.name,
      theme: theme?.label ?? shop.themeId,
      keeper: shop.keeper?.name ?? null,
      wants: (shop.wants ?? []).map(w => w.name),
      // The premises only: the keeper is already named on the line above.
      description: gbStripKeeperBlock(
        foundry.utils.getProperty(actor, `flags.${GB_IP}.data.description`) ?? "")
    };
  });

  try {
    return await JournalEntry.implementation.create({
      name,
      pages: [{
        name: "The Shops",
        type: "text",
        text: { content: gbPlaceArtHtml(img) + gbSettlementJournal({ name, wealth, level, shops, tierLabel: gbTierLabel(wealth) }), format: 1 }
      }],
      flags: { [GB_ID]: { settlement: { seed, wealth, level } } }
    });
  } catch (err) {
    console.error("Angel's Emporium | could not write the settlement journal:", err);
    gbWarn("Settlement.JournalFailed", { town: name });
    return null;
  }
}

Object.assign(globalThis, { GBSettlementDialog });

(globalThis.GB_RAN ??= new Set()).add("scripts/settlement-ui.js");
