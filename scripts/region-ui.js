/**
 * grand-bazaar | region-ui.js
 *
 * A region, built one settlement at a time.
 *
 * This is a thin orchestrator on purpose. Every place it makes goes through
 * gbGenerateSettlement, which goes through the ordinary shop generator, so a
 * shop in a region is exactly a shop: same keeper, same wants, same hours, same
 * art. What this adds is the arrangement above them, and the two things that
 * only make sense at this scale: one folder tree, and one index to read.
 *
 * It also carries the name and keeper sets across the whole region. Vocabulary
 * lists are small, and a barony whose eight towns share three blacksmiths reads
 * as a bug in the generator rather than as a coincidence.
 */

const { ApplicationV2: GBRegionAppV2, HandlebarsApplicationMixin: GBRegionHbs } = foundry.applications.api;

/** The example that ships with the module, built from a fixed seed. */
const GB_EXAMPLE_REGION = Object.freeze({
  name: "The Hollow Vale",
  scale: "barony",
  packId: "barovia",
  level: 5,
  seed: "grand-bazaar-example"
});

class GBRegionDialog extends GBRegionHbs(GBRegionAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-region",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.Region", icon: "fas fa-map", resizable: true },
    position: { width: 620, height: 640 },
    form: { handler: GBRegionDialog.#onSubmit, closeOnSubmit: true },
    classes: ["grand-bazaar", "gb-dialog", "gb-region"],
    actions: { rollName: GBRegionDialog.#onRollName, example: GBRegionDialog.#onExample,
               pickImage: GBRegionDialog.#onPickImage }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/region.hbs" } };

  constructor(options = {}) {
    super(options);
    this.rolledName = options.name ?? "";
    this.scale = options.scale ?? "barony";
    this.img = options.img ?? "";
  }

  async _prepareContext() {
    const [low, high] = gbRegionRange(this.scale);

    return {
      name: this.rolledName,
      scales: Object.entries(GB_REGION_SCALES).map(([id, shape]) => ({
        id,
        label: gbLabel("Scale", id, shape.label),
        hint: gbLabel("ScaleHint", id, shape.hint),
        selected: id === this.scale
      })),
      packs: gbPickablePacks().map(p => ({
        id: p.id, label: gbLabel("Pack", p.id, p.label), selected: p.id === gbRememberedPackId()
      })),
      level: gbDefaultLevel(),
      countHint: gbT("Region.Range", { from: low, to: high }),
      img: this.img ?? "",
      imgPreview: this.img || "icons/environment/settlement/house-manor.webp",
      exampleName: GB_EXAMPLE_REGION.name
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // Re-costing the quoted range needs the scale, and a select never fires a
    // click for a keyboard user.
    this.element.querySelector("[name=scale]")?.addEventListener("change", (event) => {
      this.scale = event.currentTarget.value;
      this.render();
    });
  }

  /** A picture for the region itself, shown at the head of its index journal. */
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

  static #onRollName() {
    const pack = gbActivePack();
    this.rolledName = gbSettlementName(gbActiveVocab(pack), gbMakeRng(foundry.utils.randomID()));
    this.render();
  }

  /** Build the one that ships with the module. */
  static async #onExample() {
    await this.close();
    await gbBuildRegion({ ...GB_EXAMPLE_REGION, journal: true });
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    await gbRememberChoices({ pack: data.settingPack });
    await gbBuildRegion({
      name: String(data.name ?? "").trim() || null,
      scale: data.scale,
      packId: data.settingPack,
      level: Number(data.level) || 5,
      seed: String(data.seed ?? "").trim() || foundry.utils.randomID(),
      img: String(data.img ?? "").trim() || null,
      journal: !!data.journal
    });
  }
}

/**
 * Build a whole region.
 *
 * Largest place first, so a run that fails halfway has still made the city.
 *
 * @param {object} args
 * @returns {Promise<{name: string, places: Array}>}
 */
async function gbBuildRegion({ name, scale = "barony", packId, level = 5, seed, journal = true, img = null }) {
  const pack = gbAllPacks().find(p => p.id === packId) ?? gbActivePack();
  const vocab = gbActiveVocab(pack);
  const rng = gbMakeRng(`region:${seed}`);

  const regionName = name ?? gbSettlementName(vocab, rng);
  const plan = gbRegionPlan({ scale, rng });

  const folder = await gbRegionFolder(regionName);
  // One set for the whole region, not one per town.
  const taken = { names: new Set(), keepers: new Set(), art: new Set(), places: new Set() };
  const places = [];

  gbInfoCount("Region.Building", plan.length, { region: regionName });

  for (const [index, place] of plan.entries()) {
    const made = await gbGenerateSettlement({
      name: null,
      wealth: place.size,
      level,
      count: null,
      packId: pack.id,
      seed: gbRegionSeed(seed, index),
      journal,
      archive: false,
      taken,
      parentFolder: folder,
      // The region reports once at the end; eight towns each announcing
      // themselves is not a report, it is a wall.
      quiet: true
    });

    if (made.length) {
      places.push({ name: gbShopData(made[0])?.settlement ?? made[0].folder?.name ?? "", size: place.size, seat: place.seat, shops: made });
    }
  }

  if (!places.length) {
    gbError("Region.Failed", { region: regionName });
    return { name: regionName, places: [] };
  }

  if (journal) await gbRegionJournal({ name: regionName, scale, places, img });

  gbInfo("Region.Built", {
    region: regionName,
    places: places.length,
    shops: places.reduce((n, p) => n + p.shops.length, 0)
  });

  return { name: regionName, places };
}

/**
 * The folder every settlement in this region is filed under.
 * @param {string} name
 * @returns {Promise<Folder|null>}
 */
async function gbRegionFolder(name) {
  const existing = game.folders.find(f => f.type === "Actor" && f.name === name && !f.folder);
  if (existing) return existing;

  try {
    return await Folder.implementation.create({ name, type: "Actor", folder: null });
  } catch (err) {
    // Cosmetic. A region whose shops sit loose in the directory still plays.
    console.warn("Angel's Emporium | could not create the region folder:", err);
    return null;
  }
}

/**
 * The index: every place, what size it is, and what its shops are after.
 *
 * The per-settlement journals already say what is in each town. This is the
 * page above them, which is the one a GM actually reads when the party asks
 * where to go next.
 *
 * @param {object} args
 * @returns {Promise<JournalEntry|null>}
 */
async function gbRegionJournal({ name, scale, places, img = null }) {
  const rows = places.map(place => {
    const wants = new Set();
    for (const shop of place.shops) {
      for (const want of gbShopData(shop)?.wants ?? []) wants.add(want.name);
    }
    return {
      name: place.shops[0]?.folder?.name ?? place.name,
      size: gbLabel("Tier", place.size, place.size),
      seat: place.seat,
      shops: place.shops.map(s => s.name),
      wants: [...wants]
    };
  });

  const body = rows.map(row => `
    <h3>${row.name}${row.seat ? ` ${gbT("Region.Seat")}` : ""}</h3>
    <p>${gbCount("Region.PlaceLine", row.shops.length, { size: row.size })}</p>
    <ul>${row.shops.map(s => `<li>${s}</li>`).join("")}</ul>
    ${row.wants.length ? `<p>${gbT("Region.Wants", { wants: row.wants.join(", ") })}</p>` : ""}`).join("");

  try {
    return await JournalEntry.implementation.create({
      name,
      pages: [{
        name: gbT("Region.IndexPage"),
        type: "text",
        text: { content: `${gbPlaceArtHtml(img)}<p>${gbCount("Region.Intro", rows.length, { scale: gbLabel("Scale", scale, scale) })}</p>${body}`, format: 1 }
      }],
      flags: { [GB_ID]: { region: { scale, places: rows.length } } }
    });
  } catch (err) {
    console.error("Angel's Emporium | could not write the region journal:", err);
    gbWarn("Region.JournalFailed", { region: name });
    return null;
  }
}

Object.assign(globalThis, { GB_EXAMPLE_REGION, GBRegionDialog });

(globalThis.GB_RAN ??= new Set()).add("scripts/region-ui.js");
