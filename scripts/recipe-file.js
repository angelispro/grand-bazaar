/**
 * grand-bazaar | recipe-file.js
 *
 * A recipes file: parts, the items recipes make and the recipes themselves,
 * in one plain-text file a GM (or an LLM, for them) writes. The owner's
 * example (2026-10-11): "werewolf entrails is used to make a potion of
 * werewolf rage". docs/superpowers/specs/2026-10-11-lore-recipes-and-bestiary-packs-design.md
 *
 *   part: Werewolf: Entrails, 40 gp, DC 14
 *
 *   item: Potion of Werewolf Rage
 *   kind: potion
 *   rarity: uncommon
 *   description: Thick and red; it smells of wet fur.
 *   when used: 1 minute; advantage str checks; +2 melee damage
 *
 *   recipe: werewolf-rage: Entrails x1 -> item Potion of Werewolf Rage, alchemist, lore Werewolf
 *
 * Pure. No Foundry globals, at load time or call time. The import, which
 * writes the items and the journal pages, is in recipe-file-ui.js.
 */

/** What each kind of item is in dnd5e 5.2.5: its document type, and its type within that (DND5E.miscEquipmentTypes, consumableTypes). */
const GB_RECIPE_FILE_KINDS = Object.freeze({
  weapon: { type: "weapon", gear: true, base: true, img: "icons/weapons/swords/sword-guard-steel.webp" },
  armour: { type: "equipment", gear: true, base: true, img: "icons/equipment/chest/breastplate-banded-steel.webp" },
  wondrous: { type: "equipment", sub: "wondrous", gear: true, img: "icons/equipment/neck/amulet-carved-stone-bottle.webp" },
  ring: { type: "equipment", sub: "ring", gear: true, img: "icons/equipment/finger/ring-ball-gold.webp" },
  potion: { type: "consumable", sub: "potion", img: "icons/consumables/potions/bottle-bulb-corked-glowing-red.webp" },
  consumable: { type: "consumable", sub: "trinket", img: "icons/consumables/potions/bottle-bulb-corked-green.webp" }
});

/** dnd5e 5.2.5's damage types (DND5E.damageTypes). */
const GB_RECIPE_FILE_DAMAGE = Object.freeze(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
  "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);

const GB_RECIPE_FILE_ABILITIES = Object.freeze({ str: "str", strength: "str", dex: "dex", dexterity: "dex", con: "con",
  constitution: "con", int: "int", intelligence: "int", wis: "wis", wisdom: "wis", cha: "cha", charisma: "cha" });

/** A rarity as written, to dnd5e's key (DND5E.itemRarity). */
const GB_RECIPE_FILE_RARITY = Object.freeze({ common: "common", uncommon: "uncommon", rare: "rare", "very rare": "veryRare",
  veryrare: "veryRare", legendary: "legendary", artifact: "artifact" });

/** The ids an item's effects and activities keep, so an activity can name the effect it applies. */
const GB_RECIPE_FILE_IDS = Object.freeze({ worn: "gbRecipeWorn0001", used: "gbRecipeUsed0001", use: "gbRecipeUse00001", attack: "gbRecipeHit00001" });

/** Dice as a heal or temp hp effect writes them: "2d4+2", "2d6" or "10". */
const GB_RECIPE_FILE_DICE = /^(?:(\d+)d(\d+)(?:\+(\d+))?|(\d+))$/i;

/** What lasts (an ActiveEffect), as opposed to what happens once (healing) or rides a weapon's hits. */
const gbRecipeFileLasts = (effect) => !["heal", "temp", "extra"].includes(effect?.kind);

/**
 * One effect, read; or why it cannot be.
 *
 * @param {string} text
 * @returns {{effect?: object, reason?: string}}
 */
function gbParseRecipeEffect(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  let m;
  if ((m = /^(resist|immune) (.+)$/.exec(t))) {
    const types = m[2].split(/,|\band\b|\s+/).map(s => s.trim()).filter(Boolean);
    const bad = types.filter(x => !GB_RECIPE_FILE_DAMAGE.includes(x));
    if (!types.length || bad.length) return { reason: `"${text}": no damage type "${bad.join(", ") || m[2]}"` };
    return { effect: { kind: m[1], types } };
  }
  if ((m = /^advantage (\w+) (checks|saves)$/.exec(t))) {
    const ability = GB_RECIPE_FILE_ABILITIES[m[1]];
    if (!ability) return { reason: `"${text}": no ability "${m[1]}"` };
    return { effect: { kind: "advantage", ability, roll: m[2] === "checks" ? "check" : "save" } };
  }
  if ((m = /^\+(\d+) (attack|damage|melee damage|ac)$/.exec(t))) return { effect: { kind: m[2], n: Number(m[1]) } };
  if ((m = /^speed \+(\d+)$/.exec(t))) return { effect: { kind: "speed", n: Number(m[1]) } };
  if ((m = /^darkvision (\d+)$/.exec(t))) return { effect: { kind: "darkvision", n: Number(m[1]) } };
  if ((m = /^extra (\d+)d(\d+) (\w+) damage$/.exec(t))) {
    if (!GB_RECIPE_FILE_DAMAGE.includes(m[3])) return { reason: `"${text}": no damage type "${m[3]}"` };
    return { effect: { kind: "extra", number: Number(m[1]), denomination: Number(m[2]), type: m[3] } };
  }
  if ((m = /^(heal|temp hp) (.+)$/.exec(t))) {
    const d = GB_RECIPE_FILE_DICE.exec(m[2].replace(/\s+/g, ""));
    if (!d) return { reason: `"${text}": dice like 2d4+2, or a number` };
    return { effect: { kind: m[1] === "heal" ? "heal" : "temp", number: d[1] ? Number(d[1]) : null,
      denomination: d[2] ? Number(d[2]) : null, bonus: d[3] ?? d[4] ?? "" } };
  }
  return { reason: `"${text}" is not an effect the Emporium knows; put it in the description instead` };
}

/** A duration as a when used line opens: "1 minute", "10 minutes", "8 hours". Null when it is not one. */
function gbRecipeFileSeconds(text) {
  const m = /^(\d+) (minute|minutes|hour|hours)$/i.exec(String(text ?? "").replace(/\s+/g, " ").trim());
  return m && Number(m[1]) > 0 ? Number(m[1]) * (/^m/i.test(m[2]) ? 60 : 3600) : null;
}

/** The effects a line lists, `;` between them, each read or reported. */
function gbRecipeFileEffects(list, n, say) {
  const out = [];
  for (const text of list) {
    const read = gbParseRecipeEffect(text);
    if (read.effect) out.push(read.effect);
    else say(n, read.reason);
  }
  return out;
}

/** One `field: value` line of an item's block, into the item. */
function gbRecipeFileField(item, field, value, n, say) {
  switch (field) {
    case "kind": {
      const kind = value.toLowerCase() === "armor" ? "armour" : value.toLowerCase();
      // A kind given but wrong is reported here, and not again as missing.
      if (!GB_RECIPE_FILE_KINDS[kind]) { say(n, `no kind "${value}": weapon, armour, wondrous, ring, potion or consumable`); item.kind = null; }
      else item.kind = kind;
      return;
    }
    case "base": item.base = value.toLowerCase(); item.baseLine = n; return;
    case "rarity": {
      const rarity = GB_RECIPE_FILE_RARITY[value.toLowerCase().replace(/\s+/g, " ")];
      if (!rarity) say(n, `no rarity "${value}": common, uncommon, rare, very rare or legendary`);
      else item.rarity = rarity;
      return;
    }
    case "attunement":
      if (!/^(yes|no)$/i.test(value)) say(n, "attunement is yes or no");
      else item.attunement = /^yes$/i.test(value);
      return;
    case "description": item.description = value; return;
    case "worn": item.worn = gbRecipeFileEffects(value.split(";").map(s => s.trim()).filter(Boolean), n, say); item.wornLine = n; return;
    case "when used": {
      const bits = value.split(";").map(s => s.trim()).filter(Boolean);
      const seconds = gbRecipeFileSeconds(bits[0]);
      // A duration first; a draught that only heals may go without one.
      const lead = seconds === null && /^\d+\s+\w+$/.test(bits[0] ?? "") && !gbParseRecipeEffect(bits[0]).effect;
      if (lead) { say(n, `"${bits[0]}" is no duration: minutes or hours, like "1 minute" or "8 hours"`); return; }
      const effects = gbRecipeFileEffects(seconds === null ? bits : bits.slice(1), n, say);
      if (seconds === null && effects.some(gbRecipeFileLasts)) say(n, "what lasts needs a duration first, like \"1 hour; resist fire\"");
      item.used = { seconds, effects, line: n };
      return;
    }
    case "charges":
      if (!/^\d+$/.test(value) || Number(value) < 1) say(n, "charges is a number, one or more");
      else item.charges = Number(value);
      return;
    default: say(n, `no field "${field}" on an item`);
  }
}

/** What an item's block says that cannot go together. */
function gbRecipeFileCheckItem(item, say) {
  const kind = GB_RECIPE_FILE_KINDS[item.kind];
  if (item.kind === "") { say(item.line, `"${item.name}" needs a kind`); return; }
  if (!kind) return;
  if (kind.base && !item.base) say(item.line, `a ${item.kind} needs a base, like "base: ${item.kind === "weapon" ? "greataxe" : "breastplate"}"`);
  if (!kind.base && item.base) say(item.baseLine, `only a weapon or armour has a base`);
  if (kind.gear && item.used) say(item.used.line, "\"when used\" is for a potion or consumable; gear is worn");
  if (!kind.gear && item.worn.length) say(item.wornLine, "a potion or consumable has \"when used\", not \"worn\"");
  // A weapon's +N to hit and to damage is its own magic bonus (gbRecipeFileItemData), one number for both.
  const plus = item.kind === "weapon" ? [...new Set(item.worn.filter(e => e.kind === "attack" || e.kind === "damage").map(e => e.n))] : [];
  if (plus.length > 1) say(item.wornLine, "a weapon's +N attack and +N damage are its magic bonus, so they must match");
  for (const e of item.worn) {
    if (e.kind === "heal" || e.kind === "temp") say(item.wornLine, "heal and temp hp are for when used");
    if (e.kind === "extra" && item.kind !== "weapon") say(item.wornLine, "extra damage is for a weapon");
  }
  const used = item.used?.effects ?? [];
  if (used.some(e => e.kind === "extra")) say(item.used.line, "extra damage is for a weapon");
  if (used.some(e => e.kind === "heal") && used.some(e => e.kind === "temp")) say(item.used.line, "one item heals or gives temp hp, not both");
}

/**
 * Read a recipes file. Nothing is written by this; every problem is listed
 * with its line, and an import with any writes nothing.
 *
 * @param {string} text
 * @param {{knownParts?: Iterable<string>|null, knownTools?: Iterable<string>|null}} [opts]
 * @returns {{parts: object[], items: object[], recipes: object[], problems: Array<{line: number, text: string, reason: string}>}}
 */
function gbParseRecipeFile(text, { knownParts = null, knownTools = null } = {}) {
  const parts = [];
  const items = [];
  const recipes = [];
  const problems = [];
  const lines = String(text ?? "").split(/\r?\n/);
  const say = (n, reason) => problems.push({ line: n, text: String(lines[n - 1] ?? "").trim(), reason });

  // First: parts, item blocks, and the recipe lines kept for after.
  const recipeLines = [];
  let block = null;
  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) { block = null; return; }
    // Notes, and a Markdown file's code fences around its lines.
    if (line.startsWith("#") || /^(```|~~~)/.test(line)) return;
    const head = /^(part|item|recipe):\s*(.*)$/i.exec(line);
    if (head) {
      block = null;
      const word = head[1].toLowerCase();
      const rest = head[2].trim();
      if (word === "part") {
        const read = gbParseHarvestJournal(rest, knownParts);
        if (read.problems.length) for (const p of read.problems) say(n, p.reason);
        else if (!read.rows.length) say(n, "a part is a creature, a colon, a name, a price and a DC");
        else parts.push({ ...read.rows[0], line: n, text: rest });
      } else if (word === "item") {
        if (!rest) say(n, "an item needs a name");
        else if (items.some(x => x.name.toLowerCase() === rest.toLowerCase())) say(n, `"${rest}" is already an item in this file`);
        else {
          block = { name: rest, line: n, kind: "", base: "", baseLine: 0, rarity: "", attunement: false,
            description: "", worn: [], wornLine: 0, used: null, charges: 0 };
          items.push(block);
        }
      } else recipeLines.push({ n, rest });
      return;
    }
    const field = /^([a-z][a-z ]*?):\s*(.*)$/i.exec(line);
    if (!block || !field) { say(n, "not a part, item or recipe line (each starts with part:, item: or recipe:)"); return; }
    gbRecipeFileField(block, field[1].toLowerCase(), field[2].trim(), n, say);
  });
  for (const item of items) gbRecipeFileCheckItem(item, say);

  // Then the recipes, every item of the file known wherever it was written.
  const known = knownParts ? [...knownParts, ...parts.map(p => p.part)] : null;
  const names = new Map(items.map(x => [x.name.toLowerCase(), x.name]));
  const ids = new Set();
  for (const { n, rest } of recipeLines) {
    // "item <name>" names an item of this file, its name read first ("St. Andral's Ward"
    // has a dot); anything else with no uuid before the name is a mistake.
    const named = /->\s*item\s+([^,]+)/i.exec(rest);
    let fileItem = null;
    let line = rest;
    if (named) {
      fileItem = names.get(named[1].trim().toLowerCase()) ?? null;
      if (!fileItem && !named[1].trim().split(/\s+/)[0].includes(".")) { say(n, `"${named[1].trim()}" is no item in this file`); continue; }
      if (fileItem) line = rest.replace(/(->\s*item)\s+[^,]+/i, `$1 Item.recipeFile ${fileItem}`);
    }
    const read = gbParseRecipeJournal(line, known, knownTools);
    if (read.problems.length) { for (const p of read.problems) say(n, p.reason); continue; }
    const row = read.rows[0];
    if (ids.has(row.id)) { say(n, `the id "${row.id}" is used twice`); continue; }
    ids.add(row.id);
    recipes.push({ ...row, ...(fileItem ? { uuid: "", name: fileItem } : {}), line: n, text: rest, fileItem });
  }
  return { parts, items, recipes, problems: problems.sort((a, b) => a.line - b.line) };
}

/**
 * A recipe's line as it is written to Bazaar Recipes: an item of the file
 * named by the uuid it was made with.
 *
 * @param {{text: string, fileItem: string|null}} recipe
 * @param {string|null} uuid
 * @returns {string}
 */
function gbRecipeFileLine(recipe, uuid) {
  return recipe.fileItem ? recipe.text.replace(/(->\s*item)\s+[^,]+/i, `$1 ${uuid} ${recipe.fileItem}`) : recipe.text;
}

/**
 * The ActiveEffect changes for the effects that last, by dnd5e 5.2.5's keys
 * (each read in dnd5e.mjs):
 * - resistances and immunities: the traits' value sets, ADD (TraitsField);
 * - advantage: abilities.<id>.check|save.roll.mode, ADD 1, as dnd5e's own
 *   migration writes init's (ActiveEffect5e.migrateData);
 * - attack and damage: bonuses.mwak|rwak|msak|rsak.attack|damage (makeAttackBonuses);
 * - armour class: attributes.ac.bonus, one of ActiveEffect5e.FORMULA_FIELDS;
 * - speed: attributes.movement.walk, a formula field (MovementField);
 * - darkvision: attributes.senses.darkvision, UPGRADE (SensesField); under
 *   senses.ranges from dnd5e 5.3 (gbSensePath).
 *
 * @param {object[]} effects
 * @returns {Array<{key: string, mode: number, value: string}>}
 */
function gbRecipeFileChanges(effects) {
  const add = (key, value) => ({ key, mode: 2, value: String(value) });
  const out = [];
  for (const e of effects ?? []) {
    switch (e.kind) {
      case "resist": for (const t of e.types) out.push(add("system.traits.dr.value", t)); break;
      case "immune": for (const t of e.types) out.push(add("system.traits.di.value", t)); break;
      case "advantage": out.push(add(`system.abilities.${e.ability}.${e.roll}.roll.mode`, 1)); break;
      case "attack": for (const k of ["mwak", "rwak", "msak", "rsak"]) out.push(add(`system.bonuses.${k}.attack`, `+${e.n}`)); break;
      case "damage": for (const k of ["mwak", "rwak", "msak", "rsak"]) out.push(add(`system.bonuses.${k}.damage`, `+${e.n}`)); break;
      case "melee damage": for (const k of ["mwak", "msak"]) out.push(add(`system.bonuses.${k}.damage`, `+${e.n}`)); break;
      case "ac": out.push(add("system.attributes.ac.bonus", `+${e.n}`)); break;
      case "speed": out.push(add("system.attributes.movement.walk", `+${e.n}`)); break;
      case "darkvision": out.push({ key: gbSensePath("darkvision"), mode: 4, value: String(e.n) }); break;
      default: break;
    }
  }
  return out;
}

/** One damage or healing part, as dnd5e 5.x's DamageField stores one. */
function gbRecipeFilePart({ number = null, denomination = null, bonus = "" }, type) {
  return { number, denomination, bonus: String(bonus ?? ""), types: [type],
    custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } };
}

/** What using an item does: drinking it (a heal activity, or a utility one applying its effect), one use spent. */
function gbRecipeFileUseActivity(item, effectId) {
  const used = item.used?.effects ?? [];
  const once = used.find(e => e.kind === "heal" || e.kind === "temp");
  return {
    _id: GB_RECIPE_FILE_IDS.use, type: once ? "heal" : "utility", name: item.kind === "potion" ? "Drink" : "Use",
    activation: { type: "action", value: 1, condition: "", override: false },
    consumption: { targets: [{ type: "itemUses", target: "", value: "1", scaling: { mode: "", formula: "" } }],
      scaling: { allowed: false, max: "" }, spellSlot: true },
    target: { template: { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "" },
      affects: { count: "", type: "", choice: false, special: "" }, prompt: true, override: false },
    effects: effectId ? [{ _id: effectId }] : [],
    ...(once ? { healing: gbRecipeFilePart(once, once.kind === "heal" ? "healing" : "temphp") }
      : { roll: { formula: "", name: "", prompt: false, visible: false } })
  };
}

/**
 * The item a file's block makes, as dnd5e 5.2.5 item data. A weapon or
 * armour is its base item (from the packs) made over: its dice, properties
 * and attack kept, its name, rarity, words and powers the file's.
 *
 * @param {object} item  as gbParseRecipeFile reads it
 * @param {{base?: object|null, worthGp?: number}} [opts]  the base item's data, for a weapon or armour;
 *   its worth, from a recipe line that makes it
 * @returns {object}
 */
function gbRecipeFileItemData(item, { base = null, worthGp = 0 } = {}) {
  const kind = GB_RECIPE_FILE_KINDS[item.kind];
  const from = base?.system ? structuredClone(base.system) : {};
  // On a weapon, +N attack and +N damage are the weapon's own magic bonus (WeaponData's
  // magicalBonus, counted on a magic item): bonuses.* would add them to every attack its wielder makes.
  const magic = item.kind === "weapon" ? item.worn.filter(e => e.kind === "attack" || e.kind === "damage") : [];
  const worn = gbRecipeFileChanges(item.worn.filter(e => !magic.includes(e)));
  const lasting = gbRecipeFileChanges(item.used?.effects);
  const effects = [];
  if (worn.length) effects.push({ _id: GB_RECIPE_FILE_IDS.worn, name: item.name, img: base?.img ?? kind.img, changes: worn,
    transfer: true, disabled: false, duration: {}, description: "" });
  if (lasting.length) effects.push({ _id: GB_RECIPE_FILE_IDS.used, name: item.name, img: kind.img, changes: lasting,
    transfer: false, disabled: false, duration: { seconds: item.used.seconds }, description: "" });

  let activities = from.activities ?? {};
  // A weapon's extra damage rides every attack it has; with none, dnd5e's own attack, and the extra.
  const extra = item.worn.filter(e => e.kind === "extra").map(e => gbRecipeFilePart(e, e.type));
  if (extra.length) {
    const attacks = Object.values(activities).filter(a => a?.type === "attack");
    if (attacks.length) for (const a of attacks) a.damage = { ...(a.damage ?? {}), includeBase: a.damage?.includeBase ?? true, parts: [...(a.damage?.parts ?? []), ...extra] };
    else activities = { ...activities, [GB_RECIPE_FILE_IDS.attack]: { _id: GB_RECIPE_FILE_IDS.attack, type: "attack", name: "",
      activation: { type: "action", value: 1, condition: "", override: false },
      attack: { ability: "", bonus: "", flat: false, type: { value: "", classification: "" } },
      damage: { includeBase: true, parts: extra } } };
  }
  const usable = !kind.gear;
  if (usable && item.used) activities = { [GB_RECIPE_FILE_IDS.use]: gbRecipeFileUseActivity(item, lasting.length ? GB_RECIPE_FILE_IDS.used : null) };

  const uses = item.charges
    ? { max: String(item.charges), spent: 0, recovery: [{ period: "dawn", type: "recoverAll" }] }
    : usable ? { max: "1", spent: 0, recovery: [], autoDestroy: true } : from.uses;
  return {
    name: item.name,
    type: kind.type,
    img: base?.img ?? kind.img,
    system: {
      ...from,
      description: { value: item.description ? `<p>${gbEscapeHtml(item.description)}</p>` : "", chat: "" },
      quantity: 1,
      weight: from.weight ?? { value: usable ? 0.5 : 1, units: "lb" },
      price: Number(worthGp) > 0 ? { value: Number(worthGp), denomination: "gp" } : from.price ?? { value: 0, denomination: "gp" },
      rarity: item.rarity,
      identified: true,
      properties: [...new Set([...(from.properties ?? []), ...(item.rarity || magic.length ? ["mgc"] : [])])],
      ...(magic.length ? { magicalBonus: magic[0].n } : {}),
      type: base ? from.type : { value: kind.sub, ...(usable ? { subtype: "" } : { baseItem: "" }) },
      ...(kind.gear ? { attunement: item.attunement ? "required" : "", attuned: false, equipped: false } : {}),
      ...(uses ? { uses } : {}),
      activities
    },
    effects,
    flags: { "grand-bazaar": { recipeFile: true } }
  };
}

Object.assign(globalThis, { GB_RECIPE_FILE_KINDS, GB_RECIPE_FILE_DAMAGE, GB_RECIPE_FILE_IDS });

(globalThis.GB_RAN ??= new Set()).add("scripts/recipe-file.js");
