/**
 * grand-bazaar | material-ui.js
 *
 * The impure half of campaign materials: resolving a base document so a variant
 * can be made real.
 *
 * The parsing and the transform live in material-parse.js and are tested there.
 * This does the one thing that needs Foundry: load the base item.
 */

/**
 * Which base each variant is made from, recorded when the catalogue builds it.
 *
 * A variant's uuid cannot carry its base's, because a uuid is full of dots and
 * parsing one back out would break the first time a pack id changed. Rebuilding
 * the mapping on demand was the other option and is worse: it would need the
 * catalogue, which is the thing that contains the variants.
 *
 * Cleared whenever the catalogue is, so a material the GM has edited cannot
 * leave a variant pointing at the base it used to be made from.
 */
const GB_MATERIAL_BASES = new Map();

/**
 * Record how a variant is to be built.
 * @param {string} uuid
 * @param {{material: string, baseUuid: string}} row
 */
function gbRememberMaterialBase(uuid, row) {
  if (uuid && row?.baseUuid) GB_MATERIAL_BASES.set(uuid, row);
}

/** Forget every mapping. Called with the catalogue cache. */
function gbForgetMaterialBases() {
  GB_MATERIAL_BASES.clear();
}

/**
 * Build a material variant by resolving its base and transforming it.
 *
 * @param {string} uuid  a grand-bazaar.item.material.<material>.<base> uuid
 * @returns {Promise<object|null>} item data, or null when it cannot be built
 */
async function gbBuildMaterialVariant(uuid) {
  let row = GB_MATERIAL_BASES.get(uuid);

  // A commission is applied days later, very possibly after a reload, and the
  // mapping only exists once a catalogue has been built in this session.
  // Building one repopulates it, so an empty map is a reason to look rather
  // than a reason to fail: without this a job would come back "that item is no
  // longer in your compendiums" purely because nobody had opened a shop yet.
  if (!row) {
    try {
      await gbBuildCatalog({ includeSpells: false });
      row = GB_MATERIAL_BASES.get(uuid);
    } catch (err) {
      console.warn("Angel's Emporium | could not rebuild the material mapping:", err);
    }
  }
  if (!row) return null;

  const material = (gbSetting("materials", {}) ?? {})[row.material];
  if (!material) return null;

  try {
    const base = await fromUuid(row.baseUuid);
    if (!base) return null;
    return gbApplyMaterialToItem(material, base.toObject());
  } catch (err) {
    console.warn(`Angel's Emporium | could not build ${uuid} from ${row.baseUuid}:`, err);
    return null;
  }
}

/**
 * The catalogue as plain rows, for checking which bases exist here.
 *
 * Its own function so the review panel stays out of the catalogue's arguments,
 * and so a failure to build one leaves the panel working rather than blank.
 *
 * @returns {Promise<object[]>}
 */
async function gbMaterialCatalogRows() {
  try {
    const { entries } = await gbBuildCatalog({ includeSpells: false });
    return entries;
  } catch (err) {
    console.warn("Angel's Emporium | could not read the catalogue to check material bases:", err);
    return [];
  }
}

Object.assign(globalThis, { GB_MATERIAL_BASES });

const { ApplicationV2: GBMatAppV2, HandlebarsApplicationMixin: GBMatHbs } = foundry.applications.api;

/** The example, so a GM can see the shape before writing their own. */
const GB_MATERIAL_EXAMPLE =
`Ironwood. Heartwood cut from the Ironwood Grove, harder than steel and lighter
than oak. Costs four times the base item. Applies to longswords, greatswords,
spears and shields. Counts as magical. Uncommon. Grants resistance to fire.`;

/**
 * Describe a material, see what was understood, then add it.
 *
 * The same contract as the shop describer: nothing is written until the GM has
 * looked at it. Reading prose is guesswork, and a material quietly mispriced or
 * given the wrong resistance is worse than one that failed loudly.
 */
class GBMaterialDialog extends GBMatHbs(GBMatAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-materials",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Material.Window", icon: "fas fa-gem", resizable: true },
    position: { width: 640, height: 720 },
    classes: ["grand-bazaar", "gb-dialog", "gb-materials"],
    actions: {
      read: GBMaterialDialog.#onRead,
      example: GBMaterialDialog.#onExample,
      add: GBMaterialDialog.#onAdd,
      forget: GBMaterialDialog.#onForget
    }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/materials.hbs" } };

  constructor(options = {}) {
    super(options);
    this.text = "";
    this.read = null;
  }

  async _prepareContext() {
    const declared = gbSetting("materials", {}) ?? {};

    return {
      text: this.text,
      read: this.read ? gbMaterialReadContext(this.read, await gbMaterialCatalogRows()) : null,
      canAdd: !!(this.read?.id && this.read?.multiplier && this.read?.bases?.length),
      rarities: ["", "common", "uncommon", "rare", "veryRare", "legendary"].map(id => ({
        id,
        label: id ? gbLabel("Tier", id, id) : gbT("Material.RarityNone"),
        selected: id === (this.read?.rarity ?? "")
      })),
      materials: Object.entries(declared).map(([id, m]) => ({
        id,
        label: m.label ?? id,
        summary: gbCount("Material.Summary", (m.bases ?? []).length, {
          multiplier: m.multiplier ?? "?",
          rarity: m.rarity ? gbLabel("Tier", m.rarity, m.rarity) : gbT("Material.RarityNone")
        })
      }))
    };
  }

  /** Keep what the GM typed, so a re-render never loses it. */
  #capture() {
    const el = this.element;
    this.text = el.querySelector("[name=text]")?.value ?? this.text;
    if (!this.read) return;

    // The read panel is editable; the GM's corrections win over the parse.
    const num = Number(el.querySelector("[name=multiplier]")?.value);
    this.read = {
      ...this.read,
      label: el.querySelector("[name=label]")?.value?.trim() || this.read.label,
      multiplier: Number.isFinite(num) && num > 0 ? num : this.read.multiplier,
      rarity: el.querySelector("[name=rarity]")?.value || null,
      bases: (el.querySelector("[name=bases]")?.value ?? "")
        .split(",").map(s => s.trim()).filter(Boolean)
    };
    this.read.id = gbMaterialId(this.read.label);
  }

  static #onRead() {
    this.#capture();
    this.read = gbParseMaterial(this.text);
    this.render();
  }

  static #onExample() {
    this.text = GB_MATERIAL_EXAMPLE;
    this.read = gbParseMaterial(this.text);
    this.render();
  }

  static async #onAdd() {
    this.#capture();
    if (!this.read?.id) return gbWarn("Material.Nameless");
    if (!this.read.multiplier) return gbWarn("Material.Unpriced");
    if (!this.read.bases?.length) return gbWarn("Material.NoBases");

    const declared = foundry.utils.duplicate(gbSetting("materials", {}) ?? {});
    declared[this.read.id] = this.read;
    await game.settings.set(GB_ID, "materials", declared);

    gbInfoCount("Material.Added", this.read.bases.length, { label: this.read.label });
    this.read = null;
    this.text = "";
    this.render();
  }

  static async #onForget(event, target) {
    const id = target?.dataset?.material;
    const declared = foundry.utils.duplicate(gbSetting("materials", {}) ?? {});
    if (!(id in declared)) return;

    delete declared[id];
    await game.settings.set(GB_ID, "materials", declared);
    gbInfo("Material.Forgotten", { label: id });
    this.render();
  }
}

/**
 * What the read panel shows: the parse, phrased for a GM rather than a schema.
 * @param {object} material
 * @returns {object}
 */
function gbMaterialReadContext(material, catalog = []) {
  const bases = gbMaterialBaseCheck(material.bases ?? [], catalog);
  const effect = material.effect
    ? gbT("Material.EffectLine", {
      kind: GB_MATERIAL_EFFECTS[material.effect.type]?.label ?? material.effect.type,
      value: material.effect.value
    })
    : "";

  return {
    ...material,
    basesText: (material.bases ?? []).join(", "),
    basesFound: bases.found.length,
    basesNamed: (material.bases ?? []).length,
    basesMissing: bases.missing,
    basesMissingText: bases.missing.join(", "),
    propertiesText: (material.properties ?? []).join(", "),
    unbuiltText: (material.unbuilt ?? []).join(", "),
    effectText: effect,
    anyMechanics: !!(material.properties?.length || material.effect)
  };
}

/** The Settings-menu shim, in the shape registerMenu expects. */
class GBMaterialMenu extends foundry.applications.api.ApplicationV2 {
  constructor(...args) {
    super(...args);
    new GBMaterialDialog().render(true);
    this.close();
  }
}

Object.assign(globalThis, { GB_MATERIAL_EXAMPLE, GBMaterialDialog, GBMaterialMenu });

(globalThis.GB_RAN ??= new Set()).add("scripts/material-ui.js");
