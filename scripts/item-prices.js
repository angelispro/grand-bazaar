/**
 * grand-bazaar | item-prices.js
 *
 * Per-item magic prices, overriding the compendium's flat rarity bands.
 *
 * The SRD prices magic items by band rather than individually: across 89
 * uncommon items in the 2024 packs there are four distinct prices, so a Cloak of
 * Elvenkind, a Bag of Holding and Adamantine Armor all cost exactly 400 gp. That
 * is faithful to the source data, and it makes every shop's price column look
 * copy-pasted.
 *
 * A curated table fixes that without inventing anything. It is consulted before
 * the compendium price, so any item listed here gets its real value and anything
 * absent falls through to the existing behaviour unchanged.
 *
 * The two rulesets are kept apart because 2014 and 2024 price the same item
 * differently, and a world running one should never see the other's numbers.
 *
 * ADDING DATA
 *
 * Write keys as ordinary display names. They are normalised on lookup, so
 * "Cloak of Elvenkind" and "cloak of elvenkind" both match. That matters because
 * the normaliser is aggressive about plurals and folds "Nolzur's Marvelous
 * Pigments" to "nolzur s marvelou pigment" -- a key nobody would guess, and a
 * silent miss if it had to be hand-written.
 *
 * Values are numbers, in gp. For example:
 *
 *     modern: { "Cloak of Elvenkind": 470, "Bag of Holding": 340 },
 *     legacy: { "Cloak of Elvenkind": 500 }
 *
 * Both tables ship empty. Until they are filled the module behaves exactly as it
 * does today, so this file is safe to leave alone.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * The 2014 table. Values as supplied by the GM from a published price compilation.
 *
 * A handful of rows sit out of price order in the source (Potion of Greater
 * Healing at 200, Superior at 2,000, Supreme at 20,000, Spell Scroll Level 5 at
 * 3,200). Those are the values as given and are carried through unchanged rather
 * than second-guessed.
 */
const GB_PRICES_2014 = {
    "Spell Scroll Level 0": 10,
    "Potion of Healing": 50,
    "Quaal's Feather Token Anchor": 50,
    "Spell Scroll Level 1": 50,
    "Spellwrought Tattoo Cantrip": 50,
    "Illuminator's Tattoo": 60,
    "Masquerade Tattoo": 60,
    "Philter of Love": 90,
    "Ammunition +1 (10)": 100,
    "Ammunition +2(ea)": 100,
    "Dust of Disappearance": 100,
    "Dust of Dryness(1 pellet)": 100,
    "Keoghtom's Ointment(Per dose)": 100,
    "Potion of Water Breathing": 100,
    "Ring of Warmth": 100,
    "Wind Fan": 100,
    "Elixir of Health": 125,
    "Potion of Poison": 125,
    "Potion of Fire Breath": 150,
    "Spell Scroll Level 2": 150,
    "Alchemy Jug": 200,
    "Oil of Slipperiness": 200,
    "Potion of Animal Friendship": 200,
    "Potion of Climbing": 200,
    "Potion of Diminution": 200,
    "Potion of Growth": 200,
    "Potion of Heroism": 200,
    "Potion of Invisibility": 200,
    "Potion of Mind Reading": 200,
    "Prosthetic Limb": 200,
    "Quaal's Feather Token Fan": 200,
    "Quaal's Feather Token Whip": 200,
    "Universal Solvent": 200,
    "Rope of Climbing": 250,
    "+1 Shield": 300,
    "+1 Weapon": 300,
    "Ivory Goat(Travail)": 300,
    "Necklace of Fireballs(One bead)": 300,
    "Potion of Gaseous Form": 300,
    "Potion of Greater Healing": 200,
    "Potion of Resistance": 300,
    "Potion of Speed": 300,
    "Spell Scroll Level 3": 300,
    "Spellwrought Tattoo 1st Level": 300,
    "Deck of Illusions": 400,
    "Horn of Blasting": 400,
    "Lantern of Revealing": 400,
    "Necklace of Fireballs(Two beads)": 400,
    "Sovereign Glue": 400,
    "Ammunition +3(ea)": 500,
    "Bag of Holding": 500,
    "Dust of Sneezing and Choking": 500,
    "Gloves of Thievery": 500,
    "Golden Lion(ea)": 500,
    "Instrument of the Bards - Doss Lute": 500,
    "Periapt of Wound Closure": 500,
    "Pipes of Haunting": 500,
    "Potion of Superior Healing": 2000,
    "Robe of useful items": 500,
    "Barrier Tattoo, Uncommon": 600,
    "Boots of Elvenkind": 600,
    "Boots of Striding and Springing": 600,
    "Broom of Flying": 600,
    "Coiling Grasp Tattoo": 600,
    "Eldritch Claw Tattoo": 600,
    "Gem of Brightness": 600,
    "Helm of Comprehending Languages": 600,
    "Luckstone": 600,
    "Medallion of Thoughts": 600,
    "Pearl of Power": 600,
    "Spell Scroll Level 4": 600,
    "Spellwrought Tattoo 2nd Level": 600,
    "Arrow of Slaying(ea)": 700,
    "Driftglobe": 700,
    "Gauntlets of Ogre Power": 700,
    "Ring of Mind Shielding": 700,
    "Wand of Secrets": 750,
    "Cloak of Protection": 800,
    "Elemental Gem": 800,
    "Mithral Armor": 800,
    "Necklace of Fireballs(Three beads)": 800,
    "Trident of Fish Command": 800,
    "Adamantine Armor": 900,
    "+1 Armor": 1000,
    "Cap of Water Breathing": 1000,
    "Circlet of Blasting": 1000,
    "Cloak of Elvenkind": 1000,
    "Eversmoking Bottle": 1000,
    "Ioun Stone Protection": 1000,
    "Ivory Goat(Traveling)": 1000,
    "Javelin of Lightning": 1000,
    "Mariner's Armor": 1000,
    "Necklace of Adaptation": 1000,
    "Potion of Clairvoyance": 1000,
    "Potion of Vitality": 1000,
    "Quiver of Ehlonna": 1000,
    "Spellwrought Tattoo 3rd Level": 1000,
    "Wand of Magic Missiles": 1000,
    "Wand of the War Mage +1": 1000,
    "Weapon of Warning": 1000,
    "Wand of Magic Detection": 1200,
    "Scroll of Protection": 1500,
    "Spell Scroll Level 5": 3200,
    "Spellwrought Tattoo 4th Level": 1500,
    "Alchemical Compendium": 2000,
    "All-Purpose Tool +1": 2000,
    "Bell Branch": 2000,
    "Bracers of Archery": 2000,
    "Dancing Sword": 2000,
    "Eyes of Minute Seeing": 2000,
    "Flame Tongue": 2000,
    "Frost Brand": 2000,
    "Gloves of Swimming and Climbing": 2000,
    "Goggles of Night": 2000,
    "Guardian Emblem": 2000,
    "Ioun Stone Absorption": 2000,
    "Ioun Stone Agility": 2000,
    "Necklace of Fireballs(Four beads)": 2000,
    "Pipes of the Sewers": 2000,
    "Potion of Supreme Healing": 20000,
    "Prayer Bead - Bless": 2000,
    "Prayer Bead - Smiting": 2000,
    "Ring of Swimming": 2000,
    "Ring of Water Walking": 2000,
    "Saddle of the Cavalier": 2000,
    "Sending Stones": 2000,
    "Staff of the Adder": 2000,
    "Staff of the Python": 2000,
    "+2 Shield": 3000,
    "Astromancy Archive": 3000,
    "Dagger of Venom": 3000,
    "Dimensional Shackles": 3000,
    "Eyes of Charming": 3000,
    "Eyes of the Eagle": 3000,
    "Gloves of Missile Snaring": 3000,
    "Heart Weaver's Primer": 3000,
    "Ioun Stone Insight": 3000,
    "Ioun Stone Regeneration": 3000,
    "Ioun Stone Strength": 3000,
    "Libram of Lost Souls": 3000,
    "Moon Sickle +1": 3000,
    "Necklace of Fireballs(Five beads)": 3000,
    "Oil of Etherealness": 3000,
    "Oil of Sharpness": 3000,
    "Quaal's Feather Token Bird": 3000,
    "Ring of Jumping": 3000,
    "Spellwrought Tattoo 5th Level": 3000,
    "Amulet of Health": 4000,
    "Boots of Speed": 4000,
    "Dragon Scale Mail": 4000,
    "Immovable Rod": 4000,
    "Periapt of Health": 4000,
    "Potion of Invulnerability": 4000,
    "Ring of X-Ray Vision": 4000,
    "Ring of the Ram": 4000,
    "Wand of Enemy Detection": 4000,
    "Wand of the War Mage +2": 4000,
    "Amulet of the Devout +1": 5000,
    "Arcane Grimoire +1": 5000,
    "Atlas of Endless Horizons": 5000,
    "Bead of Force": 5000,
    "Bloodwell Vial +1": 5000,
    "Cloak of Arachnida": 5000,
    "Cloak of the Manta Ray": 5000,
    "Duplicitous Manuscript": 5000,
    "Ghost Step Tattoo": 5000,
    "Glamoured Studded Leather": 5000,
    "Iron Bands of Bilarro": 5000,
    "Manual of Golems": 5000,
    "Planecaller's Codex": 5000,
    "Prayer Bead - Curing": 5000,
    "Rhythm-Maker's Drum +1": 5000,
    "Ring of Animal Influence": 5000,
    "Rod of the Pact Keeper +1": 5000,
    "Shield of Missile Attraction": 5000,
    "Silver Raven": 5000,
    "Slippers of Spider Climbing": 5000,
    "Tentacle Rod": 5000,
    "+2 Armor": 6000,
    "Animated Shield": 6000,
    "Barrier Tattoo, Rare": 6000,
    "Bronze Griffon": 6000,
    "Far Realm Shard": 6000,
    "Fulminating Treatise": 6000,
    "Hat of Disguise": 6000,
    "Horseshoes of Speed": 6000,
    "Ioun Stone Awareness": 6000,
    "Ioun Stone Sustenance": 6000,
    "Marble Elephant": 6000,
    "Necklace of Fireballs(Six beads)": 6000,
    "Ring of Resistance": 6000,
    "Scimitar of Speed": 6000,
    "Shadowfell Brand Tattoo": 6000,
    "All-Purpose Tool +2": 7000,
    "Belt of Dwarvenkind": 7000,
    "Cape of the Mountebank": 7000,
    "Censer of Controlling Air Elementals": 7000,
    "Dragon Slayer": 7000,
    "Ebony Fly": 7000,
    "Headband of Intellect": 7000,
    "Nine Lives Stealer(Fully Charged)": 7000,
    "Robe of Scintillating Colors": 7000,
    "Wand of Web": 7000,
    "Breastplate, +1": 7500,
    "Ring of Feather Falling": 7500,
    "Rope of Entanglement": 7500,
    "Spell Scroll Level 6": 7500,
    "Bowl of Commanding Water Elementals": 8000,
    "Brazier of Commanding Fire Elementals": 8000,
    "Brooch of Shielding": 8000,
    "Elemental Essence Shard": 8000,
    "Feywild Shard": 8000,
    "Giant Slayer": 8000,
    "Heward's Handy Haversack": 8000,
    "Mace of Smiting": 8000,
    "Moon Sickle +2": 8000,
    "Serpentine Owl": 8000,
    "Shadowfell Shard": 8000,
    "Staff of Charming": 8000,
    "Stone of Controlling Earth Elementals": 8000,
    "Belt of hill giant strength": 9000,
    "Dwarven Plate": 9000,
    "Instrument of the Bards - Canaith Mandolin": 9000,
    "Potion of Flying": 9000,
    "Ring of Free Action": 9000,
    "Ring of Protection": 9000,
    "Rod of the Pact Keeper +2": 9000,
    "Staff of Swarming Insects": 9000,
    "Winged Boots": 9000,
    "Amulet of the Devout +2": 10000,
    "Apparatus of Kwalish": 10000,
    "Arcane Grimoire +2": 10000,
    "Astral Shard": 10000,
    "Bloodwell Vial +2": 10000,
    "Boots of the Winterlands": 10000,
    "Carpet of Flying": 10000,
    "Cube of Force": 10000,
    "Devotee's Censer": 10000,
    "Dwarven Thrower": 10000,
    "Helm of Telepathy": 10000,
    "Lifewell Tattoo": 10000,
    "Mace of Disruption": 10000,
    "Mirror of Life Trapping": 10000,
    "Nature's Mantle": 10000,
    "Potion of Longevity": 10000,
    "Protective Verses": 10000,
    "Reveler's Concertina": 10000,
    "Rhythm-Maker's Drum +2": 10000,
    "Ring of Fire Elemental Command": 10000,
    "Ring of Invisibility": 10000,
    "Ring of Shooting Stars": 10000,
    "Spell Scroll Level 7": 10000,
    "Sphere of Annihilation": 10000,
    "Staff of Fire": 10000,
    "Staff of Healing": 10000,
    "Staff of Thunder and Lightning": 10000,
    "Sun Blade": 10000,
    "Vicious Weapon": 10000,
    "Wand of Fear": 10000,
    "Cloak of the Bat": 11000,
    "Portable Hole": 11000,
    "Sword of Life-Stealing": 11000,
    "Wand of Binding": 11000,
    "Armor of Resistance": 12000,
    "Chime of Opening": 12000,
    "Elven Chain": 12000,
    "Mace of Terror": 12000,
    "Mantle of Spell Resistance": 12000,
    "Quaal's Feather Token Swan Boat": 12000,
    "Ring of Evasion": 12000,
    "Staff of Withering": 12000,
    "Wings of Flying": 12000,
    "+2 Weapon": 12500,
    "Arrow-Catching Shield": 13000,
    "Bracers of Defense": 13000,
    "Ioun Stone Reserve": 13000,
    "Onyx Dog": 14000,
    "Boots of Levitation": 15000,
    "Folding Boat": 15000,
    "Outer Essence Shard": 15000,
    "Robe of Eyes": 15000,
    "Wand of Lightning Bolts": 15000,
    "Gem of Seeing": 18000,
    "All-Purpose Tool +3": 20000,
    "Amulet of Proof Against Detection and Location": 20000,
    "Armor of Invulnerability": 20000,
    "Defender": 20000,
    "Efreeti Chain": 20000,
    "Hammer of Thunderbolts": 20000,
    "Ioun Stone Greater Absorption": 20000,
    "Ivory Goat(Terror)": 20000,
    "Moon Sickle +3": 20000,
    "Periapt of Proof Against Poison": 20000,
    "Ring of Spell Storing": 20000,
    "Ring of Water Elemental Command": 20000,
    "Robe of Stars": 20000,
    "Rod of Alertness": 20000,
    "Rod of Rulership": 20000,
    "Sentinel Shield": 20000,
    "Spell Scroll Level 8": 20000,
    "Staff of Striking": 20000,
    "Sword of Wounding": 20000,
    "Talisman of the Sphere": 20000,
    "Vorpal Sword": 20000,
    "Wand of Paralysis": 20000,
    "Absorbing Tattoo": 25000,
    "Horseshoes of a Zephyr": 27000,
    "+3 Armor": 30000,
    "+3 Shield": 30000,
    "Amulet of the Devout +3": 30000,
    "Arcane Grimoire +3": 30000,
    "Barrier Tattoo, Very Rare": 30000,
    "Blood Fury Tattoo": 30000,
    "Bloodwell Vial +3": 30000,
    "Crystalline Chronicle": 30000,
    "Instrument of the Bards - Cli Lyre": 30000,
    "Instrument of the Bards - Fochulan Bandlore": 30000,
    "Instrument of the Bards - Mac-Fuirmidh Cittern": 30000,
    "Ioun Stone Leadership": 30000,
    "Prayer Bead - Favor": 30000,
    "Rhythm-Maker's Drum +3": 30000,
    "Ring of Earth Elemental Command": 30000,
    "Ring of Spell Turning": 30000,
    "Rod of Lordly Might": 30000,
    "Rod of Security": 30000,
    "Scarab of Protection": 30000,
    "Staff of Frost": 30000,
    "Wand of Polymorph": 30000,
    "Crystal Ball": 32500,
    "Nolzur's Marvelous Pigments": 32500,
    "Helm of Brilliance": 33000,
    "Amulet of the Planes": 35000,
    "Silver Horn of Valhalla": 35000,
    "Sword of Sharpness": 36000,
    "Brass Horn of Valhalla": 38000,
    "Bronze Horn of Valhalla": 40000,
    "Cubic Gate": 40000,
    "Ring of Air Elemental Command": 40000,
    "Robe of the Archmagi": 40000,
    "Rod of Absorption": 40000,
    "Spellguard Shield": 40000,
    "Staff of the Woodlands": 40000,
    "Sword of Answering": 40000,
    "Wand of Fireballs": 40000,
    "Wand of the War Mage +3": 40000,
    "Efreeti Bottle": 45000,
    "Ioun Stone Intellect": 45000,
    "Iron Horn of Valhalla": 45000,
    "Ioun Stone Fortitude": 50000,
    "Oathbow": 50000,
    "Plate Armor of Etherealness": 50000,
    "Spell Scroll Level 9": 50000,
    "Talisman of Ultimate Evil": 50000,
    "Tome of leadership and influence": 55000,
    "+3 Weapon": 60000,
    "Cloak of Displacement": 60000,
    "Lyre of Building": 60000,
    "Ring of Regeneration": 60000,
    "Rod of the Pact Keeper +3": 60000,
    "Helm of Teleportation": 70000,
    "Daern's Instant Fortress": 80000,
    "Ring of Telekinesis": 80000,
    "Illusionist's Bracers": 90000,
    "Ioun Stone Mastery": 100000,
    "Staff of Power": 100000,
    "Talisman of Pure Good": 100000,
    "Decanter of Endless Water": 110000,
    "Instrument of the Bards - Ollamh Harp": 110000,
    "Obsidian Steed": 110000,
    "Prayer Bead - Wind Walking": 120000,
    "Instrument of the Bards - Anstruth Harp": 130000,
    "Prayer Bead - Summons": 140000,
    "Cauldron of Rebirth": 150000,
    "Cloak of Invisibility": 150000,
    "Holy Avenger": 190000,
};

/**
 * The 2024 table differs from the 2014 one in exactly two entries. Rather than
 * duplicate 375 rows and let the two drift, it is expressed as the differences.
 */
const GB_PRICES_2024_OVERRIDES = {
    "+1 Armor": 4000,
    "Breastplate, +1": 4500,
};

const GB_ITEM_PRICES = {
  legacy: GB_PRICES_2014,
  modern: { ...GB_PRICES_2014, ...GB_PRICES_2024_OVERRIDES }
};

/**
 * Aliases for items whose compendium name shares no mechanical relationship with
 * the price table's name. Kept short and explicit: anything a rule can cover is
 * covered by a rule below instead.
 *
 * Written compendium-name -> table-name.
 */
const GB_PRICE_ALIASES = {
  "Instant Fortress": "Daern's Instant Fortress",
  "Iron Bands": "Iron Bands of Bilarro",
  "Golden Lions": "Golden Lion(ea)",
  // Deliberately NOT aliased: "Ivory Goats" has three variants in the table at
  // 300, 1,000 and 20,000 gp. Picking one would be a guess dressed up as data,
  // so it falls through to the compendium price like any other unknown.
  "Mysterious Deck": "Deck of Illusions",
  "Apparatus of the Crab": "Apparatus of Kwalish"
};

/**
 * Three keys per entry, tried in order of confidence.
 *
 *   exact   the normalised name as written
 *   base    parentheticals and a leading possessive proper noun removed, so
 *           "Keoghtom's Ointment(Per dose)" reaches "Keoghtom's Ointment"
 *   words   the base's words sorted, so word-order differences collapse:
 *           "Ring of Air Elemental Command" meets "Air Ring of Elemental Command"
 *
 * Base and word keys are registered only when UNAMBIGUOUS within the table.
 * "Necklace of Fireballs(One bead)" through "(Six beads)" all share a base, and
 * silently charging a six-bead price for one bead is worse than not matching.
 */
let gbPriceIndex = { built: null, legacy: null, modern: null };

/** Strip parentheticals, wherever they sit in the name. */
function gbStripParenthetical(name) {
  return String(name ?? "")
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Remove a leading possessive proper noun: "Quaal's Feather Token" -> "Feather Token". */
function gbStripAttribution(name) {
  return String(name ?? "").replace(/^[A-Z][\w'\u2019]*['\u2019]s\s+/, "");
}

/** Normalised words, minus the connective "of". */
function gbPriceWords(name) {
  return gbNormalizeName(gbStripAttribution(name)).split(" ").filter(w => w && w !== "of");
}

/**
 * The full key: parenthetical content KEPT, words sorted.
 *
 * This is the most discriminating loose key and must be tried before any that
 * discards the parenthetical, because the parenthetical is usually the whole
 * difference: "Potion of Healing (Greater)" and "Potion of Healing" are 200 gp
 * and 50 gp respectively, and a base-first lookup silently charged the cheaper
 * price for the better potion.
 *
 * Sorting the words also reconciles pure order differences, so
 * "Ring of Air Elemental Command" meets "Air Ring of Elemental Command".
 *
 * @param {string} name
 * @returns {string}
 */
function gbPriceFullKey(name) {
  return gbPriceWords(name).sort().join(" ");
}

/**
 * The base form: parentheticals removed, attribution removed, no "of".
 * Reaches a table entry whose parenthetical is an aside rather than a
 * distinction, such as "Keoghtom's Ointment(Per dose)".
 * @param {string} name
 * @returns {string}
 */
function gbPriceBaseKey(name) {
  return gbPriceWords(gbStripParenthetical(name)).join(" ");
}

/** The base form's words sorted. */
function gbPriceWordKey(name) {
  return gbPriceBaseKey(name).split(" ").filter(Boolean).sort().join(" ");
}

/** Base weapon names the 2014 packs enumerate but the price table generalises. */
const GB_WEAPON_BASES = [
  "club", "dagger", "greatclub", "handaxe", "javelin", "light hammer", "mace",
  "quarterstaff", "sickle", "spear", "light crossbow", "dart", "shortbow", "sling",
  "battleaxe", "flail", "glaive", "greataxe", "greatsword", "halberd", "lance",
  "longsword", "maul", "morningstar", "pike", "rapier", "scimitar", "shortsword",
  "trident", "war pick", "warhammer", "whip", "blowgun", "hand crossbow",
  "heavy crossbow", "longbow", "net", "arrow", "bolt", "bullet", "needle"
];

/** Base armour names, likewise. */
const GB_ARMOR_BASES = [
  "padded armor", "leather armor", "studded leather armor", "hide armor",
  "chain shirt", "scale mail", "breastplate", "half plate armor", "half plate",
  "ring mail", "chain mail", "splint armor", "splint", "plate armor",
  "padded", "leather", "studded leather", "hide", "plate"
];

/**
 * Alternative names to try for one item.
 *
 * The 2014 compendiums enumerate every variant of a generic magic item -- Glaive
 * +1, Maul +2, Vicious Shortsword, Frost Brand Scimitar -- while the price table
 * lists the generic form once: "+1 Weapon", "Vicious Weapon", "Frost Brand".
 * Without this, 2014 worlds matched barely a third of their magic catalogue.
 *
 * Candidates are ordered most-specific first and each is tried through the full
 * tier stack, so a rewrite can never beat a direct match on the real name.
 *
 * @param {string} displayName
 * @returns {string[]}
 */
function gbPriceCandidates(displayName) {
  const out = [];
  const push = (v) => { const t = String(v ?? "").trim(); if (t && !out.includes(t)) out.push(t); };

  const name = String(displayName ?? "").trim();
  push(name);

  // A parenthetical that is an alias rather than a distinction:
  // "Stone of Good Luck (Luckstone)" is simply the Luckstone.
  const paren = name.match(/[([{]([^)\]}]+)[)\]}]/);
  const stripped = gbStripParenthetical(name);

  // "+N" anywhere, so "Glaive +1" and "+1 Glaive" behave alike.
  const plus = stripped.match(/\+\s*(\d)/);
  const bare = stripped.replace(/\+\s*\d/g, " ").replace(/\s{2,}/g, " ").trim();
  const lower = bare.toLowerCase();

  const isArmor = GB_ARMOR_BASES.some(b => lower.includes(b)) || /\barmor\b|\bmail\b/.test(lower);
  const isShield = /\bshield\b/.test(lower);
  const weaponBase = GB_WEAPON_BASES.find(b => new RegExp(`\\b${b}\\b`).test(lower));

  if (plus) {
    const n = plus[1];
    if (isShield) push(`+${n} Shield`);
    else if (isArmor) push(`+${n} Armor`);
    else if (weaponBase || /\bammunition\b/.test(lower)) push(`+${n} Weapon`);
  }

  // "Vicious Shortsword" -> "Vicious Weapon"; "Frost Brand Scimitar" -> "Frost Brand".
  if (weaponBase) {
    const withoutBase = bare.replace(new RegExp(`\\b${weaponBase}\\b`, "i"), " ").replace(/\s{2,}/g, " ").trim();
    if (withoutBase) {
      push(`${withoutBase} Weapon`);
      push(withoutBase);
    }
  }

  // "Adamantine Half Plate Armor" -> "Adamantine Armor".
  if (isArmor) {
    for (const b of GB_ARMOR_BASES) {
      if (!lower.includes(b)) continue;
      const withoutBase = bare.replace(new RegExp(b, "i"), " ").replace(/\s{2,}/g, " ").trim();
      if (withoutBase) { push(`${withoutBase} Armor`); push(withoutBase); }
      break;
    }
  }

  // Tried last: the parenthetical alone, which is only ever right when it is an
  // alias for the whole item.
  if (paren) push(paren[1]);

  return out;
}

function gbBuildPriceIndex() {
  const build = (table) => {
    const exact = new Map();
    const counts = { full: new Map(), base: new Map(), words: new Map() };
    const full = new Map(), base = new Map(), words = new Map();

    for (const [name, price] of Object.entries(table ?? {})) {
      if (typeof price !== "number" || price <= 0) continue;
      exact.set(gbNormalizeName(name), price);

      const keys = { full: gbPriceFullKey(name), base: gbPriceBaseKey(name), words: gbPriceWordKey(name) };
      for (const [kind, map] of [["full", full], ["base", base], ["words", words]]) {
        const k = keys[kind];
        if (!k) continue;
        counts[kind].set(k, (counts[kind].get(k) ?? 0) + 1);
        map.set(k, price);
      }
    }

    // Drop anything ambiguous rather than guess between two real prices. Six
    // Necklace of Fireballs rows share a base; charging the six-bead price for
    // one bead would be worse than not matching at all.
    for (const [k, n] of counts.full) if (n > 1) full.delete(k);
    for (const [k, n] of counts.base) if (n > 1) base.delete(k);
    for (const [k, n] of counts.words) if (n > 1) words.delete(k);

    return { exact, full, base, words };
  };

  const aliases = new Map();
  for (const [from, to] of Object.entries(GB_PRICE_ALIASES)) aliases.set(gbNormalizeName(from), to);

  gbPriceIndex = {
    built: GB_ITEM_PRICES,
    aliases,
    legacy: build(GB_ITEM_PRICES.legacy),
    modern: build(GB_ITEM_PRICES.modern)
  };
  return gbPriceIndex;
}

/**
 * A curated price, if one exists for this item under this ruleset.
 *
 * Tiers are tried most-discriminating first, so a looser rule can never
 * undercut a tighter one.
 *
 * @param {string} normName  already normalised
 * @param {string} rulesVersion  "legacy" | "modern"
 * @param {string} [displayName]  the unfolded name when available; improves matching
 * @returns {number|null} null when the table has nothing to say
 */
function gbCuratedPrice(normName, rulesVersion, displayName) {
  const index = gbPriceIndex.built === GB_ITEM_PRICES ? gbPriceIndex : gbBuildPriceIndex();
  const table = index[rulesVersion === "legacy" ? "legacy" : "modern"];
  if (!table) return null;

  const exact = table.exact.get(normName);
  if (exact) return exact;

  const alias = index.aliases.get(normName);
  if (alias) {
    const aliased = table.exact.get(gbNormalizeName(alias));
    if (aliased) return aliased;
  }

  for (const candidate of gbPriceCandidates(displayName ?? normName)) {
    const hit = table.exact.get(gbNormalizeName(candidate))
             ?? table.full.get(gbPriceFullKey(candidate))
             ?? table.base.get(gbPriceBaseKey(candidate))
             ?? table.words.get(gbPriceWordKey(candidate));
    if (hit) return hit;
  }
  return null;
}

/**
 * The list's price for an item by its exact name (or a listed alias), never
 * by word matching: for an item with no rarity, where "Rope" must never be
 * priced as a Rope of Climbing (the Appraiser, appraise.js).
 *
 * @param {string} normName
 * @param {string} rulesVersion
 * @returns {number|null}
 */
function gbCuratedExactPrice(normName, rulesVersion) {
  const index = gbPriceIndex.built === GB_ITEM_PRICES ? gbPriceIndex : gbBuildPriceIndex();
  const table = index[rulesVersion === "legacy" ? "legacy" : "modern"];
  if (!table) return null;
  const exact = table.exact.get(normName);
  if (exact) return exact;
  const alias = index.aliases.get(normName);
  return (alias && table.exact.get(gbNormalizeName(alias))) || null;
}

/** Force the index to rebuild. Needed only when a table is mutated in place. */
function gbInvalidatePriceIndex() {
  gbPriceIndex = { built: null, legacy: null, modern: null };
}

Object.assign(globalThis, {
  GB_ITEM_PRICES, GB_PRICES_2014, GB_PRICES_2024_OVERRIDES, GB_PRICE_ALIASES, GB_WEAPON_BASES, GB_ARMOR_BASES
});

(globalThis.GB_RAN ??= new Set()).add("scripts/item-prices.js");
