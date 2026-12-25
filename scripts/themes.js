/**
 * grand-bazaar | themes.js
 *
 * The stocking rules, as data.
 *
 * `trades` is what the shop WANTS to buy, as a multiplier on its own sell rate.
 * A blacksmith paying 1.4 for weapons and 0.4 for potions is the difference
 * between a merchant and a vending machine, and Item Piles multiplies these into
 * the base rate for us.
 *
 * A theme is a filter over the catalogue plus a scoring bias: which item types
 * can appear, which words make an item more or less characteristic of the shop,
 * which rarity emphasis it has, and which items it should never be without.
 * Nothing here is code a GM has to read to change what a Blacksmith sells.
 *
 * Two dials interact and the order matters. The TIER table is a hard gate: it
 * decides which rarities may appear at all, from the party's level. A theme's
 * rarityCurve is a multiplier applied inside that gate. Because a tier weight of
 * zero multiplies to zero, an arcane shop at tier 1 still cannot produce a rare
 * item. That is the whole reason the two are separate tables rather than one.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** Canonical rarity keys. dnd5e writes "" for mundane; the catalogue folds that to common. */
const GB_RARITIES = ["common", "uncommon", "rare", "veryRare", "legendary"];

/**
 * The hard gate. Weights are relative within a row; a zero means unreachable.
 * Rows are party tiers, derived from level by gbTierForLevel.
 */
const GB_TIER_WEIGHTS = {
  1: { common: 92, uncommon: 8,  rare: 0,  veryRare: 0,  legendary: 0 },
  2: { common: 65, uncommon: 30, rare: 5,  veryRare: 0,  legendary: 0 },
  3: { common: 40, uncommon: 35, rare: 20, veryRare: 5,  legendary: 0 },
  4: { common: 25, uncommon: 30, rare: 25, veryRare: 15, legendary: 5 }
};

/** Emphasis inside the gate. Multipliers, never additions. */
const GB_RARITY_CURVES = {
  mundane: { common: 1.5, uncommon: 0.6, rare: 0.3, veryRare: 0.1, legendary: 0.1 },
  martial: { common: 1.0, uncommon: 1.0, rare: 1.0, veryRare: 1.0, legendary: 1.0 },
  arcane:  { common: 0.5, uncommon: 1.3, rare: 1.6, veryRare: 1.8, legendary: 2.0 },
  // A hoard is defined by what is at the bottom of it. Steeper than arcane at
  // the top and much thinner at the bottom: nobody tells the story of the
  // dragon's forty torches.
  treasure: { common: 0.2, uncommon: 0.8, rare: 1.8, veryRare: 2.4, legendary: 3.0 }
};

/**
 * Settlement size.
 *
 *   count    default stock range
 *   maxGp    per-item ceiling for MUNDANE goods only (never a total budget: a
 *            total budget lets one expensive roll eat the shop and leave four items)
 *   maxRarity how exotic this settlement's magic stock can get
 *   maxMagicGp a generous price ceiling for magic, well above the rarity cap's
 *            usual range. Rarity is the real gate; this only catches the
 *            outliers whose price and rarity tag disagree -- the Amulet of Proof
 *            against Detection is tagged uncommon and costs 20,000 gp, and a
 *            hamlet with a 75 gp purse should not have one on the shelf.
 *   purseGp  the merchant's own money
 *
 * Magic items are gated by rarity, not by price, and this is deliberate. The SRD
 * prices magic items in flat rarity bands (uncommon 400, rare 4000, very rare
 * 40000, legendary 100000+), so a gp ceiling applied to them is just a second,
 * accidental rarity gate -- and a badly calibrated one. The old ceilings made
 * legendary items unreachable in every settlement, and stopped a level-20 party
 * buying a very rare item in a town even though their tier allowed it, which
 * contradicted the rule that level and wealth are independent.
 *
 * Now the two dials do one job each: party tier says what rarity the party may
 * see, wealth says what rarity the town could plausibly stock, and the stricter
 * of the two wins.
 */
const GB_WEALTH = {
  hamlet:     { label: "Hamlet",     count: [6, 10],  maxGp: 250,   maxRarity: "uncommon",  maxMagicGp: 2500,   purseGp: 75 },
  village:    { label: "Village",    count: [10, 16], maxGp: 750,   maxRarity: "uncommon",  maxMagicGp: 7500,   purseGp: 200 },
  town:       { label: "Town",       count: [16, 24], maxGp: 3000,  maxRarity: "rare",      maxMagicGp: 30000,  purseGp: 750 },
  city:       { label: "City",       count: [24, 34], maxGp: 12000, maxRarity: "veryRare",  maxMagicGp: 120000, purseGp: 3000 },
  metropolis: { label: "Metropolis", count: [34, 48], maxGp: 40000, maxRarity: "legendary", maxMagicGp: 500000, purseGp: 10000 }
};

/**
 * The same five steps in an SW5E world, in credits and Star Wars names
 * (0.137.0). SW5E's ordinary gear costs far more than D&D's (a weapon's median
 * 750 cr, its 90th percentile 2,250 cr), so an outpost's ceiling lets it shelve
 * most ordinary weapons; enhanced items are capped by SW5E's own value bands.
 * The keys stay hamlet..metropolis, so a shop keeps its step whichever game
 * the world plays.
 */
const GB_WEALTH_SW5E = {
  hamlet:     { label: "Outpost",      count: [6, 10],  maxGp: 2500,  maxRarity: "uncommon",  maxMagicGp: 5000,   purseGp: 750 },
  village:    { label: "Settlement",   count: [10, 16], maxGp: 5000,  maxRarity: "uncommon",  maxMagicGp: 5000,   purseGp: 2000 },
  town:       { label: "City",         count: [16, 24], maxGp: 15000, maxRarity: "rare",      maxMagicGp: 25000,  purseGp: 7500 },
  city:       { label: "Spaceport",    count: [24, 34], maxGp: 25000, maxRarity: "veryRare",  maxMagicGp: 100000, purseGp: 30000 },
  metropolis: { label: "Ecumenopolis", count: [34, 48], maxGp: 50000, maxRarity: "legendary", maxMagicGp: 500000, purseGp: 100000 }
};

/**
 * gbIsSw5e, asked from a file that is also loaded on its own, without the
 * settings it lives beside: no settings, no SW5E.
 * @returns {boolean}
 */
function gbThemesSw5e() {
  return typeof gbIsSw5e === "function" && gbIsSw5e();
}

/**
 * The settlement steps in force: SW5E's in an SW5E world, else D&D's. Every
 * reader of the steps goes through here.
 * @returns {object}
 */
function gbWealthTable() {
  return gbThemesSw5e() ? GB_WEALTH_SW5E : GB_WEALTH;
}

/**
 * A step's name as a GM reads it: Outpost..Ecumenopolis in an SW5E world,
 * Hamlet..Metropolis otherwise, translated where a translation exists.
 * @param {string} id
 * @returns {string}
 */
function gbTierLabel(id) {
  if (gbThemesSw5e()) return gbLabel("TierStarWars", id, GB_WEALTH_SW5E[id]?.label ?? id);
  return gbLabel("Tier", id, GB_WEALTH[id]?.label ?? id);
}

/**
 * Fallback prices for magic items the compendium prices at nothing.
 *
 * 96 magic items in the 2014 packs carry no price at all. The price-band filter
 * then dropped them silently, so a third of the legacy magic catalogue was
 * quietly unavailable.
 *
 * Values are the midpoints of the rarity bands published alongside the price
 * tables this module uses, so a fallback sits where a typical item of that
 * rarity sits rather than at an arbitrary constant:
 *
 *     Common      50 - 100 gp
 *     Uncommon   101 - 500 gp
 *     Rare       501 - 5,000 gp
 *     Very rare  5,001 - 50,000 gp
 *     Legendary  50,001+ gp        (open-ended; 100,000 is a fair midpoint
 *                                   against the table's own 50k-190k spread)
 *
 * Used only when both the curated table and the compendium are silent.
 */
const GB_RARITY_FALLBACK_GP = {
  common: 75,
  uncommon: 300,
  rare: 2750,
  veryRare: 27500,
  legendary: 100000
};

/**
 * An unpriced SW5E enhanced item's value in credits (0.137.0): the middle of
 * each band of SW5E's own Enhanced Item Value by Rarity table (Standard up to
 * 1,000; Premium 1,001 to 5,000; Prototype 5,000 to 25,000; Advanced 25,000
 * to 100,000; Legendary 100,000 to 500,000; Artifact 500,000 and up). The
 * middle rather than SW5E's roll, so a price holds between restocks.
 */
const GB_SW5E_RARITY_VALUE_CR = Object.freeze({
  standard: 500, premium: 3000, prototype: 15000, advanced: 62500, legendary: 300000, artifact: 750000
});

/**
 * Whether `rarity` is within `cap`, both being canonical rarity keys.
 * @param {string} rarity
 * @param {string} cap
 * @returns {boolean}
 */
function gbRarityWithin(rarity, cap) {
  const order = GB_RARITIES.indexOf(rarity);
  const limit = GB_RARITIES.indexOf(cap);
  if (order < 0) return false;
  if (limit < 0) return true;
  return order <= limit;
}

/**
 * What the trade goods are, for deciding whose shelf they belong on.
 *
 * dnd5e.tradegoods is a merchant's ledger rather than any one shop's stock: it
 * lists platinum beside chickens. Indexed for the workshops to ask for as
 * components, it defaulted onto every shelf in the world, and a live run found
 * a tavern selling an ox, a bar of copper and a bolt of canvas.
 *
 * So a theme opts in by kind. Matched on the whole name, because these are
 * short words: "ox" as a substring is also Oxide and a Box.
 */
const GB_TRADE_KINDS = {
  metal: ["iron", "copper", "silver", "gold", "platinum"],
  cloth: ["linen", "canvas", "cotton", "silk"],
  spice: ["pepper", "cinnamon", "cloves", "ginger", "saffron", "salt"],
  livestock: ["ox", "cow", "pig", "sheep", "goat", "chicken"],
  staple: ["flour", "wheat", "salt"]
};

/**
 * Which kinds of trade good this is. Empty for one nobody has classified.
 *
 * Several on purpose: salt is a spice and a staple both, and a single answer
 * would have kept it off whichever shelf lost the coin toss.
 *
 * Both sides go through the normaliser, because it singularises: "Cloves"
 * becomes "clove" and "Canvas" becomes "canva", so two of the entries in the
 * table above were dead on arrival and the goods they named went to every
 * shelf through the unclassified path. Comparing normalised forms means the
 * table can be written the way the items are actually named.
 *
 * @param {string} name
 * @returns {string[]}
 */
function gbTradeKinds(name) {
  const key = gbNormalizeName(name ?? "");
  if (!key) return [];

  return Object.entries(GB_TRADE_KINDS)
    .filter(([, names]) => names.some(n => gbNormalizeName(n) === key))
    .map(([kind]) => kind);
}

/**
 * Compendium subtypes that are raw stock rather than finished goods, and so are
 * opt-in per trade. `trade` is dnd5e's own trade-goods marker; `gem` is the
 * loot subtype the module's own gemstones carry.
 *
 * A live build put twelve gemstones behind a tavern bar for exactly the reason
 * an ox once ended up there: a gem is `loot`, a taproom stocks `loot`, and
 * nothing in between said no.
 */
const GB_RAW_SUBTYPES = Object.freeze(["trade", "gem"]);

/**
 * Whether a catalogue entry is raw stock that a trade must opt in to.
 * @param {object} entry
 * @returns {boolean}
 */
function gbIsRawStock(entry) {
  return GB_RAW_SUBTYPES.includes(String(entry?.subtype ?? ""));
}

/**
 * Whether this theme's shop would have this raw stock on the shelf.
 *
 * Gems are answered by subtype, because a gemstone's name says nothing about
 * what it is: "Amber" and "Jade" are not in any kind table and never will be.
 * Everything else goes through the trade-good kinds as before.
 *
 * @param {object} theme
 * @param {object} entry
 * @returns {boolean}
 */
function gbThemeSellsRawStock(theme, entry) {
  const sells = theme?.tradeGoods;
  if (!Array.isArray(sells) || !sells.length) return false;

  if (String(entry?.subtype ?? "") === "gem") return sells.includes("gem");
  return gbThemeSellsTradeGood(theme, entry?.name ?? "");
}

/**
 * Whether this theme's shop would have this raw stock on the shelf.
 *
 * Unclassified trade goods are stocked by any shop that takes trade goods at
 * all, so a module adding its own does not need this table updated first.
 *
 * @param {object} theme
 * @param {string} name
 * @returns {boolean}
 */
function gbThemeSellsTradeGood(theme, name) {
  const sells = theme?.tradeGoods;
  if (!Array.isArray(sells) || !sells.length) return false;

  const kinds = gbTradeKinds(name);
  return kinds.length ? kinds.some(kind => sells.includes(kind)) : true;
}

/**
 * The picture a shop wears, on the canvas and in the sidebar.
 *
 * Every shop in a world looked identical until this existed: one market stall
 * for all sixteen trades, and one sack for every loot pile. The art is
 * Foundry's own, so it ships with every installation and there is no licence to
 * worry about, and it is a plain theme field so a GM with their own art can
 * point a theme at it in the theme editor like any other setting.
 *
 * @param {object} theme
 * @param {string} [pileKind]  "merchant", "pile" or "container"
 * @returns {string}
 */
function gbThemeImage(theme, pileKind = "merchant") {
  if (theme?.img) return String(theme.img);

  switch (pileKind) {
    case "container": return "icons/containers/chest/chest-worn-oak-tan.webp";
    case "pile": return "icons/containers/bags/sack-simple-leather-brown.webp";
    default: return "icons/environment/settlement/market-stall.webp";
  }
}

/**
 * Can this trade work this part?
 *
 * The part name is the key, lowercased, because there is one closed set of 18
 * of them and a second vocabulary of "kinds" would be one more thing to keep
 * in step for no gain.
 *
 * @param {object} theme
 * @param {string} partName
 * @returns {boolean}
 */
function gbThemeWorks(theme, partName) {
  const wanted = String(partName ?? "").trim().toLowerCase();
  if (!wanted) return false;
  // Both sides trimmed. The argument always was; a works entry with a stray
  // space would have failed to match with nothing to show for it.
  return (theme?.works ?? []).some(w => String(w).trim().toLowerCase() === wanted);
}

/** A custom theme inherits this one's shape, then says what differs. */
const GB_CUSTOM_THEME_SEED = "general-store";

/**
 * What a custom theme trades in: never taken from the starting theme, only
 * from the GM's own (0.138.0). A field it leaves out means none.
 */
const GB_CUSTOM_THEME_OWN_FIELDS = Object.freeze(["keywords", "signature", "subtypes", "tradeGoods", "works", "commissions", "genericMagic", "launders"]);

/** Themes contributed by other files in this module. See gbRegisterThemes. */
const GB_REGISTERED_THEMES = [];

/** Item types a shop may stock. Spells are drawn separately, as scrolls. */
const GB_MUNDANE_TYPES = ["weapon", "equipment", "consumable", "tool", "loot", "container"];

const GB_THEMES = [
  {
    id: "blacksmith", label: "Blacksmith",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/blacksmith.webp",
    // Raw stock this trade would have on the shelf. See GB_TRADE_KINDS.
    tradeGoods: ["metal"],
    // Takes commissions: this trade works metal and stone to order.
    commissions: true,
    // Harvested parts this trade can work into a finished good.
    works: ["bone", "scrap", "horn", "tooth", "claw"],
    // genericMagic is absent (false) on every ordinary shop: an unmatched magic
    // item is all but excluded, so a smithy does not stock Slippers of Spider
    // Climbing. See GB_OFF_THEME_MAGIC_WEIGHT in generator.js.
    itemTypes: ["weapon", "equipment", "tool", "loot"],
    keywords: {
      boost: { smith: 4, sword: 3, armor: 3, armour: 3, shield: 2, axe: 2, hammer: 2, mail: 2, plate: 2, iron: 2, steel: 2 },
      block: ["potion", "scroll", "wand", "holy water", "herb"]
    },
    trades: {
      weapon: 1.4,
      equipment: 1.3,
      tool: 1.2,
      consumable: 0.4,
      loot: 0.7,
      container: 0.7
    },
    rarityCurve: "martial", priceBand: { minGp: 0.5, maxGp: null },
    // Iron is optional because a world without the trade goods pack simply has
    // none, and a smith that always has bar stock is what makes a commission's
    // metal components buyable where the work is being commissioned.
    signature: [{ name: "Smith's Tools", qty: 1 }, { name: "Longsword", qty: 2 },
                { name: "Shield", qty: 3 }, { name: "Iron", qty: 20, optional: true }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Forge", "The {signage} Anvil", "{locale} Smithy", "{proprietor} & Kin, Smiths"],
      descriptions: ["Coal smoke and the ring of a hammer on hot metal.", "Racks of workaday steel, and one blade kept apart from the rest.", "The heat reaches you before the doorway does."]
    }
  },
  {
    id: "armorer", label: "Armorer",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/equipment/chest/breastplate-banded-steel.webp",
    // Raw stock this trade would have on the shelf. See GB_TRADE_KINDS.
    tradeGoods: ["metal"],
    // Takes commissions: this trade works metal and stone to order.
    commissions: true,
    // Harvested parts this trade can work into a finished good.
    works: ["hide", "pelt", "scale", "chitin",
      "gills", "clinging pads", "spring tendon", "mimic skin", "frost pads", "siege sinew", "umbral skin", "wind pinion"],
    itemTypes: ["equipment", "loot", "tool"],
    keywords: {
      boost: { armor: 5, armour: 5, shield: 4, mail: 3, plate: 3, helm: 2, breastplate: 3, leather: 2, padded: 2 },
      block: ["potion", "scroll", "wand", "sword", "bow"]
    },
    trades: {
      equipment: 1.5,
      tool: 1.1,
      weapon: 0.8,
      consumable: 0.4,
      loot: 0.6,
      container: 0.7
    },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [{ name: ["Leather Armor", "Leather Armour"], qty: 2 }, { name: "Chain Shirt", qty: 1 }, { name: "Shield", qty: 4 }, { name: "Iron", qty: 12, optional: true }],
    buyMod: 1.05, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The {signage} Harness", "{proprietor}, Armourer", "{locale} Plate & Mail"],
      descriptions: ["Empty harnesses stand along the wall like patient soldiers.", "Everything here is measured, fitted and stubbornly practical."]
    }
  },
  {
    id: "general-store", label: "General Store",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/market-stall.webp",
    // Raw stock this trade would have on the shelf. See GB_TRADE_KINDS.
    tradeGoods: ["staple", "cloth"],
    // Harvested parts this trade can work into a finished good.
    works: ["withies", "timber", "cloth", "clay", "stone"],
    itemTypes: GB_MUNDANE_TYPES,
    keywords: {
      boost: { rope: 3, lantern: 3, rations: 3, torch: 3, backpack: 3, bedroll: 2, tinderbox: 2, pole: 2, sack: 2, oil: 2, flour: 2, linen: 2, canvas: 2 },
      block: []
    },
    trades: {
      consumable: 1.1,
      loot: 1.0,
      tool: 1.0,
      container: 1.0,
      weapon: 0.9,
      equipment: 0.9
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.01, maxGp: null },
    signature: [{ name: ["Rope, Hempen (50 feet)", "Hempen Rope", "Rope"], qty: 3, optional: true }, { name: ["Rations (1 day)", "Rations"], qty: 10 }, { name: "Torch", qty: 20 }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s {trade}", "The {signage} Sundries", "{locale} General Store"],
      descriptions: ["Everything a traveller forgets until they need it.", "Shelves to the ceiling, and a ladder that has seen better decades."]
    }
  },
  {
    id: "alchemist", label: "Alchemist",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/consumables/potions/bottle-round-corked-green.webp",
    // Harvested parts this trade can work into a finished good.
    works: ["embers", "living brine", "ice shard", "ether", "ichor", "sap", "residue", "organ", "mote", "dust", "blood", "brain", "essence", "nucleus",
      "spellward gland", "shifting ichor", "blink gland", "vanishing gland", "regenerating flesh", "ink sac",
      "ectoplasm", "pliant gel", "darksight gland", "psionic node", "glow gland"],
    itemTypes: ["consumable", "loot", "tool", "container"],
    keywords: {
      boost: { potion: 5, elixir: 4, oil: 3, acid: 3, alchemist: 4, flask: 2, philter: 3, antitoxin: 3, vial: 2 },
      block: ["sword", "armor", "armour", "shield", "bow"]
    },
    trades: {
      consumable: 1.5,
      tool: 1.2,
      loot: 1.1,
      container: 0.9,
      weapon: 0.4,
      equipment: 0.4
    },
    rarityCurve: "arcane", priceBand: { minGp: 0.5, maxGp: null },
    signature: [{ name: "Potion of Healing", qty: 4 }, { name: "Alchemist's Supplies", qty: 1 }, { name: "Antitoxin", qty: 2 }],
    buyMod: 1.1, sellMod: 0.45, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Elixirs", "The {signage} Retort", "{locale} Apothecary"],
      descriptions: ["Glass, steam, and a smell you cannot quite place.", "Bottles racked by colour rather than by any system you recognise."]
    }
  },
  {
    id: "herbalist", label: "Herbalist",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/consumables/plants/basil-herb-green.webp",
    // Harvested parts this trade can work into a finished good.
    works: ["withies", "timber", "fibre", "sap", "heartwood"],
    itemTypes: ["consumable", "loot", "tool"],
    keywords: {
      boost: { herb: 5, herbalism: 5, poultice: 3, salve: 3, healer: 4, antitoxin: 3, potion: 2, kit: 2 },
      block: ["sword", "armor", "armour", "shield", "wand", "scroll"]
    },
    trades: {
      consumable: 1.4,
      loot: 1.2,
      tool: 1.1,
      container: 0.8,
      weapon: 0.3,
      equipment: 0.3
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.1, maxGp: 500 },
    signature: [{ name: "Herbalism Kit", qty: 1 }, { name: "Healer's Kit", qty: 3 }, { name: "Potion of Healing", qty: 2 }],
    buyMod: 0.95, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The {signage} Sprig", "{proprietor}, Herbalist", "{locale} Green Door"],
      descriptions: ["Drying bundles hang from every beam.", "It smells of crushed leaves and patience."]
    }
  },
  {
    id: "temple", label: "Temple",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/church.webp",
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: ["consumable", "equipment", "loot", "tool"],
    keywords: {
      boost: { holy: 5, sacred: 4, blessed: 4, priest: 4, incense: 3, symbol: 3, healer: 3, reliquary: 3, censer: 2 },
      block: ["poison", "cursed", "bane", "thieves"]
    },
    trades: {
      consumable: 1.2,
      loot: 1.1,
      tool: 0.9,
      equipment: 0.6,
      weapon: 0.5,
      container: 0.8
    },
    rarityCurve: "martial", priceBand: { minGp: 0.5, maxGp: null },
    signature: [{ name: ["Flask of Holy Water", "Holy Water (flask)", "Holy Water"], qty: 4 }, { name: "Priest's Pack", qty: 1 }, { name: "Healer's Kit", qty: 2 },
      // For holy water and wards (0.184.0): the module's own (module-items.js), as no compendium has it.
      { name: "Powdered Silver", qty: 12, optional: true }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The Shrine of {oath}", "{locale} Temple Almonry", "The {signage} Reliquary"],
      descriptions: ["Offerings more than purchases, but coin is accepted.", "Cool stone, candle smoke, and a collection box by the door."]
    }
  },
  {
    id: "magic-shop", label: "Magic Shop",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/wizard-castle.webp",
    // Takes commissions: this trade works metal and stone to order.
    commissions: true,
    // Harvested parts this trade can work into a finished good.
    works: ["ether", "embers", "living brine", "ice shard", "crystal shard", "mote", "dust", "organ", "heart", "eye", "blood", "brain", "essence", "core", "heartwood", "nucleus",
      "spellward gland", "gills", "clinging pads", "spring tendon", "mimic skin", "shifting ichor", "blink gland",
      "vanishing gland", "regenerating flesh", "frost pads", "ink sac", "ectoplasm", "siege sinew", "pliant gel",
      "darksight gland", "umbral skin", "psionic node", "wind pinion", "glow gland"],
    itemTypes: ["consumable", "equipment", "weapon", "loot", "container", "tool"],
    keywords: {
      boost: { wand: 5, staff: 4, rod: 4, ring: 3, amulet: 3, cloak: 3, bag: 3, orb: 3, arcane: 4, scroll: 3 },
      block: ["rations", "torch", "bedroll"]
    },
    trades: {
      weapon: 1.2,
      equipment: 1.2,
      consumable: 1.2,
      loot: 1.1,
      container: 1.1,
      tool: 0.6
    },
    rarityCurve: "arcane", priceBand: { minGp: 10, maxGp: null },
    signature: [{ name: "Potion of Healing", qty: 2 }],
    buyMod: 1.2, sellMod: 0.4, genericMagic: true, scrolls: true, cursedDiscount: false,
    naming: {
      patterns: ["The {signage} Sigil", "{proprietor}'s Curiosities", "{locale} Arcanum"],
      descriptions: ["Nothing on these shelves is labelled, and the keeper knows every piece by heart.", "The air has a faint charge, like the moment before a storm."]
    }
  },
  {
    id: "scribe", label: "Scribe",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/sundries/books/book-worn-brown.webp",
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: ["consumable", "loot", "tool", "container"],
    keywords: {
      boost: { ink: 4, parchment: 4, paper: 4, quill: 3, book: 4, scroll: 5, case: 2, calligrapher: 4, map: 2 },
      block: ["sword", "armor", "armour", "shield", "potion"]
    },
    trades: {
      loot: 1.3,
      consumable: 1.2,
      tool: 1.2,
      container: 1.0,
      weapon: 0.3,
      equipment: 0.3
    },
    rarityCurve: "arcane", priceBand: { minGp: 0.05, maxGp: null },
    signature: [{ name: ["Ink Bottle", "Ink (1 ounce bottle)", "Ink"], qty: 5 }, { name: ["Parchment (one sheet)", "Parchment"], qty: 20 }, { name: "Calligrapher's Supplies", qty: 1 }],
    buyMod: 1.05, sellMod: 0.45, scrolls: true, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}, Scrivener", "The {signage} Quill", "{locale} Scriptorium"],
      descriptions: ["Ink, dust, and the particular silence of a room full of paper.", "Copies made while you wait, for a price that reflects the waiting."]
    }
  },
  {
    id: "tavern", label: "Tavern",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/tavern.webp",
    // A taproom buys kitchen stock: flour and salt and pepper for the pot.
    // Without this the trade goods pack is closed to it, and dnd5e ships no
    // ale, wine, beer, bread or cheese of its own -- measured, the SRD has
    // none of those words at all -- so the only consumables left to fill the
    // shelves with were spellbooks and ink.
    //
    // Staples and spices only. Livestock is deliberately absent: an earlier
    // live run put an ox behind the bar, which is what closed this to trade
    // goods in the first place.
    tradeGoods: ["staple", "spice"],
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: ["consumable", "loot", "container"],
    keywords: {
      // The drink words stay even though no shipped pack has them, because a
      // world that adds its own ale should see it reach the bar first.
      boost: {
        ale: 5, wine: 5, mead: 5, beer: 4, cider: 4, mug: 3, flagon: 3,
        rations: 4, meal: 4, bread: 3, cheese: 3, tankard: 3, bottle: 2,
        jug: 2, barrel: 2, cask: 2,
        // The raw food the trade goods pack actually ships.
        flour: 3, wheat: 2, salt: 3, pepper: 3
      },
      // A taproom is not a scriptorium. Left unblocked, "loot" swept in
      // spellbooks, prayer books and ink bottles, which is what every tavern
      // in one campaign's build came out selling.
      // Both ink words are spelled out rather than blocking "ink", because
      // that is a substring of "drink" and would shut out a world's own ale.
      block: ["sword", "armor", "armour", "shield", "wand", "scroll",
              "book", "ink pen", "ink bottle", "parchment", "quill", "paper",
              "arrow", "bolt", "quiver"]
    },
    trades: {
      consumable: 1.3,
      container: 0.9,
      loot: 0.8,
      tool: 0.7,
      weapon: 0.4,
      equipment: 0.4
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.01, maxGp: 100 },
    // Optional, because a world whose packs carry no trade goods should still
    // get a tavern rather than a warning it cannot act on.
    signature: [
      { name: ["Rations (1 day)", "Rations"], qty: 12 },
      { name: "Flour", qty: 6, optional: true },
      { name: "Salt", qty: 3, optional: true },
      { name: "Tankard", qty: 8, optional: true }
    ],
    buyMod: 1.15, sellMod: 0.35, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The {signage} Tankard", "The {foe} & Firkin", "{proprietor}'s Taproom", "The {signage} Rest"],
      descriptions: ["Warm, loud, and not especially clean.", "The good stuff is under the counter, as it always is."]
    }
  },
  {
    id: "stable", label: "Stable",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/stables-horses.webp",
    // Raw stock this trade would have on the shelf. See GB_TRADE_KINDS.
    tradeGoods: ["livestock", "staple"],
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: ["loot", "equipment", "consumable", "tool", "container"],
    keywords: {
      boost: {
        saddle: 5, bit: 3, bridle: 4, barding: 4, feed: 3, harness: 3, horseshoe: 2, stable: 4,
        // Land vehicles. No compendium ships these, so the module supplies them;
        // see module-items.js.
        cart: 5, wagon: 5, carriage: 4, chariot: 4, sled: 4,
        // Livestock, which is the other half of what a stable deals in.
        sheep: 3, goat: 3, chicken: 3, pig: 3
      },
      block: ["potion", "scroll", "wand", "sword"]
    },
    trades: {
      equipment: 1.2,
      loot: 1.2,
      consumable: 1.1,
      tool: 1.0,
      container: 1.0,
      weapon: 0.4
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.1, maxGp: 1000 },
    // Optional: the 2024 SRD ships no tack whatsoever, while 2014 has saddles,
    // bridles and feed. Marked optional so a modern world does not warn about
    // the absence of something it could never supply.
    signature: [
      // Supplied by the module, so these always resolve in any world.
      { name: "Cart", qty: 1 },
      { name: "Wagon", qty: 1 },
      { name: ["Saddle, Riding", "Riding Saddle", "Saddle"], qty: 2, optional: true },
      { name: ["Feed (per day)", "Animal Feed", "Feed"], qty: 20, optional: true }
    ],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{locale} Stables", "The {signage} Bit", "{proprietor}'s Yard"],
      descriptions: ["Straw, leather and the patient breathing of large animals.", "Everything smells faintly of horse. Including, eventually, you."]
    }
  },
  {
    id: "jeweler", label: "Jeweler",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/commodities/gems/gem-faceted-radiant-red.webp",
    // Raw stock this trade would have on the shelf. See GB_TRADE_KINDS.
    // Gems are the counter itself, not a sideline: the module supplies them
    // because no installed pack has a single gemstone in it.
    tradeGoods: ["metal", "gem"],
    // Takes commissions: this trade works metal and stone to order.
    commissions: true,
    // Harvested parts this trade can work into a finished good.
    works: ["crystal shard", "coral", "feather", "scale", "bone dust", "heart", "eye", "core"],
    itemTypes: ["loot", "equipment", "tool", "container"],
    keywords: {
      boost: { gem: 5, jewel: 5, ring: 4, amulet: 4, necklace: 4, silver: 3, gold: 3, pearl: 3, jeweler: 4, circlet: 3 },
      // "mail" earns its place: the `ring` boost matches "Ring Mail" as a
      // substring, and a live hamlet jeweler came back selling Ring Mail,
      // Mithral Ring Mail and Adamantine Ring Mail. None of those say "armour"
      // in the name, so the existing blocks never saw them.
      block: ["rations", "torch", "rope", "sword", "armor", "armour", "mail"]
    },
    trades: {
      loot: 1.5,
      equipment: 1.2,
      tool: 1.0,
      container: 0.8,
      weapon: 0.4,
      consumable: 0.4
    },
    rarityCurve: "arcane", priceBand: { minGp: 5, maxGp: null },
    // Supplied by the module, so these resolve in any world. Deliberately the
    // two cheapest stones: a signature bypasses the wealth ceiling, and a
    // hamlet's jeweler must not be handed a 1,000 gp emerald.
    signature: [
      { name: "Jeweler's Tools", qty: 1 },
      { name: "Turquoise", qty: 4 },
      { name: "Moonstone", qty: 2 }
    ],
    buyMod: 1.25, sellMod: 0.4, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor} & Kin, Jewellers", "The {signage} Setting", "{locale} Goldsmith"],
      descriptions: ["Small things, lit carefully, priced accordingly.", "A counter of glass and a guard who is not pretending to be a clerk."]
    }
  },
  {
    id: "traveling-peddler", label: "Traveling Peddler",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/wagon.webp",
    // Raw stock this trade would have on the shelf. See GB_TRADE_KINDS.
    tradeGoods: ["cloth", "spice"],
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: GB_MUNDANE_TYPES,
    keywords: { boost: { rope: 2, oil: 2, trinket: 3, charm: 3, pot: 2, needle: 2, ribbon: 2, linen: 2, salt: 2 }, block: [] },
    trades: {
      weapon: 0.9,
      equipment: 0.9,
      consumable: 0.9,
      tool: 0.9,
      loot: 0.9,
      container: 0.9
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.01, maxGp: 400 },
    signature: [],
    buyMod: 1.2, sellMod: 0.45, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Cart", "The Wandering {trade}", "{proprietor}, Pedlar"],
      descriptions: ["A cart, a tarpaulin, and an unreasonable amount of stock.", "Here today. Emphatically not here tomorrow."]
    }
  },
  {
    id: "exotic-bazaar", label: "Exotic Bazaar",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/wood-stall.webp",
    // Raw stock this trade would have on the shelf. See GB_TRADE_KINDS.
    // Gems belong here as much as anywhere: this is the trade that deals in
    // "the usual and the unusual", and portable wealth is the unusual thing a
    // far-travelled merchant actually carries.
    tradeGoods: ["spice", "cloth", "gem"],
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: GB_MUNDANE_TYPES,
    keywords: {
      boost: { exotic: 4, silk: 3, spice: 3, incense: 3, ivory: 3, foreign: 3, censer: 2, figurine: 3, idol: 3, saffron: 3, cinnamon: 2 },
      block: ["rations", "torch"]
    },
    trades: {
      loot: 1.3,
      container: 1.2,
      consumable: 1.1,
      equipment: 1.1,
      weapon: 1.0,
      tool: 1.0
    },
    rarityCurve: "arcane", priceBand: { minGp: 1, maxGp: null },
    signature: [],
    buyMod: 1.3, sellMod: 0.4, genericMagic: true, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The {signage} Caravanserai", "{locale} Bazaar", "{proprietor}'s Far Goods"],
      descriptions: ["Half of this has no name in any language spoken here.", "Colour, noise, and prices that begin as an opening offer."]
    }
  },

  // ── the three sharpened themes ────────────────────────────────────────────

  {
    id: "black-market", label: "Black Market",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/sewer-entrance.webp",
    // Deals in goods with a history, and does not ask about it.
    launders: true,
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: GB_MUNDANE_TYPES,
    keywords: {
      boost: { poison: 5, thieves: 4, forgery: 4, disguise: 3, smuggler: 4, stolen: 4, vial: 2, lockpick: 4, contraband: 5 },
      block: ["holy", "sacred", "blessed", "priest"]
    },
    trades: {
      weapon: 1.2,
      consumable: 1.2,
      equipment: 1.1,
      loot: 1.1,
      tool: 1.1,
      container: 1.0
    },
    rarityCurve: "arcane", priceBand: { minGp: 5, maxGp: null },
    signature: [{ name: "Thieves' Tools", qty: 2 }, { name: "Poisoner's Kit", qty: 1 }],
    // Sells contraband TO players at a steep markup, and barely wants their leavings.
    buyMod: 1.6, sellMod: 0.3, genericMagic: true, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The Back Room at the {signage}", "{proprietor}, No Questions", "The {signage} Door"],
      descriptions: ["No sign, no ledger, and no receipts.", "You were not given directions here. You were given a name."]
    }
  },
  {
    id: "fence", label: "Fence",
    // Portable, untraceable and worth more than its weight: a fence deals in
    // gems before it deals in anything else.
    tradeGoods: ["gem"],
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/warehouse-barn-crates.webp",
    // Deals in goods with a history, and does not ask about it.
    launders: true,
    // Harvested parts this trade can work into a finished good.
    works: [],
    itemTypes: GB_MUNDANE_TYPES,
    keywords: {
      boost: { stolen: 3, trinket: 3, gem: 3, jewel: 3, silver: 2, ring: 2, art: 3 },
      block: ["holy", "sacred", "blessed"]
    },
    trades: {
      weapon: 1.0,
      equipment: 1.0,
      consumable: 1.0,
      tool: 1.0,
      loot: 1.0,
      container: 1.0
    },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [],
    // The mirror of the black market: buys FROM players well, stocks little.
    buyMod: 1.1, sellMod: 0.85, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor} Buys Anything", "The {signage} Pawn", "{locale} Exchange"],
      descriptions: ["Buys briskly. Sells reluctantly, and only what has not moved on.", "The shelves are thin because the stock does not stay long."]
    }
  },
  {
    id: "necromancers-curio", label: "Necromancer's Curio",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/graveyard.webp",
    // Harvested parts this trade can work into a finished good.
    works: ["grave flesh", "ether", "bone", "bone dust", "organ", "ichor", "heart", "essence"],
    itemTypes: GB_MUNDANE_TYPES,
    keywords: {
      boost: { bone: 5, grave: 5, skull: 4, cursed: 5, unholy: 5, shroud: 4, corpse: 4, black: 3, bane: 4, sacrifice: 4, vicious: 3, berserker: 3 },
      // Nothing consecrated will sit on these shelves.
      block: ["holy", "sacred", "blessed", "priest", "consecrat"]
    },
    trades: {
      loot: 1.4,
      consumable: 1.3,
      weapon: 1.0,
      equipment: 1.0,
      container: 0.9,
      tool: 0.5
    },
    rarityCurve: "arcane", priceBand: { minGp: 5, maxGp: null },
    signature: [],
    buyMod: 1.15, sellMod: 0.5, genericMagic: true, scrolls: true,
    // The only theme that inverts price: cursed stock is marked *down*, because
    // the discount is the trap. See gbCursedPrice in generator.js.
    cursedDiscount: true,
    naming: {
      patterns: ["{proprietor}'s Curio", "The {signage} Ossuary", "The Cabinet of {power}"],
      descriptions: ["Everything is priced fairly. That is the first thing that should worry you.", "Bone, jet and wax, and one shelf the owner does not discuss."]
    }
  }
];

/**
 * Party level to tier. Clamped, because a GM typing 0 or 25 should get a shop,
 * not an undefined weight row.
 * @param {number} level
 * @returns {number} 1..4
 */
function gbTierForLevel(level) {
  const l = Math.max(1, Math.min(20, Math.floor(Number(level) || 1)));
  if (l <= 4) return 1;
  if (l <= 10) return 2;
  if (l <= 16) return 3;
  return 4;
}

/**
 * Final rarity weight: the tier gate multiplied by the theme's emphasis.
 * A zero from the gate survives multiplication, which is what makes the gate hard.
 * @param {number} tier  1..4
 * @param {string} curveName
 * @param {string} rarity
 * @returns {number}
 */
function gbRarityWeight(tier, curveName, rarity) {
  const gate = GB_TIER_WEIGHTS[tier]?.[rarity];
  const curve = GB_RARITY_CURVES[curveName]?.[rarity];
  if (!gate || curve === undefined) return 0;
  return gate * curve;
}

/**
 * A theme, with the GM's edits merged on, as a deep copy.
 *
 * The copy is not politeness: the generator and the setting-pack overlay both
 * mutate the theme they are handed, and a shallow reference would let one shop's
 * generation quietly rewrite the built-in for the rest of the session.
 *
 * @param {string} themeId
 * @param {Object<string, object>} overrides  keyed by theme id
 * @returns {object|null}
 */
function gbResolveTheme(themeId, overrides) {
  // The world's own types first, then the other game's, so a shop made under
  // one keeps its type if the world changes game (0.137.0).
  const patch = overrides?.[themeId];
  // A GM's own type wins over the other game's shipped one of the same name:
  // a fantasy GM's "Outfitter" stays theirs (review, 0.137.1).
  const base = gbThemeRegistry().find(t => t.id === themeId)
    ?? (patch?.custom ? null : gbAllShippedThemes().find(t => t.id === themeId));

  // A theme with no built-in counterpart is one the GM invented, and is resolved
  // from the general store's shape so a custom theme only has to say what makes
  // it different rather than restate an entire schema. Returning null here was
  // a hard ceiling: the editor could change the sixteen and never add a
  // seventeenth.
  if (!base) {
    if (!patch) return null;
    // The GM's own fields stand whole (0.138.0): merged key by key, a keyword
    // or item kind they left out came back from the starting theme, and a
    // theme an LLM wrote stocked the general store's rope. What the shop
    // trades in is theirs alone; what they left out to tune (prices, curve,
    // names) comes from the starting theme.
    const seed = gbThemeRegistry().find(t => t.id === gbCustomThemeSeed());
    const own = structuredClone(patch);
    const theme = { ...structuredClone(seed), ...own };
    for (const key of GB_CUSTOM_THEME_OWN_FIELDS) if (!(key in own)) delete theme[key];
    // Tuning a GM gave in part keeps the starting theme's other entries: a
    // naming with patterns alone still has descriptions (review, 0.138.0).
    for (const key of ["naming", "priceBand", "trades"]) {
      const mine = own[key];
      const base = seed?.[key];
      if (mine && base && typeof mine === "object" && typeof base === "object" && !Array.isArray(mine) && !Array.isArray(base)) {
        theme[key] = { ...structuredClone(base), ...mine };
      }
    }
    theme.id = themeId;
    theme.custom = true;
    return theme;
  }

  const theme = structuredClone(base);
  if (patch) gbDeepMerge(theme, structuredClone(patch));
  return theme;
}

/**
 * A stable id from a theme's name.
 *
 * Ids end up in shop flags and setting-pack overlays, so they have to be
 * predictable and safe: lowercase, hyphenated, no punctuation.
 *
 * @param {string} label
 * @returns {string}
 */
function gbThemeIdFromLabel(label) {
  const id = String(label ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return id || `theme-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Every theme available: the shipped sixteen plus whatever the GM invented.
 * @param {Object<string, object>} [overrides]
 * @returns {object[]}
 */
function gbAllThemes(overrides) {
  const registry = gbThemeRegistry();
  const custom = Object.keys(overrides ?? {})
    .filter(id => !registry.some(t => t.id === id))
    .map(id => gbResolveTheme(id, overrides))
    .filter(Boolean);
  return [...registry.map(t => gbResolveTheme(t.id, overrides)), ...custom];
}

/**
 * Every theme this build knows, shipped and registered.
 *
 * Explicit registration rather than a later script pushing into GB_THEMES: the
 * loot themes live in their own file, and a const array quietly mutated at load
 * time is exactly the coupling that makes load order load-bearing.
 *
 * @returns {object[]}
 */
function gbThemeRegistry() {
  return [...gbShippedThemes(), ...GB_REGISTERED_THEMES];
}

/**
 * Add themes from another file. Idempotent, so a reload does not double them.
 * @param {object[]} themes
 */
function gbRegisterThemes(themes) {
  for (const theme of themes ?? []) {
    if (!theme?.id) continue;
    if (gbThemeRegistry().some(t => t.id === theme.id)) continue;
    GB_REGISTERED_THEMES.push(theme);
  }
}

/** sw5e-module's own item art, for an SW5E shop's face. */
const GB_SW5E_ICONS = "modules/sw5e-module/icons/packs";

/**
 * The shop types of an SW5E world (0.137.0), shown instead of the fantasy ones
 * while it plays Star Wars. Built from sw5e-module's own packs: SW5E's
 * blasters, vibroweapons and lightweapons are all weapons, and its enhanced
 * gear mostly loot, so each names the kinds it sells within a type
 * (`subtypes`, weight = how much it favours them; see gbThemeKinds). None
 * takes commissions, works monster parts or sells scrolls: shops first.
 */
const GB_SW5E_THEMES = [
  {
    id: "arms-dealer", label: "Arms dealer", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Simple%20Blasters/BlasterPistol.webp`,
    commissions: false, works: [],
    itemTypes: ["weapon", "consumable", "loot"],
    subtypes: {
      weapon: { simplebl: 3, martialbl: 3, exoticbl: 3 },
      consumable: { ammo: 2 },
      loot: { blaster: 2 }
    },
    keywords: {
      boost: { blaster: 3, rifle: 2, pistol: 2, carbine: 2, "power cell": 3, cartridge: 1, scope: 1 },
      block: []
    },
    trades: { weapon: 1.4, consumable: 1.1, loot: 1.0, equipment: 0.7, tool: 0.6, container: 0.6 },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [{ name: "Blaster pistol", qty: 2 }, { name: "Blaster rifle", qty: 1 }, { name: "Power cell", qty: 20 },
                { name: "Holster", qty: 2, optional: true }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Blasters", "The {signage} Armory", "{locale} Arms Exchange", "{proprietor} & Sons, Arms"],
      descriptions: ["Racks of blasters under a hum of charging power cells.", "A test range out back, and the smell of ozone in the front.", "Every weapon here has a serial number, or had one."]
    }
  },
  {
    id: "blade-smith", label: "Blade smith", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Martial%20Vibroweapons/Vibroblade.webp`,
    commissions: false, works: [],
    itemTypes: ["weapon", "loot"],
    subtypes: {
      weapon: { simplevw: 3, martialvw: 3, exoticvw: 3, simplelw: 2, martiallw: 2, exoticlw: 2 },
      loot: { vibroweapon: 2, lightweapon: 1 }
    },
    keywords: {
      boost: { vibro: 3, blade: 2, sword: 2, saber: 1, staff: 1, knife: 2, dagger: 2, oscillator: 1 },
      block: []
    },
    trades: { weapon: 1.4, loot: 1.0, equipment: 0.7, tool: 0.7, consumable: 0.5, container: 0.6 },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [{ name: "Vibroblade", qty: 2 }, { name: "Vibrodagger", qty: 3 }, { name: "Techblade", qty: 1 }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Edge", "The {signage} Blade", "{locale} Vibroworks", "{proprietor}, Bladesmith"],
      descriptions: ["The whine of an oscillator being tuned, over and over.", "Blades on the wall, each one humming faintly.", "A whetstone nobody has needed in a thousand years, kept for luck."]
    }
  },
  {
    id: "sw-armorer", label: "Armorer", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Armor/PHB/CombatSuit.webp`,
    commissions: false, works: [],
    itemTypes: ["equipment", "loot"],
    subtypes: {
      equipment: { light: 3, medium: 3, heavy: 3, shield: 3 },
      loot: { armor: 2 }
    },
    keywords: {
      boost: { armor: 3, shield: 3, suit: 2, plating: 2, weave: 2, mesh: 2, reinforcement: 1 },
      block: []
    },
    trades: { equipment: 1.5, loot: 1.0, weapon: 0.8, tool: 0.8, consumable: 0.4, container: 0.6 },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [{ name: "Combat suit", qty: 2 }, { name: "Light physical shield", qty: 2 }, { name: "Mesh armor", qty: 1 }],
    buyMod: 1.05, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Plate", "The {signage} Shell", "{locale} Armor & Shields", "{proprietor}, Armorsmith"],
      descriptions: ["Suits of armor stand in rows like a silent garrison.", "A shield generator flickers on the counter, for demonstration.", "Every plate here has stopped a bolt, or so the keeper says."]
    }
  },
  {
    id: "droid-shop", label: "Droid shop", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Modifications/DroidMod.webp`,
    commissions: false, works: [],
    itemTypes: ["loot", "tool", "consumable", "equipment"],
    subtypes: {
      loot: { droidcustomization: 4, gear: 0 },
      tool: { kit: 0, art: 0, "": 0 },
      consumable: { "": 0, medical: 0, technology: 0 },
      equipment: { trinket: 0 }
    },
    keywords: {
      boost: { droid: 4, protocol: 3, repair: 4, mechanic: 4, astrotech: 4, battery: 3, cybertech: 2, constructor: 2,
               tinker: 2, "power belt": 2, "fusion cutter": 3, binders: 1, tool: 1 },
      block: ["medpac", "vitapac", "prosthesis"]
    },
    trades: { loot: 1.3, tool: 1.3, consumable: 1.0, equipment: 1.0, weapon: 0.6, container: 0.7 },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [{ name: "Mechanic's kit", qty: 1 }, { name: "Repair kit", qty: 4 }, { name: "Emergency battery", qty: 6 },
                { name: "Astrotech's implements", qty: 1 }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Droids", "The {signage} Circuit", "{locale} Droid Works", "{proprietor}, Droidsmith"],
      descriptions: ["Half-built droids hang from hooks, beeping at nobody.", "A protocol droid at the counter insists it is not for sale.", "Spare parts in bins, sorted by a system only the keeper understands."]
    }
  },
  {
    id: "medcenter", label: "Medcenter", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Medical/Medpac.webp`,
    commissions: false, works: [],
    itemTypes: ["consumable", "tool", "loot", "equipment"],
    subtypes: {
      consumable: { medical: 4, substance: 1, "": 0 },
      tool: { kit: 0 },
      loot: { cybernetic: 2 },
      equipment: { trinket: 0 }
    },
    keywords: {
      boost: { medpac: 4, vitapac: 3, trauma: 4, antitox: 4, stim: 2, adrenal: 2, prosthesis: 3, bioanalysis: 3,
               biochemist: 3, respirat: 2, enhancement: 1 },
      block: ["repair kit", "battery", "spice", "glitterstim", "andris", "giggledust", "deuterium", "karrak", "grog", "brew", "muon"]
    },
    trades: { consumable: 1.4, tool: 1.1, loot: 1.1, equipment: 0.9, weapon: 0.4, container: 0.7 },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [{ name: "Medpac", qty: 4 }, { name: "Traumakit", qty: 3 }, { name: "Antitoxkit", qty: 1 }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Clinic", "The {signage} Medcenter", "{locale} Bacta Station", "{proprietor}, Medic"],
      descriptions: ["Clean, white and smelling faintly of bacta.", "A medical droid hovers over the counter, eager to help.", "The waiting room is full; the shelves, less so."]
    }
  },
  {
    id: "tech-shop", label: "Tech shop", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Data%20Recording%20and%20Storage/Datapad.webp`,
    commissions: false, works: [],
    itemTypes: ["loot", "equipment", "consumable", "tool"],
    subtypes: {
      loot: { wristpad: 2, focusgenerator: 2, gear: 1 },
      equipment: { wristpad: 3, focusgenerator: 3, trinket: 0 },
      consumable: { technology: 3 },
      tool: { kit: 0, art: 0 }
    },
    keywords: {
      boost: { datapad: 4, commlink: 4, wristpad: 3, spike: 3, slicer: 3, security: 2, jammer: 3, chronometer: 2, scanner: 3,
               holo: 2, datacard: 2, glowrod: 1, "focus generator": 2, gadgeteer: 2, "power belt": 2, audiotech: 2 },
      block: ["medpac", "prosthesis", "rations"]
    },
    trades: { loot: 1.3, equipment: 1.2, consumable: 1.1, tool: 1.2, weapon: 0.6, container: 0.7 },
    rarityCurve: "martial", priceBand: { minGp: 1, maxGp: null },
    signature: [{ name: "Datapad", qty: 2 }, { name: "Commlink", qty: 3 }, { name: "Wristpad", qty: 1 }, { name: "Slicer's kit", qty: 1 }],
    buyMod: 1.05, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Tech", "The {signage} Chip", "{locale} Electronics", "{proprietor} Data & Comms"],
      descriptions: ["Holoscreens on every wall, all showing something different.", "Datapads stacked like bricks, and a slicer's terminal in the back.", "The keeper is wired into three conversations at once."]
    }
  },
  {
    id: "outfitter", label: "Outfitter", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Storage/Backpack.webp`,
    commissions: false, works: [],
    itemTypes: ["container", "loot", "equipment", "consumable", "tool"],
    subtypes: {
      container: { "": 2 },
      loot: { gear: 2, clothing: 0 },
      equipment: { clothing: 2, trinket: 0 },
      consumable: { food: 2, "": 0 },
      tool: { kit: 0 }
    },
    keywords: {
      boost: { backpack: 3, pack: 2, bedroll: 3, rations: 3, canteen: 3, glowrod: 3, fibercord: 3, shelter: 2, tent: 2,
               respirator: 2, clothes: 2, boots: 2, belt: 1, blanket: 2, pouch: 2, crate: 1, raft: 1, "space suit": 2,
               commlink: 1, "fusion cutter": 2, "fire extinguisher": 2, scavenging: 2, trapper: 1, chef: 1 },
      block: ["prosthesis", "detonator"]
    },
    trades: { container: 1.2, loot: 1.1, equipment: 1.1, consumable: 1.1, tool: 1.0, weapon: 0.7 },
    rarityCurve: "mundane", priceBand: { minGp: 0.01, maxGp: null },
    signature: [{ name: "Backpack", qty: 2 }, { name: "Field rations", qty: 10 }, { name: "Canteen", qty: 4 },
                { name: "Glowrod", qty: 5 }, { name: "Bedroll", qty: 2 }, { name: "Fibercord cable, 50 ft (rolled)", qty: 2 }],
    buyMod: 1.0, sellMod: 0.5, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["{proprietor}'s Outfitters", "The {signage} Supply", "{locale} Provisions", "{proprietor} & Co., Outfitters"],
      descriptions: ["Everything a spacer needs, and most of it dusty.", "Crates of rations stacked to the ceiling, and a droid counting them.", "Cheap, cheerful and cash only."]
    }
  },
  {
    id: "cantina", label: "Cantina", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Gaming%20Set/SabaccDeck.webp`,
    commissions: false, works: [],
    itemTypes: ["consumable", "tool", "container"],
    subtypes: {
      consumable: { food: 3, substance: 2 },
      tool: { game: 3, music: 3 },
      container: { "": 0 }
    },
    keywords: {
      boost: { grog: 4, brew: 4, ale: 3, rations: 2, sabacc: 4, pazaak: 4, dejarik: 3, horn: 2, "muon gold": 3, tihaar: 3,
               bottle: 3, flask: 3, tankard: 3, jug: 2, pitcher: 3, cilona: 2, raava: 2 },
      block: ["stim", "adrenal", "glitterstim", "andris", "giggledust", "deuterium", "karrak"]
    },
    trades: { consumable: 1.3, tool: 1.1, container: 1.0, loot: 0.8, equipment: 0.6, weapon: 0.5 },
    rarityCurve: "mundane", priceBand: { minGp: 0.01, maxGp: null },
    signature: [{ name: "Spicebrew", qty: 6 }, { name: "Novanian grog", qty: 6 }, { name: "Sabacc deck", qty: 2 },
                { name: "Pazaak deck", qty: 1 }, { name: "Tankard", qty: 4 }],
    buyMod: 1.0, sellMod: 0.4, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The {signage} Cantina", "{proprietor}'s Place", "{locale} Spaceport Cantina", "The {signage} Bar & Grill"],
      descriptions: ["A wretched hive of scum and villainy, with a decent band.", "No droids, says the sign; the bartender is one.", "Sabacc in the back, trouble at the bar."]
    }
  },
  {
    id: "black-market", label: "Black market", game: "sw5e",
    img: `${GB_SW5E_ICONS}/Explosive/ThermalDetonator.webp`,
    // Deals in goods with a history, and does not ask about it.
    launders: true,
    commissions: false, works: [],
    itemTypes: ["consumable", "weapon", "tool", "loot", "equipment", "container"],
    subtypes: {
      consumable: { explosive: 3, poison: 4, substance: 1, technology: 3 },
      weapon: { exoticbl: 2, exoticvw: 2, exoticlw: 2, simplebl: 0, martialbl: 0, simplevw: 0, martialvw: 0 },
      tool: { kit: 0 },
      loot: { augment: 2, cybernetic: 1, blaster: 0, gear: 0 },
      equipment: { trinket: 0, clothing: 0 },
      container: { "": 0 }
    },
    keywords: {
      boost: { "thermal detonator": 5, poison: 4, glitterstim: 4, spice: 3, andris: 3, giggledust: 3, karrak: 3, slicer: 4,
               spike: 3, forgery: 4, disguise: 3, smuggle: 4, stealth: 3, clandestine: 3, hidden: 3, disguised: 3,
               grenade: 2, mine: 2, charge: 1, binders: 2, security: 2, "comm jammer": 3, spicer: 3, poisoner: 4 },
      block: ["medpac", "bacta"]
    },
    trades: { consumable: 1.2, weapon: 1.2, tool: 1.1, loot: 1.1, equipment: 1.1, container: 1.0 },
    rarityCurve: "arcane", priceBand: { minGp: 5, maxGp: null },
    signature: [{ name: "Thermal detonator", qty: 1 }, { name: "Poison", qty: 2 }, { name: "Glitterstim", qty: 2 },
                { name: "Slicer's kit", qty: 1 }],
    // Sells contraband TO players at a steep markup, and barely wants their leavings.
    buyMod: 1.6, sellMod: 0.3, scrolls: false, cursedDiscount: false,
    naming: {
      patterns: ["The Back Room at the {signage}", "{proprietor}, No Questions", "The {signage} Door", "{proprietor}'s Hold"],
      descriptions: ["No sign, no ledger, and no receipts.", "You were not given directions here. You were given a name.", "Crates marked as medical supplies. They are not."]
    }
  }
];

/** The shop types of the game this world plays: SW5E's or the fantasy ones. */
function gbShippedThemes() {
  return gbThemesSw5e() ? GB_SW5E_THEMES : GB_THEMES;
}

/** Every shipped theme of both games, the world's own first (a shared id is the world's). */
function gbAllShippedThemes() {
  return gbThemesSw5e() ? [...GB_SW5E_THEMES, ...GB_THEMES] : [...GB_THEMES, ...GB_SW5E_THEMES];
}

/** A new shop's type unless the GM picks one: the everyday shop of the world's game. */
function gbDefaultShopTheme() {
  return gbThemesSw5e() ? "outfitter" : GB_CUSTOM_THEME_SEED;
}

/** What a GM's own shop type starts from: the world's everyday shop. */
function gbCustomThemeSeed() {
  return gbDefaultShopTheme();
}

/**
 * Recursive merge that treats arrays as replacements rather than concatenations.
 * A GM editing a signature list means "these items", not "these as well as mine".
 * @param {object} target  mutated
 * @param {object} patch
 * @returns {object} target
 */
function gbDeepMerge(target, patch) {
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (v && typeof v === "object" && !Array.isArray(v) &&
        target[k] && typeof target[k] === "object" && !Array.isArray(target[k])) {
      gbDeepMerge(target[k], v);
    } else {
      target[k] = v;
    }
  }
  return target;
}

/**
 * Public surface.
 *
 * Top-level `const` in a classic script lands in the global *lexical* scope, not
 * on globalThis. Later scripts can still see it, but nothing can enumerate it and
 * the test harness cannot reach it. Exporting explicitly documents what this file
 * offers and keeps the sandbox honest about it.
 */
Object.assign(globalThis, {
  GB_TRADE_KINDS, GB_RAW_SUBTYPES, GB_RARITIES, GB_TIER_WEIGHTS, GB_RARITY_CURVES, GB_WEALTH, GB_WEALTH_SW5E, GB_THEMES, GB_SW5E_THEMES,
  GB_RARITY_FALLBACK_GP, GB_SW5E_RARITY_VALUE_CR, GB_CUSTOM_THEME_SEED, GB_REGISTERED_THEMES
});

(globalThis.GB_RAN ??= new Set()).add("scripts/themes.js");
