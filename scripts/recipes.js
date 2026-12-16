/**
 * grand-bazaar | recipes.js
 *
 * What a pile of parts can be made into.
 *
 * Keyed on the PART, never on the creature. Keyed on the creature this table
 * would need 592 rows and would know nothing about the first homebrew monster
 * a GM writes. There are exactly 18 part names in the whole of
 * GB_HARVEST_BY_TYPE, so keyed on the part it is twelve rows and covers
 * everything the game can yield, today and later.
 *
 * Every output is an item dnd5e already ships. Nothing here is invented, and
 * that is a rule rather than a convenience: the journal loot reader taught
 * that an invented item carries no mechanics, and a crafted sword that is not
 * a sword is worse than no sword. Three shipped families cover all of it, and
 * all three were counted in the packs before this table was written:
 *
 *   armour     <Base> Armor of Resistance     all 12 armour bases
 *   weapon     Vicious <Weapon>               36 weapon bases
 *   consumable Potion of <Element> Resistance all 10 non-physical elements
 *
 * A weapon made from a fire dragon's tooth is Vicious and not flaming, because
 * dnd5e ships no elemental weapon family and inventing damage is a much larger
 * step than this module is willing to take. The creature is named in the
 * description instead.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** Where the mundane forms live. */
const GB_PACK_MUNDANE = "dnd5e.equipment24";

/** Where the magical forms live. */
const GB_PACK_MAGIC = "dnd5e.items";

/**
 * The base items each armour recipe makes, and the name of its resistant
 * twin. Held here rather than built by string concatenation because the
 * shipped names are not regular: "Scale Mail" becomes "Scale Mail Armor of
 * Resistance" and "Hide Armor" becomes "Hide Armor of Resistance", so the
 * word "Armor" is sometimes already there.
 */
const GB_ARMOUR_FORMS = Object.freeze({
  leather: { mundane: "leather", signature: "Leather Armor of Resistance" },
  hide: { mundane: "hide", signature: "Hide Armor of Resistance" },
  studded: { mundane: "studded", signature: "Studded Leather Armor of Resistance" },
  scalemail: { mundane: "scalemail", signature: "Scale Mail Armor of Resistance" },
  breastplate: { mundane: "breastplate", signature: "Breastplate Armor of Resistance" },
  shield: { mundane: "shield", signature: null }
});

/**
 * The rows, thirteen of them.
 *
 * `count` is per unit of output. `dcOffset` and `daysOffset` shift the grade
 * ladder rather than replacing it, so a GM retuning difficulty retunes one
 * place. `tools` is the proficiency a player needs to do it themselves.
 */
const GB_RECIPES = Object.freeze([
  // Tanned and cut thinner than hide armour, so fewer hides go into it. Asked
  // for directly: a dragon's hide could make hide or studded, never leather.
  { id: "leather-armour", parts: ["Hide", "Pelt"], count: 3, output: "armour",
    form: "leather", tools: "leatherworker", dcOffset: 0, daysOffset: 0 },

  { id: "hide-armour", parts: ["Hide", "Pelt"], count: 4, output: "armour",
    form: "hide", tools: "leatherworker", dcOffset: 0, daysOffset: 0 },

  { id: "studded-armour", parts: ["Hide", "Pelt"], count: 6, output: "armour",
    form: "studded", tools: "leatherworker", dcOffset: 2, daysOffset: 4 },

  { id: "scale-armour", parts: ["Scale", "Chitin"], count: 6, output: "armour",
    form: "scalemail", tools: "smith", dcOffset: 2, daysOffset: 4 },

  { id: "plate-armour", parts: ["Scrap", "Scale"], count: 8, output: "armour",
    form: "breastplate", tools: "smith", dcOffset: 4, daysOffset: 10 },

  { id: "bone-shield", parts: ["Bone", "Chitin", "Scrap"], count: 3, output: "armour",
    form: "shield", tools: "smith", dcOffset: 0, daysOffset: 0 },

  { id: "tooth-dagger", parts: ["Tooth", "Claw", "Stinger"], count: 2, output: "weapon",
    baseItem: "dagger", tools: "smith", dcOffset: 0, daysOffset: 0 },

  { id: "claw-handaxe", parts: ["Claw", "Tooth", "Stinger"], count: 3, output: "weapon",
    baseItem: "handaxe", tools: "smith", dcOffset: 1, daysOffset: 2 },

  { id: "horn-spear", parts: ["Horn", "Bone", "Tusk", "Beak"], count: 2, output: "weapon",
    baseItem: "spear", tools: "smith", dcOffset: 0, daysOffset: 0 },

  { id: "bone-club", parts: ["Bone", "Scrap", "Hoof"], count: 2, output: "weapon",
    baseItem: "greatclub", tools: "woodcarver", dcOffset: 0, daysOffset: 0 },

  { id: "fibre-antitoxin", parts: ["Fibre", "Sap", "Venom"], count: 2, output: "consumable",
    name: "Antitoxin", tools: "herb", dcOffset: 0, daysOffset: 0 },

  { id: "organ-potion", parts: ["Ichor", "Organ", "Residue", "Feather", "Tentacle"], count: 2,
    output: "consumable", name: "Potion of Healing", tools: "alchemist",
    dcOffset: 0, daysOffset: 0 },

  // Deliberately meagre at mundane tier, and that is correct rather than a
  // shortfall. Mote, Dust and Bone Dust come from elementals, fey and undead,
  // which the statblock sweep shows are overwhelmingly signature tier. The
  // mundane form exists so the row never dead-ends.
  { id: "essence-oil", parts: ["Mote", "Dust", "Bone Dust"], count: 1,
    output: "consumable", name: "Oil", tools: "alchemist",
    dcOffset: 0, daysOffset: 0 }
]);

/**
 * What each rare part makes: the form a built recipe names, and the words
 * after the creature's kind in the item's name ("Red Dragon Heart Amulet").
 */
const GB_RARE_FORMS = Object.freeze({
  amulet:  { part: "Heart", label: "Heart Amulet" },
  lens:    { part: "Eye", label: "Eye Lens" },
  draught: { part: "Blood", label: "Blood Draught" },
  circlet: { part: "Brain", label: "Mind Circlet" },
  oil:     { part: "Essence", label: "Essence Oil" },
  ring:    { part: "Core", label: "Core Ring" },
  charm:   { part: "Heartwood", label: "Heartwood Charm" },
  nucleus: { part: "Nucleus", label: "Nucleus Draught" }
});

/**
 * The rare crafts, read alongside the thirteen. A rare part and some of the
 * same creature's common parts make an item built from that creature
 * (rare-items.js), or, for a giant's blood, its own Potion of Giant Strength.
 * How many common parts, and how hard, follow the creature's CR at the
 * workbench, so every row here asks for the one rare part.
 */
const GB_RARE_RECIPES = Object.freeze([
  ...Object.entries(GB_RARE_FORMS).map(([form, { part }]) => Object.freeze({
    id: `rare-${form}`, parts: [part], count: 1, output: "built", form,
    tools: ["draught", "oil", "nucleus"].includes(form) ? "alchemist" : "jeweler",
    dcOffset: 0, daysOffset: 0
  })),
  Object.freeze({ id: "rare-giant-strength", parts: ["Blood"], count: 1, output: "giant-potion",
    tools: "alchemist", dcOffset: 0, daysOffset: 0 })
]);

/**
 * What the parts from features make (harvest.js GB_HARVEST_FEATURES): real
 * items from the system's packs, each asking parts by its rarity (common 1,
 * uncommon 2, rare 3, very rare 4), at the rarity's rung of the crafting
 * ladder (workbench.js gbFeatureRecipes). Worth is the pack's own price.
 */
const GB_FEATURE_PART_COUNTS = Object.freeze({ "": 1, common: 1, uncommon: 2, rare: 3, veryRare: 4 });
const GB_FEATURE_RECIPES = Object.freeze((() => {
  const feature = (part, name, rarity, worthGp, tools, pack = "magic") => Object.freeze({
    id: `feature-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
    parts: [part], count: GB_FEATURE_PART_COUNTS[rarity] ?? 1, output: "magic", name, pack, rarity, worthGp, tools,
    dcOffset: 0, daysOffset: 0
  });
  return [
    feature("Spellward Gland", "Mantle of Spell Resistance", "rare", 4000, "weaver"),
    feature("Gills", "Potion of Water Breathing", "uncommon", 200, "alchemist"),
    feature("Gills", "Cloak of the Manta Ray", "uncommon", 400, "weaver"),
    feature("Clinging Pads", "Potion of Climbing", "common", 50, "alchemist"),
    feature("Clinging Pads", "Slippers of Spider Climbing", "uncommon", 400, "leatherworker"),
    feature("Spring Tendon", "Ring of Jumping", "uncommon", 400, "jeweler"),
    feature("Spring Tendon", "Boots of Striding and Springing", "uncommon", 400, "leatherworker"),
    feature("Mimic Skin", "Cloak of Elvenkind", "uncommon", 400, "weaver"),
    feature("Shifting Ichor", "Hat of Disguise", "uncommon", 400, "weaver"),
    feature("Blink Gland", "Cape of the Mountebank", "rare", 4000, "weaver"),
    feature("Vanishing Gland", "Potion of Invisibility", "veryRare", 20000, "alchemist"),
    feature("Regenerating Flesh", "Potion of Healing", "common", 50, "alchemist"),
    feature("Regenerating Flesh", "Ring of Regeneration", "veryRare", 40000, "jeweler"),
    feature("Frost Pads", "Boots of the Winterlands", "uncommon", 400, "leatherworker"),
    feature("Ink Sac", "Ink", "", 10, "alchemist", "mundane"),
    feature("Ectoplasm", "Oil of Etherealness", "rare", 2000, "alchemist"),
    feature("Ectoplasm", "Potion of Gaseous Form", "rare", 2000, "alchemist"),
    feature("Siege Sinew", "Gauntlets of Ogre Power", "uncommon", 400, "leatherworker"),
    feature("Siege Sinew", "Horn of Blasting", "rare", 4000, "woodcarver"),
    feature("Pliant Gel", "Oil of Slipperiness", "uncommon", 200, "alchemist"),
    feature("Pliant Gel", "Ring of Free Action", "rare", 4000, "jeweler"),
    feature("Darksight Gland", "Goggles of Night", "uncommon", 400, "glassblower"),
    feature("Umbral Skin", "Boots of Elvenkind", "uncommon", 400, "leatherworker"),
    feature("Psionic Node", "Helm of Telepathy", "uncommon", 400, "smith"),
    feature("Psionic Node", "Potion of Mind Reading", "rare", 2000, "alchemist"),
    feature("Wind Pinion", "Winged Boots", "uncommon", 400, "leatherworker"),
    feature("Glow Gland", "Lantern of Revealing", "uncommon", 400, "tinker")
  ];
})());

/**
 * What the parts of a creature's material make (harvest.js GB_BODY_MATERIALS):
 * real items from the system's packs, worth the pack's own price. The 2024
 * pack holds no sling bullets, so those come from the 2014 one. Grave Flesh
 * makes nothing; it only sells.
 */
const GB_MATERIAL_RECIPES = Object.freeze((() => {
  const make = (part, name, count, pack, rarity, worthGp, tools) => Object.freeze({
    id: `material-${part}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    parts: [part], count, output: "magic", name, pack, rarity, worthGp, tools, dcOffset: 0, daysOffset: 0
  });
  return [
    make("Withies", "Shield", 4, "mundane", "", 10, "woodcarver"),
    make("Withies", "Torch", 1, "mundane", "", 0.01, "woodcarver"),
    make("Timber", "Club", 1, "mundane", "", 0.1, "woodcarver"),
    make("Timber", "Quarterstaff", 2, "mundane", "", 0.2, "woodcarver"),
    make("Timber", "Greatclub", 3, "mundane", "", 0.2, "woodcarver"),
    make("Timber", "Shield", 4, "mundane", "", 10, "woodcarver"),
    make("Timber", "Arrows", 1, "mundane", "", 1, "woodcarver"),
    make("Stone", "Sling Bullet", 1, "magic", "", 0.002, "mason"),
    make("Clay", "Sling Bullet", 1, "magic", "", 0.002, "potter"),
    make("Crystal Shard", "Crystal", 1, "mundane", "", 10, "jeweler"),
    make("Cloth", "Padded Armor", 4, "mundane", "", 5, "weaver"),
    make("Coral", "Dagger", 1, "mundane", "", 2, "jeweler"),
    make("Coral", "Spear", 2, "mundane", "", 1, "jeweler"),
    make("Embers", "Alchemist's Fire", 2, "mundane", "", 50, "alchemist"),
    make("Living Brine", "Potion of Water Breathing", 3, "magic", "uncommon", 200, "alchemist"),
    make("Ice Shard", "Potion of Fire Resistance", 3, "magic", "uncommon", 200, "alchemist"),
    make("Ether", "Oil of Etherealness", 3, "magic", "rare", 2000, "alchemist")
  ];
})());

/** How many of the same creature's common parts go with a rare one. */
const GB_RARE_COMMON_COUNTS = Object.freeze({ uncommon: 2, rare: 3, veryRare: 4, legendary: 6 });

/** What a built item is worth, on dnd5e's rarity scale. */
const GB_RARE_PRICES = Object.freeze({ uncommon: 400, rare: 4000, veryRare: 40000, legendary: 200000 });

/** A built item's rarity, from the challenge of the creature it came from. */
function gbRareRarity(cr) {
  const c = Number(cr) || 0;
  if (c >= 17) return "legendary";
  if (c >= 11) return "veryRare";
  if (c >= 5) return "rare";
  return "uncommon";
}

/**
 * The giants whose blood dnd5e ships a potion for, with the potion's own
 * rarity and price in dnd5e.items: a potion is graded as the item it is, not
 * by the giant's challenge.
 */
const GB_GIANT_POTIONS = Object.freeze({
  "Hill Giant": { rarity: "uncommon", gp: 200 },
  "Stone Giant": { rarity: "rare", gp: 2000 },
  "Frost Giant": { rarity: "rare", gp: 2000 },
  "Fire Giant": { rarity: "rare", gp: 2000 },
  "Cloud Giant": { rarity: "veryRare", gp: 20000 },
  "Storm Giant": { rarity: "legendary", gp: 100000 }
});

/**
 * Which recipes a part can satisfy.
 *
 * @param {string} partName  a part name as GB_HARVEST_BY_TYPE spells it
 * @param {Array} [table]    the table to search; defaults to the built-in
 *   twelve so existing callers with one argument keep working
 * @returns {Array} the matching rows
 */
function gbRecipesFor(partName, table) {
  const wanted = String(partName ?? "").trim().toLowerCase();
  if (!wanted) return [];
  return (table ?? GB_RECIPES).filter(r => r.parts.some(p => p.toLowerCase() === wanted));
}

/**
 * dnd5e's real tool ids, read out of dnd5e.mjs.
 *
 * The single copy: a recipe naming a tool the system does not have is a
 * recipe nobody can ever craft themselves, and gbWorkbenchRows only ever
 * compares the string it is handed against the string a recipe carries, so a
 * typo on both sides would pass silently. This list is what
 * gbParseRecipeJournal checks a journal's `tools` field against, and what
 * the test suite checks every built-in recipe against, so there is exactly
 * one place either of them could go stale.
 */
const GB_DND5E_TOOL_IDS = Object.freeze([
  "alchemist", "bagpipes", "brewer", "calligrapher", "card", "carpenter",
  "cartographer", "chess", "cobbler", "cook", "dice", "disg", "drum", "dulcimer",
  "flute", "forg", "glassblower", "herb", "horn", "jeweler", "leatherworker",
  "lute", "lyre", "mason", "navg", "painter", "panflute", "pois", "potter",
  "shawm", "smith", "thief", "tinker", "viol", "weaver", "woodcarver"
]);

/**
 * Read a GM's recipe journal.
 *
 * One recipe per line, in a shape a GM can type without a manual:
 *
 *   id: Part, Part xN -> output target, tools, dc +N, days +N
 *   id: Part xN -> item <uuid> Item Name, tools, dc +N, days +N, worth N, from creature
 *
 * `worth` is what the item is worth in gp, for a shop's fee. `from` holds the
 * recipe to one creature's parts, read against the creature each harvested
 * part records; it is allowed on any kind.
 *
 * A row whose id matches a built-in one replaces it entirely; a new id adds
 * one. Nothing is guessed: a line that does not parse is reported with its
 * text and the reason, because a recipe silently missing is worse than a
 * recipe refused. The AI brief import was fixed twice for exactly that.
 *
 * An armour row's target is checked against GB_ARMOUR_FORMS before it is
 * accepted, and not merely for tidiness: a form that is not one of the five
 * this module knows would otherwise parse cleanly and only fail later, inside
 * gbRecipeTarget, the moment a player opens the workbench (GB_ARMOUR_FORMS[form]
 * is undefined there, and reading .mundane off it throws). Caught here, it is
 * a line named in a report instead of a crash nobody connects to the journal.
 *
 * A missing comma is its own failure family, caught twice below. On the
 * output side, "armour hide leatherworker" (tools meant to follow a comma
 * that was not typed) would otherwise destructure into target "hide" and
 * silently drop "leatherworker", shifting every field after it: tools
 * becomes whatever was meant to be the dc, and nothing is ever reported. On
 * the parts side, "Hide Pelt x3" (a missing comma between two parts) would
 * otherwise become one part literally named "Hide Pelt", matching nothing a
 * creature ever yields, so the row parses, merges, and then simply never
 * appears in any workbench with no problem and no row to blame.
 *
 * @param {string} text
 * @param {Iterable<string>} [knownParts]  valid part names, e.g. every
 *   `.part` in GB_HARVEST_BY_TYPE. When supplied, a row naming a part outside
 *   this set is reported and skipped. When omitted, no such check runs, so a
 *   caller with no part list (or a test) still gets the rest of the parsing.
 * @param {Iterable<string>} [knownTools]  valid tool ids, e.g. GB_DND5E_TOOL_IDS.
 *   When supplied, a row whose tools value is not in it is reported and
 *   skipped: a shifted field (the same missing-comma failure as above, one
 *   step further along the line) lands garbage in tools regardless of which
 *   output kind it belongs to, so this catches what the output-field check
 *   above cannot for a consumable, whose name has no fixed length to count.
 *   When omitted, no such check runs.
 * @returns {{rows: Array, problems: Array<{line: string, reason: string}>}}
 */
function gbParseRecipeJournal(text, knownParts, knownTools) {
  const rows = [];
  const problems = [];
  const known = knownParts ? new Set([...knownParts].map(p => String(p).toLowerCase())) : null;
  const knownToolSet = knownTools ? new Set([...knownTools].map(t => String(t).toLowerCase())) : null;

  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;

    const [left, right] = line.split("->");
    if (!right) { problems.push({ line, reason: "no -> in the line" }); continue; }

    const colon = left.indexOf(":");
    if (colon < 1) { problems.push({ line, reason: "no id before a colon" }); continue; }

    const id = left.slice(0, colon).trim();
    const partsText = left.slice(colon + 1).trim();
    if (!partsText) { problems.push({ line, reason: "no parts listed" }); continue; }

    const countMatch = partsText.match(/\bx\s*(\d+)\s*$/i);
    const count = countMatch ? Number(countMatch[1]) : 1;
    if (!Number.isFinite(count) || count < 1) {
      problems.push({ line, reason: "count must be one or more" }); continue;
    }

    const parts = partsText.replace(/\bx\s*\d+\s*$/i, "")
      .split(",").map(p => p.trim()).filter(Boolean)
      .map(p => p.replace(/\b\w/g, c => c.toUpperCase()));
    if (!parts.length) { problems.push({ line, reason: "no parts listed" }); continue; }

    if (known) {
      const bad = parts.filter(p => !known.has(p.toLowerCase()));
      if (bad.length) {
        problems.push({ line, reason: `unknown part${bad.length > 1 ? "s" : ""} "${bad.join("\", \"")}"` });
        continue;
      }
    }

    const fields = right.split(",").map(f => f.trim()).filter(Boolean);
    const [outputField = ""] = fields;
    const outputTokens = outputField.trim().split(/\s+/).filter(Boolean);
    const [output, target] = outputTokens;

    // An item is a uuid and then the item's name, so a recipe drawn from the
    // world names exactly the item it copies. The uuid is checked for the dot
    // every uuid has, so "item Dragon Hunter Helm" (no uuid at all) is
    // refused rather than read as a uuid of "Dragon".
    if (output === "item") {
      if (outputTokens.length < 3 || !target.includes(".")) {
        problems.push({ line, reason: "an item needs a uuid and a name, like \"item Compendium.pack.Item.id Name\"" });
        continue;
      }
    }

    // Everything except a consumable's name is a single word (a base item id
    // or one of GB_ARMOUR_FORMS' five keys), so anything but exactly two
    // tokens there is the missing-comma failure. A consumable's name is
    // legitimately several words ("Potion of Healing"), built below from the
    // whole field rather than from `target`, so it only needs at least one.
    const wellFormed = output === "consumable" || output === "item"
      ? outputTokens.length >= 2 : outputTokens.length === 2;
    if (!wellFormed) {
      problems.push({
        line,
        reason: "the output must be a kind and a target, like \"armour hide\". Check for a missing comma."
      });
      continue;
    }
    if (!["armour", "weapon", "consumable", "item", "built"].includes(output)) {
      problems.push({ line, reason: "output must be armour, weapon, consumable, item or built, then a target" });
      continue;
    }
    if (output === "built" && !GB_RARE_FORMS[target]) {
      problems.push({ line, reason: `no such built form "${target}"` });
      continue;
    }
    // A built item is made from its own rare part: an amulet from a heart. Any
    // other part would give a row that can never start.
    if (output === "built" && parts.some(p => p.toLowerCase() !== GB_RARE_FORMS[target].part.toLowerCase())) {
      problems.push({ line, reason: `a built ${target} is made from a ${GB_RARE_FORMS[target].part}` });
      continue;
    }
    if (output === "armour" && !GB_ARMOUR_FORMS[target]) {
      problems.push({ line, reason: `no such armour form "${target}"` });
      continue;
    }

    const toolsValue = fields[1] ?? "smith";
    // The check the output-field length rule above cannot give a consumable:
    // "consumable Potion of Healing alchemist" (comma dropped before tools)
    // is five tokens and passes that rule outright, because a name has no
    // fixed length to count. A shifted tools value is still garbage no
    // output kind would ever legitimately carry, so checking it here catches
    // the same family of mistake regardless of which kind the row is.
    if (knownToolSet && !knownToolSet.has(toolsValue.toLowerCase())) {
      problems.push({ line, reason: `unknown tool "${toolsValue}". Check for a missing comma.` });
      continue;
    }

    // Read from the fields after the output, never the output itself: an
    // item's uuid is sixteen random characters and "Item.aBdc5..." would
    // otherwise be read as dc +5.
    const extras = fields.slice(1).join(", ");
    const dc = Number(/\bdc\s*\+?(-?\d+)/i.exec(extras)?.[1] ?? 0);
    const days = Number(/\bdays\s*\+?(-?\d+)/i.exec(extras)?.[1] ?? 0);
    const worth = fields.slice(1).map(f => /^worth\s+(\d+(?:\.\d+)?)\s*(?:gp)?$/i.exec(f)?.[1]).find(Boolean);
    const creature = fields.slice(1).map(f => /^from\s+(.+)$/i.exec(f)?.[1]).find(Boolean);
    // Locked behind a creature's lore: taught only by sizing up its body (lore-recipes.js).
    const lore = fields.slice(1).map(f => /^lore\s+(.+)$/i.exec(f)?.[1]).find(Boolean);
    // A built item is learned for its creature by studying its rare part; a lore lock on one could never be met.
    if (lore && output === "built") { problems.push({ line, reason: "a built item is learned by studying its rare part, so it takes no lore" }); continue; }
    // An item's rarity, for the DC a study of its parts asks.
    const rarity = output === "item" ? fields.slice(1).map(f => /^rarity\s+(.+)$/i.exec(f)?.[1]).find(Boolean) : null;

    rows.push({
      id, parts, count, output,
      ...(output === "armour" || output === "built" ? { form: target } : {}),
      ...(output === "weapon" ? { baseItem: target } : {}),
      ...(output === "consumable" ? { name: fields[0].slice(output.length).trim() } : {}),
      ...(output === "item" ? { uuid: target, name: outputTokens.slice(2).join(" ") } : {}),
      tools: toolsValue,
      dcOffset: dc, daysOffset: days,
      ...(worth ? { worthGp: Number(worth) } : {}),
      ...(creature ? { creature: creature.trim().toLowerCase() } : {}),
      ...(rarity ? { rarity: rarity.trim() } : {}),
      ...(lore ? { lore: lore.trim() } : {}),
      fromJournal: true
    });
  }
  return { rows, problems };
}

/**
 * The built-in table with a GM's changes folded in.
 *
 * @param {Array} builtIn
 * @param {Array} rows
 * @returns {Array}
 */
function gbMergeRecipes(builtIn, rows) {
  const byId = new Map((builtIn ?? []).map(r => [r.id, r]));
  for (const row of rows ?? []) if (row?.id) byId.set(row.id, row);
  return [...byId.values()];
}

/**
 * What a recipe actually fetches, at a tier.
 *
 * @param {object} recipe
 * @param {string} tier     "mundane" or "signature"
 * @param {string} [element] required for a signature consumable
 * @returns {{baseItem?: string, name?: string, pack: string}|{uuid: string, name: string, worthGp: number}|null}
 *          null when this recipe has no form at that tier; an item recipe's
 *          target is its uuid at every tier
 */
function gbRecipeTarget(recipe, tier, element = "", extra = {}) {
  if (!recipe) return null;

  // A rare craft is made from one creature, so its target needs that
  // creature's kind and snapshot (extra), and is nothing without them.
  if (recipe.output === "built" || recipe.output === "giant-potion") {
    const kind = String(extra?.kind ?? "").trim();
    if (!extra?.rare || !kind) return null;
    const rarity = gbRareRarity(extra.rare.cr);
    // The GM's price scale, for the fee, the materials and the item alike.
    const scale = Number(extra?.priceScale) > 0 ? Number(extra.priceScale) : 1;
    const worthGp = Math.round(GB_RARE_PRICES[rarity] * scale);
    if (recipe.output === "giant-potion") {
      const potion = GB_GIANT_POTIONS[kind];
      return potion
        ? { name: `Potion of ${kind} Strength`, pack: GB_PACK_MAGIC, rarity: potion.rarity, worthGp: Math.round(potion.gp * scale) }
        : null;
    }
    const form = GB_RARE_FORMS[recipe.form];
    if (!form) return null;
    return { built: recipe.form, name: `${kind} ${form.label}`, kind, creature: String(extra.creature ?? ""),
             rare: extra.rare, rarity, worthGp };
  }

  // A part from a feature makes one real item, whatever the tier.
  if (recipe.output === "magic") {
    return { name: String(recipe.name ?? ""), pack: recipe.pack === "mundane" ? GB_PACK_MUNDANE : GB_PACK_MAGIC,
             rarity: String(recipe.rarity ?? ""), worthGp: Number(recipe.worthGp) || 0 };
  }

  // A recipe drawn from the world copies one exact item, whatever the tier.
  if (recipe.output === "item") {
    return { uuid: String(recipe.uuid ?? ""), name: String(recipe.name ?? ""), worthGp: Number(recipe.worthGp) || 0 };
  }

  if (tier !== "signature") {
    if (recipe.output === "armour") {
      return { baseItem: GB_ARMOUR_FORMS[recipe.form].mundane, pack: GB_PACK_MUNDANE };
    }
    if (recipe.output === "weapon") return { baseItem: recipe.baseItem, pack: GB_PACK_MUNDANE };
    return { name: recipe.name, pack: GB_PACK_MUNDANE };
  }

  if (recipe.output === "armour") {
    const name = GB_ARMOUR_FORMS[recipe.form].signature;
    // A row whose resistant twin the packs do not hold has no signature form,
    // and says so rather than naming an item that is not there.
    return name ? { name, pack: GB_PACK_MAGIC } : null;
  }

  if (recipe.output === "weapon") {
    return { name: `Vicious ${gbMundaneName({ baseItem: recipe.baseItem })}`, pack: GB_PACK_MAGIC };
  }

  const word = String(element ?? "").trim();
  if (!word) return null;
  return {
    name: `Potion of ${word[0].toUpperCase()}${word.slice(1)} Resistance`,
    pack: GB_PACK_MAGIC
  };
}

/**
 * What to call a mundane output in front of a player.
 *
 * gbRecipeTarget answers a mundane armour or weapon with a base item id, which
 * is what the packs are searched by and is not a word anybody says. Read
 * straight out, the workbench row said "scalemail", the start card said "Work
 * begins on scalemail", and the commission ledger said "scalemail", while the
 * item that finally landed in the bag was correctly called Scale Mail, because
 * gbApplyCraft reads the pack document's own name. Three places a player reads
 * were wrong and the fourth was right.
 *
 * Lives here rather than beside GB_CRAFT_MUNDANE_PRICES in workbench.js for
 * load order: recipes.js is manifest index 30, craft-apply.js 31 and
 * workbench.js 33, and both of the later two need this. It also belongs beside
 * GB_ARMOUR_FORMS, the module's other "what does dnd5e actually call this"
 * table. A Vicious weapon's name reads it too.
 *
 * Every value is the shipped name, checked against the packs in
 * tests/recipes.test.mjs rather than written from memory.
 */
const GB_CRAFT_MUNDANE_NAMES = Object.freeze({
  leather: "Leather Armor",
  hide: "Hide Armor",
  studded: "Studded Leather Armor",
  scalemail: "Scale Mail",
  breastplate: "Breastplate",
  shield: "Shield",
  dagger: "Dagger",
  handaxe: "Handaxe",
  spear: "Spear",
  greatclub: "Greatclub"
});

/**
 * The readable name for whatever a target names.
 *
 * A consumable target already carries the shipped name, and so does every
 * signature form, so those pass straight through.
 *
 * @param {object|null} target  as gbRecipeTarget returns
 * @returns {string}
 */
function gbMundaneName(target) {
  if (target?.name) return String(target.name);

  const key = String(target?.baseItem ?? "").trim();
  if (!key) return "";
  // A GM's journal may name any base item the system has, so this table cannot
  // be exhaustive and is not trying to be. Capitalising the id reads as a name
  // for the great majority ("longsword" is "Longsword") and is never worse
  // than showing the id raw. The nine above are the ones the built-in twelve
  // reach, where a guess would have been wrong for three of them.
  return GB_CRAFT_MUNDANE_NAMES[key] ?? `${key[0].toUpperCase()}${key.slice(1)}`;
}

/** The dials this file adds, over and above the upgrade ladders it reuses. */
const GB_CRAFT_DEFAULTS = {
  // The party brings the materials and the shop brings the labour, so the
  // shop charges a share of the finished thing rather than the whole. The
  // upgrade fee model cannot be reused here: it is computed from the rarity
  // transition of an item that already exists, and a craft has no such item.
  craftFeeShare: 0.5,

  // Working by your own hand still costs the materials a recipe's parts do
  // not cover (thread, rivets, oils): half of what the thing is worth, the
  // Player's Handbook's rule. A world setting; 0 makes it free.
  selfMaterialsShare: 0.5,

  // How many parts every recipe asks for, as a multiple of its own count: the
  // GM's parts-per-recipe slider. Applied on the Workbench, so the journal's
  // lines are never rewritten.
  recipePartsScale: 1,

  // What a rare craft is worth, as a multiple of dnd5e's rarity prices: the
  // GM's "Rare crafts: price scale". A legendary amulet at 200,000 gp is out of
  // most parties' reach by hand.
  rarePriceScale: 1,

  // Doing it yourself is free and slow. Two is enough to make a workshop worth
  // walking to without making downtime pointless.
  selfDaysFactor: 2,

  // The upgrade ladders are the real source and every caller passes them.
  // These exist so the function is total: Math.max propagates NaN rather
  // than falling back, so a config missing a rung returned NaN days and a
  // NaN DC rather than a sane floor.
  daysUncommon: 5, daysRare: 25, daysVeryRare: 63, daysLegendary: 125,
  dcUncommon: 13, dcRare: 17, dcVeryRare: 20, dcLegendary: 23
};

/** How many components a craft of each rarity needs besides its parts (the owner's ruling, 2026-10-04). */
const GB_CRAFT_COMPONENTS = Object.freeze({ rare: 1, veryrare: 2, legendary: 3 });

/** A craft's component count, by its item's rarity: none below rare. Pure. */
function gbCraftComponentCount(rarity) {
  return GB_CRAFT_COMPONENTS[String(rarity ?? "").toLowerCase().replace(/[\s_-]+/g, "")] ?? 0;
}

/**
 * The plain item a craft's result is a magic version of, as dnd5e's base item
 * id: an armour of resistance's armour, a vicious weapon's weapon. A found or
 * book item's own base is read from its item (gbCraftBaseOf). "" for none.
 * Pure.
 */
function gbCraftBaseItem(recipe, tier) {
  if (tier !== "signature") return "";
  if (recipe?.output === "armour") return String(GB_ARMOUR_FORMS[recipe.form]?.mundane ?? "");
  if (recipe?.output === "weapon") return String(recipe.baseItem ?? "");
  return "";
}

/**
 * Whether the work itself is a check (the owner's ruling, 2026-10-04): rare
 * and above, by your own hand. At a shop the shop bears the risk. With
 * crafting time off (v0.118.0) every craft by hand is a check, commons too:
 * the check is what makes it. Pure.
 */
function gbCraftMustRoll(rarity, venue, { clock = true } = {}) {
  if (venue !== "self") return false;
  return !clock || !!GB_CRAFT_RUNGS[String(rarity ?? "").toLowerCase().replace(/[\s_-]+/g, "")];
}

/**
 * What the work's roll did: met the DC, the job goes as quoted; missed, it
 * takes half again as long; a natural 1, whatever the total, ruins the key
 * part and nothing is made. Pure.
 *
 * @param {{total: number, fumble: boolean, dc: number, days: number}} args
 * @returns {{outcome: "ok"|"slow"|"ruined", days: number}}
 */
function gbCraftWorkOutcome({ total, fumble = false, dc, days }) {
  const d = Math.max(1, Number(days) || 1);
  if (fumble) return { outcome: "ruined", days: d };
  if ((Number(total) || 0) < (Number(dc) || 0)) return { outcome: "slow", days: Math.ceil(d * 1.5) };
  return { outcome: "ok", days: d };
}

/** dnd5e's rarity key onto the ladder's rung names; common and uncommon sit on its floor. */
const GB_CRAFT_RUNGS = Object.freeze({ rare: "Rare", veryrare: "VeryRare", legendary: "Legendary" });

/**
 * What rarity a craft's item is: its own, else its recipe's, else what an
 * elemental form is (a resistance potion uncommon, an armour of resistance or
 * a vicious weapon rare). Pure.
 */
/**
 * A potion's days at a shop, by its rarity: never a week, by hand (twice
 * these) as well. The owner's ruling, 2026-10-04: "potions should be shorter,
 * less than a week". The rung, and a recipe's own extra days, do not apply.
 */
const GB_POTION_DAYS = Object.freeze({ common: 1, uncommon: 1, rare: 2, veryrare: 3, legendary: 3 });

/**
 * Whether a craft makes a potion, which takes days of its own
 * (GB_POTION_DAYS) rather than the ladder's. A giant's blood makes
 * one; a rare part's draught, oil or nucleus is one (dnd5e files an oil as a
 * potion, rare-items.js); anything else by its name: a potion, an oil of, an
 * elixir or a philter. Plain lamp oil and antitoxin are not.
 *
 * @param {object} recipe
 * @param {object} target  gbRecipeTarget's
 * @returns {boolean}
 */
function gbIsPotionTarget(recipe, target) {
  if (recipe?.output === "giant-potion") return true;
  if (target?.built) return (typeof GB_RARE_ITEM_KINDS === "object" ? GB_RARE_ITEM_KINDS[target.built]?.sub : "") === "potion";
  return /^(potion|oil of|elixir|philter)\b/i.test(String(target?.name ?? "").trim());
}

function gbTargetRarity(recipe, target, tier) {
  const own = String(target?.rarity || recipe?.rarity || "");
  if (own) return own;
  if (tier !== "signature") return "";
  return recipe?.output === "armour" || recipe?.output === "weapon" ? "rare" : "uncommon";
}

/**
 * Whether a bag holds enough for one unit of a recipe.
 *
 * Quantities are summed rather than items counted. Four hides held as two
 * stacks of two is four hides, and a check that counted rows would refuse a
 * player who had exactly what was asked for.
 *
 * @param {Array<{name: string, qty: number}>} held
 * @param {object} recipe
 * @returns {{enough: boolean, have: number, need: number}}
 */
function gbHeldEnough(held, recipe) {
  const need = Math.max(1, Number(recipe?.count) || 1);
  const have = (held ?? []).reduce((sum, h) => sum + (Math.max(0, Number(h?.qty)) || 0), 0);
  return { enough: have >= need, have, need };
}

/**
 * What a job costs, how long it takes, and how hard it is.
 *
 * Days and DC read the upgrade config's own ladders rather than a parallel set
 * of dials, so a GM retuning difficulty retunes one place. The config has no
 * daysCommon or dcCommon, so uncommon is the floor and mundane work sits on
 * it rather than inventing a rung below.
 *
 * @param {object} recipe
 * @param {object} args
 * @param {string} args.tier            "mundane" or "signature"
 * @param {string} args.venue           "shop" or "self"
 * @param {number} args.outputPriceGp   what the finished item is worth
 * @param {string} [args.rarity]        the finished item's (gbTargetRarity): its rung is the floor
 * @param {boolean} [args.potion]       a potion (gbIsPotionTarget): its own days (GB_POTION_DAYS)
 * @param {object} [config]
 * @returns {{feeGp: number, days: number, dc: number}}
 */
function gbCraftCost(recipe, { tier, venue, outputPriceGp = 0, rarity = "", potion = false } = {}, config) {
  const c = { ...GB_CRAFT_DEFAULTS, ...(config ?? {}) };
  const r = String(rarity ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  // A signature craft starts from the rare rung, unless its item is known to
  // be less: an elemental potion is uncommon, and an uncommon job.
  const grand = tier === "signature" && r !== "uncommon" && r !== "common";
  // Never below the item's own rarity on the ladder: a rare thing is a rare
  // job however its recipe was written (the owner's ruling, 2026-10-04).
  const rung = GB_CRAFT_RUNGS[r];
  const floor = (key) => (rung ? Number(c[`${key}${rung}`]) || 0 : 0);

  const full = Math.max(1, floor("days"), Math.round(
    (grand ? Number(c.daysRare) : Number(c.daysUncommon)) + (Number(recipe?.daysOffset) || 0)));
  // A potion, its own days: a very rare one 3 at a shop, not 63.
  const days = potion ? (GB_POTION_DAYS[r] ?? 1) : full;
  const dc = Math.max(1, floor("dc"), Math.round(
    (grand ? Number(c.dcRare) : Number(c.dcUncommon)) + (Number(recipe?.dcOffset) || 0)));

  const self = venue === "self";
  const worth = Math.max(0, Number(outputPriceGp) || 0);
  return {
    // A shop's fee is whole gold, as it always was; materials are to the
    // copper, so half of a 15 gp item is 7.5 and not 8.
    feeGp: self ? Math.round(worth * Math.max(0, Number(c.selfMaterialsShare) || 0) * 100) / 100
                : Math.round(worth * Number(c.craftFeeShare)),
    days: self ? Math.max(1, Math.round(days * Number(c.selfDaysFactor))) : days,
    dc
  };
}

/**
 * The whole job, as a plain object that outlives the shop.
 *
 * Everything needed to finish it is in here, because it has to survive the
 * merchant being deleted, the character being rebuilt and a rollback. This is
 * the same reason gbCommissionRecord carries a snapshot.
 *
 * @param {object} args
 * @param {object} [config]
 * @returns {object}
 */
function gbCraftPlan({ recipe, tier, element = "", venue = "shop", parts = [], creature = "", outputPriceGp = 0,
                       extra = {}, extraParts = [] } = {}, config) {
  // A rare craft's target needs its creature (extra); its common parts ride
  // after the rare one (extraParts).
  const target = gbRecipeTarget(recipe, tier, element, { priceScale: config?.rarePriceScale, ...extra });
  const cost = gbCraftCost(recipe, { tier, venue, outputPriceGp, rarity: gbTargetRarity(recipe, target, tier),
    potion: gbIsPotionTarget(recipe, target) }, config);
  return {
    recipeId: String(recipe?.id ?? ""),
    output: String(recipe?.output ?? ""),
    tier: String(tier ?? "mundane"),
    element: String(element ?? ""),
    venue: venue === "self" ? "self" : "shop",
    creature: String(creature ?? ""),
    target: target ?? null,
    // The signature rides along when there is one. gbConsumeMaterials matches
    // by name alone, and two stacks can share a name: without this, a job
    // planned against a storm giant's hide could be paid for with a hill
    // giant's.
    parts: [...(parts ?? []), ...(extraParts ?? [])].map(p => ({
      // Number.isFinite rather than `|| 1`: an explicit qty of 0 is falsy and
      // was silently becoming 1, quietly consuming a part nobody asked for.
      name: String(p?.name ?? ""), qty: Number.isFinite(Number(p?.qty)) ? Number(p.qty) : 1,
      ...(p?.creature ? { creature: String(p.creature) } : {}),
      ...(p?.harvest ? { harvest: { tier: String(p.harvest.tier ?? ""),
                                    elements: [...(p.harvest.elements ?? [])].map(e => String(e)) } } : {})
    })),
    tools: String(recipe?.tools ?? ""),
    ...cost
  };
}

Object.assign(globalThis, {
  GB_CRAFT_COMPONENTS, GB_CRAFT_RUNGS, GB_POTION_DAYS, GB_RECIPES, GB_FEATURE_RECIPES, GB_MATERIAL_RECIPES,
  GB_FEATURE_PART_COUNTS, GB_ARMOUR_FORMS, GB_PACK_MUNDANE, GB_PACK_MAGIC, GB_CRAFT_MUNDANE_NAMES,
  GB_DND5E_TOOL_IDS, GB_RARE_FORMS, GB_RARE_RECIPES, GB_RARE_COMMON_COUNTS, GB_RARE_PRICES, GB_GIANT_POTIONS,
  GB_CRAFT_DEFAULTS
});

(globalThis.GB_RAN ??= new Set()).add("scripts/recipes.js");
