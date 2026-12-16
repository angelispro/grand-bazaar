/**
 * grand-bazaar | upgrade.js
 *
 * What a weapon can become, and what it costs to get there.
 *
 * Eligibility is decided by dnd5e's own base-item vocabulary rather than by
 * name. system.type.baseItem says what a thing fundamentally is, and
 * CONFIG.DND5E.weaponIds / armorIds / shieldIds enumerate the values it may
 * take, so a homebrew "Longsword of Bob" is still a longsword and a potion
 * still is not.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

const GB_UPGRADE_DEFAULTS = {
  maxBonus: 3,

  // Pricing.
  tradeInRate: 1.0,
  minimumFeeShare: 0.1,

  // Rushing.
  rushRate: 1.0,
  rushFloorShare: 0.5,

  // Lending a hand. Same margin shape as gbHaggleOutcome.
  helpBaseReduction: 0.10,
  helpMarginStep: 0.05,
  helpMaxReduction: 0.20,
  helpFailureSurcharge: 0.20,

  // The commissioning roll.
  slowMargin: 5,
  slowFactor: 1.5,
  failureFeeShare: 0.5,

  // Flat rather than nested, so every one of them is a field the settings form
  // can render and save like any other. A nested object would have been a
  // tunable nobody could tune without a console.
  // Rare and above sit far above uncommon (the owner's ruling, 2026-10-04):
  // half the DMG's days, and a DC climbing three a rung.
  daysUncommon: 5, daysRare: 25, daysVeryRare: 63, daysLegendary: 125,
  dcUncommon: 13, dcRare: 17, dcVeryRare: 20, dcLegendary: 23
};

/** The rarity each rung of the ladder confers on a weapon or a shield, per the SRD. */
const GB_BONUS_RARITY = { 1: "uncommon", 2: "rare", 3: "veryRare" };

/** And on armour, a rung higher: the DMG's Armor +1 is rare, +3 legendary. */
const GB_ARMOUR_BONUS_RARITY = { 1: "rare", 2: "veryRare", 3: "legendary" };

/**
 * The rarity of a +N item: armour a rung above weapons and shields.
 *
 * @param {number} bonus
 * @param {string} type     the item's document type ("weapon", "equipment")
 * @param {string} subtype  its system.type.value ("heavy", "shield", "martialM")
 * @returns {string}
 */
function gbBonusRarity(bonus, type, subtype) {
  const table = gbUpgradeCategory(subtype, type) === "armour" ? GB_ARMOUR_BONUS_RARITY : GB_BONUS_RARITY;
  return table[Number(bonus)] ?? "uncommon";
}

/** The least a forge charges for a job of each rarity: half its worth floor, as a craft's fee (0.108.0). */
const GB_FORGE_FEE_FLOORS = Object.freeze({ rare: 1000, veryRare: 10000, legendary: 50000 });

/**
 * Weapon families, for reading a magic item's name.
 *
 * Most interesting magic weapons declare no base item at all, because in the
 * rules they are "any sword" or "any weapon": measured against a real SRD, 22
 * of 47 magic weapons had none, including Flame Tongue, Holy Avenger, Dragon
 * Slayer, Frost Brand and Defender. Requiring an exact base-item match
 * therefore excluded precisely the items worth commissioning.
 *
 * So a generic magic weapon is offered for anything, unless its own name
 * names a family, in which case it is offered only within that family. A
 * Hammer of Thunderbolts is not a longsword upgrade.
 */
const GB_WEAPON_FAMILIES = {
  sword: ["longsword", "shortsword", "greatsword", "scimitar", "rapier"],
  blade: ["longsword", "shortsword", "greatsword", "scimitar", "rapier", "dagger"],
  axe: ["handaxe", "battleaxe", "greataxe"],
  hammer: ["lighthammer", "warhammer", "maul"],
  maul: ["maul"],
  mace: ["mace"],
  morningstar: ["morningstar"],
  flail: ["flail"],
  bow: ["shortbow", "longbow"],
  crossbow: ["lightcrossbow", "handcrossbow", "heavycrossbow"],
  staff: ["quarterstaff"],
  spear: ["spear"],
  javelin: ["javelin"],
  trident: ["trident"],
  dagger: ["dagger"],
  glaive: ["glaive"],
  halberd: ["halberd"],
  lance: ["lance"],
  pike: ["pike"],
  club: ["club", "greatclub"],
  sickle: ["sickle"],
  whip: ["whip"],
  dart: ["dart"],
  sling: ["sling"],
  net: []
};

/** dnd5e's armour subtypes. Everything else of type "equipment" is not armour. */
const GB_ARMOUR_SUBTYPES = ["light", "medium", "heavy"];

/**
 * What kind of thing this is, for deciding what it could become.
 *
 * Type alone is not enough. Measured against a real SRD: an Amulet of Health,
 * an Ioun Stone and a suit of plate are all type "equipment", so matching on
 * type offered 326 targets for a breastplate, most of them jewellery.
 *
 * @param {string} subtype  system.type.value
 * @param {string} type     the item type
 * @returns {"weapon"|"natural"|"armour"|"shield"|"other"|"unknown"}
 */
function gbUpgradeCategory(subtype, type) {
  const sub = String(subtype ?? "");
  if (type === "weapon") return sub === "natural" ? "natural" : "weapon";
  if (GB_ARMOUR_SUBTYPES.includes(sub)) return "armour";
  if (sub === "shield") return "shield";
  return sub ? "other" : "unknown";
}

/**
 * Worn, but not where armour goes.
 *
 * SINGULAR only, and checked against the normaliser rather than assumed:
 * gbNormalizeName singularises, so "Boots of Speed" arrives here as
 * "boot of speed" and a list saying "boots" would never match one of them.
 *
 * Deliberately no "ring", "rod", "wand" or "staff". A Ring of X already types
 * itself as a ring and gains nothing from this list, while "Ring Mail" is body
 * armour and reading the first word would file it as jewellery. The other
 * three are weapons often enough that the base item settles them first.
 */
const GB_WORN_ELSEWHERE = Object.freeze([
  "helm", "helmet", "circlet", "crown", "hat", "cap", "hood", "mask", "goggle",
  "lens", "boot", "slipper", "sandal", "glove", "gauntlet", "bracer",
  "vambrace", "belt", "girdle", "cloak", "cape", "mantle", "robe",
  "amulet", "periapt", "necklace", "brooch", "headband"
]);

/**
 * The category a name implies.
 * Adamantine Armor is real armour and says so; Amulet of Health does not.
 *
 * @param {string} name
 * @returns {"armour"|"shield"|"other"|null}
 */
function gbNameCategory(name) {
  const words = new Set(gbNormalizeName(name).split(" "));
  if (words.has("shield")) return "shield";
  // Armour words first, and the order is the point: "Ring Mail" is body
  // armour, and reading it for jewellery before reading it for mail would
  // take a real suit of armour off every list it belongs on.
  for (const word of ["armor", "armour", "mail", "plate", "breastplate"]) {
    if (words.has(word)) return "armour";
  }
  for (const word of GB_WORN_ELSEWHERE) {
    if (words.has(word)) return "other";
  }
  return null;
}

/**
 * Could this catalogue entry be what that item becomes?
 *
 * @param {object} item
 * @param {object} entry
 * @returns {boolean}
 */
function gbTargetSuits(item, entry) {
  const itemCat = gbUpgradeCategory(item?.system?.type?.value, item?.type);
  const entryCat = gbUpgradeCategory(entry?.subtype, entry?.type);

  // A monster's claws are not an upgrade for anybody's sword.
  if (entryCat === "natural") return false;

  // The name is read FIRST when it says something definite, because a subtype
  // is the slot a system files an item under and it is filed loosely, while a
  // name is about that one item. dnd5e types Helm of Brilliance as LIGHT
  // ARMOUR, which is how a shop came to offer it as an upgrade for someone's
  // plate: bring in a breastplate, leave with a hat. A third-party pack that
  // types boots or bracers the same way lands in the same place.
  const named = gbNameCategory(entry?.name);
  if (named) return named === itemCat;

  if (entryCat !== "unknown") return entryCat === itemCat;

  // Nothing to go on either way. A nameless generic weapon is almost always a
  // real one, so it is offered; the same guess on armour would offer every
  // wondrous item in the game, so it is not.
  return itemCat === "weapon";
}

/**
 * Whether a shop of this trade takes commissions at all.
 *
 * Every merchant offered the work until this existed, so a tavern would
 * cheerfully undertake to forge a Holy Avenger. A theme says so for itself,
 * which puts it in the theme editor's JSON alongside everything else a GM can
 * change, including on their own custom themes.
 *
 * @param {object} theme  a resolved theme
 * @returns {boolean}
 */
function gbThemeTakesCommissions(theme) {
  // Never in an SW5E world, whatever the type (0.137.1): commissions are off there.
  if (typeof gbIsSw5e === "function" && gbIsSw5e()) return false;
  return theme?.commissions === true;
}

/**
 * The grandest thing a shop can be asked to make.
 *
 * The same ceiling its own shelves already obey. A hamlet stocks nothing above
 * uncommon, so a hamlet smith manages a +1 and no further, and the party has a
 * reason to carry the work to a city.
 *
 * An empty string means no ceiling, which is what a hand-made merchant gets:
 * the module did not generate it, so inventing a limit for it would only
 * surprise the GM who built it.
 *
 * @param {object} shop         the shop flag
 * @param {object} wealthTable  GB_WEALTH
 * @returns {string} a rarity key, or "" for no ceiling
 */
function gbCommissionCeiling(shop, wealthTable) {
  const tier = (wealthTable ?? {})[shop?.dials?.wealth];
  return String(tier?.maxRarity ?? "");
}

/**
 * The offers a shop of this standing will actually undertake.
 *
 * @param {object[]} options  each carrying a `rarity`
 * @param {string} ceiling    from gbCommissionCeiling; "" allows everything
 * @returns {object[]}
 */
function gbOffersWithinCeiling(options, ceiling) {
  if (!ceiling) return [...(options ?? [])];
  return (options ?? []).filter(o => gbRarityWithin(String(o?.rarity ?? "common"), ceiling));
}

/** How many components a job of each grade asks for. */
const GB_MATERIAL_COUNTS = { common: 1, uncommon: 1, rare: 2, veryRare: 3, legendary: 4 };

/**
 * What a forge works in.
 *
 * A Sun Blade wanting cloves and cinnamon reads no better than an ox. When the
 * work is metal, metal comes first and everything else is only there for
 * variety. Matched whole-word, so a "Silver Ingot" is metal while a
 * "Quicksilver Tonic" is not: a prefix match would read Tinder as tin.
 */
const GB_METAL_COMPONENTS = [
  "iron", "steel", "copper", "tin", "lead", "brass", "bronze", "silver", "gold",
  "platinum", "mithral", "adamantine", "electrum"
];

/**
 * Trade goods a workshop has no use for.
 *
 * The pack is a merchant's inventory, not a forge's: it lists oxen and flour
 * beside platinum and silk. Matched whole-word, so "Oxide" is never read as an
 * ox. These are not banned outright, only pushed to the back, so a catalogue
 * holding nothing else still yields a requirement the GM can edit.
 */
const GB_NON_COMPONENTS = [
  "ox", "oxen", "cow", "cattle", "calf", "bull", "sheep", "lamb", "goat", "pig",
  "swine", "boar", "chicken", "hen", "rooster", "goose", "duck", "horse", "pony",
  "mule", "donkey", "camel", "llama", "flour", "wheat", "barley", "oats", "rice",
  "bread", "cheese", "eggs", "milk"
];

/**
 * How wide a field the components are drawn from, dearest first.
 *
 * The pack of trade goods holds platinum and saffron alongside chickens and
 * flour. Picking evenly from it had a legendary blade calling for a chicken,
 * an ox and a bag of flour. Narrowing the field as the work gets grander keeps
 * the great commissions on the precious end without making every job identical.
 */
const GB_MATERIAL_WINDOW = { common: 12, uncommon: 10, rare: 8, veryRare: 6, legendary: 4 };

/**
 * @param {object} [config]
 * @returns {object}
 */
function gbUpgradeConfigWithDefaults(config) {
  return { ...GB_UPGRADE_DEFAULTS, ...(config ?? {}) };
}

/**
 * The config key holding a per-rarity value, e.g. "days" + "veryRare" is
 * "daysVeryRare".
 *
 * @param {string} prefix
 * @param {string} rarity
 * @returns {string}
 */
function gbRarityKey(prefix, rarity) {
  const name = String(rarity ?? "");
  return `${prefix}${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * What this item fundamentally is.
 * @param {object} item
 * @returns {string} "" when it does not say
 */
function gbUpgradeBaseItem(item) {
  return String(item?.system?.type?.baseItem ?? "");
}

/**
 * The item's current magical bonus. Absent reads as zero, never as nothing,
 * because every arithmetic path downstream expects a number.
 * @param {object} item
 * @returns {number}
 */
function gbCurrentBonus(item) {
  const raw = gbBonusPath(item) === "system.armor.magicalBonus"
    ? Number(item?.system?.armor?.magicalBonus)
    : Number(item?.system?.magicalBonus);
  return Number.isFinite(raw) ? raw : 0;
}

/**
 * Where dnd5e keeps an item's enhancement bonus.
 *
 * A weapon keeps it at system.magicalBonus. Armour and shields keep it inside
 * the armour block, and the weapon's field does nothing at all on them:
 * measured in the rig at 5.2.5, system.magicalBonus 2 on a suit of plate left
 * AC at 18 and the number did not even survive the write, while
 * system.armor.magicalBonus 2 moved it to 20.
 *
 * Everything else has nowhere to keep a bonus, so there is no rung to offer.
 * An amulet cannot be made "+1" in this system. Nor can it be grafted, as it
 * happens: eligibility runs on dnd5e's base-item vocabulary, which covers
 * weapons, armour and shields and nothing else, so the picker never offers one
 * in the first place.
 *
 * @param {object} item
 * @returns {string} the update key, or "" when the item has no ladder
 */
function gbBonusPath(item) {
  if (item?.type === "weapon") return "system.magicalBonus";
  const category = gbUpgradeCategory(item?.system?.type?.value, item?.type);
  return (category === "armour" || category === "shield") ? "system.armor.magicalBonus" : "";
}

/**
 * @param {object} item
 * @param {string[]} knownBaseItems  from CONFIG.DND5E weaponIds/armorIds/shieldIds
 * @returns {boolean}
 */
function gbIsUpgradable(item, knownBaseItems) {
  // Not until someone knows what it is: an upgrade writes its name, and a
  // hidden item's name is only its look.
  if (item?.system?.identified === false) return false;
  const base = gbUpgradeBaseItem(item);
  if (!base) return false;
  return (knownBaseItems ?? []).includes(base);
}

/**
 * The next rung, or null at the top.
 * @param {object} item
 * @param {object} [config]
 * @returns {{bonus: number, rarity: string}|null}
 */
function gbEnhancementTarget(item, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  // No field to write means no rung: a +1 amulet is a number on a sheet that
  // changes no roll in this system.
  if (!gbBonusPath(item)) return null;
  const next = gbCurrentBonus(item) + 1;
  if (next > c.maxBonus) return null;
  return { bonus: next, rarity: gbBonusRarity(next, item?.type, item?.system?.type?.value) };
}

/**
 * The curated price table's key for a rung.
 *
 * The table is keyed "+2 Weapon" and "+1 Armor"; a shield prices as armour,
 * which is what the published tables do.
 *
 * @param {object} item
 * @param {number} bonus
 * @returns {string}
 */
function gbLadderName(item, bonus) {
  return `+${bonus} ${item?.type === "weapon" ? "Weapon" : "Armor"}`;
}

/**
 * Whether a magic item is only this item at the +N the ladder already offers
 * (0.150.0): the commission window listed "Quarterstaff, +1" (a character's own
 * staff, improved) beside dnd5e's "Quarterstaff +1", and nothing said which
 * was which. However the name puts it: "Quarterstaff +1", "+1 Quarterstaff",
 * "Quarterstaff, +1". Pure.
 *
 * @param {string} name      a catalogue item's name
 * @param {string} itemName  the item being worked on
 * @param {number} bonus     the rung the ladder offers
 * @returns {boolean}
 */
function gbIsLadderTwin(name, itemName, bonus) {
  const squash = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9+]/g, "");
  const base = squash(itemName);
  const n = Number(bonus) || 0;
  if (!base || n <= 0) return false;
  return [`${base}+${n}`, `+${n}${base}`].includes(squash(name));
}

/**
 * Magic items this one could become.
 *
 * Same base item, above common, and not what it already is. Drawn from the
 * catalogue gbBuildCatalog already produces, so extra compendiums and world
 * folders are included exactly as they are for shop stock.
 *
 * @param {object} item
 * @param {object[]} catalog
 * @returns {object[]}
 */
function gbModificationTargets(item, catalog) {
  const base = gbUpgradeBaseItem(item);
  if (!base) return [];
  const own = gbNormalizeName(item?.name ?? "");

  return (catalog ?? []).filter(entry => {
    if (!entry?.rarity || entry.rarity === "common") return false;
    if (entry.type !== item?.type) return false;
    if (gbNormalizeName(entry.name) === own) return false;
    // The ladder's own catalogue entries. Picking one would rename a player's
    // sword to "Weapon, +1, +2, or +3", and the ladder is already offered
    // properly as an enhancement.
    if (gbIsLadderEntry(entry.name)) return false;

    // Declares what it is: it has to be the same thing.
    if (entry.baseItem) return entry.baseItem === base;

    // Declares nothing, so it is a generic. It still has to be the same kind of
    // thing, and for a weapon its name must not claim another family.
    if (!gbTargetSuits(item, entry)) return false;
    return item.type !== "weapon" || gbSuitsFamily(entry.name, base);
  });
}

/**
 * How many parts of a given element the party is holding.
 *
 * A part with several elements counts for each of them: a Bearded Devil's
 * ichor really is both cold and fire, and refusing it for either would be
 * stricter than the creature is.
 *
 * @param {Array} carried  as gbHarvestedComponents returns
 * @param {string} element
 * @returns {number}
 */
function gbSignatureHeld(carried, element) {
  const wanted = String(element ?? "").trim().toLowerCase();
  if (!wanted) return 0;
  let total = 0;
  for (const entry of carried ?? []) {
    if (entry?.harvest?.tier !== "signature") continue;
    if (!(entry.harvest.elements ?? []).some(e => String(e).toLowerCase() === wanted)) continue;
    total += Number(entry.qty) || 1;
  }
  return total;
}

/**
 * Mark the options a purse cannot open.
 *
 * Shown rather than hidden, for the same reason the rarity ceiling shows a
 * withheld count: a player should be able to see what they would need. An
 * option nobody can see is an option nobody can work towards, and the whole
 * point of this tier is that it is worth going hunting for.
 *
 * @param {Array} options    each may carry requiresSignature
 * @param {Array} carried
 * @returns {Array} the same options, each with locked and lockReason
 */
function gbGateOptions(options, carried) {
  return (options ?? []).map(option => {
    const needed = String(option?.requiresSignature ?? "").trim().toLowerCase();
    if (!needed) return { ...option, locked: false, lockReason: "" };
    const held = gbSignatureHeld(carried, needed);
    return {
      ...option,
      locked: held < 1,
      lockReason: held < 1 ? gbGateReason(needed) : ""
    };
  });
}

/**
 * The sentence, as a key and its values.
 *
 * upgrade.js carries `* Pure. No Foundry globals` on line 12, so this returns
 * the shape gbT takes rather than a built sentence. The shell says it.
 *
 * @param {string} element
 * @returns {{key: string, data: object}}
 */
function gbGateReason(element) {
  return { key: "Upgrade.NeedsSignature", data: { element } };
}

/**
 * Which option is being worked on.
 *
 * Prefers a selectable, unlocked option, so a locked one cannot become the
 * choice by accident: by being first in the list with nothing chosen yet, or
 * by a `targetKey` left over from before a re-render locked it. This tier is
 * not for sale, and a fallback that ignored `locked` would sell it anyway.
 *
 * When every option is locked there is still something to explain, so the
 * last two fallbacks give up on `locked` rather than returning nothing: a
 * caller reading `.key` off `undefined` is a broken window, not a refusal.
 *
 * @param {Array} gated      as gbGateOptions returns: each option carries locked
 * @param {string} targetKey the option currently selected in the chooser
 * @returns {object|undefined} undefined only when gated itself has nothing in it
 */
function gbChooseTarget(gated, targetKey) {
  const list = gated ?? [];
  const selectable = list.filter(o => !o.locked);
  return selectable.find(o => o.key === targetKey)
    ?? selectable[0]
    ?? list.find(o => o.key === targetKey)
    ?? list[0];
}

/**
 * Is this the compendium's generic ladder entry rather than a real item?
 *
 * dnd5e ships "Weapon, +1, +2, or +3" and "Armor, +1, +2, or +3" as single
 * documents covering all three rungs. They are what the price table is built
 * from, and they are not something a player's sword should be renamed to.
 *
 * @param {string} name
 * @returns {boolean}
 */
function gbIsLadderEntry(name) {
  return /\+\s*1\s*,\s*\+?\s*2\s*,?\s*(or)?\s*\+?\s*3/i.test(String(name ?? ""));
}

/**
 * Would an item of this name sit on that base item?
 *
 * Reads the family out of the name and checks the base against it. A name that
 * mentions no family suits anything, which is the common case and the point:
 * Flame Tongue goes on your sword.
 *
 * @param {string} name
 * @param {string} baseItem
 * @returns {boolean}
 */
function gbSuitsFamily(name, baseItem) {
  // Longest first, so "crossbow" is not read as "bow".
  const keys = Object.keys(GB_WEAPON_FAMILIES).sort((a, b) => b.length - a.length);

  for (const word of gbNormalizeName(name).split(" ")) {
    // Exact, or as the tail of a compound: Oathbow is a bow, Flametongue is
    // not a family at all. Suffix rather than substring on purpose, or
    // "waxen" would read as an axe.
    const key = keys.find(k => word === k || word.endsWith(k));
    if (!key) continue;
    // The name claims a family, so the base has to be in it.
    return GB_WEAPON_FAMILIES[key].includes(baseItem);
  }

  return true;
}

/**
 * What a shop charges for the work.
 *
 * You pay the difference between what you brought in and what you are taking
 * out, plus the shop's markup. At the default trade-in rate of 1.0 that means
 * stepping a sword up one rung at a time costs exactly what buying the finished
 * rung costs, which removes the arbitrage in both directions.
 *
 * @param {object} args
 * @param {number} args.targetValue   the curated price of the finished thing
 * @param {number} args.currentValue  what the item is worth as it stands
 * @param {number} [args.markup]      the shop's buyPriceModifier
 * @param {string} [args.rarity]      the target's: its floor (GB_FORGE_FEE_FLOORS)
 * @param {object} [config]
 * @returns {number} gp, rounded to the copper, never negative
 */
function gbUpgradeCost({ targetValue, currentValue, markup = 1, rarity = "" } = {}, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  const target = Math.max(0, Number(targetValue) || 0);
  const current = Math.max(0, Number(currentValue) || 0);
  const rate = Number.isFinite(Number(markup)) && Number(markup) > 0 ? Number(markup) : 1;

  const difference = target - current * c.tradeInRate;
  // A job is never free, however valuable the thing brought in, and the floor
  // is read off BOTH ends for that reason. A share of the target alone was
  // the whole fee for anything already worth more than the rung it was
  // climbing to, which is 35 of the 88 upgradable rows in the packs: a Staff
  // of the Magi worth 200,000 gp took a +1 for 30 gp. Reading the item's own
  // value as well scales the floor with what is on the bench. Nothing below
  // its rung moves, because there the target's share is already the larger.
  // And never below the target rarity's own floor: a +1 plate (rare) was 150
  // gp when the rung's price sat under the plate's own.
  const floor = Math.max(Math.max(target, current) * c.minimumFeeShare, GB_FORGE_FEE_FLOORS[rarity] ?? 0);
  const fee = Math.max(floor, difference) * rate;

  return Math.max(0, Math.round(fee * 100) / 100);
}

/**
 * What an item is worth as it stands.
 *
 * The listed price first, then the curated table for whatever rung it is
 * already on, then its rarity band. Never zero: a priceless heirloom would
 * otherwise make the work free.
 *
 * The fallback table is passed in rather than read from themes.js, so this file
 * keeps no dependency on load order.
 *
 * @param {object} item
 * @param {string} rulesVersion  "legacy" or "modern"
 * @param {Object<string, number>} fallbackByRarity  GB_RARITY_FALLBACK_GP
 * @returns {number}
 */
function gbItemValueGp(item, rulesVersion, fallbackByRarity) {
  const listed = Number(item?.system?.price?.value) || 0;
  if (listed > 0) return listed;

  const bonus = gbCurrentBonus(item);
  if (bonus > 0) {
    const name = gbLadderName(item, bonus);
    const curated = gbCuratedPrice(gbNormalizeName(name), rulesVersion, name);
    if (curated) return curated;
  }

  const rarity = String(item?.system?.rarity ?? "common");
  return Number((fallbackByRarity ?? {})[rarity]) || 0;
}

/**
 * Whether a component is a metal, for work that is done in metal.
 * @param {string} name
 * @returns {boolean}
 */
function gbIsMetalComponent(name) {
  const words = gbNormalizeName(name ?? "").split(" ");
  return words.some(word => GB_METAL_COMPONENTS.includes(word));
}

/**
 * Whether a trade good is livestock or a staple rather than a component.
 * @param {string} name
 * @returns {boolean}
 */
function gbIsNonComponent(name) {
  const words = gbNormalizeName(name ?? "").split(" ");
  return words.some(word => GB_NON_COMPONENTS.includes(word));
}

/**
 * What the smith wants brought in.
 *
 * The shop's own want list gets first refusal, so a smith who has been asking
 * after dragon scales asks for dragon scales here and the want list and the
 * shopping list become one list.
 *
 * @param {object} args
 * @param {string} args.rarity          the target's rarity
 * @param {object[]} args.catalog
 * @param {Array} [args.wants]          the shop's want list
 * @param {Array} [args.carried]        what the party is carrying, from gbHarvestedComponents
 * @param {{pick: function}} args.rng
 * @param {object} [config]
 * @returns {Array<{uuid: string, name: string, qty: number}>}
 */
function gbUpgradeMaterials({ rarity, catalog, wants = [], carried = [], rng, minValueGp = 0, category = "" } = {}, config) {
  const wanted = GB_MATERIAL_COUNTS[rarity] ?? 1;
  const window = Math.max(GB_MATERIAL_WINDOW[rarity] ?? 8, wanted);

  // Components, not stock. Asking a player to bring a longsword to have their
  // longsword improved is not a quest.
  const loot = (catalog ?? []).filter(e => e?.uuid && e.type === "loot");

  // Five tiers, best first, each ranked by what it is worth.
  //
  // Raw stock and magical components are what a workshop actually consumes.
  // Expensive gear is a fallback, because the first live run against the real
  // catalogue asked a smith for a Spyglass and a Magnifying Glass: the only
  // loot rows dear enough to pass a price floor. Camping gear is the last
  // resort, so a thin catalogue still produces a requirement the GM can edit
  // rather than a silent none.
  // The dearest first within every tier: that is what narrowing the field is
  // measured against.
  const rank = (list) => [...list].sort((a, b) =>
    (Number(b.priceGp) || 0) - (Number(a.priceGp) || 0) || a.name.localeCompare(b.name));

  const components = loot.filter(e =>
    (e.subtype === "trade" || (e.rarity && e.rarity !== "common")) && !gbIsNonComponent(e.name));

  // Work done in metal asks for metal, and only reaches past it when the
  // catalogue has too little to fill the order. Ranking metal first was not
  // enough: the field stayed wide enough to reach the spice rack, and a live
  // run had a suit of plate calling for cloves.
  const metal = ["weapon", "armour", "shield"].includes(category)
    ? rank(components.filter(e => gbIsMetalComponent(e.name)))
    : [];

  // What the party cut off something themselves, ahead of anything a
  // catalogue holds. A shop that wants a dragon's hide and ignores the one in
  // the player's bag is the whole reason this feature exists.
  // Never a magical part (gbIsMagicalPart): magic is the player's to offer,
  // never asked of them (the owner's rule, 2026-10-04).
  const harvested = rank((carried ?? []).filter(e => e?.uuid && e?.harvest
    && !(typeof gbIsMagicalPart === "function" && gbIsMagicalPart({ ...e.harvest, signature: { tier: e.harvest.tier } }))));
  // For metal work, the party's own salvaged scrap first, ahead of a dearer
  // hide: a +1 longsword asked for a dragon's hide before the chain shirt the
  // party broke down for exactly this.
  const isMetalWork = ["weapon", "armour", "shield"].includes(category);
  const scrap = isMetalWork ? harvested.filter(e => e?.harvest?.part === "Scrap") : [];

  const tiers = [
    scrap,
    harvested.filter(e => !scrap.includes(e)),
    metal,
    rank(components),
    rank(loot.filter(e => (Number(e.priceGp) || 0) >= minValueGp)),
    rank(loot)
  ];

  const chosen = [];
  const taken = new Set();
  const take = (entry) => {
    if (!entry || taken.has(entry.uuid) || chosen.length >= wanted) return;
    taken.add(entry.uuid);
    chosen.push({ uuid: entry.uuid, name: entry.name, qty: 1 });
  };

  // First refusal to whatever this shop is already asking after.
  // Anything but the last resort: a shop's own want is honoured if it is a
  // component at all, whether or not it is what this job would have chosen.
  const worthy = tiers.slice(0, -1).flat();
  for (const want of wants ?? []) {
    const match = worthy.find(e => gbNormalizeName(e.name) === gbNormalizeName(want?.name ?? ""));
    take(match);
  }

  // Then at random within a tier's field, bounded so a small pool cannot loop
  // forever.
  for (const tier of tiers) {
    const field = tier.slice(0, window);
    let guard = field.length * 4;
    while (chosen.length < wanted && guard-- > 0) take(rng.pick(field));
  }

  // And finally in order, so a job never asks for fewer components than its
  // rarity calls for while the catalogue still holds ones it has not used.
  for (const tier of tiers) for (const entry of tier) take(entry);

  return chosen;
}

/**
 * How long a job of this grade takes.
 * @param {string} rarity
 * @param {object} [config]
 * @returns {number} days
 */
function gbUpgradeDays(rarity, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  return c[gbRarityKey("days", rarity)] ?? c.daysRare;
}

/**
 * How hard it is to brief the smith.
 *
 * The keeper's manner applies for the same reason it applies to haggling: the
 * check is about making yourself understood, and a suspicious or proud
 * shopkeeper is genuinely harder to explain a commission to.
 *
 * @param {string} rarity
 * @param {number} [keeperAdj]  from gbKeeperHaggleAdjustment
 * @param {object} [config]
 * @returns {number}
 */
function gbUpgradeDC(rarity, keeperAdj = 0, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  const base = c[gbRarityKey("dc", rarity)] ?? c.dcRare;
  return Math.max(5, Math.min(30, base + (Number(keeperAdj) || 0)));
}

/**
 * The soonest a job can be delivered, however much is paid.
 * @param {number} baseDays
 * @param {object} [config]
 * @returns {number}
 */
function gbRushFloor(baseDays, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  return Math.max(1, Math.ceil((Number(baseDays) || 1) * c.rushFloorShare));
}

/**
 * What buying the time costs, in proportion to how much is cut.
 * @param {object} args
 * @param {object} [config]
 * @returns {number} gp added to the fee
 */
function gbRushSurcharge({ feeGp, baseDays, days } = {}, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  const base = Math.max(1, Number(baseDays) || 1);
  const cut = base - Math.max(0, Number(days) || 0);
  // Asking for longer is not a rush, and is not charged for.
  if (cut <= 0) return 0;

  const surcharge = (Number(feeGp) || 0) * c.rushRate * (cut / base);
  return Math.max(0, Math.round(surcharge * 100) / 100);
}

/**
 * The character working alongside the smith.
 *
 * The same margin shape gbHaggleOutcome uses, so a player who has learned one
 * has learned the other. A failure costs money rather than time, which makes
 * lending a hand a genuine gamble instead of a free roll.
 *
 * @param {object} args
 * @param {object} [config]
 * @returns {{ok: boolean, margin: number, daysSaved: number, feeGp: number}}
 */
function gbHelpOutcome({ total, dc, baseDays, feeGp } = {}, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  const margin = (Number(total) || 0) - (Number(dc) || 0);
  const fee = Number(feeGp) || 0;

  if (margin < 0) {
    return {
      ok: false, margin, daysSaved: 0,
      feeGp: Math.round(fee * (1 + c.helpFailureSurcharge) * 100) / 100
    };
  }

  const steps = Math.floor(margin / 5);
  const share = Math.min(c.helpMaxReduction, c.helpBaseReduction + steps * c.helpMarginStep);
  return {
    ok: true, margin,
    daysSaved: Math.round((Number(baseDays) || 0) * share),
    feeGp: fee
  };
}

/**
 * How long the job actually takes, once everything has had its say.
 *
 * Order matters: a slow result lengthens the job first, then bought and earned
 * time come off, and one floor holds against both together. Without the shared
 * floor a character with gold and a good arm reduces the work to nothing.
 *
 * @param {object} args
 * @param {object} [config]
 * @returns {number}
 */
function gbFinalDays({ baseDays, chosenDays, helpDaysSaved = 0, dayFactor = 1 } = {}, config) {
  const base = Math.max(1, Number(baseDays) || 1);
  const chosen = Math.max(1, Number(chosenDays) || base);

  const lengthened = Math.round(Math.min(chosen, base) * (Number(dayFactor) || 1));
  const afterHelp = lengthened - Math.max(0, Number(helpDaysSaved) || 0);

  return Math.max(gbRushFloor(base, config), 1, afterHelp);
}

/**
 * What the commissioning roll did to the job.
 *
 * Three bands, the same shape haggling uses. The item survives every one of
 * them: a bad roll costs materials and part of the fee, never the sword the
 * player handed over.
 *
 * @param {object} args
 * @param {object} [config]
 * @returns {{outcome: "done"|"slow"|"failed", margin: number, dayFactor: number, refundShare: number}}
 */
function gbCommissionOutcome({ total, dc } = {}, config) {
  const c = gbUpgradeConfigWithDefaults(config);
  const margin = (Number(total) || 0) - (Number(dc) || 0);

  if (margin >= 0) return { outcome: "done", margin, dayFactor: 1, refundShare: 0 };
  if (margin > -c.slowMargin) return { outcome: "slow", margin, dayFactor: c.slowFactor, refundShare: 0 };

  return { outcome: "failed", margin, dayFactor: 1, refundShare: 1 - c.failureFeeShare };
}

/**
 * The record of a job in flight.
 *
 * Everything needed to finish it without the shop, because it has to survive
 * the merchant being deleted, the character being rebuilt and a rollback.
 *
 * @param {object} args
 * @returns {object}
 */
function gbCommissionRecord({
  id, actorUuid, itemId, itemName, merchantUuid, merchantName,
  kind, target, feeGp, materials, baseDays, days, dueWorldTime,
  dc, skill, rollTotal, helped, snapshot, returnOnCancel
} = {}) {
  return {
    id: String(id ?? ""),
    actorUuid: String(actorUuid ?? ""),
    itemId: String(itemId ?? ""),
    itemName: String(itemName ?? ""),
    merchantUuid: String(merchantUuid ?? ""),
    merchantName: String(merchantName ?? ""),
    kind: kind === "modify" ? "modify" : "enhance",
    target: target ?? null,
    feeGp: Number(feeGp) || 0,
    materials: Array.isArray(materials) ? materials : [],
    baseDays: Number(baseDays) || 0,
    days: Number(days) || 0,
    dueWorldTime: Number(dueWorldTime) || 0,
    dc: Number(dc) || 0,
    skill: String(skill ?? ""),
    rollTotal: Number(rollTotal) || 0,
    helped: !!helped,
    snapshot: snapshot ?? null,
    // The magic the job took, handed back if it is cancelled (gbMagicReturnable).
    returnOnCancel: Array.isArray(returnOnCancel) ? returnOnCancel : [],
    state: "in-progress"
  };
}

/**
 * Which jobs the clock has caught up with.
 * @param {Array} records
 * @param {number} worldTime
 * @returns {Array}
 */
function gbCommissionsDue(records, worldTime) {
  const now = Number(worldTime) || 0;
  return (Array.isArray(records) ? records : []).filter(r =>
    r?.state === "in-progress" && (Number(r.dueWorldTime) || 0) <= now);
}

/**
 * The days a job will actually take, whatever the field says.
 *
 * The panel quotes a floor and the number input carries a min, but neither
 * holds against a typed or pasted value, and the commit read the field raw: a
 * live run took a five day job down to one, below the floor it had just quoted.
 *
 * @param {number|string} value  what the field holds
 * @param {number} baseDays
 * @param {object} [config]
 * @returns {number}
 */
function gbChosenDays(value, baseDays, config) {
  const asked = Math.round(Number(value));
  const days = Number.isFinite(asked) && asked > 0 ? asked : (Number(baseDays) || 1);
  return Math.max(gbRushFloor(baseDays, config), days);
}

/**
 * What a commission will cost in attunement.
 *
 * Gold is not the only price. dnd5e gates a magic item's whole effect behind
 * attunement, so a player can pay 9,985 gp for a Sun Blade and receive
 * something that does nothing until they give up a slot they may not have.
 * Measured in the rig: a Flame Tongue reports system.attunement "required" and
 * magicAvailable false until it is attuned.
 *
 * Reported rather than enforced, which is this module's habit everywhere: the
 * GM is told, and decides.
 *
 * @param {string} attunement  the target's system.attunement
 * @param {{value: number, max: number}} slots  the character's attunement
 * @returns {{mode: string, used: number, max: number, free: number, tight: boolean}|null}
 */
function gbAttunementNeed(attunement, slots) {
  const mode = String(attunement ?? "");
  if (mode !== "required" && mode !== "optional") return null;

  const used = Math.max(0, Number(slots?.value) || 0);
  const max = Math.max(0, Number(slots?.max) || 0);
  const free = Math.max(0, max - used);

  return { mode, used, max, free, tight: mode === "required" && free <= 0 };
}

/**
 * How a finished commission is announced.
 *
 * A modification renames the item, so naming what it became says everything.
 * A rung on the ladder does not: dnd5e keeps the bonus off the name, and the
 * first live run announced "Longsword is ready, and is now Longsword".
 *
 * @param {object} record
 * @param {string} finalName  the item's name after the work
 * @returns {{key: string, data: object}}
 */
function gbReadyLine(record, finalName) {
  const was = String(record?.itemName ?? "");
  const now = String(finalName ?? "");
  if (now && now !== was) return { key: "Card.Commission.Became", data: { item: was, became: now } };

  const bonus = Number(record?.target?.bonus) || 0;
  return bonus > 0
    ? { key: "Card.Commission.Rung", data: { item: was, bonus } }
    : { key: "Card.Commission.Ready", data: { item: was } };
}

/**
 * A job as the ledger shows it.
 *
 * The status is worked out here rather than in the template, because "overdue"
 * is a real state a GM needs to see: a job whose day has passed while the world
 * clock sat still has not been forgotten, it is waiting on the clock.
 *
 * @param {object} record
 * @param {number} worldTime
 * @returns {object} the record, plus status and a count of days
 */
function gbLedgerRow(record, worldTime) {
  const now = Number(worldTime) || 0;
  const due = Number(record?.dueWorldTime) || 0;
  const seconds = due - now;
  const days = Math.ceil(Math.abs(seconds) / GB_SECONDS_PER_DAY);

  let status = "waiting";
  if (record?.state === "done") status = "finished";
  else if (record?.state === "orphaned") status = "orphaned";
  else if (seconds <= 0) status = "overdue";

  return {
    ...record,
    status,
    // Both counts are positive; the status says which way they point.
    daysLeft: status === "waiting" ? Math.max(1, days) : 0,
    daysOver: status === "overdue" ? Math.max(0, days) : 0
  };
}

/**
 * Every job, in the order a GM wants to deal with them.
 *
 * What needs attention first: overdue, then waiting by nearest due date, then
 * orphaned jobs that are owed a refund, and finished work last.
 *
 * @param {object[]} list
 * @param {number} worldTime
 * @returns {object[]}
 */
function gbLedgerRows(list, worldTime) {
  const order = { overdue: 0, waiting: 1, orphaned: 2, finished: 3 };
  return (Array.isArray(list) ? list : [])
    .map(r => gbLedgerRow(r, worldTime))
    .sort((a, b) =>
      (order[a.status] - order[b.status])
      || ((Number(a.dueWorldTime) || 0) - (Number(b.dueWorldTime) || 0)));
}

/**
 * What cancelling a job hands back.
 *
 * The whole fee, as a starting point the GM edits. The materials are not in
 * this number and cannot be: they were consumed when the job was taken, and
 * conjuring replacements would be inventing items rather than refunding.
 *
 * @param {object} record
 * @returns {number} gp
 */
function gbCommissionRefund(record) {
  return Math.max(0, Math.round((Number(record?.feeGp) || 0) * 100) / 100);
}

/**
 * The list, with old finished work dropped.
 *
 * Nothing removed a record until this existed, so a long campaign carried every
 * job it had ever finished in a world setting forever. Work in flight is never
 * pruned, however old: a job nobody has resolved is a loose end, not clutter.
 *
 * @param {object[]} list
 * @param {number} [keep]  how many finished or orphaned records to keep
 * @returns {object[]}
 */
function gbPrunedCommissions(list, keep = 25) {
  const all = Array.isArray(list) ? list : [];
  const live = all.filter(r => r?.state !== "done" && r?.state !== "orphaned");
  const settled = all
    .filter(r => r?.state === "done" || r?.state === "orphaned")
    .sort((a, b) => (Number(b?.dueWorldTime) || 0) - (Number(a?.dueWorldTime) || 0))
    .slice(0, Math.max(0, keep));

  // Original order is not worth preserving: the ledger sorts for display and
  // the sweep filters rather than indexes.
  return [...live, ...settled];
}

/** The marker that makes the module's own note findable and replaceable. */
const GB_NOTE_CLASS = "gb-upgrade-note";

/**
 * The name an item should carry at a given rung.
 *
 * Suffix form, because that is how the SRD packs already name them: "Glaive
 * +1", "Studded Leather Armor +3". An existing rung is stripped first, or a
 * twice-upgraded sword ends up called "Longsword +1 +2".
 *
 * Only a suffix is stripped. "Wand of the War Mage, +2" keeps its comma and
 * loses only the trailing number; a "+" anywhere else is part of the name.
 *
 * @param {string} name
 * @param {number} bonus  0 removes the suffix entirely, for the undo path
 * @returns {string}
 */
function gbUpgradedName(name, bonus) {
  const base = String(name ?? "").replace(/\s*\+\d+\s*$/, "").trim();
  const rung = Number(bonus) || 0;
  return rung > 0 ? `${base} +${rung}` : base;
}

/**
 * A description with the module's note on it, replacing any note already there.
 *
 * The note is wrapped in a marked element so a second upgrade replaces it
 * rather than adding another paragraph. Ten commissions should leave one line,
 * describing the current state, not a changelog nobody asked for.
 *
 * The shop name is escaped: it is typed by a GM, or rolled from a vocabulary a
 * GM can paste into, and it lands in a description every player can read.
 *
 * @param {string} description  the current description HTML
 * @param {{shop: string, bonus: number, day: string}} work
 * @returns {string}
 */
function gbUpgradeNote(description, work) {
  const clean = gbStripUpgradeNote(description);

  const rung = Number(work?.bonus) || 0;
  const what = rung > 0 ? `brought to +${rung}` : "reworked";

  return `${clean}<p class="${GB_NOTE_CLASS}"><em>${what} at ${gbEscapeHtml(work?.shop)}` +
         `${work?.day ? `, ${gbEscapeHtml(work.day)}` : ""}.</em></p>`;
}

/**
 * The description without the module's note, exactly as it was before.
 * @param {string} description
 * @returns {string}
 */
function gbStripUpgradeNote(description) {
  return String(description ?? "")
    .replace(new RegExp(`<p class="${GB_NOTE_CLASS}">[\\s\\S]*?</p>`, "g"), "");
}

Object.assign(globalThis, {
  GB_WORN_ELSEWHERE, GB_NOTE_CLASS, GB_UPGRADE_DEFAULTS, GB_BONUS_RARITY, GB_ARMOUR_BONUS_RARITY,
  GB_FORGE_FEE_FLOORS, GB_MATERIAL_COUNTS, GB_WEAPON_FAMILIES, GB_ARMOUR_SUBTYPES, GB_MATERIAL_WINDOW,
  GB_NON_COMPONENTS, GB_METAL_COMPONENTS
});

(globalThis.GB_RAN ??= new Set()).add("scripts/upgrade.js");
