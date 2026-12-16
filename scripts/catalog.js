/**
 * grand-bazaar | catalog.js
 *
 * Reads the installed compendiums into a flat, cheap list the generator can
 * filter without loading a single document.
 *
 * Two decisions worth knowing:
 *
 * 1. Pack selection is ours, not dnd5e's. The system ships CompendiumBrowser.fetch,
 *    which does nearly this, but it gates packs on a world-level "sources" setting.
 *    That makes the 2014/2024 split and the per-shop override impossible to express,
 *    so this owns pack selection and reuses only dnd5e.Filter.performCheck.
 *
 * 2. Indexes only. getIndex({fields}) pulls price, rarity and subtype without
 *    instantiating documents. A city shop filters ~4000 rows; loading those as
 *    documents would freeze the dialog for seconds.
 */

/**
 * Packs with no edition twin, read under both rulesets.
 *
 * Trade goods are raw stock rather than statted gear, so there is nothing to
 * duplicate. dnd5e ships no 2024 replacement and equipment24 carries none of
 * it: measured in the rig, 0 of its 635 rows are trade goods and it has no
 * Iron, Silver or Platinum at all. Left out, a modern world has nothing a
 * workshop could plausibly ask a player to bring.
 */
const GB_SHARED_PACKS = ["dnd5e.tradegoods"];

/**
 * Source packs per ruleset. The two sets are disjoint apart from GB_SHARED_PACKS:
 * indexing both editions would give every world two Longswords.
 */
const GB_PACKS_BY_RULESET = {
  legacy: {
    items: ["dnd5e.items", ...GB_SHARED_PACKS, "chris-premades.CPRItems",
            "chris-premades.CPRMiscellaneousItems", "chris-premades.CPRThirdPartyItems"],
    spells: ["dnd5e.spells", "chris-premades.CPRSpells", "chris-premades.CPRThirdPartySpells"]
  },
  modern: {
    items: ["dnd5e.equipment24", ...GB_SHARED_PACKS, "chris-premades.CPRItems2024",
            "chris-premades.CPRThirdPartyItems2024"],
    spells: ["dnd5e.spells24", "chris-premades.CPRSpells2024", "chris-premades.CPRThirdPartySpells2024"]
  },
  // An SW5E world's shelves (0.137.0), whichever edition dnd5e is set to:
  // sw5e-module's gear, enhanced items and the Mandalorian armory. No spells,
  // as a shop sells no scrolls there.
  sw5e: {
    items: ["sw5e-module.equipment", "sw5e-module.enhanceditems", "sw5e-module.mandaloriancodexitems"],
    spells: []
  }
};

/** Index fields worth the bandwidth. Everything the generator scores on. */
const GB_INDEX_FIELDS = [
  "system.price.value", "system.price.denomination", "system.rarity",
  "system.type.value", "system.type.baseItem", "system.level", "img",
  // Read so a commission can say what a thing will cost in attunement as well
  // as in gold, before the gold changes hands.
  "system.attunement",
  // Read only when the rarity or price fields are silent. Measured at ~15ms for
  // 143 items, so indexing them costs little and saves loading documents.
  "system.description.value"
];

/** gp per unit. Same table as the parser uses, for the same reason. */
const GB_DENOMINATION_IN_GP = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10, gc: 1 };

/**
 * The coin a price is written in: SW5E's credit, gc, in an SW5E world, else
 * gold (0.137.0). Every amount inside the module stays gp-equivalent, 1 cr =
 * 1 gp, so only the key changes.
 * @returns {"gc"|"gp"}
 */
function gbCoinKey() {
  return gbCatalogSw5e() ? "gc" : "gp";
}

/**
 * gbIsSw5e, asked from a file that is also loaded on its own, without the
 * settings it lives beside (the catalogue's tests do): no settings, no SW5E.
 * @returns {boolean}
 */
function gbCatalogSw5e() {
  return typeof gbIsSw5e === "function" && gbIsSw5e();
}

/** Cache, keyed by the resolved pack set. Never persisted. */
let gbCatalogCache = { key: null, value: null };

/**
 * Resolve which packs to read.
 * @param {string} rulesVersion  "legacy" | "modern"
 * @param {{items: string[], spells: string[]}|null} override
 * @returns {{items: string[], spells: string[]}}
 */
function gbPackIdsForRuleset(rulesVersion, override, extras) {
  const base = override?.items?.length
    ? { items: [...override.items], spells: [...(override.spells ?? [])] }
    : (() => {
        const set = gbCatalogSw5e() ? GB_PACKS_BY_RULESET.sw5e
          : GB_PACKS_BY_RULESET[rulesVersion] ?? GB_PACKS_BY_RULESET.modern;
        return { items: gbCprPackIds(set.items), spells: gbCprPackIds(set.spells) };
      })();

  // Extras are ADDED to whatever the ruleset chose, not substituted for it: the
  // ordinary want is "Weapons of Legend as well as the SRD", not instead of it.
  // The advanced JSON override remains the way to replace the list outright.
  for (const packId of gbEnabledExtraPackIds(extras)) {
    if (!base.items.includes(packId)) base.items.push(packId);
  }

  return base;
}

/**
 * CPR 1's pack ids as CPR 2 (Foundry 14) names them. CPR 2 folded its packs
 * into per-edition Equipment, Spells and Misc ones; a CPR 1 pack with no
 * twin there (third-party items, miscellaneous items) is left out, so a
 * shop does not warn about packs that no longer exist.
 */
const GB_CPR2_PACK_IDS = {
  "chris-premades.CPRItems": "chris-premades.CPREquipment2014",
  "chris-premades.CPRSpells": "chris-premades.CPRSpells2014",
  "chris-premades.CPRItems2024": "chris-premades.CPREquipment2024",
  "chris-premades.CPRSpells2024": "chris-premades.CPRSpells2024",
  "chris-premades.CPRMiscellaneousItems": null,
  "chris-premades.CPRThirdPartyItems": null,
  "chris-premades.CPRThirdPartySpells": null,
  "chris-premades.CPRThirdPartyItems2024": null,
  "chris-premades.CPRThirdPartySpells2024": null
};

/**
 * The ruleset's pack list with CPR's packs under the names the installed CPR
 * uses: unchanged with CPR 1 (or no CPR), CPR 2's names when its Equipment
 * pack is there.
 * @param {string[]} ids
 * @returns {string[]}
 */
function gbCprPackIds(ids) {
  if (!globalThis.game?.packs?.get?.("chris-premades.CPREquipment2014")) return [...ids];
  return ids.map(id => (id in GB_CPR2_PACK_IDS ? GB_CPR2_PACK_IDS[id] : id)).filter(Boolean);
}

/**
 * The pack ids a GM has ticked, in a stable order.
 * @param {Object<string, {enabled: boolean, rarityFloor: string}>} [extras]
 * @returns {string[]}
 */
function gbEnabledExtraPackIds(extras) {
  return Object.entries(extras ?? {})
    .filter(([, cfg]) => cfg?.enabled)
    .map(([packId]) => packId)
    .sort();
}

/**
 * Whether an index row passes a pack's folder narrowing.
 *
 * Pure, and empty means "no narrowing" rather than "nothing": a pack ticked
 * without choosing folders should contribute all of itself.
 *
 * @param {object} row  a compendium index row
 * @param {string[]|Set<string>} [allowed]  folder ids, already expanded to include descendants
 * @returns {boolean}
 */
function gbFolderAllows(row, allowed) {
  const set = allowed instanceof Set ? allowed : new Set(allowed ?? []);
  if (!set.size) return true;
  return set.has(row?.folder ?? null);
}

/**
 * The folder ids a GM chose to narrow a pack to.
 * @param {string} packId
 * @param {object} [extras]
 * @returns {string[]}
 */
function gbPackFolders(packId, extras) {
  const folders = extras?.[packId]?.folders;
  return Array.isArray(folders) ? folders.filter(Boolean) : [];
}

/**
 * The rarity floor a GM set for a pack, if any.
 * @param {string} packId
 * @param {object} [extras]
 * @returns {string} "" when none
 */
function gbPackRarityFloor(packId, extras) {
  const floor = extras?.[packId]?.rarityFloor;
  return GB_RARITIES.includes(floor) ? floor : "";
}

/**
 * Normalise a written price to gp.
 * @param {{value: number, denomination: string}|undefined} price
 * @returns {number}
 */
function gbPriceToGp(price) {
  if (!price) return 0;
  const value = Number(price.value) || 0;
  const rate = GB_DENOMINATION_IN_GP[String(price.denomination ?? "gp").toLowerCase()] ?? 1;
  return Math.round(value * rate * 1000) / 1000;
}

/**
 * Fold dnd5e's rarity spellings to the keys the curves use.
 * The system writes "" for mundane gear and both "very rare" and "veryRare"
 * appear in the wild depending on pack vintage.
 * @param {string|undefined} rarity
 * @returns {string}
 */
function gbIsUnrated(rarity) {
  // dnd5e writes "" for mundane gear, and a pack that simply never filled the
  // field looks identical. Both are "the source did not say", which is what a
  // floor is for; an explicit "common" is a statement and is left alone.
  return rarity === undefined || rarity === null || String(rarity).trim() === "";
}

/** The top of each rarity's price band, as the DMG gives them (GB_RARITY_FALLBACK_GP). */
const GB_RARITY_BAND_TOP_GP = Object.freeze({ common: 100, uncommon: 500, rare: 5000, veryRare: 50000 });

/**
 * A rarity its price can be believed for (owner, 2026-10-31): an item priced
 * more than ten times the top of its rated band counts as the band its price
 * is in. Found live: Chris's Premades calls All-Purpose Tool, +3 uncommon at
 * 20,000 gp, so a village offered it. Adamantine Plate at 4,500 gp, uncommon
 * in dnd5e's own pack, stays uncommon. Never lowered. Pure.
 *
 * @param {string} rarity  a normalised rarity
 * @param {number} priceGp
 * @returns {string}
 */
function gbRarityByPrice(rarity, priceGp) {
  const top = GB_RARITY_BAND_TOP_GP[rarity];
  const price = Number(priceGp) || 0;
  if (!top || !(price > top * 10)) return rarity;
  return Object.entries(GB_RARITY_BAND_TOP_GP).find(([, most]) => price <= most)?.[0] ?? "legendary";
}

function gbNormalizeRarity(rarity) {
  const r = String(rarity ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (!r) return "common";
  const map = {
    common: "common", uncommon: "uncommon", rare: "rare",
    veryrare: "veryRare", legendary: "legendary", artifact: "legendary",
    // SW5E's own words for the same tiers, as sw5e-module maps them (0.137.0).
    standard: "common", premium: "uncommon", prototype: "rare", advanced: "veryRare"
  };
  return map[r] ?? "common";
}

/**
 * An item's price, falling back to its rarity band when the compendium is silent.
 *
 * 96 magic items in the 2014 packs carry no price. Left at zero they were
 * dropped by every theme's minimum-price filter, so a large slice of the legacy
 * magic catalogue was silently unavailable. Mundane gear is left alone: a free
 * torch is a data quirk, not a magic item worth rescuing.
 *
 * @param {object} row
 * @param {boolean} isSpell
 * @returns {number}
 */
function gbEffectivePriceGp(row, isSpell, rulesVersion, rawRarity) {
  const rarity = gbNormalizeRarity(rawRarity ?? row.system?.rarity);

  // A curated per-item price wins, but only for magic. Mundane gear is already
  // priced individually and correctly in the compendium; the flat banding this
  // exists to fix applies to magic items alone. D&D's list, never SW5E's.
  const sw5e = gbCatalogSw5e();
  if (!isSpell && rarity !== "common" && !sw5e) {
    const curated = typeof gbCuratedPrice === "function"
      ? gbCuratedPrice(gbNormalizeName(row.name), rulesVersion, row.name)
      : null;
    if (curated) return curated;
  }

  const listed = gbPriceToGp(row.system?.price);

  // SW5E's own rule (Wretched Hives, chapter 7; 0.137.2): an enhanced item is
  // worth its rarity's value, halved for consumables and item modifications,
  // ADDED to the value of its plain version where it has one. sw5e-module lists
  // that plain value on the enhanced item (Medpac (Champion), an artifact, at
  // a medpac's 300 cr), so the listed price is the base and the rarity is paid
  // on top. Only for a rarity the item carries itself: a pack's floor is a
  // guess, and adds nothing to a price the item states.
  if (sw5e && !isSpell) {
    const enhanced = gbSw5eEnhancementCr(row.system?.rarity, row.type, row.system?.type?.value);
    if (enhanced) return listed + enhanced;
  }

  if (listed > 0 || isSpell) return listed;

  // "A gem worth 500 gp" is the item telling us its price. Better evidence than
  // a rarity band, which is a guess about its whole class.
  if (typeof gbPriceFromDescription === "function") {
    const stated = gbPriceFromDescription(row.system?.description?.value);
    if (stated) return stated;
  }

  // Unpriced and rated only by a floor or its description: the rarity's value.
  if (sw5e) {
    const credits = gbSw5eEnhancementCr(rawRarity ?? row.system?.rarity, row.type, row.system?.type?.value);
    if (credits) return credits;
  }

  if (rarity === "common") return listed;
  return GB_RARITY_FALLBACK_GP[rarity] ?? listed;
}

/** SW5E's band for a rarity, in its words or dnd5e's. */
const GB_SW5E_BAND_OF = Object.freeze({
  standard: "standard", common: "standard", premium: "premium", uncommon: "premium",
  prototype: "prototype", rare: "prototype", advanced: "advanced", veryrare: "advanced",
  legendary: "legendary", artifact: "artifact"
});

/**
 * SW5E's item modifications: the loot kinds sw5e-module files in its Enhanced
 * Items pack's Item Modifications folder (counted 0.137.2). Droid
 * customizations, cybernetic augmentations and enhanced gear are categories
 * of their own, not modifications, and are not halved.
 */
const GB_SW5E_MODIFICATION_KINDS = Object.freeze(["augment", "armor", "blaster", "clothing", "focusgenerator", "lightweapon", "vibroweapon", "wristpad"]);

/**
 * What an SW5E rarity adds to an item's value, in credits: the middle of its
 * band of SW5E's Enhanced Item Value by Rarity table, halved for consumables
 * and item modifications, as SW5E's rule says. Zero for an item with no
 * rarity, which is plain gear priced by its pack.
 * @param {string} rawRarity
 * @param {string} type
 * @param {string} subtype
 * @returns {number}
 */
function gbSw5eEnhancementCr(rawRarity, type, subtype) {
  const band = GB_SW5E_BAND_OF[String(rawRarity ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "")];
  if (!band) return 0;
  const full = GB_SW5E_RARITY_VALUE_CR[band];
  const kind = String(subtype ?? "").toLowerCase();
  const halved = type === "consumable" || (type === "loot" && GB_SW5E_MODIFICATION_KINDS.includes(kind));
  return halved ? full / 2 : full;
}

/**
 * Turn one index row into a catalogue entry.
 * @param {object} row
 * @param {string} packId
 * @returns {object}
 */
function gbNormalizeEntry(row, packId, rulesVersion = "modern", rarityFloor = "") {
  const isSpell = row.type === "spell";
  // An added pack may rate nothing, in which case every item would read as
  // common and only ever reach tier 1. A floor lets the GM say what the pack
  // actually is, rather than having its content quietly flood level-1 shops.
  // Order matters, best information first: what the pack RATED, then what its
  // own description says, then the GM's per-pack floor. A description is
  // evidence about that specific item; a floor is a guess about the whole pack.
  let rawRarity = row.system?.rarity;
  let rarityFromText = null;
  if (!isSpell && gbIsUnrated(rawRarity) && typeof gbRarityFromDescription === "function") {
    rarityFromText = gbRarityFromDescription(row.system?.description?.value);
    if (rarityFromText) rawRarity = rarityFromText;
  }
  if (!isSpell && gbIsUnrated(rawRarity) && rarityFloor) rawRarity = rarityFloor;
  const priceGp = gbEffectivePriceGp(row, isSpell, rulesVersion, rawRarity);
  // What the pack rated, believed only as far as its price allows; mundane
  // gear, which no pack rates, and SW5E's own tiers are left as they are.
  const rated = !isSpell && !gbIsUnrated(rawRarity) && !(typeof gbIsSw5e === "function" && gbIsSw5e());
  return {
    uuid: row.uuid,
    name: row.name,
    normName: gbNormalizeName(row.name),
    type: row.type,
    subtype: row.system?.type?.value ?? "",
    attunement: String(row.system?.attunement ?? ""),
    // What a weapon or armour fundamentally is. Read by the upgrade system to
    // work out what an item could become; indexing it costs one field per row
    // and saves loading every document.
    baseItem: row.system?.type?.baseItem ?? "",
    rarity: rated ? gbRarityByPrice(gbNormalizeRarity(rawRarity), priceGp) : gbNormalizeRarity(rawRarity),
    rarityFromDescription: !!rarityFromText,
    priceGp,
    img: row.img ?? "",
    packId,
    isSpell,
    spellLevel: isSpell ? (Number(row.system?.level) ?? null) : null
  };
}

/**
 * Build the catalogue.
 *
 * A pack that is missing, locked or unreadable is recorded and skipped rather
 * than thrown: a GM who uninstalled Chris's Premades should still get a shop,
 * and should be told why it is thinner than usual.
 *
 * @param {{rulesVersion: string, override: object|null, includeSpells: boolean}} args
 * @returns {Promise<{entries: object[], skippedPacks: string[]}>}
 */
/**
 * Whether a pack that is not there is worth a GM's notice (1.0.0): yes for the
 * system's own and for one the GM chose; for a default from a module this world
 * does not run (Chris's Premades, say), no: it was only ever used if present.
 * @param {string} packId
 * @param {{systemId: string, active: Set<string>, chosen: Set<string>}} world
 * @returns {boolean}
 */
function gbPackGoneIsProblem(packId, { systemId = "", active = new Set(), chosen = new Set() } = {}) {
  if (chosen.has(packId)) return true;
  const source = String(packId).split(".")[0];
  return source === systemId || active.has(source);
}

async function gbBuildCatalog({ rulesVersion = gbCurrentRuleset(), override = gbPackOverride(), includeSpells = true,
  extras = gbExtraPacks(), folders = gbExtraFolders(), settingPack = null } = {}) {
  const ids = gbPackIdsForRuleset(rulesVersion, override, extras);
  const all = includeSpells ? [...ids.items, ...ids.spells] : [...ids.items];
  // A setting pack may refuse sources that do not belong in its world, which
  // is how a Norse market stops selling Exandria firearms. It can only ever
  // narrow; see gbApplyPackSources.
  const wanted = gbApplyPackSources(all, settingPack);
  // The floors are part of the cache identity: changing one changes the rarity
  // of every unrated item in that pack.
  const key = wanted.join("|") + "::" + JSON.stringify(extras ?? {}) + "::" + JSON.stringify(folders ?? {});

  if (gbCatalogCache.key === key && gbCatalogCache.value) return gbCatalogCache.value;

  const entries = [];
  const skippedPacks = [];
  const gone = { systemId: game.system?.id ?? "", active: new Set((typeof game.modules?.values === "function" ? [...game.modules.values()] : []).filter(m => m?.active).map(m => m.id)),
    chosen: new Set(gbEnabledExtraPackIds(extras)) };

  for (const packId of wanted) {
    const pack = game.packs.get(packId);
    if (!pack) { if (gbPackGoneIsProblem(packId, gone)) skippedPacks.push(packId); continue; }
    try {
      const index = await pack.getIndex({ fields: GB_INDEX_FIELDS });
      const floor = gbPackRarityFloor(packId, extras);
      // Descendants are included: narrowing to "Armor" should bring "Armor/Heavy".
      const allowed = gbExpandPackFolders(pack, gbPackFolders(packId, extras));
      for (const row of index) {
        if (!gbFolderAllows(row, allowed)) continue;
        entries.push(gbNormalizeEntry(row, packId, rulesVersion, floor));
      }
    } catch (err) {
      console.warn(`Angel's Emporium | could not index ${packId}:`, err);
      skippedPacks.push(packId);
    }
  }

  // World items from folders the GM ticked. No indexing: these are already in
  // memory, which is also why a huge world folder is a cost every client pays
  // at login and a compendium is not.
  for (const [folderId, cfg] of Object.entries(folders ?? {})) {
    if (!cfg?.enabled) continue;
    const folder = game.folders?.get(folderId);
    if (!folder) { skippedPacks.push(`folder:${folderId}`); continue; }

    const floor = GB_RARITIES.includes(cfg.rarityFloor) ? cfg.rarityFloor : "";
    for (const item of gbWorldItemsInFolder(folder)) {
      entries.push(gbNormalizeEntry(item.toObject ? { ...item.toObject(), uuid: item.uuid } : item,
                                    `folder:${folder.name}`, rulesVersion, floor));
    }
  }

  // Items the module supplies itself, because no compendium has them. They are
  // ordinary catalogue entries from here on: same theme filters, same rarity
  // gate, same price ceiling.
  // Not in an SW5E world: they are fantasy goods (ale, mead, carts, gems), and
  // its cantinas were pouring Small Beer (review, 0.137.1).
  for (const item of gbCatalogSw5e() ? [] : GB_MODULE_ITEMS) {
    entries.push(gbNormalizeEntry(item, "grand-bazaar", rulesVersion));
  }

  // A campaign's own materials become real items here, the same way the
  // module's carts and gemstones do: no compendium ships an "Ironwood
  // Longsword", so for one to reach a shelf the module has to make it. From
  // this point they are ordinary entries, subject to every theme filter, the
  // rarity gate and the wealth ceiling.
  const materials = typeof gbAllMaterials === "function" ? gbAllMaterials() : GB_MATERIALS;
  const declared = typeof gbSetting === "function" ? (gbSetting("materials", {}) ?? {}) : {};
  if (typeof gbForgetMaterialBases === "function") gbForgetMaterialBases();
  const baseRows = entries.map(e => ({ name: e.name, type: e.type, priceGp: e.priceGp, img: e.img, uuid: e.uuid }));
  for (const material of Object.values(declared)) {
    for (const variant of gbMaterialVariants(material, baseRows)) {
      // How to build it is recorded now, because the catalogue row that
      // reaches a shop carries no flags to put it in.
      if (typeof gbRememberMaterialBase === "function") {
        gbRememberMaterialBase(variant.uuid, variant.flags[GB_ID]);
      }
      entries.push(gbNormalizeEntry(variant, "grand-bazaar", rulesVersion));
    }
  }

  // A thing made of mithral costs what it is made of, plus the making. The SRD
  // prices every material armour at the flat uncommon band, so a Mithral Plate
  // Armor came out at 400 gp while the plain Plate Armor it is made of costs
  // 1,500: the magic version undercut the mundane one by a thousand gold. Done
  // here, over the finished list, because it needs the base item's own price.
  const value = { entries: gbMaterialPrices(entries, materials), skippedPacks };
  gbCatalogCache = { key, value };
  return value;
}

/**
 * A folder's ids, including every descendant, so narrowing to a parent brings
 * its children. Shell-side: it walks Foundry's folder tree.
 * @param {CompendiumCollection} pack
 * @param {string[]} chosen
 * @returns {Set<string>}
 */
function gbExpandPackFolders(pack, chosen) {
  const out = new Set();
  if (!chosen?.length) return out;

  const all = pack?.folders?.contents ?? [];
  const byParent = new Map();
  for (const f of all) {
    const parent = f.folder?.id ?? f.folder ?? null;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(f.id);
  }

  const walk = (id) => {
    if (out.has(id)) return;
    out.add(id);
    for (const child of byParent.get(id) ?? []) walk(child);
  };
  for (const id of chosen) walk(id);
  return out;
}

/**
 * Every world Item in a folder, including its subfolders.
 * @param {Folder} folder
 * @returns {Item[]}
 */
function gbWorldItemsInFolder(folder) {
  const out = [];
  const walk = (f) => {
    if (!f) return;
    for (const item of f.contents ?? []) out.push(item);
    for (const child of f.children ?? []) walk(child.folder ?? child);
  };
  walk(folder);
  return out;
}

/** Drop the cache. Called when the ruleset or pack override changes. */
function gbInvalidateCatalog() {
  gbCatalogCache = { key: null, value: null };
}

/**
 * The ruleset in force, defaulting from the system's own setting so a GM running
 * a 2014 world and a 2024 world never has to configure this twice.
 * @returns {string} "legacy" | "modern"
 */
function gbCurrentRuleset() {
  const override = game.settings.get(GB_ID, "rulesetOverride");
  if (override === "legacy" || override === "modern") return override;
  try {
    return game.settings.get("dnd5e", "rulesVersion") === "legacy" ? "legacy" : "modern";
  } catch {
    return "modern";
  }
}

Object.assign(globalThis, { GB_PACKS_BY_RULESET, GB_CPR2_PACK_IDS, gbCprPackIds, GB_SHARED_PACKS, GB_INDEX_FIELDS, GB_DENOMINATION_IN_GP, GB_SW5E_MODIFICATION_KINDS });

(globalThis.GB_RAN ??= new Set()).add("scripts/catalog.js");
