/**
 * recipe-finder.js
 *
 * Recipes read out of the items a world already has.
 *
 * A module like the Armorsmith's Handbook describes its armour in creature
 * terms ("forged of crushed white dragon scales", "made from the soft hide of a
 * panther"). Harvesting already yields scales and hides, and crafting already
 * turns parts into items, so all that was missing was the line between them.
 * This file reads that line out of an item's own words and proposes a recipe
 * whose result is a copy of that exact item. A GM reviews every proposal
 * before anything is written.
 *
 * Pure: plain item facts in, proposals and recipe lines out. The shell that
 * reads documents and writes journals is recipe-finder-ui.js.
 */

/**
 * The words a description uses for a part, mapped onto the part names
 * harvesting yields. Silk is Fibre because harvesting counts it as fibre
 * (GB_HARVEST_SILK). Leather and skin are Hide: nothing is tanned separately.
 */
const GB_FINDER_PART_WORDS = Object.freeze({
  scale: "Scale", scales: "Scale",
  hide: "Hide", hides: "Hide", skin: "Hide", skins: "Hide", leather: "Hide",
  pelt: "Pelt", pelts: "Pelt", fur: "Pelt", furs: "Pelt",
  bone: "Bone", bones: "Bone",
  horn: "Horn", horns: "Horn",
  tooth: "Tooth", teeth: "Tooth", fang: "Tooth", fangs: "Tooth",
  claw: "Claw", claws: "Claw", talon: "Claw", talons: "Claw",
  feather: "Feather", feathers: "Feather", plume: "Feather", plumes: "Feather",
  chitin: "Chitin", carapace: "Chitin", shell: "Chitin", shells: "Chitin",
  silk: "Fibre",
  venom: "Venom",
  blood: "Ichor", ichor: "Ichor",
  // Rare parts (harvest.js GB_HARVEST_RARE). Not "core" or "essence": prose
  // uses both too loosely ("a core of iron", "the essence of fire").
  heart: "Heart", hearts: "Heart", eye: "Eye", eyes: "Eye", brain: "Brain", brains: "Brain",
  heartwood: "Heartwood", nucleus: "Nucleus",
  tusk: "Tusk", tusks: "Tusk",
  // Parts from features (harvest.js GB_HARVEST_FEATURES), by a word of their
  // own only: a gland, a skin or an ichor would be read as another part.
  spellward: "Spellward Gland", gills: "Gills", gill: "Gills", pads: "Clinging Pads",
  tendon: "Spring Tendon", tendons: "Spring Tendon", flesh: "Regenerating Flesh", ectoplasm: "Ectoplasm",
  sinew: "Siege Sinew", sinews: "Siege Sinew", gel: "Pliant Gel", pinion: "Wind Pinion", pinions: "Wind Pinion",
  beak: "Beak", beaks: "Beak"
});

/** A word that is a creature joined to a part: sharkskin, goat-hide. */
const GB_FINDER_COMPOUND = /^([a-z]+?)-?(skin|hide|scales?|leather|fur)$/;

const GB_FINDER_VERBS = /\b(?:made|forged|crafted|created|fashioned|woven|tanned|built)\b/gi;

/**
 * Where an object phrase stops being the thing it is made of. "made of black
 * steel covering a layer of leather" is steel; the leather is under it.
 */
// What a thing resembles or looks like is not what it is made of: "fashioned
// from crystal and resembles a fancy eye mask" is crystal (read live).
const GB_FINDER_CUT = /\s(?:that|which|who|whom|to|over|covered|covering|treated|but|where|while|resembles|resembling|resemble|looks|looking|shaped|like)\b|;/i;

/** A part named only as trim: "a padded leather interior", "leather patches". */
const GB_FINDER_TRIM_AFTER = new Set(["interior", "lining", "backing", "padding", "patch", "patches", "strap", "straps", "trim", "trimming"]);
const GB_FINDER_TRIM_BEFORE = new Set(["padded"]);

/** Words a run of creature words never crosses. */
const GB_FINDER_BREAK = new Set(["of", "from", "with", "using", "and", "or", "the", "a", "an", "in", "on", "by", "for", "to", "its", "their", "his", "her"]);
const GB_FINDER_DETERMINERS = new Set(["a", "an", "the", "several", "many", "some", "various", "one", "any", "each", "every"]);

/**
 * Words that are never a creature, though a creature's name can end on one:
 * Curse of Strahd's giants are "Cloud Giant Smiling One" and the like, and "the
 * scales of one kind of dragon" read "one" as the creature.
 */
const GB_FINDER_NEVER_A_CREATURE = new Set(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "kind", "kinds", "sort", "sorts", "type", "types", "variety", "other", "another", "each", "every", "any", "some", "all",
  // A damage type describes a part, never names its creature: "psychic brain
  // matter" (read live, where a creature's name ended in "Psychic").
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant",
  "slashing", "thunder"]);

/** "one kind of dragon", "some sort of beast": the kind is what follows. */
const GB_FINDER_KIND_WORDS = new Set(["kind", "kinds", "sort", "sorts", "type", "types", "variety", "species"]);

/** Too general to hold a recipe to: "the hide of a creature from another plane". */
const GB_FINDER_GENERIC = new Set(["creature", "creatures", "beast", "beasts", "monster", "monsters", "animal", "animals", "thing", "things"]);

/** Which tool works which part, outside armour. The first part decides. */
const GB_FINDER_SOFT = new Set(["Hide", "Pelt", "Feather"]);
const GB_FINDER_HARD = new Set(["Scale", "Bone", "Chitin", "Horn", "Tooth", "Claw", "Tusk", "Beak", "Stinger"]);
const GB_FINDER_ALCHEMY = new Set(["Ichor", "Organ", "Venom", "Residue", "Mote", "Dust", "Bone Dust", "Heart", "Eye", "Brain", "Nucleus"]);
const GB_FINDER_ARMOUR = new Set(["light", "medium", "heavy", "shield", "natural"]);

/** Rarity onto crafting's ladder, as offsets from its uncommon floor (DC 13, 5 days). */
const GB_FINDER_GRADES = Object.freeze({
  "": [0, 0], common: [0, 0], uncommon: [0, 0], rare: [4, 20], veryrare: [7, 58], legendary: [10, 120]
});

/** One word of a phrase, with the punctuation and possessive taken off. */
function gbFinderWord(token) {
  return String(token ?? "").toLowerCase().replace(/[’‘]/g, "'")
    .replace(/^[^a-z]+|[^a-z]+$/g, "").replace(/'s$/, "");
}

/** The part a word names, and the creature fused onto it, if any. */
function gbFinderPartOf(word) {
  if (GB_FINDER_PART_WORDS[word]) return { part: GB_FINDER_PART_WORDS[word], prefix: "" };
  const m = word.match(GB_FINDER_COMPOUND);
  return m ? { part: GB_FINDER_PART_WORDS[m[2]], prefix: m[1] } : null;
}

const gbFinderTokens = (phrase) => String(phrase ?? "").split(/\s+/).filter(Boolean)
  .map(raw => ({ word: gbFinderWord(raw), comma: /[,;:]['"’”]?$/.test(raw) }));

/** The singular form of a word that a set holds, or null. */
function gbFinderSingular(word, set) {
  for (const w of [word, word.replace(/s$/, ""), word.replace(/es$/, ""),
                   word.replace(/ves$/, "f"), word.replace(/ves$/, "fe")]) {
    if (w && set.has(w)) return w;
  }
  return null;
}

/** Every word of every creature name, and the words names end on. Kept per vocabulary. */
const gbFinderVocabCache = new WeakMap();
function gbFinderVocab(creatureVocab) {
  const vocab = creatureVocab instanceof Set ? creatureVocab : new Set(creatureVocab ?? []);
  let hit = gbFinderVocabCache.get(vocab);
  if (hit) return hit;
  const known = new Set();
  const heads = new Set();
  for (const name of vocab) {
    const words = String(name).toLowerCase().split(/\s+/).map(gbFinderWord).filter(Boolean);
    for (const w of words) if (!GB_FINDER_BREAK.has(w)) known.add(w);
    // What a creature IS ends its kind, not its title: "Frost Giant of Evil
    // Water" is a giant, "Wolf (Black)" a wolf, "Bildrath Cantemir - Merchant"
    // a merchant. Read live: those made "water" and "black" creatures.
    const kind = String(name).toLowerCase().replace(/\([^)]*\)/g, " ").split(/\s+[-\u2013]\s+/).at(-1).split(/\s+of\s+/)[0];
    const head = kind.split(/\s+/).map(gbFinderWord).filter(Boolean).at(-1);
    if (head && !GB_FINDER_NEVER_A_CREATURE.has(head)) heads.add(head);
  }
  hit = { known, heads };
  if (creatureVocab instanceof Set) gbFinderVocabCache.set(vocab, hit);
  return hit;
}

/**
 * The creature a run of words names: the trailing words that each appear in
 * some known creature's name, ending on a word a name ends on. "crushed white
 * dragon" is "white dragon"; "white" alone is a colour.
 *
 * @param {string[]} words
 * @param {Set<string>} creatureVocab  known creature names, lowercase
 * @returns {string}
 */
function gbFinderCreature(words, creatureVocab) {
  const { known, heads } = gbFinderVocab(creatureVocab);
  const ws = (words ?? []).map(gbFinderWord).filter(Boolean);
  if (!ws.length) return "";
  const head = gbFinderSingular(ws.at(-1), heads);
  if (!head || GB_FINDER_GENERIC.has(head) || GB_FINDER_GENERIC.has(ws.at(-1))) return "";
  const run = [head];
  for (let i = ws.length - 2; i >= 0 && gbFinderSingular(ws[i], known); i--) run.unshift(ws[i]);
  return run.join(" ");
}

/**
 * The creature words around a part: the words just before it ("white dragon
 * scales"), or the words after an of/from ("the hide of a panther"). Words
 * after are taken forward, skipping a determiner and up to two words no
 * creature's name uses ("a great bear"), so the run ends where the creature
 * does ("a green dragon channels the mastery").
 */
function gbFinderAround(tokens, k, known) {
  const before = [];
  for (let j = k - 1; j >= 0; j--) {
    const t = tokens[j];
    if (GB_FINDER_BREAK.has(t.word) || t.comma) break;
    before.unshift(t.word);
  }
  if (tokens[k].comma) return { before, after: [] };

  let j = k + 1;
  if (["collected", "taken", "harvested", "gathered"].includes(tokens[j]?.word)) j++;
  if (!["of", "from"].includes(tokens[j]?.word)) return { before, after: [] };
  j++;
  while (GB_FINDER_DETERMINERS.has(tokens[j]?.word)) j++;
  // "one kind of dragon": past the kind, to the creature.
  if (GB_FINDER_KIND_WORDS.has(tokens[j]?.word) && tokens[j + 1]?.word === "of") {
    j += 2;
    while (GB_FINDER_DETERMINERS.has(tokens[j]?.word)) j++;
  }
  for (let skipped = 0; skipped < 2 && tokens[j] && !gbFinderSingular(tokens[j].word, known)
       && !GB_FINDER_BREAK.has(tokens[j].word) && !tokens[j].comma; skipped++) j++;
  const after = [];
  for (; tokens[j] && gbFinderSingular(tokens[j].word, known) && !GB_FINDER_BREAK.has(tokens[j].word); j++) {
    after.push(tokens[j].word);
    if (tokens[j].comma) break;
  }
  return { before, after };
}

/** The parts an object phrase names, in order, and the words around the first. */
function gbFinderRead(tokens, known) {
  const parts = [];
  let first = null;
  // A part from a feature named in two words ("frost pads") is read whole,
  // before its last word alone ("pads", Clinging Pads).
  // In the singular or the plural: "frost pad" is Frost Pads, "ink sacs" Ink Sac.
  const pairs = new Map();
  for (const f of typeof GB_HARVEST_FEATURES === "undefined" ? [] : GB_HARVEST_FEATURES) {
    const name = String(f.part).toLowerCase();
    if (!name.includes(" ")) continue;
    for (const form of [name, name.replace(/s$/, ""), `${name.replace(/s$/, "")}s`]) if (!pairs.has(form)) pairs.set(form, f.part);
  }
  tokens.forEach((t, k) => {
    const two = pairs.get(`${tokens[k - 1]?.word ?? ""} ${t.word}`);
    const hit = two ? { part: two, prefix: "" } : gbFinderPartOf(t.word);
    if (!hit) return;
    if (GB_FINDER_TRIM_AFTER.has(tokens[k + 1]?.word) || GB_FINDER_TRIM_BEFORE.has(tokens[k - 1]?.word)) return;
    if (!parts.includes(hit.part)) parts.push(hit.part);
    // A two-word part starts a word earlier: its first word is no creature.
    first ??= { k: two ? k - 1 : k, hit };
  });
  if (!first) return { parts, creatureWords: [], after: [] };
  if (first.hit.prefix) return { parts, creatureWords: [first.hit.prefix], after: [] };
  const { before, after } = gbFinderAround(tokens, first.k, known);
  return { parts, creatureWords: before, after };
}

/**
 * The made-of clause in a description.
 *
 * Per sentence, the first made/forged/crafted... verb with an of/from/with/
 * using within a few words decides it; its object runs to the first word that
 * puts something else on top ("covered", "covering", "over", "that"). A verb
 * whose preposition is far off belongs to something else ("forged by a fire
 * giant who hunted and killed a unicorn with silver blood").
 *
 * @param {string} text  plain text, tags already stripped
 * @returns {{sentence: string, parts: string[], creatureWords: string[], after: string[]}|null}
 *   null when no sentence has a made-of clause at all; empty parts when one
 *   does but it names nothing harvestable, which is still an answer: the item
 *   says what it is made of, so its name is not read instead
 */
function gbFinderClause(text, creatureVocab = new Set()) {
  const { known } = gbFinderVocab(creatureVocab);
  const clean = String(text ?? "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  let empty = null;
  for (const sentence of clean.split(/(?<=[.!?])\s+/)) {
    for (const verb of sentence.matchAll(GB_FINDER_VERBS)) {
      const rest = sentence.slice(verb.index + verb[0].length);
      const prep = rest.match(/^(.{0,45}?)\b(?:of|from|with|using)\b/i);
      if (!prep) continue;
      let object = rest.slice(prep[0].length);
      const cut = object.search(GB_FINDER_CUT);
      if (cut >= 0) object = object.slice(0, cut);
      const read = gbFinderRead(gbFinderTokens(object), known);
      // Shown from its subject ("This armor is made of..."), because a
      // description with no full stop after its stat line ("Armor (Plate),
      // Very Rare This armor...") runs the two into one sentence.
      const before = sentence.slice(0, verb.index);
      const subject = [...before.matchAll(/\b(?:This|These|It|They|Its|Their)\b/g)].at(-1);
      const start = subject ? subject.index : /^[A-Z]/.test(verb[0]) ? verb.index : 0;
      const found = { sentence: sentence.slice(start, start + 240).trim(), ...read };
      if (read.parts.length) return found;
      // A clause that names nothing harvestable overrules the item's name only
      // when it is said of the item itself ("this armor is actually made like
      // regular scale mail"), not of something else in the sentence ("attack
      // and damage rolls made with this magic weapon", on nearly every magic
      // weapon).
      if (/\b(?:is|are|was|were|been|be)\s+(?:\w+ly\s+)?$/i.test(before)) empty ??= found;
      break;
    }
  }
  return empty;
}

/**
 * A name that pairs a creature and a part: "Dragon Scale Mail".
 *
 * @param {string} name
 * @returns {{parts: string[], creatureWords: string[]}|null}
 */
function gbFinderNamePair(name) {
  const words = String(name ?? "").split(/\s+/).map(gbFinderWord).filter(Boolean);
  for (let k = 0; k < words.length; k++) {
    const hit = gbFinderPartOf(words[k]);
    if (hit) return { parts: [hit.part], creatureWords: hit.prefix ? [hit.prefix] : words.slice(0, k) };
  }
  return null;
}

/**
 * The tool that works it. Heavy armour is a smith's whatever went into it;
 * other armour by its part; anything else by its first part.
 *
 * @param {{type: string, subtype: string, parts: string[]}} item
 * @returns {string} one of GB_DND5E_TOOL_IDS
 */
function gbFinderTool({ type, subtype, parts } = {}) {
  const sub = String(subtype ?? "").toLowerCase();
  const list = parts ?? [];
  if (type === "weapon") return "smith";
  if (type === "consumable") return sub === "poison" ? "pois" : "alchemist";
  if (type === "equipment" && GB_FINDER_ARMOUR.has(sub)) {
    return sub === "heavy" || list.some(p => GB_FINDER_HARD.has(p)) ? "smith" : "leatherworker";
  }
  const first = list[0];
  if (GB_FINDER_SOFT.has(first)) return "leatherworker";
  if (first === "Fibre") return "weaver";
  if (first === "Sap") return "herb";
  if (GB_FINDER_ALCHEMY.has(first)) return "alchemist";
  return "smith";
}

/**
 * How hard and how long, from rarity, as offsets on crafting's own ladder:
 * the GM's tuned dcRare, daysVeryRare and the rest, measured from the
 * uncommon rung every craft already starts on. Without rules, the shipped
 * ladder (the same numbers).
 *
 * @param {string} rarity  dnd5e's key: "", common, uncommon, rare, veryRare, legendary
 * @param {object} [rules]  as gbCraftRules returns them
 * @returns {{dcOffset: number, daysOffset: number}}
 */
function gbFinderGrade(rarity, rules = null) {
  const key = String(rarity ?? "").toLowerCase();
  const [dcFallback, daysFallback] = GB_FINDER_GRADES[key] ?? [0, 0];
  const rung = GB_CRAFT_RUNGS[key];
  const num = (k) => Number(rules?.[k]);
  if (!rung || !rules || !Number.isFinite(num(`dc${rung}`)) || !Number.isFinite(num("dcUncommon"))) {
    return { dcOffset: dcFallback, daysOffset: daysFallback };
  }
  return {
    dcOffset: Math.max(0, num(`dc${rung}`) - num("dcUncommon")),
    daysOffset: Number.isFinite(num(`days${rung}`)) && Number.isFinite(num("daysUncommon"))
      ? Math.max(0, num(`days${rung}`) - num("daysUncommon")) : daysFallback
  };
}

/** How many parts each rarity asks, whatever the item costs. */
const GB_FINDER_COUNTS = Object.freeze({ uncommon: 4, rare: 6, veryrare: 9, legendary: 12 });

/**
 * How many parts. A magic item asks by its rarity: a price over a part's
 * price put every very rare and legendary item at the old ceiling of twelve,
 * so Dragon Scale Mail and a legendary cloak asked the same. An item with no
 * rarity (or a common one) still reads its price, what it is worth over what
 * one part fetches, from two to six (four for common, never more than an
 * uncommon item asks).
 *
 * @param {string} rarity  dnd5e's key: "", common, uncommon, rare, veryRare, legendary
 * @param {number} priceGp
 * @param {number} partGp
 * @returns {number}
 */
function gbFinderCount(rarity, priceGp, partGp) {
  const key = String(rarity ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (GB_FINDER_COUNTS[key]) return GB_FINDER_COUNTS[key];
  const most = key === "common" ? GB_FINDER_COUNTS.uncommon : 6;
  const part = Number(partGp);
  if (!(part > 0)) return 2;
  return Math.min(most, Math.max(2, Math.round((Number(priceGp) || 0) / part)));
}

/**
 * What a part fetches: the median of every harvest row that yields it.
 *
 * @param {Array<{part: string, gp: number}>} rows
 * @returns {Record<string, number>}
 */
function gbFinderPartPrices(rows) {
  const by = {};
  for (const r of rows ?? []) {
    const gp = Number(r?.gp);
    if (r?.part && gp > 0) (by[r.part] ??= []).push(gp);
  }
  const out = {};
  for (const [part, list] of Object.entries(by)) {
    const s = list.sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    out[part] = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  return out;
}

/**
 * A proposal's id, from its name; from its uuid's own id when the name has no
 * letter a recipe id can hold ("Щит" would otherwise be "found-", and every
 * such item one proposal).
 */
function gbFinderId(name, uuid = "") {
  const slug = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `found-${slug(name) || slug(String(uuid ?? "").split(".").at(-1)) || "item"}`;
}

/**
 * One item read as a recipe, or null.
 *
 * @param {{uuid: string, name: string, type: string, subtype: string, rarity: string,
 *          price: {value: number, denomination: string}, text: string, source: string,
 *          world: boolean}} item
 * @param {{partGp: Record<string, number>, creatureVocab: Set<string>}} opts
 * @returns {{id: string, uuid: string, name: string, source: string, world: boolean,
 *            parts: string[], count: number, creature: string, tools: string,
 *            dcOffset: number, daysOffset: number, rarity: string, worthGp: number, sentence: string}|null}
 */
/** What a rare part reads as with rare parts off: what it read as before them. */
const GB_FINDER_RARE_FALLBACK = Object.freeze({ Heart: "Organ", Eye: "Organ", Brain: "Organ", Nucleus: "Residue", Heartwood: "Sap" });

function gbFinderProposal(item, { partGp = {}, creatureVocab = new Set(), creatureTypes = new Map(), creatureCrs = new Map(),
                                  harvestRows = [], rules = null, rareParts = true } = {}) {
  const name = String(item?.name ?? "").trim();
  const text = String(item?.text ?? "");
  if (!name) return null;
  // Soul-fed is the Handbook's own mechanic, fed by souls rather than parts.
  if (/soul-?fed/i.test(`${name} ${text}`)) return null;
  if (String(item?.rarity ?? "").toLowerCase() === "artifact") return null;

  const unit = GB_DENOMINATION_IN_GP[item?.price?.denomination ?? "gp"] ?? 1;
  const worthGp = Math.round((Number(item?.price?.value) || 0) * unit * 100) / 100;
  if (!(worthGp > 0)) return null;

  let read = gbFinderClause(text, creatureVocab);
  let creature = "";
  if (read) {
    if (!read.parts.length) return null;
    creature = gbFinderCreature(read.creatureWords, creatureVocab)
      || gbFinderCreature(read.after, creatureVocab);
  } else {
    const pair = gbFinderNamePair(name);
    if (!pair) return null;
    creature = gbFinderCreature(pair.creatureWords, creatureVocab);
    // Rare parts switched off: a heart is an organ, and it is the organ the
    // creature is asked about.
    const named = rareParts === false ? pair.parts.map(p => GB_FINDER_RARE_FALLBACK[p] ?? p) : pair.parts;
    // A name alone is a weak reading. It counts only when a creature is in it
    // that can yield the part: "Assassin's Blood" is a poison and "Merchant's
    // Scale" weighs coins, and both were proposed, live.
    if (!creature || !gbFinderYieldable(named[0], creature, { creatureTypes, creatureCrs, harvestRows, rareParts })) return null;
    read = { ...pair, parts: named, sentence: name };
  }

  // A named creature is tied to the first part; the rest of the phrase is
  // whatever else went in, and a recipe for that creature's part is the one
  // the text describes.
  const taken = creature ? [read.parts[0]] : [...read.parts];
  // Rare parts switched off: a heart is an organ again, as before them.
  const parts = rareParts === false ? [...new Set(taken.map(p => GB_FINDER_RARE_FALLBACK[p] ?? p))] : taken;
  return {
    id: gbFinderId(name, item?.uuid),
    uuid: String(item?.uuid ?? ""),
    name,
    source: String(item?.source ?? ""),
    world: !!item?.world,
    parts,
    count: gbFinderCount(item?.rarity, worthGp, partGp[parts[0]]),
    creature,
    tools: gbFinderTool({ type: item?.type, subtype: item?.subtype, parts }),
    ...gbFinderGrade(item?.rarity, rules),
    // Kept on the line, for the DC a study of its parts asks.
    rarity: String(item?.rarity ?? ""),
    worthGp,
    sentence: read.sentence,
    // False when the recipe names a creature that, by everything the world
    // knows, never yields the part: an aboleth has no blood to harvest.
    yieldable: gbFinderYieldable(parts[0], creature, { creatureTypes, creatureCrs, harvestRows, rareParts }),
    // Why not, when not: said in the review window with the fix.
    yieldWhy: gbFinderYieldWhy(parts[0], creature, { creatureTypes, creatureCrs, harvestRows, rareParts })
  };
}

/**
 * Whether any creature by that name can yield that part, as far as the world
 * can tell without opening a statblock: its type's own parts, or a line in the
 * GM's harvest journal. Parts a statblock decides (teeth, claws, horns, venom,
 * a breath gland, silk) are never called impossible, and a creature the world
 * has no type for is given the benefit of the doubt.
 *
 * @param {string} part
 * @param {string} creature  as a proposal names it
 * @param {{creatureTypes?: Map<string, string>, harvestRows?: Array<{creature: string, part: string}>}} opts
 * @returns {boolean}
 */
function gbFinderYieldable(part, creature, opts = {}) {
  return gbFinderYieldWhy(part, creature, opts) === null;
}

/**
 * Why no creature by that name can yield that part, or null when one can (or
 * the world cannot tell): it never has one ("never"), or it is too weak for a
 * rare one ("weak", with its challenge and the challenge the part takes).
 *
 * @param {string} part
 * @param {string} creature
 * @param {object} opts  as gbFinderYieldable takes
 * @returns {{kind: "never"}|{kind: "weak", cr: number, minCr: number}|null}
 */
function gbFinderYieldWhy(part, creature, { creatureTypes = new Map(), creatureCrs = new Map(), harvestRows = [], rareParts = true } = {}) {
  if (!creature) return null;
  const fromStatblock = new Set([...GB_HARVEST_ANATOMY.map(r => r.part),
    GB_HARVEST_VENOM.part, GB_HARVEST_BREATH.part, GB_HARVEST_SILK.part]);
  if (fromStatblock.has(part)) return null;
  if ((harvestRows ?? []).some(r => r.part === part && gbCreatureMatches(r.creature, creature))) return null;
  const matches = [...(creatureTypes ?? new Map())].filter(([name]) => gbCreatureMatches(name, creature));
  if (!matches.length) return null;
  let weak = null;
  for (const [name, t] of matches) {
    const type = String(t).toLowerCase();
    if ((GB_HARVEST_BY_TYPE[type] ?? []).some(r => r.part === part)) return null;
    // A type's rare parts count too, from a creature tough enough to have one:
    // a dragon has a heart to take, an imp (challenge 1) has none.
    const rare = rareParts !== false && typeof GB_HARVEST_RARE !== "undefined"
      ? (GB_HARVEST_RARE[type] ?? []).find(r => r.part === part) : null;
    if (!rare) continue;
    const cr = creatureCrs?.get?.(name);
    if (cr === undefined || cr === null || Number(cr) >= rare.minCr) return null;
    if (!weak || Number(cr) > weak.cr) weak = { kind: "weak", cr: Number(cr), minCr: rare.minCr };
  }
  return weak ?? { kind: "never" };
}

/**
 * Every item read, one proposal per id, the world's copy kept over a pack's,
 * sorted by source then name.
 *
 * @param {Array} items  as gbFinderProposal takes
 * @param {object} opts
 * @returns {Array}
 */
function gbFinderProposals(items, opts) {
  const byId = new Map();
  for (const item of items ?? []) {
    const p = gbFinderProposal(item, opts);
    if (!p) continue;
    const held = byId.get(p.id);
    if (!held || (p.world && !held.world)) byId.set(p.id, p);
  }
  return [...byId.values()].sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name));
}

/**
 * Whether a harvested part's creature is the one a recipe asks for: every
 * word asked for is a word of the creature's name, so "white dragon" takes an
 * Adult White Dragon's scales and a Young one's, and "bear" takes a Polar
 * Bear's hide but not a Werebear's.
 *
 * @param {string} partCreature  as the part's harvest flag records it
 * @param {string} wanted        as the recipe's `from` names it
 * @returns {boolean}
 */
function gbCreatureMatches(partCreature, wanted) {
  const want = String(wanted ?? "").toLowerCase().split(/\s+/).map(gbFinderWord).filter(Boolean);
  if (!want.length) return true;
  // A creature is always itself. The head-word rule below reads a kind with
  // its age stripped, so a Red Dragon Wyrmling's head is "dragon" and never
  // matched the "wyrmling" it was asked by name.
  const same = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (same(partCreature) === same(wanted)) return true;
  const have = new Set(String(partCreature ?? "").toLowerCase().split(/\s+/).map(gbFinderWord).filter(Boolean));
  if (!want.every(w => have.has(w) || have.has(`${w}s`))) return false;
  // And it must be what the creature IS: "wolf" is in "Giant Wolf Spider",
  // whose pelts are a spider's.
  const kind = typeof gbCreatureKind === "function" ? gbCreatureKind(partCreature) : String(partCreature ?? "");
  const head = gbFinderWord(String(kind).split(/\s+/).at(-1));
  const last = want.at(-1);
  return head === last || head === `${last}s` || `${head}s` === last;
}

/**
 * A proposal as one line of the recipe journal, the shape gbParseRecipeJournal
 * reads back. A comma in the item's name would split the line's fields, so it
 * is dropped; the crafted item keeps its own name regardless, because
 * gbApplyCraft copies the source item.
 *
 * @param {object} p  as gbFinderProposal returns
 * @returns {string}
 */
function gbRecipeLine(p) {
  const name = String(p?.name ?? "").replace(/\s*,\s*/g, " ").replace(/->/g, "-").trim();
  const fields = [`item ${p.uuid} ${name}`, p.tools];
  if (Number(p.dcOffset)) fields.push(`dc ${p.dcOffset > 0 ? "+" : ""}${p.dcOffset}`);
  if (Number(p.daysOffset)) fields.push(`days ${p.daysOffset > 0 ? "+" : ""}${p.daysOffset}`);
  if (Number(p.worthGp) > 0) fields.push(`worth ${p.worthGp}`);
  if (p.rarity) fields.push(`rarity ${p.rarity}`);
  if (p.creature) fields.push(`from ${p.creature}`);
  return `${p.id}: ${(p.parts ?? []).join(", ")} x${p.count} -> ${fields.join(", ")}`;
}

/**
 * Every line a journal holds, as plain text, for the readers that take one
 * line at a time (recipes, harvest). Tags become line breaks and entities read
 * as what they say: a GM typing in Foundry's editor gets &nbsp; between words,
 * and a written "->" is stored as "-&gt;".
 *
 * A page flagged `guide` is left out. The starter journals open with one,
 * explaining the format with examples, and an example read as a real line
 * would be a recipe nobody wrote.
 *
 * @param {{pages: Iterable<{flags?: object, text?: {content?: string}}>}} entry
 * @returns {string}
 */
function gbJournalText(entry) {
  const named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
  return [...(entry?.pages ?? [])]
    .filter(p => !p?.flags?.["grand-bazaar"]?.guide)
    .map(p => String(p?.text?.content ?? "")
      .replace(/<[^>]+>/g, "\n")
      .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
      // Foundry's own escaping writes an apostrophe as &#x27;.
      .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m))
    .join("\n");
}

/**
 * The recipe lines not already in a journal, nor repeated in the list: a line
 * whose id is there already is skipped, so pressing Add twice adds once.
 *
 * @param {string} existingText  as gbJournalText reads the journal
 * @param {string[]} lines
 * @returns {string[]}
 */
function gbNewRecipeLines(existingText, lines) {
  const idOf = (line) => String(line).includes("->") ? String(line).slice(0, String(line).indexOf(":")).trim() : "";
  const seen = new Set(String(existingText ?? "").split(/\r?\n/).map(idOf).filter(Boolean));
  const fresh = [];
  for (const line of lines ?? []) {
    const id = idOf(line);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    fresh.push(line);
  }
  return fresh;
}

/** The page every starter recipe journal opens with. Never read as recipes. */
function gbStarterRecipesHtml() {
  return `<h2>How recipes work</h2>
<p>Each line on this journal's other pages is one recipe. The Workbench, on a character sheet or at a shop, offers a recipe to anyone carrying enough of its parts. This page is a guide and is never read as recipes.</p>
<p>A recipe line reads</p>
<pre>id: Part, Part xN -&gt; kind target, tool, dc +N, days +N, worth N, from creature</pre>
<ul>
<li><strong>id</strong> is any name without spaces. A line using a built-in recipe's id replaces that recipe.</li>
<li><strong>Parts</strong> are harvested parts (Hide, Pelt, Scale, Feather, Bone and so on), any one of which will do, then how many with x4.</li>
<li><strong>kind and target</strong> is armour and a form (leather, hide, studded, scalemail, breastplate, shield), weapon and a base item (dagger, spear), consumable and an item's name (Potion of Healing), or item, a uuid and the item's name. An item recipe makes a copy of that exact item, with everything it does.</li>
<li><strong>tool</strong> is what a character needs to make it themselves: leatherworker, smith, alchemist, weaver, woodcarver, herb, pois.</li>
<li><strong>dc +N and days +N</strong> are optional, and make it harder or slower than crafting's usual DC 13 and 5 days.</li>
<li><strong>worth N</strong> is the item's value in gp. A workshop charges half of it, and nothing without it, which Diagnostics points out.</li>
<li><strong>from creature</strong> is optional. Only that creature's parts count, so from white dragon takes an Adult White Dragon's scales and not a Silver Dragon's.</li>
</ul>
<p>An item's uuid is copied with the Copy UUID button in its sheet's header.</p>
<p>Two examples</p>
<pre>wolf-hide-armour: Hide, Pelt x4 -&gt; armour hide, leatherworker, from wolf
found-dragon-hunter-helm: Scale x2 -&gt; item Compendium.armorsmiths-handbook.items.Item.exampleOnly00 Dragon Hunter Helm, smith, worth 200, from white dragon</pre>
<p>Find recipes, in the Angel's Emporium panel, reads the items in your world and your modules for things made from creature parts, and writes the ones you tick onto the Found recipes page.</p>`;
}

/** The page every starter harvest journal opens with. Never read as harvest lines. */
function gbStarterHarvestHtml() {
  return `<h2>How harvest lines work</h2>
<p>Each line on this journal's other pages adds a part a creature yields when it is harvested, on top of what Angel's Emporium reads from its statblock. This page is a guide and is never read.</p>
<p>A harvest line is the creature's name and a colon, then the part's name, its price in gp, the DC to take it whole, and optionally what it counts as and how many one creature yields.</p>
<ul>
<li><strong>counts as</strong> names the part a recipe reads it as (Hide, Feather, Scale and so on). Without it, a name ending in a part, like Owlbear Feathers, counts as that part.</li>
<li><strong>x2</strong> is how many one creature yields. One if left out.</li>
</ul>
<p>Two examples</p>
<pre>Owlbear: Owlbear Feathers, 50 gp, DC 14
Wyvern: Wing Membrane, 120 gp, DC 16, counts as Hide, x2</pre>`;
}

/** The item types something can be crafted into. */
const GB_FINDER_TYPES = new Set(["equipment", "weapon", "consumable", "loot", "tool"]);

/** The index fields a scan asks a compendium for. */
const GB_FINDER_INDEX_FIELDS = Object.freeze(["type", "system.description.value", "system.price",
  "system.rarity", "system.type.value", "flags.grand-bazaar"]);

/**
 * One world item or compendium index entry, read into the facts
 * gbFinderProposal takes, or null for what is never a recipe: a part
 * harvesting made, a rehearsal's throwaway, a spell or a class.
 *
 * @param {object} doc  an Item, or an index entry with GB_FINDER_INDEX_FIELDS
 * @param {{source: string, world: boolean}} where
 * @returns {object|null}
 */
function gbFinderScanItem(doc, { source = "", world = false } = {}) {
  const name = String(doc?.name ?? "").trim();
  if (!name || !GB_FINDER_TYPES.has(String(doc?.type ?? ""))) return null;
  const ours = doc?.flags?.["grand-bazaar"] ?? {};
  if (ours.harvest || ours.rehearsal) return null;
  const sys = doc?.system ?? {};
  const text = String(sys.description?.value ?? "")
    .replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ").trim();
  return {
    uuid: String(doc?.uuid ?? ""), name, type: String(doc.type),
    subtype: String(sys.type?.value ?? ""), rarity: String(sys.rarity ?? ""),
    price: { value: Number(sys.price?.value) || 0, denomination: String(sys.price?.denomination ?? "gp") },
    text, source: String(source), world: !!world
  };
}

Object.assign(globalThis, {
  GB_FINDER_PART_WORDS, GB_FINDER_COUNTS, GB_FINDER_INDEX_FIELDS, GB_FINDER_TYPES
});

(globalThis.GB_RAN ??= new Set()).add("scripts/recipe-finder.js");
