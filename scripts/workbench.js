/**
 * grand-bazaar | workbench.js
 *
 * Turning parts into things, at a forge or at a campfire.
 *
 * One window with two openers rather than two windows. The difference between
 * commissioning the work and doing it yourself is four numbers, not a
 * different screen, and building two would have meant maintaining the same
 * list twice for the rest of the module's life.
 *
 * The job goes onto the commission clock that already exists, so the ledger,
 * the orphan handling, the chat cards and the world-time resolution are all
 * reused. Nothing about waiting is written twice either.
 */

const { ApplicationV2: GBWbAppV2, HandlebarsApplicationMixin: GBWbHbs } = foundry.applications.api;

/**
 * The socket kind a player's Start press travels as.
 *
 * A plain const rather than an entry on GB_MSG, which is a top-level const in
 * haggle-ui.js, loaded after this file: a top-level read of it here would
 * throw before haggle-ui.js had run. What travels is the string either way.
 */
const GB_CRAFT_REQUEST = "craftRequest";
/** The same, for a player salvaging at a shop. See GB_CRAFT_REQUEST. */
const GB_SALVAGE_REQUEST = "salvageRequest";
/** A player's study, sent to a GM, whose client hosts its Epic Roll (v0.120.0). */
const GB_STUDY_REQUEST = "studyRequest";
/** The GM's client asking the player who pressed Study whether to climb on (v0.122.0). */
const GB_STUDY_NEXT = "studyNext";

// ── Discovering recipes ──────────────────────────────────────────────────
// docs/superpowers/specs/2026-10-03-recipe-discovery-design.md

/** The skill that knows a creature, by its type, as the module ships it: Arcana, Nature or Religion. */
const GB_DISCOVERY_SKILLS = Object.freeze({
  aberration: "arc", construct: "arc", dragon: "arc", elemental: "arc", fey: "arc", monstrosity: "arc",
  beast: "nat", giant: "nat", ooze: "nat", plant: "nat",
  celestial: "rel", fiend: "rel", undead: "rel"
});

/**
 * The skill a creature's parts are studied with, by the world's map
 * (gbDiscoverySkillMap) or the shipped one; Arcana for a creature nobody
 * recorded.
 *
 * @param {string} type
 * @param {Record<string, string>|null} [map]
 * @returns {string}
 */
function gbDiscoverySkill(type, map = null) {
  return (map ?? GB_DISCOVERY_SKILLS)[String(type ?? "").trim().toLowerCase()] ?? "arc";
}

/**
 * Who rolls what in this world: the GM's map (the discoverySkillMap setting)
 * over the shipped one. types: every kind the map should name; one the module
 * never mapped rolls Arcana, as gbDiscoverySkill reads it.
 */
function gbDiscoverySkillMap(overrides = {}, types = []) {
  const out = { ...GB_DISCOVERY_SKILLS };
  for (const type of types ?? []) out[type] ??= "arc";
  for (const [type, skill] of Object.entries(overrides ?? {})) if (typeof skill === "string" && skill) out[type] = skill;
  return out;
}

/**
 * Whether a recipe must be discovered before a player's character is offered
 * it: a creature's own (a harvest book's), what a rare part makes, or a found
 * recipe (an item). Everyday recipes are known to all.
 */
function gbIsDiscoverable(recipe) {
  return !!recipe?.book || gbIsLoreLocked(recipe) || ["built", "giant-potion", "item"].includes(recipe?.output);
}

/** A recipe locked behind a creature's lore: taught only by sizing up its body, never by a study (v0.114.0). */
function gbIsLoreLocked(recipe) {
  return !!recipe?.lore;
}

/**
 * What a character knows when it works out what a rare part makes: that
 * creature's, never the form's for every creature. A wyrmling's heart is not
 * an ancient dragon's, and the DC said so.
 */
function gbRareKnownId(recipeId, creature) {
  return `${recipeId}|${String(creature ?? "").replace(/\s+/g, " ").trim().toLowerCase()}`;
}

/**
 * A found recipe's rarity when its line does not say: older lines from Find
 * recipes wrote only the DC their rarity gave, so the highest rung that DC
 * reaches on this world's ladder. Nothing to go on: none.
 *
 * @param {object} recipe
 * @param {object} [rules]  as gbCraftRules returns them
 * @returns {string}
 */
function gbFoundRarity(recipe, rules = null) {
  if (recipe?.rarity) return String(recipe.rarity);
  if (recipe?.output !== "item") return "";
  const dc = Number(recipe.dcOffset) || 0;
  // A line with no rarity was written before lines carried one, on the old
  // ladder's offsets (rare +2, very rare +4, legendary +6): read it by those,
  // or the steeper ladder of 0.108.0 would demote every old very rare line.
  return [["legendary", 6], ["veryRare", 4], ["rare", 2]].find(([, rung]) => dc >= rung)?.[0] ?? "";
}

/** The DC to work a recipe out, by its rarity. */
function gbDiscoveryDC(rarity) {
  const r = String(rarity ?? "").replace(/\s+/g, "").toLowerCase();
  return { uncommon: 12, rare: 15, veryrare: 18, legendary: 20 }[r] ?? 10;
}

/**
 * What a study could find: each part the character carries with a special
 * recipe it has not discovered and has not had its try at, the skill its
 * creature is studied with, and each recipe's name and DC, as the Workbench
 * would offer it (a rare part's item named and graded for its creature).
 *
 * @param {{carried: Array, table: Array, config: object, known: Set<string>, studied: string[], skills?: Record<string, string>}} args
 * @returns {Array<{partName: string, skill: string, recipes: Array<{id: string, name: string, rarity: string, dc: number}>}>}
 */
function gbDiscoveryCandidates({ carried = [], table = null, config, known = new Set(), studied = [], skills = null } = {}) {
  // A part's name, as tries were kept before; or its creature and kind of part (gbStudyTryKey).
  const tried = new Set(studied ?? []);
  const byId = new Map((table ?? []).map(r => [r.id, r]));
  const out = [];
  for (const stack of carried ?? []) {
    if (!stack?.harvest?.part || tried.has(stack.name)) continue;
    // As the Workbench would offer this part on its own, every tool in hand.
    const offered = gbWorkbenchRows({ carried: [stack], venue: "self", table, config });
    const recipes = [];
    const tries = [];
    for (const row of offered) {
      const recipe = byId.get(row.recipeId);
      if (!gbIsDiscoverable(recipe) || gbIsLoreLocked(recipe)) continue;
      // A rare part cut before parts kept a record can make nothing: nothing to learn.
      if (row.rare && row.noRecord) continue;
      // The tries this recipe is studied under: each creature in the stack it
      // can be made from (a rare part's row is one creature's), with the kind
      // of part. Offered while any is untried; a study spends them all.
      const tally = stack.creatures ?? { [String(stack.harvest.creature ?? "")]: 1 };
      const from = row.rare ? [row.creature] : Object.entries(tally).filter(([, n]) => n > 0).map(([c]) => c)
        .filter(c => !row.partCreature || gbCreatureMatches(c, row.partCreature));
      const keys = (from.length ? from : [row.creature || stack.harvest.creature]).map(c => gbStudyTryKey(c, stack.harvest.part));
      if (keys.every(k => tried.has(k))) continue;
      // A recipe held to another creature is not this part's to teach: an
      // owlbear's cloak from a wolf's pelt.
      if (row.partCreature && !row.rare && !(row.have > 0)) continue;
      const id = row.rare ? gbRareKnownId(row.recipeId, row.creature) : row.recipeId;
      if (known.has(id) || recipes.some(r => r.id === id)) continue;
      const rarity = String(row.rarity || recipe.rarity || gbFoundRarity(recipe, config) || "");
      recipes.push({ id, recipeId: row.recipeId, name: row.targetName, rarity, dc: gbDiscoveryDC(rarity),
        // What the card says it takes: a rare part's item takes its creature's common parts too.
        rare: !!row.rare, need: row.take ?? row.need ?? 1, extraNeed: row.extraNeed ?? 0, tools: row.tools,
        ...(row.potion ? { potion: true } : {}), keys });
      for (const k of keys) if (!tried.has(k) && !tries.includes(k)) tries.push(k);
    }
    if (recipes.length) out.push({ partName: stack.name, creature: String(stack.harvest.creature ?? ""), skill: gbDiscoverySkill(stack.harvest.type ?? stack.harvest.rare?.type, skills), recipes, tries });
  }
  return out;
}

/**
 * A study's try: the creature a part came from and its kind of part, so a
 * Flawless or damaged copy shares it and another creature's same-named part
 * (a young dragon's scale beside an adult's) does not.
 */
function gbStudyTryKey(creature, part) {
  // Read as gbIsRenamed reads a name: "Wolf (2)", "Wolf 2" and "Zombie (dead)" are still the creature.
  const who = String(creature ?? "").trim().toLowerCase().replace(/\s*\([^)]*\)$/, "").replace(/\s+\d+$/, "").replace(/\s+/g, " ").trim();
  return `${who}|${String(part ?? "").trim().toLowerCase()}`;
}

/**
 * Whether an actor studies parts: a character a player owns, never the
 * party's group actor, a shop or an Item Piles vault.
 */
function gbStudyCharacter(actor) {
  if (!actor?.hasPlayerOwner || actor.type !== "character") return false;
  if (typeof gbShopData === "function" && gbShopData(actor)) return false;
  return !game.itempiles?.API?.isValidItemPile?.(actor);
}

/**
 * Whether an actor is held to what its owner has learned: anything a player
 * owns (a character, a sidekick, the party's group actor), never a shop or an
 * Item Piles pile or vault, which hold nothing back. Only a character studies
 * (gbStudyCharacter); everything else a player owns is gated all the same, or
 * a sidekick would be a way round the study.
 */
function gbStudyGated(actor) {
  if (!actor?.hasPlayerOwner) return false;
  if (typeof gbShopData === "function" && gbShopData(actor)) return false;
  return !game.itempiles?.API?.isValidItemPile?.(actor);
}

/** The recipes a roll works out: each whose DC the total meets. */
function gbDiscoveryLearned(recipes, total) {
  const t = Number(total);
  return Number.isFinite(t) ? (recipes ?? []).filter(r => r.dc <= t) : [];
}

/**
 * Every job the bag in front of you could start.
 *
 * Takes data rather than documents so it can be tested without a world: the
 * shell reads the actor and hands it over.
 *
 * @param {object} args
 * @param {Array} args.carried  as gbHarvestedComponents returns
 * @param {object|null} args.theme   the shop's theme, or null when self-crafting
 * @param {string} args.venue   "shop" or "self"
 * @param {string[]} [args.tools]  the actor's tool proficiencies, for "self"
 * @param {Array|null} [args.table]  the recipe table to search; defaults to
 *   the built-in twelve when null, via gbRecipesFor's own default
 * @param {object} [args.config]
 * @param {boolean} [args.hideFar]  leave out an item recipe (what Find recipes
 *   adds) until at least half its parts are held: one dragon scale should not
 *   list every dragon item in the compendiums
 * @param {Set<string>|null} [args.known]  the recipes a player's character has
 *   discovered; a recipe that must be discovered (gbIsDiscoverable) and is not
 *   among them is left out. null: nothing is held back (an NPC, or the setting off)
 * @returns {Array} rows for the template
 */
function gbWorkbenchRows({ carried = [], theme = null, venue = "shop", tools = [], table = null, config, hideFar = false, known = null, ceiling = "" } = {}) {
  // A shop crafts only up to its wealth's rarity, as it commissions
  // (gbCommissionCeiling): a hamlet will not make a rare mantle.
  const beyond = (rarity) => venue === "shop" && !!ceiling && !!rarity && !gbRarityWithin(String(rarity), String(ceiling));
  // A rarity however a journal spelled it ("very rare"), as the ladder and the
  // ceiling read it ("veryRare"); none stays none.
  const canon = (rarity) => (rarity && typeof gbNormalizeRarity === "function" ? gbNormalizeRarity(rarity) : String(rarity ?? ""));
  const rows = [];
  const owned = new Set((tools ?? []).map(t => String(t).toLowerCase()));
  // The parts-per-recipe slider: every recipe's count, scaled, never below one.
  const scale = Number(config?.recipePartsScale) > 0 ? Number(config.recipePartsScale) : 1;
  const scaled = (recipe) => scale === 1 ? recipe
    : { ...recipe, count: Math.max(1, Math.round((Math.max(1, Number(recipe?.count) || 1)) * scale)) };

  // Parts of the same name AND the same signature stack, wherever they sit in
  // the bag. Not the name alone: a Hill Giant and a Storm Giant both yield a
  // "Giant Hide", and grouping by name merged them into one stack carrying
  // whichever flag came first. See gbPartStackKey.
  // Each stack keeps a tally of whose parts are in it (gbHarvestedComponents
  // gives one; an entry without one is all its own creature's), for a recipe
  // held to one creature.
  const tallyOf = (entry) => entry.creatures ?? { [String(entry.harvest.creature ?? "")]: Number(entry.qty) || 1 };
  const byStack = new Map();
  for (const entry of carried) {
    if (!entry?.harvest?.part) continue;
    const stack = gbPartStackKey(entry);
    const existing = byStack.get(stack);
    if (existing) {
      existing.qty += entry.qty;
      for (const [who, n] of Object.entries(tallyOf(entry))) existing.creatures[who] = (existing.creatures[who] ?? 0) + n;
      continue;
    }
    byStack.set(stack, { ...entry, stack, qty: Number(entry.qty) || 1, creatures: { ...tallyOf(entry) } });
  }

  for (const held of byStack.values()) {
    const part = held.harvest.part;
    // A damaged rare part makes nothing: not its rare craft, nor any recipe;
    // nor does a spoiled one.
    if (held.harvest.spoiled || (held.harvest.damaged && GB_HARVEST_RARE_PARTS.has(part))) continue;
    if (venue === "shop" && !gbThemeWorks(theme, part)) continue;

    for (const recipe of gbRecipesFor(part, table).map(scaled)) {
      const rare = recipe.output === "built" || recipe.output === "giant-potion";
      // A special recipe the character has not discovered is not offered; a
      // rare part's, creature by creature (gbRareRows).
      if (known && !rare && gbIsDiscoverable(recipe) && !known.has(recipe.id)) continue;
      // A rare part's craft takes two ingredients from one creature: rows of
      // their own (gbRareRows), never hidden as a far-off found recipe.
      if (rare) {
        rows.push(...gbRareRows({ held, recipe, stacks: byStack, venue, owned, config, scale, known })
          .map(r => ({ ...r, rarity: canon(r.rarity) }))
          .map(r => ({ ...r, components: gbCraftComponentCount(r.rarity), baseItem: "", itemUuid: "" }))
          .map(r => (beyond(r.rarity) ? { ...r, beyond: true, canStart: false } : { ...r, beyond: false })));
        continue;
      }
      // A recipe held to one creature (`from` in the journal) counts only that
      // creature's share of the stack.
      const partCreature = String(recipe.creature ?? "");
      // A Flawless part counts as two; a stack is all one or the other, its
      // name says which.
      const weight = gbPartWeight(held.harvest);
      const qty = weight * (partCreature
        ? Object.entries(held.creatures).reduce((sum, [who, n]) => sum + (gbCreatureMatches(who, partCreature) ? n : 0), 0)
        : held.qty);
      // A GM's recipe held to one creature is shown for another's parts, so a
      // player learns whose it takes; a harvest book's hundreds are not, or
      // every hide would list every creature's recipe for hide.
      if (recipe.book && partCreature && qty === 0) continue;
      const held_ = gbHeldEnough([{ qty }], recipe);
      // The parts that count, so a creature recipe waits on that creature's.
      if (hideFar && recipe.output === "item" && held_.have * 2 < held_.need) continue;
      const unknown = held.harvest.tier === "unknown";
      // An item recipe makes one exact item, so it has no element rows.
      const elements = held.harvest.tier === "signature" && !["item", "magic"].includes(recipe.output) ? (held.harvest.elements ?? []) : [];

      // Mundane always, plus one row per element. A player who wants plain
      // armour out of a dragon may have it, and a Bearded Devil offers both
      // of its elements rather than one chosen for them.
      const tiers = [{ tier: "mundane", element: "" },
                     ...elements.map(e => ({ tier: "signature", element: e }))];

      for (const { tier, element } of tiers) {
        const target = gbRecipeTarget(recipe, tier, element);
        if (!target) continue;

        const rarity = canon(gbTargetRarity(recipe, target, tier) || gbFoundRarity(recipe, config));
        const cost = gbCraftCost(recipe, { tier, venue, outputPriceGp: gbTargetPriceGp(target, tier, rarity), rarity,
          potion: gbIsPotionTarget(recipe, target) }, config);
        const hasTool = venue !== "self" || owned.has(String(recipe.tools).toLowerCase());

        rows.push({
          // The stack, not the name: two same-named stacks of different
          // signatures each offer a mundane row, and a key built from the name
          // alone would make the two indistinguishable to #onStart.
          key: `${held.stack}|${recipe.id}|${tier}|${element}`,
          recipeId: recipe.id,
          partName: held.name,
          // What the commit must consume, so it cannot take the wrong stack.
          partSignature: { tier: held.harvest.tier ?? "", elements: [...(held.harvest.elements ?? [])] },
          // The creature the item will say it was made from: for a recipe held
          // to one, the first of that creature's in the stack, not whichever
          // creature's part happened to start it.
          creature: partCreature
            ? (Object.entries(held.creatures).find(([who, n]) => n > 0 && gbCreatureMatches(who, partCreature))?.[0] ?? "")
            : (held.harvest.creature ?? ""),
          partCreature,
          tier, element,
          targetName: gbMundaneName(target),
          have: held_.have, need: held_.need, enough: held_.enough,
          // The parts the craft takes: a Flawless one is never split.
          take: Math.ceil(held_.need / weight),
          tools: recipe.tools, hasTool, unknown,
          // The negations are fields rather than template logic. The only
          // Handlebars helper this module registers is gbCount, so there is
          // no `not` to call and adding one for three `{{#if}}`s would be a
          // helper to maintain forever.
          short: !held_.enough,
          noTool: !hasTool,
          rarity, beyond: beyond(rarity),
          // What else it needs, rare and above (gbWithNeeds checks the bag): components,
          // and the plain item a magic version is made from.
          components: gbCraftComponentCount(rarity),
          baseItem: gbCraftComponentCount(rarity)
            ? (gbCraftBaseItem(recipe, tier)
              || (recipe.output === "item" ? GB_CRAFT_BASES.get(String(recipe.uuid ?? "")) ?? "" : "")
              || (recipe.output === "magic" ? GB_CRAFT_BASES.get(gbCraftBaseKey(target.pack, target.name)) ?? "" : ""))
            : "",
          itemUuid: recipe.output === "item" ? String(recipe.uuid ?? "") : "",
          canStart: held_.enough && hasTool && !unknown && !beyond(rarity),
          // A real item the packs must hold (gbHideMissingPotions).
          ...(recipe.output === "magic" ? { packItem: { name: target.name, pack: target.pack } } : {}),
          ...cost
        });
      }
    }
  }
  return rows;
}

/**
 * How many of the same creature's common parts a rare craft of this rarity
 * takes, scaled by the parts-per-recipe slider and never below one.
 *
 * @param {string} rarity
 * @param {number} scale
 * @returns {number}
 */
function gbRareCommonNeed(rarity, scale = 1) {
  return Math.max(1, Math.round((GB_RARE_COMMON_COUNTS[rarity] ?? 2) * (Number(scale) > 0 ? Number(scale) : 1)));
}

/**
 * The rows a rare part offers for one recipe: one per creature in its stack.
 *
 * The rare part is one; with it go some of the same creature's common parts,
 * by the item's rarity (GB_RARE_COMMON_COUNTS, scaled by the parts-per-recipe
 * slider), picked from that creature's largest stacks first. Difficulty is the
 * rarity's rung on the crafting ladder (gbFinderGrade). A part cut
 * before rare parts recorded their creature is listed and cannot start; a
 * damaged one makes nothing and is not listed.
 *
 * @returns {Array} rows, as gbWorkbenchRows' others, plus rare, extraNeed,
 *   extraHave, extraParts, noRecord, snapshot, kind, rarity
 */
function gbRareRows({ held, recipe, stacks, venue, owned, config, scale = 1, known = null }) {
  if (held.harvest.damaged) return [];
  const snapshot = held.harvest.rare ?? null;
  const out = [];
  for (const [who, n] of Object.entries(held.creatures ?? {})) {
    if (!(n > 0)) continue;
    // A GM's line held to one creature (`from` in the journal) is that creature's alone.
    if (recipe.creature && !gbCreatureMatches(who, recipe.creature)) continue;
    // What this creature's part makes, once the character has worked it out.
    if (known && !known.has(gbRareKnownId(recipe.id, who))) continue;
    const kind = gbCreatureKind(who);
    const target = gbRecipeTarget(recipe, "mundane", "", { kind, creature: who, rare: snapshot, priceScale: config?.rarePriceScale });
    // A giant potion for a creature that is not one of the six giants, or a
    // form a GM's journal no longer knows, is no row at all.
    if (snapshot && !target) continue;
    if (!snapshot && recipe.output !== "built") continue;

    const rarity = target?.rarity ?? gbRareRarity(snapshot?.cr);
    const extraNeed = gbRareCommonNeed(rarity, scale);
    // That creature's common parts, wherever they are in the bag.
    // Plain parts before Flawless ones, which count two apiece and are
    // never split; then the biggest stacks first.
    // The creature's ordinary parts only: never its trophy, a part from a
    // feature, or a one-of-a-kind gland or venom sac, which a player would
    // lose without being asked.
    const special = new Set(GB_HARVEST_FEATURES.map(f => f.part));
    const commons = [...stacks.values()]
      .filter(s => s !== held && !s.harvest.rare && !GB_HARVEST_RARE_PARTS.has(s.harvest.part)
        && !s.harvest.trophy && !s.harvest.feature && !s.harvest.single && !special.has(s.harvest.part))
      .map(s => ({ s, weight: gbPartWeight(s.harvest),
                   count: Object.entries(s.creatures ?? {}).reduce((sum, [c, k]) => sum + (gbCreatureMatches(c, who) ? k : 0), 0) }))
      .filter(x => x.count > 0)
      .sort((a, b) => a.weight - b.weight || b.count - a.count || String(a.s.name).localeCompare(String(b.s.name)));
    const extraHave = commons.reduce((sum, x) => sum + x.count * x.weight, 0);
    const extraParts = [];
    let owed = extraNeed;
    for (const { s, count, weight } of commons) {
      if (owed <= 0) break;
      const qty = Math.min(count, Math.ceil(owed / weight));
      extraParts.push({ name: s.name, qty, harvest: { tier: s.harvest.tier ?? "", elements: [...(s.harvest.elements ?? [])] }, creature: who });
      owed -= qty * weight;
    }

    const grade = gbFinderGrade(rarity, config);
    // The rarity's rung (no longer two above it: the ladder itself climbs
    // now), and a journal's own dc and days on top.
    const cost = gbCraftCost({ ...recipe,
      dcOffset: (Number(recipe.dcOffset) || 0) + grade.dcOffset,
      daysOffset: (Number(recipe.daysOffset) || 0) + grade.daysOffset },
      // Its own worth, never floored (gbTargetPriceGp): at the shipped price
      // scale it is above every floor already, and a GM who lowers the scale
      // means it.
      { tier: "mundane", venue, outputPriceGp: Number(target?.worthGp) || 0, rarity, potion: gbIsPotionTarget(recipe, target) }, config);
    const hasTool = venue !== "self" || owned.has(String(recipe.tools).toLowerCase());
    const enough = n >= 1 && extraHave >= extraNeed;
    const noRecord = !snapshot;
    out.push({
      key: `${held.stack}|${recipe.id}|rare|${who}`,
      recipeId: recipe.id,
      partName: held.name,
      partSignature: { tier: held.harvest.tier ?? "", elements: [...(held.harvest.elements ?? [])] },
      creature: who, partCreature: who,
      tier: "mundane", element: "",
      targetName: target?.name ?? `${kind} ${GB_RARE_FORMS[recipe.form]?.label ?? ""}`.trim(),
      have: n, need: 1, enough,
      tools: recipe.tools, hasTool, unknown: false,
      short: !enough, noTool: !hasTool,
      canStart: enough && hasTool && !noRecord && !!target,
      rare: true, extraNeed, extraHave, extraParts, noRecord, snapshot, kind, rarity,
      // What the item will be, said short (gbBuiltSummary): a compendium
      // potion speaks for itself.
      ...(() => {
        const sum = target?.built && typeof gbBuiltSummary === "function" ? gbBuiltSummary(target) : null;
        return { makesRarity: target?.rarity ?? rarity, makesAttune: !!sum?.attune, makesPower: sum?.power ?? "" };
      })(),
      // A giant's own potion is fetched from the packs, so the window checks
      // they hold it (gbHideMissingPotions).
      potion: recipe.output === "giant-potion",
      ...cost
    });
  }
  return out;
}

/**
 * What a rare-and-above item is worth when nothing gives it a price, for its
 * fee: twice the fee floor (the owner's ruling, 2026-10-04). Never laid over a
 * price its source gives (gbTargetPriceGp).
 */
const GB_CRAFT_WORTH_FLOORS = Object.freeze({ rare: 2000, veryrare: 20000, legendary: 100000 });

/**
 * What the output is worth, for the fee: the price its source gives. That is
 * the shop's own list (gbCuratedPrice, the price its shelves use) for an item
 * the packs hold by name, so Winged Boots cost what they sell for and a Potion
 * of Invisibility the list sells at 200 is not 20,000 to make; else the item's
 * own price. Only an item with no price at all is set by its rarity's floor
 * (GB_CRAFT_WORTH_FLOORS), as is a signature item the list does not know (its
 * 200 or 4,000 is the module's guess, not a source). The owner's ruling,
 * 2026-10-04: "whatever the price was from the source".
 *
 * A found recipe carries what its item was worth when it was found, and a rare
 * part's own item what its rarity is worth: neither is looked up again, and a
 * made-up name ("Young Red Dragon Amulet") is never word-matched against the
 * list. No pack read: this runs for every row of a list that redraws on every
 * tick.
 *
 * @param {object} target  gbRecipeTarget's
 * @param {string} tier
 * @param {string} [rarity]  the item's (gbTargetRarity)
 * @returns {number}
 */
function gbTargetPriceGp(target, tier, rarity = "") {
  const key = String(rarity || target?.rarity || "").toLowerCase().replace(/[\s_-]+/g, "");
  const floor = GB_CRAFT_WORTH_FLOORS[key] ?? 0;
  let worth;
  // Whether a source gave the price: the item's own, or the shop's list.
  let sourced = true;
  if (target && (target.uuid || target.built || ("worthGp" in target && !target.pack))) worth = Number(target.worthGp) || 0;
  else if (tier === "signature") { worth = target?.name?.startsWith("Potion") ? 200 : 4000; sourced = false; }
  else if ("worthGp" in (target ?? {})) worth = Number(target.worthGp) || 0;
  else worth = GB_CRAFT_MUNDANE_PRICES[target?.baseItem ?? target?.name] ?? 10;
  // A magic item the packs hold by name: the shop's price for it.
  if (key && key !== "common" && target?.pack && target?.name && typeof gbCuratedPrice === "function") {
    const ruleset = typeof gbCurrentRuleset === "function" ? gbCurrentRuleset() : "modern";
    const listed = Number(gbCuratedPrice(gbNormalizeName(target.name), ruleset, target.name)) || 0;
    if (listed > 0) { worth = listed; sourced = true; }
  }
  return sourced && worth > 0 ? worth : Math.max(worth, floor);
}

/** The shipped prices of the twelve mundane outputs, read from the packs. */
const GB_CRAFT_MUNDANE_PRICES = Object.freeze({
  leather: 10, hide: 10, studded: 45, scalemail: 50, breastplate: 400, shield: 10,
  dagger: 2, handaxe: 5, spear: 1, greatclub: 0.2,
  Antitoxin: 50, "Potion of Healing": 50, Oil: 1
});

/**
 * The dials a craft is costed with, in the one spread order that respects a
 * GM's own tuning.
 *
 * GB_CRAFT_DEFAULTS first, and that order is the whole point. Its
 * daysUncommon, daysRare, dcUncommon and dcRare exist only so gbCraftCost is
 * total when a config arrives with a rung missing; recipes.js says so beside
 * them. Spread LAST, which is what both call sites did, they overwrote the
 * ladder a GM had tuned, so daysRare = 20 gave 20 days for an upgrade and 10
 * for a craft. Nothing caught it because the fallback numbers are identical
 * to the shipped upgrade defaults, and because the tests passed
 * GB_UPGRADE_DEFAULTS straight in, which no production caller ever did.
 *
 * One function rather than an object literal at each call site: the two had
 * already drifted.
 *
 * @returns {object}
 */
function gbCraftRules() {
  return { ...GB_CRAFT_DEFAULTS, ...gbUpgradeRules(),
    // The one craft dial a GM sees in the settings, so it has the last word.
    selfMaterialsShare: Number(gbSetting("selfMaterialsShare", GB_CRAFT_DEFAULTS.selfMaterialsShare)),
    recipePartsScale: Number(gbSetting("recipePartsScale", GB_CRAFT_DEFAULTS.recipePartsScale)),
    rarePriceScale: Number(gbSetting("rarePriceScale", GB_CRAFT_DEFAULTS.rarePriceScale)) };
}

/** A row's price as the workbench prints it: by hand, it buys materials. */
function gbCraftFeeText(feeGp, venue) {
  return venue === "self" ? gbT("Craft.MaterialsGp", { fee: gbGpText(feeGp) }) : gbT("Card.Fee", { fee: gbGpText(feeGp) });
}

/** Draw every open Workbench and scroll picker again, for a changed "Crafting takes days". */
function gbRedrawWorkbenches() {
  for (const app of foundry.applications?.instances?.values?.() ?? []) {
    if ((typeof GBWorkbench !== "undefined" && app instanceof GBWorkbench) || (typeof GBScribe !== "undefined" && app instanceof GBScribe)
      // The ledger lists the same jobs the Workbench's strip does (0.131.0).
      || app?.id === "grand-bazaar-ledger") app.render();
  }
}

/** A row's days as the workbench prints them: on the clock, how long; off it (v0.118.0), only a suggestion, in words (v0.126.0). */
function gbCraftDaysText(days, clock = true) {
  return clock ? `${days}d` : gbCount("Craft.DaysUsually", days, { days });
}

/**
 * The by-hand check, said once above the list rather than on every row (the
 * owner chose mockup A, 2026-10-16): worded for the clock, and only when some
 * row on the bench rolls (gbCraftMustRoll). The row's own line lists its key
 * part first, so the rule can name it as "the first part listed".
 *
 * @param {Array<{rarity: string}>} rows
 * @param {string} venue
 * @param {boolean} clock
 * @returns {string}
 */
function gbCraftRuleText(rows, venue, clock) {
  if (!(rows ?? []).some(r => gbCraftMustRoll(r.rarity, venue, { clock }))) return "";
  return gbT(clock ? "Craft.RuleClock" : "Craft.RuleNow");
}

/**
 * A part's name without its creature, for a row that names the creature
 * already (v0.127.0): "Flawless Corpse Swallower Keen Eye" is "Flawless Keen
 * Eye" beside "Corpse Swallower". Left whole when the creature is not in it,
 * or when nothing would be left.
 *
 * @param {string} name
 * @param {string} creature
 * @returns {string}
 */
function gbShortPartName(name, creature) {
  const full = String(name ?? "");
  const who = String(creature ?? "").trim();
  if (!who) return full;
  const at = full.toLowerCase().indexOf(who.toLowerCase());
  if (at < 0) return full;
  const short = `${full.slice(0, at)}${full.slice(at + who.length)}`.replace(/\s+/g, " ").trim();
  return short || full;
}

/**
 * What a row takes, naming its creature once (v0.127.0, mockup A): "1 Keen Eye
 * and 4 more Corpse Swallower parts (6 held)", "1 Keen Eye, Corpse Swallower
 * only", or a part's whole name when no creature is named apart from it.
 *
 * @param {object} row  a Workbench row (gbWorkbenchRows)
 * @returns {string}
 */
function gbCraftFromText(row) {
  if (row?.rare) {
    return gbCount("Craft.TakesRare", row.extraNeed ?? 0, { part: gbShortPartName(row.partName, row.creature), need: row.extraNeed ?? 0,
      creature: row.creature ?? "", have: row.extraHave ?? 0 });
  }
  if (row?.partCreature) {
    return gbT("Craft.TakesOnly", { take: row.take ?? row.need ?? 1, part: gbShortPartName(row.partName, row.partCreature), creature: row.partCreature });
  }
  return gbT("Craft.Takes", { take: row?.take ?? row?.need ?? 1, part: row?.partName ?? "" });
}

/** A row's DC, once, beside what it costs (v0.126.0): "DC 20 · 20,000 gp of materials". */
function gbCraftNumbersText({ showDc, dc, feeText }) {
  return [showDc ? `DC ${dc}` : "", feeText ?? ""].filter(Boolean).join(" · ");
}

/**
 * The recipes for the parts from features, each at its item's rarity rung of
 * the GM's crafting ladder, as a found recipe of that rarity would be.
 *
 * @param {object} rules  as gbCraftRules returns them
 * @returns {object[]}
 */
function gbFeatureRecipes(rules) {
  return GB_FEATURE_RECIPES.map(r => (r.rarity ? { ...r, ...gbFinderGrade(r.rarity, rules) } : r));
}

/** The recipes for the parts of a creature's material, graded as the features' are. */
function gbMaterialRecipes(rules) {
  return GB_MATERIAL_RECIPES.map(r => (r.rarity ? { ...r, ...gbFinderGrade(r.rarity, rules) } : r));
}

/**
 * The recipe table this world actually uses.
 *
 * Cached for the life of the window rather than re-read per row: this runs
 * once per render and a journal read per recipe per part would be dozens.
 *
 * @returns {{table: Array, problems: Array}}
 */
function gbWorldRecipes() {
  // The thirteen, the rare crafts, the features' items, the materials' items
  // and the harvest books' signature recipes (each held to its creature): the
  // built-in table. The GM's crafting ladder read once for all of them.
  const rules = gbCraftRules();
  const builtIn = [...GB_RECIPES, ...GB_RARE_RECIPES, ...gbFeatureRecipes(rules), ...gbMaterialRecipes(rules), ...gbBookRecipes(gbHarvestBooks(), rules)];
  const name = String(gbSetting("craftRecipeJournal", "") ?? "").trim();
  // The thirteen and the rare crafts are the built-in table a journal adds to.
  if (!name) return { table: builtIn, problems: [] };

  const entry = game.journal?.getName?.(name);
  if (!entry) return { table: builtIn, problems: [] };

  // The guide page a starter journal opens with is left out (gbJournalText).
  const text = gbJournalText(entry);

  // Read here rather than inside the pure core: recipes.js loads before
  // harvest.js (indices 30 and 33 in module.json), so a direct reference
  // there would only work because this call happens well after every script
  // has loaded. Passed as an argument, gbParseRecipeJournal does not depend
  // on that order, and stays a pure core with no global of its own to reach
  // for.
  // Every part harvesting can yield, statblock parts included (Venom, Silk).
  // And those the world's harvest journal adds: "Werewolf: Entrails" makes Entrails a part (gbRecipeFileKnownParts).
  const knownParts = new Set(typeof gbRecipeFileKnownParts === "function" ? gbRecipeFileKnownParts()
    : typeof gbHarvestPartNames === "function" ? gbHarvestPartNames() : Object.values(GB_HARVEST_BY_TYPE ?? {}).flat().map(r => r.part));
  const { rows, problems } = gbParseRecipeJournal(text, knownParts, GB_DND5E_TOOL_IDS);
  return { table: gbMergeRecipes(builtIn, rows), problems };
}

/**
 * Journal rows whose target the packs do not actually hold.
 *
 * gbParseRecipeJournal validates the id, the parts, the tools, the count, the
 * comma shape and an armour form against GB_ARMOUR_FORMS. A weapon's baseItem
 * and a consumable's name are taken verbatim, so "weapon lonsword" parses
 * happily: the row appears, a player commits, and the failure lands at
 * resolution, where gbCraftSource returns null, gbApplyCraft returns null, the
 * job orphans and the materials are gone. The parser cannot see this, because
 * it is pure and the answer is in a pack. The shell can.
 *
 * Reported here rather than refused here: gbWorldRecipes is synchronous and
 * runs on every render, and a pack read per row per render is what its own
 * comment exists to avoid. The refusal happens once, in gbStartCraft, before
 * anything is taken.
 *
 * Only a GM's own rows are checked. The built-in twelve are proven against the
 * packs in tests/recipes.test.mjs.
 *
 * @param {Array} table  as gbWorldRecipes returns it
 * @returns {Promise<Array<{line: string, reason: string}>>} the shape
 *   gbParseRecipeJournal reports in, so gbDiagRecipes displays it unchanged
 */
async function gbUnresolvableRecipes(table) {
  const problems = [];

  for (const recipe of table ?? []) {
    if (!recipe?.fromJournal) continue;

    // A signature consumable's name is built from the element rather than
    // from anything a GM typed, so only a weapon has a second target worth
    // checking. "fire" is a stand-in for an element the other two ignore.
    const tiers = recipe.output === "weapon" ? ["mundane", "signature"] : ["mundane"];

    for (const tier of tiers) {
      const target = gbRecipeTarget(recipe, tier, "fire");
      if (!target) continue;

      try {
        if (await gbCraftIndexHit(target)) {
          // There, but a shop's fee is half of what it is worth, and a line
          // written by hand without `worth` is worth nothing to it.
          if (target.uuid && !(Number(target.worthGp) > 0)) {
            problems.push({ line: recipe.id, reason: `${target.name} has no worth, so a workshop makes it for nothing: add "worth N"` });
          }
          continue;
        }
      } catch (err) {
        console.warn(`Angel's Emporium | could not check the recipe "${recipe.id}":`, err);
        continue;
      }

      problems.push({
        line: recipe.id,
        // A found recipe names no pack: its item was in one, and that pack's
        // module is the likely thing to have gone.
        reason: target.uuid
          ? `the item it makes, ${target.name}, is gone (is its module still on?)`
          : `nothing in ${target.pack} is called "${gbMundaneName(target)}"`
      });
    }
  }
  return problems;
}

/**
 * Every job this actor could start at this venue.
 *
 * Built in one place because it is built twice: once for the window a player
 * is looking at, and once on the GM's client when that player's Start press
 * arrives over the socket. The GM rebuilds rather than trusting the row in the
 * message, so a commit can only ever be a job the actor really can start, with
 * this world's own numbers.
 *
 * @param {Actor} actor
 * @param {Actor|null} [merchant]  null when crafting in downtime
 * @returns {Array} rows, as gbWorkbenchRows returns
 */
/**
 * The tools a character can work with: the sheet's tool list, and every tool
 * in the bag, by its base item (dnd5e's id, "alchemist") or, for one with
 * none, by a name matching a dnd5e tool's ("Smith's Tools"). Holding the kit
 * is enough: dnd5e rolls a tool check with or without proficiency. The owner,
 * 2026-10-13: a character carrying Alchemist's Supplies with no proficiency
 * entry was told the Workbench needed them.
 *
 * @param {Actor|object|null} actor
 * @returns {string[]} tool ids
 */
function gbHeldTools(actor) {
  const ids = new Set(Object.keys(actor?.system?.tools ?? {}));
  const byName = new Map(Object.keys(CONFIG?.DND5E?.tools ?? {})
    .map(id => [String(gbToolLabel(id) ?? "").trim().toLowerCase(), id]).filter(([label]) => label));
  for (const item of actor?.items ?? []) {
    if (item?.type !== "tool") continue;
    const base = String(item.system?.type?.baseItem ?? "").trim();
    const id = base || byName.get(String(item.name ?? "").trim().toLowerCase());
    if (id) ids.add(id);
  }
  return [...ids];
}

function gbWorkbenchRowsFor(actor, merchant = null) {
  if (!actor) return [];

  const theme = merchant
    ? gbResolveTheme(gbShopData(merchant)?.themeId, gbSetting("themeOverrides", {}))
    : null;

  return gbWorkbenchRows({
    carried: gbHarvestedComponents(actor),
    theme, venue: merchant ? "shop" : "self",
    tools: gbHeldTools(actor),
    table: gbWorldRecipes().table,
    config: gbCraftRules(),
    hideFar: !!gbSetting("foundRecipesNear", true),
    known: gbDiscoveryKnown(actor),
    ceiling: merchant ? gbCommissionCeiling(gbShopData(merchant), gbWealthTable()) : ""
  }).map(row => gbWithNeeds(actor, row));
}

/** A found or book item's base item, by uuid, once read ("" for none). See gbCraftBaseOf. */
const GB_CRAFT_BASES = new Map();

/**
 * A found or book item's base item: dnd5e's id of the plain weapon, armour or
 * shield it is a magic version of ("Spear +3": spear), read from the item
 * once and remembered. "" when it is none of those, or has no base.
 *
 * @param {string} uuid
 * @returns {Promise<string>}
 */
async function gbCraftBaseOf(uuid) {
  const key = String(uuid ?? "");
  if (!key) return "";
  if (GB_CRAFT_BASES.has(key)) return GB_CRAFT_BASES.get(key);
  let doc;
  // A read that failed (a module off for now) is not remembered: next time asks again.
  try { doc = await fromUuid(key); } catch { return ""; }
  const base = gbBaseItemOf(doc);
  GB_CRAFT_BASES.set(key, base);
  return base;
}

/** The plain weapon, armour or shield an item (or an index entry) is a magic version of: dnd5e's id, or "". */
function gbBaseItemOf(entry) {
  const kind = gbUpgradeCategory(entry?.system?.type?.value, entry?.type);
  return ["weapon", "armour", "shield"].includes(kind) ? String(entry?.system?.type?.baseItem ?? "") : "";
}

/** GB_CRAFT_BASES's key for a pack's item by name. */
function gbCraftBaseKey(pack, name) {
  return `${pack ?? ""}|${name ?? ""}`;
}

/**
 * A book's magic item's base item ("Spear +3", "Dragon Scale Mail"), read
 * from the pack's index by name, as gbCraftIndexHit finds it, once. A pack
 * that cannot be read is not remembered.
 *
 * @param {string} packId
 * @param {string} name
 * @returns {Promise<string>}
 */
async function gbCraftBaseOfPack(packId, name) {
  if (!packId || !name) return "";
  const key = gbCraftBaseKey(packId, name);
  if (GB_CRAFT_BASES.has(key)) return GB_CRAFT_BASES.get(key);
  const pack = game.packs?.get?.(packId);
  if (!pack) return "";
  let index;
  try { index = await pack.getIndex({ fields: ["system.type.value", "system.type.baseItem"] }); } catch { return ""; }
  const base = gbBaseItemOf(index?.find?.(e => e?.name === name));
  GB_CRAFT_BASES.set(key, base);
  return base;
}

/** Read the base item of every rare-and-above found item this actor could craft here, before its rows are drawn. */
async function gbWarmCraftBases(actor, merchant = null) {
  for (const row of gbWorkbenchRowsFor(actor, merchant)) {
    if (row.components && row.itemUuid && !GB_CRAFT_BASES.has(row.itemUuid)) await gbCraftBaseOf(row.itemUuid);
    const packed = row.packItem;
    if (row.components && packed && !GB_CRAFT_BASES.has(gbCraftBaseKey(packed.pack, packed.name))) await gbCraftBaseOfPack(packed.pack, packed.name);
  }
}

/** The kinds of loot that are a craft's components: a gem, an ingot, a trade good, art, treasure. Never junk or gear. */
const GB_COMPONENT_LOOT = new Set(["gem", "material", "trade", "art", "treasure"]);

/**
 * A gem, a metal's bar or ore, a dust or a reagent, by its name: what counts
 * as a component outside Loot's own kinds (v0.119.0). The owner's sheets keep
 * a Bloodstone as untyped loot, a Silver Ingot as a trinket, Diamond Dust as a
 * consumable.
 */
const GB_COMPONENT_NAME = /\b(gems?|gemstones?|jewels?|crystals?|agate|amber|amethysts?|aquamarine|azurite|beryl|bloodstones?|carnelian|chalcedony|chrysoberyl|chrysoprase|citrine|coral|diamonds?|emeralds?|garnets?|hematite|jacinth|jade|jasper|jet|lapis|malachite|moonstones?|obsidian|onyx|opals?|pearls?|peridot|quartz|rub(?:y|ies)|sapphires?|sardonyx|spinel|topaz|tourmaline|turquoise|zircon|ingots?|bars?|nuggets?|ores?|dust|powder|salts?|reagents?|essences?|ichor|resin|sulph?ur|quicksilver|mercury)\b/i;
/** Worn things and a caster's focus: never spent as a component, however they are named (a paladin's silver holy symbol). */
const GB_COMPONENT_NEVER = /\b(amulets?|rings?|necklaces?|lockets?|pendants?|brooch(?:es)?|bracelets?|circlets?|crowns?|tiaras?|earrings?|symbols?|focus|rods?|staffs?|staves|wands?|orbs?|pouch(?:es)?|kits?|tools?)\b/i;
/** Kinds of thing that are never a component: potions and scrolls, ammunition and food, armour, clothing, junk and gear. */
const GB_COMPONENT_NEVER_KIND = new Set(["potion", "poison", "scroll", "wand", "rod", "ammo", "food", "junk", "gear",
  "light", "medium", "heavy", "natural", "shield", "clothing", "vehicle"]);

/**
 * Whether a thing in the bag is a craft's component (not yet asking whether
 * this craft takes it as its own part):
 * - a harvested part;
 * - loot of a component kind (GB_COMPONENT_LOOT);
 * - or, since v0.119.0, untyped loot, equipment or a consumable named as a gem,
 *   an ingot or ore, a dust or a reagent, so long as it is not jewellery or a
 *   focus, not worn or attuned, not magic, and not a potion, armour or the like.
 */
function gbIsComponentThing(i) {
  if (i?.getFlag?.(GB_ID, "harvest")?.part) return true;
  const type = String(i?.type ?? ""), kind = String(i?.system?.type?.value ?? "");
  if (type === "loot" && GB_COMPONENT_LOOT.has(kind)) return true;
  if (!["loot", "equipment", "consumable"].includes(type) || GB_COMPONENT_NEVER_KIND.has(kind)) return false;
  if (i.system?.equipped || i.system?.attuned || gbIsMagicThing(i)) return false;
  const name = String(i.name ?? "");
  if (type !== "loot" && GB_COMPONENT_NEVER.test(name)) return false;
  return GB_COMPONENT_NAME.test(name);
}

/**
 * What a bag offers as a craft's components (gbIsComponentThing), wherever
 * the sheet keeps them, a backpack included; never the parts this craft takes
 * or a spoiled one. Each stack with how many it holds: components count by
 * the unit.
 *
 * @param {Actor} actor
 * @param {object} row
 * @returns {Array<{id: string, name: string, qty: number, priceGp: number, magic: boolean}>}
 */
function gbComponentCandidates(actor, row) {
  const taken = new Set([row?.partName, ...(row?.extraParts ?? []).map(p => p?.name)].filter(Boolean).map(n => gbNormalizeName(n)));
  const gp = (i) => (Number(i.system?.price?.value) || 0) * (GB_DENOMINATION_IN_GP[i.system?.price?.denomination ?? "gp"] ?? 1);
  return [...(actor?.items ?? [])]
    .filter(i => (Number(i?.system?.quantity) || 0) > 0 && !taken.has(gbNormalizeName(i.name))
      && !i.getFlag?.(GB_ID, "harvest")?.spoiled && gbIsComponentThing(i))
    .map(i => ({ id: String(i.id), name: String(i.name), qty: Number(i.system?.quantity) || 1, priceGp: gp(i), magic: gbIsMagicThing(i) }))
    .sort((a, b) => Number(a.magic) - Number(b.magic) || b.priceGp - a.priceGp || a.name.localeCompare(b.name));
}

/**
 * The components the Workbench takes for a craft, picked for the player (the
 * owner, 2026-10-13: "it shouldn't ask at all"): the cheapest plain things
 * first, then parts, a plain part before a magic one, magic loot last; never
 * the part the craft is made from. null when the bag holds too few.
 *
 * @param {Actor} actor
 * @param {object} row
 * @returns {Array<{id: string, qty: number}>|null}
 */
function gbAutoComponents(actor, row) {
  const n = Number(row?.components) || 0;
  if (!n) return [];
  const items = new Map([...(actor?.items ?? [])].map(i => [String(i.id), i]));
  const rank = (c) => {
    const part = !!items.get(c.id)?.getFlag?.(GB_ID, "harvest")?.part;
    return part ? (c.magic ? 2 : 1) : (c.magic ? 3 : 0);
  };
  const pool = gbComponentCandidates(actor, row)
    .sort((a, b) => rank(a) - rank(b) || a.priceGp - b.priceGp || a.name.localeCompare(b.name));
  const out = [];
  let left = n;
  for (const c of pool) {
    if (left <= 0) break;
    const take = Math.min(c.qty, left);
    out.push({ id: c.id, qty: take });
    left -= take;
  }
  return left > 0 ? null : out;
}

/** What gbAutoComponents will take, as the row says it ("Uses Bloodstone x2, Diamond"), or "" when the bag is short. */
function gbAutoComponentsText(actor, row) {
  const picks = gbAutoComponents(actor, row);
  if (!picks?.length) return "";
  const pool = gbComponentCandidates(actor, row);
  const things = picks.map(p => { const c = pool.find(x => x.id === p.id); return p.qty > 1 ? `${c?.name} x${p.qty}` : String(c?.name ?? ""); });
  return gbT("Craft.Uses", { things: gbListWords(things) });
}

/**
 * The plain item of this base an actor carries: never a magic one, never one
 * at the Forge (a commission's), and a spare before the one worn or wielded.
 * null when there is none.
 */
function gbFindBaseItem(actor, baseItem) {
  if (!baseItem) return null;
  const fits = [...(actor?.items ?? [])].filter(i => (i?.type === "weapon" || i?.type === "equipment")
    && String(i.system?.type?.baseItem ?? "") === String(baseItem) && !gbIsMagicThing(i)
    && !(i.getFlag?.(GB_ID, "commission") ?? i.flags?.[GB_ID]?.commission));
  return fits.find(i => !i.system?.equipped) ?? fits[0] ?? null;
}

/**
 * A pick of components as the craft reads it: each stack once, by id, with
 * how many of it (a bare id is one), never more than the stack holds, and
 * only what the pool offers.
 *
 * @param {Array<string|{id: string, qty: number}>} picked
 * @param {Array<{id: string, qty: number}>} pool  gbComponentCandidates's
 * @returns {Array<{id: string, qty: number}>}
 */
function gbPickedComponents(picked, pool) {
  const out = new Map();
  for (const p of picked ?? []) {
    const id = String(typeof p === "object" && p ? p.id : p ?? "");
    const offer = (pool ?? []).find(c => c.id === id);
    if (!offer) continue;
    const want = typeof p === "object" && p ? Math.floor(Number(p.qty) || 0) : 1;
    if (want <= 0) continue;
    out.set(id, Math.min(offer.qty, (out.get(id) ?? 0) + want));
  }
  return [...out].map(([id, qty]) => ({ id, qty }));
}

/** How many components a pick comes to (gbPickedComponents), counted by the unit. */
function gbPickedUnits(picked, pool) {
  return gbPickedComponents(picked, pool).reduce((sum, p) => sum + p.qty, 0);
}

/**
 * Choose a rare craft's components from the bag (gbComponentCandidates): a
 * small window of what counts, ticked by the player, exactly as many as the
 * craft needs. Magic is marked, and only ever used when ticked.
 *
 * @param {Actor} actor
 * @param {object} row
 * @returns {Promise<string[]|null>} item ids, or null when the player stepped away
 */
async function gbPickComponents(actor, row) {
  const n = Number(row?.components) || 0;
  const pool = gbComponentCandidates(actor, row);
  const esc = (v) => foundry.utils.escapeHTML?.(String(v ?? "")) ?? String(v ?? "");
  // A single thing is ticked; a stack says how many of it.
  const pick = (c) => (c.qty > 1
    ? `<input type="number" name="component-qty" data-id="${esc(c.id)}" min="0" max="${Math.min(c.qty, n)}" value="0" step="1">`
    : `<input type="checkbox" name="component" value="${esc(c.id)}">`);
  const content = `<p class="gb-note">${esc(gbCount("Craft.PickHint", n))}</p><div class="gb-pick-components">${pool.map(c =>
    `<label class="gb-pick">${pick(c)} <span>${esc(c.name)}${c.qty > 1 ? ` x${c.qty}` : ""}</span>` +
    `<small class="gb-pick-meta">${c.magic ? `${esc(gbT("Craft.PickMagic"))} · ` : ""}${esc(gbMoneyText(c.priceGp))}</small></label>`).join("")}</div>`;
  const chosen = await gbDialog.wait({
    window: { title: gbCount("Craft.PickTitle", n, { item: row.targetName }) },
    classes: ["grand-bazaar", "gb-pick-dialog"],
    content,
    buttons: [
      { action: "start", label: gbT("Craft.StartWith"), default: true,
        callback: (event, button) => [
          ...[...button.form.querySelectorAll('input[name="component"]:checked')].map(i => ({ id: i.value, qty: 1 })),
          ...[...button.form.querySelectorAll('input[name="component-qty"]')].map(i => ({ id: i.dataset.id, qty: Math.floor(Number(i.value) || 0) }))
            .filter(p => p.qty > 0)] },
      { action: "cancel", label: gbT("Craft.PickCancel") }
    ],
    rejectClose: false
  });
  if (!Array.isArray(chosen)) return null;
  if (gbPickedUnits(chosen, pool) !== n) { gbWarn("Craft.PickCount", { count: n }); return null; }
  return gbPickedComponents(chosen, pool);
}

/** A row with what its bag holds of its needs (gbComponentCandidates, gbFindBaseItem): it starts only with them. */
function gbWithNeeds(actor, row) {
  const n = Number(row?.components) || 0;
  if (!n && !row?.baseItem) return { ...row, hasBase: true, hasComponents: true };
  const base = row.baseItem ? gbFindBaseItem(actor, row.baseItem) : null;
  const hasBase = !row.baseItem || !!base;
  const hasComponents = gbComponentCandidates(actor, row).reduce((sum, c) => sum + c.qty, 0) >= n;
  return { ...row, hasBase, baseName: base?.name ?? "", hasComponents, canStart: !!row.canStart && hasBase && hasComponents };
}

// ── Discovering recipes, in chat ─────────────────────────────────────────

/**
 * The special recipes a player's character has discovered, or null when none
 * are held back from it: an NPC, a merchant, a rehearsal's throwaway, or the
 * setting off.
 *
 * @param {Actor} actor
 * @returns {Set<string>|null}
 */
function gbDiscoveryKnown(actor) {
  if (!gbSetting("discoverRecipes", true) || !gbStudyGated(actor)) return null;
  return new Set(actor.getFlag?.(GB_ID, "knownRecipes") ?? []);
}

/**
 * What this character could study now (gbDiscoveryCandidates), each part's
 * creature type found where it can be. A part studied before is offered while
 * it holds a recipe not yet known: a study spends no try (the owner,
 * 2026-10-15: "only a nat 1 uses the part"), so tries kept from before do not
 * lock it. A size up keeps its own (gbStudyTryKey(creature, "size up")).
 */
function gbStudyCandidatesOf(actor) {
  const carried = gbHarvestedComponents(actor).map(stack => {
    const harvest = stack.harvest ?? {};
    if (harvest.type || harvest.rare?.type) return stack;
    // A part cut before parts recorded their type: its creature, if the world
    // has it, read as the harvest reads it ("Undead (Draugr)" is undead).
    const kind = game.actors?.getName?.(harvest.creature)?.system?.details?.type;
    const type = kind ? String(gbHarvestType(kind.value, kind.custom)?.type ?? "") : "";
    return { ...stack, harvest: { ...harvest, type } };
  });
  const table = gbWorldRecipes().table.map(recipe => {
    if (recipe.output !== "item" || recipe.rarity) return recipe;
    let rarity = "";
    try { rarity = String(fromUuidSync(recipe.uuid, { strict: false })?.system?.rarity ?? ""); } catch { rarity = ""; }
    return rarity ? { ...recipe, rarity } : recipe;
  });
  return gbDiscoveryCandidates({ carried, table, config: gbCraftRules(), skills: gbDiscoverySkillMap(gbSetting("discoverySkillMap", {})),
    known: gbDiscoveryKnown(actor) ?? new Set(), studied: [] });
}

/**
 * What this character could study now (gbStudyCandidatesOf), less a giant's
 * potion the packs do not hold: the Workbench would never offer to make it,
 * so a study never teaches it (gbHideMissingPotions).
 *
 * @param {Actor} actor
 * @returns {Promise<Array>}
 */
async function gbStudyCandidatesReady(actor) {
  const seen = new Map();
  const out = [];
  for (const c of gbStudyCandidatesOf(actor)) {
    const recipes = [];
    for (const r of c.recipes) {
      if (!r.potion || await gbPackHolds({ name: r.name, pack: GB_PACK_MAGIC }, seen)) recipes.push(r);
    }
    if (recipes.length) out.push({ ...c, recipes });
  }
  return out;
}

/**
 * Whether the packs hold an item, asked once per pack and name in `seen` (a
 * Map kept for one listing); a pack that cannot be read holds nothing.
 *
 * @param {{name: string, pack: string}} look
 * @param {Map<string, Promise<boolean>>} seen
 * @returns {Promise<boolean>}
 */
function gbPackHolds(look, seen) {
  const key = `${look.pack}|${look.name}`;
  if (!seen.has(key)) {
    seen.set(key, Promise.resolve().then(() => gbCraftIndexHit(look)).then(Boolean, (err) => {
      console.warn("Angel's Emporium | could not read the packs for an item a recipe makes:", err);
      return false;
    }));
  }
  return seen.get(key);
}

/** Who a study's cards go to: the character's players and every GM. */
function gbStudyWhisper(actor) {
  return [...(game.users ?? [])].filter(u => u.isGM || actor?.testUserPermission?.(u, "OWNER")).map(u => u.id);
}

/** A skill's name, as the system writes it. */
function gbStudySkillName(skill) {
  const label = CONFIG.DND5E?.skills?.[skill]?.label;
  return label ? game.i18n.localize(label) : gbLabel("StudySkill", skill, skill);
}

const gbStudyParts = (names) => encodeURIComponent(JSON.stringify(names ?? []));

/**
 * The Epic Roll's title for a study: the table's own voice, and then what it is
 * (playtest, 0.130.0: "A galdr half-remembered" flashed past with nothing
 * naming the study or the skill).
 *
 * @param {string} title  the discovery wording's title, filled
 * @param {string} skillName
 * @returns {string}
 */
function gbStudyRollLabel(title, skillName) {
  const what = gbT("Study.RollLabel", { skill: skillName });
  return title ? `${title} (${what})` : what;
}

/**
 * A skill's lines for this world (gbDiscoveryWords), each filled in for a
 * card and escaped: a GM's words are shown as written, never as markup.
 */
function gbStudyVoice(skill, values) {
  const words = gbDiscoveryWords(skill, gbSetting("discoveryWording", {}));
  return (line) => gbEscapeHtml(gbDiscoveryFill(words[line], { skill: gbStudySkillName(skill), ...values }));
}

/**
 * What a character could study now, by creature (the owner, 2026-10-15: the
 * Workbench's Study "will ask you what items", a creature's parts studied
 * together): each with the skill that knows it, its parts, their tries, and
 * its lines in that skill's voice (escaped, gbStudyVoice). The parts are
 * named, never the recipes.
 *
 * @param {Actor} actor
 * @returns {Promise<Array<{creature: string, skill: string, parts: string[], tries: string[], words: object}>>}
 */
async function gbStudyGroups(actor) {
  const groups = new Map();
  for (const c of await gbStudyCandidatesReady(actor)) {
    const key = `${c.creature || c.partName}|${c.skill}`;
    const g = groups.get(key) ?? { creature: c.creature || c.partName, skill: c.skill, parts: [], tries: [], count: 0, dcs: new Set() };
    g.parts.push(c.partName);
    g.tries.push(...(c.tries ?? []));
    g.count += c.recipes.length;
    for (const r of c.recipes) g.dcs.add(r.dc);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.creature.localeCompare(b.creature)).map(g => {
    const say = gbStudyVoice(g.skill, { actor: actor.name, parts: gbListWords(g.parts), count: g.count });
    // What is left (v0.123.0): the next DC and how many tiers, or the wait for a long rest.
    const dcs = [...g.dcs].sort((a, b) => a - b);
    const resting = gbStudyResting(actor, g.creature);
    const line = resting ? gbT("Study.BenchResting", { creature: g.creature })
      : gbCount("Study.BenchNext", dcs.length, { creature: g.creature, dc: dcs[0] });
    return { creature: g.creature, skill: g.skill, parts: g.parts, tries: g.tries, resting, nextDc: dcs[0], tiers: dcs.length, line,
      words: { title: say("title"), text: say("text"), button: say("button") } };
  });
}

/**
 * The Workbench's Study: one creature's parts go straight to the roll (an
 * Epic Roll, gbStudy); with more than one creature, the player is asked
 * which. Nothing to study is said, not shown as an empty window.
 *
 * @param {Actor} actor
 * @param {{choose?: function}} [opts]  asks which group; resolves one, or null
 * @returns {Promise<object|null>} the group studied
 */
async function gbStudyFromBench(actor, { choose = gbChooseStudy } = {}) {
  const groups = await gbStudyGroups(actor);
  if (!groups.length) { gbInfo("Study.Nothing", { actor: actor?.name ?? "" }); return null; }
  // A creature whose study was missed waits for a long rest; if all do, say so.
  const ready = groups.filter(g => !g.resting);
  if (!ready.length) { gbInfo("Study.AllResting", { actor: actor?.name ?? "", creatures: gbListWords(groups.map(g => g.creature)) }); return null; }
  const pick = ready.length === 1 ? ready[0] : await choose(actor, ready);
  if (!pick) return null;
  await gbStudy(actor.uuid, pick.skill, pick.parts);
  return pick;
}

/** Which creature's parts to study: each with its lines and its parts, a button apiece, and Not now. */
async function gbChooseStudy(actor, groups) {
  const content = groups.map(g => `<div class="gb-study-choice"><p><strong>${g.words.title}</strong></p><p>${g.words.text}</p>`
    + `${g.line ? `<p class="gb-study-next">${gbEscapeHtml(g.line)}</p>` : ""}</div>`).join("");
  const picked = await gbDialog.wait({
    window: { title: gbT("Study.Choose", { actor: actor?.name ?? "" }) }, rejectClose: false, content,
    buttons: [...groups.map((g, i) => ({ action: `g${i}`, label: `${g.creature} (${gbStudySkillName(g.skill)})` })),
      { action: "none", label: gbT("Study.NotNow"), act: false }]
  });
  const n = /^g(\d+)$/.exec(String(picked ?? ""));
  return n ? groups[Number(n[1])] ?? null : null;
}

/** A word to the character's connected players (never a chat card): new parts to study, or tries given back. */
function gbStudyTellOwners(actor, key, data = {}) {
  for (const u of [...(game.users ?? [])]) {
    if (u.isGM || !u.active || !actor?.testUserPermission?.(u, "OWNER")) continue;
    gbTellUser(u.id, "info", key, { actor: actor.name, ...data });
  }
}

/** The players who own a character, online or not: who hears that it could study. */
function gbStudyNoticeTo(actor) {
  return [...(game.users ?? [])].filter(u => !u.isGM && actor?.testUserPermission?.(u, "OWNER")).map(u => u.id);
}

/** The card that says a character could study, and opens its Workbench. */
function gbStudyNoticeHtml(actor, parts, guideLink = "") {
  return `<div class="grand-bazaar-report">${gbEscapeHtml(gbT("Study.New", { actor: actor.name, parts }))}`
    + `<div><button type="button" class="gb-open-workbench" data-actor="${gbEscapeHtml(actor.uuid)}">`
    + `<i class="fas fa-hammer"></i> ${gbEscapeHtml(gbT("Study.OpenWorkbench"))}</button></div>${guideLink}</div>`;
}

/**
 * Whisper the card to the character's owners. Nobody owns it but the GM: a
 * notice, as before, since a whisper to nobody is a card for the GM alone.
 */
async function gbStudyNotice(actor, parts) {
  const to = gbStudyNoticeTo(actor);
  if (!to.length) return;
  try {
    // The world's first study card links the players' guide (0.135.0).
    const link = typeof gbPlayersGuideLinkOnce === "function" ? await gbPlayersGuideLinkOnce("study") : "";
    await ChatMessage.create({ speaker: { alias: GB_TITLE }, whisper: to, content: gbStudyNoticeHtml(actor, parts, link) });
  } catch (err) {
    console.warn("Angel's Emporium | the study card could not be posted:", err);
    gbStudyTellOwners(actor, "Study.New", { parts });
  }
}

/** One learned recipe, written as a harvest book writes it: name, what it takes, tool, rarity, its own line. */
function gbStudyEntry(recipe, part, book) {
  const tag = recipe.book ? gbT("Study.Own") : recipe.rare ? gbT("Study.RarePart") : "";
  const takes = recipe.rare ? gbT("Study.FromRare", { part, need: recipe.extraNeed ?? 0 }) : gbT("Study.From", { part, need: recipe.need ?? 1 });
  const rarity = typeof GB_BOOK_RARITY_WORDS === "object" ? GB_BOOK_RARITY_WORDS[recipe.rarity] ?? "" : "";
  // The tool as the harvest books name it ("Glassblower's Tools").
  const tool = typeof gbBookToolName === "function" ? gbBookToolName(recipe.tools) : gbToolLabel(recipe.tools);
  const facts = [takes, tool, rarity].filter(Boolean).join(" · ");
  const lore = recipe.book ? (book?.recipes ?? []).find(r => r.makes === recipe.name)?.lore ?? "" : "";
  return `<li><b>${gbEscapeHtml(recipe.name)}</b>${tag ? `<span class="gb-saga-tag">${gbEscapeHtml(tag)}</span>` : ""}`
    + `<br><span>${gbEscapeHtml(facts)}</span>${lore ? `<br><em>${gbEscapeHtml(lore)}</em>` : ""}</li>`;
}

/**
 * The study itself, as a climb (the owner, 2026-10-15: "pick the easiest then
 * going further to the hardest"): each roll aims at the easiest of the parts'
 * recipes not yet learned. Met, that tier is learned and the player may roll
 * for the next or stop. A miss ends the climb and costs nothing: the parts can
 * be studied again. Only a natural 1 uses a part ("only a nat 1 uses the part
 * and destroys it"): one of the parts it was reading is ruined, and that roll
 * learns nothing. One card at the end names everything learned on the way
 * (and nothing missed), to the character's players and the GM.
 *
 * @param {string} actorUuid
 * @param {string} skill
 * @param {string[]} partNames
 * @param {{climbId?: string|null, step?: "roll"|"stop"}} [opts]  an answer to the climb's question: which climb, and whether to go on
 */
async function gbStudy(actorUuid, skill, partNames, { climbId = null, step = "roll" } = {}) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  if (!actor.isOwner) { gbWarn("Study.OnlyOwner", { actor: actor.name }); return; }
  // A player's press goes to a GM (the owner, 2026-10-15: it "should also be
  // an Epic Roll"). An Epic Roll is hosted and concluded on a GM's client; the
  // player still rolls their own dice in it, and the GM's client writes what
  // was learned.
  if (!game.user?.isGM) {
    gbAskGM(GB_STUDY_REQUEST, { actorUuid: actor.uuid, skill, parts: [...(partNames ?? [])].map(String), climbId, step },
      { asked: step === "stop" ? null : "Study.Asked" });
    return;
  }
  // One study at a time for a character: a second press waits for the first,
  // then aims at whatever is left.
  return gbOneAtATime(`study:${actor.uuid}`, () => gbStudyNow(actor, skill, partNames, { climbId, step }));
}

/** The GM's side of a player's study: only for a character the sender owns (gbFromRequest). */
async function gbOnStudyRequest(data, senderId = null) {
  if (data?.kind !== GB_STUDY_REQUEST) return;
  // Not where this world does not play crafting (0.140.0), whatever a client
  // sends; the one who sent it is told why (0.143.0).
  if (!gbPlaysOn("craft")) { gbTellUser(senderId, "warn", "Plays.Off.Craft"); return; }
  const asked = await gbFromRequest(data, senderId);
  if (!asked) return;
  const { actor, user } = asked;
  const parts = Array.isArray(data.parts) ? data.parts.map(String) : [];
  return gbOneAtATime(`study:${actor.uuid}`, () => gbStudyNow(actor, String(data.skill ?? ""), parts,
    { requestedBy: user.id, climbId: data.climbId ? String(data.climbId) : null, step: data.step === "stop" ? "stop" : "roll" }));
}

/**
 * The climb waiting on its question, kept on the character (v0.123.0), so a
 * GM's client reloading loses nothing: what it has learned, who was asked,
 * and the next DC. Written only by a GM's client; the question sent to the
 * player carries its id and the names learned, never the list.
 *
 * @param {Actor} actor
 * @returns {object|null}
 */
function gbStudyWaiting(actor) {
  const climb = actor?.getFlag?.(GB_ID, "studyClimb");
  return climb && typeof climb.id === "string" && climb.id ? climb : null;
}

/** A word for whoever pressed: a player over the socket, or this screen. */
function gbStudySay(userId, level, key, data = {}) {
  if (userId) gbTellUser(userId, level, key, data);
  else if (level === "warn") gbWarn(key, data);
  else gbInfo(key, data);
}

/**
 * Whether a missed study rests a creature's parts until a long rest (v0.123.0,
 * the setting "A missed study waits for a long rest").
 */
function gbStudyRests() {
  return gbSetting("studyAfterRest", true) !== false;
}

/** The key a creature's parts rest under, written as its tries are (gbStudyTryKey). */
function gbStudyRestKey(creature) {
  return gbStudyTryKey(creature, "rest");
}

/** Whether a creature's parts are resting for this character, waiting on a long rest. */
function gbStudyResting(actor, creature) {
  return gbStudyRests() && (actor?.getFlag?.(GB_ID, "studyRest") ?? []).includes(gbStudyRestKey(creature));
}

/** A missed study: those creatures' parts rest until a long rest, when the setting says so. */
async function gbStudyRest(actor, studying) {
  if (!gbStudyRests()) return false;
  const keys = studying.map(c => gbStudyRestKey(c.creature || c.partName));
  await actor.setFlag(GB_ID, "studyRest", [...new Set([...(actor.getFlag(GB_ID, "studyRest") ?? []), ...keys])]);
  return true;
}

/**
 * A long rest, on the client that took it: what a missed study rested may be
 * studied again.
 *
 * @param {Actor} actor
 * @param {{longRest?: boolean}} result  dnd5e's rest result
 */
async function gbOnRestCompleted(actor, result) {
  if (!result?.longRest || !actor?.isOwner) return;
  if (!(actor.getFlag?.(GB_ID, "studyRest") ?? []).length) return;
  await actor.setFlag(GB_ID, "studyRest", []);
}

/** The flags a Workbench's study shows: what is known, what waits for a rest, a climb waiting on its question. */
const GB_STUDY_SHOWN = Object.freeze(["knownRecipes", "studyRest", "studyClimb", "studied"]);

/**
 * A character's study changed (on the GM's client, as a roll or a rest is
 * written): an open Workbench draws its lines again, so a player's bench says
 * what is left now, not what was left when they pressed Study (review,
 * 2026-10-15).
 *
 * @param {Actor} actor
 * @param {object} changes  the update's changes
 */
function gbOnStudyFlagsChanged(actor, changes) {
  const flags = changes?.flags?.[GB_ID];
  if (!flags || !GB_STUDY_SHOWN.some(k => k in flags || `-=${k}` in flags)) return;
  gbRedrawWorkbenches();
}

/** The study's hooks: a long rest lifts a missed study's wait; a change to what is studied redraws the bench. */
function gbRegisterStudyHooks() {
  Hooks.on("dnd5e.restCompleted", gbOnRestCompleted);
  Hooks.on("updateActor", gbOnStudyFlagsChanged);
}

/**
 * gbStudy, once it is this character's turn, on a GM's client. The roll and
 * the climb's question are handed in only by a rehearsal (v0.128.0), which
 * plays a study with no dice and no window; otherwise the world's own.
 */
async function gbStudyNow(actor, posted, partNames, { requestedBy = null, climbId = null, step = "roll", roll = null, offer = null } = {}) {
  const ask = offer ?? gbStudyOfferNext;
  const waiting = gbStudyWaiting(actor);
  let sofar = [];
  if (climbId) {
    // An answer: believed only for the question waiting, from whoever was
    // asked. One that has lapsed says so, rather than nothing happening.
    if (!waiting || waiting.id !== climbId || (waiting.requestedBy ?? null) !== requestedBy) {
      // A Stop (or a closed window) needs no word: there was nothing left to stop.
      if (step !== "stop") gbStudySay(requestedBy, "warn", "Study.Lapsed", { actor: actor.name });
      return;
    }
    await actor.setFlag(GB_ID, "studyClimb", null);
    if (step === "stop") { await gbStudyCard(actor, waiting.skill, waiting.parts, waiting.learned, { stopped: true }); return; }
    ({ skill: posted, parts: partNames, learned: sofar } = waiting);
  } else if (waiting && gbStudySameParts(waiting.parts, partNames)) {
    // A fresh press of the same parts while the question waits (a second
    // press, a reload, the GM): asked again, of whoever pressed now, never
    // rolled past.
    const again = { ...waiting, requestedBy };
    await actor.setFlag(GB_ID, "studyClimb", again);
    if (ask(actor, again) === false) await gbStudyStopFor(actor, again);
    return;
  } else if (waiting) {
    // Other parts picked: that climb stops there, its card naming what it
    // learned, and these are studied. Unless these wait for a long rest: then
    // the press is refused first, and the waiting climb is left as it was.
    const wanted = new Set(partNames ?? []);
    const resting = (await gbStudyCandidatesReady(actor)).find(c => wanted.has(c.partName) && gbStudyResting(actor, c.creature || c.partName));
    if (resting) {
      gbStudySay(requestedBy, "warn", "Study.Resting", { actor: actor.name, creature: resting.creature || resting.partName });
      return;
    }
    await gbStudyStopFor(actor, waiting);
  }
  if (step === "stop" && !climbId) return;
  const wanted = new Set(partNames ?? []);
  const found = (await gbStudyCandidatesReady(actor)).filter(c => wanted.has(c.partName));
  // The skill the card was posted with; or, if the GM has since moved these
  // creatures to another, the one they roll now.
  const skill = found.some(c => c.skill === posted) ? posted : found[0]?.skill;
  const studying = found.filter(c => c.skill === skill);
  // A missed study's parts wait for a long rest (v0.123.0): a fresh press says so.
  const resting = !climbId && studying.find(c => gbStudyResting(actor, c.creature || c.partName));
  if (resting) {
    gbStudySay(requestedBy, "warn", "Study.Resting", { actor: actor.name, creature: resting.creature || resting.partName });
    return;
  }
  if (!studying.length) {
    // Everything the parts held was learned elsewhere while the player chose.
    if (sofar.length) await gbStudyCard(actor, posted, partNames ?? [], sofar, {});
    return;
  }
  // The easiest tier still to learn: every recipe at the lowest DC.
  const open = [];
  for (const c of studying) for (const r of c.recipes) if (!open.some(x => x.id === r.id)) open.push({ ...r, part: c.partName });
  const dc = Math.min(...open.map(r => r.dc));
  // As every Bazaar check is rolled: an Epic Roll when the table uses them,
  // else the owner asked to roll their own (the player who pressed, first).
  // The die is read too, for a natural 1. Chat shows the label as markup, so
  // it is escaped like the card's lines.
  const rolled = await (roll ?? gbRollSkillCheck)({ actor, skill, requestedBy, dc, wantNatural: true, label: gbEscapeHtml(gbStudyRollLabel(gbDiscoveryFill(gbDiscoveryWords(skill, gbSetting("discoveryWording", {})).title,
    { actor: actor.name, parts: gbListWords(studying.map(c => c.partName)), skill: gbStudySkillName(skill) }), gbStudySkillName(skill))) });
  const total = rolled !== null && typeof rolled === "object" ? Number(rolled.total) : Number(rolled ?? NaN);
  if (rolled === null || rolled === undefined || !Number.isFinite(total)) {
    if (requestedBy) gbTellUser(requestedBy, "warn", "Roll.Empty");
    // Partway up, the climb ends there, its card naming what it learned.
    if (sofar.length) await gbStudyCard(actor, skill, studying.map(c => c.partName), sofar, { stopped: true });
    return;
  }
  const fumble = !!rolled?.fumble;
  const parts = studying.map(c => c.partName);

  if (fumble) {
    // A natural 1: one of the parts this tier was read from is ruined (one,
    // never the stack), and the climb ends with what it had learned.
    const part = open.find(r => r.dc === dc)?.part ?? parts[0];
    const stack = gbHarvestedComponents(actor).find(st => st.name === part);
    if (stack) await gbConsumeMaterials(actor, [{ name: stack.name, harvest: stack.harvest, qty: 1 }]);
    // For the saga, as a lesson is (v0.123.0).
    await gbSagaRecordQuietly({ type: "lore-ruined", by: actor.uuid, byName: actor.name, part }, actor);
    const rested = await gbStudyRest(actor, studying);
    await gbStudyCard(actor, skill, parts, sofar, { missed: true, ruined: part, rested });
    return;
  }

  const tier = gbDiscoveryLearned(open.filter(r => r.dc === dc), total);
  const higher = open.filter(r => r.dc > dc);
  if (tier.length) {
    // Read fresh, so nothing learned elsewhere is lost.
    await actor.update({ [`flags.${GB_ID}.knownRecipes`]:
      [...new Set([...(actor.getFlag(GB_ID, "knownRecipes") ?? []), ...tier.map(r => r.id)])] });
    // The GM's size up written at the same moment could replace the list without these: looked at again, and put back.
    if (typeof gbHealLessons === "function") setTimeout(() => gbOneAtATime(`study:${actor.uuid}`, () => gbHealLessons(actor, tier.map(r => r.id), { wait: 0 })).catch(() => {}), 1500);
    // For the saga: what each part studied taught.
    for (const c of studying) {
      const taught = tier.filter(r => r.part === c.partName).map(r => r.name);
      if (taught.length) await gbSagaRecordQuietly({ type: "lore", by: actor.uuid, byName: actor.name, part: c.partName, recipes: taught }, actor);
    }
  }

  const learned = [...sofar, ...tier.filter(r => !sofar.some(x => x.id === r.id))];
  if (tier.length && higher.length) {
    // Met, and more to learn: the player is asked whether to go on.
    const nextDc = Math.min(...higher.map(r => r.dc));
    const next = { dc: nextDc, rarity: higher.find(r => r.dc === nextDc)?.rarity ?? "" };
    const climb = { id: foundry.utils?.randomID?.() ?? Math.random().toString(36).slice(2), requestedBy, skill,
      parts: [...(partNames ?? [])].map(String), learned, next };
    await actor.setFlag(GB_ID, "studyClimb", climb);
    // Nobody there to ask: stopped.
    if (ask(actor, climb) === false) await gbStudyStopFor(actor, climb);
    return;
  }
  // The top reached, or a miss: the climb ends. A miss rests the parts.
  const rested = !tier.length && await gbStudyRest(actor, studying);
  await gbStudyCard(actor, skill, parts, learned, { missed: !tier.length, rested });
}

/**
 * A climb's one card: what it learned, written as a harvest book writes it;
 * the miss that ended it (the parts kept), or the natural 1 (the part it
 * ruined); or that they stopped.
 *
 * @param {Actor} actor
 * @param {string} skill
 * @param {string[]} parts
 * @param {object[]} learned
 * @param {{missed?: boolean, stopped?: boolean, ruined?: string|null, rested?: boolean}} [opts]
 */
async function gbStudyCard(actor, skill, parts, learned, { missed = false, stopped = false, ruined = null, rested = false } = {}) {
  const books = typeof gbHarvestBooks === "function" ? gbHarvestBooks() : [];
  const table = gbWorldRecipes().table;
  const say = gbStudyVoice(skill, { actor: actor.name, parts: gbListWords(parts), count: learned.length });
  const list = learned.length
    ? `<p><strong>${say("met")}</strong></p><ul class="gb-study-list">${learned.map(r => {
      const recipe = { ...(table.find(t => t.id === (r.recipeId ?? r.id)) ?? {}), ...r };
      return gbStudyEntry(recipe, r.part, books.find(b => b.creature === recipe.creature));
    }).join("")}</ul>`
    : "";
  const plain = (key, data) => `<p>${gbEscapeHtml(gbT(key, { actor: actor.name, ...data }))}</p>`;
  const end = ruined ? `<p>${say("missed")}</p>${plain("Study.Ruined", { part: ruined })}${rested ? plain("Study.RuinedRest", { parts: gbListWords(parts) }) : ""}`
    : missed ? `<p>${say("missed")}</p>${plain(rested ? "Study.MissRest" : "Study.MissKept", { parts: gbListWords(parts) })}`
    : stopped ? plain("Study.Stopped", { parts: gbListWords(parts) }) : "";
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker?.({ actor }) ?? { alias: actor.name },
    whisper: gbStudyWhisper(actor),
    content: `<div class="grand-bazaar-report gb-study-card">${list}${end}</div>`
  });
}

/** Whether two studies name the same parts, in any order. */
function gbStudySameParts(a, b) {
  const one = new Set((a ?? []).map(String));
  const two = new Set((b ?? []).map(String));
  return one.size === two.size && [...one].every(p => two.has(p));
}

/** A climb that ends without its question answered: stopped, its card naming what it learned. */
async function gbStudyStopFor(actor, climb) {
  if (gbStudyWaiting(actor)?.id === climb.id) await actor.setFlag(GB_ID, "studyClimb", null);
  await gbStudyCard(actor, climb.skill, climb.parts, climb.learned, { stopped: true });
}

/**
 * Whether to go on climbing, asked of whoever pressed Study: a player on
 * their own screen, over the socket; the GM here, once this study's turn is
 * over (it is not waited on, or the next roll would wait behind itself). The
 * question carries the climb's id and the names learned, never the list.
 *
 * @param {Actor} actor
 * @param {{id: string, requestedBy: string|null, skill: string, parts: string[], learned: object[], next: {dc: number, rarity: string}}} climb
 * @returns {boolean} false when the player who pressed is gone
 */
function gbStudyOfferNext(actor, climb) {
  const { id, requestedBy = null, skill, parts, learned, next } = climb;
  const data = { kind: GB_STUDY_NEXT, actorUuid: actor.uuid, skill, parts, climbId: id, learned: learned.map(r => String(r.name ?? "")), next };
  if (requestedBy && requestedBy !== game.user?.id) {
    if (!game.users?.get?.(requestedBy)?.active) return false;
    game.socket.emit(GB_SOCKET, { ...data, toUserId: requestedBy });
    return true;
  }
  gbAskStudyNext(data).catch(err => console.error("Angel's Emporium | could not ask whether to study further:", err));
  return true;
}

/** A player's client, asked whether to go on climbing: only a GM's question, only for the player it is meant for. */
async function gbOnStudyNext(data, senderId = null) {
  if (data?.kind !== GB_STUDY_NEXT || data.toUserId !== game.user?.id) return;
  if (!game.users?.get?.(String(senderId ?? ""))?.isGM) return;
  return gbAskStudyNext(data);
}

/** The questions open on this screen, by climb: one window each, however often it is asked. */
const GB_STUDY_ASKING = new Set();

/**
 * Roll for the next tier, or stop here: what was learned so far named, the
 * DC on the button. Stop is the default, and closing the window is stopping.
 *
 * @param {{actorUuid: string, skill: string, parts: string[], climbId: string, learned: string[], next: {dc: number}}} data
 */
async function gbAskStudyNext(data) {
  const climbId = String(data.climbId ?? "");
  if (!climbId || GB_STUDY_ASKING.has(climbId)) return;
  // Marked before anything is waited on, or a second copy arriving at once slips past.
  GB_STUDY_ASKING.add(climbId);
  let picked, actor;
  const learned = Array.isArray(data.learned) ? data.learned.map(String) : [];
  const parts = Array.isArray(data.parts) ? data.parts.map(String) : [];
  const dc = Number(data.next?.dc) || 0;
  try {
    actor = await fromUuid(data.actorUuid);
    if (!actor) return;
    picked = await gbDialog.wait({
      window: { title: gbT("Study.NextTitle", { actor: actor.name }) }, rejectClose: false,
      content: `<p>${gbEscapeHtml(gbT(gbStudyRests() ? "Study.NextAskRest" : "Study.NextAsk", { actor: actor.name, learned: gbListWords(learned), parts: gbListWords(parts) }))}</p>`,
      buttons: [{ action: "roll", label: gbT("Study.RollNext", { dc }) }, { action: "stop", label: gbT("Study.StopHere"), default: true }]
    });
  } finally {
    GB_STUDY_ASKING.delete(climbId);
  }
  await gbStudy(actor.uuid, String(data.skill ?? ""), parts, { climbId, step: picked === "roll" ? "roll" : "stop" });
}

/**
 * The GM lets a character try those parts again: asked first, naming whose
 * tries and which parts (a button anyone can post in chat cannot hide them),
 * then their tries are cleared and the study offered anew.
 *
 * @param {string} actorUuid
 * @param {string[]} partNames
 * @param {string[]} [tries]  the tries the study kept (gbStudyTryKey)
 */
async function gbStudyAgain(actorUuid, partNames, tries = []) {
  if (!game.user?.isGM) { gbWarn("Study.OnlyGM"); return; }
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  if (!await gbStudyAsk(gbT("Study.AgainAsk", { actor: actor.name, parts: gbListWords(partNames ?? []) }))) return;
  // Only the tries of the parts it names: a card that carried any other is not believed.
  const named = new Set(partNames ?? []);
  const kinds = new Set(gbHarvestedComponents(actor).filter(s => named.has(s.name)).map(s => String(s.harvest?.part ?? "").toLowerCase()));
  const again = new Set([...named, ...(tries ?? []).filter(k => kinds.has(String(k).split("|").pop()))]);
  await actor.setFlag(GB_ID, "studied", (actor.getFlag(GB_ID, "studied") ?? []).filter(n => !again.has(n)));
  // And those creatures' wait for a long rest (v0.123.0), or "may study again" would be refused.
  const creatures = [...[...again].filter(k => String(k).includes("|")).map(k => String(k).split("|")[0]),
    ...gbHarvestedComponents(actor).filter(st => named.has(st.name)).map(st => String(st.harvest?.creature ?? ""))].filter(Boolean);
  const lift = new Set(creatures.map(c => gbStudyRestKey(c)));
  const resting = actor.getFlag(GB_ID, "studyRest") ?? [];
  if (resting.some(k => lift.has(k))) await actor.setFlag(GB_ID, "studyRest", resting.filter(k => !lift.has(k)));
  gbStudyTellOwners(actor, "Study.CanAgain");
}

/**
 * The GM lets a character study every part again, from its Workbench: for
 * when the chat holding the result card is gone.
 *
 * @param {string} actorUuid
 */
async function gbStudyReset(actorUuid) {
  if (!game.user?.isGM) { gbWarn("Study.OnlyGM"); return; }
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  if (!await gbStudyAsk(gbT("Study.ResetAsk", { actor: actor.name }))) return;
  await actor.setFlag(GB_ID, "studied", []);
  await actor.setFlag(GB_ID, "studyRest", []);
  gbStudyTellOwners(actor, "Study.CanAgain");
}

/** The GM's yes, asked plainly. */
async function gbStudyAsk(question) {
  return !!await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.Study.Again" }, content: `<p>${gbEscapeHtml(question)}</p>`
  });
}

/** Characters with a study waiting to be offered: one card a batch, not one a part. */
const gbArrivalTimers = new Map();
/** The parts each such character has had arrive, for that card. */
const gbArrivalNames = new Map();

/**
 * A part arriving in a player's character (a harvest, a pile, a trade):
 * noticed by the client that writes, and the study offered once the batch
 * has landed.
 *
 * @param {Item} item
 */
function gbNoteArrival(item) {
  try {
    if (!gbResponsibleGM() || !gbSetting("discoverRecipes", true)) return;
    const actor = item?.parent;
    if (actor?.documentName !== "Actor" || !gbStudyCharacter(actor) || !item.getFlag?.(GB_ID, "harvest")) return;
    // Never a rehearsal's throwaway character: its card came a moment after the
    // run had cleared up, and stayed in chat (found in a full run, 0.143.0).
    if (typeof gbRehearsalRun === "function" && gbRehearsalRun(actor)) return;
    gbArrivalNames.set(actor.id, new Set([...(gbArrivalNames.get(actor.id) ?? []), String(item.name ?? "")]));
    clearTimeout(gbArrivalTimers.get(actor.id));
    gbArrivalTimers.set(actor.id, setTimeout(() => {
      const only = [...(gbArrivalNames.get(actor.id) ?? [])];
      gbArrivalTimers.delete(actor.id);
      gbArrivalNames.delete(actor.id);
      // The study is the Workbench's (v0.121.0): this card only says so and
      // opens it. It was a notice that faded in five seconds, to owners online
      // at that moment (0.135.0).
      gbStudyCandidatesReady(actor).then(found => {
        const parts = found.map(c => c.partName).filter(n => only.includes(n));
        if (parts.length) gbStudyNotice(actor, gbListWords(parts));
      }).catch(err => console.error("Angel's Emporium | noticing a study failed:", err));
    }, 800));
  } catch (err) {
    console.error("Angel's Emporium | noticing new parts failed:", err);
  }
}

Hooks.on("createItem", gbNoteArrival);
Hooks.once("ready", () => {
  document.addEventListener("click", (event) => {
    // A study card's way to the Workbench (0.135.0).
    const open = event.target?.closest?.(".gb-open-workbench");
    if (open) {
      event.preventDefault();
      fromUuid(open.dataset.actor).then(actor => {
        if (actor?.isOwner) gbOpenWorkbench({ actor });
      }).catch(err => console.error("Angel's Emporium | opening the Workbench failed:", err));
      return;
    }
    const study = event.target?.closest?.(".gb-study");
    const again = event.target?.closest?.(".gb-study-again");
    const button = study ?? again;
    if (!button) return;
    event.preventDefault();
    const list = (value) => { try { return JSON.parse(decodeURIComponent(value ?? "")); } catch { return []; } };
    const parts = list(button.dataset.parts);
    // Spent while it runs: a double click is one study, not two rolls.
    if (button.disabled) return;
    button.disabled = true;
    const run = study ? gbStudy(button.dataset.actor, button.dataset.skill, parts)
      : gbStudyAgain(button.dataset.actor, parts, list(button.dataset.tries));
    run.catch(err => console.error("Angel's Emporium | the study failed:", err)).finally(() => { button.disabled = false; });
  });
});

/**
 * The character's work in hand, for the strip at the top of the Workbench
 * (option A of three, the owner's pick, 2026-10-17): every job of theirs not
 * yet settled, overdue first, then by when it is due, each named the way the
 * ledger names it and with when it will be ready.
 *
 * @param {object[]} records  the commissions world setting
 * @param {string} actorUuid
 * @param {number} worldTime
 * @returns {Array<{name: string, when: string}>}
 */
function gbWorkbenchInHand(records, actorUuid, worldTime) {
  const order = { overdue: 0, waiting: 1 };
  return (Array.isArray(records) ? records : [])
    .filter(r => r?.actorUuid === actorUuid)
    .map(r => gbLedgerRow(r, worldTime))
    .filter(r => r.status === "overdue" || r.status === "waiting")
    .sort((a, b) => (order[a.status] - order[b.status]) || ((Number(a.dueWorldTime) || 0) - (Number(b.dueWorldTime) || 0)))
    .map(r => ({
      // A craft names what is being made; an upgrade or a change says what
      // the item is becoming, as its ledger heading does ("Quarterstaff to +1").
      name: r.kind === "craft" ? gbLedgerTargetName(r)
        : gbT("Craft.InHand.Becoming", { item: r.itemName ?? "", target: gbLedgerTargetName(r) }),
      // How late, as the ledger says it (0.131.1); due this very second, "due now".
      when: r.status !== "overdue" ? gbCount("Craft.InHand.Ready", r.daysLeft)
        : r.daysOver > 0 ? gbCount("Craft.InHand.Overdue", r.daysOver) : gbT("Craft.InHand.Due")
    }));
}

/**
 * Every reason a recipe cannot be started, in the order a player can put them
 * right: the parts, what else it needs, the tool, the gold (option A of three:
 * the row showed only the first, so the wand said it needed tools and not the
 * 7,500 gp the character was also short).
 *
 * @param {object} row  a Workbench row, with toolLabel, poor, lacking and purse
 * @returns {string[]}
 */
function gbCraftBlockers(row) {
  const out = [];
  if (row?.short) out.push(gbT("Craft.HaveOfNeed", row.rare ? { have: row.extraHave, need: row.extraNeed } : { have: row.have, need: row.need }));
  if (row?.lacking) out.push(gbT("Craft.Lacking"));
  if (row?.noTool) out.push(`${gbT("Craft.NeedsTool")} ${row.toolLabel ?? ""}`.trim());
  if (row?.poor) out.push(gbT("Craft.NeedsHas", { fee: gbGpText(row.feeGp), have: gbHeldGpText(row.purse) }));
  return out;
}

/**
 * The Workbench's rows grouped by what they wait for (option A of three, the
 * owner's pick, 2026-10-17): what can be made first, then a group for each
 * missing tool, the most recipes first, then the rest. In a tool's group the
 * tool is the heading, so a row drops it from its own reasons, and says when
 * it was all the row lacked. One character's 16 rows each said "Needs ... Tools" again.
 * Headings only when there is more than one group, or nothing can be made.
 *
 * @param {object[]} rows  the window's rows, with blocked, noTool, toolLabel and blockers
 * @returns {{groups: Array<{key: string, title: string, countText: string, tone: string, rows: object[]}>, showGroups: boolean}}
 */
function gbCraftGroups(rows) {
  const ready = [];
  const other = [];
  const tools = new Map();
  for (const r of rows ?? []) {
    if (!r?.blocked) { ready.push(r); continue; }
    // Only a recipe the tool would open: unknown, unrecorded or beyond the
    // shop it is not, whatever the tool (review, 0.133.0).
    if (r.noTool && r.toolLabel && !r.unknown && !r.noRecord && !r.beyond) {
      const line = `${gbT("Craft.NeedsTool")} ${r.toolLabel}`.trim();
      const own = (r.blockers ?? []).filter(b => b !== line);
      if (!tools.has(r.toolLabel)) tools.set(r.toolLabel, []);
      tools.get(r.toolLabel).push({ ...r, blockers: own, onlyTool: !own.length });
      continue;
    }
    other.push(r);
  }
  const group = (key, title, list) => ({ key, title, rows: list,
    countText: gbCount("Craft.Group.Count", list.length), tone: key === "ready" ? "ok" : "warn" });
  const groups = [];
  if (ready.length) groups.push(group("ready", gbT("Craft.Group.Ready"), ready));
  for (const [tool, list] of [...tools.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    groups.push(group(`tool:${tool}`, gbT("Craft.Group.Tool", { tool }), list));
  }
  if (other.length) groups.push(group("other", gbT("Craft.Group.Other"), other));
  return { groups, showGroups: groups.length > 1 || (groups.length === 1 && groups[0].key !== "ready") };
}

/**
 * What a purse holds, said beside what something costs: in whole gold and
 * never more than there is ("has 207", not "has 207.01" for 207 gp and a
 * copper); under a gold piece, exactly. The Workbench and the scroll picker.
 *
 * @param {number} gp
 * @returns {string}
 */
function gbHeldGpText(gp) {
  const held = Number(gp) || 0;
  return gbGpText(held >= 1 ? Math.floor(held) : held);
}

/**
 * The rows, less any giant's potion the packs do not hold. A row the start
 * would refuse is not offered: the potion is a compendium item, unlike every
 * other rare craft, and a world without dnd5e's items pack has none.
 *
 * @param {Array} rows
 * @returns {Promise<Array>}
 */
async function gbHideMissingPotions(rows) {
  const seen = new Map();
  const out = [];
  for (const row of rows ?? []) {
    // A giant's potion is in the magic pack; a feature's item says which.
    if ((!row?.potion && !row?.packItem) || await gbPackHolds(row.packItem ?? { name: row.targetName, pack: GB_PACK_MAGIC }, seen)) out.push(row);
  }
  return out;
}

class GBWorkbench extends GBWbHbs(GBWbAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-workbench",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Craft.Window", icon: "fas fa-hammer", resizable: true },
    position: { width: 720, height: 640 },
    classes: ["grand-bazaar", "gb-dialog", "gb-workbench"],
    actions: { start: GBWorkbench.#onStart, salvage: GBWorkbench.#onSalvage, mend: GBWorkbench.#onMend, preserve: GBWorkbench.#onPreserve,
      study: GBWorkbench.#onStudy, studyReset: GBWorkbench.#onStudyReset, scribe: GBWorkbench.#onScribe, ledger: GBWorkbench.#onLedger, bench: GBWorkbench.#onBench }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/workbench.hbs" } };

  constructor(options = {}) {
    super(options);
    this.actor = options.actor ?? null;
    this.merchant = options.merchant ?? null;
    this.venue = options.merchant ? "shop" : "self";
  }

  /** Whose bench, and at which shop (0.148.0): it said only "Workbench". */
  get title() {
    if (!this.actor) return super.title;
    return this.merchant
      ? gbT("Craft.WindowAt", { actor: this.actor.name, shop: this.merchant.name })
      : gbT("Craft.WindowFor", { actor: this.actor.name });
  }

  /** Whoever is helping with salvage by hand; nobody until someone is chosen. */
  helperId = "";

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector('[name="helper"]')?.addEventListener("change", (event) => {
      this.helperId = event.target.value ?? "";
    });
  }

  async _prepareContext() {
    if (!this.actor) return { impossible: true };

    // A found item's base (a spear for Spear +3) is read once, before the rows.
    await gbWarmCraftBases(this.actor, this.merchant);
    const rows = await gbHideMissingPotions(gbWorkbenchRowsFor(this.actor, this.merchant));
    const purse = gbCoinsToGp(gbPurseOf(this.actor));
    // Gear that can be broken down into parts, beside the parts that can be
    // worked: a bandit's leather is leather, once someone takes it apart.
    const salvage = gbSalvageRows(this.actor, this.merchant);
    const mend = gbMendRows(this.actor, this.merchant);
    // Fresh soft rare organs this shop could preserve before they spoil.
    const preserve = this.merchant
      ? gbPreserveRows(this.actor, gbResolveTheme(gbShopData(this.merchant)?.themeId, gbSetting("themeOverrides", {})))
      : [];
    // Help with salvage by hand, when it is a roll: anyone who knows at least
    // one of the tools the rows need. Whether they know THIS row's tool is
    // asked at the roll. See gbSalvageRoll.
    const rolls = !this.merchant && gbSetting("salvageRolls", true) && salvage.length;
    const people = rolls && typeof gbCharacterRows === "function" ? gbCharacterRows(game.user) : [];
    const tools = new Set(salvage.map(r => r.tool));
    const helpers = rolls
      ? (typeof gbHelperChoices === "function" ? gbHelperChoices(people, this.actor.id) : [])
        .filter(h => (people.find(p => p.id === h.id)?.tools ?? []).some(t => tools.has(t)))
      : [];
    if (this.helperId && !helpers.some(h => h.id === this.helperId)) this.helperId = "";

    const clock = gbCraftClock();
    // What each row's components will be, said before anyone presses Make it.
    const autoPicks = new Map(rows.filter(r => Number(r.components) > 0).map(r => [r.key, gbAutoComponentsText(this.actor, r)]));
    // What this character could study, by creature (gbStudyGroups), for the Study button and its lines.
    const studyGroups = gbStudyCharacter(this.actor) && gbDiscoveryKnown(this.actor) ? await gbStudyGroups(this.actor) : [];
    const shown = rows.map(r => {
      // Short of the gold, or of what else it needs: said where the button would be.
      const poor = (Number(r.feeGp) || 0) > purse + 0.001;
      const lacking = !r.hasBase || !r.hasComponents;
      const blockers = gbCraftBlockers({ ...r, toolLabel: gbToolLabel(r.tools), purse, poor, lacking });
      return { ...r, toolLabel: gbToolLabel(r.tools), feeText: gbCraftFeeText(r.feeGp, this.venue),
      daysText: gbCraftDaysText(r.days, clock),
      // Off the clock a shop just makes it: there is no check to show.
      showDc: clock || this.venue === "self",
      // What it takes, the creature named once (v0.127.0).
      fromText: gbCraftFromText(r),
      // The DC once, beside what it costs.
      numbersText: gbCraftNumbersText({ showDc: clock || this.venue === "self", dc: r.dc, feeText: r.feeGp ? gbCraftFeeText(r.feeGp, this.venue) : "" }),
      // A rare row says what its item will do, before anyone spends a heart.
      makesText: r.rare && r.makesPower
        ? gbT(r.makesAttune ? "Craft.MakesAttune" : "Craft.Makes",
              { rarity: gbLabel("Rarity", r.makesRarity, r.makesRarity), power: r.makesPower })
        : "",
      poor,
      // Rare and above: what else it needs, and whether the bag holds it.
      // Held: the very item it will be made from, by its own name.
      needsBase: r.baseItem ? (r.hasBase ? gbT("Craft.HasBase", { item: r.baseName || gbMundaneName({ baseItem: r.baseItem }) })
        : gbT("Craft.NeedsBase", { item: gbMundaneName({ baseItem: r.baseItem }) })) : "",
      needsComponents: r.components ? (autoPicks.get(r.key) || gbCount("Craft.NeedsComponents", r.components)) : "",
      lacking,
      // Every reason it cannot start, stacked where the button would be (option A, 0.131.0):
      // the wand said it wanted tools and not the 7,500 gp the character was also short.
      blockers,
      // Greyed whenever it cannot be started, the gold included (0.131.1):
      // canStart itself leaves the purse to Start, which checks it again.
      blocked: !r.canStart || blockers.length > 0,
      // Above what this shop undertakes (gbCommissionCeiling).
      beyondText: r.beyond ? gbT("Craft.Beyond", { rarity: gbLabel("Rarity", r.rarity, r.rarity).toLowerCase() }) : "" };
    });
    const grouped = gbCraftGroups(shown);
    return {
      venue: this.venue,
      // The character's own work in hand, at the top (option A, 0.131.0).
      inHand: gbWorkbenchInHand(gbAllCommissions(), this.actor?.uuid, game.time?.worldTime ?? 0),
      // Your own work is not a commission: nobody is being paid to do it.
      startLabel: gbT(this.venue === "self" ? "Craft.StartSelf" : "Craft.Start"),
      actorName: this.actor.name,
      merchantName: this.merchant?.name ?? "",
      // Help only ever saved days, so with crafting time off (v0.118.0) there is nothing for it to do.
      showHelp: rows.length > 0 && gbCraftClock(),
      // Named as the system names them ("Smith's Tools"), not by their ids.
      // The by-hand check, said once above the list (v0.126.0).
      craftRule: gbCraftRuleText(rows, this.venue, clock),
      rows: shown,
      // Grouped by what each waits for (option A of three, 0.133.0): gbCraftGroups.
      rowGroups: grouped.groups,
      showGroups: grouped.showGroups,
      salvage: salvage.map(r => ({ ...r, feeLabel: gbMoneyText(r.feeGp) })),
      mend: mend.map(m => ({ ...m, toolLabel: gbToolLabel(m.tool), feeLabel: gbMoneyText(m.feeGp) })),
      preserve: preserve.map(r => ({ ...r, feeLabel: gbMoneyText(r.feeGp) })),
      helpers: helpers.map(h => ({ ...h, selected: h.id === this.helperId })),
      // Parts already carried with something left to find, studied from here,
      // and a line a creature saying what is left (v0.123.0).
      canStudy: studyGroups.length > 0,
      studyLines: studyGroups.map(g => g.line),
      // The GM's way to give back a size up's try, or lift a missed study's wait.
      canStudyReset: !!game.user?.isGM && gbStudyCharacter(this.actor) && ((this.actor?.getFlag?.(GB_ID, "studied") ?? []).length > 0 || (this.actor?.getFlag?.(GB_ID, "studyRest") ?? []).length > 0),
      // Scribing a scroll, by hand (scribe-ui.js).
      canScribe: this.venue === "self" && gbCanScribe(this.actor),
      // Other modules' benches (benches.js, 0.184.0), at the character's own Workbench only: a shop's is its keeper's.
      benches: this.venue === "self"
        ? gbBenchesFor(this.actor).map(b => ({ ...b, label: game.i18n.localize(b.label), hint: game.i18n.localize(b.hint) })) : [],
      empty: rows.length === 0 && salvage.length === 0 && mend.length === 0 && preserve.length === 0,
      emptyLine: this.venue === "shop"
        ? gbT("Craft.NothingHere", { shop: this.merchant?.name ?? "" })
        : gbT("Craft.NothingYet")
    };
  }

  /** The workshop ledger, from the in-hand strip (gbOpenLedger). */
  static #onLedger() {
    gbOpenLedger();
  }

  static async #onStart(event, target) {
    const key = target?.dataset?.key;
    await gbWarmCraftBases(this.actor, this.merchant);
    const row = gbWorkbenchRowsFor(this.actor, this.merchant).find(r => r.key === key);
    if (!row?.canStart) return;

    // Before the await, not after. A player's press crosses a socket and
    // changes nothing locally until the GM answers, so a second press in that
    // gap sent a second request: both passed canStart against the same parts,
    // and the second charged again. The upgrade panel already does this.
    target.disabled = true;
    const help = !!this.element.querySelector("input[name=help]")?.checked;

    // The same split as the Order button in main.js, and for the same reason:
    // gbStartCraft writes the commissions world setting, which only a GM may
    // do. A player pressing this used to consume their own materials, which
    // they own and so succeeds, and then hit a permission error on the write,
    // leaving no job and no parts.
    // Rare and above take components, picked for the player as the row
    // says (gbAutoComponents, v0.119.0): the GM's client picks them again.
    const components = [];
    if (game.user.isGM) {
      // As a player's request is: the rebuild and the start one at a time for a character.
      await gbOneAtATime(`craft:${this.actor.uuid}`, async () => {
        const fresh = gbWorkbenchRowsFor(this.actor, this.merchant).find(r => r.key === key);
        if (!fresh?.canStart) return gbWarn("Craft.NoLongerAvailable");
        await gbStartCraft(this.actor, this.merchant, fresh, null, { help, components });
      });
    } else gbRequestCraft(this.actor, this.merchant, row, { help, components });

    this.render(false);
  }

  static async #onStudy(event, target) {
    target.disabled = true;
    // Straight to the roll for one creature's parts; asked which, for more (v0.121.0).
    await gbStudyFromBench(this.actor);
    this.render(false);
  }

  /** Another module's bench: opened, and once its window is done this one reads what waits there again. */
  static async #onBench(event, target) {
    const bench = gbBenchesFor(this.actor).find(b => b.id === target?.dataset?.key);
    if (!bench) return;
    await gbOpenBench(bench);
    if (this.rendered) this.render(false);
  }

  static #onScribe() {
    gbOpenScribe({ actor: this.actor });
  }

  static async #onStudyReset(event, target) {
    target.disabled = true;
    await gbStudyReset(this.actor.uuid);
    this.render(false);
  }

  static async #onSalvage(event, target) {
    const key = target?.dataset?.key;
    if (!key) return;
    // Worn armour and a drawn sword were listed like anything else in the pack,
    // and gone in one press (0.135.0).
    if (!await gbSalvageAsk(this.actor, this.actor?.items?.get?.(key))) return;
    target.disabled = true;
    // By hand it only touches the character's own items, which its owner may
    // change. At a shop the fee goes into the shop's till, which only a GM
    // may write, so a player's press travels to the GM like a craft does.
    // By hand, and unless the GM has turned it off, the job is a tool check:
    // rolled first, by whoever owns the character, then judged by its total.
    if (!this.merchant && gbSetting("salvageRolls", true)) {
      const total = await gbSalvageRoll(this.actor, key, game.actors.get(this.helperId) ?? null);
      if (total === null) { gbWarn("Haggle.RollEmpty"); this.render(false); return; }
      await gbSalvage(this.actor, this.merchant, key, null, total);
      this.render(false);
      return;
    }
    if (game.user.isGM || !this.merchant) await gbSalvage(this.actor, this.merchant, key);
    else gbRequestSalvage(this.actor, this.merchant, key);
    this.render(false);
  }

  static async #onPreserve(event, target) {
    const key = target?.dataset?.key;
    if (!key || !this.merchant) return;
    target.disabled = true;
    if (game.user.isGM) await gbPreserve(this.actor, this.merchant, key);
    else gbRequestSalvage(this.actor, this.merchant, key, "preserve");
    this.render(false);
  }

  static async #onMend(event, target) {
    const key = target?.dataset?.key;
    if (!key) return;
    target.disabled = true;
    if (game.user.isGM || !this.merchant) await gbMend(this.actor, this.merchant, key);
    else gbRequestSalvage(this.actor, this.merchant, key, "mend");
    this.render(false);
  }
}

/**
 * Battered gear this character could mend, here: by hand with the material's
 * tool, or at a shop for a fifth of what it was worth.
 *
 * @param {Actor} actor
 * @param {Actor|null} [merchant]
 * @returns {Array<{key: string, name: string, restores: string, feeGp: number, tool: string, noTool: boolean, canMend: boolean}>}
 */
function gbMendRows(actor, merchant = null) {
  const tools = new Set(gbHeldTools(actor));
  const rows = [];
  for (const item of actor?.items ?? []) {
    const battered = item.getFlag?.(GB_ID, "battered");
    if (!battered) continue;
    const tool = gbMendTool(gbSalvageFacts(item));
    const feeGp = merchant ? gbMendFeeGp(battered) : 0;
    const noTool = !merchant && !tools.has(tool);
    rows.push({ key: item.id, name: item.name, restores: battered.name, feeGp, tool, noTool, canMend: !noTool });
  }
  return rows;
}

/**
 * Fresh soft rare organs a shop that works them could preserve, with the days
 * each has left, for a tenth of its value. Only at a shop, and only while
 * spoiling is on.
 *
 * @param {Actor} actor
 * @param {object|null} theme  the shop's theme; null by hand
 * @param {{days?: number}} [opts]  the days to spoil after, for a rehearsal; the setting otherwise
 * @returns {Array<{key: string, name: string, daysLeft: number, leftText: string, feeGp: number}>}
 */
function gbPreserveRows(actor, theme, { days: told = null } = {}) {
  if (!theme) return [];
  const days = Number(told ?? gbSetting("rareSpoilDays", 0)) || 0;
  if (!(days > 0)) return [];
  const now = game.time?.worldTime ?? 0;
  const rows = [];
  for (const item of actor?.items ?? []) {
    const harvest = item.getFlag?.(GB_ID, "harvest");
    const left = gbSpoilDaysLeft(harvest, days, now);
    if (left === null || !gbThemeWorks(theme, harvest.part)) continue;
    rows.push({
      key: item.id, name: item.name, daysLeft: left,
      leftText: left <= 0 ? gbT("Preserve.Today") : left === 1 ? gbT("Preserve.Tomorrow") : gbT("Preserve.Left", { days: left }),
      feeGp: gbPreserveFeeGp(item)
    });
  }
  return rows;
}

/** What a shop charges to preserve a stack: a tenth of its value, at least 1 gp each. */
function gbPreserveFeeGp(item) {
  const unit = GB_DENOMINATION_IN_GP[item?.system?.price?.denomination ?? "gp"] ?? 1;
  const each = Math.max(1, Math.round((Number(item?.system?.price?.value) || 0) * unit * 0.1));
  return each * Math.max(1, Number(item?.system?.quantity) || 1);
}

/**
 * Preserve one rare part at a shop: pay its fee, and it no longer spoils.
 *
 * @param {Actor} actor
 * @param {Actor} merchant
 * @param {string} itemId
 * @param {string|null} [requestedBy]
 * @param {{days?: number}} [opts]  as gbPreserveRows takes them
 */
async function gbPreserve(actor, merchant, itemId, requestedBy = null, { days = null } = {}) {
  const tell = (level, key, data) => requestedBy ? gbTellUser(requestedBy, level, key, data) : (level === "warn" ? gbWarn(key, data) : gbInfo(key, data));
  const theme = merchant ? gbResolveTheme(gbShopData(merchant)?.themeId, gbSetting("themeOverrides", {})) : null;
  const item = actor?.items?.get(itemId);
  const row = gbPreserveRows(actor, theme, { days }).find(r => r.key === itemId);
  if (!item || !row) return tell("warn", "Salvage.NoLongerAvailable");
  const paid = await gbChargeCommission(actor, row.feeGp, merchant);
  if (!paid) return tell("warn", "Salvage.CannotPay", { fee: gbGpText(row.feeGp) });
  await item.update({ "flags.grand-bazaar.harvest.preserved": true,
                      "system.description.value": gbWithSpoilLine(item.system?.description?.value, gbT("Spoil.Preserved")) });
  tell("info", "Preserve.Done", { part: item.name, shop: merchant?.name ?? "" });
}

/**
 * Mend one battered item: pay, then put back its name and its price.
 *
 * @param {Actor} actor
 * @param {Actor|null} merchant
 * @param {string} itemId
 * @param {string|null} [requestedBy]
 */
async function gbMend(actor, merchant, itemId, requestedBy = null) {
  const tell = (level, key, data) => requestedBy ? gbTellUser(requestedBy, level, key, data) : (level === "warn" ? gbWarn(key, data) : gbInfo(key, data));
  const item = actor?.items?.get(itemId);
  const row = gbMendRows(actor, merchant).find(r => r.key === itemId);
  if (!item || !row?.canMend) return tell("warn", "Salvage.NoLongerAvailable");
  if (merchant && row.feeGp > 0) {
    const paid = await gbChargeCommission(actor, row.feeGp, merchant);
    if (!paid) return tell("warn", "Salvage.CannotPay", { fee: gbGpText(row.feeGp) });
  }
  await item.update(gbMendUpdate(item.getFlag(GB_ID, "battered")));
  tell("info", "Mend.Done", { item: row.restores });
}

/**
 * An item as gbSalvageYield reads it.
 * @param {Item} item
 * @returns {object}
 */
function gbSalvageFacts(item) {
  const denom = item?.system?.price?.denomination ?? "gp";
  return {
    type: item?.type ?? "",
    name: item?.name ?? "",
    typeValue: item?.system?.type?.value ?? "",
    baseItem: item?.system?.type?.baseItem ?? "",
    weight: Number(item?.system?.weight?.value ?? item?.system?.weight) || 0,
    priceGp: (Number(item?.system?.price?.value) || 0) * (GB_DENOMINATION_IN_GP[denom] ?? 1),
    rarity: item?.system?.rarity ?? "",
    properties: [...(item?.system?.properties ?? [])],
    magicalBonus: Number(item?.system?.magicalBonus || item?.system?.armor?.magicalBonus) || 0
  };
}

/**
 * Whether breaking this down needs a yes first: it is worn, held ready or
 * attuned, so its owner may not have meant it.
 * @param {Item|null} item
 */
function gbSalvageNeedsAsk(item) {
  return !!(item?.system?.equipped || item?.system?.attuned);
}

/**
 * Asked before salvage takes something its owner has on.
 * @param {Actor} actor
 * @param {Item|null} item
 * @returns {Promise<boolean>} true to go ahead
 */
async function gbSalvageAsk(actor, item) {
  if (!gbSalvageNeedsAsk(item)) return true;
  return !!await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.Salvage.Heading" },
    content: `<p>${gbEscapeHtml(gbT("Salvage.WornAsk", { actor: actor?.name ?? "", item: item.name }))}</p>`
  });
}

/**
 * The gear this character could break down, here.
 *
 * By hand it needs the tool the material wants; at a shop the workshop does it
 * for a tenth of the item's price instead.
 *
 * @param {Actor} actor
 * @param {Actor|null} [merchant]
 * @returns {Array<{key: string, name: string, into: string, part: string, feeGp: number, tool: string, noTool: boolean, canSalvage: boolean}>}
 */
function gbSalvageRows(actor, merchant = null) {
  const tools = new Set(gbHeldTools(actor));
  const rows = [];
  for (const item of actor?.items ?? []) {
    const facts = gbSalvageFacts(item);
    const y = gbSalvageYield(facts);
    if (!y) continue;
    const feeGp = merchant ? Math.max(1, Math.round(facts.priceGp * 0.1)) : 0;
    const noTool = !merchant && !tools.has(y.tool);
    // By hand it is a check with the tool, shown before the press; at a shop
    // the workshop is paid to get it right and nobody rolls.
    const rolls = !merchant && gbSetting("salvageRolls", true);
    rows.push({
      key: item.id, name: item.name, into: `${y.qty}x ${y.name}`, part: y.part,
      feeGp, tool: y.tool, noTool, canSalvage: !noTool,
      dc: rolls ? y.dc : null,
      toolLabel: typeof gbToolLabel === "function" ? gbToolLabel(y.tool) : y.tool
    });
  }
  return rows;
}

/**
 * Break one piece of gear down. Pay, then give the parts, then take the gear:
 * a failure part way leaves the character with their gear, never with neither.
 *
 * @param {Actor} actor
 * @param {Actor|null} merchant
 * @param {string} itemId
 * @param {string|null} [requestedBy]  the user who asked, when a GM runs it for them
 */
async function gbSalvage(actor, merchant, itemId, requestedBy = null, total = null) {
  const tell = (level, key, data) => requestedBy ? gbTellUser(requestedBy, level, key, data) : (level === "warn" ? gbWarn(key, data) : gbInfo(key, data));
  // Rebuilt here, never taken from the press: the fee and whether the tool is
  // held are this world's own numbers.
  const item = actor?.items?.get(itemId);
  const row = gbSalvageRows(actor, merchant).find(r => r.key === itemId);
  if (!item || !row?.canSalvage) return tell("warn", "Salvage.NoLongerAvailable");
  let y = gbSalvageYield(gbSalvageFacts(item));
  // By hand with a roll: the job gives what the check earned. A shop never
  // rolls, so a total that somehow arrives with a merchant is ignored.
  let degree = null;
  if (!merchant && Number.isFinite(Number(total))) {
    const got = gbSalvageAttempt(y.qty, Number(total), y.dc);
    y = { ...y, qty: got.qty };
    degree = got.degree;
  }
  if (y.qty <= 0) {
    // Ruined in the attempt: the gear is gone and nothing comes of it.
    const q = Number(item.system?.quantity) || 1;
    const lost = item.name;
    if (q > 1) await item.update({ "system.quantity": q - 1 }); else await item.delete();
    return tell("warn", "Salvage.Botched", { item: lost });
  }

  if (merchant && row.feeGp > 0) {
    const paid = await gbChargeCommission(actor, row.feeGp, merchant);
    if (!paid) return tell("warn", "Salvage.CannotPay", { fee: gbGpText(row.feeGp) });
  }

  // Stacked onto salvage of the same kind and the same worth only: a plate's
  // scrap is dearer than a chain shirt's, and merged the cheap pieces would
  // take the dear price.
  const stack = actor.items.find(i => i.name === y.name && i.getFlag(GB_ID, "harvest")?.part === y.part &&
    Number(i.system?.price?.value) === y.unitGp);
  if (stack) await stack.update({ "system.quantity": (Number(stack.system?.quantity) || 0) + y.qty });
  else await actor.createEmbeddedDocuments("Item", [gbSalvageItem(y, item.name)]);

  const qty = Number(item.system?.quantity) || 1;
  const name = item.name;
  if (qty > 1) await item.update({ "system.quantity": qty - 1 });
  else await item.delete();
  const said = { clean: "Salvage.Clean", rough: "Salvage.Rough", botched: "Salvage.Rough" }[degree] ?? "Salvage.Done";
  tell("info", said, { item: name, into: `${y.qty}x ${y.name}` });
}

/**
 * The check a salvage by hand makes: the material's tool, at its DC, rolled by
 * whoever owns the character (the player at their own screen, or the GM when
 * nobody who owns it is here).
 *
 * @param {Actor} actor
 * @param {string} itemId
 * @returns {Promise<number|null>}
 */
async function gbSalvageRoll(actor, itemId, helper = null) {
  const item = actor?.items?.get(itemId);
  const y = item ? gbSalvageYield(gbSalvageFacts(item)) : null;
  if (!y) return null;
  // The Help action on a tool check needs someone who can use the tool. A
  // helper who cannot is said so, and the roll goes ahead without them.
  let advantage = false;
  if (helper) {
    advantage = gbProficientTools(helper).includes(y.tool);
    if (!advantage) gbInfo("Salvage.NoHelp", { helper: helper.name, tool: gbToolLabel(y.tool) });
  }
  return gbRequestPlayerRoll({
    actor, tool: y.tool, dc: y.dc, advantage,
    label: advantage ? gbT("Salvage.RollLabelHelped", { item: item.name, helper: helper.name })
      : gbT("Salvage.RollLabel", { item: item.name }),
    requestedBy: game.user.isGM ? null : game.user.id
  });
}

/** A player asking to salvage at a shop. Mirrors gbRequestCraft. */
function gbRequestSalvage(actor, merchant, itemId, mode = "salvage") {
  if (!actor || !itemId) return;
  gbAskGM(GB_SALVAGE_REQUEST, { mode, merchantUuid: merchant?.uuid ?? "", actorUuid: actor.uuid, itemId }, { asked: "Salvage.Asked" });
}

/** The GM's side of that, with the same ownership check a craft request gets. */
async function gbOnSalvageRequest(data, senderId = null) {
  if (data?.kind !== GB_SALVAGE_REQUEST) return;
  // Not where this world does not play crafting (0.140.0), whatever a client
  // sends; the one who sent it is told why (0.143.0).
  if (!gbPlaysOn("craft")) { gbTellUser(senderId, "warn", "Plays.Off.Craft"); return; }
  const asked = await gbFromRequest(data, senderId);
  if (!asked) return;
  // Salvage and mend share the request: both are one item, one owner, one fee.
  // In the character's craft queue (0.153.0), as a craft is: two presses at
  // once both found the item and both paid out its salvage.
  const job = data.mode === "preserve" ? gbPreserve : data.mode === "mend" ? gbMend : gbSalvage;
  return gbOneAtATime(`craft:${asked.actor.uuid}`, () => job(asked.actor, asked.merchant, data.itemId, asked.user.id));
}

/**
 * A player asking for a job to be started.
 *
 * Mirrors gbRequestOrder exactly, including sending ids rather than the thing
 * itself: an order sends a merchant and an actor and lets the GM resolve the
 * item, and this sends a merchant, an actor and the key of the row that was
 * pressed. The GM rebuilds the row from the actor's own bag, so a forged or
 * stale key finds nothing and a commit can only ever be a job the actor really
 * can start, at this world's own numbers.
 *
 * @param {Actor} actor
 * @param {Actor|null} merchant
 * @param {object} row
 * @returns {void}
 */
function gbRequestCraft(actor, merchant, row, { help = false, components = [] } = {}) {
  if (!actor || !row?.key) return;
  gbAskGM(GB_CRAFT_REQUEST, { merchantUuid: merchant?.uuid ?? "", actorUuid: actor.uuid, rowKey: row.key, help: !!help,
    components: [...(components ?? [])] }, { asked: gbCraftClock() ? "Craft.AskedLedger" : "Craft.Asked" });
}

/** The GM's side of that. */
async function gbOnCraftRequest(data, senderId = null) {
  if (data?.kind !== GB_CRAFT_REQUEST) return;
  // Not where this world does not play crafting (0.140.0), whatever a client
  // sends; the one who sent it is told why (0.143.0).
  if (!gbPlaysOn("craft")) { gbTellUser(senderId, "warn", "Plays.Off.Craft"); return; }
  // It commits on its own (charges a purse, writes a record, takes items), so
  // a request for someone else's character is refused with no hint to whoever
  // sent it, and logged on the GM's client (gbFromRequest).
  const asked = await gbFromRequest(data, senderId);
  if (!asked) return;
  const { actor, merchant, user } = asked;

  // One at a time for a character, the rebuild and the start together: a
  // second press while the first one's roll is open would otherwise pass the
  // same rebuild against the same parts, and both would be made (v0.118.0
  // review; every craft by hand rolls with crafting time off).
  return gbOneAtATime(`craft:${actor.uuid}`, async () => {
    // Rebuilt, never taken from the message. The row carries a fee, a number of
    // days and a DC, and a client is not the place any of those come from.
    await gbWarmCraftBases(actor, merchant);
    const row = gbWorkbenchRowsFor(actor, merchant).find(r => r.key === data.rowKey);
    if (!row?.canStart) {
      // Ownership just passed, so this is not forgery: the actor's own bag
      // moved between the press and this rebuild, most likely another job
      // already took the parts. The player pressed Start and deserves a word,
      // not the silence this used to leave them with.
      gbTellUser(user.id, "warn", "Craft.NoLongerAvailable");
      return;
    }

    await gbStartCraft(actor, merchant, row, user.id, { help: !!data.help,
      components: Array.isArray(data.components)
        ? data.components.map(c => (c && typeof c === "object" ? { id: String(c.id ?? ""), qty: Math.floor(Number(c.qty) || 0) } : String(c)))
        : [] });
  });
}

/**
 * Commit: take the money, put the job on the clock, and take the parts.
 *
 * Money and parts both change hands now rather than at completion, matching
 * how an upgrade already behaves. A player who walks away has paid, which is
 * the point of a deposit. The fee was quoted, displayed and written into the
 * record from the first version of this function, and never actually taken:
 * gbChargeCommission was called by upgrade-ui.js and order-ui.js and by
 * nothing here. The refund path was wired regardless, so a free signature
 * craft that the GM then cancelled paid the party 2000 gp out of the shop's
 * till.
 *
 * The order of the last three steps is deliberate and is not the order they
 * were written in. Charge, then record, then consume. A failure anywhere after
 * the record leaves a job in the ledger that a GM can see and cancel; a
 * failure after the consume, which is what happened when the materials went
 * first, leaves a player with no parts, no job and nothing to point at. That
 * is also why this only ever runs on a GM's client now: see gbRequestCraft.
 *
 * Every refusal below used to warn locally and nothing else, which is correct
 * for the GM's own direct press and wrong for a player's: gbOnCraftRequest
 * runs this on the GM's client on a player's behalf, after already telling
 * that player "a GM will take it from here". requestedBy is how a refusal
 * finds its way back to whoever actually pressed Start; left null, a GM's own
 * press behaves exactly as before.
 *
 * @param {Actor} actor
 * @param {Actor|null} merchant
 * @param {object} row  one row from gbWorkbenchRows
 * @param {string|null} [requestedBy]  the user who asked, or null for a GM's own press
 * @returns {Promise<void>}
 */
async function gbStartCraft(actor, merchant, row, requestedBy = null, { help = false, components = [], roll = null } = {}) {
  // The merged table, not the built-in constant: row.recipeId can name a row
  // that only exists because a GM's journal added it, or a built-in id whose
  // form, parts or tools the journal replaced outright. Reading GB_RECIPES
  // here would silently do nothing for the first case and quietly plan the
  // wrong item for the second, which is exactly the failure this feature
  // exists not to have.
  const recipe = gbWorldRecipes().table.find(r => r.id === row.recipeId);
  if (!recipe) {
    // No key ever existed for this one, on either side: a recipe vanishing
    // between the quote and the commit is not a shape a GM's own press could
    // reach. A GM's own press stays exactly as silent as before; a player who
    // was told "a GM will take it from here" still deserves a word.
    if (requestedBy) gbTellUser(requestedBy, "warn", "Craft.NoLongerAvailable");
    return;
  }

  const plan = gbCraftPlan({
    recipe, tier: row.tier, element: row.element, venue: row.venue ?? (merchant ? "shop" : "self"),
    parts: [{ name: row.partName, qty: row.take ?? row.need, harvest: row.partSignature,
              ...(row.partCreature ? { creature: row.partCreature } : {}) }],
    creature: row.creature, outputPriceGp: 0,
    // A rare craft: its creature's snapshot for the target, and the common
    // parts picked to go with the rare one.
    ...(row.rare ? { extra: { kind: row.kind, creature: row.creature, rare: row.snapshot }, extraParts: row.extraParts ?? [] } : {})
  }, gbCraftRules());

  // The quoted numbers, not recomputed ones, so what the player agreed to is
  // what they get.
  plan.feeGp = row.feeGp;
  plan.days = row.days;
  plan.dc = row.dc;

  // The packs, before the purse. A journal row naming a weapon or a consumable
  // dnd5e does not ship parses happily, and the failure used to land at
  // resolution with the materials already gone. See gbUnresolvableRecipes,
  // which is the same lookup reported ahead of time in diagnostics.
  if (!(await gbCraftIndexHit(plan.target))) {
    const data = { item: gbMundaneName(plan.target) || row.targetName, pack: plan.target?.pack ?? "" };
    // "Check the recipe journal" is a GM's own next step, not a player's, so
    // a player hears a plainer version rather than the GM's own diagnostic.
    // A found recipe names no pack; its item has simply gone (a module off).
    if (requestedBy) gbTellUser(requestedBy, "warn", "Craft.NoSuchItemPlayer", data);
    else gbWarn(plan.target?.uuid ? "Craft.ItemGone" : "Craft.NoSuchItem", data);
    return;
  }

  // Rare and above need more than parts (the owner's ruling, 2026-10-04): the
  // components the player picked from their bag, counted by the unit, and the
  // plain item a magic version is made from. Asked here as well as on the
  // row: a pick crosses a socket.
  const need = Number(row.components) || 0;
  const pool = need ? gbComponentCandidates(actor, row) : [];
  // None picked (the Workbench no longer asks, v0.119.0): the cheapest, as the row said.
  if (need && !gbPickedUnits(components, pool)) components = gbAutoComponents(actor, row) ?? [];
  const tell = (key, data) => (requestedBy ? gbTellUser(requestedBy, "warn", key, data) : gbWarn(key, data));
  if (gbPickedUnits(components, pool) !== need) return tell("Craft.PickCount", { count: need });
  const base = row.baseItem ? gbFindBaseItem(actor, row.baseItem) : null;
  if (row.baseItem && !base) return tell("Craft.NeedsBaseWarn", { item: gbMundaneName({ baseItem: row.baseItem }) });
  // Each picked stack and how many of it: {item, take}, as gbMaterialsTaking gives them.
  const pickedItems = gbPickedComponents(components, pool)
    .map(p => ({ item: actor.items.get?.(p.id) ?? [...actor.items].find(i => String(i.id) === p.id), take: p.qty }))
    .filter(p => p.item);

  // Help with the work, when the character chose to: a check with the
  // recipe's own tool against the job's DC, on the rule upgrades already use
  // (gbHelpOutcome). A good roll takes days off; a miss saves none, and at a
  // shop adds to the fee for getting in the way. Before the purse, so what is
  // charged is what the roll made it.
  let days = Math.max(1, Number(row.days) || 1);
  let quotedFee = Math.max(0, Number(row.feeGp) || 0);
  // Crafting time off (v0.118.0): made the moment it starts, on a check by
  // hand, the days only a suggestion. Help only ever saved days, so it is
  // never rolled then.
  const clock = gbCraftClock();
  if (!clock) help = false;
  let helped = false;
  let rollTotal = 0;
  let daysSaved = 0;

  // "Lower the fee or the days" is advice for whoever is holding the
  // commission panel's dials, which a player pressing Start never is, and
  // work by hand has no dials at all: it is materials they cannot buy.
  const refuse = (feeGp) => {
    if (!merchant) {
      if (requestedBy) gbTellUser(requestedBy, "warn", "Craft.CannotAffordMaterials", { actor: actor.name, feeGp });
      else gbWarn("Craft.CannotAffordMaterials", { actor: actor.name, feeGp });
    } else if (requestedBy) gbTellUser(requestedBy, "warn", "Craft.CannotAfford", { actor: actor.name, feeGp });
    else gbWarn("Commission.CannotAfford", { actor: actor.name, feeGp });
  };
  // The quote, before any roll: a character who cannot pay never rolls the
  // work, and never risks its part for a job that cannot start.
  if (quotedFee > 0 && gbCoinsToGp(gbPurseOf(actor)) < quotedFee) return refuse(quotedFee);

  // Rare and above, by your own hand: the work itself is a check, the
  // recipe's tool against its DC, as it starts (the owner's ruling,
  // 2026-10-04). Missed, it takes half again as long; a natural 1 ruins the
  // key part (the craft's own part, the rare one for a rare craft) and
  // nothing is made, nothing else is taken. At a shop the shop bears that.
  const venue = row.venue ?? (merchant ? "shop" : "self");
  let work = null;
  if (gbCraftMustRoll(row.rarity, venue, { clock })) {
    // A roll handed in (the By hand rehearsal only) stands for the dice.
    const rolled = await (roll ?? gbRollSkillCheck)({ actor, tool: recipe.tools, dc: row.dc, requestedBy, wantNatural: true,
      label: gbT("Craft.WorkLabel", { item: row.targetName }) });
    if (!rolled || !Number.isFinite(Number(rolled.total))) {
      if (requestedBy) gbTellUser(requestedBy, "warn", "Roll.Empty");
      else gbWarn("Roll.Empty");
      return;
    }
    work = gbCraftWorkOutcome({ total: rolled.total, fumble: rolled.fumble, dc: row.dc, days });
    rollTotal = Number(rolled.total);
    if (work.outcome === "ruined") {
      const key = plan.parts?.[0];
      if (key) await gbConsumeMaterials(actor, [{ ...key, qty: 1 }]);
      await ChatMessage.create(gbRehearsalMessage(actor, {
        speaker: { alias: actor.name },
        content: `<div class="grand-bazaar-report"><div class="gb-no">${gbT("Craft.Ruined", { actor: actor.name, part: key?.name ?? row.partName, item: row.targetName })}</div>
          <div class="gb-report-meta">${gbT("Card.Check", { skill: gbToolLabel(recipe.tools), total: rollTotal, dc: row.dc })}</div></div>`
      }));
      return;
    }
    // With no days to lose, a miss is not "half again as long": nothing is
    // made, and nothing is paid or taken, so the work can be tried again.
    if (!clock && work.outcome === "slow") {
      await ChatMessage.create(gbRehearsalMessage(actor, {
        speaker: { alias: actor.name },
        content: `<div class="grand-bazaar-report"><div class="gb-no">${gbT("Craft.MissedNow", { item: gbEscapeHtml(row.targetName), actor: gbEscapeHtml(actor.name) })}</div>
          <div class="gb-report-meta">${gbT("Card.Check", { skill: gbToolLabel(recipe.tools), total: rollTotal, dc: row.dc })}</div></div>`
      }));
      return;
    }
    days = work.days;
    // The work's own roll stands for help with it: no second roll, and a
    // good one takes days off as help would (by hand, never a fee).
    if (help) {
      const out = gbHelpOutcome({ total: rollTotal, dc: row.dc, baseDays: days, feeGp: quotedFee }, gbCraftRules());
      helped = true;
      daysSaved = Math.min(days - 1, out.daysSaved);
      days -= daysSaved;
    }
    help = false;
  }

  if (help) {
    const total = await gbRollSkillCheck({ actor, tool: recipe.tools, dc: row.dc, requestedBy,
      label: gbT("Craft.HelpLabel", { item: row.targetName }) });
    if (total !== null) {
      const out = gbHelpOutcome({ total, dc: row.dc, baseDays: days, feeGp: quotedFee }, gbCraftRules());
      helped = true;
      rollTotal = total;
      daysSaved = Math.min(days - 1, out.daysSaved);
      days -= daysSaved;
      // The surcharge is a shop's, for getting in its way. By your own hand
      // a miss costs time, not more materials.
      if (merchant) quotedFee = out.feeGp;
    }
  }
  plan.days = days;
  plan.feeGp = quotedFee;

  // Checked before anything is taken, the way gbCommissionPanel does it.
  // Discovering you cannot pay after your materials are gone is the worst
  // possible order for this. A quote of 0 (materials turned off) is free
  // rather than unaffordable, so it is never refused and never charged.
  const feeGp = quotedFee;
  if (feeGp > 0) {
    // Again after a help roll, which can add to a shop's fee.
    if (gbCoinsToGp(gbPurseOf(actor)) < feeGp) return refuse(feeGp);
    // gbChargeCommission, not a new helper: it is the one place a character
    // pays for work, it makes change out of the purse rather than rebuilding
    // it from a total, and it credits the till when there is one.
    if (!(await gbChargeCommission(actor, feeGp, merchant))) return refuse(feeGp);
  }

  const record = gbCraftRecord({
    id: foundry.utils.randomID(),
    actorUuid: actor.uuid, actorName: actor.name,
    merchantUuid: merchant?.uuid ?? "", merchantName: merchant?.name ?? "",
    plan, feeGp, days, dc: row.dc, skill: helped || (!clock && work) ? recipe.tools : "", rollTotal, helped,
    // Off the clock it is due now, and finished below.
    dueWorldTime: (game.time?.worldTime ?? 0) + (clock ? days * 86400 : 0),
    // The magic it takes (a magical part, a magic component picked), handed back if the GM cancels it.
    returnOnCancel: gbMagicReturnable([...gbMaterialsTaking(actor, plan.parts), ...pickedItems])
  });
  record.plan.components = pickedItems.map(p => (p.take > 1 ? `${p.item.name} x${p.take}` : p.item.name));
  // The parts it takes, as they will be taken (a Flawless part counts two,
  // so two boulders can be four parts), for its cards (gbCraftUsedText).
  record.plan.partsUsed = gbMaterialsTaking(actor, plan.parts).map(({ item, take }) => (take > 1 ? `${item.name} x${take}` : item.name));
  if (base) record.plan.baseUsed = base.name;
  // Made at once: the finished card gives the days as a suggestion, and the check that made it.
  if (!clock) { record.instant = true; record.checkLabel = work ? gbToolLabel(recipe.tools) : ""; }

  // Recorded before the parts are consumed. If the write fails the player
  // still has their materials; if the consume fails a GM has a job in the
  // ledger to look at. The reverse order loses the parts with nothing to show
  // for them.
  await gbAddCommission(record);
  // For the saga: the work begun, where, and how long it will take. Work
  // made at once is told once, as finished.
  if (clock) await gbSagaRecordQuietly({ type: "craft-begun", by: actor.uuid, byName: actor.name, item: row.targetName,
    shop: merchant?.name ?? "", days }, actor);
  await gbConsumeMaterials(actor, plan.parts);
  // The components picked, as many of each as picked, and the plain item,
  // by id: never a same-named other.
  for (const { item, take } of [...pickedItems, ...(base ? [{ item: base, take: 1 }] : [])]) {
    const held = Number(item.system?.quantity) || 1;
    if (held > take) await item.update({ "system.quantity": held - take });
    else await item.delete();
  }

  // Off the clock: finished here, by the very path the clock would take
  // (gbResolveDueNow, in the job list's own queue), so the ledger, the saga
  // and the finished card read exactly as a craft that waited its days.
  if (!clock) {
    await gbOneAtATime("commissions", () => gbResolveDueNow(Number(game.time?.worldTime) || 0, record.id));
    // Met, and still nothing made (its item gone from the packs): the GM has
    // the orphan whisper, and the player hears it too, not silence.
    if (gbAllCommissions().find(r => r.id === record.id)?.state === "orphaned") {
      await ChatMessage.create(gbRehearsalMessage(actor, { speaker: { alias: merchant?.name || actor.name },
        content: `<div class="grand-bazaar-report"><div class="gb-no">${gbT("Craft.CameToNothing", { item: gbEscapeHtml(row.targetName) })}</div></div>` }));
    }
    return;
  }

  await ChatMessage.create(gbRehearsalMessage(actor, {
    speaker: { alias: merchant?.name || actor.name },
    content: `
      <div class="grand-bazaar-report">
        ${gbT("Craft.Started", { item: row.targetName })}
        <div class="gb-report-meta">${gbCount("Card.Days", days, { days })}</div>
        ${gbCraftUsedText(record)}
        ${work ? `<div class="gb-report-meta">${gbT(work.outcome === "slow" ? "Craft.WorkSlow" : "Craft.WorkMet", { total: rollTotal, dc: row.dc })}</div>` : ""}
        ${helped ? `<div class="gb-report-meta">${daysSaved > 0
          ? gbCount("Craft.Helped", daysSaved, { actor: actor.name })
          : gbT(feeGp > Number(row.feeGp) ? "Craft.HelpMissedFee" : "Craft.HelpMissed", { actor: actor.name, fee: Math.round((feeGp - Number(row.feeGp)) * 100) / 100 })}</div>` : ""}
      </div>`
  }));
}

/**
 * What a craft took, for its cards (v0.125.0): every part with how many, the
 * plain item, the components and the ink, and, on a line of its own, what was
 * paid. Found live: the Eye Lens's card named only its two gems, though the
 * Keen Eye, two Flawless boulders and 20,000 gp went too.
 *
 * @param {object} record  the craft's job (gbCraftRecord)
 * @returns {string} the card's lines, escaped
 */
function gbCraftUsedText(record) {
  const plan = record?.plan ?? {};
  const things = [...(plan.partsUsed ?? []), ...(plan.baseUsed ? [plan.baseUsed] : []), ...(plan.components ?? []), ...(plan.ink ? [plan.ink] : [])];
  const fee = Number(record?.feeGp) || 0;
  return (things.length ? `<div class="gb-report-meta">${gbEscapeHtml(gbT("Craft.UsedUp", { things: things.map(String).join(", ") }))}</div>` : "")
    + (fee > 0 ? `<div class="gb-report-meta">${gbEscapeHtml(gbT("Craft.Paid", { gp: gbGpText(fee) }))}</div>` : "");
}

/** Open it, from either seat. */
function gbOpenWorkbench({ actor, merchant = null } = {}) {
  if (!actor) return null;
  // An old card's Open the Workbench, after this world stopped playing crafting
  // (0.140.0): said, not silent (0.143.0).
  if (!gbPlaysOn("craft")) { gbWarn("Plays.Off.Craft"); return null; }
  return new GBWorkbench({ actor, merchant }).render(true);
}

/**
 * What the header control should say and do, for a player's own character
 * sheet.
 *
 * The shop's opener does NOT live here. It lives beside Haggle, Sell, Order
 * and Steal on the Item Piles merchant window instead (gbMerchantButtons in
 * main.js), because that is the window a player actually opens at a counter
 * and a shop's own actor sheet is not: a GM opening the raw sheet is not the
 * ordinary way anyone reaches a shop. This is only ever the downtime seat.
 *
 * @param {Actor} actor
 * @returns {{label: string, icon: string, onClick: Function}|null}
 */
function gbWorkbenchButtonFor(actor) {
  if (!actor || actor.type !== "character") return null;
  // A shop is built as a character, and a shop does not craft for itself:
  // found live, the Workbench's entry sat on every shop's sheet.
  if (typeof gbShopData === "function" && gbShopData(actor)) return null;
  if (!gbSetting("craftEnabled", true) || !gbSetting("craftSelfEnabled", true)) return null;

  return {
    label: gbT("Craft.ButtonSelf"), icon: "fas fa-hammer",
    onClick: () => gbOpenWorkbench({ actor })
  };
}

/**
 * Wire the downtime opener onto a character's own sheet, on whichever hook
 * actually fires for it.
 *
 * Registered on both, deliberately, and for the same reason gbActorSheetButtons
 * in main.js is: getActorSheetHeaderButtons is the ApplicationV1 hook and only
 * fires for a sheet class that has not moved off it, while dnd5e's own
 * character sheet is ApplicationV2 as of the verified 5.2.5, where
 * getHeaderControlsApplicationV2 is the one that actually reaches it. A build
 * that registered only the first would show the control on no sheet in a live
 * game and nothing would say why.
 *
 * Unlike gbActorSheetButtons in main.js, this is not gated on isGM, and the
 * split is between the window and the commit rather than between who may open
 * what. Crafting in downtime is a player's own act on their own character
 * sheet, so the window is theirs: it reads their bag, quotes the job and lets
 * them press Start. The commit is not theirs. gbStartCraft writes the
 * commissions world setting, which no player may write, so a player's press
 * travels to the GM's client as a request and runs there. This said the
 * opposite before, as a design decision, and what actually happened was that
 * a player's materials were consumed on their own client and the write then
 * rejected, leaving no job and no parts.
 */
function gbRegisterWorkbenchHooks() {
  // On a character's own sheet, for its player as well as the GM. Drawn by
  // main.js with the rest of the sheet's entries; see gbSheetMenu.
  gbAddSheetActions(({ kind, doc }) => {
    if (kind !== "actor") return [];
    const button = gbWorkbenchButtonFor(doc);
    return button ? [{ key: "workbench", group: "workbench", hint: "GRAND-BAZAAR.Panel.Hint.Workbench",
                       // Read when the card opens, not on every render of the sheet (review).
                       badges: () => gbWorkbenchBadges(doc), ...button }] : [];
  });
}

/**
 * What waits at the Workbench, as pills beside its name on a character's card
 * (owner's pick 3A, 0.136.0): "2 to study", "1 being made", or none. Each is
 * read on its own, and one that cannot be read is left out.
 * @param {Actor} actor
 * @returns {Array<{text: string, tone: string}>}
 */
function gbWorkbenchBadges(actor) {
  const said = [];
  try {
    const study = gbSetting("discoverRecipes", true) ? gbStudyCandidatesOf(actor).length : 0;
    if (study) said.push({ text: gbCount("Panel.Badge.Study", study), tone: "warn", count: study });
  } catch { /* the parts unread: say nothing of them */ }
  try {
    const making = gbWorkbenchInHand(gbAllCommissions(), actor?.uuid, game.time?.worldTime ?? 0).length;
    if (making) said.push({ text: gbCount("Panel.Badge.Making", making), tone: "ok", count: making });
  } catch { /* the ledger unread: say nothing of it */ }
  return said;
}

// ── What a study says ───────────────────────────────────────────────────
// docs/superpowers/specs/2026-10-03-discovery-voices-design.md
//
// Six lines per skill: the line a player's harvest book page ends with when
// recipes are still unlearned, and the chat card's title, text, button and
// its two outcomes. Arcana speaks of galdr, Nature of the hunters' verses,
// Religion of the völva's chants, and any other skill of the skalds' own
// verse. The GM rewrites any of it, and which skill each kind of creature
// rolls, in one settings window. Kept in this file rather than one of its
// own: a server that has not restarted keeps its old list of files, and a
// settings menu naming a class from an unread file would stop every setting.

/** A skill's lines, in the order the window lists them. */
const GB_DISCOVERY_LINES = Object.freeze(["page", "title", "text", "button", "met", "missed"]);

/** The skills with a voice of their own; any other speaks the skald's verse ("default"). */
const GB_DISCOVERY_VOICES = Object.freeze(["arc", "nat", "rel"]);

/**
 * A line, filled in: {actor}, {parts}, {skill}, {count} (a word), and
 * {one|many}, which picks the first for a count of one and the second
 * otherwise. Anything else in braces is left as written.
 *
 * @param {string} text
 * @param {{actor?: string, parts?: string, skill?: string, count?: number}} values
 * @returns {string}
 */
function gbDiscoveryFill(text, { actor = "", parts = "", skill = "", count = 0 } = {}) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const values = { actor, parts, skill, count: gbCountWord(n) };
  return String(text ?? "")
    .replace(/\{([^{}|]*)\|([^{}|]*)\}/g, (match, one, many) => (n === 1 ? one : many))
    .replace(/\{(actor|parts|skill|count)\}/g, (match, key) => String(values[key] ?? ""));
}

/** A line the world has written: a page line may be blank (say nothing), any other must say something. */
function gbDiscoveryLineSet(line, value) {
  return typeof value === "string" && (line === "page" || value.trim() !== "");
}

/** The shipped line, from the language file. */
function gbDiscoveryShipped(voice, line) {
  return gbLabel("DiscoveryVoice", `${voice}.${line}`, "");
}

/**
 * A skill's six lines: the world's wording for that skill, then its shipped
 * voice, then the world's wording for any other skill, then the skald's verse.
 *
 * @param {string} skill  a dnd5e skill id, or "default" for any other skill
 * @param {object} [wording]  the world's, as the discoveryWording setting holds it
 * @returns {{page: string, title: string, text: string, button: string, met: string, missed: string}}
 */
function gbDiscoveryWords(skill, wording = {}) {
  const own = wording?.[skill] ?? {};
  const any = wording?.default ?? {};
  const out = {};
  for (const line of GB_DISCOVERY_LINES) {
    if (gbDiscoveryLineSet(line, own[line])) out[line] = own[line].trim();
    else if (GB_DISCOVERY_VOICES.includes(skill)) out[line] = gbDiscoveryShipped(skill, line);
    else if (gbDiscoveryLineSet(line, any[line])) out[line] = any[line].trim();
    else out[line] = gbDiscoveryShipped("default", line);
  }
  return out;
}

/**
 * The hint naming the fill-ins, braces and all. Read rather than formatted:
 * Foundry's format fills every {…} it finds, and "{thing|things}" is no value
 * it is ever given.
 */
function gbDiscoveryFillInsHint() {
  return game.i18n.localize("GRAND-BAZAAR.DiscoveryWording.FillIns");
}

/** Every kind of creature a part can come from, the system's own list and the module's. */
function gbDiscoveryTypes() {
  const system = Object.keys(globalThis.CONFIG?.DND5E?.creatureTypes ?? {});
  return [...new Set([...Object.keys(GB_DISCOVERY_SKILLS), ...system])].sort();
}

/**
 * The map with one kind of creature ticked or unticked under a skill. Ticked,
 * it rolls that skill; unticked, it goes back to its shipped skill.
 *
 * @param {Record<string, string>} map
 * @param {string} type
 * @param {string} skill
 * @param {boolean} on
 * @returns {Record<string, string>}
 */
function gbDiscoveryToggleType(map, type, skill, on) {
  const out = { ...map };
  if (on) out[type] = skill;
  else if (out[type] === skill) out[type] = GB_DISCOVERY_SKILLS[type] ?? "arc";
  return out;
}

/** Each skill and the kinds of creature that roll it, A to Z. */
function gbDiscoveryRolledBy(map) {
  const out = {};
  for (const [type, skill] of Object.entries(map ?? {})) (out[skill] ??= []).push(type);
  for (const types of Object.values(out)) types.sort();
  return out;
}

/**
 * What the window saves: only what differs from the shipped defaults, so a
 * later change to a shipped voice still reaches a world that never touched it.
 * A skill without a voice of its own is measured against the window's "any
 * other skill", which it would otherwise speak.
 *
 * @param {{map: Record<string, string>, wording: Record<string, object>}} state
 * @returns {{map: Record<string, string>, wording: Record<string, object>}}
 */
function gbDiscoveryWordingDiff({ map = {}, wording = {} } = {}) {
  const outMap = {};
  for (const [type, skill] of Object.entries(map)) {
    if (skill && skill !== (GB_DISCOVERY_SKILLS[type] ?? "arc")) outMap[type] = skill;
  }
  const outWording = {};
  for (const [skill, lines] of Object.entries(wording)) {
    // What the skill says with no lines of its own.
    const base = GB_DISCOVERY_VOICES.includes(skill) || skill === "default"
      ? gbDiscoveryWords(skill, {}) : gbDiscoveryWords(skill, { default: wording.default });
    const diff = {};
    for (const line of GB_DISCOVERY_LINES) {
      const value = typeof lines?.[line] === "string" ? lines[line].trim() : undefined;
      if (value === undefined || value === String(base[line] ?? "").trim()) continue;
      // A blank line other than the page's says nothing new: it falls through.
      if (value === "" && line !== "page") continue;
      diff[line] = value;
    }
    if (Object.keys(diff).length) outWording[skill] = diff;
  }
  return { map: outMap, wording: outWording };
}

/**
 * The window: each skill beside the creatures that roll it, and the chosen
 * skill's lines with a preview that follows the typing (layout C). Nothing is
 * written until Save.
 */
class GBDiscoveryWording extends GBWbHbs(GBWbAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-discovery-wording",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.DiscoveryWording", icon: "fas fa-feather", resizable: true },
    position: { width: 780, height: 680 },
    form: { handler: GBDiscoveryWording.#onSubmit, closeOnSubmit: true },
    classes: ["grand-bazaar", "gb-discovery-wording"],
    actions: { pick: GBDiscoveryWording.#onPick, reset: GBDiscoveryWording.#onReset, restore: GBDiscoveryWording.#onRestore }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/discovery-wording.hbs" } };

  /**
   * The window's working copy: who rolls what; each skill's own lines only,
   * as saved or typed here, never a fallback (so a skill without a voice
   * keeps following "any other skill"); the skill shown; skills added here.
   */
  #map = null;
  #own = null;
  #active = "arc";
  #added = [];
  #wired = false;

  #load() {
    if (this.#map) return;
    this.#map = gbDiscoverySkillMap(gbSetting("discoverySkillMap", {}) ?? {}, gbDiscoveryTypes());
    this.#own = foundry.utils.deepClone(gbSetting("discoveryWording", {}) ?? {});
  }

  /** Arcana, Nature, Religion, every skill the map or the wording uses, those added here, then any other skill. */
  #skills() {
    const used = [...Object.values(this.#map ?? {}), ...Object.keys(this.#own ?? {}), ...this.#added];
    const rest = [...new Set(used)].filter(s => s !== "default" && !GB_DISCOVERY_VOICES.includes(s)).sort();
    return [...GB_DISCOVERY_VOICES, ...rest, "default"];
  }

  /** Show this skill. */
  pick(skill) {
    this.#load();
    this.#active = String(skill ?? "arc");
  }

  /** A line typed for the skill shown. */
  type(line, value) {
    this.#load();
    if (!GB_DISCOVERY_LINES.includes(line)) return;
    (this.#own[this.#active] ??= {})[line] = String(value ?? "");
  }

  /** A kind of creature ticked or unticked under a skill. */
  toggleType(type, skill, on) {
    this.#load();
    this.#map = gbDiscoveryToggleType(this.#map, type, skill, on);
  }

  /** A skill of the system's added to the list, and shown. */
  addSkill(skill) {
    this.#load();
    if (!skill) return;
    this.#added.push(skill);
    this.#active = skill;
  }

  /** The skill shown back to its shipped voice (a skill without one, to any other skill's). */
  reset() {
    this.#load();
    delete this.#own[this.#active];
  }

  /** Every skill's wording and who rolls what as the module ships them. */
  restoreDefaults() {
    this.#map = gbDiscoverySkillMap({}, gbDiscoveryTypes());
    this.#own = {};
    this.#added = [];
    this.#active = "arc";
  }

  /** What Save would store (gbDiscoveryWordingDiff). */
  diff() {
    this.#load();
    return gbDiscoveryWordingDiff({ map: this.#map, wording: this.#own });
  }

  #label(skill) {
    return skill === "default" ? gbT("DiscoveryWording.AnySkill") : gbStudySkillName(skill);
  }

  #typeLabel(type) {
    const label = globalThis.CONFIG?.DND5E?.creatureTypes?.[type]?.label;
    return label ? game.i18n.localize(label) : type;
  }

  /** The active skill's lines, filled in with a sample character, its first creature's rare part, and two recipes. */
  #preview() {
    const skill = this.#active;
    const words = gbDiscoveryWords(skill, this.#own);
    const type = (gbDiscoveryRolledBy(this.#map)[skill] ?? [])[0] ?? "";
    const part = GB_HARVEST_RARE[type]?.[0]?.part ?? GB_HARVEST_BY_TYPE[type]?.[0]?.part ?? "Heart";
    const values = { actor: game.user?.character?.name || gbT("DiscoveryWording.SampleActor"), parts: part,
      skill: skill === "default" ? gbStudySkillName("his") : this.#label(skill), count: 2 };
    return Object.fromEntries(GB_DISCOVERY_LINES.map(line => [line, gbDiscoveryFill(words[line], values)]));
  }

  async _prepareContext() {
    this.#load();
    const skills = this.#skills();
    if (!skills.includes(this.#active)) this.#active = "arc";
    const active = this.#active;
    const by = gbDiscoveryRolledBy(this.#map);
    const words = gbDiscoveryWords(active, this.#own);
    return {
      skills: skills.map(id => ({ id, label: this.#label(id), active: id === active,
        rolledBy: id === "default" ? gbT("DiscoveryWording.AnySkillHint")
          : (by[id] ?? []).map(t => this.#typeLabel(t)).join(", ") || gbT("DiscoveryWording.NoTypes") })),
      addable: Object.entries(globalThis.CONFIG?.DND5E?.skills ?? {}).filter(([id]) => !skills.includes(id))
        .map(([id, s]) => ({ id, label: game.i18n.localize(s?.label ?? id) })),
      activeLabel: this.#label(active),
      isDefault: active === "default",
      types: gbDiscoveryTypes().map(id => ({ id, label: this.#typeLabel(id), checked: this.#map[id] === active,
        // Its shipped skill: unticked, it would only come back, so it moves by ticking it elsewhere.
        locked: this.#map[id] === active && (GB_DISCOVERY_SKILLS[id] ?? "arc") === active })),
      lines: GB_DISCOVERY_LINES.map(line => ({ line, label: gbLabel("DiscoveryLine", line, line), value: words[line] ?? "",
        long: line === "page" || line === "text" })),
      resetLabel: gbT("DiscoveryWording.Reset", { skill: this.#label(active) }),
      fillIns: gbDiscoveryFillInsHint(),
      preview: this.#preview()
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // The form outlives every redraw, so its listeners are added once.
    if (this.#wired) return;
    this.#wired = true;
    const form = this.element;
    // Typing reaches the working copy and the preview at once, so switching
    // skills keeps what was typed.
    form.addEventListener("input", (event) => {
      const name = String(event.target?.name ?? "");
      if (!name.startsWith("line.")) return;
      this.type(name.slice(5), event.target.value);
      const preview = this.#preview();
      for (const el of form.querySelectorAll("[data-preview]")) el.textContent = preview[el.dataset.preview] ?? "";
    });
    form.addEventListener("change", (event) => {
      const target = event.target;
      if (target?.dataset?.type) {
        this.toggleType(target.dataset.type, this.#active, !!target.checked);
        this.render();
      } else if (target?.name === "addSkill" && target.value) {
        this.addSkill(target.value);
        this.render();
      }
    });
  }

  static #onPick(event, target) {
    this.pick(target.dataset.skill);
    this.render();
  }

  static #onReset() {
    this.reset();
    this.render();
  }

  static async #onRestore() {
    const confirmed = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Window.DiscoveryWording" },
      content: `<p>${gbT("DiscoveryWording.RestoreAsk")}</p>`
    });
    if (!confirmed) return;
    this.restoreDefaults();
    this.render();
  }

  static async #onSubmit() {
    const diff = this.diff();
    await game.settings.set(GB_ID, "discoverySkillMap", diff.map);
    await game.settings.set(GB_ID, "discoveryWording", diff.wording);
    gbInfo("DiscoveryWording.Saved");
  }
}

Object.assign(globalThis, {
  GB_CRAFT_BASES, GB_COMPONENT_LOOT, GB_CRAFT_WORTH_FLOORS, GB_DISCOVERY_SKILLS, GB_DISCOVERY_LINES,
  GB_DISCOVERY_VOICES, GBDiscoveryWording, GBWorkbench, GB_CRAFT_MUNDANE_PRICES, GB_CRAFT_REQUEST,
  GB_SALVAGE_REQUEST
});

(globalThis.GB_RAN ??= new Set()).add("scripts/workbench.js");
