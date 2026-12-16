/**
 * grand-bazaar | lore-recipes.js
 *
 * What sizing up a dead creature with The Lorekeeper tells and teaches: what
 * its body gives, and the recipes its parts make. The owner's ruling
 * (2026-10-11): "when a target is dead you press the size up ... to learn what
 * could be harvested and then it teaches the recipies".
 * docs/superpowers/specs/2026-10-11-lore-recipes-and-bestiary-packs-design.md
 *
 * Pure. No Foundry globals, at load time or call time. The listener that
 * reads the body and writes what is learned is in lore-recipes-ui.js.
 */

/** The bands The Lorekeeper earns, weakest first. */
const GB_LORE_BANDS = Object.freeze(["common", "learned", "secret"]);

/**
 * What a size up of a body tells and teaches, by the band earned:
 * - common: the names of its common parts, and nothing taught;
 * - learned: its rare parts named too, and what a study of its parts could
 *   teach short of the rare (its own book recipes, found item recipes);
 * - secret: also what its rare parts make, for this creature, and every
 *   recipe locked behind this creature's lore.
 * Nothing in `known` is taught; no band, nothing at all.
 *
 * @param {object} args
 * @param {Array} args.stacks  the body's parts, as gbBodyStacks makes them
 * @param {Array} args.table   the world's recipes
 * @param {object} args.config  as gbCraftRules returns it
 * @param {Set<string>} [args.known]  what the character already knows
 * @param {string|null} args.band
 * @param {string} [args.creature]  the creature its parts carry, for lore-locked recipes
 * @returns {{common: string[], rare: string[], teach: Array<{id: string, recipeId: string, name: string, partName: string, rare: boolean}>}}
 */
function gbSizeUpLesson({ stacks = [], table = null, config, known = new Set(), band = null, creature = "" } = {}) {
  const out = { common: [], rare: [], teach: [] };
  const rung = GB_LORE_BANDS.indexOf(band);
  if (rung < 0) return out;
  for (const stack of stacks ?? []) {
    const list = stack?.harvest?.rare ? out.rare : out.common;
    if (stack?.name && !list.includes(stack.name)) list.push(stack.name);
  }
  if (rung === 0) { out.rare = []; return out; }

  const teach = (entry) => { if (!known.has(entry.id) && !out.teach.some(t => t.id === entry.id)) out.teach.push(entry); };
  for (const c of gbDiscoveryCandidates({ carried: stacks, table, config, known, studied: [] })) {
    for (const r of c.recipes) {
      if (r.rare && rung < 2) continue;
      teach({ id: r.id, recipeId: r.recipeId, name: r.name, partName: c.partName, rare: !!r.rare });
    }
  }
  if (rung < 2 || !creature) return out;
  for (const recipe of table ?? []) {
    if (!gbIsLoreLocked(recipe) || !gbCreatureMatches(creature, recipe.lore)) continue;
    // The part it is made from, as the body yields it, if it does.
    const from = (stacks ?? []).find(s => (recipe.parts ?? []).includes(s?.harvest?.part));
    teach({ id: recipe.id, recipeId: recipe.id, name: String(recipe.name ?? recipe.id), partName: from?.name ?? String(recipe.parts?.[0] ?? ""), rare: false });
  }
  return out;
}

/**
 * What a creature's Lore page lists under What can be made from it: each
 * recipe its parts make (all a Secret size up would teach) that some
 * character knows, with who knows it. Nobody knows any: nothing.
 *
 * @param {object} args  as gbSizeUpLesson, with knownBy for known
 * @param {Map<string, string[]>} args.knownBy  recipe id to the names of the characters who know it
 * @returns {Array<{id: string, name: string, from: string, who: string[]}>}
 */
function gbLoreSectionRows({ stacks = [], table = null, config, knownBy = new Map(), creature = "" } = {}) {
  if (!knownBy?.size) return [];
  return gbSizeUpLesson({ stacks, table, config, known: new Set(), band: "secret", creature }).teach
    .filter(t => knownBy.get(t.id)?.length)
    .map(t => ({ id: t.id, name: t.name, from: t.partName, who: [...knownBy.get(t.id)] }));
}

/**
 * Which known recipes a change to a character touches, for the Lore pages to
 * redraw: those added or removed; for a renamed character, every one it knows
 * (each page that names it now names it wrongly). Never seen before: what it
 * knows now.
 *
 * @param {string[]|null} before
 * @param {string[]} after
 * @param {{renamed?: boolean}} [opts]
 * @returns {string[]}
 */
function gbKnownDiff(before, after, { renamed = false } = {}) {
  const now = new Set(after ?? []);
  if (before === null || before === undefined) return [...now];
  const was = new Set(before);
  if (renamed) return [...new Set([...was, ...now])];
  return [...[...was].filter(id => !now.has(id)), ...[...now].filter(id => !was.has(id))];
}

Object.assign(globalThis, { GB_LORE_BANDS });

(globalThis.GB_RAN ??= new Set()).add("scripts/lore-recipes.js");
