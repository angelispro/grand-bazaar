/**
 * grand-bazaar | material-parse.js
 *
 * Reading a material out of plain text.
 *
 * A campaign has its own stuff. A Norse one has ironwood, and its smith will make a
 * weapon of it if you bring her the leaves. No compendium ships an "Ironwood
 * Longsword", so for one to reach a shelf the module has to be told what
 * ironwood is and then make the item itself.
 *
 * The contract is the shop describer's: a local reader that needs no key, no
 * network and no account, deliberately permissive, with a review screen
 * downstream where mistakes get caught. Being strict here would only move the
 * failure somewhere the GM cannot correct it.
 *
 * With one deliberate exception. Mechanics are NARROW. A material may only
 * produce effects this module has verified against a live dnd5e, and anything
 * else it reads is reported as unbuilt rather than guessed at. An effect that
 * writes a key nothing reads is the "looks right on the sheet, does nothing
 * when used" failure this module has already shipped twice, and a GM who is
 * told "I could not build this" can go and build it by hand. A GM who is told
 * nothing finds out when a player rolls.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * The effects a material may grant.
 *
 * Both write `system.traits` paths that were verified live: a resistance built
 * this way was put on a character, equipped and attuned, and the actor's
 * damage resistances went from empty to holding the type. Immunity is the same
 * path one field along.
 *
 * Adding to this list means verifying the new one the same way first.
 */
const GB_MATERIAL_EFFECTS = Object.freeze({
  resistance: { key: "system.traits.dr.value", label: "Resistance" },
  immunity: { key: "system.traits.di.value", label: "Immunity" }
});

/** Item properties a GM might describe in words, and what dnd5e calls them. */
const GB_MATERIAL_PROPERTY_WORDS = Object.freeze([
  { property: "mgc", test: /\bmagic(al)?\b/i },
  { property: "ada", test: /\badamantine\b/i },
  { property: "sil", test: /\bsilver(ed)?\b/i }
]);

/** Written numbers a GM uses for a multiplier. */
const GB_MATERIAL_NUMBER_WORDS = Object.freeze({
  twice: 2, double: 2, two: 2, three: 3, triple: 3, treble: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20
});

/** Above this, it is a typo rather than an economy. */
const GB_MATERIAL_MAX_MULTIPLIER = 100;

/**
 * Read a material from whatever the GM wrote.
 *
 * @param {string} text
 * @returns {{id: string, label: string, multiplier: number|null, rarity: string|null,
 *            bases: string[], properties: string[], effect: object|null,
 *            unbuilt: string[], description: string}}
 */
function gbParseMaterial(text) {
  const raw = String(text ?? "").trim();
  const blank = {
    id: "", label: "", multiplier: null, rarity: null,
    bases: [], properties: [], effect: null, unbuilt: [], description: ""
  };
  if (!raw) return blank;

  const label = gbMaterialLabel(raw);

  return {
    id: gbMaterialId(label),
    label,
    multiplier: gbMaterialMultiplier(raw),
    rarity: gbMaterialRarity(raw),
    bases: gbMaterialBases(raw),
    properties: gbMaterialProperties(raw),
    effect: gbMaterialEffect(raw),
    unbuilt: gbMaterialUnbuilt(raw),
    description: raw
  };
}

/**
 * The name: the first thing said, before whatever punctuation ends it.
 * @param {string} text
 * @returns {string}
 */
function gbMaterialLabel(text) {
  const first = String(text).split(/\r?\n/)[0] ?? "";
  const head = first.split(/[.:–—-]/)[0]?.trim() ?? "";
  if (!head) return "";

  // A GM writing a heading may shout it. Title case reads better everywhere
  // the label is shown, and "IRONWOOD" is not a different material.
  return head === head.toUpperCase()
    ? head.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
    : head;
}

/**
 * A key safe to use as a settings key, a folder name and a name prefix.
 * @param {string} label
 * @returns {string}
 */
function gbMaterialId(label) {
  return String(label ?? "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * What it costs, as a multiple of the base item.
 *
 * Null rather than 1 when nothing is said. Defaulting to 1 would price a
 * legendary metal like ordinary steel without anyone noticing; null makes the
 * review screen ask.
 *
 * @param {string} text
 * @returns {number|null}
 */
function gbMaterialMultiplier(text) {
  const s = String(text);
  const digits = s.match(/(?:\bx\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:x\b|times\b))/i);
  const word = s.match(new RegExp(`\\b(${Object.keys(GB_MATERIAL_NUMBER_WORDS).join("|")})\\b`, "i"));

  const value = digits
    ? Number(digits[1] ?? digits[2])
    : (word ? GB_MATERIAL_NUMBER_WORDS[word[1].toLowerCase()] : null);

  if (value == null || !Number.isFinite(value)) return null;
  return value > 0 && value <= GB_MATERIAL_MAX_MULTIPLIER ? value : null;
}

/**
 * The rarity of an item made of it, if one is stated.
 * @param {string} text
 * @returns {string|null}
 */
function gbMaterialRarity(text) {
  const s = String(text);
  // Very rare first, or "rare" inside it matches and loses the "very".
  if (/\bvery\s+rare\b/i.test(s)) return "veryRare";
  for (const r of ["legendary", "rare", "uncommon", "common"]) {
    if (new RegExp(`\\b${r}\\b`, "i").test(s)) return r;
  }
  return null;
}

/**
 * The base items it can be made into.
 *
 * Empty when none are named, rather than every item in the catalogue: a
 * material that applied to everything would put an ironwood chicken on a
 * shelf.
 *
 * @param {string} text
 * @returns {string[]} display names, singular and title cased
 */
function gbMaterialBases(text) {
  // Runs to the end of the sentence, not the end of the line. A GM writing a
  // paragraph wraps it, and the first draft of this stopped at the newline and
  // read one item out of four.
  const m = String(text).match(
    /\b(?:applies to|can be made into|used for|made into|works on)\s*:?\s*([^.]+)/i);
  if (!m) return [];

  return [...new Set(m[1].replace(/\s+/g, " ")
    .split(/,|\band\b|\bor\b/i)
    .map(part => part.trim())
    // The catalogue names items in the singular. "Longswords" must find
    // "Longsword", not nothing at all.
    .map(part => part.replace(/\b(\w+?)s\b/g, "$1"))
    .filter(Boolean)
    .map(part => part.replace(/\b\w/g, c => c.toUpperCase())))];
}

/**
 * dnd5e item properties the text asks for.
 * @param {string} text
 * @returns {string[]}
 */
function gbMaterialProperties(text) {
  return GB_MATERIAL_PROPERTY_WORDS
    .filter(({ test }) => test.test(String(text)))
    .map(({ property }) => property);
}

/**
 * The one effect a material grants, when it is one the module can build.
 * @param {string} text
 * @returns {{type: string, value: string}|null}
 */
function gbMaterialEffect(text) {
  const s = String(text);
  const kind = /\bimmun(e|ity)\b/i.test(s) ? "immunity"
    : /\bresist(s|ance|ant)?\b/i.test(s) ? "resistance"
      : null;
  if (!kind) return null;

  // The damage type has to be a real one. "Resistance to sadness" is a
  // sentence, not a mechanic.
  const type = GB_RESISTANCE_TYPES.find(t => new RegExp(`\\b${t}\\b`, "i").test(s));
  return type ? { type: kind, value: type } : null;
}

/**
 * Mechanics the text asks for that the module will not build.
 *
 * Reported rather than attempted. A GM told "I could not build the advantage"
 * can build it by hand; a GM told nothing finds out when a player rolls.
 *
 * @param {string} text
 * @returns {string[]}
 */
function gbMaterialUnbuilt(text) {
  const s = String(text);
  const claims = [
    { test: /\badvantage\b/i, what: "advantage" },
    { test: /\bdisadvantage\b/i, what: "disadvantage" },
    { test: /\bcritical\b/i, what: "critical hits" },
    { test: /\bspeed\b/i, what: "speed" },
    { test: /\bproficien\w+\b/i, what: "proficiency" },
    { test: /\battunement\b/i, what: "attunement" }
  ];

  return claims.filter(c => c.test.test(s)).map(c => c.what);
}

/**
 * The name a variant carries.
 *
 * The material first, because gbMaterialOf reads it off the front of the name
 * and that is what makes the pricing rule apply to it. A name built any other
 * way would be priced as an ordinary item.
 *
 * @param {object} material
 * @param {string} baseName
 * @returns {string}
 */
function gbMaterialVariantName(material, baseName) {
  return `${material?.label ?? ""} ${baseName ?? ""}`.trim();
}

/**
 * The items this material can be made into, as CATALOGUE ROWS.
 *
 * Rows, not documents. A catalogue entry carries no `system` block -- it is a
 * normalised index row, by design, so that filtering a city shop does not load
 * four thousand documents. The first draft of this built the variant from
 * `entry.system` and produced a correctly named shell with no damage, no armour
 * class and no weight, and the unit test missed it because it was handed
 * synthetic entries that did have one.
 *
 * So a row here only says what the variant IS. The base document is resolved
 * and transformed at stock time by gbApplyMaterialToItem, which is where the
 * documents are being loaded anyway, exactly as a spell scroll is.
 *
 * Only the bases the material names. A material that applied to everything in
 * the catalogue would put an ironwood chicken on a shelf.
 *
 * Nothing is made without a multiplier, because a variant priced at its base is
 * a magic item selling for the price of the steel.
 *
 * @param {object} material  a parsed material
 * @param {object[]} catalog  catalogue rows
 * @returns {object[]} rows carrying the base uuid to transform later
 */
function gbMaterialVariants(material, catalog) {
  if (!material?.id || !material?.multiplier) return [];

  const wanted = new Set((material.bases ?? []).map(b => gbNormalizeName(b)));
  if (!wanted.size) return [];

  const made = [];
  for (const base of catalog ?? []) {
    if (!wanted.has(gbNormalizeName(base?.name ?? ""))) continue;
    if (!base.uuid) continue;

    made.push({
      // Namespaced by material AND base, so two materials over one base do not
      // collide and neither do two bases under one material.
      uuid: `${GB_ITEM_PREFIX}material.${material.id}.${gbMaterialId(base.name)}`,
      name: gbMaterialVariantName(material, base.name),
      type: base.type,
      img: base.img,
      // The base's own price. The multiplier is applied later by
      // gbMaterialPrices over the finished catalogue, exactly as it is for the
      // mithral and adamantine items the SRD ships.
      system: {
        price: { value: Number(base.priceGp) || 0, denomination: "gp" },
        rarity: material.rarity ?? ""
      },
      flags: { [GB_ID]: { supplied: true, material: material.id, baseUuid: base.uuid } }
    });
  }

  return made;
}

/**
 * Turn a resolved base document into the material's version of it.
 *
 * This is where the variant becomes real: the base keeps its damage, its
 * armour class, its weight and its own activities, and the material adds what
 * it adds.
 *
 * @param {object} material
 * @param {object} baseData  the base item's toObject()
 * @returns {object} item data
 */
function gbApplyMaterialToItem(material, baseData) {
  const data = JSON.parse(JSON.stringify(baseData ?? {}));
  const name = gbMaterialVariantName(material, data.name ?? "");

  data.name = name;
  delete data._id;

  data.system = {
    ...(data.system ?? {}),
    rarity: material.rarity ?? data.system?.rarity ?? "",
    properties: [...new Set([...(data.system?.properties ?? []), ...(material.properties ?? [])])],
    description: {
      ...(data.system?.description ?? {}),
      value: `${data.system?.description?.value ?? ""}<p><em>${gbEscapeHtml(material.description)}</em></p>`
    }
  };

  // Replaced, not appended: the base's own effects belong to the base, and a
  // material is not meant to inherit whatever a magic base already granted.
  data.effects = material.effect ? [gbMaterialEffectData(material, name)] : [];
  data.flags = { ...(data.flags ?? {}), [GB_ID]: { supplied: true, material: material.id } };

  return data;
}

/**
 * The ActiveEffect a material grants, built the way the verified one is.
 *
 * Mode ADD rather than OVERRIDE, because the trait is a Set of damage keys and
 * an override would wipe every other resistance the wearer has. `transfer`
 * puts it on the wearer rather than leaving it on the item doing nothing.
 *
 * @param {object} material
 * @param {string} itemName
 * @returns {object} ActiveEffect source data
 */
function gbMaterialEffectData(material, itemName) {
  const spec = GB_MATERIAL_EFFECTS[material?.effect?.type];
  if (!spec) return null;

  return {
    name: itemName,
    img: "icons/magic/defensive/shield-barrier-glowing-blue.webp",
    changes: [{ key: spec.key, mode: 2, value: material.effect.value, priority: 20 }],
    disabled: false,
    transfer: true,
    flags: { [GB_ID]: { material: material.id } }
  };
}

/**
 * Which of the bases a material names this world actually has.
 *
 * The review panel used to report how many bases were READ from the
 * description, which is not the same question. A GM naming spears in a world
 * whose compendiums have none was told "4 read" and quietly got three items,
 * with nothing anywhere to explain the fourth.
 *
 * An empty catalogue claims nothing is missing, rather than accusing every
 * base: a panel opened before the catalogue is built knows nothing yet.
 *
 * @param {string[]} bases
 * @param {object[]} catalog
 * @returns {{found: string[], missing: string[]}}
 */
function gbMaterialBaseCheck(bases, catalog) {
  const names = (bases ?? []).filter(Boolean);
  const rows = catalog ?? [];
  if (!names.length || !rows.length) return { found: [], missing: [] };

  const have = new Set(rows.map(e => gbNormalizeName(e?.name ?? "")));
  const found = [];
  const missing = [];
  for (const name of names) (have.has(gbNormalizeName(name)) ? found : missing).push(name);

  return { found, missing };
}

/** Whether a uuid names a variant this module builds from a material. */
function gbIsMaterialVariant(uuid) {
  return String(uuid ?? "").startsWith(`${GB_ITEM_PREFIX}material.`);
}

Object.assign(globalThis, {
  GB_MATERIAL_EFFECTS, GB_MATERIAL_PROPERTY_WORDS, GB_MATERIAL_NUMBER_WORDS, GB_MATERIAL_MAX_MULTIPLIER
});

(globalThis.GB_RAN ??= new Set()).add("scripts/material-parse.js");
