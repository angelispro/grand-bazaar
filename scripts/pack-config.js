/**
 * grand-bazaar | pack-config.js
 *
 * Choose extra compendiums to stock from.
 *
 * The screen leads with a readiness readout per pack, because whether a pack
 * tiers correctly is a property of its DATA, not of the module. Tier comes from
 * rarity, so a pack that rates its items works immediately and one that does not
 * would put everything in tier 1. Measured across a real install, the packs a GM
 * actually wants to add rate them properly -- Weapons of Legend and Weapons of
 * Lore are 100% rated -- so the common case needs nothing but a tick. The rarity
 * floor is for the ones that are not.
 */

const { ApplicationV2: GBPkAppV2, HandlebarsApplicationMixin: GBPkHbs } = foundry.applications.api;

/** Item subtypes a shop could conceivably stock; the rest is class and monster junk. */
const GB_STOCKABLE_TYPES = ["weapon", "equipment", "consumable", "tool", "loot", "container"];

/**
 * Survey every Item compendium: how much of it is stockable, and how much of
 * that carries the rarity a tier is derived from.
 *
 * Indexes only, so this is cheap enough to run when the screen opens.
 *
 * @returns {Promise<Array<object>>}
 */
async function gbSurveyPacks() {
  const rows = [];

  for (const pack of game.packs) {
    if (pack.metadata.type !== "Item") continue;
    if (!pack.visible) continue;

    let index;
    try {
      index = await pack.getIndex({ fields: ["system.price.value", "system.rarity"] });
    } catch (err) {
      console.warn(`Angel's Emporium | could not index ${pack.collection}:`, err);
      continue;
    }

    const items = [...index].filter(i => GB_STOCKABLE_TYPES.includes(i.type));
    if (!items.length) continue;

    const rated = items.filter(i => !gbIsUnrated(i.system?.rarity)).length;
    const priced = items.filter(i => Number(i.system?.price?.value) > 0).length;

    rows.push({
      id: pack.collection,
      label: pack.metadata.label,
      packageName: pack.metadata.packageName ?? "",
      count: items.length,
      ratedPct: Math.round(rated / items.length * 100),
      pricedPct: Math.round(priced / items.length * 100)
    });
  }

  rows.sort((a, b) => a.label.localeCompare(b.label));
  return rows;
}

/**
 * Survey the world's own Item folders.
 *
 * No indexing: world items are already in memory. That convenience is also the
 * warning, since every client loads them at login, which a compendium avoids.
 *
 * @returns {Array<object>}
 */
function gbSurveyWorldFolders() {
  const rows = [];

  for (const folder of game.folders ?? []) {
    if (folder.type !== "Item") continue;

    const items = gbWorldItemsInFolder(folder).filter(i => GB_STOCKABLE_TYPES.includes(i.type));
    if (!items.length) continue;

    const rated = items.filter(i => !gbIsUnrated(i.system?.rarity)).length;
    const priced = items.filter(i => Number(i.system?.price?.value) > 0).length;

    rows.push({
      id: folder.id,
      label: folder.name,
      depth: folder.ancestors?.length ?? 0,
      count: items.length,
      ratedPct: Math.round(rated / items.length * 100),
      pricedPct: Math.round(priced / items.length * 100)
    });
  }

  rows.sort((a, b) => a.label.localeCompare(b.label));
  return rows;
}

/**
 * A one-line verdict on whether a pack will tier sensibly.
 * @param {number} ratedPct
 * @returns {{key: string, text: string}}
 */
function gbPackVerdict(ratedPct) {
  // `tone` is which of the module's three status colours this is drawn in.
  if (ratedPct >= 90) return { key: "good", tone: "ok", text: "Tiers correctly" };
  if (ratedPct >= 40) return { key: "mixed", tone: "warn", text: "Partly rated; unrated items need a floor" };
  return { key: "poor", tone: "bad", text: "Unrated; without a floor everything lands in tier 1" };
}

class GBPackConfig extends GBPkHbs(GBPkAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-pack-config",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.ExtraSources", icon: "fas fa-book-atlas", resizable: true },
    position: { width: 840, height: 700 },
    form: { handler: GBPackConfig.#onSubmit, closeOnSubmit: true },
    classes: ["grand-bazaar", "gb-pack-config"]
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/pack-config.hbs" } };

  async _prepareContext() {
    const chosen = gbSetting("extraPacks", {}) ?? {};
    const ruleset = gbCurrentRuleset();
    const already = new Set(gbPackIdsForRuleset(ruleset, gbPackOverride(), null).items);

    const chosenFolders = gbSetting("extraFolders", {}) ?? {};
    const surveyed = await gbSurveyPacks();
    const rarities = GB_RARITIES.map(r => ({ key: r, label: r === "veryRare" ? "Very Rare" : r[0].toUpperCase() + r.slice(1) }));
    const floorOptions = (current) => rarities.map(r => ({ ...r, selected: current === r.key }));

    return {
      ruleset,
      packs: surveyed.map(p => {
        const verdict = gbPackVerdict(p.ratedPct);
        const picked = gbPackFolders(p.id, chosen);
        const pack = game.packs.get(p.id);
        const packFolders = (pack?.folders?.contents ?? [])
          .map(f => ({ id: f.id, name: f.name, selected: picked.includes(f.id) }))
          .sort((a, b) => a.name.localeCompare(b.name));

        return {
          ...p,
          verdictKey: verdict.key,
          verdictTone: verdict.tone,
          verdictText: verdict.text,
          alreadyIncluded: already.has(p.id),
          enabled: !!chosen[p.id]?.enabled,
          rarities: floorOptions(chosen[p.id]?.rarityFloor),
          folders: packFolders,
          hasFolders: packFolders.length > 0,
          narrowed: picked.length
        };
      }),
      worldFolders: gbSurveyWorldFolders().map(f => {
        const verdict = gbPackVerdict(f.ratedPct);
        return {
          ...f,
          verdictKey: verdict.key,
          verdictTone: verdict.tone,
          verdictText: verdict.text,
          enabled: !!chosenFolders[f.id]?.enabled,
          rarities: floorOptions(chosenFolders[f.id]?.rarityFloor)
        };
      })
    };
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    const floorOf = (raw) => {
      const floor = String(raw ?? "");
      return GB_RARITIES.includes(floor) ? floor : "";
    };
    /** A multi-select yields a string when one option is chosen and an array when several. */
    const listOf = (raw) => (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(Boolean);

    const packs = {};
    const folders = {};

    for (const [key, value] of Object.entries(data)) {
      if (key.startsWith("enabled.") && value) {
        const packId = key.slice("enabled.".length);
        packs[packId] = {
          enabled: true,
          rarityFloor: floorOf(data[`floor.${packId}`]),
          folders: listOf(data[`folders.${packId}`])
        };
      } else if (key.startsWith("folderEnabled.") && value) {
        const folderId = key.slice("folderEnabled.".length);
        folders[folderId] = { enabled: true, rarityFloor: floorOf(data[`folderFloor.${folderId}`]) };
      }
    }

    await game.settings.set(GB_ID, "extraPacks", packs);
    await game.settings.set(GB_ID, "extraFolders", folders);
    gbInvalidateCatalog();

    const parts = [];
    if (Object.keys(packs).length) parts.push(`${Object.keys(packs).length} compendium(s)`);
    if (Object.keys(folders).length) parts.push(`${Object.keys(folders).length} world folder(s)`);
    if (parts.length) gbInfo("Packs.AlsoStocking", { packs: parts.join(" and ") });
    else gbInfo("Packs.RulesetOnly");
  }
}

Object.assign(globalThis, { GBPackConfig, GB_STOCKABLE_TYPES });

(globalThis.GB_RAN ??= new Set()).add("scripts/pack-config.js");
