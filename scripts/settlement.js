/**
 * grand-bazaar | settlement.js
 *
 * A town, rather than a shop at a time.
 *
 * Everything needed for this already existed; what was missing was the idea
 * that a GM prepping a session does not want a blacksmith, they want Riverbend.
 * Six dialogs and six seeds gives six unrelated shops that happen to be near
 * each other. One seed and one settlement gives a place.
 *
 * What "a place" adds over six shops is only this: a shared seed so the whole
 * town is reproducible, a trade mix that suits its size, no two of the same
 * trade unless it is big enough to want two, and a journal listing what is
 * there so the GM has something to read at the table.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Which trades a settlement of each size supports, and how many shops.
 *
 * The first entries are the ones a place cannot really do without; the tail is
 * what it gets if it is big enough. A hamlet with a magic shop and no general
 * store is a fantasy village, not a settlement.
 */
const GB_SETTLEMENT_PLANS = {
  hamlet: {
    label: "Hamlet", shops: [2, 3],
    core: ["general-store", "tavern"],
    common: ["blacksmith", "herbalist", "stable"],
    rare: []
  },
  village: {
    label: "Village", shops: [3, 5],
    core: ["general-store", "tavern", "blacksmith"],
    common: ["herbalist", "stable", "temple", "alchemist"],
    rare: ["fence"]
  },
  town: {
    label: "Town", shops: [5, 7],
    core: ["general-store", "tavern", "blacksmith", "temple"],
    common: ["alchemist", "herbalist", "stable", "armorer", "scribe", "jeweler"],
    rare: ["magic-shop", "fence", "black-market"]
  },
  city: {
    label: "City", shops: [7, 10],
    core: ["general-store", "tavern", "blacksmith", "temple", "alchemist"],
    common: ["armorer", "scribe", "jeweler", "stable", "herbalist", "magic-shop"],
    rare: ["exotic-bazaar", "black-market", "fence", "necromancers-curio"]
  },
  metropolis: {
    label: "Metropolis", shops: [9, 12],
    core: ["general-store", "tavern", "blacksmith", "temple", "alchemist", "magic-shop"],
    common: ["armorer", "scribe", "jeweler", "stable", "herbalist", "exotic-bazaar"],
    rare: ["black-market", "fence", "necromancers-curio", "traveling-peddler"]
  }
};

/**
 * The same five steps in an SW5E world (0.137.0), of SW5E's own shop types.
 * Outfitter and cantina are what every outpost has, as the general store and
 * the tavern are everywhere else.
 */
const GB_SETTLEMENT_PLANS_SW5E = {
  hamlet: {
    label: "Outpost", shops: [2, 3],
    core: ["outfitter", "cantina"],
    common: ["arms-dealer", "medcenter", "droid-shop"],
    rare: []
  },
  village: {
    label: "Settlement", shops: [3, 5],
    core: ["outfitter", "cantina", "arms-dealer"],
    common: ["medcenter", "droid-shop", "tech-shop", "sw-armorer"],
    rare: ["black-market"]
  },
  town: {
    label: "City", shops: [5, 7],
    core: ["outfitter", "cantina", "arms-dealer", "medcenter"],
    common: ["droid-shop", "tech-shop", "sw-armorer", "blade-smith"],
    rare: ["black-market"]
  },
  city: {
    label: "Spaceport", shops: [6, 8],
    core: ["outfitter", "cantina", "arms-dealer", "medcenter", "tech-shop"],
    common: ["droid-shop", "sw-armorer", "blade-smith"],
    rare: ["black-market"]
  },
  metropolis: {
    label: "Ecumenopolis", shops: [7, 9],
    core: ["outfitter", "cantina", "arms-dealer", "medcenter", "tech-shop", "droid-shop"],
    common: ["sw-armorer", "blade-smith"],
    rare: ["black-market"]
  }
};

/**
 * Choose the trades a settlement has.
 *
 * Core first, then common, and a rare one only once the ordinary needs are met
 * -- which is what stops a hamlet with a necromancer and nowhere to buy rope.
 *
 * @param {string} wealth
 * @param {{next: function, pick: function}} rng
 * @param {object} [options]
 * @param {number} [options.count]        override the number of shops
 * @param {string[]} [options.available]  theme ids that exist in this world
 * @returns {string[]} theme ids, in the order they should be created
 */
function gbSettlementTrades(wealth, rng, { count = null, available = null, plans = GB_SETTLEMENT_PLANS } = {}) {
  const plan = plans[wealth] ?? plans.town;
  const exists = (id) => !available || available.includes(id);

  const core = plan.core.filter(exists);
  const common = plan.common.filter(exists);
  const rare = plan.rare.filter(exists);

  const wanted = count
    ? Math.max(1, Math.floor(count))
    : plan.shops[0] + Math.floor(rng.next() * (plan.shops[1] - plan.shops[0] + 1));

  const chosen = [];
  const take = (id) => { if (id && !chosen.includes(id)) chosen.push(id); };

  // The things the place needs, in order, until we run out of room.
  for (const id of core) {
    if (chosen.length >= wanted) break;
    take(id);
  }

  // Then whatever else it can support, at random but without repeats.
  const pool = [...common, ...rare];
  let guard = pool.length * 4;
  while (chosen.length < wanted && pool.length && guard-- > 0) {
    const pick = rng.pick(pool);
    if (chosen.includes(pick)) continue;
    take(pick);
  }

  // A settlement asked for more shops than it has distinct trades gets doubles
  // of the ordinary ones, which is what a real market does.
  guard = wanted * 4;
  while (chosen.length < wanted && (core.length || common.length) && guard-- > 0) {
    chosen.push(rng.pick([...core, ...common]));
  }

  return chosen;
}

/**
 * A per-shop seed derived from the settlement's own.
 *
 * Derived rather than random so the whole town is reproducible from one string,
 * and indexed so two shops of the same trade in one town are not identical.
 *
 * @param {string} settlementSeed
 * @param {string} themeId
 * @param {number} index
 * @returns {string}
 */
function gbShopSeed(settlementSeed, themeId, index) {
  return `${settlementSeed}:${themeId}:${index}`;
}

/**
 * The settlement's own name, if the GM did not give one.
 * @param {Object<string, string[]>} vocab
 * @param {{pick: function}} rng
 * @returns {string}
 */
function gbSettlementName(vocab, rng) {
  const locale = gbFillSlots("{locale}", vocab, rng);
  const signage = gbFillSlots("{signage}", vocab, rng);

  // Locales are written both ways: proper nouns like "Greenford" and phrases
  // like "the graveyard road". The old patterns joined signage to a locale with
  // no space at all, which was meant to compound fragments and instead produced
  // "Brokenthe Valley" and "Silentthe Graveyard Road" the moment a phrase came
  // up. A region of six settlements is where that stops being invisible.
  //
  // So: the locale as written, or the signage in front of it with any leading
  // article taken off. "The Graveyard Road" or "Silent Graveyard Road", never
  // "Silentthe".
  const bare = String(locale).replace(/^(the|a|an)\s+/i, "");
  const forms = signage && bare ? [locale, `${signage} ${bare}`] : [locale];

  return gbTitleCase(rng.pick(forms)) || "The Settlement";
}

/**
 * Does this shop repeat a name already used in this settlement?
 *
 * Vocabulary lists are small by design, so a five-shop village routinely came
 * out with three shops kept by the same person and two named after them. That
 * reads as a bug in the generator rather than as a coincidence.
 *
 * @param {object} plan
 * @param {{names: Set, keepers: Set}|null} taken
 * @returns {boolean}
 */
function gbNameClashes(plan, taken) {
  if (!taken) return false;
  if (taken.names?.has(plan?.name)) return true;
  return !!plan?.keeper?.name && !!taken.keepers?.has(plan.keeper.name);
}

/**
 * A settlement name nobody in this region has already.
 *
 * Shops were deduplicated across a region from the beginning; the settlements
 * themselves never were. Measured over 500 baronies, 31% of them contained two
 * places with the same name, because the vocabulary yields only a couple of
 * hundred distinct names and a barony draws six to eight. A settlement becomes
 * a FOLDER, so a clash is two folders with one name inside the region folder
 * and an index journal that lists the same place twice.
 *
 * Its own set rather than the shop set: a hamlet called The Harbour with a
 * tavern called The Harbour two valleys over is a coincidence a table enjoys,
 * and two hamlets called The Harbour is a filing error.
 *
 * @param {object} vocab
 * @param {string} seed        this settlement's seed
 * @param {Set<string>} [used] every place name the region has spent
 * @returns {string}
 */
function gbUnusedSettlementName(vocab, seed, used) {
  let name = "";
  // Six, the same as the shops get. A region that exhausts its vocabulary
  // should get a repeat rather than no settlement.
  for (let attempt = 0; attempt < 6; attempt++) {
    const variant = attempt ? `settlement:${seed}:${attempt}` : `settlement:${seed}`;
    name = gbSettlementName(vocab, gbMakeRng(variant));
    if (!used?.has(name)) break;
  }
  used?.add(name);
  return name;
}

/**
 * The journal entry: what is here, and who keeps it.
 *
 * Written for a GM to read at the table mid-scene, so it leads with the name
 * and the trade and puts the detail after.
 *
 * @param {object} args
 * @returns {string} HTML
 */
function gbSettlementJournal({ name, wealth, level, shops, tierLabel = null }) {
  const tier = tierLabel ?? GB_SETTLEMENT_PLANS[wealth]?.label ?? wealth;
  const rows = (shops ?? []).map(shop => {
    const keeper = shop.keeper ? ` &mdash; kept by <strong>${shop.keeper}</strong>` : "";
    const wants = shop.wants?.length
      ? `<div class="gb-journal-wants">Looking for: ${shop.wants.join(", ")}</div>`
      : "";
    return `
      <li>
        <strong>${shop.name}</strong> <em>(${shop.theme})</em>${keeper}
        <div class="gb-journal-desc">${shop.description ?? ""}</div>
        ${wants}
      </li>`;
  });

  return `
    <p><strong>${name}</strong> &mdash; ${tier}, stocked for a level ${level} party.</p>
    <ul class="gb-journal-shops">${rows.join("")}</ul>
    <p class="gb-journal-meta"><em>Generated by Angel's Emporium.</em></p>`;
}

Object.assign(globalThis, { GB_SETTLEMENT_PLANS, GB_SETTLEMENT_PLANS_SW5E });

(globalThis.GB_RAN ??= new Set()).add("scripts/settlement.js");
