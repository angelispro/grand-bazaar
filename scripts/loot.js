/**
 * grand-bazaar | loot.js
 *
 * The same generator, pointed at a pile nobody owns.
 *
 * A shop and a hoard are the same problem twice: pick items that belong
 * together, at a level the party can survive, in a quantity that suits the
 * place. Everything the module already does about themes, rarity gates, prices
 * and seeds applies unchanged. What differs is only what comes out the other
 * end -- an Item Piles pile rather than a merchant -- and the vocabulary of the
 * dials, because "Metropolis" is a strange thing to call a dead adventurer's
 * pack.
 *
 * So: themes carry a `kind`, wealth tiers get a loot-flavoured naming, and the
 * adapter learns to write a pile. Nothing else moves.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * How much is in the pile.
 *
 * Deliberately the same numbers as the settlement tiers, so a "Rich" cache and
 * a City shop are drawing on the same band and a GM who has learned one has
 * learned the other. Only the words change, because the words are the part that
 * was wrong.
 */
const GB_LOOT_TIERS = {
  hamlet:     { label: "Scraps" },
  village:    { label: "Modest" },
  town:       { label: "Worth stopping for" },
  city:       { label: "Rich" },
  metropolis: { label: "A hoard" }
};

/**
 * What a pile is, physically. Item Piles' own types, minus the two that are
 * not loot: a merchant sells, and a vault is a player's own storage.
 */
const GB_PILE_KINDS = {
  pile:      { label: "Loose pile", hint: "Lying on the ground. Anyone can take from it." },
  container: { label: "Container",  hint: "A chest or crate. Opens and closes, and can be locked." }
};

/**
 * Themes for things that are not shops.
 *
 * A looted blacksmith is a perfectly good pile and the shop themes still work
 * for one, but nobody's first thought is "I need a Blacksmith-flavoured hoard".
 * These are the piles a GM actually reaches for, and they exist because
 * offering only shop themes would have made the feature technically complete
 * and practically unused.
 */
const GB_LOOT_THEMES = [
  {
    id: "bandit-camp", label: "Bandit camp", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/wilderness/camp-improvised.webp",
    itemTypes: ["weapon", "equipment", "consumable", "loot", "tool", "container"],
    keywords: {
      boost: { dagger: 4, shortsword: 3, leather: 3, rope: 3, crowbar: 3, rations: 3, tinderbox: 2, thieves: 4, caltrops: 3, club: 3, sack: 2 },
      block: ["holy", "sacred", "tome", "spellbook"]
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.1, maxGp: null },
    signature: [{ name: "Rope, Hempen (50 feet)", alternates: ["Rope, Hempen", "Hempen Rope"], qty: 1, optional: true },
                { name: "Rations (1 day)", alternates: ["Rations"], qty: 4, optional: true }],
    naming: {
      patterns: ["The {signage} Camp", "{foe} Camp", "A Camp by {locale}"],
      descriptions: ["Bedrolls, a cold firepit, and whatever they had not spent yet.",
                     "Someone left in a hurry. Most of it is still here."]
    }
  },
  {
    id: "dragon-hoard", label: "Dragon hoard", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/commodities/treasure/token-gold-cross.webp",
    itemTypes: ["weapon", "equipment", "consumable", "loot", "container"],
    keywords: {
      boost: { gem: 5, gold: 4, jewel: 4, crown: 4, ring: 3, amulet: 3, chalice: 3, ancient: 3, gilded: 3, scale: 2 },
      block: ["rations", "torch", "chalk"]
    },
    rarityCurve: "treasure", priceBand: { minGp: 25, maxGp: null }, genericMagic: true,
    naming: {
      patterns: ["The Hoard of {locale}", "The {signage} Hoard", "{foe}'s Hoard"],
      descriptions: ["Coins to the ankle, and shapes underneath that are not coins.",
                     "Arranged by no system but appetite."]
    }
  },
  {
    id: "tomb-cache", label: "Tomb", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/containers/chest/chest-worn-oak-tan.webp",
    itemTypes: ["weapon", "equipment", "loot", "container", "consumable"],
    keywords: {
      boost: { burial: 5, funerary: 4, urn: 4, ancient: 4, bone: 3, shroud: 3, amulet: 3, crown: 3, ceremonial: 4, tomb: 5 },
      block: ["rations", "ale", "fresh"]
    },
    rarityCurve: "arcane", priceBand: { minGp: 1, maxGp: null },
    naming: {
      patterns: ["The Tomb of {locale}", "The {signage} Barrow", "A Grave beneath {locale}"],
      descriptions: ["Grave goods, undisturbed until now.",
                     "Whatever they thought they would need, laid out in order."]
    }
  },
  {
    id: "wizards-study", label: "Abandoned study", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/sundries/books/book-worn-brown.webp",
    itemTypes: ["consumable", "loot", "tool", "container", "equipment"],
    keywords: {
      boost: { scroll: 5, tome: 4, wand: 4, arcane: 4, ink: 3, quill: 3, component: 4, crystal: 3, rod: 3, spellbook: 5 },
      block: ["armor", "armour", "shield", "rations"]
    },
    rarityCurve: "arcane", priceBand: { minGp: 1, maxGp: null }, scrolls: true, genericMagic: true,
    naming: {
      patterns: ["The Study of {proprietor}", "The {signage} Sanctum", "{proprietor}'s Rooms"],
      descriptions: ["Dust on everything, and one chair pushed back from the desk.",
                     "The work was interrupted. Nobody came back for it."]
    }
  },
  {
    id: "armory-cache", label: "Armoury cache", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/equipment/chest/breastplate-banded-steel.webp",
    itemTypes: ["weapon", "equipment", "container", "tool"],
    keywords: {
      boost: { sword: 4, spear: 3, shield: 4, chain: 3, plate: 3, helm: 3, crossbow: 3, bolt: 2, arrow: 2, quiver: 3, military: 4 },
      block: ["potion", "scroll", "rations"]
    },
    rarityCurve: "martial", priceBand: { minGp: 0.5, maxGp: null },
    naming: {
      patterns: ["The {signage} Armoury", "A Cache at {locale}", "{foe} Stores"],
      descriptions: ["Racked, oiled, and counted by someone who is no longer counting.",
                     "Enough to arm a dozen, if a dozen were coming."]
    }
  },
  {
    id: "smugglers-cache", label: "Smuggler's cache", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/containers/barrels/barrel-chestnut-brown.webp",
    itemTypes: ["consumable", "loot", "tool", "container", "equipment"],
    keywords: {
      boost: { contraband: 5, smuggler: 5, poison: 4, forgery: 4, disguise: 3, crate: 3, barrel: 3, spice: 3, silk: 3, lockpick: 4 },
      block: ["holy", "sacred"]
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.5, maxGp: null },
    naming: {
      patterns: ["The {signage} Cache", "A Cellar under {locale}", "{proprietor}'s Cellar"],
      descriptions: ["Behind a false wall, and worth the trouble of finding it.",
                     "Crates with the wrong markings, packed by someone careful."]
    }
  },
  {
    id: "adventurers-remains", label: "Adventurer's remains", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/containers/bags/sack-simple-leather-brown.webp",
    itemTypes: ["weapon", "equipment", "consumable", "loot", "tool", "container"],
    keywords: {
      boost: { pack: 4, rope: 3, torch: 3, rations: 3, potion: 4, bedroll: 3, piton: 3, lantern: 3, kit: 3 },
      block: []
    },
    rarityCurve: "mundane", priceBand: { minGp: 0.05, maxGp: null },
    signature: [{ name: "Potion of Healing", qty: 1, optional: true }],
    naming: {
      patterns: ["What Is Left of {proprietor}", "A Body at {locale}", "The {signage} Party"],
      descriptions: ["They got this far. Their gear got no further.",
                     "Still packed for a journey that ended here."]
    }
  },
  {
    id: "cult-shrine", label: "Cult shrine", kind: "loot",
    // Its own face on the canvas and in the sidebar. Any image a GM prefers.
    img: "icons/environment/settlement/church.webp",
    itemTypes: ["consumable", "loot", "equipment", "container", "weapon"],
    keywords: {
      boost: { ritual: 5, sacrifice: 4, idol: 4, censer: 3, robe: 3, dagger: 4, candle: 3, unholy: 4, offering: 4, mask: 3 },
      block: ["rations", "tinderbox"]
    },
    rarityCurve: "arcane", priceBand: { minGp: 0.5, maxGp: null }, genericMagic: true,
    naming: {
      patterns: ["The Shrine of {power}", "The {signage} Altar", "A Chapel to {power}"],
      descriptions: ["Offerings left where offerings are left. Some of them recent.",
                     "The iconography is unfamiliar and does not want to be understood."]
    }
  }
];

/**
 * Split a theme list by what it is for.
 * @param {object[]} themes
 * @param {"shop"|"loot"} kind
 * @returns {object[]}
 */
function gbThemesOfKind(themes, kind = "shop") {
  return (themes ?? []).filter(t => (t?.kind ?? "shop") === kind);
}

/**
 * The tier labels to show for this kind of thing.
 *
 * Same bands, different words: "Metropolis" is a strange thing to call a dead
 * adventurer's pack, and a dial whose labels do not fit what it is dialling is
 * how a GM learns to distrust a screen.
 *
 * @param {Object<string, object>} wealth
 * @param {"shop"|"loot"} kind
 * @returns {Array<{id: string, label: string, hint: string}>}
 */
function gbTierChoices(wealth, kind = "shop") {
  return Object.entries(wealth ?? {}).map(([id, tier]) => ({
    id,
    label: kind === "loot" ? (GB_LOOT_TIERS[id]?.label ?? tier.label) : tier.label,
    hint: `${tier.count[0]}-${tier.count[1]} items, up to ${tier.maxGp.toLocaleString()} ${typeof gbCoinWord === "function" ? gbCoinWord() : "gp"} each`
  }));
}

// Registered rather than pushed into GB_THEMES, so load order is not
// load-bearing and a reload cannot double them.
if (typeof gbRegisterThemes === "function") gbRegisterThemes(GB_LOOT_THEMES);

Object.assign(globalThis, { GB_LOOT_TIERS, GB_PILE_KINDS, GB_LOOT_THEMES });

(globalThis.GB_RAN ??= new Set()).add("scripts/loot.js");
