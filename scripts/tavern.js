/**
 * grand-bazaar | tavern.js
 *
 * Drinks a tavern can actually sell, and what they do to you.
 *
 * A tavern in this module has been selling rope, candles and pitons. Not
 * because of a bug in the theme but because dnd5e ships no ale, wine, beer,
 * mead or cider anywhere: the SRD does not contain those words. The theme has
 * carried the drink keywords all along with a comment saying they stay "because
 * a world that adds its own ale should see it reach the bar first". This is
 * that ale.
 *
 * The second half is what the owner asked for: drinking one asks for a
 * Constitution save, and the difficulty comes from the description. Read the
 * prose first, because a description is where a drink's character actually
 * lives and it works on anything a GM writes themselves; fall back to the price
 * when the prose says nothing useful, because a four-copper small beer is not a
 * two-gold dwarven fire-wine; and let an explicit flag override either, because
 * a GM who has decided should not be argued with.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** The ladder. A tier decides the DC; the margin decides how badly it goes. */
const GB_DRINK_TIERS = Object.freeze({
  small:    { dc: 0,  label: "Drink.Tier.Small" },
  ordinary: { dc: 10, label: "Drink.Tier.Ordinary" },
  strong:   { dc: 13, label: "Drink.Tier.Strong" },
  fierce:   { dc: 16, label: "Drink.Tier.Fierce" },
  ruinous:  { dc: 20, label: "Drink.Tier.Ruinous" }
});

/**
 * Words that say how hard a drink hits, strongest claim first.
 *
 * Matched against the name and the stripped description together. Ordered,
 * because "watered down spirits" is watered rather than spirits, and the first
 * match wins.
 */
const GB_DRINK_WORDS = Object.freeze([
  { tier: "ruinous", words: ["rotgut", "moonshine", "paint stripper", "firewater", "triple-distilled", "grain alcohol"] },
  { tier: "fierce", words: ["fire-wine", "firewine", "dwarven spirit", "aquavit", "brandy", "whisky", "whiskey", "rum", "gin", "vodka", "spirits", "distilled", "fortified"] },
  { tier: "small", words: ["small beer", "watered", "table wine", "weak", "near-beer", "shandy"] },
  { tier: "strong", words: ["strong", "stout", "barleywine", "barley wine", "mead", "sack", "imperial", "winter ale", "old ale"] },
  { tier: "ordinary", words: ["ale", "beer", "wine", "cider", "perry", "lager", "bitter", "porter", "brew", "tankard", "flagon", "pint"] }
]);

/**
 * Strip HTML down to searchable words.
 * @param {string} html
 * @returns {string}
 */
function gbDrinkText(html) {
  return String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").toLowerCase().trim();
}

/**
 * Does this text use that word, as a word.
 *
 * Whole words only, and it is not fussiness. A substring match reads "ale" out
 * of "suitable" and made a ration pack a drink, and reads "strong" out of
 * "stronger than it tastes" and made cider a strong ale. This module has been
 * bitten by exactly this once before, in the theme keyword blocks, where
 * blocking bare "ink" would also have killed a world's own "Drink".
 *
 * @param {string} text  already lower-cased and stripped
 * @param {string} word
 * @returns {boolean}
 */
function gbSaysWord(text, word) {
  const escaped = String(word ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!escaped) return false;
  return new RegExp(`\\b${escaped}\\b`).test(text);
}

/**
 * How hard this drink hits, and why.
 *
 * `why` is a key rather than a sentence so the caller can say it in the GM's
 * own language, and so a test can tell a prose match from a price guess.
 *
 * @param {object} args
 * @param {string} [args.name]
 * @param {string} [args.description]
 * @param {number} [args.priceGp]
 * @param {object} [args.flag]  an explicit { tier } or { dc } a GM has written
 * @returns {{tier: string, dc: number, why: string}}
 */
function gbDrinkStrength({ name = "", description = "", priceGp = null, flag = null } = {}) {
  // A GM who has decided is not argued with.
  const saidDC = Number(flag?.dc);
  if (Number.isFinite(saidDC) && saidDC > 0) {
    return { tier: String(flag?.tier ?? "ordinary"), dc: Math.round(saidDC), why: "Drink.Why.Told" };
  }
  if (flag?.tier && GB_DRINK_TIERS[flag.tier]) {
    return { tier: flag.tier, dc: GB_DRINK_TIERS[flag.tier].dc, why: "Drink.Why.Told" };
  }

  const text = `${gbDrinkText(name)} ${gbDrinkText(description)}`.trim();
  for (const { tier, words } of GB_DRINK_WORDS) {
    if (words.some(w => gbSaysWord(text, w))) {
      return { tier, dc: GB_DRINK_TIERS[tier].dc, why: "Drink.Why.Read" };
    }
  }

  // The prose said nothing useful. What it costs is the next best witness: a
  // four-copper small beer is not a two-gold dwarven fire-wine.
  const gp = Number(priceGp);
  if (!Number.isFinite(gp) || gp <= 0) return { tier: "ordinary", dc: GB_DRINK_TIERS.ordinary.dc, why: "Drink.Why.Guessed" };
  const tier = gp >= 2 ? "fierce" : gp >= 0.5 ? "strong" : gp >= 0.05 ? "ordinary" : "small";
  return { tier, dc: GB_DRINK_TIERS[tier].dc, why: "Drink.Why.Priced" };
}

/**
 * Is this a drink at all, as opposed to rations or a lamp.
 *
 * Deliberately not "does gbDrinkStrength return something", because that
 * function answers for anything you hand it: its price fallback would call a
 * healer's kit an ordinary ale. A drink is something this module supplied, or
 * something whose own words say so.
 *
 * @param {object} args  as gbDrinkStrength takes them
 * @returns {boolean}
 */
function gbIsDrink(args) {
  if (args?.flag?.tier || Number(args?.flag?.dc) > 0) return true;
  return gbDrinkStrength({ ...args, priceGp: null }).why === "Drink.Why.Read";
}

/**
 * What a failed save actually does.
 *
 * The tier sets the difficulty; how badly you missed sets the consequence. A
 * near miss is a wobble, a real miss is poisoned for the hour, and a disaster
 * adds exhaustion on top, which is the only one with a cost that outlasts the
 * evening.
 *
 * @param {number} margin  total minus DC, so negative is a failure
 * @returns {{key: string, poisoned: boolean, exhaustion: boolean, disadvantage: boolean, minutes: number}}
 */
function gbDrinkEffect(margin) {
  const missed = -(Number(margin) || 0);
  if (missed <= 0) return { key: "Drink.Effect.Fine", poisoned: false, exhaustion: false, disadvantage: false, minutes: 0 };
  if (missed < 5) return { key: "Drink.Effect.Wobble", poisoned: false, exhaustion: false, disadvantage: true, minutes: 0 };
  if (missed < 10) return { key: "Drink.Effect.Poisoned", poisoned: true, exhaustion: false, disadvantage: false, minutes: 60 };
  return { key: "Drink.Effect.Floored", poisoned: true, exhaustion: true, disadvantage: false, minutes: 60 };
}

/**
 * A drink, in the shape dnd5e 5.x expects, with something to press.
 *
 * The activity matters as much as the item. A consumable with no activity
 * cannot be used at all, so no hook fires and there is nothing to save
 * against; this module's own inert report would call it dead, correctly.
 *
 * @param {object} args
 * @returns {object} item data
 */
function gbDrinkItem({ id, name, priceGp, description, img, tier }) {
  return gbSuppliedItem({ uuid: `${GB_ITEM_PREFIX}${id}`, name, type: "consumable", img, priceGp, weightLb: 1, description,
    flags: { "grand-bazaar": { supplied: true, drink: { tier } } },
    system: {
      attunement: "",
      attuned: false,
      equipped: false,
      type: { value: "food", subtype: "" },
      identifier: id,
      uses: { max: "1", spent: 0, recovery: [{ period: "charges", type: "recoverAll" }], autoDestroy: true },
      activities: {
        [`gbdrink${id}`]: {
          _id: `gbdrink${id}`.padEnd(16, "0").slice(0, 16),
          type: "utility",
          name: "Drink it",
          activation: { type: "action", value: 1 },
          consumption: { targets: [{ type: "itemUses", value: "1", target: "" }], scaling: { allowed: false } },
          target: { affects: { type: "self" } }
        }
      }
    }
  });
}

/** What a taproom pours. Prices are the SRD's where it has one, and plausible where it does not. */
const GB_DRINKS = Object.freeze([
  gbDrinkItem({ id: "smallbeer", name: "Small Beer", priceGp: 0.01, tier: "small",
    img: "icons/consumables/drinks/beer-stein-wooden-brown.webp",
    description: "Watered and sour, brewed weak enough that the kitchen drinks it all day. Safer than the well." }),
  gbDrinkItem({ id: "ale", name: "Ale (mug)", priceGp: 0.04, tier: "ordinary",
    img: "icons/consumables/drinks/beer-stein-metal.webp",
    description: "A mug of the house ale, brown and yeasty and pulled from the barrel behind the bar." }),
  gbDrinkItem({ id: "cider", name: "Cider (mug)", priceGp: 0.04, tier: "ordinary",
    img: "icons/consumables/drinks/juice-simple-glass-shiny-gold.webp",
    description: "Pressed from last autumn's windfalls. Sharp, cloudy, and stronger than it tastes." }),
  gbDrinkItem({ id: "winecommon", name: "Wine, Common (pitcher)", priceGp: 0.2, tier: "ordinary",
    img: "icons/consumables/drinks/wine-jar-red-pink.webp",
    description: "A pitcher of the common red, poured without ceremony and not asked about." }),
  gbDrinkItem({ id: "winefine", name: "Wine, Fine (bottle)", priceGp: 10, tier: "strong",
    img: "icons/consumables/drinks/bottle-glass-corked-red.webp",
    description: "A bottle kept for guests worth impressing. Dark, strong, and taken seriously." }),
  gbDrinkItem({ id: "mead", name: "Mead (horn)", priceGp: 0.1, tier: "strong",
    img: "icons/consumables/drinks/alcohol-jug-gold.webp",
    description: "Honey wine, poured by the horn. It goes down like syrup and arrives like a hammer." }),
  gbDrinkItem({ id: "stout", name: "Winter Ale (tankard)", priceGp: 0.08, tier: "strong",
    img: "icons/consumables/drinks/beer-stein-wooden.webp",
    description: "Old ale brewed strong for the cold months, black as a bootprint and twice as heavy." }),
  gbDrinkItem({ id: "aquavit", name: "Aquavit (measure)", priceGp: 1, tier: "fierce",
    img: "icons/consumables/drinks/alcohol-bottle-glass-clear.webp",
    description: "Distilled grain, caraway and silence. A measure is poured small for good reason." }),
  gbDrinkItem({ id: "firewine", name: "Dwarven Fire-Wine", priceGp: 3, tier: "fierce",
    img: "icons/consumables/drinks/alcohol-bottle-wine-red.webp",
    description: "Fortified until it catches a flame from across the table. Sold by the thimble to strangers." }),
  gbDrinkItem({ id: "rotgut", name: "Rotgut (cup)", priceGp: 0.02, tier: "ruinous",
    img: "icons/consumables/drinks/alcohol-jug-clay.webp",
    description: "Whatever was left over, distilled behind the stable. Strips paint. Sold to people who have stopped caring." })
]);

// Added to the supplied catalogue rather than declared inside it. The drinks
// need GB_ITEM_PREFIX, which module-items.js owns, so this file loads after it
// and hands its own items over. Everything downstream, the catalogue and the
// adapter alike, then treats a drink exactly like a cart.
if (Array.isArray(globalThis.GB_MODULE_ITEMS)) globalThis.GB_MODULE_ITEMS.push(...GB_DRINKS);

Object.assign(globalThis, { GB_DRINK_TIERS, GB_DRINK_WORDS, GB_DRINKS });

(globalThis.GB_RAN ??= new Set()).add("scripts/tavern.js");
