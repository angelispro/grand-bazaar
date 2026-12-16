/**
 * grand-bazaar | twins.js
 *
 * The same item, somewhere else in your compendiums, that actually works.
 *
 * The inert report tells a GM which of their stock does nothing. Once the false
 * positives were out of it, the honest answer to "so what do I do about it" was
 * nothing at all: the report was a list of problems with no next step.
 *
 * Sometimes there is one. Measured in a live world with a hundred and fifteen
 * item packs installed, including Chris's Premades, Gambit's and MISC: of
 * eleven dead items, two had a working twin already sitting in a pack the GM
 * had installed. Both were in dnd5e's own 2024 equipment pack while the shop
 * had stocked from the 2014 one -- a Ring of Free Action with an effect and a
 * Ring of Water Walking with an activity, against nothing and nothing.
 *
 * Nobody would ever find that by hand. Opening a hundred and fifteen packs to
 * compare two rings is not a thing a person does.
 *
 * What this does NOT do is judge quality. A twin is better only when the item
 * it replaces does nothing and the twin does something, which is a comparison
 * with no taste in it. Preferring one working version over another working one
 * is the GM's business and not a module's.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * How much of a thing a candidate is, mechanically.
 *
 * Not a quality score. It exists to pick the fullest of several twins when a
 * world has more than one, and to answer "is this one better than nothing",
 * which is the only comparison this file is willing to make.
 *
 * @param {{activities: number, effects: number, bonus: number}} item
 * @returns {number}
 */
function gbTwinScore(item) {
  return (Number(item?.activities) || 0)
       + (Number(item?.effects) || 0)
       + (Number(item?.bonus) || 0);
}

/**
 * The best twin worth adopting, or null.
 *
 * Strictly better, never merely different: a candidate that also does nothing
 * is not an improvement, and swapping one dead ring for another dead ring would
 * churn a GM's world for no reason.
 *
 * A candidate from the item's own pack is skipped. That is the item, and
 * replacing something with itself is the clearest possible sign of a bug.
 *
 * @param {object} current      the stocked item, with a `pack` if it has one
 * @param {object[]} candidates same-named items found elsewhere
 * @returns {object|null}
 */
function gbBestTwin(current, candidates) {
  const mine = gbTwinScore(current);

  const better = (candidates ?? [])
    .filter(c => c && c.uuid !== current?.uuid)
    .filter(c => gbTwinScore(c) > mine);

  if (!better.length) return null;

  // The fullest wins; ties go to whichever came first, which keeps the answer
  // stable across runs because pack order is stable.
  return better.reduce((best, c) => (gbTwinScore(c) > gbTwinScore(best) ? c : best));
}

/**
 * What to write onto an item that is adopting its twin.
 *
 * Deliberately narrow about what travels. The twin brings the mechanics; the
 * shop keeps everything that makes this particular copy the one on its shelf.
 *
 * Price is the sharp edge. The module computes a shop's prices -- curated
 * tables, rarity floors, material multiples, a haggled discount, half for
 * stolen goods -- and the compendium's price knows none of that. Taking the
 * twin's price would quietly undo every one of those in a single button press.
 *
 * @param {object} item  the stocked item
 * @param {object} twin  the twin's source data
 * @returns {object} an update payload
 */
function gbTwinUpdate(item, twin) {
  const keep = item?.system ?? {};
  const incoming = twin?.system ?? {};

  return {
    // The name stays. A shop that stocked "Ring of Water Walking" should not
    // start selling "Ring of Water Walking, 2024 Edition" because that is what
    // the other pack called its copy.
    system: {
      ...incoming,
      price: keep.price,
      quantity: keep.quantity,
      // Attunement and identification are table decisions, and a GM who has
      // unidentified something means it.
      identified: keep.identified,
      unidentified: keep.unidentified
    }
  };
}

/**
 * The key a remembered choice is filed under.
 *
 * The name, normalised, because that is the only thing available at both ends.
 * At the moment a GM adopts a twin, all that is known about the item on the
 * shelf is its name: a stocked document keeps no record of the uuid it came
 * from, which is the same fact that decided gbNewArrivals. At the moment a shop
 * restocks, the document has just been loaded and its name is to hand.
 *
 * @param {string} name
 * @returns {string}
 */
function gbPreferenceKey(name) {
  return gbNormalizeName(name ?? "");
}

/**
 * Which document should actually be stocked for this one.
 *
 * Without this, adopting a twin lasted exactly as long as the next restock.
 * Measured: a Ring of Water Walking given its working version came back from a
 * restock as a different document with its activity gone, straight onto the
 * inert list again, and nothing anywhere said why. A GM would have pressed the
 * button, watched it work, and found it undone a week of game time later.
 *
 * A choice is a standing instruction, not an edit. It applies to every shop in
 * the world, to shops made after it, and to every restock, because "this ring
 * should be the working one" is a fact about the ring rather than about one
 * shelf.
 *
 * @param {string} name          the document that was about to be stocked
 * @param {string} uuid          where it came from
 * @param {object} [preferences] name key to uuid
 * @returns {string|null} a uuid to load instead, or null to keep this one
 */
function gbPreferredSource(name, uuid, preferences = {}) {
  const wanted = (preferences ?? {})[gbPreferenceKey(name)];
  if (!wanted || wanted === uuid) return null;
  return wanted;
}

/**
 * Remember a choice, without losing the ones already made.
 *
 * @param {object} preferences
 * @param {string} name
 * @param {string} uuid
 * @returns {object} a new map; the input is not mutated
 */
function gbRememberSource(preferences, name, uuid) {
  const key = gbPreferenceKey(name);
  if (!key || !uuid) return { ...(preferences ?? {}) };
  return { ...(preferences ?? {}), [key]: uuid };
}

(globalThis.GB_RAN ??= new Set()).add("scripts/twins.js");
