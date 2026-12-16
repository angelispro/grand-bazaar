/**
 * grand-bazaar | lore-recipes-ui.js
 *
 * The Bazaar's half of The Lorekeeper's size up (v0.114.0): a dead creature
 * sized up tells what its body gives and teaches the roller the recipes its
 * parts make (gbSizeUpLesson). The Lorekeeper announces each size up with
 * `lorekeeper.sizeUp`; without it, nothing here ever runs.
 */

/** The creature a body's parts carry: a renamed one's compendium creature, as gbCommitHarvest names it. */
function gbBodyCreature(facts) {
  return gbIsRenamed(facts?.name, facts?.sourceName) ? facts.sourceName : String(facts?.name ?? "");
}

/**
 * A body's parts, as a study sees parts carried: one stack of each part its
 * harvest offers, as if cut, enough of each for any recipe.
 *
 * @param {Actor} actor
 * @returns {Array<{uuid: string, name: string, qty: number, priceGp: number, harvest: object, creatures: object}>}
 */
function gbBodyStacks(actor) {
  if (actor?.type !== "npc") return [];
  const facts = gbCreatureFacts(actor);
  const creature = gbBodyCreature(facts);
  const out = new Map();
  for (const row of gbHarvestOffer(actor, facts, { fresh: true }).harvest ?? []) {
    const data = gbHarvestItem({ ...row, qty: 99, type: facts.type, creature: row.bookCreature || creature, cr: facts.cr,
      cutAt: game.time?.worldTime ?? 0 });
    const harvest = data.flags[GB_ID].harvest;
    const key = gbPartStackKey({ name: data.name, harvest });
    if (!out.has(key)) out.set(key, { uuid: `${actor.uuid}#${key}`, name: data.name, qty: 99,
      priceGp: Number(data.system.price.value) || 0, harvest, creatures: { [harvest.creature]: 99 } });
  }
  return [...out.values()];
}

/**
 * `lorekeeper.sizeUp`, on the GM's client that writes: a body sized up names
 * its parts on the card, and the roller learns what the band earned teaches.
 * The lines are pushed before this returns, because The Lorekeeper reads them
 * as soon as its hook call ends; what is learned is written after.
 *
 * @param {{actor: Actor, character: Actor, band: string|null, skill?: string, lines: string[]}} payload
 * @returns {Promise<Array>|null} the write, for a test to wait on
 */
function gbOnSizeUp(payload) {
  const { actor, character, band, skill, lines } = payload ?? {};
  if (!Array.isArray(lines) || !gbResponsibleGM() || !gbSetting("sizeUpTeaches", true)) return null;
  if (actor?.type !== "npc" || !(Number(actor.system?.attributes?.hp?.value) <= 0)) return null;
  const stacks = gbBodyStacks(actor);
  if (!stacks.length) return null;
  const facts = gbCreatureFacts(actor);
  const creature = gbBodyCreature(facts);
  // A character held to what it has learned; anyone else is taught nothing, because nothing is kept from them.
  const known = character ? gbDiscoveryKnown(character) : null;
  // One try per creature, as a study has one per part: the first size up of a werewolf is what this
  // character learns of werewolves, whatever it earns, until the GM lets them try again (Study reset).
  const tryKey = gbStudyTryKey(creature, "size up");
  const fresh = !!known && !(character.getFlag?.(GB_ID, "studied") ?? []).includes(tryKey);
  const lesson = gbSizeUpLesson({ stacks, table: gbWorldRecipes().table, config: gbCraftRules(), known: known ?? new Set(), band, creature });
  const teach = fresh ? lesson.teach : [];

  if (lesson.common.length) lines.push(`<p class="gb-lore-body">${gbT("Lore.BodyGives", { parts: gbEscapeHtml(gbListWords(lesson.common)) })}</p>`);
  if (lesson.rare.length) lines.push(`<p class="gb-lore-body">${gbT("Lore.Rare", { parts: gbEscapeHtml(gbListWords(lesson.rare)) })}</p>`);
  if (!fresh) return null;
  const parts = [...new Set(teach.map(t => t.partName))];
  if (teach.length) {
    const say = gbStudyVoice(skill || gbDiscoverySkill(facts.type), { actor: character.name, parts: gbListWords(parts), count: teach.length });
    lines.push(`<p class="gb-lore-body"><strong>${say("met")}</strong> ${gbEscapeHtml(gbListWords(teach.map(t => t.name)))}.</p>`);
  }

  // The study's queue for this character: one write of what was learned and the try spent.
  return gbOneAtATime(`study:${character.uuid}`, async () => {
    const studied = character.getFlag(GB_ID, "studied") ?? [];
    if (studied.includes(tryKey)) return [];
    const now = new Set(character.getFlag(GB_ID, "knownRecipes") ?? []);
    const learned = teach.filter(t => !now.has(t.id));
    await character.update({
      ...(learned.length ? { [`flags.${GB_ID}.knownRecipes`]: [...now, ...learned.map(t => t.id)] } : {}),
      [`flags.${GB_ID}.studied`]: [...studied, tryKey]
    });
    // A player's study written at the same moment could replace the list without these: looked at again, and put back.
    if (learned.length) setTimeout(() => gbOneAtATime(`study:${character.uuid}`, () => gbHealLessons(character, learned.map(t => t.id), { wait: 0 })).catch(() => {}), 1500);
    for (const part of parts) {
      const taught = learned.filter(t => t.partName === part).map(t => t.name);
      if (taught.length) await gbSagaRecordQuietly({ type: "lore", by: character.uuid, byName: character.name, part, recipes: taught }, character);
    }
    return learned;
  }).catch(err => { console.warn("Angel's Emporium | could not teach what a size up found:", err); return []; });
}

/** Who knows each recipe: every character a player owns, by name. */
function gbKnownBy() {
  const out = new Map();
  for (const actor of game.actors?.filter?.(a => a.type === "character" && a.hasPlayerOwner) ?? []) {
    for (const id of actor.getFlag?.(GB_ID, "knownRecipes") ?? []) {
      if (!out.has(id)) out.set(id, []);
      out.get(id).push(actor.name);
    }
  }
  return out;
}

/** A Lore subject that is a creature: a world npc, keyed Actor.<id> as The Lorekeeper keys it. */
function gbLoreCreature(key) {
  const id = /^Actor\.([^.]+)$/.exec(String(key ?? ""))?.[1];
  const actor = id ? game.actors?.get?.(id) : null;
  return actor?.type === "npc" ? actor : null;
}

/** Everything a creature's parts make, each by the id a character knows it under (a Secret size up's lesson). */
function gbCreatureRecipes(actor, { table = gbWorldRecipes().table, config = gbCraftRules(), knownBy = null } = {}) {
  const stacks = gbBodyStacks(actor);
  if (!stacks.length) return [];
  const creature = gbBodyCreature(gbCreatureFacts(actor));
  return knownBy ? gbLoreSectionRows({ stacks, table, config, knownBy, creature })
    : gbSizeUpLesson({ stacks, table, config, known: new Set(), band: "secret", creature }).teach;
}

/**
 * `lorekeeper.subjectSections`: a creature's Lore page lists what can be made
 * from it that the party knows, and who knows it.
 *
 * @param {{key: string, sections: Array<{title: string, html: string}>}} payload
 */
function gbOnLoreSections({ key, sections } = {}) {
  const actor = Array.isArray(sections) ? gbLoreCreature(key) : null;
  if (!actor) return;
  try {
    const rows = gbCreatureRecipes(actor, { knownBy: gbKnownBy() });
    if (!rows.length) return;
    const html = `<ul class="gb-lore-made">${rows.map(r => `<li><strong>${gbEscapeHtml(r.name)}</strong> `
      + `${gbEscapeHtml(gbT("Lore.MadeRow", { part: r.from, who: gbListWords(r.who) }))}</li>`).join("")}</ul>`;
    sections.push({ title: gbT("Lore.MadeTitle"), html });
  } catch (err) { console.warn("Angel's Emporium | could not list what a creature's parts make:", err); }
}

/** What each character knew when last seen, so a change can be told from the list it replaced (the GM's client that writes). */
const GB_KNOWN_SEEN = new Map();
function gbRememberKnown(actor) {
  if (actor?.id) GB_KNOWN_SEEN.set(actor.id, [...(actor.getFlag?.(GB_ID, "knownRecipes") ?? [])]);
}

/** The Lore pages of the creatures any of these recipes belong to, drawn again. Without The Lorekeeper, nothing. */
async function gbRefreshLoreFor(ids) {
  const refresh = globalThis.Lorekeeper?.refreshSubject;
  if (typeof refresh !== "function" || !ids?.length) return;
  try {
    const record = game.settings.get("the-lorekeeper", "record");
    const want = new Set(ids);
    const table = gbWorldRecipes().table;
    const config = gbCraftRules();
    for (const key of Object.keys(record?.subjects ?? {})) {
      const creature = gbLoreCreature(key);
      if (creature && gbCreatureRecipes(creature, { table, config }).some(t => want.has(t.id))) await refresh(key);
    }
  } catch (err) { console.warn("Angel's Emporium | could not redraw a Lore page:", err); }
}

/**
 * A character's known recipes changed (a study, a size up, a GM's edit, a
 * list cleared) or the character was renamed: the Lore pages of the creatures
 * those recipes belong to are drawn again, on the GM's client that writes.
 *
 * @param {Actor} actor
 * @param {object} changes
 */
async function gbOnKnownRecipesChanged(actor, changes) {
  if (typeof globalThis.Lorekeeper?.refreshSubject !== "function" || !gbResponsibleGM()) return;
  const ours = changes?.flags?.[GB_ID] ?? {};
  const listed = Object.hasOwn(ours, "knownRecipes") || Object.hasOwn(ours, "-=knownRecipes");
  const renamed = Object.hasOwn(changes ?? {}, "name");
  if (!listed && !renamed) return;
  const before = GB_KNOWN_SEEN.has(actor?.id) ? GB_KNOWN_SEEN.get(actor.id) : null;
  const after = [...(actor?.getFlag?.(GB_ID, "knownRecipes") ?? [])];
  gbRememberKnown(actor);
  await gbRefreshLoreFor(gbKnownDiff(before, after, { renamed }));
}

/** A character gone: the pages that named it as knowing a recipe are drawn without it. */
async function gbOnKnownRecipesGone(actor) {
  if (typeof globalThis.Lorekeeper?.refreshSubject !== "function" || !gbResponsibleGM()) return;
  const before = GB_KNOWN_SEEN.get(actor?.id) ?? [...(actor?.getFlag?.(GB_ID, "knownRecipes") ?? [])];
  GB_KNOWN_SEEN.delete(actor?.id);
  await gbRefreshLoreFor(before);
}

/**
 * A lesson put back if a write made at the same moment on another client (a
 * player's study, the GM's size up) replaced the list without it: each writes
 * the whole list it read, and two reads before either write lands lose one.
 * Looked at once, a moment after; only what was taught is put back.
 *
 * @param {Actor} actor
 * @param {string[]} ids  the recipes just taught
 * @returns {Promise<boolean>} whether anything was put back
 */
async function gbHealLessons(actor, ids = [], { wait = 1500 } = {}) {
  if (wait) await new Promise(r => setTimeout(r, wait));
  const known = actor?.getFlag?.(GB_ID, "knownRecipes") ?? [];
  const lost = (ids ?? []).filter(id => !known.includes(id));
  if (!lost.length) return false;
  await actor.update({ [`flags.${GB_ID}.knownRecipes`]: [...new Set([...known, ...lost])] });
  return true;
}

/** Listen for The Lorekeeper. Harmless without it: its hooks are simply never called. */
function gbRegisterLoreHooks() {
  Hooks.on("lorekeeper.sizeUp", gbOnSizeUp);
  Hooks.on("lorekeeper.subjectSections", gbOnLoreSections);
  gbOnGMHook("updateActor", gbOnKnownRecipesChanged);
  Hooks.on("deleteActor", gbOnKnownRecipesGone);
  Hooks.once("ready", gbSeedKnown);
}

/** Every character's known recipes as the world opens, so the first change is told from what it replaced. */
function gbSeedKnown() {
  for (const actor of game.actors ?? []) if (actor?.type === "character") gbRememberKnown(actor);
}

(globalThis.GB_RAN ??= new Set()).add("scripts/lore-recipes-ui.js");
