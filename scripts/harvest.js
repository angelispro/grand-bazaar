/**
 * What a body shows when it becomes a pile, and what it keeps to itself.
 *
 * Turning the token itself into an Item Pile means the pile's contents ARE the
 * creature's inventory, which is most of what you want and a little of what
 * you very much do not: a gnoll's sheet holds its Bite, its Claws, its Rampage
 * feature and whatever it can cast, alongside the one scimitar worth taking.
 *
 * These are Item Piles' own per-pile filters, so nothing is deleted. The body
 * keeps every line on its sheet, the pile displays one of them, and reverting
 * the token gives the creature back whole. Measured against a test gnoll
 * carrying all five: the pile offered the scimitar and nothing else.
 *
 * `system.type.value` is where dnd5e records a natural weapon, which is the
 * only way to tell a claw from a dagger: both are items of type "weapon".
 */
const GB_BODY_FILTERS = Object.freeze([
  Object.freeze({ path: "type", filters: "spell,feat,class,subclass,background,race" }),
  Object.freeze({ path: "system.type.value", filters: "natural" })
]);

/**
 * Should a body that has just dropped be locked?
 *
 * Locked during a fight and opened when the fight ends, because a pile on the
 * map is clickable the moment the creature falls and a party that can loot
 * mid-round will. Outside an encounter there is nothing to protect, so it
 * opens straight away.
 *
 * @param {boolean} inCombat  whether an encounter is running
 * @returns {boolean}
 */
function gbBodyStartsLocked(inCombat) {
  return !!inCombat;
}

/**
 * grand-bazaar | harvest.js
 *
 * What can be taken from a thing once it stops moving.
 *
 * Two different questions wearing one coat, and keeping them apart is the whole
 * design.
 *
 * The first is what the creature was carrying, and dnd5e already knows: a
 * Bandit's statblock holds a Scimitar, a Light Crossbow and Leather Armor as
 * real items, and a Guard a Chain Shirt, a Shield and a Spear. Nothing needs
 * inventing; it needs filtering. A Wolf's "Bite" and an Adult Red Dragon's
 * "Claw" are items too, of subtype `natural`, and you cannot loot a bite.
 *
 * The second is what the creature was made of, which no statblock records. That
 * is read from what it is: a dragon yields hide and scale and teeth, a beast a
 * pelt, a construct scrap. Scaled by size, because a gargantuan dragon is not a
 * wyrmling, and priced by challenge, because the hide of something that nearly
 * killed you is worth more than a wolf's.
 *
 * Humanoids yield nothing here, deliberately. Their gear is their loot, and a
 * module that offered to harvest people for parts is a different module.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * What each kind of creature is made of, and how hard each part is to get out.
 *
 * `dc` is added to the creature's own difficulty, not a difficulty of its own.
 * A hide comes off anything with a knife and patience; a tooth fights back; a
 * claw is set deep and splits if you rush it. The offsets are flat, so they
 * matter most on the wolf and least on the dragon, which is the right way
 * round: butchering an ancient thing is hard everywhere, and butchering a
 * rabbit is only hard at the fiddly bits.
 *
 * Empty means nothing to take.
 */
const GB_HARVEST_BY_TYPE = Object.freeze({
  dragon:      [{ part: "Hide", gp: 250, dc: 0 }, { part: "Scale", gp: 100, dc: 1 }, { part: "Tooth", gp: 75, dc: 3 }, { part: "Claw", gp: 75, dc: 4 }],
  beast:       [{ part: "Pelt", gp: 5, dc: 0 }, { part: "Hide", gp: 4, dc: 0 }],
  // `needs`: offered only when the statblock, once read, has one. Not every
  // monstrosity has claws: the Kraken does not.
  monstrosity: [{ part: "Hide", gp: 25, dc: 0 }, { part: "Claw", gp: 15, dc: 4, needs: "Claw" }],
  giant:       [{ part: "Hide", gp: 40, dc: 0 }, { part: "Bone", gp: 20, dc: 2 }],
  plant:       [{ part: "Fibre", gp: 8, dc: 0 }, { part: "Sap", gp: 12, dc: 2 }],
  ooze:        [{ part: "Residue", gp: 20, dc: 3 }],
  aberration:  [{ part: "Chitin", gp: 60, dc: 1 }, { part: "Organ", gp: 90, dc: 5 }],
  elemental:   [{ part: "Mote", gp: 120, dc: 5 }],
  fey:         [{ part: "Dust", gp: 80, dc: 4 }],
  fiend:       [{ part: "Ichor", gp: 150, dc: 3 }, { part: "Horn", gp: 100, dc: 2 }],
  celestial:   [{ part: "Feather", gp: 150, dc: 1 }],
  undead:      [{ part: "Bone Dust", gp: 30, dc: 1 }],
  construct:   [{ part: "Scrap", gp: 35, dc: 0 }],
  // SW5E's own type (0.151.0): a droid is salvaged like a construct, with
  // Technology; its book page names its parts (plating, servomotors).
  droid:       [{ part: "Scrap", gp: 35, dc: 0 }],

  // Deliberately empty. Their gear is their loot.
  humanoid: [],
  swarm: []
});

/**
 * Parts a creature's own statblock names, read off its natural weapons.
 *
 * Measured across the 716 monsters in the packs: 561 have natural weapons
 * (Bite 241, Claw 115, Hooves 25, Beak 18, Gore 17, Talons 13, Sting 16,
 * Tentacle 13). The type table alone gave a Giant Spider the same Pelt and
 * Hide as a mule. The part names are the ones recipes already know where the
 * thing is one (a bite gives a Tooth, a pincer Chitin), so crafting reads them
 * with no new rows. A slam, a touch or a tail is not a part.
 */
const GB_HARVEST_ANATOMY = Object.freeze([
  Object.freeze({ words: ["bite", "bites", "fang", "fangs", "jaws"], part: "Tooth", gp: 20, dc: 3 }),
  Object.freeze({ words: ["claw", "claws", "rend", "talon", "talons", "scratch"], part: "Claw", gp: 15, dc: 4 }),
  Object.freeze({ words: ["gore", "horn", "horns", "ram", "antlers"], part: "Horn", gp: 25, dc: 2 }),
  Object.freeze({ words: ["tusk", "tusks"], part: "Tusk", gp: 30, dc: 3 }),
  Object.freeze({ words: ["sting", "stinger"], part: "Stinger", gp: 30, dc: 4 }),
  Object.freeze({ words: ["pincer", "pincers"], part: "Chitin", gp: 20, dc: 2 }),
  Object.freeze({ words: ["beak"], part: "Beak", gp: 10, dc: 2 }),
  Object.freeze({ words: ["tentacle", "tentacles"], part: "Tentacle", gp: 15, dc: 1 }),
  Object.freeze({ words: ["hooves", "hoof"], part: "Hoof", gp: 5, dc: 1 })
]);

/**
 * Whether an item is a breath weapon, by its name: "Fire Breath", "Breath
 * Weapon", never "Hold Breath", a trait a crocodile or a whale has, which
 * gave it a breath gland (found writing the SRD book, 0.141.0).
 *
 * @param {string} name
 * @returns {boolean}
 */
function gbIsBreathWeaponName(name) {
  const n = String(name ?? "");
  return /\bbreath\b/i.test(n) && !/\bhold(?:s|ing)?\s+(?:its\s+)?breath\b/i.test(n);
}

/** A poison attack's venom, a breath weapon's gland, a web's silk. */
const GB_HARVEST_VENOM = Object.freeze({ part: "Venom", gp: 50, dc: 5, single: true });
const GB_HARVEST_BREATH = Object.freeze({ part: "Organ", label: "Breath Gland", gp: 100, dc: 5, single: true });
// Silk is fibre, and crafts as fibre: named Spider Silk, counted as Fibre.
const GB_HARVEST_SILK = Object.freeze({ part: "Fibre", label: "Silk", gp: 20, dc: 2 });

/**
 * Rare parts: one per creature, far harder to cut out than its hide, and what
 * the unique crafts are made from. `dc` is added to the creature's own DC and
 * is not held to dcMax; `minCr` is the challenge a creature needs before it
 * has one. Appended only into the room left under GB_HARVEST_MAX_KINDS.
 */
const GB_HARVEST_RARE = Object.freeze({
  dragon:      [{ part: "Heart", gp: 300, dc: 8, minCr: 2 }, { part: "Eye", gp: 400, dc: 10, minCr: 5 }],
  beast:       [{ part: "Heart", gp: 300, dc: 6, minCr: 2 }],
  monstrosity: [{ part: "Heart", gp: 300, dc: 7, minCr: 2 }, { part: "Eye", gp: 400, dc: 8, minCr: 5 }],
  giant:       [{ part: "Blood", gp: 250, dc: 6, minCr: 2 }, { part: "Heart", gp: 300, dc: 8, minCr: 5 }],
  aberration:  [{ part: "Eye", gp: 400, dc: 8, minCr: 2 }, { part: "Brain", gp: 500, dc: 10, minCr: 5 }],
  fiend:       [{ part: "Heart", gp: 300, dc: 8, minCr: 2 }, { part: "Essence", gp: 400, dc: 10, minCr: 5 }],
  celestial:   [{ part: "Heart", gp: 300, dc: 8, minCr: 2 }, { part: "Essence", gp: 400, dc: 10, minCr: 5 }],
  elemental:   [{ part: "Core", gp: 350, dc: 8, minCr: 2 }],
  construct:   [{ part: "Core", gp: 350, dc: 8, minCr: 2 }],
  droid:       [{ part: "Core", gp: 350, dc: 8, minCr: 2 }],
  fey:         [{ part: "Heart", gp: 300, dc: 8, minCr: 2 }],
  plant:       [{ part: "Heartwood", gp: 200, dc: 6, minCr: 2 }],
  ooze:        [{ part: "Nucleus", gp: 200, dc: 6, minCr: 2 }],
  undead:      [{ part: "Essence", gp: 400, dc: 8, minCr: 2 }]
});

/** The rare parts by name. */
const GB_HARVEST_RARE_PARTS = new Set(Object.values(GB_HARVEST_RARE).flat().map(r => r.part));

/** The most kinds of part one creature offers, rare ones included. */
const GB_HARVEST_MAX_KINDS = 7;

/**
 * The parts a statblock names. Pure, over plain data the shell reads off the
 * body: its natural weapons with their damage types, the damage type of its
 * breath weapon if it has one, and whether it spins a web.
 *
 * @param {{naturals?: Array<{name: string, types?: string[]}>, breath?: string|null, web?: boolean}} anatomy
 * @returns {Array<{part: string, gp: number, dc: number, label?: string, single?: boolean, element?: string}>}
 */
function gbAnatomyParts(anatomy) {
  const out = [];
  for (const n of anatomy?.naturals ?? []) {
    const word = String(n?.name ?? "").toLowerCase().replace(/\(.*?\)/g, " ").trim().split(/\s+/).pop() ?? "";
    const row = GB_HARVEST_ANATOMY.find(r => r.words.includes(word));
    if (row && !out.some(p => p.part === row.part)) out.push({ part: row.part, gp: row.gp, dc: row.dc });
  }
  // The statblock's own numbers ride along, so the part can be used, not only
  // crafted with: see gbHarvestItem.
  if ((anatomy?.naturals ?? []).some(n => (n?.types ?? []).includes("poison"))) {
    out.push({ ...GB_HARVEST_VENOM, use: anatomy?.venom ? { kind: "venom", ...anatomy.venom } : null });
  }
  // A breath weapon that deals no damage (a Weakening Breath) still has a
  // gland; it is only named for an element when it breathes one.
  if (anatomy?.breath || anatomy?.hasBreath) {
    out.push({ ...GB_HARVEST_BREATH, ...(anatomy.breath ? { element: String(anatomy.breath) } : {}),
      use: anatomy?.breathUse ? { kind: "breath", ...anatomy.breathUse } : null });
  }
  if (anatomy?.web) out.push({ ...GB_HARVEST_SILK });
  return out;
}

/** An item's activities, from a live Collection or a stored plain object. */
function gbActivityList(item) {
  const acts = item?.system?.activities;
  if (!acts) return [];
  return typeof acts.values === "function" ? [...acts.values()] : Object.values(acts);
}

/** The first ability a save names: a string when stored, a Set when live. */
function gbSaveAbility(save) {
  const a = save?.ability;
  if (typeof a === "string") return a || null;
  return [...(a ?? [])][0] ?? null;
}

/**
 * A save's DC. Live, dnd5e's own prepared value. Stored, a flat DC is the
 * number in its formula, and a 2024 statblock's DC names an ability instead
 * ({calculation: "con"}), which is 8 + proficiency + that ability's modifier.
 *
 * @param {object} save
 * @param {{prof?: number, mods?: Object<string, number>}} [creature]
 * @returns {number|null}
 */
function gbSaveDC(save, { prof = 2, mods = {} } = {}) {
  const live = Number(save?.dc?.value);
  if (live) return live;
  const calc = String(save?.dc?.calculation ?? "");
  if (calc && calc in GB_ABILITY_WORDS) return 8 + (Number(prof) || 2) + (Number(mods?.[calc]) || 0);
  return Number(save?.dc?.formula) || null;
}

/** A damage part as plain data. */
function gbPlainDamage(p) {
  return { number: Number(p?.number) || null, denomination: Number(p?.denomination) || null,
    bonus: String(p?.bonus ?? ""), types: [...(p?.types ?? [])] };
}

/**
 * A creature's venom, as the statblock gives it. Its poison save when it has
 * one (a Wyvern's Stinger: DC 15 Constitution, 7d6); otherwise the poison its
 * bite adds on a hit, at the DC the creature's own numbers give (8 +
 * proficiency + Constitution), which is how a monster's DC is worked out.
 * Pure: reads fields only.
 *
 * @param {Array} items  the creature's items
 * @param {{prof?: number, conMod?: number}} creature
 * @returns {{ability: string, dc: number, parts: object[]}|null}
 */
function gbVenomFrom(items, { prof = 2, conMod = 0, mods = null } = {}) {
  const creature = { prof, mods: mods ?? { con: conMod } };
  const naturals = (items ?? []).filter(i => gbIsAnatomy(i));
  const isPoison = (p) => [...(p?.types ?? [])].includes("poison");
  for (const item of naturals) {
    for (const a of gbActivityList(item)) {
      const poison = (a?.damage?.parts ?? []).filter(isPoison);
      if (a?.type === "save" && poison.length) {
        return { ability: gbSaveAbility(a.save) ?? "con", dc: gbSaveDC(a.save, creature) ?? 8 + prof + conMod, parts: poison.map(gbPlainDamage) };
      }
    }
  }
  for (const item of naturals) {
    const poison = [item?.system?.damage?.base, ...gbActivityList(item).flatMap(a => a?.damage?.parts ?? [])].filter(isPoison);
    if (poison.length) return { ability: "con", dc: 8 + (Number(prof) || 2) + (Number(conMod) || 0), parts: poison.map(gbPlainDamage) };
  }
  return null;
}

/**
 * A breath weapon, as the statblock gives it: its save, its damage and its
 * area. Null for a breath with no save activity. Pure.
 *
 * @param {object} item  the breath weapon's item
 * @returns {{ability: string, dc: number, parts: object[], template: object}|null}
 */
function gbBreathFrom(item, creature = {}) {
  const a = gbActivityList(item).find(x => x?.type === "save");
  if (!a) return null;
  // A breath that only lays a condition (a paralysing or weakening breath)
  // would make an item that does nothing, so it stays a plain part.
  if (!(a.damage?.parts ?? []).some(p => Number(p?.number) && Number(p?.denomination))) return null;
  const t = a.target?.template ?? {};
  return {
    ability: gbSaveAbility(a.save) ?? "dex",
    dc: gbSaveDC(a.save, creature) ?? 10,
    parts: (a.damage?.parts ?? []).map(gbPlainDamage),
    template: { type: String(t.type ?? ""), size: String(t.size ?? ""), units: String(t.units ?? "ft") }
  };
}

/** Every part name harvesting can yield, for checking a recipe journal's rows. */
function gbHarvestPartNames() {
  return [...new Set([
    ...Object.values(GB_HARVEST_BY_TYPE).flat().map(r => r.part),
    ...GB_HARVEST_ANATOMY.map(r => r.part),
    GB_HARVEST_VENOM.part, GB_HARVEST_BREATH.part, GB_HARVEST_SILK.part,
    ...GB_HARVEST_RARE_PARTS,
    // Read lazily: the feature table is defined further down this file.
    ...GB_HARVEST_FEATURES.map(r => r.part),
    // And what a creature can be made of (harvest books).
    ...GB_BODY_MATERIAL_PARTS
  ])];
}

/** How hard the creature itself is, before any part's own difficulty. */
const GB_HARVEST_DEFAULTS = {
  baseDC: 10,
  // Challenge, divided. An ancient dragon should be hard to take apart even
  // for somebody who has done it before.
  perChallenge: 1 / 3,
  // Bulk is its own problem: reaching anything on a gargantuan corpse is work.
  tinyDC: 0, smDC: 0, medDC: 0, lgDC: 1, hugeDC: 2, grgDC: 3,
  dcMin: 5,
  dcMax: 30
};

/** How much of it there is. A gargantuan dragon is not a wyrmling. */
const GB_HARVEST_BY_SIZE = Object.freeze({
  tiny: 1, sm: 1, med: 1, lg: 2, huge: 3, grg: 5
});

/** Words for how old a creature is, which say nothing about what it is. */
const GB_CREATURE_AGES = new Set(["adult", "young", "ancient", "wyrmling", "juvenile", "venerable"]);

/** dnd5e's own creature types: what a type has to come down to. */
const GB_CREATURE_TYPES = Object.freeze(["aberration", "beast", "celestial", "construct", "dragon", "elemental", "fey",
  "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant", "undead",
  // SW5E's (0.151.0): only ever written in an SW5E world.
  "droid"]);

/** What a droid or a construct is taken apart with in an SW5E world (0.151.0). */
const GB_SALVAGE_SKILL = "tec";

/**
 * Whether a body is salvaged rather than butchered: a droid or a construct,
 * in an SW5E world (owner, 2026-10-31). A fantasy construct is as it was. Pure.
 *
 * @param {{type?: string, sw5e?: boolean}} args
 * @returns {boolean}
 */
function gbIsSalvage({ type = "", sw5e = false } = {}) {
  return !!sw5e && ["droid", "construct"].includes(type);
}

/**
 * The skills a body may be taken apart with: Technology for salvage, else
 * Survival, Nature and Medicine; `all` for a window of several bodies, where
 * any of them may be either. Pure.
 *
 * @param {{type?: string, sw5e?: boolean, all?: boolean}} args
 * @returns {string[]}
 */
function gbHarvestSkillKeys({ type = "", sw5e = false, all = false } = {}) {
  const living = ["sur", "nat", "med"];
  if (all) return sw5e ? [...living, GB_SALVAGE_SKILL] : living;
  return gbIsSalvage({ type, sw5e }) ? [GB_SALVAGE_SKILL] : living;
}

/**
 * A creature's type for the harvest: its sheet's own, else the one its book
 * page names ("Medium droid, challenge 1. ..."). Dawn of Defiance's Cloud City
 * Patrol Droid and CZ-3T6 have no type on their sheets. Pure.
 *
 * @param {{type?: string}} facts
 * @param {{type?: string, what?: string}|null} book  its page, or what a page says
 * @returns {string}
 */
function gbHarvestFactsType(facts, book) {
  if (facts?.type) return facts.type;
  if (book?.type) return book.type;
  return String(book?.what ?? "").split(/[\s,.]+/).map(w => gbHarvestType(w).type).find(Boolean) ?? "";
}

/**
 * Harvest rows at a price scale: ten in an SW5E world, where a part's credits
 * step as the shop rules do (GB_SW5E_PRICE_STEPS). Pure.
 *
 * @param {Array<{priceGp: number}>} rows
 * @param {number} scale
 * @returns {Array}
 */
function gbHarvestPriced(rows, scale = 1) {
  const by = Number(scale) || 1;
  return by === 1 ? [...(rows ?? [])] : (rows ?? []).map(r => ({ ...r, priceGp: Math.round((Number(r.priceGp) || 0) * by * 100) / 100 }));
}

/** The price scale for this world's parts: ten in SW5E, else one. */
function gbHarvestPriceScale() {
  return typeof gbIsSw5e === "function" && gbIsSw5e() ? 10 : 1;
}

/**
 * A creature's type as a campaign wrote it, read down to one of dnd5e's own:
 * "Monstrosity (Yoten)" is a monstrosity, "Construct (Wicker)" a construct,
 * "Swarm of Tiny Constructs" a swarm of constructs, and a custom type is read
 * the same way from its own text. Measured on the owner's two campaigns, where
 * imported and hand-made actors wrote their types every one of these ways.
 *
 * @param {string} value   system.details.type.value
 * @param {string} [custom] system.details.type.custom
 * @returns {{type: string, swarm: string}} type "" when nothing names one
 */
function gbHarvestType(value, custom = "") {
  const text = String(value ?? "").trim().toLowerCase();
  if (text === "custom") return gbHarvestType(custom);
  // A type word, singular: "beasts", "undead", and a campaign's "contructs".
  const word = (w) => {
    const plain = String(w ?? "").replace(/[^a-z]/g, "").replace(/^contruct/, "construct");
    return GB_CREATURE_TYPES.find(t => plain === t || plain === `${t}s`) ?? "";
  };
  if (GB_CREATURE_TYPES.includes(text)) return { type: text, swarm: "" };
  const swarm = text.match(/^swarm of (\w+) (\w+)/);
  if (swarm && word(swarm[2])) return { type: word(swarm[2]), swarm: swarm[1] };
  return { type: word(text.split(/[\s(]+/)[0]), swarm: "" };
}

/**
 * A challenge rating as players say it: 1/8, 1/4, 1/2, else the number
 * (playtest, 0.130.0: "challenge 0.25").
 *
 * @param {number} cr
 * @returns {string}
 */
function gbCrText(cr) {
  const n = Number(cr) || 0;
  const fractions = { 0.125: "1/8", 0.25: "1/4", 0.5: "1/2" };
  return fractions[n] ?? String(n);
}

/**
 * What a creature is, for naming its parts: "Adult White Dragon" is a White
 * Dragon, "Red Dragon Wyrmling" a Red Dragon, "Frost Giant of Evil Water" a
 * Frost Giant, "Wolf 2" a Wolf.
 *
 * Parts are named for this rather than for the last word alone because Item
 * Piles stacks loot by name: a white and a silver dragon both yielded "Cold
 * Dragon Scale", and three of each looted into one bag became six recorded as
 * white, so a recipe that takes only a white dragon's scales took the silver
 * ones. Found live.
 *
 * @param {string} name
 * @returns {string}
 */
function gbCreatureKind(name, { keepAge = false } = {}) {
  const whole = String(name ?? "").replace(/\([^)]*\)/g, " ").split(/\s+[-\u2013]\s+/).at(-1);
  // A title after "of" is not the kind ("Frost Giant of Evil Water"), unless a
  // single word stands before it: a "Swarm of Rats" is not a Swarm.
  const before = whole.split(/\s+of\s+/i)[0];
  const kind = before.trim().split(/\s+/).length > 1 ? before : whole;
  const words = kind.replace(/,/g, " ").split(/\s+/)
    // A canvas number or initial ("Wolf 2", "ZZ Dragon 2") is how a GM tells
    // two apart, not part of what they are.
    // A rare part keeps the age (keepAge): a young dragon's heart and an adult's
    // are different crafts, and Item Piles would stack them under one name.
    .filter(w => /^[a-z][a-z'-]{1,}$/i.test(w) && (w.length > 2 || /^(of|the)$/i.test(w)) && (keepAge || !GB_CREATURE_AGES.has(w.toLowerCase())))
    .map(w => /^(of|the)$/i.test(w) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1));
  // Nothing word-shaped at all ("77") still answers, rather than yielding nothing.
  return words.length ? words.join(" ") : (String(name ?? "").trim().split(/\s+/).at(-1) ?? "");
}

/** The damage types a part's old name could open with ("Cold Dragon Scale"). */
const GB_PART_ELEMENT_WORDS = new Set(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
  "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);

/**
 * The name an old-style part should have, or null when it needs none.
 *
 * Before parts were named for their creature, a part was its creature's last
 * word and its part ("Giant Hide"), with an element in front when there was
 * exactly one ("Cold Dragon Scale"). Item Piles stacks loot by name, so a
 * white and a silver dragon's scales merged. This names an old part the way
 * harvesting names one now, from the creature the part already records. A
 * breath gland keeps the breath it was named for.
 *
 * A part already named for its creature, or one a GM's own harvest line
 * named ("Wing Membrane"), is left alone: only a name built the old way is
 * rebuilt.
 *
 * @param {string} name
 * @param {{creature?: string, part?: string}} harvest  the part's own record
 * @returns {string|null}
 */
function gbRenamedPart(name, harvest) {
  const kind = gbCreatureKind(harvest?.creature ?? "");
  const current = String(name ?? "").trim();
  if (!kind || !harvest?.creature || !current || current.startsWith(`${kind} `)) return null;

  // The old naming's creature word: the last real word of the creature's name.
  const words = String(harvest.creature).replace(/[(),]/g, " ").split(/\s+/).filter(Boolean);
  const proper = [...words].reverse().find(w => /^[a-z][a-z'-]{2,}$/i.test(w)) ?? words.at(-1) ?? "";
  const word = proper ? proper[0].toUpperCase() + proper.slice(1) : "";
  const at = word ? current.indexOf(`${word} `) : -1;
  if (at < 0) return null;

  const prefix = current.slice(0, at).trim();
  const rest = current.slice(at + word.length + 1).trim();
  if (!rest) return null;
  if (prefix && !GB_PART_ELEMENT_WORDS.has(prefix.toLowerCase())) return null;
  const renamed = prefix && /^Breath Gland\b/.test(rest) ? `${kind} ${prefix} ${rest}` : `${kind} ${rest}`;
  return renamed === current ? null : renamed;
}

/**
 * Is this item part of the creature rather than something it picked up?
 *
 * dnd5e marks a natural attack with the `natural` weapon type, which is what
 * separates a dragon's Claw from a bandit's Scimitar. Anything with no price
 * is treated the same way: a statblock's improvised "Slam" is not merchandise.
 *
 * @param {object} item  an Item document or its source data
 * @returns {boolean}
 */
function gbIsAnatomy(item) {
  if (String(item?.type) !== "weapon") return false;
  return String(item?.system?.type?.value ?? "") === "natural";
}

/**
 * What the creature was carrying and a party could pick up.
 *
 * @param {Array} items
 * @returns {Array} the same item objects, filtered
 */
function gbCarriedLoot(items) {
  const keep = new Set(["weapon", "equipment", "consumable", "tool", "loot", "container"]);
  return (items ?? []).filter(i => keep.has(String(i?.type)) && !gbIsAnatomy(i));
}

/**
 * Parts from what a creature can do: the features its statblock names. Each
 * row is one part however many of its features a creature has; the last
 * eight are the features the owner's campaigns use most.
 */
const GB_HARVEST_FEATURES = Object.freeze([
  { features: ["Magic Resistance"], part: "Spellward Gland", gp: 150, dc: 6, tool: "alchemist" },
  { features: ["Amphibious", "Water Breathing"], part: "Gills", gp: 40, dc: 2, tool: "leatherworker" },
  { features: ["Spider Climb", "Web Walker"], part: "Clinging Pads", gp: 30, dc: 2, tool: "leatherworker" },
  { features: ["Pounce", "Charge", "Trampling Charge", "Standing Leap", "Leap"], part: "Spring Tendon", gp: 30, dc: 2, tool: "leatherworker" },
  { features: ["False Appearance"], part: "Mimic Skin", gp: 60, dc: 4, tool: "leatherworker" },
  { features: ["Shapechanger", "Shape-Shift", "Change Shape"], part: "Shifting Ichor", gp: 120, dc: 6, tool: "alchemist" },
  { features: ["Teleport"], part: "Blink Gland", gp: 150, dc: 6, tool: "alchemist" },
  { features: ["Invisibility"], part: "Vanishing Gland", gp: 200, dc: 8, tool: "alchemist" },
  { features: ["Regeneration"], part: "Regenerating Flesh", gp: 150, dc: 6, tool: "alchemist" },
  { features: ["Ice Walk"], part: "Frost Pads", gp: 40, dc: 2, tool: "leatherworker" },
  { features: ["Ink Cloud"], part: "Ink Sac", gp: 5, dc: 0, tool: "alchemist" },
  { features: ["Incorporeal Movement", "Etherealness"], part: "Ectoplasm", gp: 120, dc: 6, tool: "alchemist" },
  { features: ["Siege Monster"], part: "Siege Sinew", gp: 80, dc: 4, tool: "leatherworker" },
  { features: ["Amorphous"], part: "Pliant Gel", gp: 60, dc: 4, tool: "alchemist" },
  { features: ["Devil's Sight"], part: "Darksight Gland", gp: 80, dc: 4, tool: "alchemist" },
  { features: ["Shadow Stealth"], part: "Umbral Skin", gp: 80, dc: 4, tool: "leatherworker" },
  { features: ["Mind Blast", "Psionics"], part: "Psionic Node", gp: 150, dc: 6, tool: "alchemist" },
  { features: ["Flyby"], part: "Wind Pinion", gp: 40, dc: 2, tool: "leatherworker" },
  { features: ["Illumination"], part: "Glow Gland", gp: 40, dc: 2, tool: "alchemist" }
]);

/** At most this many feature parts, beyond a creature's seven kinds. */
const GB_HARVEST_MAX_FEATURES = 2;

/**
 * A feature's name as the table reads it: "Regeneration (Recharge 5-6)." is
 * regeneration, and a curly apostrophe a straight one.
 *
 * @param {string} name
 * @returns {string}
 */
function gbFeatureName(name) {
  return String(name ?? "").toLowerCase().replace(/\u2019/g, "'").replace(/\s*\(.*?\)\s*/g, " ")
    .replace(/[.:]+\s*$/, "").replace(/\s+/g, " ").trim();
}

/**
 * The parts a creature's features give: at most two, in table order, one per
 * row. Each is one per creature, valued and made harder like any other part.
 *
 * @param {{name: string, features: string[], cr?: number, creatureDC: number, worth?: number, signature?: object}} args
 * @returns {object[]} harvest rows, flagged `feature`
 */
function gbFeatureParts({ name = "", features = [], creatureDC = 0, worth = 1, signature = null } = {}) {
  const have = new Set((features ?? []).map(gbFeatureName));
  const kind = gbCreatureKind(name);
  return GB_HARVEST_FEATURES.filter(r => r.features.some(f => have.has(f.toLowerCase())))
    .slice(0, GB_HARVEST_MAX_FEATURES)
    .map(r => ({
      part: r.part, name: `${kind} ${r.part}`.trim(), qty: 1, single: true,
      dc: (Number(creatureDC) || 0) + r.dc, signature, use: null,
      priceGp: Math.max(1, Math.round(r.gp * (Number(worth) || 1))), feature: true
    }));
}

/**
 * What a swarm yields: its members' small parts, found by a member word
 * anywhere in its name ("Swarm of Ravens", "Witchbeetle Swarm"), each counted
 * as a part recipes already use.
 */
const GB_SWARM_PARTS = Object.freeze([
  Object.freeze({ words: ["rat"], label: "Pelt", part: "Pelt" }),
  Object.freeze({ words: ["bat"], label: "Wing", part: "Hide" }),
  Object.freeze({ words: ["raven"], label: "Feather", part: "Feather" }),
  Object.freeze({ words: ["spider"], label: "Silk", part: "Fibre" }),
  Object.freeze({ words: ["insect", "beetle", "centipede", "wasp"], label: "Carapace", part: "Chitin" }),
  Object.freeze({ words: ["snake"], label: "Fang", part: "Tooth" }),
  Object.freeze({ words: ["quipper", "piranha"], label: "Teeth", part: "Tooth" }),
  Object.freeze({ words: ["claw"], label: "Claw", part: "Claw", name: "Crawling Claw" })
]);

/** How many of a swarm's parts, by the swarm's own size. */
const GB_SWARM_COUNTS = Object.freeze({ med: 6, lg: 12, huge: 24, grg: 48 });

/**
 * A swarm's one kind of part: named for its members, as many as its size
 * gives, at a gold piece each and the swarm's own DC. Nothing for a swarm
 * whose members the table does not know.
 *
 * @param {{name: string, size?: string}} swarm
 * @param {{creatureDC?: number, yieldScale?: number, signature?: object}} [opts]
 * @returns {object[]}
 */
function gbSwarmParts({ name = "", size = "med" } = {}, { creatureDC = 0, yieldScale = 1, signature = null } = {}) {
  const words = String(name ?? "").toLowerCase().match(/[a-z]+/g) ?? [];
  const scale = Number(yieldScale) > 0 ? Number(yieldScale) : 1;
  // The whole word; a long member word may also end a compound ("Witchbeetle"),
  // a short one may not ("wombats" are no bats, "brats" no rats).
  const names = (x, w) => x === w || x === `${w}s` || (w.length >= 5 && (x.endsWith(w) || x.endsWith(`${w}s`)));
  for (const row of GB_SWARM_PARTS) {
    const word = row.words.find(w => words.some(x => names(x, w)));
    if (!word) continue;
    return [{
      part: row.part, name: row.name ?? `${word[0].toUpperCase()}${word.slice(1)} ${row.label}`,
      qty: Math.max(1, Math.round((GB_SWARM_COUNTS[size] ?? 6) * scale)), single: false,
      dc: Number(creatureDC) || 0, signature, use: null, priceGp: 1, swarm: true
    }];
  }
  return [];
}

/**
 * Whether a GM gave this creature a name of its own: its name differs from
 * the compendium creature it was made from, a numbered copy ("Wolf (2)",
 * "Wolf 2") aside. A creature with no compendium source is never renamed.
 *
 * @param {string} name
 * @param {string} sourceName
 * @returns {boolean}
 */
function gbIsRenamed(name, sourceName) {
  // "Wolf (2)", "Wolf (Copy)", "Zombie (dead)" and "Wolf 2" are all still a wolf.
  const norm = (n) => String(n ?? "").trim().toLowerCase().replace(/\s*\([^)]*\)$/, "").replace(/\s+\d+$/, "").replace(/\s+/g, " ");
  const a = norm(name);
  const b = norm(sourceName);
  return !!a && !!b && a !== b;
}

/**
 * The trophy a legendary or renamed creature yields: its head (a skull for
 * the undead, a core for constructs and elementals), one per creature, judged
 * on its own DC four above the creature's, worth 25 times its challenge
 * squared and at least 100 gp. Only a creature whose type yields parts.
 *
 * @param {{name: string, type: string, cr?: number, legendary?: boolean, sourceName?: string}} creature
 * @param {number} creatureDC
 * @returns {object|null}
 */
function gbTrophyPart({ name = "", type = "", cr = 0, legendary = false, sourceName = "", linked = true } = {}, creatureDC = 0) {
  // A rename counts for a named individual only: the actor itself, never an
  // unlinked copy of a creature a module renamed ("Walking Corpse").
  const renamed = gbIsRenamed(name, sourceName) && linked !== false;
  if (!legendary && !renamed) return null;
  if (!(GB_HARVEST_BY_TYPE[String(type ?? "").toLowerCase()] ?? []).length) return null;
  const t = String(type).toLowerCase();
  const form = t === "undead" ? "Skull" : ["construct", "elemental"].includes(t) ? "Core" : "Head";
  const c = Math.max(0, Number(cr) || 0);
  // Always the creature's own: "Tiamat's Head", never "Tiamat Head". The name
  // it had before rides along, so a body tried under it stays tried and a GM's
  // line naming it still finds it (gbApplyHarvestTable).
  return {
    part: "Trophy", name: `${name}'s ${form}`, ...(renamed ? {} : { legacyName: `${name} ${form}` }),
    form, renamed, sourceName: String(sourceName ?? ""),
    qty: 1, single: true, trophy: true, dc: (Number(creatureDC) || 0) + 4, signature: null, use: null,
    priceGp: Math.max(100, Math.round(25 * c * c))
  };
}

/**
 * The kind a creature's parts are named for: its compendium creature's when a
 * GM renamed it ("Infernax" yields Red Dragon parts), its own otherwise.
 *
 * @param {{name: string, sourceName?: string}} facts
 * @returns {string}
 */
function gbPartsKindOf(facts) {
  return gbCreatureKind(gbIsRenamed(facts?.name, facts?.sourceName) ? facts.sourceName : facts?.name);
}

/**
 * What a Reach up to label may start with, to be dropped from it: the kind the
 * creature's parts are named for, and its own kind and name, which a GM's
 * Bazaar Harvest line for a renamed creature may use ("Infernax Hide").
 *
 * @param {{name: string, sourceName?: string}} facts
 * @returns {string[]}
 */
function gbLadderPrefixes(facts) {
  const name = String(facts?.name ?? "").trim();
  return [...new Set([gbPartsKindOf(facts), gbCreatureKind(name), name].filter(Boolean))];
}

/** A part judged on its own DC, never the common parts' shared one: a rare part or a trophy. */
function gbOwnDcPart(p) {
  return gbIsRarePart(p) || !!p?.trophy;
}

/**
 * How the killing blow left the body: by its damage type, the parts it
 * touches and what became of them. Slashing, piercing and the rest are a
 * clean kill.
 */
const GB_KILLED_BY = Object.freeze([
  Object.freeze({ types: ["fire"], word: "scorched", parts: ["Hide", "Pelt", "Scale", "Feather"], effect: "halve" }),
  // A blow can leave nothing: what burns, melts or disperses is not offered.
  Object.freeze({ types: ["fire"], word: "burned to ash", parts: ["Withies", "Timber", "Cloth"], effect: "none" }),
  Object.freeze({ types: ["fire"], word: "melted", parts: ["Ice Shard"], effect: "none" }),
  Object.freeze({ types: ["fire"], word: "charred", parts: ["Grave Flesh"], effect: "halve" }),
  Object.freeze({ types: ["acid"], word: "corroded", parts: ["Hide", "Pelt", "Scale", "Feather", "Chitin", "Scrap"], effect: "halve" }),
  Object.freeze({ types: ["bludgeoning", "force", "thunder"], word: "splintered", parts: ["Bone", "Tooth", "Horn", "Claw", "Tusk", "Beak"], effect: "halve" }),
  Object.freeze({ types: ["bludgeoning", "force", "thunder"], word: "shattered", parts: ["Stone", "Ice Shard"], effect: "halve" }),
  Object.freeze({ types: ["bludgeoning", "thunder"], word: "shattered", parts: ["Crystal Shard"], effect: "halve" }),
  Object.freeze({ types: ["bludgeoning"], word: "shattered", parts: ["Coral"], effect: "halve" }),
  Object.freeze({ types: ["bludgeoning"], word: "crumbled", parts: ["Clay"], effect: "halve" }),
  // The soft organs, and the materials that spoil: they keep twice as long.
  Object.freeze({ types: ["cold"], word: "frozen", parts: ["Heart", "Eye", "Blood", "Brain", "Nucleus",
    "Grave Flesh", "Ice Shard", "Living Brine", "Ether"], effect: "frozen" }),
  // Cold puts embers out rather than keeping them: they are never frozen.
  Object.freeze({ types: ["cold"], word: "snuffed", parts: ["Embers"], effect: "none" }),
  Object.freeze({ types: ["necrotic"], word: "blighted", parts: ["Heart", "Blood", "Eye", "Brain", "Organ"], effect: "damaged" }),
  Object.freeze({ types: ["psychic"], word: "addled", parts: ["Brain"], effect: "damaged" }),
  Object.freeze({ types: ["radiant"], word: "dispersed", parts: ["Ether"], effect: "none" }),
  Object.freeze({ types: ["lightning"], word: "boiled off", parts: ["Living Brine"], effect: "halve" })
]);

/**
 * What a creature can be made of, when a harvest book says so: each
 * material's part (what it counts as), its base price and DC step, priced and
 * stepped as the type table's parts are. The killing blow and spoiling read
 * the part, so a book's own part ("Living Withies, counts as Withies") burns
 * as withies do.
 */
const GB_BODY_MATERIALS = Object.freeze({
  wicker: Object.freeze({ part: "Withies", gp: 10, dc: 0, label: "wicker" }),
  wood: Object.freeze({ part: "Timber", gp: 15, dc: 0, label: "wood" }),
  stone: Object.freeze({ part: "Stone", gp: 10, dc: 1, label: "stone" }),
  metal: Object.freeze({ part: "Scrap", gp: 35, dc: 0, label: "metal" }),
  clay: Object.freeze({ part: "Clay", gp: 8, dc: 0, label: "clay" }),
  bone: Object.freeze({ part: "Bone", gp: 20, dc: 2, label: "bone" }),
  deadFlesh: Object.freeze({ part: "Grave Flesh", gp: 3, dc: 0, label: "dead flesh" }),
  // Ether, never Ectoplasm: that is the Incorporeal Movement feature's part,
  // and a ghost with no page must keep it as it was.
  spirit: Object.freeze({ part: "Ether", gp: 40, dc: 3, label: "spirit" }),
  ice: Object.freeze({ part: "Ice Shard", gp: 15, dc: 1, label: "ice" }),
  crystal: Object.freeze({ part: "Crystal Shard", gp: 40, dc: 2, label: "crystal" }),
  cloth: Object.freeze({ part: "Cloth", gp: 3, dc: 0, label: "cloth" }),
  coral: Object.freeze({ part: "Coral", gp: 25, dc: 1, label: "coral" }),
  ember: Object.freeze({ part: "Embers", gp: 30, dc: 2, label: "ember" }),
  brine: Object.freeze({ part: "Living Brine", gp: 25, dc: 2, label: "brine" })
});

/** The materials' parts, by name. */
const GB_BODY_MATERIAL_PARTS = new Set(Object.values(GB_BODY_MATERIALS).map(m => m.part));

/** How many days a material's part keeps, when spoiling is on. The rest keep. */
const GB_BODY_MATERIAL_SPOIL_DAYS = Object.freeze({ "Grave Flesh": 3, Ether: 1, "Ice Shard": 1, Embers: 1, "Living Brine": 3 });

/**
 * The damage type that did the most of a hit, summed by type: what a killing
 * blow is remembered for. Healing and temporary hit points never count.
 *
 * @param {Array<{value: number, type?: string}>} damages
 * @returns {string} "" when no part of the hit had a type
 */
function gbLargestDamageType(damages) {
  const sums = new Map();
  for (const d of damages ?? []) {
    const type = String(d?.type ?? "");
    if (!type || type === "healing" || type === "temphp") continue;
    sums.set(type, (sums.get(type) ?? 0) + Math.abs(Number(d?.value) || 0));
  }
  return [...sums].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** Every rule a damage type carries: fire scorches hide and burns withies. */
function gbCausesOf(type) {
  const t = String(type ?? "").toLowerCase();
  return t ? GB_KILLED_BY.filter(r => r.types.includes(t)) : [];
}

/**
 * The parts as the killing blow left them: halved (never below one), frozen
 * (they keep twice as long) or ruined (damaged whatever the roll), each
 * marked with the word for it. A swarm's parts and a trophy are untouched,
 * and a magical part (gbIsMagicalPart) is never harmed, only frozen.
 *
 * @param {object[]} parts  harvest rows
 * @param {string} killedBy  the damage type of the blow that dropped it
 * @returns {object[]}
 */
function gbApplyCause(parts, killedBy) {
  const rows = gbCausesOf(killedBy);
  if (!rows.length) return parts;
  return (parts ?? []).map(p => {
    // Marked once: a GM's line laid over the yield is judged after it, and
    // what the yield already judged is never halved twice.
    if (p?.swarm || p?.trophy || p?.cause) return p;
    const row = rows.find(r => r.parts.includes(p?.part));
    if (!row) return p;
    // Magic is never harmed: not scorched, blighted or burned away. Frozen is
    // no harm (it keeps twice as long), so a magical heart still freezes.
    if (gbIsMagicalPart(p) && row.effect !== "frozen") return p;
    // Halving only what there is more than one of: a single hide stays whole,
    // and nothing claims it was lost.
    if (row.effect === "halve") return (Number(p.qty) || 1) > 1 ? { ...p, qty: Math.max(1, Math.floor(Number(p.qty) / 2)), cause: row.word } : p;
    if (row.effect === "frozen") return { ...p, frozen: true, cause: row.word };
    if (row.effect === "none") return { ...p, gone: true, cause: row.word };
    return { ...p, ruined: true, cause: row.word };
  });
}

/** A part's price multiplier by challenge: doubled at 10, tripled at 20. */
function gbPartWorth(cr) {
  return 1 + (Math.max(0, Number(cr) || 0) / 10);
}

/**
 * What the creature was made of.
 *
 * Quantity comes from size and price from challenge, on the principle that a
 * bigger thing yields more of the same stuff while a harder thing yields better
 * stuff. Both are multipliers on a base so a GM retuning one table does not
 * have to retune the other.
 *
 * @param {object} args
 * @param {string} args.name
 * @param {string} args.type    the creature type, lower case
 * @param {string} [args.size]  dnd5e's key: tiny, sm, med, lg, huge, grg
 * @param {number} [args.cr]
 * @param {string} [args.swarm] dnd5e's swarm size, set only on swarms
 * @param {Array|Set} [args.di]  damage immunities, for the part's signature
 * @param {Array|Set} [args.dr]  damage resistances, for the part's signature
 * @param {Array|Set} [args.ci]  condition immunities, for the part's signature
 * @returns {Array<{name: string, qty: number, priceGp: number, part: string, signature: object}>}
 */
function gbHarvestYield({ name = "", type = "", size = "med", cr = 0, swarm = "", di, dr, ci, anatomy = null,
                          senses = null, telepathy = 0, str = 0, features = [], legendary = false, sourceName = "",
                          killedBy = "", linked = true } = {}, config) {
  // You cannot skin a swarm. dnd5e does not give swarms a type of their own:
  // a Swarm of Rats is a `beast` with `details.type.swarm` set, so the type
  // table alone offered a Rats Pelt and a Spiders Pelt. Found by running this
  // over all 331 monsters rather than over the four I had in mind.
  // A swarm yields its members' small parts instead, when the GM wants them.
  if (String(swarm ?? "").trim()) {
    if (config?.swarms !== true) return [];
    const opts = { creatureDC: gbHarvestDC({ cr, size }, config), yieldScale: config?.yieldScale,
                   signature: gbCreatureSignature({ type, di, dr, ci }, config) };
    // A renamed swarm ("Squeakers") is its compendium swarm's members; failing
    // that, whatever its own name says it is made of.
    const fromSource = gbIsRenamed(name, sourceName) ? gbSwarmParts({ name: sourceName, size }, opts) : [];
    return fromSource.length ? fromSource : gbSwarmParts({ name, size }, opts);
  }

  const parts = GB_HARVEST_BY_TYPE[String(type ?? "").toLowerCase()] ?? [];
  if (!parts.length) return [];

  // A creature its GM renamed ("Infernax") yields its compendium creature's
  // parts ("Red Dragon Hide"), so recipes and wants know them; its trophy keeps
  // its own name.
  const renamed = gbIsRenamed(name, sourceName);
  const partsOf = renamed ? sourceName : name;
  const kind = gbCreatureKind(partsOf);
  if (!kind) return [];
  // The name each part had before the rename ("Infernax Hide"), so a part
  // already tried, or a GM's line written for it, still counts. Common and
  // feature parts were named for the plain kind, rare parts kept the age word.
  const withLegacy = (keepAge) => (p) => {
    const from = gbCreatureKind(partsOf, { keepAge });
    const to = gbCreatureKind(name, { keepAge });
    if (!renamed || !from || !to || !String(p.name).startsWith(`${from} `)) return p;
    return { ...p, legacyName: `${to} ${String(p.name).slice(from.length + 1)}` };
  };

  // The GM's parts-per-body slider scales it, never below one. A part that
  // is one per creature (a gland, a venom sac) stays one, below.
  const scale = Number(config?.yieldScale) > 0 ? Number(config.yieldScale) : 1;
  const bulk = Math.max(1, Math.round((GB_HARVEST_BY_SIZE[String(size ?? "med")] ?? 1) * scale));
  // A flat multiplier rather than a curve: doubling at CR 10 and triple at 20
  // is generous enough to matter and simple enough for a GM to predict.
  const worth = gbPartWorth(cr);

  const creatureDC = gbHarvestDC({ cr, size }, config);

  // Read once for the whole creature rather than per part: every part of one
  // corpse carries the same thing.
  const signature = gbCreatureSignature({ type, di, dr, ci }, config);

  // The type's own parts first, as tuned; then what the statblock adds that
  // the type does not already have. A dragon keeps its priced Tooth and gains
  // a Breath Gland; a Giant Spider keeps its Pelt and gains Venom and Silk.
  const read = gbAnatomyParts(anatomy);
  const added = read.filter(a => a.label || !parts.some(p => p.part === a.part));
  // A part the type only assumes gives way to a statblock that says otherwise.
  const known = (anatomy?.naturals ?? []).length > 0;
  const kept = parts.filter(p => !p.needs || !known || read.some(a => a.part === p.needs));

  const common = [...kept, ...added].map(p => ({
    part: p.part,
    // Named for the creature (gbCreatureKind), so two creatures' parts never
    // share a name. A breath gland also says what it breathes, which need not
    // be the element the creature's resistances name.
    name: p.element
      ? `${kind} ${p.element[0].toUpperCase()}${p.element.slice(1)} ${p.label ?? p.part}`
      : `${kind} ${p.label ?? p.part}`,
    // One venom sac and one breath gland, however big the creature.
    qty: p.single ? 1 : bulk,
    single: !!p.single,
    dc: creatureDC + (Number(p.dc) || 0),
    signature,
    use: p.use ?? null,
    // Whole gold. Two decimals turned a wolf pelt into 5.13 gp and an elk's
    // into 5.06, which reads like a spreadsheet rather than a pelt, and no
    // trapper has ever quoted sixpence.
    priceGp: Math.max(1, Math.round(p.gp * worth))
  }));
  // The rare parts, into the room left under seven kinds. Each carries what
  // its item will need from this creature (the snapshot), because the item is
  // made at a workbench long after the body is gone.
  const room = Math.max(0, GB_HARVEST_MAX_KINDS - new Set(common.map(p => p.part)).size);
  const challenge = Math.max(0, Number(cr) || 0);
  const snapshot = gbRareSnapshot({ type, cr, di, dr, ci, anatomy, senses, telepathy, str });
  const rare = config?.rareParts !== true ? [] : (GB_HARVEST_RARE[String(type ?? "").toLowerCase()] ?? [])
    .filter(r => challenge >= r.minCr && !common.some(p => p.part === r.part))
    .slice(0, room)
    .map(r => ({
      part: r.part,
      name: `${gbCreatureKind(partsOf, { keepAge: true })} ${r.part}`,
      qty: 1, single: true,
      dc: creatureDC + r.dc,
      signature, use: null,
      priceGp: Math.max(1, Math.round(r.gp * worth)),
      rare: { ...snapshot, senses: { ...snapshot.senses } }
    }));

  // What it can do, beyond its seven kinds: at most two parts from its
  // features, never one it already yields.
  const featured = config?.featureParts !== true ? []
    : gbFeatureParts({ name: partsOf, features, creatureDC, worth, signature }).filter(f => ![...common, ...rare].some(p => p.part === f.part));
  // Last, a legendary or renamed creature's trophy, outside the kinds.
  const trophy = config?.trophies === true ? gbTrophyPart({ name, type, cr, legendary, sourceName, linked }, creatureDC) : null;
  // As the killing blow left them (gbApplyCause).
  return gbApplyCause([...common.map(withLegacy(false)), ...rare.map(withLegacy(true)), ...featured.map(withLegacy(false)),
    ...(trophy ? [trophy] : [])], killedBy);
}

/**
 * What a rare part remembers of its creature, for the item it will make.
 *
 * @param {object} creature  { type, cr, di, dr, ci, anatomy, senses, telepathy, str }
 * @returns {{cr: number, type: string, di: string[], dr: string[], ci: string[], senses: object, telepathy: number, str: number, breath: string|null}}
 */
function gbRareSnapshot({ type = "", cr = 0, di, dr, ci, anatomy = null, senses = null, telepathy = 0, str = 0 } = {}) {
  const list = (v) => [...(v ?? [])].map(x => String(x));
  return {
    cr: Math.max(0, Number(cr) || 0), type: String(type ?? "").toLowerCase(), di: list(di), dr: list(dr), ci: list(ci),
    senses: { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0,
              ...Object.fromEntries(Object.entries(senses ?? {}).map(([k, v]) => [k, Number(v) || 0])) },
    telepathy: Number(telepathy) || 0, str: Number(str) || 0, breath: anatomy?.breath ?? null,
    // The breath's own numbers, for a legendary heart's second power.
    breathUse: anatomy?.breathUse ? JSON.parse(JSON.stringify(anatomy.breathUse)) : null
  };
}

/**
 * How hard this creature is to take apart, before the part's own difficulty.
 *
 * @param {object} args  { cr, size }
 * @param {object} [config]
 * @returns {number}
 */
function gbHarvestDC({ cr = 0, size = "med" } = {}, config) {
  const c = { ...GB_HARVEST_DEFAULTS, ...(config ?? {}) };
  const bySize = {
    tiny: c.tinyDC, sm: c.smDC, med: c.medDC, lg: c.lgDC, huge: c.hugeDC, grg: c.grgDC
  }[String(size ?? "med")] ?? 0;

  const dc = Number(c.baseDC) + (Math.max(0, Number(cr) || 0) * Number(c.perChallenge)) + Number(bySize);
  return Math.max(c.dcMin, Math.min(c.dcMax, Math.round(dc)));
}

/** What each rare part's item does, said for the reference page. */
const GB_RARE_ITEM_NOTES = Object.freeze({
  Heart: ["Heart Amulet", "resistance to the creature's element, or +1 to Constitution saves if it has none; very rare and legendary also breathe its breath once per long rest, or resist a second element"],
  Eye: ["Eye Lens", "the creature's best sense, to 60 feet; very rare and legendary add its second"],
  Blood: ["Blood Draught", "for an hour, the creature's Strength and its resistances (8 hours at very rare and legendary); a giant's blood can also make that giant's Potion of Giant Strength"],
  Brain: ["Mind Circlet", "telepathy to 60 feet and resistance to psychic, or advantage on Intelligence saves; very rare and legendary also against being charmed"],
  Essence: ["Essence Oil", "a weapon deals an extra 1d6 of the creature's element for a minute (2d6 at very rare and legendary)"],
  Core: ["Core Ring", "resistance to the creature's element (poison for a construct, force if none); very rare and legendary add a second, or +1 AC"],
  Heartwood: ["Heartwood Charm", "advantage on saves against being charmed or poisoned; very rare and legendary add resistance to poison"],
  Nucleus: ["Nucleus Draught", "resistance to acid for an hour (8 hours at very rare and legendary)"]
});

/**
 * The reference page Starter journals makes: what each kind of creature
 * yields, read from the tables harvesting uses, so it can never disagree with
 * them: each kind of creature, what its rare parts make, what each kind of
 * part makes, then the rules a GM looks up (great cuts, features, swarms, the
 * killing blow, trophies). Players read it written out, as the harvest books
 * are; the GM reads it as tables, as a harvest book page's are, drawn where
 * it is read (gbShowCreaturePartsPage).
 *
 * @param {{gm?: boolean}} [opts]
 * @returns {string} HTML
 */
function gbCreaturePartsHtml({ gm = false } = {}) {
  const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
  const an = (w) => `${/^[aeiou]/i.test(w) ? "an" : "a"} ${w}`;
  const or = (words) => gbListWords(words, "disjunction");
  // Loaded after this file in the game; a test may load this file alone.
  const toolTitle = (id) => (typeof gbBookToolName === "function" ? gbBookToolName(id) : String(id));
  const toolName = (id) => toolTitle(id).toLowerCase();
  const entry = (title, facts, more = "") => `<li><b>${title}</b><br><span class="gb-saga-facts">${facts}</span>${more}</li>`;
  // A table as a harvest book page writes one: each cell its value, then its notes.
  const cell = (value, notes = []) => `<td><p>${value}</p>${[].concat(notes).filter(Boolean).map(n => `<p><em>${n}</em></p>`).join("")}</td>`;
  const table = (heads, rows, cls = "") => `<table${cls ? ` class="${cls}"` : ""}><thead><tr>${heads.map(h => `<th>${h}</th>`).join("")}</tr></thead>`
    + `<tbody>${rows.map(cells => `<tr>${cells.join("")}</tr>`).join("")}</tbody></table>`;
  const tag = (word) => `<span class="gb-saga-tag">${word}</span>`;

  const rareMakes = (type, r) => {
    const label = GB_RARE_ITEM_NOTES[r.part]?.[0] ?? "";
    return r.part === "Blood" && type === "giant" ? `${an(label)}, or the giant's own Potion of Giant Strength` : an(label);
  };
  const types = Object.keys(GB_HARVEST_BY_TYPE).filter(t => t !== "swarm");
  const kinds = gm
    ? types.map(type => {
      const parts = GB_HARVEST_BY_TYPE[type];
      if (!parts.length) return `<h4>${cap(type)}</h4><p>Nothing; their gear is their loot.</p>`;
      const rows = [...parts.map(p => [cell(p.part, p.needs ? `Only with ${p.needs.toLowerCase()}s.` : ""), cell(`+${p.dc}`), cell(`${p.gp} gp`)]),
        ...(GB_HARVEST_RARE[type] ?? []).map(r => [`<td><p>${r.part}${tag("rare")}</p><p><em>Makes ${rareMakes(type, r)}.</em></p></td>`,
          cell(`+${r.dc}`, `From CR ${r.minCr}.`), cell(`${r.gp} gp`)])];
      return `<h4>${cap(type)}</h4>${table(["Part", "DC", "Price"], rows, "gb-saga-yields")}`;
    }).join("")
    : `<ul class="gb-saga-list">${types.map(type => {
      const parts = GB_HARVEST_BY_TYPE[type];
      if (!parts.length) return entry(cap(type), "Nothing; their gear is their loot.");
      const common = parts.map(p => `${p.part} (DC +${p.dc}, ${p.gp} gp${p.needs ? `, only with ${p.needs.toLowerCase()}s` : ""})`).join(", ");
      const rare = (GB_HARVEST_RARE[type] ?? []).map(r => `${r.part} (DC +${r.dc}, from CR ${r.minCr}) makes ${rareMakes(type, r)}`);
      return entry(cap(type), common, rare.length ? `<br>Rare: ${rare.join("; ")}.` : "");
    }).join("")}</ul>`;

  const notes = Object.entries(GB_RARE_ITEM_NOTES);
  const key = gm
    ? table(["Makes", "From", "What it does"], notes.map(([part, [label, note]]) => [cell(label), cell(part), cell(`${cap(note)}.`)]))
    : `<ul class="gb-saga-list">${notes.map(([part, [label, note]]) => entry(label, `From ${an(part.toLowerCase())}: ${note}.`)).join("")}</ul>`;

  // What each kind of part makes: recipes.js, loaded first in the game.
  const recipes = typeof GB_RECIPES === "undefined" ? []
    : [...GB_RECIPES, ...(typeof GB_FEATURE_RECIPES === "undefined" ? [] : GB_FEATURE_RECIPES),
      ...(typeof GB_MATERIAL_RECIPES === "undefined" ? [] : GB_MATERIAL_RECIPES)];
  const named = (r) => (r.output === "magic" || r.output === "consumable" || r.output === "item" ? r.name
    : typeof gbMundaneName === "function" ? gbMundaneName(gbRecipeTarget(r, "mundane")) : r.form ?? r.baseItem ?? r.name);
  // The Workbench offers the plain item always, and beside it one more per
  // element the creature resists: only for a recipe with a resistant form.
  const AS = { armour: ["armour of resistance", "armour of resistance"], weapon: ["a vicious weapon", "vicious weapons"],
    consumable: ["a potion of that element's resistance", "potions of that element's resistance"] };
  const better = (rows) => {
    const groups = new Map();
    for (const r of rows) {
      if (!AS[r.output] || typeof gbRecipeTarget !== "function" || !gbRecipeTarget(r, "signature", "fire")) continue;
      const items = groups.get(r.output) ?? [];
      if (!items.includes(named(r))) items.push(named(r));
      groups.set(r.output, items);
    }
    if (!groups.size) return "";
    const clauses = [...groups].map(([out, items], i) =>
      `${i ? "and " : ""}the ${gbListWords(items)} ${i ? "as" : "can also be made as"} ${AS[out][items.length > 1 ? 1 : 0]}`);
    return `From a creature that resists an element, ${clauses.join(", ")}.`;
  };
  const allKinds = [...new Set([...Object.values(GB_HARVEST_BY_TYPE).flat().map(p => p.part), ...GB_HARVEST_ANATOMY.map(a => a.part),
    GB_HARVEST_VENOM.part, GB_HARVEST_SILK.part, ...GB_HARVEST_FEATURES.map(f => f.part), ...GB_BODY_MATERIAL_PARTS])]
    .filter(k => !GB_HARVEST_RARE_PARTS.has(k)).sort((a, b) => a.localeCompare(b));
  const byKind = allKinds.map(kind => {
    const rows = recipes.filter(r => (r.parts ?? []).some(p => String(p).toLowerCase() === kind.toLowerCase()));
    const byTool = new Map();
    for (const r of rows) byTool.set(r.tools, [...(byTool.get(r.tools) ?? []), r]);
    return { kind, rows, byTool };
  });
  const makes = gm
    ? table(["Part", "Makes", "Tool"], byKind.flatMap(({ kind, byTool }) => (byTool.size
      ? [...byTool].map(([tool, rows]) => [cell(kind), cell(rows.map(r => `${named(r)} ×${r.count}`).join(", "), better(rows)), cell(toolTitle(tool))])
      : [[cell(kind), cell("Nothing; it only sells."), cell("")]])))
    : `<ul class="gb-saga-list">${byKind.map(({ kind, rows, byTool }) => {
      if (!rows.length) return entry(kind, "Nothing; it only sells.");
      const note = better(rows);
      return entry(kind, [...byTool].map(([tool, items]) => `${items.map(r => `${named(r)} (${r.count})`).join(", ")} · ${toolName(tool)}`).join("; "),
        note ? `<br><em>${note}</em>` : "");
    }).join("")}</ul>`;

  const featureRecipes = typeof GB_FEATURE_RECIPES === "undefined" ? [] : GB_FEATURE_RECIPES;
  const featureItems = (r) => featureRecipes.filter(x => x.parts[0] === r.part).map(x => x.name);
  const features = gm
    ? table(["Feature", "Part", "DC", "Makes"], GB_HARVEST_FEATURES.map(r =>
      [cell(r.features.join(", ")), cell(r.part), cell(`+${r.dc}`), cell(featureItems(r).join(", "))]))
    : `<ul class="gb-saga-list">${GB_HARVEST_FEATURES.map(r => {
      const items = featureItems(r);
      return entry(r.features.join(", "), `${r.part} (DC +${r.dc})${items.length ? ` · makes ${items.join(", ")}` : ""}`);
    }).join("")}</ul>`;
  const swarmName = (r) => (r.name ? `${r.name}s` : r.words.map(w => `${cap(w)}s`).join(", "));
  const swarmPart = (r) => r.name ?? `${cap(r.words[0])} ${r.label}`;
  const swarms = gm
    ? table(["Swarm", "Yields", "Counts as"], GB_SWARM_PARTS.map(r => [cell(swarmName(r)), cell(swarmPart(r)), cell(r.part)]))
    : `<ul class="gb-saga-list">${GB_SWARM_PARTS.map(r => entry(swarmName(r), `${swarmPart(r)}, counts as ${r.part}`)).join("")}</ul>`;
  const effects = { halve: "half as many, at least one", frozen: "keep twice as long before spoiling",
    damaged: "come away damaged on any roll that would take them", none: "none left to take" };
  const causes = gm
    ? table(["Killed by", "Parts", "What happens"], GB_KILLED_BY.map(r =>
      [cell(cap(or(r.types)), `${cap(r.word)}.`), cell(r.parts.join(", ")), cell(`${cap(effects[r.effect])}.`)]))
    : `<ul class="gb-saga-list">${GB_KILLED_BY.map(r => `<li><b>${cap(or(r.types))}</b>: ${r.word}<br><span class="gb-saga-facts">${r.parts.join(", ")}: ${effects[r.effect]}</span></li>`).join("")}</ul>`;

  return `<p>What each kind of creature yields when harvested. A part's DC is the creature's own harvest DC (higher for a tougher or bigger creature) plus the step shown. A creature also gives what its attacks are made of (a bite's teeth, claws, a horn, a stinger) and any venom, silk or breath gland its statblock names, up to seven kinds of part, and up to two more from its features. Humanoids yield nothing; a swarm yields its members' small parts (below).</p>
<p>The common parts picked for one roll share one DC, the average of theirs. A rare part is one per creature and judged on its own DC; the first rare part needs challenge 2, the second challenge 5.</p>
<h3>By kind of creature</h3>
${kinds}
<h3>What rare parts make</h3>
<p>One rare part and some of the same creature's common parts, at a craft DC two above the rarity's rung. The item's rarity follows the creature: CR 2 to 4 uncommon, 5 to 10 rare, 11 to 16 very rare, 17 or more legendary.</p>
${key}
<h3>What each kind of part makes</h3>
<p>Any part that counts as the kind named goes into these, whatever creature it came from; the number is how many parts one item takes at the usual parts per recipe.</p>
${makes}
<h3>A great cut</h3>
<p>Beat the common parts' shared DC by 5 and each gives one more, up to three more at 15. Beat it by 10 and they come away Flawless: worth half as much again, and each counts as two in a recipe.</p>
<h3>Parts from features</h3>
<p>A creature also yields a part from what it can do, at most two of these besides its usual parts, each one per creature. Each makes real items, asking parts by the item's rarity (common 1, uncommon 2, rare 3, very rare 4).</p>
${features}
<h3>Swarms</h3>
<p>A swarm yields its members' small parts: 6 from a Medium swarm, 12 from a Large one, 24 from a Huge one and 48 from a Gargantuan one, at 1 gp each.</p>
${swarms}
<h3>How it died</h3>
<p>The damage that dropped a creature changes what it yields; slashing, piercing and the rest are a clean kill.</p>
${causes}
<h3>Trophies</h3>
<p>A legendary creature, or one you renamed from its compendium name and placed as itself (a linked token, never an unlinked copy), yields one trophy: its head (a skull for the undead, a core for constructs and elementals), at a DC four above the creature's own, worth 25 gp times its challenge squared (at least 100 gp).</p>`;
}

/** The rare parts that go bad if not preserved: the soft organs. */
const GB_SPOILING_PARTS = new Set(["Heart", "Eye", "Blood", "Brain", "Nucleus"]);

/**
 * When a rare part spoils, in world seconds, or null when it never will: not a
 * soft organ, preserved, already spoiled or damaged, cut before spoiling
 * recorded the time, or spoiling switched off (0 days).
 *
 * @param {object} harvest  the part's own record
 * @param {number} days     the "Rare parts spoil after (days)" setting
 * @returns {number|null}
 */
function gbSpoilsAt(harvest, days) {
  const d = Number(days) || 0;
  // Spoiling on or off is one switch; a material's part keeps its own days.
  const own = GB_BODY_MATERIAL_SPOIL_DAYS[harvest?.part] ?? 0;
  if (!(d > 0) || (!own && (!harvest?.rare || !GB_SPOILING_PARTS.has(harvest.part)))) return null;
  if (harvest.preserved || harvest.spoiled || harvest.damaged) return null;
  const cut = Number(harvest.cutAt);
  if (harvest.cutAt === undefined || harvest.cutAt === null || !Number.isFinite(cut)) return null;
  // A frozen organ (killed by cold) keeps twice as long.
  return cut + (own || d) * 86400 * (harvest.frozen ? 2 : 1);
}

/** Whole days until it spoils (0 once due), or null when it never will. */
function gbSpoilDaysLeft(harvest, days, now) {
  const at = gbSpoilsAt(harvest, days);
  if (at === null) return null;
  return Math.max(0, Math.ceil((at - (Number(now) || 0)) / 86400));
}

/**
 * What a spoiled part becomes: marked, at a tenth of its value, making nothing.
 * Given a line, its description's spoil line says so too.
 */
function gbSpoiledUpdate(item, line = "") {
  const price = Number(item?.system?.price?.value) || 0;
  return {
    name: `${String(item?.name ?? "")} (spoiled)`,
    "system.price.value": Math.round(price * 10) / 100,
    "flags.grand-bazaar.harvest.spoiled": true,
    ...(line ? { "system.description.value": gbWithSpoilLine(item?.system?.description?.value, line) } : {})
  };
}

/**
 * True in the last day before a part spoils, until it has been warned about
 * once. A part already due spoils instead.
 */
function gbSpoilWarnDue(harvest, days, now) {
  if (harvest?.warned) return false;
  const at = gbSpoilsAt(harvest, days);
  if (at === null) return false;
  const left = at - (Number(now) || 0);
  return left > 0 && left <= 86400;
}

/**
 * A part's description with its spoil line: one marked paragraph, replaced as
 * the part is preserved or spoils, added when there is none.
 *
 * @param {string} html
 * @param {string} line
 * @returns {string}
 */
function gbWithSpoilLine(html, line) {
  const p = `<p class="gb-spoil">${line}</p>`;
  const text = String(html ?? "");
  const marked = /<p class="gb-spoil">[\s\S]*?<\/p>/;
  return marked.test(text) ? text.replace(marked, () => p) : `${text}${p}`;
}

/** A rare part (a heart, an eye): judged on its own DC, never the shared one. */
function gbIsRarePart(p) {
  return !!p?.rare || GB_HARVEST_RARE_PARTS.has(p?.part);
}

/**
 * A magical part, never damaged (the owner's rule, 2026-10-04): a rare part,
 * or one that carries an element (a signature part: a blue dragon's hide) or a
 * power (a part from what the creature can do: its storm gland). Not a trophy
 * or a plain hide. Pure.
 */
function gbIsMagicalPart(p) {
  return gbIsRarePart(p) || p?.signature?.tier === "signature" || !!p?.feature;
}

/**
 * The one DC the common parts of a harvest share: the average of theirs,
 * rounded, so the parts a party picks come away together. Rare parts are left
 * out, so ticking a cheap hide never makes a dragon's heart easier.
 *
 * @param {Array<{part: string, dc: number, rare?: object}>} parts  the ones picked
 * @returns {{dc: number, count: number}|null}  null when no common part is picked
 */
function gbSharedHarvestDC(parts) {
  const common = (parts ?? []).filter(p => !gbOwnDcPart(p));
  if (!common.length) return null;
  return { dc: Math.round(common.reduce((sum, p) => sum + (Number(p.dc) || 0), 0) / common.length), count: common.length };
}

/**
 * The chance, in whole percent, that a d20 plus this bonus meets the DC; with
 * a helper, the better of two dice. A natural 20 is no success on a check.
 *
 * @param {number} dc
 * @param {number} bonus
 * @param {boolean} [advantage]
 * @returns {number}
 */
function gbHarvestChance(dc, bonus, advantage = false, disadvantage = false) {
  const p = Math.min(1, Math.max(0, (21 + (Number(bonus) || 0) - (Number(dc) || 0)) / 20));
  if (advantage && !disadvantage) return Math.round((1 - (1 - p) ** 2) * 100);
  if (disadvantage && !advantage) return Math.round(p ** 2 * 100);
  return Math.round(p * 100);
}

/** How long the butcher takes: an hour carefully, ten minutes, or a minute rushed. */
const GB_HARVEST_PACES = Object.freeze(["hour", "usual", "minute"]);

/**
 * What a pace asks of the roll. An hour's care is advantage, as a helper is,
 * and the two are one advantage; a rush is disadvantage, which a helper's
 * advantage cancels to a plain roll.
 *
 * @param {string} pace     one of GB_HARVEST_PACES
 * @param {boolean} helped  someone is helping
 * @returns {{advantage: boolean, disadvantage: boolean}}
 */
function gbPaceRoll(pace, helped) {
  const advantage = pace === "hour" || !!helped;
  const disadvantage = pace === "minute";
  return advantage && disadvantage ? { advantage: false, disadvantage: false } : { advantage, disadvantage };
}

/** How a chance reads: likely, a coin flip, or a long shot. */
function gbChanceTone(percent) {
  const p = Number(percent) || 0;
  return p >= 65 ? "ok" : p >= 40 ? "warn" : "bad";
}

/**
 * The "reach up to" ladder: the common parts from easiest to hardest, each
 * step the parts up to it and the DC they would share (gbSharedHarvestDC).
 * Pressing a step ticks exactly those parts.
 *
 * @param {Array<{key: string, name: string, dc: number}>} rows  the common parts
 * @param {string|string[]} kind  the creature's kind, or the names a label may
 *   start with (gbLadderPrefixes), the longest that fits taken off the front
 * @returns {Array<{count: number, label: string, dc: number, keys: string[]}>}
 */
function gbHarvestLadder(rows, kind = "") {
  const sorted = [...(rows ?? [])].sort((a, b) => (Number(a.dc) || 0) - (Number(b.dc) || 0) || String(a.name).localeCompare(String(b.name)));
  const prefixes = (Array.isArray(kind) ? kind : [kind]).map(k => String(k ?? "").trim()).filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const label = (name) => {
    const text = String(name);
    const prefix = prefixes.find(p => text.startsWith(`${p} `));
    return prefix ? text.slice(prefix.length + 1) : text;
  };
  return sorted.map((row, i) => ({
    count: i + 1,
    label: label(row.name),
    dc: gbSharedHarvestDC(sorted.slice(0, i + 1)).dc,
    keys: sorted.slice(0, i + 1).map(r => r.key)
  }));
}

/** A stomach's coins by the creature's challenge: this module's own rule. */
const GB_STOMACH_COINS = Object.freeze([
  Object.freeze({ maxCr: 4, dice: "2d6", times: 1 }),
  Object.freeze({ maxCr: 10, dice: "4d6", times: 10 }),
  Object.freeze({ maxCr: 16, dice: "2d6", times: 100 }),
  Object.freeze({ maxCr: Infinity, dice: "1d6", times: 1000 })
]);

/** The small things a stomach may hold, looked up by name in the packs. */
const GB_STOMACH_THINGS = Object.freeze(["Signet Ring", "Dagger", "Pouch", "Bell", "Lock", "Tinderbox", "Hunting Trap", "Steel Mirror", "Mirror"]);

/** How often a biting creature's stomach holds anything; a swallower's always does. */
const GB_STOMACH_CHANCE = 0.25;

/**
 * What is in a creature's stomach, found on a cut that beat the common parts'
 * shared DC by 5 or more: coins by its challenge and, half the time, a small
 * thing. Only a creature with a bite or one that swallows has anything.
 *
 * @param {{bite?: boolean, features?: string[], cr?: number}} creature
 * @param {number|null} margin  how far the shared DC was beaten; null when no common part was cut
 * @param {{next: function(): number, pick: function(Array): *}} rng
 * @returns {{gp: number, thing: string|null}|null}
 */
function gbStomachFind({ bite = false, features = [], cr = 0 } = {}, margin, rng) {
  const swallows = (features ?? []).some(f => gbFeatureName(f) === "swallow");
  if (!bite && !swallows) return null;
  if (!Number.isFinite(margin) || margin < 5) return null;
  if (!swallows && !(rng.next() < GB_STOMACH_CHANCE)) return null;
  const band = GB_STOMACH_COINS.find(b => (Number(cr) || 0) <= b.maxCr);
  const gp = gbRollDice(rng, band.dice) * band.times;
  return { gp, thing: rng.next() < 0.5 ? rng.pick(GB_STOMACH_THINGS) : null };
}

/** What a part counts for in a recipe: a Flawless one is two. */
function gbPartWeight(harvest) {
  return harvest?.flawless ? 2 : 1;
}

/**
 * One roll, judged against every part separately.
 *
 * This is the whole shape of it. A single check after a fight, and the result
 * is not pass or fail but which parts you got: beat the hide's number and miss
 * the claw's, and you walk away with the hide and a ruined claw. The choice a
 * party makes is which parts to attempt before rolling, not how many times to
 * roll afterwards.
 *
 * @param {Array} parts  as gbHarvestYield returns them, each carrying a dc
 * @param {number} total the check total
 * @returns {{taken: Array, spoiled: Array}}
 */
function gbHarvestAttempt(parts, total, { degrees = true } = {}) {
  const rolled = Number(total) || 0;
  const taken = [];
  const damaged = [];
  const spoiled = [];
  // The common parts share the average of their DCs; a rare part keeps its own.
  const shared = gbSharedHarvestDC(parts);
  for (const p of parts ?? []) {
    const dc = gbOwnDcPart(p) || !shared ? (Number(p?.dc) || 0) : shared.dc;
    const margin = rolled - dc;
    // A part the killing blow ruined comes away damaged however clean the cut.
    if (p.ruined && !gbIsMagicalPart(p)) {
      if (margin >= -4) damaged.push({ ...p, name: `${p.name} (damaged)`, priceGp: Math.max(1, Math.round((Number(p.priceGp) || 0) / 2)), use: null, damaged: true });
      else spoiled.push(p);
      continue;
    }
    if (!degrees) { (margin >= 0 ? taken : spoiled).push(p); continue; }

    // Read more finely. Every five it is beaten by is one more, up to three;
    // beaten by ten, a common part comes away Flawless, worth half as much
    // again and counted as two in a recipe (gbPartWeight). Miss by a little
    // and it comes away damaged, worth half; miss by five and it is ruined. A
    // venom sac or a breath gland is one per creature however clean the cut,
    // and a damaged one has burst: a part, not a tool.
    if (margin >= 5 && !p.single) {
      const more = { ...p, qty: (Number(p.qty) || 1) + Math.min(3, Math.floor(margin / 5)) };
      taken.push(margin >= 10 && !gbOwnDcPart(p)
        ? { ...more, name: `Flawless ${p.name}`, priceGp: Math.round((Number(p.priceGp) || 0) * 1.5), flawless: true }
        : more);
    } else if (margin >= 0) taken.push(p);
    // A magical part is never damaged: a near miss takes it whole (gbIsMagicalPart).
    else if (margin >= -4 && gbIsMagicalPart(p)) taken.push(p);
    else if (margin >= -4) {
      damaged.push({ ...p, name: `${p.name} (damaged)`, priceGp: Math.max(1, Math.round((Number(p.priceGp) || 0) / 2)), use: null, damaged: true });
    } else spoiled.push(p);
  }
  // How far the common parts' shared DC was beaten: what a stomach find reads.
  return { taken, damaged, spoiled, margin: shared ? rolled - shared.dc : null, flawless: taken.some(p => p.flawless) };
}

/**
 * Did this update put the creature on the floor?
 *
 * Crossing rather than reaching, so an actor already at zero that is edited
 * again does not drop a second pile. Measured in a live world: setting an NPC's
 * hit points to zero fires updateActor and applies Bloodied, and applies no
 * `dead` status at all unless there is a token on a scene, so hit points are
 * the honest signal and the status is not.
 *
 * @param {number} before  hit points before the update
 * @param {number} after   hit points after it
 * @returns {boolean}
 */
function gbCrossedToZero(before, after) {
  const was = Number(before);
  const now = Number(after);
  if (!Number.isFinite(was) || !Number.isFinite(now)) return false;
  return was > 0 && now <= 0;
}

/**
 * A picture for every part, from Foundry's own icons, so a pack of harvested
 * parts is not twenty identical leather scraps and a WANTED poster can show
 * what it is after. Every path was checked against the v13 install, and a test
 * checks them again wherever one is present.
 */
const GB_PART_ICONS = Object.freeze({
  // What a creature can be made of (GB_BODY_MATERIALS; Bone and Scrap are below).
  Withies: "icons/commodities/wood/kindling-sticks-brown.webp",
  Timber: "icons/commodities/wood/lumber-yellow.webp",
  Stone: "icons/commodities/stone/boulder-grey.webp",
  Clay: "icons/commodities/stone/clay-grey.webp",
  "Grave Flesh": "icons/commodities/biological/organ-intestines-red.webp",
  Ether: "icons/magic/water/pseudopod-swirl-blue.webp",
  "Ice Shard": "icons/magic/water/projectile-ice-shard.webp",
  "Crystal Shard": "icons/commodities/gems/gem-cluster-blue-white.webp",
  Cloth: "icons/commodities/cloth/cloth-bolt-light-green.webp",
  Coral: "icons/commodities/biological/shell-ribbed-grey.webp",
  Embers: "icons/magic/fire/projectile-embers-orange.webp",
  "Living Brine": "icons/magic/water/water-drop-swirl-blue.webp",
  // A legendary or renamed creature's trophy (gbTrophyPart).
  Trophy: "icons/commodities/treasure/plaque-skull-blue-green.webp",
  // The parts from features (GB_HARVEST_FEATURES).
  "Spellward Gland": "icons/commodities/biological/pustules-pink.webp",
  Gills: "icons/commodities/biological/fin-red-green.webp",
  "Clinging Pads": "icons/commodities/biological/foot-amphibian-green.webp",
  "Spring Tendon": "icons/commodities/biological/legs-insect-brown.webp",
  "Mimic Skin": "icons/commodities/leather/leather-patch-grey.webp",
  "Shifting Ichor": "icons/commodities/materials/bowl-liquid-white.webp",
  "Blink Gland": "icons/commodities/materials/glass-orb-teal.webp",
  "Vanishing Gland": "icons/commodities/materials/glass-orb.webp",
  "Regenerating Flesh": "icons/commodities/biological/organ-liver-red.webp",
  "Frost Pads": "icons/commodities/biological/foot-black-grey.webp",
  "Ink Sac": "icons/commodities/biological/organ-bladder-red.webp",
  Ectoplasm: "icons/commodities/materials/bowl-powder-teal.webp",
  "Siege Sinew": "icons/commodities/leather/leather-bolt-brown.webp",
  "Pliant Gel": "icons/commodities/materials/bowl-liquid-red.webp",
  "Darksight Gland": "icons/commodities/biological/eye-purple.webp",
  "Umbral Skin": "icons/commodities/leather/leather-scrap-brown.webp",
  "Psionic Node": "icons/commodities/biological/organ-brain-pink-purple.webp",
  "Wind Pinion": "icons/commodities/materials/feather-blue-grey.webp",
  "Glow Gland": "icons/commodities/materials/glass-orb-blue-gold.webp",
  Hide: "icons/commodities/leather/leather-pelt-cured.webp",
  Pelt: "icons/commodities/leather/fur-pelt-brown.webp",
  Scale: "icons/commodities/leather/scales-green.webp",
  Chitin: "icons/commodities/leather/scale-chitin-grey.webp",
  Tooth: "icons/commodities/bones/bone-jaw-teeth-white.webp",
  Claw: "icons/commodities/claws/claw-bear-brown.webp",
  Horn: "icons/commodities/bones/horn-curved-brown.webp",
  Tusk: "icons/commodities/bones/horn-simple-white.webp",
  Bone: "icons/commodities/bones/bone-simple-white.webp",
  Beak: "icons/commodities/bones/beak-grey-brown.webp",
  Hoof: "icons/commodities/bones/hooves-cloven-brown.webp",
  Stinger: "icons/commodities/biological/stinger-insect-brown.webp",
  Tentacle: "icons/commodities/biological/tentacle-purple-white.webp",
  Venom: "icons/skills/toxins/poison-bottle-corked-fire-green.webp",
  Organ: "icons/commodities/biological/organ-heart-red.webp",
  Heart: "icons/commodities/biological/organ-heart-red.webp",
  Eye: "icons/commodities/biological/eye-lizard-orange-red.webp",
  Blood: "icons/commodities/materials/bowl-liquid-red.webp",
  Brain: "icons/commodities/biological/organ-brain-pink.webp",
  Essence: "icons/commodities/materials/glass-orb-blue-gold.webp",
  Core: "icons/commodities/gems/pearl-fire-swirl.webp",
  Heartwood: "icons/commodities/wood/bark-brown-red.webp",
  Nucleus: "icons/commodities/materials/slime-green.webp",
  Ichor: "icons/commodities/materials/liquid-orange.webp",
  Residue: "icons/commodities/materials/slime-green.webp",
  Mote: "icons/commodities/materials/glass-orb-teal.webp",
  Dust: "icons/commodities/materials/bowl-powder-gold.webp",
  "Bone Dust": "icons/commodities/materials/powder-grey.webp",
  Sap: "icons/commodities/gems/gem-amber-insect-orange.webp",
  Fibre: "icons/commodities/cloth/thread-spindle-white.webp",
  Feather: "icons/commodities/materials/feather-white.webp",
  Scrap: "icons/commodities/metal/fragments-steel-ring.webp"
});

/** Spider silk counts as fibre, and looks like a web. */
const GB_SILK_ICON = "icons/commodities/materials/material-webbing.webp";

/** What a part nobody drew a picture for looks like: what every part used to. */
const GB_PART_ICON_DEFAULT = "icons/commodities/leather/leather-scraps-tan.webp";

/**
 * A part's picture. Pure.
 *
 * @param {string} part
 * @param {string} [name]  the item's name, for silk, which is fibre by part
 * @returns {string}
 */
function gbPartIcon(part, name = "") {
  if (/\bsilk\b/i.test(String(name ?? ""))) return GB_SILK_ICON;
  return GB_PART_ICONS[String(part ?? "")] ?? GB_PART_ICON_DEFAULT;
}

/**
 * A harvested material, as an item a party can carry, sell and craft with.
 *
 * Loot rather than a trinket, because `loot` is the type this module's own
 * commission system already looks for when a workshop demands components. A
 * dragon hide that is not loot is a dragon hide no smith will accept.
 *
 * Carries where it came from, so a recipe can one day ask for "hide from
 * something with a challenge of ten or more" rather than matching on a name.
 *
 * @param {object} args
 * @returns {object} item data
 */
function gbHarvestItem({ name, priceGp = 0, qty = 1, part = "", creature = "", cr = 0, signature = null, use = null,
                         rare = null, damaged = false, cutAt = null, spoilLine = "", flawless = false,
                         trophy = false, description = "", single = false, feature = false, frozen = false, takenFrom = "",
                         lore = "", reagent = "", type = "", cut = "" }) {
  const text = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const id = String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const item = {
    name: String(name ?? ""),
    type: "loot",
    img: gbPartIcon(part, name),
    system: {
      description: { value: `<p>${description || `Taken from ${takenFrom || creature || "a creature"}.`}</p>`
        // A harvest book's line of lore, and the spell component it stands in for.
        + `${lore ? `<p><em>${text(lore)}</em></p>` : ""}`
        + `${reagent ? `<p>Can stand in for ${text(reagent)} as a spell component.</p>` : ""}`
        + `${spoilLine ? `<p class="gb-spoil">${spoilLine}</p>` : ""}`, chat: "" },
      price: { value: Number(priceGp) || 0, denomination: "gp" },
      quantity: Math.max(1, Math.round(Number(qty) || 1)),
      weight: { value: 1, units: "lb" },
      rarity: "",
      identified: true,
      container: null,
      // A trophy is a treasure to sell, not a material to work.
      type: { value: trophy ? "treasure" : "material", subtype: "" },
      properties: [],
      identifier: id
    },
    effects: [],
    flags: {
      "grand-bazaar": {
        supplied: true,
        harvest: {
          part: String(part ?? ""),
          creature: String(creature ?? ""),
          cr: Number(cr) || 0,
          // The creature's type, for the skill that studies it (gbDiscoverySkill).
          ...(type ? { type: String(type) } : {}),
          // Which harvest cut it, and how many (0.153.0): a bounty counts each
          // harvest once, however Item Piles stacks the parts (gbBountyProof).
          ...(cut ? { cut: String(cut), cutQty: Math.max(1, Math.round(Number(qty) || 1)) } : {}),
          elements: [...(signature?.elements ?? [])],
          conditions: [...(signature?.conditions ?? [])],
          tier: String(signature?.tier ?? "unknown"),
          // A rare part's snapshot of its creature; a damaged one makes nothing.
          ...(rare && !damaged ? { rare } : {}),
          // When it was cut, so a soft organ or a material that keeps only
          // days can spoil (gbSpoilsAt).
          ...(((rare && !damaged) || GB_BODY_MATERIAL_SPOIL_DAYS[part]) && cutAt !== null && cutAt !== undefined ? { cutAt: Number(cutAt) || 0 } : {}),
          ...(reagent ? { reagent: String(reagent) } : {}),
          ...(damaged ? { damaged: true } : {}),
          // Counted as two in a recipe (gbPartWeight).
          ...(flawless ? { flawless: true } : {}),
          ...(trophy ? { trophy: true } : {}),
          // One of a kind (a gland, a venom sac) or from a feature: a rare
          // craft never takes these as its common parts (gbRareRows).
          ...(single ? { single: true } : {}),
          ...(feature ? { feature: true } : {}),
          // Killed by cold: it keeps twice as long (gbSpoilsAt).
          ...(frozen ? { frozen: true } : {})
        }
      },
      // A rare part never stacks in Item Piles: a preserved heart merged into
      // a fresh one would lose its preserving, or lend it.
      ...(rare ? { "item-piles": { item: { canStack: "no" } } } : {})
    }
  };
  return use ? gbUsablePart(item, use, takenFrom || creature) : item;
}

/** The words a description uses for an ability. Pure: no CONFIG here. */
const GB_ABILITY_WORDS = Object.freeze({
  str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma"
});

/** "7d6 poison", "2d8 + 3 fire and cold" */
function gbDamageWords(parts) {
  return (parts ?? []).map(p => {
    const dice = p.number && p.denomination ? `${p.number}d${p.denomination}` : "";
    const bonus = String(p.bonus ?? "").trim();
    const amount = [dice, bonus].filter(Boolean).join(" + ");
    return `${amount} ${(p.types ?? []).join(" and ")}`.trim();
  }).join(" plus ");
}

/**
 * A save activity, in the shape dnd5e 5.x stores one: the ability as a set, a
 * flat DC as an empty calculation and the number in the formula, one use of
 * the item consumed. Pure.
 */
function gbPartSaveActivity({ id, name, ability, dc, parts = [], template = null }) {
  const empty = { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "" };
  return {
    _id: id, type: "save", name,
    activation: { type: "action", value: 1, condition: "", override: false },
    consumption: {
      targets: [{ type: "itemUses", target: "", value: "1", scaling: { mode: "", formula: "" } }],
      scaling: { allowed: false, max: "" }, spellSlot: true
    },
    damage: {
      onSave: "half",
      parts: (parts ?? []).map(p => ({
        number: Number(p.number) || null, denomination: Number(p.denomination) || null, bonus: String(p.bonus ?? ""),
        types: [...(p.types ?? [])], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" }
      }))
    },
    save: { ability: [String(ability ?? "con")], dc: { calculation: "", formula: String(Number(dc) || 10) } },
    target: {
      template: template
        ? { ...empty, type: String(template.type ?? ""), size: String(template.size ?? ""), units: String(template.units ?? "ft") }
        : empty,
      affects: { count: "", type: "", choice: false, special: "" }, prompt: true, override: false
    }
  };
}

/**
 * A part that can be used, built from the statblock's own numbers: venom as an
 * injury poison at the creature's DC and damage, a breath gland as one last
 * breath. Still a part, flags and all, so it crafts exactly as before. Pure.
 *
 * @param {object} item  from gbHarvestItem
 * @param {{kind: "venom"|"breath", ability: string, dc: number, parts: object[], template?: object}} use
 * @param {string} creature
 * @returns {object}
 */
function gbUsablePart(item, use, creature) {
  const who = String(creature || "a creature");
  const save = `DC ${Number(use.dc) || 10} ${GB_ABILITY_WORDS[use.ability] ?? use.ability} saving throw`;
  const harm = gbDamageWords(use.parts);
  const once = { max: "1", spent: 0, recovery: [], autoDestroy: true };

  if (use.kind === "venom") {
    return {
      ...item,
      type: "consumable",
      img: "icons/consumables/potions/vial-cork-green.webp",
      system: {
        ...item.system,
        type: { value: "poison", subtype: "injury" },
        uses: once,
        description: { value: `<p>A dose of venom taken from ${who}. Coat a weapon or a piece of ammunition with it as an action; the next creature it hits makes a ${save}, taking ${harm} damage on a failure or half as much on a success.</p>`, chat: "" },
        activities: { gbVenomDose00001: gbPartSaveActivity({ id: "gbVenomDose00001", name: "Venom", ability: use.ability, dc: use.dc, parts: use.parts }) }
      }
    };
  }

  const t = use.template;
  const area = t?.type && t?.size ? `a ${t.size}-${t.units === "ft" || !t.units ? "foot" : t.units} ${t.type}` : "its breath";
  return {
    ...item,
    type: "consumable",
    img: "icons/commodities/biological/organ-bladder-red.webp",
    system: {
      ...item.system,
      type: { value: "trinket", subtype: "" },
      uses: once,
      description: { value: `<p>The breath gland of ${who}. Crushed or thrown, it releases one last breath: ${area}, where each creature makes a ${save}, taking ${harm} damage on a failure or half as much on a success. The gland crumbles afterwards.</p>`, chat: "" },
      activities: { gbBreathGland001: gbPartSaveActivity({ id: "gbBreathGland001", name: "Last Breath", ability: use.ability, dc: use.dc, parts: use.parts, template: t }) }
    }
  };
}

/**
 * What gear breaks down into, by what it is made of.
 *
 * 162 of the 716 monsters in the packs carry real gear (Leather Armor 13,
 * Shields 15, Longswords 13, Studded Leather 9, Chain Shirts, Plate), and the
 * only use a party had for any of it was selling it. Broken down, it becomes
 * the parts crafting already reads: leather is Hide, metal is Scrap, padding
 * is Fibre. Wood and string give nothing worth keeping.
 */
const GB_SALVAGE_LEATHER = Object.freeze(["leather", "studded", "hide", "whip"]);
const GB_SALVAGE_PADDING = Object.freeze(["padded"]);
const GB_SALVAGE_METAL = Object.freeze([
  "chainshirt", "scalemail", "breastplate", "halfplate", "ringmail", "chainmail", "splint", "plate", "shield",
  "dagger", "handaxe", "lighthammer", "mace", "sickle", "spear", "battleaxe", "flail", "glaive", "greataxe",
  "greatsword", "halberd", "lance", "longsword", "maul", "morningstar", "pike", "rapier", "scimitar",
  "shortsword", "trident", "warpick", "warhammer"
]);
/** What salvage looks like, by the part it counts as. */
const GB_SALVAGE_ICONS = Object.freeze({
  Hide: "icons/commodities/leather/leather-scraps-tan.webp",
  Fibre: "icons/commodities/cloth/cloth-scraps-plain.webp",
  Scrap: "icons/commodities/metal/fragments-steel-ring.webp"
});
const GB_SALVAGE_KINDS = Object.freeze({
  Hide: Object.freeze({ name: "Salvaged Leather", tool: "leatherworker", perLb: 5, gp: 4, dc: 10 }),
  Fibre: Object.freeze({ name: "Salvaged Padding", tool: "weaver", perLb: 4, gp: 2, dc: 8 }),
  Scrap: Object.freeze({ name: "Salvaged Scrap", tool: "smith", perLb: 10, weaponPerLb: 5, gp: 35, dc: 12 })
});

/**
 * What one piece of gear salvages into, or null when it salvages into
 * nothing. Pure, over plain fields the shell reads off the item.
 *
 * Only mundane gear: anything magical, rare or with a bonus is never offered,
 * so nobody scraps a +1 sword by accident. And never worth more than half the
 * item, which is what a shop pays for it: two scrap from a chain shirt at the
 * monster price would be 70 gp against its 25, and salvaging would print money.
 *
 * @param {{type: string, name: string, typeValue: string, baseItem: string, weight: number,
 *          priceGp: number, rarity: string, properties: string[], magicalBonus: number}} item
 * @returns {{part: string, name: string, qty: number, unitGp: number, tool: string}|null}
 */
function gbSalvageYield(item) {
  const type = String(item?.type ?? "");
  if (type !== "equipment" && type !== "weapon") return null;
  if (String(item?.typeValue ?? "") === "natural") return null;
  const rarity = String(item?.rarity ?? "").toLowerCase();
  if (rarity && rarity !== "common") return null;
  if ((item?.properties ?? []).includes("mgc")) return null;
  if (Number(item?.magicalBonus) > 0) return null;

  const base = String(item?.baseItem ?? "").toLowerCase();
  const part = GB_SALVAGE_LEATHER.includes(base) ? "Hide"
    : GB_SALVAGE_PADDING.includes(base) ? "Fibre"
    : GB_SALVAGE_METAL.includes(base) ? "Scrap" : null;
  if (!part) return null;

  const kind = GB_SALVAGE_KINDS[part];
  const per = type === "weapon" && kind.weaponPerLb ? kind.weaponPerLb : kind.perLb;
  const qty = Math.max(1, Math.round((Number(item?.weight) || 0) / per));
  const ceiling = Math.floor(((Number(item?.priceGp) || 0) * 0.5) / qty);
  const unitGp = Math.max(1, Math.min(kind.gp, ceiling));
  return { part, name: kind.name, qty, unitGp, tool: kind.tool, dc: kind.dc };
}

/**
 * How a salvage by hand went, read the way a harvest is: beat the DC by 5 and
 * the job gives one more; meet it and it gives what it should; miss by 4 or
 * less and it gives half, rounded up; miss by 5 or more and half rounded down,
 * so a one-part job is lost. At a shop nobody rolls: the workshop is paid to
 * get it right. Pure.
 *
 * @param {number} qty    what the job gives done properly
 * @param {number} total  the tool check
 * @param {number} dc
 * @returns {{qty: number, degree: "clean"|"whole"|"rough"|"botched"}}
 */
function gbSalvageAttempt(qty, total, dc) {
  const n = Math.max(0, Number(qty) || 0);
  const margin = (Number(total) || 0) - (Number(dc) || 0);
  if (margin >= 5) return { qty: n + 1, degree: "clean" };
  if (margin >= 0) return { qty: n, degree: "whole" };
  if (margin >= -4) return { qty: Math.ceil(n / 2), degree: "rough" };
  return { qty: Math.floor(n / 2), degree: "botched" };
}

/**
 * The part item salvage makes: an ordinary, mundane-tier part, so recipes read
 * it exactly as they read a hide off a wolf.
 *
 * @param {{part: string, name: string, qty: number, unitGp: number}} salvage
 * @param {string} from  what it was, for its description
 * @returns {object} item data
 */
function gbSalvageItem(salvage, from) {
  const item = gbHarvestItem({
    name: salvage.name, priceGp: salvage.unitGp, qty: salvage.qty, part: salvage.part,
    creature: from, cr: 0, signature: { elements: [], conditions: [], tier: "mundane" }
  });
  item.system.description.value = `<p>Salvaged from ${String(from ?? "gear")}.</p>`;
  // Salvage is offcuts, not a fresh part: leather scraps, cloth scraps, metal.
  item.img = GB_SALVAGE_ICONS[salvage.part] ?? GB_PART_ICON_DEFAULT;
  return item;
}

/**
 * Ordinary gear off a body is battered: the same item, worth half, until
 * somebody mends it. Only the name and the price change, never how it works,
 * and the original of both is kept on the item so a mend puts back exactly
 * what was there. Pure.
 *
 * Only ordinary weapons, armour and shields: nothing magical or rare, and no
 * natural weapon, ammunition, potion or trinket.
 *
 * @param {object} item  as gbSalvageYield reads it, plus `battered` when it already is
 * @returns {object|null} an update, or null to leave it alone
 */
function gbBatteredUpdate(item) {
  const type = String(item?.type ?? "");
  const kind = String(item?.typeValue ?? "");
  if (type !== "equipment" && type !== "weapon") return null;
  if (kind === "natural" || kind === "ammo") return null;
  if (type === "equipment" && !["light", "medium", "heavy", "shield"].includes(kind)) return null;
  const rarity = String(item?.rarity ?? "").toLowerCase();
  if (rarity && rarity !== "common") return null;
  if ((item?.properties ?? []).includes("mgc") || Number(item?.magicalBonus) > 0) return null;
  if (item?.battered) return null;

  const priceGp = Number(item?.priceGp) || 0;
  return {
    name: `${item.name} (battered)`,
    "system.price.value": Math.round((priceGp / 2) * 100) / 100,
    "system.price.denomination": "gp",
    "flags.grand-bazaar.battered": { name: String(item.name ?? ""), priceGp }
  };
}

/** Mending: the name and price the item had before it was battered. Pure. */
function gbMendUpdate(battered) {
  if (!battered) return null;
  return {
    name: String(battered.name ?? ""),
    "system.price.value": Number(battered.priceGp) || 0,
    "system.price.denomination": "gp",
    "flags.grand-bazaar.-=battered": null
  };
}

/** What a shop charges to mend it: a fifth of what it was worth, at least 1 gp. */
function gbMendFeeGp(battered) {
  return Math.max(1, Math.round((Number(battered?.priceGp) || 0) * 0.2));
}

/**
 * The tool a character needs to mend it by hand: the material's, as salvage
 * reads it, and a woodcarver's for the wooden things salvage has no use for.
 */
function gbMendTool(item) {
  const salvage = gbSalvageYield({ ...item, battered: null });
  if (salvage) return salvage.tool;
  return String(item?.type) === "weapon" ? "woodcarver" : "smith";
}

/**
 * A GM's own harvest table, read from a journal. One part per line:
 *
 *   Owlbear: Owlbear Feathers, 50 gp, DC 14
 *   Wyvern: Wing Membrane, 120 gp, DC 16, counts as Hide, x2
 *
 * The name before the colon is the creature. The price and the DC are taken
 * as written: a GM writing a line means that number. "counts as" names the
 * part a recipe reads it as; without it, a name ending in a known part
 * ("Feathers") counts as that part, and anything else is its own thing, sold
 * though no recipe reads it. A line that cannot be read is named, never
 * guessed at. Pure.
 *
 * @param {string} text
 * @param {Iterable<string>} knownParts
 * @returns {{rows: Array<{creature: string, name: string, gp: number, dc: number, part: string, qty: number}>,
 *            problems: Array<{line: string, reason: string}>}}
 */
function gbParseHarvestJournal(text, knownParts) {
  const known = new Map([...(knownParts ?? [])].map(p => [String(p).toLowerCase(), String(p)]));
  const rows = [];
  const problems = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const looksLikeRow = /\bgp\b|\bdc\s*\d/i.test(line);
    const colon = line.indexOf(":");
    if (colon < 1) {
      if (looksLikeRow) problems.push({ line, reason: "no creature before a colon" });
      continue;
    }
    const creature = line.slice(0, colon).trim();
    const fields = line.slice(colon + 1).split(",").map(f => f.trim()).filter(Boolean);
    const name = fields.shift() ?? "";
    let gp = null, dc = null, part = null, qty = 1, bad = null;
    for (const f of fields) {
      let m;
      if ((m = f.match(/^(\d[\d,]*(?:\.\d+)?)\s*gp$/i))) gp = Number(m[1].replace(/,/g, ""));
      else if ((m = f.match(/^dc\s*(\d+)$/i))) dc = Number(m[1]);
      else if ((m = f.match(/^counts as\s+(.+)$/i))) {
        part = known.get(m[1].trim().toLowerCase()) ?? known.get(gbLootSingularWord(m[1].trim()).toLowerCase());
        if (!part) bad = `"counts as ${m[1].trim()}" names no part harvesting knows`;
      } else if ((m = f.match(/^(?:x\s*(\d+)|(\d+)\s*x)$/i))) qty = Math.max(1, Number(m[1] ?? m[2]));
      else bad = `"${f}" is not a price, a DC, "counts as" or a quantity`;
    }
    if (!bad && !name) bad = "no part named";
    if (!bad && gp === null) bad = "no price in gp";
    if (!bad && dc === null) bad = "no DC";
    if (bad) {
      if (looksLikeRow || /counts as/i.test(line)) problems.push({ line, reason: bad });
      continue;
    }
    if (!part) {
      const last = name.split(/\s+/).pop() ?? "";
      part = known.get(last.toLowerCase()) ?? known.get(gbLootSingularWord(last).toLowerCase()) ?? name;
    }
    rows.push({ creature, name, gp, dc, part, qty });
  }
  return { rows, problems };
}

/** "Feathers" to "Feather": enough of a singular to find a part by name. */
function gbLootSingularWord(word) {
  const w = String(word ?? "");
  if (/ies$/i.test(w)) return w.replace(/ies$/i, "y");
  if (/(?:ss|us)$/i.test(w)) return w;
  return w.replace(/s$/i, "");
}

/** A creature's name as a table row names it: no token number, any case. */
function gbHarvestTableName(name) {
  return String(name ?? "").toLowerCase().replace(/\s*\(\d+\)\s*$/, "").replace(/\s+\d+$/, "").trim();
}

/**
 * A creature's parts with the GM's table laid over them: a row naming a part
 * it already has replaces it, anything else is added. Pure.
 *
 * @param {object[]} parts  from gbHarvestYield
 * @param {object[]} rows   from gbParseHarvestJournal
 * @param {object} creature
 * @param {object} signature  the creature's, so a table part carries it too
 * @returns {object[]}
 */
function gbApplyHarvestTable(parts, rows, creature, signature) {
  const mine = (rows ?? []).filter(r => gbHarvestTableName(r.creature) === gbHarvestTableName(creature?.name));
  if (!mine.length) return parts;
  const out = [...parts];
  for (const r of mine) {
    const made = { part: r.part, name: r.name, qty: r.qty, single: false, dc: r.dc, signature, use: null, priceGp: r.gp };
    // By name, or by the name the part had before its creature was renamed;
    // the line keeps the other name, so a cut under either still counts. A
    // line naming a rare part takes the place of that kind's rare part: a
    // creature has one heart, whoever named it.
    const same = (n) => !!n && String(n).toLowerCase() === String(r.name).toLowerCase();
    const at = out.findIndex(p => same(p.name) || same(p.legacyName) || (GB_HARVEST_RARE_PARTS.has(r.part) && p.part === r.part));
    const other = at >= 0 ? [out[at].name, out[at].legacyName].find(n => n && !same(n)) : null;
    if (at >= 0) out[at] = other ? { ...made, legacyName: other } : made; else out.push(made);
  }
  return out;
}

/**
 * The tool each part is cut with, by dnd5e's own tool ids. A butcher
 * proficient with it finds that part GB_HARVEST_TOOL_EASE easier. Every part
 * harvesting can yield has an entry, null where no tool fits (a feather is
 * plucked, a tentacle is hacked off), and a test holds both lists together so
 * a new part cannot be added without deciding.
 */
const GB_HARVEST_PART_TOOLS = Object.freeze({
  // The parts from features, with the tools their table names.
  ...Object.fromEntries(GB_HARVEST_FEATURES.map(r => [r.part, r.tool])),
  // A trophy is a treasure to sell, worked by no tool.
  Trophy: null,
  Hide: "leatherworker", Pelt: "leatherworker", Scale: "leatherworker", Chitin: "leatherworker",
  Venom: "pois", Stinger: "pois",
  Organ: "alchemist", Ichor: "alchemist", Residue: "alchemist", Mote: "alchemist", Dust: "alchemist",
  Heart: "alchemist", Eye: "alchemist", Blood: "alchemist", Brain: "alchemist", Essence: "alchemist",
  Nucleus: "alchemist", Core: "tinker", Heartwood: "woodcarver",
  "Bone Dust": "alchemist",
  Sap: "herb",
  Fibre: "weaver",
  Tooth: "woodcarver", Claw: "woodcarver", Horn: "woodcarver", Tusk: "woodcarver", Bone: "woodcarver",
  Beak: "woodcarver", Hoof: "woodcarver",
  Scrap: "tinker",
  Feather: null, Tentacle: null,
  // What a creature can be made of (harvest books).
  Withies: "woodcarver", Timber: "woodcarver", Stone: "mason", Clay: "potter", "Crystal Shard": "jeweler",
  Coral: "jeweler", Cloth: "weaver", Ether: "alchemist", "Living Brine": "alchemist",
  "Grave Flesh": null, "Ice Shard": null, Embers: null
});

/** How much easier the right tool makes a part. */
const GB_HARVEST_TOOL_EASE = 2;

/**
 * Parts as this butcher sees them: a part whose tool they are proficient with
 * comes GB_HARVEST_TOOL_EASE easier, never below 1, and says which tool did it.
 * Pure. The window and the commit both call it, with the same butcher, so the
 * number shown is the number judged.
 *
 * @param {object[]} parts  as gbWhatCanBeTaken's harvest list
 * @param {Iterable<string>} tools  dnd5e tool ids the butcher is proficient with
 * @returns {object[]}
 */
function gbEaseByTools(parts, tools) {
  const held = new Set(tools ?? []);
  return (parts ?? []).map(p => {
    const tool = GB_HARVEST_PART_TOOLS[p?.part] ?? null;
    if (!tool || !held.has(tool)) return p;
    return { ...p, dc: Math.max(1, (Number(p.dc) || 0) - GB_HARVEST_TOOL_EASE), eased: { tool, by: GB_HARVEST_TOOL_EASE } };
  });
}

/**
 * Who may do the cutting, as a harvest window offers it: player characters
 * the viewer owns, never a shop (shops are built as characters, so a GM's
 * list held every shop in the world), a pile such as a Party vault, or a
 * stray actor nobody plays. A GM testing alone, with no player characters,
 * gets every owned character that is neither. The one named first leads.
 * Pure.
 *
 * @param {Array<{id: string, name: string, owned: boolean, isShop: boolean, isPile: boolean, playerOwned: boolean}>} rows
 * @param {{firstId?: string|null}} [opts]
 * @returns {Array<{id: string, name: string}>}
 */
function gbButcherChoices(rows, { firstId = null } = {}) {
  const usable = (rows ?? []).filter(r => r?.id && r.owned && !r.isShop && !r.isPile);
  const players = usable.filter(r => r.playerOwned || r.inParty);
  const list = gbPartyFirst(players.length ? players : usable);
  const at = list.findIndex(r => r.id === firstId);
  if (at > 0) list.unshift(...list.splice(at, 1));
  return list;
}

/**
 * Whether an actor is the party's: it, or any folder above it, sits in an
 * Actor folder named "Party" (owner's ask, 0.116.0). A party character counts
 * as the table's whether or not a player owns it, so the GM can pick it to
 * cut, help or craft, and rolls for it when nobody who plays it is on. Pure.
 *
 * @param {{folder?: {name?: string, folder?: object|null}|null}|null} actor
 * @returns {boolean}
 */
function gbInPartyFolder(actor) {
  for (let f = actor?.folder ?? null, depth = 0; f && depth < 20; f = f.folder ?? null, depth++) {
    if (String(f.name ?? "").trim().toLowerCase() === "party") return true;
  }
  return false;
}

/**
 * The characters a table actually plays (a user's assigned character) before
 * the other things players happen to own: measured in a real world, fourteen
 * player-owned characters led by one called "14 15 11 13 15 10". Nobody is
 * dropped, since a real character is not always assigned. By name within each.
 * A blank sheet goes last, marked as one of the others (owner, 2026-10-31,
 * look A of three), so a list can put it under a heading of its own.
 *
 * @param {Array<{id: string, name: string, assigned?: boolean, blank?: boolean}>} rows
 * @returns {Array<{id: string, name: string, other: boolean}>}
 */
function gbPartyFirst(rows) {
  return [...(rows ?? [])]
    .sort((a, b) => (Number(!!a.blank) - Number(!!b.blank))
      || (Number(!!b.assigned) - Number(!!a.assigned))
      || String(a.name ?? "").localeCompare(String(b.name ?? "")))
    .map(r => ({ id: r.id, name: String(r.name ?? ""), other: !!r.blank }));
}

/**
 * A character sheet nobody has made into anyone yet: level 0 and no class.
 * Found in a live world as "14 15 11 13 15 10", "3" and "Party", each owned by a
 * player and each offered to take a body apart. An NPC is never one: a party
 * sidekick is judged by its folder (gbInPartyFolder). Pure.
 *
 * @param {{type?: string, system?: object, items?: Iterable<{type: string}>}} actor
 * @returns {boolean}
 */
function gbIsBlankSheet(actor) {
  if (actor?.type !== "character") return false;
  if (Number(actor.system?.details?.level) > 0) return false;
  return ![...(actor.items ?? [])].some(i => i?.type === "class");
}

/**
 * What to call each person in a list, when two share a name: found live, two
 * characters both had one name, and a shop's "Name ·
 * Hostile" could have been either. Their class and level first ("Rogue 4"),
 * else their folder, else the players who own them, whichever tells that
 * name's people apart (at that table a player's account bears its
 * character's name, so the owner alone said nothing); else a number. A name
 * nobody shares is left as it is. Pure.
 *
 * @param {Array<{id: string, name: string, classes?: string, folder?: string, owners?: string[]}>} people
 * @returns {Map<string, string>} id to what to call them
 */
function gbDisambiguate(people) {
  const list = [...(people ?? [])].filter(p => p?.id);
  const byName = new Map();
  for (const p of list) {
    const name = String(p.name ?? "");
    byName.set(name, [...(byName.get(name) ?? []), p]);
  }
  const ways = [
    (p) => String(p.classes ?? "").trim(),
    (p) => String(p.folder ?? "").trim(),
    (p) => (p.owners ?? []).filter(Boolean).join(", ")
  ];
  const labels = new Map();
  for (const [name, group] of byName) {
    if (group.length < 2) { labels.set(group[0].id, name); continue; }
    // The first way that names every one of them differently.
    const way = ways.find(w => { const said = group.map(w); return said.every(Boolean) && new Set(said).size === group.length; })
      ?? ways.find(w => group.some(p => w(p)));
    const seen = new Map();
    for (const p of group) {
      const said = way ? way(p) : "";
      const label = said ? `${name} (${said})` : name;
      const n = (seen.get(label) ?? 0) + 1;
      seen.set(label, n);
      labels.set(p.id, n === 1 ? label : `${label} ${n}`);
    }
  }
  return labels;
}

/**
 * A list of people as the options of a select: plain when everyone is the
 * party, and in two groups, the party and Others, when a blank sheet is in it
 * (look A, 0.149.0). Escaped, since a name is whatever a player typed.
 *
 * @param {Array<{id?: string, uuid?: string, name: string, selected?: boolean, other?: boolean}>} list
 * @param {{value?: string}} [options]  which field is the option's value
 * @returns {string} HTML
 */
function gbPeopleOptionsHtml(list, { value = "id" } = {}) {
  const option = (p) => `<option value="${gbEscapeHtml(String(p?.[value] ?? ""))}"${p?.selected ? " selected" : ""}>${gbEscapeHtml(String(p?.name ?? ""))}</option>`;
  const rows = [...(list ?? [])];
  const others = rows.filter(p => p?.other);
  if (!others.length) return rows.map(option).join("");
  const party = rows.filter(p => !p?.other);
  const group = (key, people) => (people.length ? `<optgroup label="${gbEscapeHtml(gbT(key))}">${people.map(option).join("")}</optgroup>` : "");
  return group("People.Party", party) + group("People.Others", others);
}

/**
 * Who could help, for the 5e Help action: another player character (not only
 * the viewer's own, since the rogue can help the ranger), and for a tool
 * check one proficient with that tool, since nobody helps with a tool they
 * cannot use. Pure.
 *
 * @param {Array} rows      as gbButcherChoices, each with `tools`
 * @param {string} butcherId
 * @param {string|null} [tool]  a dnd5e tool id, for a tool check
 * @returns {Array<{id: string, name: string}>}
 */
function gbHelperChoices(rows, butcherId, tool = null) {
  return gbPartyFirst((rows ?? [])
    .filter(r => r?.id && r.id !== butcherId && (r.playerOwned || r.inParty) && !r.isShop && !r.isPile)
    .filter(r => !tool || (r.tools ?? []).includes(tool)));
}

/**
 * The bodies a fight left that are worth calling the party over to: dead,
 * not a player's own character, and with something still to take. Once each,
 * in name order, so the card reads the same however the tracker was sorted.
 *
 * @param {Array<{uuid: string, name: string, isNpc: boolean, dead: boolean, harvestable: boolean}>} rows
 * @returns {Array<{uuid: string, name: string}>}
 */
function gbBodiesToCall(rows) {
  const seen = new Set();
  const out = [];
  for (const r of rows ?? []) {
    if (!r?.uuid || seen.has(r.uuid) || !r.isNpc || !r.dead || !r.harvestable) continue;
    seen.add(r.uuid);
    out.push({ uuid: r.uuid, name: String(r.name ?? "") });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The kills with one counted for someone else (api.tallyMove). Pure. */
function gbTallyMove(entries, id, to) {
  return (entries ?? []).map(e => (e?.id === id ? { ...e, by: String(to?.uuid ?? e.by), byName: String(to?.name ?? e.byName) } : e));
}

/** The kills without one (api.tallyStrike). Pure. */
function gbTallyStrike(entries, id) {
  return (entries ?? []).filter(e => e?.id !== id);
}

/**
 * Whether an item in a bag is magic, part or item (the owner's rule,
 * 2026-10-04: magic is never lost or damaged): a bonus (a weapon's or an
 * armour's), the magical property, a rarity above common, or a harvested
 * part that is magical (gbIsMagicalPart), read from where a part in a bag
 * keeps its tier. Pure.
 *
 * @param {object} item  an Item or its data
 * @returns {boolean}
 */
function gbIsMagicThing(item) {
  const sys = item?.system ?? {};
  const rarity = String(sys.rarity ?? "").toLowerCase();
  if (rarity && rarity !== "common") return true;
  if ([...(sys.properties ?? [])].includes("mgc")) return true;
  if (Number(sys.magicalBonus) > 0 || Number(sys.armor?.magicalBonus) > 0) return true;
  const harvest = item?.flags?.["grand-bazaar"]?.harvest ?? item?.getFlag?.("grand-bazaar", "harvest");
  return harvest ? gbIsMagicalPart({ ...harvest, signature: { tier: harvest.tier } }) : false;
}

/** How near a body must lie for a player's Harvest button, in squares. */
const GB_HARVEST_NEAR_REACH = 2;

/**
 * How far apart two tokens are, in squares, as 5e counts a reach: one beside
 * it or on the diagonal, measured from the nearest edges, so a Large body
 * counts from its own edge. Zero when they overlap.
 *
 * @param {{x: number, y: number, width?: number, height?: number}} a  pixels, and squares wide
 * @param {{x: number, y: number, width?: number, height?: number}} b
 * @param {number} size  the grid's square, in pixels
 * @returns {number}
 */
function gbSquaresApart(a, b, size = 100) {
  const s = Number(size) > 0 ? Number(size) : 100;
  const span = (pos, len) => [Number(pos) || 0, (Number(pos) || 0) + (Number(len) || 1) * s];
  const [ax0, ax1] = span(a?.x, a?.width), [bx0, bx1] = span(b?.x, b?.width);
  const [ay0, ay1] = span(a?.y, a?.height), [by0, by1] = span(b?.y, b?.height);
  if (ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1) return 0;
  const gx = Math.max(0, Math.max(ax0, bx0) - Math.min(ax1, bx1));
  const gy = Math.max(0, Math.max(ay0, by0) - Math.min(ay1, by1));
  return Math.round(Math.max(gx, gy) / s) + 1;
}

/**
 * The bodies within a reach of any of a party's tokens, nearest first.
 *
 * @param {object[]} party  tokens, as gbSquaresApart reads them
 * @param {Array<{uuid: string, name: string}>} bodies  each with its position too
 * @param {number} reach  squares
 * @param {number} size
 * @returns {Array<{uuid: string, name: string, squares: number}>}
 */
function gbNearBodies(party, bodies, reach, size = 100) {
  return (bodies ?? []).map(b => ({ uuid: b.uuid, name: String(b.name ?? ""),
    squares: Math.min(...(party ?? []).map(p => gbSquaresApart(p, b, size)), Infinity) }))
    .filter(b => b.squares <= reach)
    .sort((x, y) => x.squares - y.squares || x.name.localeCompare(y.name));
}

/** Work waiting its turn, by key. See gbOneAtATime. */
const GB_ONE_AT_A_TIME = new Map();

/**
 * Run `task` once everything queued under the same key before it has finished,
 * and resolve with what it returns. Work under other keys does not wait.
 *
 * Found live: a player pressed Roll twice while Dice So Nice held the first
 * roll, the GM's client took both requests at once, both read "nothing tried
 * yet" before either wrote, and the wolf was cut twice. Reading and writing
 * the tried parts in turn is what makes "one try per part" true. A task that
 * fails does not stop the next one.
 *
 * @param {string} key
 * @param {() => Promise<*>} task
 * @returns {Promise<*>}
 */
function gbOneAtATime(key, task) {
  const before = GB_ONE_AT_A_TIME.get(key) ?? Promise.resolve();
  const mine = before.catch(() => {}).then(() => task());
  GB_ONE_AT_A_TIME.set(key, mine);
  const done = () => { if (GB_ONE_AT_A_TIME.get(key) === mine) GB_ONE_AT_A_TIME.delete(key); };
  mine.then(done, done);
  return mine;
}

/**
 * Whether this person may take a knife to this body, and if not, why not.
 *
 * A GM always may. A player may once the thing is dead, the fight it fell in
 * is over and nobody has locked it: the same three things that decide whether
 * its pile opens for them, asked again on the GM's side because a request that
 * crossed a socket proves nothing about the window it was pressed in.
 *
 * And only if it is a body at all. A thing with no hit points to lose (a chest
 * or a prop made as an NPC, which dnd5e reads as 0 hit points) or a shop never
 * died. A player's companion at 0 HP is still making death saves until it is
 * marked dead: targeting a downed sidekick to heal it must not offer a knife.
 * Each is asked only when the facts carry it, so facts written before the
 * question read as they did.
 *
 * And the GM's word on it (0.145.0, owner: "a dm prompt first"): a body the GM
 * said no to, or one of a kind the GM said never to, is closed whether or not
 * the GM is asked first; with the GM asked first, a body nobody has decided
 * about waits for the GM ("ask"), and a yes opens it.
 *
 * @param {{isGM: boolean, hp: number, fighting: boolean, locked: boolean,
 *   body?: boolean, companion?: boolean, markedDead?: boolean,
 *   gm?: ""|"yes"|"no"|"never", asks?: boolean}} facts
 * @returns {"ok"|"nobody"|"alive"|"dying"|"closed"|"fighting"|"locked"|"ask"}
 */
function gbHarvestOpenTo(facts) {
  // Only an NPC is a body, whoever asks (0.153.0); asked only when the facts carry it.
  if (facts?.npc === false) return "nobody";
  if (facts?.isGM) return "ok";
  if (facts?.body === false) return "nobody";
  const hp = Number(facts?.hp);
  // Marked dead with hit points left (the tracker's skull) is a body, as the
  // harvest call and the Bodies window count it. Never a companion: its Dead
  // may be stale, and Foundry leaves it on a creature that is healed.
  if (Number.isFinite(hp) && hp > 0 && (facts?.companion || !facts?.markedDead)) return "alive";
  if (facts?.companion && !facts?.markedDead) return "dying";
  if (facts?.gm === "no" || facts?.gm === "never") return "closed";
  // A yes given while the fight still runs is the GM opening this body on purpose (0.184.1).
  if (facts?.fighting && facts?.gm !== "yes") return "fighting";
  if (facts?.locked) return "locked";
  if (facts?.asks && facts?.gm !== "yes") return "ask";
  return "ok";
}

/**
 * Whether a door that lists bodies shows this one: open, or waiting for the
 * GM's word, which pressing it asks for (0.145.0). Never one the GM closed.
 *
 * @param {string} answer  gbHarvestOpenTo's
 * @returns {boolean}
 */
function gbHarvestDoorOpen(answer) {
  return answer === "ok" || answer === "ask";
}

/**
 * The bodies on a scene, as the Bodies window counts them (0.147.0): waiting
 * for the GM's word (asking on, something on it, nothing decided), and done
 * (picked clean, or closed: the owner counts closed as done). Never a living
 * thing, no body at all, a companion still dying, or a loot pile with
 * something still in it.
 *
 * @param {Array<{dead: boolean, body?: boolean, dying?: boolean, gm?: string, offered?: boolean,
 *   spent?: boolean, pile?: boolean, pileEmpty?: boolean}>} rows
 * @param {{asks?: boolean}} [options]
 * @returns {{waiting: object[], done: object[], clean: number, closed: number}}
 */
function gbSortBodies(rows, { asks = false } = {}) {
  const waiting = [];
  const done = [];
  let clean = 0;
  let closed = 0;
  for (const r of rows ?? []) {
    if (!r?.dead || r.body === false || r.dying) continue;
    const shut = r.gm === "no" || r.gm === "never";
    if (r.spent || shut) {
      if (r.pile && !r.pileEmpty) continue;
      done.push(r);
      if (r.spent) clean++;
      else closed++;
      continue;
    }
    if (asks && r.offered && r.gm !== "yes") waiting.push(r);
  }
  return { waiting, done, clean, closed };
}

/**
 * A harvest call, posted at once or held for the GM's window (0.145.0): held
 * when the GM is asked first and a body on it has no yes yet. A rehearsal's
 * never waits.
 *
 * @param {Array<{gm?: string}>} bodies
 * @param {{asks?: boolean, rehearsal?: boolean}} [options]
 * @returns {"post"|"ask"}
 */
function gbHarvestCallPlan(bodies, { asks = false, rehearsal = false } = {}) {
  if (!asks || rehearsal) return "post";
  return (bodies ?? []).some(b => b?.gm !== "yes") ? "ask" : "post";
}

/**
 * Everything a corpse is worth, as one answer.
 *
 * @param {object} creature  { name, type, size, cr, di, dr, ci, items }
 * @param {object} [config]  forwarded to gbHarvestYield, e.g. { physical };
 *   also { table, gearTaken, partsTried } for what the GM added and what is gone
 * @returns {{carried: Array, harvest: Array, anatomy: number}}
 */
function gbWhatCanBeTaken(creature, config) {
  const all = creature?.items ?? [];
  // What is already gone: gear that fell off the body (ids), and parts
  // somebody has had their one try at (names), taken or ruined alike.
  const gone = new Set(config?.gearTaken ?? []);
  const tried = new Set((config?.partsTried ?? []).map(n => String(n).toLowerCase()));
  // The GM's own table over the built-in parts, when there is one. A named
  // creature the types never harvest (a humanoid) can be, once a GM writes a
  // line for it. The killing blow reaches the GM's lines too.
  // A creature with a page in a harvest book yields what the page says.
  const yielded = config?.book ? gbBookYield(creature, config.book, config) : gbHarvestYield(creature, config);
  const offered = gbApplyCause(gbApplyHarvestTable(yielded, config?.table ?? [], creature,
    gbCreatureSignature({ type: creature?.type, di: creature?.di, dr: creature?.dr, ci: creature?.ci }, config))
    // A GM's own line naming a rare part remembers its creature too, or it
    // would be cut with nothing to make.
    .map(h => (GB_HARVEST_RARE_PARTS.has(h.part) && !h.rare ? { ...h, rare: gbRareSnapshot(creature) } : h)), creature?.killedBy);
  return {
    // What it carried, and what its book says it may carry, rolled for this body.
    // Once it lies on the body (gbPlaceBookLoot) it is ordinary gear.
    carried: [...gbCarriedLoot(all), ...(config?.book && !config.bookLootPlaced ? gbBookLoot(config.book.carries, config.bodyKey ?? "") : [])]
      .filter(i => !gone.has(i.id)),
    harvest: offered.filter(h => !h.gone)
      .filter(h => !tried.has(String(h.name).toLowerCase()) && !(h.legacyName && tried.has(String(h.legacyName).toLowerCase()))),
    // What the killing blow left nothing of, for the window and the card to say.
    gone: offered.filter(h => h.gone),
    // Counted rather than listed, so a GM can see the difference between "this
    // creature had nothing" and "everything it had was teeth".
    anatomy: all.filter(i => gbIsAnatomy(i)).length
  };
}

Object.assign(globalThis, { GB_SALVAGE_SKILL });
Object.assign(globalThis, {
  GB_HARVEST_NEAR_REACH, GB_HARVEST_BY_TYPE, GB_HARVEST_BY_SIZE, GB_HARVEST_DEFAULTS, GB_HARVEST_ANATOMY,
  GB_HARVEST_VENOM, GB_HARVEST_BREATH, GB_HARVEST_SILK, GB_HARVEST_RARE, GB_HARVEST_RARE_PARTS,
  GB_HARVEST_MAX_KINDS, GB_HARVEST_FEATURES, GB_HARVEST_MAX_FEATURES, GB_KILLED_BY, GB_BODY_MATERIALS,
  GB_BODY_MATERIAL_PARTS, GB_BODY_MATERIAL_SPOIL_DAYS, GB_SWARM_PARTS, GB_SWARM_COUNTS, GB_SALVAGE_KINDS,
  GB_BODY_FILTERS, GB_CREATURE_TYPES, GB_RARE_ITEM_NOTES, GB_SPOILING_PARTS, GB_STOMACH_COINS,
  GB_STOMACH_THINGS, GB_STOMACH_CHANCE, GB_HARVEST_PACES, GB_ONE_AT_A_TIME, GB_HARVEST_PART_TOOLS,
  GB_HARVEST_TOOL_EASE, GB_PART_ICONS, GB_SILK_ICON, GB_PART_ICON_DEFAULT, GB_SALVAGE_ICONS
});

(globalThis.GB_RAN ??= new Set()).add("scripts/harvest.js");
