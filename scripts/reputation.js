/**
 * grand-bazaar | reputation.js
 *
 * A merchant remembering who you are.
 *
 * Until now every interaction was amnesiac: haggle brilliantly a dozen times and
 * the thirteenth quote is identical. Item Piles already supports per-character
 * pricing through actorPriceModifiers, so the only thing missing was something
 * to feed it. Haggling and stealing now do.
 *
 * The arithmetic is pure. The reading and writing of flags lives in the shell.
 */

/** How far a reputation can drift, and what each step is worth. */
const GB_REPUTATION_DEFAULTS = {
  min: -5,
  max: 5,
  // Each point moves prices two per cent in the character's favour, so the full
  // range is a tenth either way. Enough to notice across a campaign, never
  // enough to break a shop.
  perPoint: 0.02,

  // What each outcome is worth.
  haggleSuccess: 1,
  haggleBotch: -1,
  stealSuccess: 0,   // they do not know, so they cannot resent it
  stealCaught: -3,

  /** Bringing a shopkeeper the thing they asked for. */
  wantSatisfied: 1,

  /** Leaning on somebody works and is remembered. */
  intimidationCost: -1
};

/**
 * What an interaction is worth to a shopkeeper's opinion of you.
 *
 * The skill matters on a haggle and only there. A successful intimidation still
 * gets the discount, and still costs a point, because they remember being leaned
 * on; that is the price of the two points it took off the DC. Deception pays for
 * itself in the botch instead, so a lie that works is free.
 *
 * @param {object} args
 * @param {"haggle"|"steal"|"want"} args.kind
 * @param {string} args.outcome
 * @param {string} [args.skill]
 * @param {object} [config]
 * @returns {number}
 */
function gbOutcomeDelta({ kind, outcome, skill = "" }, config) {
  const c = { ...GB_REPUTATION_DEFAULTS, ...(config ?? {}) };

  if (kind === "want") return Number(c.wantSatisfied) || 0;
  if (kind === "steal") return outcome === "success" ? Number(c.stealSuccess) || 0 : Number(c.stealCaught) || 0;
  if (kind !== "haggle") return 0;

  const leaned = String(skill ?? "") === "itm" ? (Number(c.intimidationCost) || 0) : 0;
  if (outcome === "success") return (Number(c.haggleSuccess) || 0) + leaned;
  if (outcome === "botch") return (Number(c.haggleBotch) || 0) + leaned;
  return leaned;
}

/**
 * Clamp a reputation change.
 * @param {number} current
 * @param {number} delta
 * @param {object} [config]
 * @returns {number}
 */
function gbApplyReputation(current, delta, config) {
  const c = { ...GB_REPUTATION_DEFAULTS, ...(config ?? {}) };
  const next = (Number(current) || 0) + (Number(delta) || 0);
  return Math.max(c.min, Math.min(c.max, next));
}

/**
 * Turn a reputation into Item Piles price modifiers.
 *
 * A liked customer is charged less and paid more; a resented one the reverse.
 * These MULTIPLY the shop's rates, so they compose with the theme's trades table
 * rather than replacing it.
 *
 * @param {number} reputation
 * @param {object} [config]
 * @returns {{buyPriceModifier: number, sellPriceModifier: number}}
 */
function gbReputationModifiers(reputation, config) {
  const c = { ...GB_REPUTATION_DEFAULTS, ...(config ?? {}) };
  const rep = Math.max(c.min, Math.min(c.max, Number(reputation) || 0));
  const shift = rep * c.perPoint;
  return {
    buyPriceModifier: Math.round((1 - shift) * 1000) / 1000,
    sellPriceModifier: Math.round((1 + shift) * 1000) / 1000
  };
}

/**
 * Reputation is stored as a LIST, not a map keyed by uuid.
 *
 * An actor uuid contains a dot ("Actor.FNrpQ7c8xmXuQz1n"), and Foundry's
 * Document.update() expands dotted keys into nested objects. A map keyed by uuid
 * therefore arrives in the database as { Actor: { FNrpQ7c8xmXuQz1n: 3 } }, and
 * every lookup by uuid silently returns undefined -- so a standing looked like
 * it was written and then read back as zero every time.
 *
 * A list has no keys to expand, and matches the shape Item Piles already uses
 * for actorPriceModifiers.
 *
 * @param {Array<{actorUuid: string, value: number}>} [reputation]
 * @param {string} actorUuid
 * @returns {number}
 */
function gbReputationOf(reputation, actorUuid) {
  const entry = (Array.isArray(reputation) ? reputation : []).find(r => r?.actorUuid === actorUuid);
  return Number(entry?.value) || 0;
}

/**
 * Set one actor's standing, returning a new list.
 * @param {Array} [reputation]
 * @param {string} actorUuid
 * @param {number} value
 * @returns {Array<{actorUuid: string, value: number}>}
 */
function gbSetReputation(reputation, actorUuid, value) {
  const list = (Array.isArray(reputation) ? reputation : []).filter(r => r?.actorUuid !== actorUuid);
  if (value) list.push({ actorUuid, value });
  return list;
}

/**
 * The whole actorPriceModifiers array for a shop's remembered customers.
 * @param {Array<{actorUuid: string, value: number}>} [reputation]
 * @param {object} [config]
 * @returns {Array<object>}
 */
function gbActorPriceModifiers(reputation, config) {
  return (Array.isArray(reputation) ? reputation : [])
    .filter(r => r?.actorUuid && Number.isFinite(Number(r.value)) && Number(r.value) !== 0)
    .map(r => ({ actorUuid: r.actorUuid, ...gbReputationModifiers(r.value, config), override: false }));
}

/**
 * A line for the GM, so a change is legible rather than silent.
 * @param {string} actorName
 * @param {number} before
 * @param {number} after
 * @returns {string}
 */
function gbReputationSummary(actorName, before, after) {
  if (after === before) return null;
  return {
    key: after > before ? "Card.Reputation.Warmer" : "Card.Reputation.Cooler",
    data: { actor: actorName, before, after }
  };
}

/* ── Word travels (idea 1, the owner's look A "In the margins", 2026-11-27) ─────────────────────────────────────────
 * What a character does spreads town to town. A deed (caught stealing, a bounty collected, a famous kill, a big sale
 * or buy, or the GM's own words) is kept once for the whole world in the setting wordDeeds, pinned to the character who
 * did it. A town hears it when it arrives: its own town at once, a town in the same region after one hop, anywhere else
 * after two, one hop being some days of world time. How far it goes is its reach: quiet stays in its town, talked of
 * reaches its region, sung of goes everywhere. Worked out when read, from the deed's time and the clock, the way a
 * market's memory is, so winding the clock either way just works and nothing is written per town to count it.
 *
 * Talk is its own number, never written into a shop's own standing: each deed's mood fades by half every fortnight and
 * rounds to a whole point, and a character's talk at a town is the sum, kept within two either way. The standing in
 * force is the shop's own memory plus the town's talk, kept within the usual five. Ask first: until the GM lets it be
 * known, a deed acts only in its own town; elsewhere it arrives and waits.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How word moves, fades and weighs. */
const GB_WORD_DEFAULTS = Object.freeze({
  // Halves every fortnight, as a market's glut does.
  halfLifeDays: 14,
  // One town to the next. 0: word never leaves a town.
  hopDays: 2,
  // Below a quarter of what it was it is forgotten and dropped.
  forgetBelow: 0.25,
  // Talk per character per town, after adding up.
  cap: 2,
  day: 86400
});

/** How far a deed goes, quietest first. */
const GB_WORD_REACH = Object.freeze(["quiet", "talked", "sung"]);

/** Each kind of deed: how loud it is and the mood where it is heard. A named kill is worth 2. */
const GB_WORD_KINDS = Object.freeze({
  theft: Object.freeze({ reach: "talked", mood: -2 }),
  bounty: Object.freeze({ reach: "talked", mood: 1 }),
  kill: Object.freeze({ reach: "sung", mood: 1 }),
  trade: Object.freeze({ reach: "quiet", mood: 1 }),
  gm: Object.freeze({ reach: "talked", mood: 1 })
});

/** A deed's states: waiting for the GM's yes, let be known, kept to its own town. Forgetting one removes it. */
const GB_WORD_STATES = Object.freeze(["waiting", "known", "quiet"]);

const gbWordNorm = (s) => String(s ?? "").trim().toLowerCase();

/** A whole point either way, a half rounding away from nothing, so -0.5 and 0.5 weigh the same. */
function gbWordRound(w) {
  const n = Number(w) || 0;
  return Math.sign(n) * Math.round(Math.abs(n));
}

/**
 * One deed, cleaned. The id is the caller's (the shell makes one); `what` is the thing it was about (the creature, the
 * bounty, the goods), `shop` where it happened, `text` the GM's own words for a deed of their own.
 * @param {object} f
 * @returns {object}
 */
function gbWordDeed(f = {}) {
  const kind = Object.hasOwn(GB_WORD_KINDS, f?.kind) ? f.kind : "gm";
  const base = GB_WORD_KINDS[kind];
  const raw = f?.mood === undefined || f?.mood === null || f?.mood === "" ? base.mood : Number(f.mood);
  const mood = Math.max(-GB_WORD_DEFAULTS.cap, Math.min(GB_WORD_DEFAULTS.cap, Math.round(Number.isFinite(raw) ? raw : base.mood)));
  return {
    id: String(f?.id ?? ""),
    kind,
    key: String(f?.key ?? ""),
    actorUuid: String(f?.actorUuid ?? ""),
    actorName: String(f?.actorName ?? ""),
    what: String(f?.what ?? ""),
    shop: String(f?.shop ?? ""),
    gp: Number(f?.gp) || 0,
    bought: !!f?.bought,
    text: String(f?.text ?? "").trim(),
    town: String(f?.town ?? "").trim(),
    region: String(f?.region ?? "").trim(),
    at: Number(f?.at) || 0,
    reach: GB_WORD_REACH.includes(f?.reach) ? f.reach : base.reach,
    mood,
    state: GB_WORD_STATES.includes(f?.state) ? f.state : "waiting",
    hear: f?.hear !== false
  };
}

/**
 * How many hops a deed takes to reach a place ({town, region}), or null when it never will: 0 in its own town, 1 in
 * its region, 2 anywhere else. Quiet, or kept quiet, it stays home; talked of it goes no further than its region.
 * A place with no region (shops filed by hand) is never in a deed's region, so only sung-of word reaches it.
 *
 * @param {object} deed
 * @param {{town?: string, region?: string}} place
 * @param {object} [config]
 * @returns {number|null}
 */
function gbWordHops(deed, place, config) {
  const c = { ...GB_WORD_DEFAULTS, ...(config ?? {}) };
  const town = gbWordNorm(place?.town);
  if (town && gbWordNorm(deed?.town) === town) return 0;
  if (deed?.state === "quiet" || deed?.reach === "quiet") return null;
  if (!(Number(c.hopDays) > 0)) return null;
  const region = gbWordNorm(place?.region);
  if (region && gbWordNorm(deed?.region) === region) return 1;
  return deed?.reach === "sung" ? 2 : null;
}

/**
 * What a deed weighs now: its mood, halved every halfLifeDays since it happened; 0 before it happened, and 0 once it
 * has faded below a quarter (forgotten).
 * @returns {number}
 */
function gbWordWeight(deed, now, config) {
  const c = { ...GB_WORD_DEFAULTS, ...(config ?? {}) };
  const elapsed = (Number(now) || 0) - (Number(deed?.at) || 0);
  if (elapsed < 0) return 0;
  const left = Math.pow(0.5, elapsed / c.day / (Number(c.halfLifeDays) || 14));
  if (left < c.forgetBelow) return 0;
  return (Number(deed?.mood) || 0) * left;
}

/** Whether a deed has faded past remembering (or never happened yet, a clock wound back: kept, not forgotten). */
function gbWordForgotten(deed, now, config) {
  const c = { ...GB_WORD_DEFAULTS, ...(config ?? {}) };
  const elapsed = (Number(now) || 0) - (Number(deed?.at) || 0);
  if (elapsed < 0) return false;
  return Math.pow(0.5, elapsed / c.day / (Number(c.halfLifeDays) || 14)) < c.forgetBelow;
}

/**
 * Everything a place has heard by now, newest first: each deed that has arrived and is not forgotten, with how many
 * hops it came, when it arrived, its weight, and the mood it carries here. A waiting deed outside its own town is
 * held (mood 0) while the GM asks first; a theft is not counted in its own town, where the notice and the shop's own
 * memory already answer it.
 *
 * @param {object[]} deeds
 * @param {{town?: string, region?: string}} place
 * @param {number} now
 * @param {object} [config]  {hopDays, askFirst, halfLifeDays}
 * @returns {Array<{deed: object, hops: number, arrives: number, held: boolean, home: boolean, weight: number, mood: number}>}
 */
function gbWordHeardAt(deeds, place, now, config) {
  const c = { ...GB_WORD_DEFAULTS, askFirst: true, ...(config ?? {}) };
  const out = [];
  for (const raw of Array.isArray(deeds) ? deeds : []) {
    const deed = gbWordDeed(raw);
    if (!deed.id || (Number(now) || 0) < deed.at || gbWordForgotten(deed, now, c)) continue;
    const hops = gbWordHops(deed, place, c);
    if (hops === null) continue;
    const arrives = deed.at + hops * (Number(c.hopDays) || 0) * c.day;
    if (arrives > (Number(now) || 0)) continue;
    const home = hops === 0;
    const held = !home && !!c.askFirst && deed.state === "waiting";
    const weight = gbWordWeight(deed, now, c);
    const mood = held || (home && deed.kind === "theft") ? 0 : gbWordRound(weight);
    out.push({ deed, hops, arrives, held, home, weight, mood });
  }
  return out.sort((a, b) => b.arrives - a.arrives || b.deed.at - a.deed.at);
}

/**
 * Deeds on their way to a place and when each gets there: they will reach it, have not yet, and will not be forgotten
 * first. For the GM's list.
 * @returns {Array<{deed: object, hops: number, arrives: number}>}
 */
function gbWordOnTheWay(deeds, place, now, config) {
  const c = { ...GB_WORD_DEFAULTS, ...(config ?? {}) };
  const out = [];
  for (const raw of Array.isArray(deeds) ? deeds : []) {
    const deed = gbWordDeed(raw);
    if (!deed.id) continue;
    const hops = gbWordHops(deed, place, c);
    if (!hops) continue;
    const arrives = deed.at + hops * (Number(c.hopDays) || 0) * c.day;
    if (arrives <= (Number(now) || 0) || gbWordForgotten(deed, arrives, c)) continue;
    out.push({ deed, hops, arrives });
  }
  return out.sort((a, b) => a.arrives - b.arrives);
}

/**
 * Each character's talk at a place, from what it has heard: the moods added up and kept within the cap. Only those
 * with any talk, in a list (a uuid has a dot in it; see gbReputationOf), with the deeds that make it.
 * @param {ReturnType<typeof gbWordHeardAt>} heard
 * @param {object} [config]
 * @returns {Array<{actorUuid: string, value: number, deeds: Array<{id: string, mood: number}>}>}
 */
function gbWordTalk(heard, config) {
  const c = { ...GB_WORD_DEFAULTS, ...(config ?? {}) };
  const by = new Map();
  for (const row of Array.isArray(heard) ? heard : []) {
    if (!row?.mood || !row.deed?.actorUuid) continue;
    const entry = by.get(row.deed.actorUuid) ?? { actorUuid: row.deed.actorUuid, sum: 0, deeds: [] };
    entry.sum += row.mood;
    entry.deeds.push({ id: row.deed.id, mood: row.mood });
    by.set(row.deed.actorUuid, entry);
  }
  return [...by.values()]
    .map(e => ({ actorUuid: e.actorUuid, value: Math.max(-c.cap, Math.min(c.cap, e.sum)), deeds: e.deeds }))
    .filter(e => e.value)
    .sort((a, b) => a.actorUuid.localeCompare(b.actorUuid));
}

/** One character's talk from a shop's stored list. */
function gbWordTalkOf(talk, actorUuid) {
  const entry = (Array.isArray(talk) ? talk : []).find(t => t?.actorUuid === actorUuid);
  return Number(entry?.value) || 0;
}

/**
 * The standing in force: the shop's own memory plus the town's talk, within the usual range. What every price and every
 * DC reads (gbStandingAt), so the two can never disagree.
 * @param {number} own
 * @param {number} talk
 * @param {object} [config]  the reputation config
 * @returns {number}
 */
function gbStandingWithTalk(own, talk, config) {
  const c = { ...GB_REPUTATION_DEFAULTS, ...(config ?? {}) };
  return Math.max(c.min, Math.min(c.max, (Number(own) || 0) + (Number(talk) || 0)));
}

/**
 * The reputation list Item Piles' price modifiers are built from: each character's standing in force, own memory and
 * talk together. Characters known only by talk are in it too.
 * @param {Array<{actorUuid: string, value: number}>} reputation
 * @param {Array<{actorUuid: string, value: number}>} talk
 * @returns {Array<{actorUuid: string, value: number}>}
 */
function gbStandingInForce(reputation, talk) {
  const uuids = new Set([...(Array.isArray(reputation) ? reputation : []), ...(Array.isArray(talk) ? talk : [])]
    .map(r => r?.actorUuid).filter(Boolean));
  return [...uuids].map(actorUuid => ({ actorUuid, value: gbStandingWithTalk(gbReputationOf(reputation, actorUuid), gbWordTalkOf(talk, actorUuid)) }))
    .filter(r => r.value);
}

/**
 * The shop's news from word (the seam flags.grand-bazaar.heard the greeting reads): one line per deed that acts here,
 * newest first, at most five. Held word is not news yet.
 * @param {ReturnType<typeof gbWordHeardAt>} heard
 * @returns {Array<{id: string, actorUuid: string, at: number}>}  the shell adds the words
 */
function gbWordNews(heard) {
  return (Array.isArray(heard) ? heard : []).filter(r => !r.held && !(r.home && r.deed.kind === "theft"))
    .slice(0, 5).map(r => ({ id: r.deed.id, actorUuid: r.deed.actorUuid, at: r.arrives }));
}

/**
 * The loudest word a place has heard about one character, acting here: the greeting's subject. Heaviest first, then
 * newest. Null when there is none.
 */
function gbWordLoudest(heard, actorUuid) {
  const mine = (Array.isArray(heard) ? heard : [])
    .filter(r => r.deed.actorUuid === actorUuid && !r.held && !(r.home && r.deed.kind === "theft"));
  if (!mine.length) return null;
  return mine.reduce((best, r) => (Math.abs(r.weight) > Math.abs(best.weight) || (Math.abs(r.weight) === Math.abs(best.weight) && r.arrives > best.arrives) ? r : best));
}

/** The keeper's voice for word, by manner: warm, proud or hard. */
const GB_WORD_VOICES = Object.freeze({
  genial: "warm", kindly: "warm", devout: "warm", nervous: "warm", weary: "warm",
  proud: "proud", brisk: "proud",
  suspicious: "hard", shrewd: "hard", grasping: "hard"
});

/** The keeper's line when word has reached them, by deed and voice. Literal keys, so the language test can read them. */
const GB_WORD_GREETINGS = Object.freeze({
  kill: Object.freeze({ warm: "Word.Greet.Kill.Warm", proud: "Word.Greet.Kill.Proud", hard: "Word.Greet.Kill.Hard" }),
  bounty: Object.freeze({ warm: "Word.Greet.Bounty.Warm", proud: "Word.Greet.Bounty.Proud", hard: "Word.Greet.Bounty.Hard" }),
  trade: Object.freeze({ warm: "Word.Greet.Trade.Warm", proud: "Word.Greet.Trade.Proud", hard: "Word.Greet.Trade.Hard" }),
  theft: Object.freeze({ warm: "Word.Greet.Theft.Warm", proud: "Word.Greet.Theft.Proud", hard: "Word.Greet.Theft.Hard" }),
  good: Object.freeze({ warm: "Word.Greet.Good.Warm", proud: "Word.Greet.Good.Proud", hard: "Word.Greet.Good.Hard" }),
  bad: Object.freeze({ warm: "Word.Greet.Bad.Warm", proud: "Word.Greet.Bad.Proud", hard: "Word.Greet.Bad.Hard" })
});

/**
 * Which line a keeper says to a character word has reached them about: by the deed's kind (the GM's own by whether it
 * is good or bad word), tilted by the keeper's manner.
 * @param {object} deed
 * @param {string|null} manner
 * @returns {string} a key
 */
function gbWordGreetingKey(deed, manner) {
  const kind = deed?.kind === "gm" ? ((Number(deed?.mood) || 0) < 0 ? "bad" : "good") : deed?.kind;
  const lines = GB_WORD_GREETINGS[kind] ?? GB_WORD_GREETINGS.good;
  return lines[GB_WORD_VOICES[manner] ?? "warm"];
}

/**
 * When word went quiet for good, for the GM's line: days from now until its mood rounds to nothing.
 * @returns {number} whole days, 0 when it already has
 */
function gbWordFadesIn(deed, now, config) {
  const c = { ...GB_WORD_DEFAULTS, ...(config ?? {}) };
  const m = Math.abs(Number(deed?.mood) || 0);
  if (!m) return 0;
  // |m| * 0.5^(d / h) < 0.5 from d = h * log2(2|m|), and forgotten at two half-lives whatever the mood.
  const until = Math.min(c.halfLifeDays * Math.log2(2 * m), c.halfLifeDays * Math.log2(1 / c.forgetBelow));
  const elapsed = ((Number(now) || 0) - (Number(deed?.at) || 0)) / c.day;
  return Math.max(0, Math.ceil(until - Math.max(0, elapsed)));
}

Object.assign(globalThis, { GB_REPUTATION_DEFAULTS, GB_WORD_DEFAULTS, GB_WORD_REACH, GB_WORD_KINDS, GB_WORD_STATES, GB_WORD_VOICES, GB_WORD_GREETINGS });

(globalThis.GB_RAN ??= new Set()).add("scripts/reputation.js");
