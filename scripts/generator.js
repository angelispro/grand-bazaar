/**
 * grand-bazaar | generator.js
 *
 * Turns a theme plus a handful of dials into a StockPlan: the complete decision
 * about what a shop contains, what it costs and what it is called.
 *
 * This file writes nothing. It is handed a catalogue and returns a plan, which
 * is what makes seeds meaningful and makes every rule here testable without a
 * running world. All four entry points (dialog, sheet button, importer, restock)
 * funnel through this shape, so there is exactly one place that decides stock.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** Words that mark an item as the kind of bargain the Curio uses as bait. */
const GB_CURSED_MARKERS = ["cursed", "bane", "berserker", "vicious", "sacrifice"];

/** Fraction of list price the Curio charges for cursed stock. The discount is the trap. */
const GB_CURSED_PRICE_FACTOR = 0.4;

/** Item types that sensibly come in stacks. Everything else is a singleton. */
const GB_STACKABLE_TYPES = ["consumable", "loot"];

/**
 * How much an item that matches none of a theme's keywords is worth considering.
 *
 * This is the single most important number in the file. Matched items score 4-5;
 * unmatched score 1. With ~645 catalogue entries and perhaps 40 matching any one
 * theme, an unmatched weight of 1 means volume wins and roughly four items in
 * five are off-theme. A live blacksmith came out stocking Pipes of the Sewers
 * and Slippers of Spider Climbing, which is exactly the failure the themes exist
 * to prevent.
 *
 * Mundane off-theme stock is kept but demoted: a smithy plausibly has a tinderbox
 * and a shovel, and a shop of nothing but swords reads as generated.
 */
const GB_OFF_THEME_WEIGHT = 0.15;

/**
 * Off-theme *magic* items are all but excluded. A blacksmith having a shovel is
 * texture; a blacksmith having Slippers of Spider Climbing is a bug, because a
 * magic item is a thing a player will notice, ask about and try to buy.
 *
 * Themes that legitimately deal in miscellaneous enchantment set `genericMagic`
 * and skip this entirely.
 */
const GB_OFF_THEME_MAGIC_WEIGHT = 0.02;

/**
 * Score an entry against a theme's keyword boosts.
 * Multiplicative against rarity weight, so a characteristic item is more likely
 * without a keyword ever being able to smuggle in a forbidden rarity.
 * @param {object} entry
 * @param {object} theme
 * @returns {number} 0 when blocked, >= 1 otherwise
 */
function gbKeywordScore(entry, theme) {
  const haystack = String(entry.normName ?? entry.name ?? "").toLowerCase();

  for (const blocked of theme.keywords?.block ?? []) {
    if (blocked && haystack.includes(String(blocked).toLowerCase())) return 0;
  }

  let score = 1;
  for (const [word, weight] of Object.entries(theme.keywords?.boost ?? {})) {
    if (haystack.includes(String(word).toLowerCase())) score += Number(weight) || 0;
  }
  // A kind the theme names is a boost by its weight (0.137.0): an SW5E arms
  // dealer's blasters are on its trade whatever they are called.
  score += Number(gbThemeKinds(theme, entry)?.[String(entry.subtype ?? "").toLowerCase()]) || 0;
  return score;
}

/**
 * The kinds a theme sells within this entry's item type, by weight, when it
 * names any (0.137.0). SW5E's blasters, vibroblades and lightsabers are all
 * weapons, and enhanced ones all loot; only their kind tells them apart.
 * @param {object} theme
 * @param {object} entry
 * @returns {Object<string, number>|null} keys lowercased; null: the whole type
 */
function gbThemeKinds(theme, entry) {
  const kinds = theme?.subtypes?.[entry?.type];
  return kinds && typeof kinds === "object" ? kinds : null;
}

/**
 * The final selection weight for one entry.
 *
 * Composes the hard tier gate, the theme's rarity emphasis, the keyword score,
 * and the off-theme demotion. Split out from the sampling loop so the balance
 * between "characteristic" and "plausible" is one testable expression rather
 * than a line buried in a while loop.
 *
 * @param {object} entry
 * @param {object} theme
 * @param {number} tier
 * @returns {number}
 */
function gbEntryWeight(entry, theme, tier) {
  const rarityWeight = gbRarityWeight(tier, theme.rarityCurve, entry.rarity);
  if (rarityWeight <= 0) return 0;

  const keyword = gbKeywordScore(entry, theme);
  if (keyword <= 0) return 0;

  // A score of exactly 1 means no boost keyword matched at all.
  if (keyword === 1 && !theme.genericMagic) {
    const demotion = entry.rarity === "common" ? GB_OFF_THEME_WEIGHT : GB_OFF_THEME_MAGIC_WEIGHT;
    return rarityWeight * demotion;
  }

  return rarityWeight * keyword;
}

/**
 * Whether an item is one the Curio marks down.
 * @param {object} entry
 * @returns {boolean}
 */
function gbIsCursed(entry) {
  const haystack = String(entry.normName ?? entry.name ?? "").toLowerCase();
  return GB_CURSED_MARKERS.some(m => haystack.includes(m));
}

/**
 * Build the candidate pool: everything this theme could stock at this tier and
 * this settlement size, before any random choice is made.
 * @param {object[]} catalog
 * @param {object} theme
 * @param {number} tier
 * @param {number} maxGp  per-item ceiling
 * @returns {object[]}
 */
function gbBuildPool(catalog, theme, tier, wealth) {
  const types = new Set(theme.itemTypes ?? []);
  const minGp = theme.priceBand?.minGp ?? 0;
  const themeMax = theme.priceBand?.maxGp;
  const maxGp = wealth?.maxGp;
  const maxRarity = wealth?.maxRarity;

  return (catalog ?? []).filter(entry => {
    if (entry.isSpell) return false;
    if (!types.has(entry.type)) return false;
    // A theme that names the kinds it sells within a type takes only those.
    const kinds = gbThemeKinds(theme, entry);
    if (kinds && !(String(entry.subtype ?? "").toLowerCase() in kinds)) return false;

    const price = Number(entry.priceGp) || 0;
    if (price < minGp) return false;
    if (themeMax != null && price > themeMax) return false;

    // The gp ceiling governs MUNDANE goods only. Applying it to magic items
    // would be a second rarity gate, since the SRD prices them in flat bands --
    // and it made legendary items unreachable everywhere while stopping a
    // level-20 party buying a very rare item in a town.
    if (entry.rarity === "common") {
      if (maxGp != null && price > maxGp) return false;
    } else {
      if (maxRarity && !gbRarityWithin(entry.rarity, maxRarity)) return false;
      // Rarity is the real gate; this catches only the outliers whose price and
      // rarity tag disagree, so a hamlet does not shelve a 20,000 gp "uncommon".
      if (wealth?.maxMagicGp != null && price > wealth.maxMagicGp) return false;
    }

    // Raw stock is opt-in per trade. The trade goods pack is indexed so the
    // workshops can ask for components, and left to the ordinary filters it
    // put an ox, a bar of copper and a bolt of canvas behind a tavern's bar.
    if (gbIsRawStock(entry) && !gbThemeSellsRawStock(theme, entry)) return false;

    // The hard gate. A zero here is unreachable, not merely unlikely.
    if (gbRarityWeight(tier, theme.rarityCurve, entry.rarity) <= 0) return false;

    return gbKeywordScore(entry, theme) > 0;
  });
}

/**
 * Decide a stack size for an entry.
 * Magic items are always singletons: three Cloaks of Elvenkind on one peg reads
 * as a bug even when the maths allows it.
 * @param {object} entry
 * @param {{dice: function(string): number}} rng
 * @returns {number}
 */
function gbQuantityFor(entry, rng) {
  if (entry.rarity !== "common") return 1;
  if (!GB_STACKABLE_TYPES.includes(entry.type)) return 1;
  const price = Number(entry.priceGp) || 0;
  if (price <= 1) return rng.dice("2d10");
  if (price <= 25) return rng.dice("1d4+1");
  return 1;
}

/**
 * Generate a complete stock plan.
 *
 * @param {object} args
 * @param {object} args.theme    already resolved and pack-overlaid
 * @param {object} args.dials    {level, wealth, count, buyMod, sellMod, seed}
 * @param {object[]} args.catalog
 * @param {Object<string,string[]>} args.vocab
 * @param {string[]} [args.skippedPacks]  carried into the report
 * @returns {object} StockPlan. Each entry carries `priceGp`, the catalogue's
 *   EFFECTIVE price: a curated per-item value, else the compendium's, else the
 *   rarity-band fallback. The adapter writes it onto the item, because the
 *   document it clones still holds the original -- which is how a legendary with
 *   no listed price ended up on a shelf at 0 gp.
 */
function gbGenerateStock({ theme, dials, catalog, vocab, skippedPacks = [] }) {
  const rng = gbMakeRng(dials.seed);
  const tier = gbTierForLevel(dials.level);
  const steps = gbWealthTable();
  const wealth = steps[dials.wealth] ?? steps.town;

  const report = {
    unresolvedSignatures: [],
    skippedPacks: [...skippedPacks],
    scrollFailures: [],
    poolSize: 0
  };

  const pool = gbBuildPool(catalog, theme, tier, wealth);
  report.poolSize = pool.length;

  // An explicit count overrides the settlement's range; wealth sets breadth by
  // default but never overrules an instruction the GM typed.
  const target = dials.count != null && dials.count > 0
    ? Math.floor(dials.count)
    : rng.int(wealth.count[0], wealth.count[1]);

  const entries = [];
  const taken = new Set();
  // The same item often exists in more than one installed pack (Tinderbox is in
  // both the SRD and Chris's Premades). Deduping on uuid alone let a live shop
  // stock two Tinderboxes, which reads as broken. Names are the shelf-level
  // identity, so they are what must be unique.
  const takenNames = new Set();

  // ── signatures first ─────────────────────────────────────────────────────
  // Resolved by name against the catalogue, never by uuid, so one theme
  // definition works in both a 2014 and a 2024 world.
  for (const sig of theme.signature ?? []) {
    // A signature name may be a list of alternates. The 2014 and 2024 packs
    // disagree about plenty of ordinary gear -- 2014's "Rope, Hempen (50 feet)"
    // is simply "Rope" in 2024 -- and a theme has to work in both worlds without
    // being duplicated per edition.
    const alternates = Array.isArray(sig.name) ? sig.name : [sig.name];
    let hit = null;
    for (const alternate of alternates) {
      const wanted = gbNormalizeName(alternate);
      hit = (catalog ?? []).find(e => e.normName === wanted && !e.isSpell);
      if (hit) break;
    }
    if (!hit) {
      // An optional signature is one a theme would like but that a given
      // edition may simply not have. The 2024 SRD ships no tack at all, so a
      // Stable would otherwise warn on every generation about the absence of
      // something no world it runs in could provide. Silence is right there;
      // a warning the GM cannot act on is just noise.
      if (!sig.optional) report.unresolvedSignatures.push(alternates[0]);
      continue;
    }
    if (taken.has(hit.uuid) || takenNames.has(hit.normName)) continue;
    taken.add(hit.uuid);
    takenNames.add(hit.normName);
    entries.push({ uuid: hit.uuid, qty: Math.max(1, Math.floor(sig.qty) || 1), priceGp: hit.priceGp });
  }

  // ── weighted sample without replacement ──────────────────────────────────
  const remaining = pool.filter(e => !taken.has(e.uuid) && !takenNames.has(e.normName));
  const weightOf = (e) => gbEntryWeight(e, theme, tier);

  while (entries.length < target && remaining.length) {
    const chosen = gbWeightedPick(rng, remaining, weightOf);
    // Null means the pool is exhausted or every survivor is weightless. Stop,
    // rather than spinning: a short shop is correct, a hung client is not.
    if (!chosen) break;
    remaining.splice(remaining.indexOf(chosen), 1);
    taken.add(chosen.uuid);
    takenNames.add(chosen.normName);
    // Drop every other printing of the same item, so a second copy cannot be
    // drawn from a different pack later in the loop.
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (remaining[i].normName === chosen.normName) remaining.splice(i, 1);
    }
    entries.push({ uuid: chosen.uuid, qty: gbQuantityFor(chosen, rng), priceGp: chosen.priceGp });
  }

  // ── cursed discount ──────────────────────────────────────────────────────
  // Applied per entry rather than through buyPriceModifier, so the rest of the
  // Curio's stock stays honestly priced. That contrast is what makes the
  // bargain legible as a bargain.
  if (theme.cursedDiscount) {
    const byUuid = new Map((catalog ?? []).map(e => [e.uuid, e]));
    for (const entry of entries) {
      const source = byUuid.get(entry.uuid);
      if (source && gbIsCursed(source)) {
        entry.priceOverrideGp = Math.round((Number(source.priceGp) || 0) * GB_CURSED_PRICE_FACTOR * 100) / 100;
      }
    }
  }

  // ── services ─────────────────────────────────────────────────────────────
  // Appended after sampling so they never compete with stock for the item
  // count: a temple offering five rites is still a temple with a full shelf.
  const services = typeof gbServicesForTheme === "function" ? gbServicesForTheme(theme) : [];
  for (const service of services) {
    entries.push({ uuid: service.uuid, qty: 1, priceGp: service.system.price.value, isService: true });
  }

  // ── purse, identity ──────────────────────────────────────────────────────
  // Jitter so two Towns are not identically wealthy, but bounded so the tier
  // still means something.
  const currencyGp = Math.max(1, Math.round(wealth.purseGp * (0.75 + rng.next() * 0.5)));

  // ── what they are looking for ────────────────────────────────────────────
  // Drawn from the same catalogue, after sampling, so a want is never
  // something already sitting on the shelf.
  const wants = typeof gbGenerateWants === "function"
    ? gbGenerateWants({ theme, catalog, entries, rng, maxGp: wealth.maxGp, minGp: theme.priceBand?.minGp ?? 0 })
    : [];

  // Maybe a monster part, drawn from a stream of its own: taken from `rng`,
  // it would shift every draw after it, and every shop already made from a
  // seed would come back with a different keeper. Kept to three wants in all,
  // so a shop rebuilt from its seed can lose its third item want to a part.
  // Never for an SW5E shop: monster parts are not in its trade (0.137.0).
  const partWant = theme.game !== "sw5e" && typeof gbGeneratePartWant === "function"
    ? gbGeneratePartWant({ themeId: theme.id, maxGp: wealth.maxGp, rng: gbMakeRng(`${dials.seed}:parts`) })
    : null;
  if (partWant) {
    if (wants.length >= GB_WANT_COUNT.max) wants.pop();
    wants.push(partWant);
  }

  // ── the keeper ───────────────────────────────────────────────────────────
  // Last, so the one thing they will not sell can be drawn from real stock.
  const keeper = typeof gbGenerateKeeper === "function"
    ? gbGenerateKeeper({ theme, vocab, rng, entries })
    : null;

  return {
    entries,
    wants,
    keeper,
    currencyGp,
    buyMod: Number(dials.buyMod ?? theme.buyMod ?? 1),
    sellMod: Number(dials.sellMod ?? theme.sellMod ?? 0.5),
    name: gbGenerateName(theme, vocab, rng),
    description: gbGenerateDescription(theme, vocab, rng),
    themeId: theme.id,
    seed: dials.seed,
    report
  };
}

// ── a rare part on the shelf ──────────────────────────────────────────────

/** The trades that now and then stock a preserved rare part: the ones that work them. */
const GB_SHELF_RARE_SELLERS = Object.freeze(["magic-shop", "alchemist"]);

/** How often such a shop has one on the shelf. */
const GB_SHELF_RARE_CHANCE = 1 / 3;

/**
 * The toughest creature whose part a settlement's shop would see: a village's
 * up to challenge 4, a city's a young dragon at most, never an adult.
 */
const GB_SHELF_RARE_MAX_CR = Object.freeze({ hamlet: 4, village: 4, town: 8, city: 15, metropolis: 15 });

/**
 * Whether this shop has a rare part on the shelf, and what kind it could be:
 * the rare parts its trade buys (GB_WANT_RARE_PARTS), from a creature of
 * challenge 2 up to its settlement's cap. Drawn from a stream of its own, as
 * the part want is, so every shop already made from a seed keeps its stock.
 *
 * @param {{themeId: string, wealth: string, seed: string}} args
 * @returns {{parts: string[], minCr: number, maxCr: number, seed: string}|null}
 */
function gbShelfRareDraw({ themeId, wealth, seed }) {
  if (!GB_SHELF_RARE_SELLERS.includes(themeId)) return null;
  const parts = GB_WANT_RARE_PARTS[themeId] ?? [];
  if (!parts.length) return null;
  if (gbMakeRng(`${seed}:rarepart`).next() >= GB_SHELF_RARE_CHANCE) return null;
  return { parts: [...parts], minCr: 2, maxCr: GB_SHELF_RARE_MAX_CR[wealth] ?? GB_SHELF_RARE_MAX_CR.town, seed: String(seed) };
}

/**
 * The monsters of a pack's index that could have given such a part: of the
 * right challenge, of a type that yields one of the parts at that challenge.
 * Whether the statblock leaves room for it (seven kinds at most) is read off
 * the creature itself once one is picked.
 *
 * @param {Array} index  a monster pack's index, with type, CR and creature type
 * @param {{parts: string[], minCr: number, maxCr: number}} draw
 * @returns {Array}
 */
function gbShelfRareCandidates(index, draw) {
  return [...(index ?? [])].filter(r => {
    if (r?.type && r.type !== "npc") return false;
    const cr = Number(r?.system?.details?.cr) || 0;
    if (cr < draw.minCr || cr > draw.maxCr) return false;
    const type = String(r?.system?.details?.type?.value ?? "").toLowerCase();
    return (GB_HARVEST_RARE[type] ?? []).some(x => draw.parts.includes(x.part) && cr >= x.minCr);
  });
}

Object.assign(globalThis, {
  GB_CURSED_MARKERS, GB_CURSED_PRICE_FACTOR, GB_OFF_THEME_WEIGHT, GB_OFF_THEME_MAGIC_WEIGHT,
  GB_SHELF_RARE_SELLERS, GB_SHELF_RARE_CHANCE, GB_SHELF_RARE_MAX_CR
});

(globalThis.GB_RAN ??= new Set()).add("scripts/generator.js");
