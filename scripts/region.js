/**
 * grand-bazaar | region.js
 *
 * The shape of a place bigger than a town.
 *
 * The settlement builder answers "what shops does this town have". This answers
 * the question above it: how many settlements a region holds, of what sizes, and
 * which one is the seat. A campaign is not a heap of towns, it is one large
 * place with smaller ones arranged around it, and a region that produces three
 * cities and no villages reads as a list rather than as a map.
 *
 * Pure. It is handed a seeded rng and returns a plan; nothing here knows what a
 * Foundry actor is.
 */

/**
 * How big a region is, in fiction rather than in numbers.
 *
 * Each scale names its seat and the places that hang off it. The ranges overlap
 * on purpose: two baronies built from different seeds should not have the same
 * census.
 */
const GB_REGION_SCALES = {
  valley: {
    label: "A valley",
    seat: "town",
    hint: "A few villages and hamlets around one town.",
    mix: { village: [1, 2], hamlet: [2, 3] }
  },
  barony: {
    label: "A barony",
    seat: "city",
    hint: "Towns, villages and hamlets around one city.",
    mix: { town: [1, 2], village: [2, 3], hamlet: [2, 3] }
  },
  realm: {
    label: "A realm",
    seat: "metropolis",
    hint: "A city, towns, villages and hamlets around a metropolis.",
    mix: { city: [1, 1], town: [2, 3], village: [3, 5], hamlet: [3, 5] }
  }
};

/** Largest first, which is the order a region reads in. */
const GB_SIZE_ORDER = ["metropolis", "city", "town", "village", "hamlet"];

/**
 * The settlements a region holds.
 *
 * The seat comes first and there is exactly one of it: a barony with two cities
 * is two baronies. Everything else follows in descending size, because that is
 * the order a GM wants them listed and the order they should be built in, so a
 * half-finished run still leaves the important places standing.
 *
 * @param {object} args
 * @param {string} args.scale  a key of GB_REGION_SCALES
 * @param {object} args.rng    from gbMakeRng
 * @returns {Array<{size: string, seat: boolean}>}
 */
function gbRegionPlan({ scale, rng } = {}) {
  const shape = GB_REGION_SCALES[scale] ?? GB_REGION_SCALES.barony;
  const places = [{ size: shape.seat, seat: true }];

  for (const size of GB_SIZE_ORDER) {
    const range = shape.mix[size];
    if (!range) continue;

    const [low, high] = range;
    const span = Math.max(0, high - low);
    // rng.next() rather than a pick, so the count moves with the seed the same
    // way every other number in this module does.
    const count = low + (span ? Math.floor(rng.next() * (span + 1)) : 0);
    for (let i = 0; i < count; i++) places.push({ size, seat: false });
  }

  return places;
}

/**
 * How many settlements a scale can produce, for a dialog to quote honestly.
 *
 * @param {string} scale
 * @returns {[number, number]}
 */
function gbRegionRange(scale) {
  const shape = GB_REGION_SCALES[scale] ?? GB_REGION_SCALES.barony;
  let low = 1;
  let high = 1;
  for (const [from, to] of Object.values(shape.mix)) {
    low += from;
    high += to;
  }
  return [low, high];
}

/**
 * The seeds for each settlement in a region.
 *
 * Derived from the region's own seed and the place's position, so the whole
 * region regenerates identically and one settlement cannot be re-rolled by
 * accident when another is added.
 *
 * @param {string} seed
 * @param {number} index
 * @returns {string}
 */
function gbRegionSeed(seed, index) {
  return `${seed}:${index}`;
}

Object.assign(globalThis, { GB_REGION_SCALES, GB_SIZE_ORDER });

(globalThis.GB_RAN ??= new Set()).add("scripts/region.js");
