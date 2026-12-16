/**
 * grand-bazaar | workshop.js
 *
 * Make your own (0.138.0): what the workshop says to an LLM and how it reads
 * what comes back. The owner, 2026-10-21, asked for it to work with any LLM
 * and name none. So the prompts name no product; a GM copies them into
 * whichever LLM they use, says what they want, and pastes the answer back.
 * Nothing here talks to anything.
 *
 * Pure. No Foundry globals at load time; the theme check calls the theme
 * editor's own validator when it is there. The window is in workshop-ui.js.
 */

/** The item types a shop may stock (themes.js GB_MUNDANE_TYPES). */
const GB_WORKSHOP_ITEM_TYPES = Object.freeze(["weapon", "equipment", "consumable", "tool", "loot", "container"]);

/** The rarity curves a theme may name (themes.js GB_RARITY_CURVES). */
const GB_WORKSHOP_CURVES = Object.freeze(["mundane", "martial", "arcane", "treasure"]);

/**
 * SW5E's kinds within each item type, as sw5e-module files its items (the
 * keys a theme's `subtypes` takes, lowercased).
 */
const GB_WORKSHOP_SW5E_KINDS = Object.freeze({
  weapon: ["simplebl", "martialbl", "exoticbl", "simplevw", "martialvw", "exoticvw", "simplelw", "martiallw", "exoticlw"],
  equipment: ["light", "medium", "heavy", "shield", "clothing", "trinket", "wristpad", "focusgenerator"],
  consumable: ["ammo", "explosive", "medical", "substance", "poison", "technology", "food", "barrier"],
  loot: ["blaster", "vibroweapon", "lightweapon", "armor", "clothing", "wristpad", "focusgenerator", "augment",
    "cybernetic", "droidcustomization", "gear"],
  tool: ["kit", "art", "music", "game"]
});

/**
 * The prompt for a shop theme: the format the Bazaar reads, this world's game,
 * and what the GM wants. For any LLM.
 *
 * @param {{sw5e?: boolean, rules?: string, want?: string}} args
 * @returns {string}
 */
function gbWorkshopThemePrompt({ sw5e = false, rules = "2024", want = "" } = {}) {
  const game = sw5e ? "SW5E (Star Wars 5e, on the dnd5e system)" : `D&D 5e (the dnd5e system, ${rules} rules)`;
  const packs = sw5e ? "the SW5E compendiums (the sw5e-module item packs)" : `the dnd5e ${rules} item compendiums`;
  const money = sw5e ? "credits" : "gold pieces";
  const lines = [
    `You are helping a game master add a kind of shop to Angel's Emporium, a Foundry VTT module for ${game}.`,
    "Answer with ONE shop theme as JSON and nothing else: no words before or after it.",
    "",
    "The theme's fields:",
    "- \"id\": short, lowercase, words joined with dashes (\"bone-carver\").",
    "- \"label\": the kind of shop as players see it (\"Bone carver\").",
    `- "itemTypes": the kinds of item it sells, any of: ${GB_WORKSHOP_ITEM_TYPES.join(", ")}.`,
    "- \"keywords\": {\"boost\": {\"word\": 1 to 5, ...}, \"block\": [\"word\", ...]}. Words are read from item names: a boosted word makes an item likelier on the shelf, a blocked word keeps it off.",
    "- \"trades\": {\"weapon\": 1.4, ...}: how keen it is to buy each item type from players (1 is ordinary, higher pays better).",
    `- "rarityCurve": how magical its stock runs: "${GB_WORKSHOP_CURVES.slice(0, -1).join("\", \"")}" or "${GB_WORKSHOP_CURVES.at(-1)}".`,
    `- "priceBand": {"minGp": the cheapest thing it bothers with, "maxGp": the dearest, or null for no limit}, in ${money}.`,
    `- "signature": items it always has, by their exact name in ${packs}: [{"name": "...", "qty": 2}].`,
    "- \"buyMod\": its prices against the list price (1 is list, 1.2 dearer). \"sellMod\": what it pays for things players sell, as a share of list (0.5 is usual).",
    "- \"naming\": {\"patterns\": [\"{proprietor}'s Arrows\", \"The {signage} Quiver\", \"{locale} Fletchery\"], \"descriptions\": [\"A sentence or two a player reads on arrival.\"]}. Patterns may use {proprietor}, {signage}, {locale} and {trade}.",
    "- \"genericMagic\": true if it sells any magic item, not only ones its keywords name (a magic shop); leave it out otherwise.",
    "- \"launders\": true if it buys stolen goods (a fence, a black market); leave it out otherwise."
  ];
  if (!sw5e) {
    lines.push(
      "- \"scrolls\": true if it sells spell scrolls; leave it out otherwise.",
      "- \"commissions\": true if it makes weapons and armour better to order (a smith, an armourer); leave it out otherwise."
    );
  }
  if (sw5e) {
    lines.push(
      "- \"subtypes\": the kinds within each item type it sells, each with how much it favours them (0 sells it without favour, up to 5): {\"weapon\": {\"martialbl\": 3}}. An item type left out sells all its kinds. The kinds:",
      ...Object.entries(GB_WORKSHOP_SW5E_KINDS).map(([type, kinds]) => `  ${type}: ${kinds.join(", ")}`),
      "  Use \"\" for the items of a type that have no kind (many consumables and tools): {\"consumable\": {\"medical\": 3, \"\": 0}}.",
      "Prices are in credits; SW5E gear costs far more than D&D's (a blaster rifle is 525 credits)."
    );
  }
  lines.push("", `What I want: ${String(want ?? "").trim()}`);
  return lines.join("\n");
}

/**
 * The prompt for a recipes file: the whole grammar the import reads, the parts
 * and tools this world knows, and an example. For any LLM.
 *
 * @param {{rules?: string, want?: string, parts?: string[], tools?: string[]}} args
 * @returns {string}
 */
function gbWorkshopRecipesPrompt({ rules = "2024", want = "", parts = [], tools = [] } = {}) {
  return [
    `You are helping a game master add crafting recipes to Angel's Emporium, a Foundry VTT module for D&D 5e (the dnd5e system, ${rules} rules).`,
    "Answer with a recipes file and nothing else: plain text, no words before or after it.",
    "",
    "A recipes file has three kinds of entry. A line starting with # is a note. A blank line ends an item.",
    "",
    "part: says a creature yields one of the part names below when it is harvested:",
    "  part: Creature: Part, price gp, DC n",
    "  part: Basilisk: Eye, 40 gp, DC 15",
    "  A recipe then names the part alone (Eye), and from Basilisk holds it to that creature's.",
    "",
    "item: opens an item, made of the lines under it up to a blank line:",
    "  kind: weapon, armour, wondrous, ring, potion or consumable",
    "  base: a weapon's or armour's dnd5e base item (greataxe, breastplate); weapons and armour only",
    "  rarity: common, uncommon, rare, very rare or legendary",
    "  attunement: yes or no",
    "  description: what a player reads, on one line",
    "  worn: what gear gives while equipped (and attuned, if it needs attunement)",
    "  when used: a potion or consumable: a duration (1 minute, 10 minutes, 1 hour or 8 hours), then what it gives for that long",
    "  charges: a number, back at dawn",
    "Effects are separated by semicolons: resist fire; immune poison; advantage str checks; advantage dex saves; +1 attack; +1 damage; +2 melee damage; +1 ac; extra 1d6 fire damage (a weapon's hits only); temp hp 2d6 or heal 2d4+2 (when used only); speed +10; darkvision 60. Anything else belongs in the description.",
    "On a weapon, +N attack and +N damage are its magic bonus and must be the same number.",
    "Item names are one line, with no commas.",
    "",
    "recipe: makes an item from parts:",
    "  recipe: id: Part, Part xN -> item Item Name, tool, worth N, from Creature",
    "  id is short, lowercase, words joined with dashes. The parts are separated by commas, each one of the part names below; xN at the end is how many of each (1 when left out). The tool comes right after the item, and is one of the tool ids below. worth is the item's price in gp. from (optional) means only that creature's parts will do.",
    "",
    `The part names the module knows: ${(parts ?? []).join(", ")}.`,
    `The tool ids: ${(tools ?? []).join(", ")}.`,
    "",
    "An example file:",
    GB_WORKSHOP_RECIPES_EXAMPLE,
    "",
    `What I want: ${String(want ?? "").trim()}`
  ].join("\n");
}

/** A reason in the GM's language (0.139.1): the key itself where no language is loaded. */
function gbWorkshopSay(key, data = {}) {
  return typeof gbT === "function" ? gbT(key, data) : key;
}

/** An id as the theme editor keeps it: lowercase letters and digits joined with dashes, accents let go. */
function gbWorkshopSlug(value) {
  return String(value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * The theme in an LLM's answer: the outermost {...}, whatever words or code
 * fences are around it, a trailing comma forgiven. A reason in plain words
 * when there is none to read.
 *
 * @param {string} text
 * @returns {{theme?: object, reason?: string}}
 */
function gbReadThemeReply(text) {
  const s = String(text ?? "");
  if (s.indexOf("{") < 0) return { reason: gbWorkshopSay("Workshop.Reason.NoTheme") };
  // Each { in turn, matched to its own } (braces inside strings skipped): a
  // note after the JSON that mentions {proprietor}, a second theme, or words
  // with braces before it are let go. The first that reads as an object wins.
  let firstError = null;
  for (let at = s.indexOf("{"); at >= 0; at = s.indexOf("{", at + 1)) {
    const body = gbBalancedObject(s, at);
    if (!body) { firstError ??= gbWorkshopSay("Workshop.Reason.NeverCloses"); continue; }
    try {
      const theme = JSON.parse(body.replace(/,\s*([}\]])/g, "$1"));
      if (theme && typeof theme === "object" && !Array.isArray(theme) && Object.keys(theme).length) return { theme };
    } catch (err) {
      firstError ??= String(err?.message ?? err).replace(/\.$/, "");
    }
  }
  return { reason: gbWorkshopSay("Workshop.Reason.NotJson", { error: firstError ?? gbWorkshopSay("Workshop.Reason.NoObject") }) };
}

/**
 * The {...} that starts at `at`, to its own closing brace, braces inside
 * strings skipped; null when it never closes.
 * @param {string} s
 * @param {number} at
 * @returns {string|null}
 */
function gbBalancedObject(s, at) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = at; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === "\"") inString = false;
      continue;
    }
    if (c === "\"") inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return s.slice(at, i + 1);
  }
  return null;
}

/**
 * A recipes file out of an LLM's answer: the words before its first entry
 * ("Here is your file:") and after its last ("Let me know...") let go.
 * @param {string} text
 * @returns {string}
 */
function gbTrimRecipeReply(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const start = lines.findIndex(l => /^\s*(part|item|recipe)\s*:|^\s*#/i.test(l));
  if (start < 0) return String(text ?? "");
  const kept = /^\s*(part|item|recipe|kind|base|rarity|attunement|description|worn|when used|charges)\s*:|^\s*#|^\s*(```|~~~)/i;
  let end = lines.length - 1;
  while (end > start && !kept.test(lines[end])) end--;
  return lines.slice(start, end + 1).join("\n");
}

/**
 * The name an import of pasted recipes is filed under: for what it holds (its
 * first item, else its first recipe, else its first part), so a second set
 * never replaces the first, and the same set imported again replaces itself.
 * @param {string} prefix  "Workshop" or "Pasted"
 * @param {string} text
 * @returns {string}
 */
function gbRecipeImportName(prefix, text) {
  const s = String(text ?? "");
  const what = /^\s*item:\s*(.+)$/im.exec(s)?.[1]
    ?? /^\s*recipe:\s*([^:]+):/im.exec(s)?.[1]
    ?? /^\s*part:\s*(.+?),/im.exec(s)?.[1]
    ?? new Date().toISOString().slice(0, 16).replace("T", " ");
  const clean = String(what).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return `${prefix} ${clean}.txt`;
}

/**
 * What stands between a pasted theme and a shelf: the theme editor's own
 * checks, item types this module stocks, and an id that is a shipped theme's
 * (taken as `<id>-own`, never over it). Signature items are looked up in the
 * world's catalogue when there is one to look in.
 *
 * @param {object} theme
 * @param {{shippedIds?: string[], catalogNames?: Iterable<string>|null}} ctx
 * @returns {{problems: string[], warnings: string[], missing: string[], id: string}}
 */
function gbCheckWorkshopTheme(theme, { shippedIds = [], catalogNames = null } = {}) {
  // A signature written as a map or a word is a common shortcut; the
  // validator walks it as a list, so it is named here and kept from it.
  const signatureBad = !!theme && theme.signature !== undefined && !Array.isArray(theme.signature);
  // An id of no letters or digits takes the label's (its markup let go), and
  // the validator is shown that id; with neither, it is said once (0.139.1).
  let id = gbWorkshopSlug(theme?.id) || gbWorkshopSlug(String(theme?.label ?? "").replace(/<[^>]*>/g, " "));
  let problems = [];
  try {
    const shown = theme && typeof theme === "object" ? { ...theme, ...(id ? { id } : {}), ...(signatureBad ? { signature: [] } : {}) } : theme;
    problems = typeof gbValidateTheme === "function" ? [...gbValidateTheme(shown)] : [];
  } catch (err) {
    problems = [gbWorkshopSay("Workshop.Reason.Unreadable", { error: String(err?.message ?? err) })];
  }
  if (signatureBad) problems.push(gbWorkshopSay("Workshop.Reason.SignatureList"));
  const warnings = [];
  const strange = (Array.isArray(theme?.itemTypes) ? theme.itemTypes : []).filter(t => !GB_WORKSHOP_ITEM_TYPES.includes(t));
  if (strange.length) problems.push(gbWorkshopSay("Workshop.Reason.ItemTypes", { types: GB_WORKSHOP_ITEM_TYPES.join(", "), strange: strange.join(", ") }));
  if (!id && String(theme?.id ?? "").trim()) problems.push(gbWorkshopSay("Workshop.Reason.NoId"));
  if (id && shippedIds.includes(id)) {
    warnings.push(gbWorkshopSay("Workshop.Reason.Shipped", { id }));
    id = `${id}-own`;
  }
  const known = catalogNames ? new Set([...catalogNames].map(n => String(n).toLowerCase())) : null;
  const missing = known
    ? (Array.isArray(theme?.signature) ? theme.signature : []).flatMap(s => {
      const names = (Array.isArray(s?.name) ? s.name : [s?.name]).filter(Boolean);
      return names.length && !s.optional && !names.some(n => known.has(String(n).toLowerCase())) ? [String(names[0])] : [];
    })
    : [];
  return { problems, warnings, missing, id };
}

/**
 * The theme with these signature items marked optional: a shelf goes on
 * without them, and no warning is raised for each one missing.
 *
 * @param {object} theme
 * @param {string[]} names
 * @returns {object} a copy
 */
function gbMarkSignaturesOptional(theme, names) {
  const wanted = new Set((names ?? []).map(n => String(n).toLowerCase()));
  const copy = structuredClone(theme ?? {});
  for (const sig of copy.signature ?? []) {
    const own = (Array.isArray(sig?.name) ? sig.name : [sig?.name]).map(n => String(n ?? "").toLowerCase());
    if (own.some(n => wanted.has(n))) sig.optional = true;
  }
  return copy;
}

/** A recipes file as an LLM should answer: the example the recipes prompt shows. */
const GB_WORKSHOP_RECIPES_EXAMPLE = [
  "# Two things made from a wyvern, written for Angel's Emporium.",
  "part: Wyvern: Stinger, 50 gp, DC 14",
  "",
  "item: Wyvern-Sting Tonic",
  "kind: potion",
  "rarity: uncommon",
  "description: A bitter amber draught pressed from a wyvern's stinger. It numbs the tongue and the blood.",
  "when used: 1 hour; resist poison; advantage con saves",
  "",
  "item: Wyvern-Bone Spear",
  "kind: weapon",
  "base: spear",
  "rarity: rare",
  "description: A spear of pale wyvern bone, its head set with the stinger. Wounds it gives swell and burn.",
  "worn: +1 attack; +1 damage; extra 1d6 poison damage",
  "",
  "recipe: wyvern-sting-tonic: Stinger x1 -> item Wyvern-Sting Tonic, alchemist, worth 300, from Wyvern",
  "recipe: wyvern-bone-spear: Bone, Stinger -> item Wyvern-Bone Spear, smith, worth 2500, from Wyvern"
].join("\n");

// ── The tutorial's practice answer (0.139.0) ────────────────────────────
// The owner, 2026-10-21: the tutorial "doesnt use custom words to make it
// work". So it stands in for the LLM: from the GM's own words it writes the
// answer an LLM might have, in the same format, and the rest of the run
// checks, saves and shows that.

/** What the tutorial offers when nothing is typed, fitting the world's game. */
function gbWorkshopSuggestion(kind) {
  if (kind === "recipes") return "A cloak made from a displacer beast's hide.";
  const sw5e = typeof gbIsSw5e === "function" && gbIsSw5e();
  return sw5e ? "A blaster smith in the spaceport's lower levels: pistols, rifles and power cells, a little dear."
    : "A fletcher in a northern port: bows, arrows and quivers, a little dear.";
}

/** Words that say how a shop is, not what it sells: kept off its keywords. */
const GB_PRACTICE_NOISE = new Set(["dear", "cheap", "cheaper", "pricey", "expensive", "costly", "little", "bit", "fine",
  "good", "nice", "old", "new", "small", "big", "great", "lot", "lots", "also", "only", "mostly", "mainly", "very",
  "quite", "rather", "shady", "buys", "buy", "makes", "make", "made"]);

/**
 * The item types the things a GM names are filed under in dnd5e and SW5E
 * (arrows are consumable ammunition, a quiver a container), and the book's
 * word for one the books never use (a knife is a dagger).
 */
const GB_PRACTICE_KINDS = Object.freeze({
  weapon: ["knife", "dagger", "sword", "blade", "axe", "bow", "crossbow", "spear", "mace", "hammer", "club", "whip",
    "sling", "javelin", "halberd", "lance", "pike", "rapier", "scimitar", "trident", "flail", "maul", "glaive", "weapon",
    "blaster", "rifle", "pistol", "carbine", "vibroblade", "lightsaber", "saber"],
  consumable: ["arrow", "bolt", "ammunition", "potion", "poultice", "salve", "elixir", "tonic", "scroll", "poison", "oil",
    "ration", "food", "ale", "wine", "bomb", "grenade", "cell", "medpac", "stim", "ink"],
  equipment: ["armor", "armour", "plate", "mail", "shield", "cloak", "boot", "glove", "helm", "ring", "amulet", "necklace", "robe",
    "clothes", "clothing", "belt", "bracer", "circlet", "trinket", "charm", "talisman"],
  loot: ["trinket", "gem", "jewel", "carving", "curio", "figurine", "idol", "pelt", "ivory", "jewelry", "jewellery", "amulet"],
  tool: ["kit", "tool", "instrument", "lute", "drum", "flute"],
  container: ["quiver", "bag", "pouch", "chest", "backpack", "case", "barrel", "sack"]
});
const GB_PRACTICE_BOOK_WORDS = Object.freeze({ knife: "dagger", blade: "sword" });

/** The words compounds end on: a longbow is a bow, a warhammer a hammer (review, 0.139.0). */
const GB_PRACTICE_COMPOUNDS = new Set(["bow", "axe", "sword", "hammer", "spear", "blade", "mail", "plate", "shield", "helm",
  "boot", "glove", "bag", "pouch", "staff"]);

/** Words any shop is called by, which say nothing of which shop (review, 0.139.0: "shop" made every shop a magic shop). */
const GB_PRACTICE_GENERIC = new Set(["shop", "store", "stall", "market", "merchant", "trader", "dealer", "vendor",
  "seller", "emporium", "goods", "trade", "wares"]);

/**
 * The shop type the GM's words name, by a word of theirs that is one of its
 * own: its name or a thing it sells, a whole word ("jewels", "jeweller"), not
 * a common one ("shop", "market") or part of another ("black" in "blacksmith").
 */
function gbPracticeBase(words, shops) {
  if (typeof gbScoreThemes !== "function") return null;
  const lower = String(words).toLowerCase();
  const tokens = lower.split(/[^a-z']+/).filter(Boolean).map(t => t.replace(/'s?$/, ""));
  const real = (hit) => !GB_PRACTICE_GENERIC.has(hit) && (hit.includes(" ") ? lower.includes(hit)
    : tokens.some(t => t.startsWith(hit) && /^(?:s|es|er|ers|ler|lers|lery|ry)?$/.test(t.slice(hit.length))));
  return gbScoreThemes(words, shops).find(s => s.hits.some(real)) ?? null;
}

/**
 * Plurals no rule makes (0.139.1: "teeth" was no Tooth). The -ves words are
 * listed, not ruled: "nerves" and "olives" end the same way and are a nerve
 * and an olive.
 */
const GB_PRACTICE_IRREGULAR = Object.freeze({ teeth: "tooth", feet: "foot", geese: "goose", mice: "mouse", lice: "louse",
  hooves: "hoof", knives: "knife", wives: "wife", lives: "life", thieves: "thief", wolves: "wolf", calves: "calf",
  halves: "half", elves: "elf", shelves: "shelf", scarves: "scarf", wharves: "wharf", dwarves: "dwarf", leaves: "leaf",
  loaves: "loaf" });

/** One of a word: knives, amulets, supplies, boxes, teeth; glass and bonus stay. */
function gbPracticeSingular(word) {
  const w = String(word ?? "").toLowerCase();
  if (Object.hasOwn(GB_PRACTICE_IRREGULAR, w)) return GB_PRACTICE_IRREGULAR[w];
  if (w.length <= 3 || /(?:ss|us|is)$/.test(w)) return w;
  if (/ies$/.test(w)) return w.replace(/ies$/, "y");
  if (/(?:ch|sh|x|ss)es$/.test(w)) return w.replace(/es$/, "");
  return w.replace(/s$/, "");
}

/** The GM's words as a sentence: a capital first, a stop at the end. */
function gbPracticeSentence(want) {
  const s = String(want ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? "" : ".");
}

/** The words a name keeps small after its first ("Potion of Healing for the Road", found live 0.139.1). */
const GB_PRACTICE_SMALL_WORDS = new Set(["of", "the", "and", "a", "an", "for", "to", "in", "on", "at", "by", "with", "from", "or"]);

/** Each word with a capital, as a name is written ("Potion of Fire Resistance"). */
const gbPracticeTitle = (s) => String(s ?? "").split(/\s+/).filter(Boolean)
  .map((w, i) => i && GB_PRACTICE_SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1)).join(" ");

/** The kind of shop the words open with: "a bone carver in Skarholm: ..." is a bone carver. */
function gbPracticeShopLabel(want) {
  const head = (String(want ?? "").replace(/\s+/g, " ").trim()
    // A spaced dash ends it; a hyphen is part of a word ("half-elf", review 0.139.0).
    .split(/[:,;.!?(]|\s[\u2013\u2014-]\s|\s(?:in|at|on|by|near|of|from|with|who|that|which|selling|sells|where|for|and)\s/i)
    // The first piece with letters in it (0.139.1: ":cheap stuff" was named for nothing).
    .map(piece => piece.trim()).find(piece => /\p{L}/u.test(piece)) ?? "")
    .replace(/^(?:an?|the|some)\s+/i, "")
    .split(" ").slice(0, 4).join(" ");
  return head ? head[0].toUpperCase() + head.slice(1) : "";
}

/**
 * A shop theme as an LLM might answer, written from the GM's own words: the
 * shop type the words are most like as its base (the brief reader's guess,
 * else the starting theme), the words as what it looks for, the kind of shop
 * they open with as its name.
 *
 * @param {string} want
 * @param {{themes?: object[]}} [opts]  the world's shop types
 * @returns {string} JSON
 */
function gbPracticeThemeReply(want, { themes = null } = {}) {
  // Words with no letters say nothing: the suggestion stands in (0.139.1).
  const words = /\p{L}/u.test(String(want ?? "")) ? String(want).trim() : gbWorkshopSuggestion("theme");
  const shops = themes ?? (typeof gbThemesOfKind === "function" ? gbThemesOfKind(gbAllThemes({}), "shop") : []);
  const brief = typeof gbReadShopBrief === "function" ? gbReadShopBrief(words, shops) : null;
  const match = gbPracticeBase(words, shops);
  const seedId = typeof gbCustomThemeSeed === "function" ? gbCustomThemeSeed() : "general-store";
  const base = structuredClone(shops.find(t => t.id === match?.id) ?? shops.find(t => t.id === seedId) ?? shops[0] ?? {});
  const label = gbPracticeShopLabel(words) || String(base.label ?? "Shop");
  const id = gbWorkshopSlug(label) || "my-shop";

  // Clean words (0.139.1): no apostrophe left on ("smiths'"), and a plural kept
  // beside a singular that is no part of it ("supply" never matches "Supplies").
  const said = (brief?.boosts ?? []).map(w => String(w).replace(/['\u2019]s?$/, "").replace(/^['\u2019-]+|['\u2019-]+$/g, ""));
  const mine = [...new Set(said.flatMap(w => {
    const one = gbPracticeSingular(w);
    return w.toLowerCase().startsWith(one) ? [one] : [one, w.toLowerCase()];
  }).filter(w => w.length > 2 && !GB_PRACTICE_NOISE.has(w)))];
  const boost = {};
  // The shop type the words are most like tilts it a little; the GM's words
  // decide it. The starting theme, chosen for want of a match, does not tilt.
  if (match) for (const w of Object.keys(base.keywords?.boost ?? {})) boost[w] = 1;
  for (const w of mine) boost[w] = 4;
  for (const w of mine) if (Object.hasOwn(GB_PRACTICE_BOOK_WORDS, w)) boost[GB_PRACTICE_BOOK_WORDS[w]] ??= 4;
  // What it sells: the kinds of thing the GM named (found live: a bone carver
  // on the fence's kinds stocked a hammer and a sled), with the shop type's
  // own when the GM named that type ("a herbalist" keeps its kits), and in
  // SW5E loot beside weapons or gear, as SW5E files their enhanced kinds
  // (0.139.1: the base's every kind came along, a tailor's tools and drinks).
  const named = Object.keys(GB_PRACTICE_KINDS).filter(type => mine.some(w => GB_PRACTICE_KINDS[type]
    .some(k => w === k || (GB_PRACTICE_COMPOUNDS.has(k) && w.endsWith(k)))));
  const ownType = !!base.label && String(words).toLowerCase().includes(String(base.label).toLowerCase());
  const enhanced = !!base.subtypes && (base.itemTypes ?? []).includes("loot") && named.some(t => t === "weapon" || t === "equipment");
  const kept = ownType ? base.itemTypes ?? [] : enhanced ? ["loot"] : [];
  const itemTypes = named.length ? [...new Set([...named, ...kept])] : [...(base.itemTypes ?? ["loot"])];
  const block = (base.keywords?.block ?? []).filter(w => !mine.some(m => m === w || m.startsWith(w) || w.startsWith(m)));

  const title = gbPracticeTitle(label);
  const theme = {
    id, label,
    itemTypes,
    keywords: { boost, block },
    trades: base.trades ?? {},
    rarityCurve: base.rarityCurve ?? "mundane",
    priceBand: base.priceBand ?? { minGp: 0.1, maxGp: null },
    signature: [],
    buyMod: base.buyMod ?? 1, sellMod: base.sellMod ?? 0.5,
    naming: { patterns: [`{proprietor}'s ${title}`, `The {signage} ${title}`, `{locale} ${title}`], descriptions: [gbPracticeSentence(words)] },
    ...(base.subtypes ? { subtypes: base.subtypes } : {}),
    ...(base.genericMagic ? { genericMagic: true } : {}),
    ...(brief?.launders ? { launders: true } : {}),
    ...(base.scrolls ? { scrolls: true } : {}),
    ...(base.commissions ? { commissions: true } : {})
  };
  return JSON.stringify(theme, null, 2);
}

/** What a thing is by its name: the recipes file's kinds, and a weapon's or armour's base. */
const GB_PRACTICE_THINGS = Object.freeze([
  // Whole words of the thing, each made one (review, 0.139.0: "bowl" was a bow, "boiled leather" an oil).
  [/\b(?:potion|draught|tonic|elixir|philter|philtre|brew)\b/, { kind: "potion" }],
  [/\b(?:oil|salve|poultice|bomb|powder|ointment|incense|ink|dye|poison|venom|vial)\b/, { kind: "consumable" }],
  [/\b(?:ring|band)\b/, { kind: "ring" }],
  [/\bshield\b/, { kind: "armour", base: "shield" }],
  [/\bbreastplate\b/, { kind: "armour", base: "breastplate" }],
  [/\bplate\b/, { kind: "armour", base: "plate" }],
  [/\b(?:mail|chainmail|hauberk)\b/, { kind: "armour", base: "chainmail" }],
  [/\b(?:armou?r|jerkin|brigandine)\b/, { kind: "armour", base: "studded" }],
  ...[["greatsword"], ["greataxe"], ["longsword"], ["shortsword"], ["rapier"], ["scimitar"], ["battleaxe"], ["handaxe"],
    ["warhammer"], ["maul"], ["glaive"], ["halberd"], ["pike"], ["trident"], ["whip"], ["sickle"], ["flail"],
    ["morningstar"], ["javelin"], ["spear"], ["dagger"], ["mace"], ["club"], ["longbow"], ["shortbow"],
    ["crossbow", "lightcrossbow"], ["bow", "longbow"], ["knife", "dagger"], ["sword", "longsword"], ["axe", "battleaxe"],
    ["hammer", "warhammer"], ["staff", "quarterstaff"], ["lance"], ["sling"]]
    .map(([word, base]) => [new RegExp(`\\b${word}\\b`), { kind: "weapon", base: base ?? word }])
]);

/** The elements a recipe can resist or burn with, by the words a GM uses for them. */
const GB_PRACTICE_ELEMENTS = Object.freeze([
  [/\b(?:fire|flame|burn|red dragon|salamander|hell)/, "fire"], [/\b(?:cold|frost|ice|white dragon|winter)/, "cold"],
  [/\b(?:lightning|storm|shock|blue dragon)/, "lightning"], [/\b(?:acid|black dragon|ooze)/, "acid"],
  [/\b(?:poison|venom|green dragon|wyvern|spider)/, "poison"], [/\b(?:necrotic|death|grave|shadow|wraith|vampire)/, "necrotic"],
  [/\b(?:radiant|holy|sun|angel|celestial)/, "radiant"], [/\bthunder/, "thunder"], [/\b(?:psychic|mind)/, "psychic"]
]);

/** Words that end a creature's name: "a troll made into boots" is a troll; so does a comma. */
const GB_PRACTICE_CREATURE_ENDS = new Set(["made", "into", "carved", "cut", "brewed", "forged", "sewn", "crafted", "for",
  "to", "with", "that", "which", "and", "as", ",", ";", ":"]);

/** Words before a creature that are not its name: "a", "the", and "its heart" names none (review, 0.139.0). */
const GB_PRACTICE_NOT_CREATURE = new Set(["a", "an", "the", "some", "its", "their", "his", "her", "my", "your", "our"]);

/**
 * A recipes file as an LLM might answer, written from the GM's own words: a
 * part the module knows found in them (a creature's, when one is named), one
 * item of the kind they name, and the recipe that makes it.
 *
 * @param {string} want  "a cloak made from a displacer beast's hide"
 * @param {{parts?: string[], tools?: Iterable<string>}} [opts]
 * @returns {string}
 */
function gbPracticeRecipesReply(want, { parts = null } = {}) {
  const words = /\p{L}/u.test(String(want ?? "")) ? String(want).replace(/\s+/g, " ").trim() : gbWorkshopSuggestion("recipes");
  const lower = words.toLowerCase().replace(/[.!?]+$/, "");
  const known = parts ?? (typeof gbRecipeFileKnownParts === "function" ? gbRecipeFileKnownParts()
    : typeof gbHarvestPartNames === "function" ? gbHarvestPartNames() : ["Hide"]);
  // The part: the last of the words that is one the module knows (two words first: "ink sac").
  // Words, and the commas that end a creature's name ("a wolf, warm and grey").
  const tokens = (lower.match(/[a-z\u00c0-\u024f']+|[,;:]/g) ?? []).map(t => t.replace(/'s$/, ""));
  const byName = new Map(known.map(p => [p.toLowerCase(), p]));
  let part = null;
  let start = -1;
  let end = -1;
  for (let i = tokens.length - 1; i >= 0 && !part; i--) {
    const two = i > 0 ? byName.get(`${tokens[i - 1]} ${gbPracticeSingular(tokens[i])}`) : null;
    const one = byName.get(tokens[i]) ?? byName.get(gbPracticeSingular(tokens[i]));
    if (two || one) { part = two ?? one; start = two ? i - 1 : i; end = i; }
  }
  part ??= byName.get("hide") ?? known[0] ?? "Hide";
  // The creature: the words after the last "from" or "of" before the part (a
  // displacer beast's hide), else after the first one past it (the scales of a
  // red dragon made into a potion of fire resistance: not "Fire Resistance").
  const linked = (list, last) => {
    const j = last ? list.findLastIndex(t => t === "from" || t === "of") : list.findIndex(t => t === "from" || t === "of");
    const rest = j < 0 ? [] : list.slice(j + 1);
    const stop = rest.findIndex(t => GB_PRACTICE_CREATURE_ENDS.has(t));
    return (stop < 0 ? rest : rest.slice(0, stop)).filter(t => !GB_PRACTICE_NOT_CREATURE.has(t));
  };
  let kin = start >= 0 ? linked(tokens.slice(0, start), true) : [];
  if (!kin.length && start >= 0) kin = linked(tokens.slice(end + 1), false);
  const creature = kin.length && kin.length <= 4 ? gbPracticeTitle(kin.join(" ")) : "";
  // The thing: what the part is made "into", else the words before "made",
  // "from" or "of" its maker.
  const into = /\binto\s+(?:an?\s+|the\s+|some\s+|a pair of\s+)?([a-z][a-z ]*)$/.exec(lower)?.[1];
  const thing = (into ?? lower.split(/\s(?:made|carved|cut|brewed|forged|sewn|crafted|from|out of)\s/)[0])
    .replace(/^(?:an?|the|some|one)\s+/, "").trim() || "charm";
  const one = thing.split(/\s+/).map(gbPracticeSingular).join(" ");
  const [, what] = GB_PRACTICE_THINGS.find(([re]) => re.test(one)) ?? [null, { kind: "wondrous" }];
  const element = GB_PRACTICE_ELEMENTS.find(([re]) => re.test(lower))?.[1] ?? null;
  // "Potion of Fire Resistance" as written; one word is named for its maker:
  // "Displacer Beast Hide Cloak" (the part left out when the thing is it: "Giant Squid Ink").
  const ofPart = part.toLowerCase().split(" ").includes(thing);
  const name = (thing.split(" ").length > 1 ? gbPracticeTitle(thing)
    : gbPracticeTitle(`${creature} ${ofPart ? "" : part.toLowerCase()} ${thing}`)).replace(/,/g, "").trim();
  const id = gbWorkshopSlug(name) || "practice-item";

  const kind = what.kind;
  const effect = {
    potion: `when used: ${element ? `1 hour; resist ${element}` : "heal 2d4+2"}`,
    consumable: `when used: ${element ? `1 minute; resist ${element}` : "temp hp 2d6"}`,
    weapon: `worn: +1 attack; +1 damage${element ? `; extra 1d6 ${element} damage` : ""}`,
    armour: `worn: +1 ac${element ? `; resist ${element}` : ""}`,
    ring: `worn: ${element ? `resist ${element}` : "+1 ac"}`,
    wondrous: `worn: ${element ? `resist ${element}` : "advantage dex saves"}`
  }[kind];
  const tool = kind === "potion" || kind === "consumable" ? "alchemist"
    : kind === "ring" || /amulet|necklace|charm|talisman|circlet|crown|brooch/.test(thing) ? "jeweler"
      : kind === "weapon" && /bow/.test(what.base ?? "") ? "woodcarver"
        : kind === "weapon" || (kind === "armour" && what.base !== "studded") ? "smith" : "leatherworker";
  const worth = { potion: 150, consumable: 100, weapon: 500, armour: 600, ring: 400, wondrous: 400 }[kind];
  return [
    "# A practice answer, written by Angel's Emporium from your words, as an LLM would answer.",
    ...(creature ? [`part: ${creature}: ${part}, 25 gp, DC 13`, ""] : []),
    `item: ${name}`,
    `kind: ${kind}`,
    ...(what.base ? [`base: ${what.base}`] : []),
    "rarity: uncommon",
    `attunement: ${kind === "ring" || kind === "wondrous" ? "yes" : "no"}`,
    `description: ${gbPracticeSentence(words)}`,
    effect,
    "",
    `recipe: ${id}: ${part} x1 -> item ${name}, ${tool}, worth ${worth}${creature ? `, from ${creature}` : ""}`
  ].join("\n");
}

Object.assign(globalThis, { GB_WORKSHOP_ITEM_TYPES, GB_WORKSHOP_SW5E_KINDS, GB_WORKSHOP_RECIPES_EXAMPLE, gbWorkshopSuggestion, gbPracticeThemeReply, gbPracticeRecipesReply });

(globalThis.GB_RAN ??= new Set()).add("scripts/workshop.js");
