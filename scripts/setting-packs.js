/**
 * grand-bazaar | setting-packs.js
 *
 * Campaign flavour, in two layers, deliberately the same shape as the setting
 * packs in crit-fumble-tables so there is one concept to learn rather than two.
 *
 *   1. VOCABULARY fills {slot} markers in a theme's naming patterns. Cheap, and
 *      it re-dresses every theme at once.
 *   2. OVERLAYS are per-theme partial merges: keyword nudges, price changes,
 *      extra signature stock. More work, and where a setting gets real depth.
 *
 * A pack may use either or both. The neutral default fills every slot, because
 * an unfilled slot would otherwise leak a literal "{proprietor}" into a shop name.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** Every slot a naming pattern may use. Keep small: a pack author fills all of it in one sitting. */
const GB_SLOTS = [
  { id: "proprietor", label: "Proprietor", hint: "The owner's name.", example: "Yesenia" },
  { id: "locale",     label: "Place",      hint: "The settlement or district.", example: "the valley" },
  { id: "trade",      label: "Trade word", hint: "What the sign calls the business.", example: "sundries" },
  { id: "signage",    label: "Sign",       hint: "The image or adjective on the sign.", example: "Broken" },
  { id: "oath",       label: "Deity",      hint: "What people swear by.", example: "the Light" },
  { id: "power",      label: "Dark power", hint: "The thing behind the curtain.", example: "the Whispering Dark" },
  { id: "foe",        label: "Foe",        hint: "The enemy this campaign is about.", example: "the Wolves" }
];

/** The fallback. Every slot must be filled here or a marker leaks into a shop name. */
const GB_DEFAULT_PACK = {
  id: "generic",
  label: "Generic fantasy (built in)",
  vocab: {
    // Long enough that a twelve-shop metropolis can give every keeper their own
    // name. Eight was fine for one shop at a time and visibly thin for a town:
    // the settlement builder can only avoid repeats while the list holds out.
    proprietor: [
      "Aldric", "Mira", "Halden", "Yesenia", "Corvin", "Bettany", "Osric", "Nell",
      "Tamsin", "Garrick", "Ilse", "Rowan", "Merrit", "Sable", "Quenby", "Fenwick",
      "Perrin", "Alys", "Dorran", "Wynne", "Cobb", "Hessa", "Lowell", "Bryn",
      "Ottoline", "Ferris", "Maud", "Silas", "Verity", "Redmond"
    ],
    locale: [
      "the valley", "Greenford", "the crossroads", "Oldbridge", "the harbour", "Stonewell",
      "the Weir", "Thornwood", "the Long Mile", "Ashcombe", "the Ford", "Marrowgate",
      "the Old Quarter", "Hollowbrook", "the Shambles", "Netherfield"
    ],
    trade: ["sundries", "provisions", "goods", "wares", "supplies", "necessaries", "oddments", "stores"],
    signage: [
      "Broken", "Gilded", "Crooked", "Silver", "Wayward", "Copper", "Laughing", "Iron",
      "Salted", "Weeping", "Patient", "Hollow", "Amber", "Restless", "Kindly", "Quiet",
      "Rusted", "Bright", "Wandering", "Stubborn"
    ],
    oath: ["the Light", "the Old Names", "the Threefold Star", "the saints", "the Dawnmother", "the Quiet Hand"],
    power: [
      "something old and patient", "the Whispering Dark", "a debt not yet called in",
      "the thing beneath the well", "a name nobody says twice"
    ],
    foe: ["the Wolves", "the Reavers", "the Pale Company", "the marsh-things", "the Ashen Kin", "the Tithe-takers"]
  },
  overlays: {}
};

/**
 * Gothic: gouging, and short of everything. Its id is still "barovia", so a
 * world that chose it keeps it; its words name no one and nowhere from a
 * published adventure (0.141.0, so the module can be handed to any DM).
 */
const GB_BAROVIA_PACK = {
  id: "barovia",
  label: "Gothic",
  vocab: {
    // Widened after a region of twenty-five shops came out with seven
    // shopkeepers, one of whom kept five of them. A settlement draws four or
    // five names; a region draws twenty-five, and a list that suits the first
    // reads as broken in the second. Old-country names, every one invented
    // or common, none lifted from a book.
    proprietor: [
      "Bogdan", "Oana", "Mihail", "Silvia", "Costin", "the fortune-teller's cousin", "Matei",
      "Dragomir", "Ludmila", "Radu", "Anica", "Emil", "Vasile", "Ioana", "Grigore",
      "Sorin", "Mirela", "Petru", "Elena", "Stefan", "Corina", "Nicolae", "Ruxandra",
      "Lazar", "Doina", "Andrei", "Marta", "Iancu", "Zenobia", "Tudor"
    ],
    locale: [
      "the village under the hill", "Grauvel", "Morvost", "the old valley road", "the vineyard on the ridge",
      "the west gate", "the graveyard road", "the mill", "the river crossing",
      "the lower town", "the chapel steps", "the gallows square"
    ],
    trade: ["mercantile", "sundries", "provisioner", "emporium", "stores", "supply", "goods"],
    signage: [
      "Blood", "Wolf's Head", "Blue Water", "Weeping", "Shuttered", "Grey",
      "Mourning", "Iron", "Raven", "Thorn", "Candle", "Broken", "Pale", "Winter",
      "Hollow", "Silent", "Black Dog", "Crooked", "Last", "Lantern"
    ],
    oath: ["the morning saint", "Saint Vesna", "the fog"],
    power: ["the lord in the castle", "the old powers", "the fog itself"],
    foe: ["the wolves", "the castle's brides", "whatever walks the road at night"]
  },
  overlays: {
    // The only shop in the valley charges what it likes, because where else would you go.
    "general-store": { buyMod: 1.75, keywords: { boost: { candle: 3, garlic: 4 } } },
    blacksmith: { keywords: { boost: { iron: 3, silver: 4 } } },
    temple: { keywords: { boost: { garlic: 3, silver: 3 } } },
    tavern: { keywords: { boost: { wine: 5 } } },
    "necromancers-curio": { keywords: { boost: { raven: 3, mist: 3 } } }
  }
};

/** Norse: longhouses, raids and long winters. */
const GB_NORSE_PACK = {
  id: "norse",
  label: "Norse / seafaring",
  // A viking market has no business selling a Blunderbuss (Exandria), which is
  // exactly what turned up in Giladdon: chris-premades is indexed by default
  // under the legacy ruleset and carries Exandria firearms among its items.
  sources: { exclude: ["chris-premades."] },
  vocab: {
    // See the note on barovia's list: a region draws far more names than a
    // village, and six proprietors cannot serve twenty-five shops.
    proprietor: [
      "Halvard", "Sigrun", "Bjarke", "Ingrith", "Ottarr", "Thora",
      "Eirik", "Gudrun", "Sten", "Ragna", "Torvald", "Astrid", "Knut", "Hilde",
      "Erling", "Solveig", "Gorm", "Yrsa", "Alrik", "Bera", "Sveinn", "Dagny",
      "Hakon", "Frida", "Orm", "Tove", "Ulf", "Ranveig", "Egil", "Saga"
    ],
    locale: [
      "the longhouse", "the strand", "Skarholm", "the fjord", "the boat-sheds",
      "the fish-stairs", "the upper steading", "the net-lofts", "the cairn road",
      "the whale-bone gate", "the smoke-houses", "the shingle"
    ],
    trade: ["goods", "trade-stock", "sea-stores", "wares", "provisions", "chandlery", "stores"],
    signage: [
      "Salt", "Raven", "Whale-Road", "Grey", "Storm", "Oar",
      "Anchor", "Ice", "Gull", "Rope", "Keel", "Drift", "North", "Frost",
      "Longship", "Tide", "Bear", "Iron", "Cold", "Wave"
    ],
    oath: ["the Allfather", "the deep", "oath-iron"],
    power: ["the thing under the ice", "the drowned god", "a wyrd already spoken"],
    foe: ["the serpent", "the raiders", "the winter"]
  },
  overlays: {
    blacksmith: { keywords: { boost: { axe: 4, spear: 3, rivet: 2 } } },
    stable: { keywords: { boost: { oar: 4, sail: 4, rope: 3 } } },
    "general-store": { keywords: { boost: { salt: 3, fish: 3, tar: 3 } } }
  }
};

/**
 * Galactic, for an SW5E world (0.137.0): keepers of many species, spaceport
 * places and signs. An SW5E world on the built-in pack reads this one instead
 * (gbActivePack), so its shops and settlements are named for the stars.
 */
const GB_GALACTIC_PACK = {
  id: "galactic",
  label: "Galactic (SW5E)",
  // Offered where SW5E is (gbPickablePacks; review, 0.137.0).
  game: "sw5e",
  vocab: {
    proprietor: [
      "Bresk", "Tavi Orn", "Kessa Vane", "Moro Dask", "Jyl Teshik", "Vorr", "Nadi Kel", "Taru Benn",
      "Oskar Venn", "Zeela", "Grubb", "Hask Morro", "Ilyana Sorr", "Rook Tallis", "Bix Nalor", "Sela Drayn",
      "Krev", "Ondo Pell", "Mina Varo", "Teck", "Larra Quell", "Dovin Rusk", "Yeel", "Pask Odan",
      "Torra Venk", "Gell", "Ashi Corrin", "Bram Hollis", "Nyx Arden", "Varro"
    ],
    locale: [
      "the spaceport", "Docking Bay Nine", "the lower levels", "the landing field", "Dune Hollow", "the undercity",
      "Bay Seventeen", "the old hangar", "the trade lanes", "the market spire", "the dry docks", "Starfall",
      "Rustwater", "the scrapyards", "the orbital ring", "Red Mesa", "the cargo district", "Lowtown"
    ],
    trade: ["supplies", "goods", "gear", "salvage", "cargo", "stock", "wares"],
    signage: [
      "Rusty", "Hyperspace", "Twin Suns", "Red", "Neon", "Lucky", "Durasteel", "Orbital", "Comet", "Nebula",
      "Ion", "Blue", "Burning", "Drifting", "Static", "Lost", "Outer Rim", "Starlight", "Smuggler's", "Plasma"
    ],
    oath: ["the Force", "the Maker", "the stars"],
    power: ["the dark side", "something in the Force", "a debt to the syndicate"],
    foe: ["the Empire", "the pirates", "the syndicate", "the bounty hunters", "the Sith", "the raiders"]
  },
  overlays: {}
};

const GB_BUILTIN_PACKS = [GB_DEFAULT_PACK, GB_BAROVIA_PACK, GB_NORSE_PACK, GB_GALACTIC_PACK];

/**
 * Replace {slot} markers with vocabulary.
 *
 * Unknown markers are removed rather than left in place: a leaked "{nonesuch}"
 * in a shop name is worse than a slightly short name, and it is the failure a
 * pack author is most likely to cause.
 *
 * @param {string} text
 * @param {Object<string, string[]>} vocab
 * @param {{pick: function(Array): *}} rng
 * @returns {string}
 */
function gbFillSlots(text, vocab, rng) {
  const filled = String(text ?? "").replace(/\{(\w+)\}/g, (_, slot) => {
    const options = vocab?.[slot] ?? GB_DEFAULT_PACK.vocab[slot];
    if (!options || !options.length) return "";
    return String(rng.pick(options) ?? "");
  });
  // Removing a slot can leave a double space or a stranded leading article.
  // Substituting one can leave a doubled article: patterns write "The {foe} &
  // Firkin" while vocabulary writes "the Wolves", because each reads correctly
  // on its own. Keep the first and drop the second, which is the one the
  // pattern's author did not choose.
  return filled
    .replace(/\s{2,}/g, " ")
    .replace(/\b(the|a|an)\s+(?:the|a|an)\b/gi, "$1")
    // A possessive on a word already ending in s. Patterns write "{foe}'s
    // Hoard" and vocabulary writes "the Wolves", which met as "The Wolves's".
    .replace(/([Ss])'s\b/g, "$1'")
    .replace(/\s+([,.'])/g, "$1")
    .trim();
}

/**
 * Apply a pack's overlay for this theme, if it has one.
 *
 * Returns a new theme; the input is not mutated, so the same resolved theme can
 * be reused across shops without one pack's overlay leaking into the next.
 *
 * @param {object} theme
 * @param {object} [pack]
 * @returns {object}
 */
function gbApplyPack(theme, pack) {
  if (!theme) return theme;
  const overlay = pack?.overlays?.[theme.id];
  if (!overlay) return theme;
  return gbDeepMerge(structuredClone(theme), structuredClone(overlay));
}

/**
 * Merge a pack's vocabulary over the default, so a pack that fills only some
 * slots still produces complete names.
 * @param {object} [pack]
 * @returns {Object<string, string[]>}
 */
function gbPackVocab(pack) {
  return { ...GB_DEFAULT_PACK.vocab, ...(pack?.vocab ?? {}) };
}

/**
 * The source prefixes this setting pack refuses.
 *
 * @param {object} [pack]
 * @returns {string[]}
 */
function gbPackExcludes(pack) {
  const list = pack?.sources?.exclude;
  return Array.isArray(list) ? list.filter(p => typeof p === "string" && p) : [];
}

/**
 * Narrow a list of source packs to the ones this setting admits.
 *
 * Only ever removes. A setting pack is data a GM may paste from anywhere, so
 * one that could switch a compendium ON would be a way to pull content into a
 * world that never opted in; any `include` key is ignored on purpose.
 *
 * A narrowing that would leave nothing is not applied. Every shop in the world
 * would otherwise fail to generate, with the cause several layers from the
 * symptom.
 *
 * @param {string[]} packIds
 * @param {object} [pack]
 * @returns {string[]}
 */
function gbApplyPackSources(packIds, pack) {
  const ids = [...(packIds ?? [])];
  const excludes = gbPackExcludes(pack);
  if (!excludes.length) return ids;

  const kept = ids.filter(id => !excludes.some(prefix => String(id).startsWith(prefix)));
  return kept.length ? kept : ids;
}

Object.assign(globalThis, { GB_SLOTS, GB_DEFAULT_PACK, GB_GALACTIC_PACK, GB_BUILTIN_PACKS });

(globalThis.GB_RAN ??= new Set()).add("scripts/setting-packs.js");
