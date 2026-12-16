/**
 * grand-bazaar | keeper.js
 *
 * The person behind the counter.
 *
 * The module already models the shop thoroughly and the shopkeeper not at all,
 * which is backwards: the shop is a list, the scene is a conversation. A keeper
 * needs only three things to be playable — a name, a way of behaving, and one
 * thing they will not part with. The last is the useful one, because it is the
 * only detail that pushes back.
 *
 * Everything here is derived from the same seed as the shop, so a keeper is as
 * reproducible as the stock they stand behind.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * How a keeper deals with people.
 *
 * Each carries a haggle adjustment, because manner is exactly the thing that
 * should make bargaining easier or harder, and because a trait with no
 * mechanical weight is set dressing.
 */
const GB_KEEPER_MANNERS = [
  { id: "genial",     label: "Genial",      dc: -2, line: "Talks more than they sell, and means most of it." },
  { id: "brisk",      label: "Brisk",       dc: 0,  line: "Polite, efficient, and already looking past you." },
  { id: "suspicious", label: "Suspicious",  dc: 2,  line: "Watches your hands more than your face." },
  { id: "weary",      label: "Weary",       dc: -1, line: "Has had this argument before and would rather not again." },
  { id: "proud",      label: "Proud",       dc: 2,  line: "Names their price once and finds repetition distasteful." },
  { id: "shrewd",     label: "Shrewd",      dc: 3,  line: "Knows exactly what you want and how much you want it." },
  { id: "nervous",    label: "Nervous",     dc: -2, line: "Would sooner agree than be looked at for much longer." },
  { id: "devout",     label: "Devout",      dc: 0,  line: "Prices are fair because being unfair would be noticed." },
  { id: "grasping",   label: "Grasping",    dc: 3,  line: "Would charge for the air if they could meter it." },
  { id: "kindly",     label: "Kindly",      dc: -3, line: "Rounds down, and worries about you on the road." }
];

/** Where a keeper is from, or what they were before this. */
const GB_KEEPER_HOOKS = [
  "was a soldier, and still stands like one",
  "inherited the place and resents it",
  "is the third of that name to keep this counter",
  "came here from somewhere they will not name",
  "is minding the shop for someone who is late back",
  "keeps a ledger of everyone who owes them",
  "is deaf in one ear and will make you repeat things",
  "has a child asleep in the back room",
  "is new, and has not learned what things are worth",
  "buried their partner last winter and has not changed the sign"
];

/**
 * Why the one unsellable thing is unsellable.
 * Each reads as a reason a person would give, because the GM will have to.
 */
const GB_KEEPER_ATTACHMENTS = [
  "It was their teacher's. No.",
  "It is promised to someone who has not come for it yet.",
  "They will not say why. They will not sell it either.",
  "It is the only one they have ever made that came out right.",
  "It came with the shop, and they think it should stay with the shop.",
  "Somebody died over it once. That seems reason enough.",
  "They are keeping it for their child, who does not want it.",
  "It is not for sale today. Ask again another day, perhaps."
];

/**
 * Invent a keeper.
 *
 * @param {object} args
 * @param {object} args.theme
 * @param {Object<string, string[]>} args.vocab  the setting pack's vocabulary
 * @param {{pick: function(Array): *}} args.rng
 * @param {object[]} [args.entries]  the shop's stock, so one item can be theirs
 * @returns {{name: string, manner: object, hook: string, attachment: string, notForSaleUuid: string|null}}
 */
function gbGenerateKeeper({ theme, vocab, rng, entries = [] }) {
  const name = gbFillSlots("{proprietor}", vocab, rng) || "The Proprietor";
  const manner = rng.pick(GB_KEEPER_MANNERS) ?? GB_KEEPER_MANNERS[1];
  const hook = rng.pick(GB_KEEPER_HOOKS) ?? "";

  // The unsellable thing is drawn from actual stock, so it is something the
  // players can see and ask about rather than a note only the GM has.
  const sellable = entries.filter(e => !e.isService);
  const chosen = sellable.length ? rng.pick(sellable) : null;

  return {
    name,
    manner,
    hook,
    attachment: chosen ? (rng.pick(GB_KEEPER_ATTACHMENTS) ?? "") : "",
    notForSaleUuid: chosen?.uuid ?? null
  };
}

/**
 * A keeper's effect on a haggle DC. Manner is the whole of it.
 * @param {object} [keeper]
 * @returns {number}
 */
function gbKeeperHaggleAdjustment(keeper) {
  const dc = Number(keeper?.manner?.dc);
  return Number.isFinite(dc) ? dc : 0;
}

/**
 * A line or two for the merchant sheet, written for the GM to read aloud from.
 * @param {object} keeper
 * @returns {string}
 */
function gbKeeperDescription(keeper) {
  if (!keeper?.name) return "";
  const parts = [`<strong>${keeper.name}</strong>`];
  if (keeper.hook) parts.push(keeper.hook);
  const opening = parts.join(" ") + ".";
  return keeper.manner?.line ? `${opening} ${keeper.manner.line}` : opening;
}

/**
 * The keeper's greeting under the sign (shops with a daily life, the owner's look A, 2026-11-27): one line for each
 * part of the day in each of the ten manners, and two any keeper might say. Keys, so every word is in lang/en.json.
 */
const GB_KEEPER_GREETINGS = Object.freeze({
  morning: Object.freeze({
    genial: "Daily.Greet.Morning.Genial", brisk: "Daily.Greet.Morning.Brisk", suspicious: "Daily.Greet.Morning.Suspicious",
    weary: "Daily.Greet.Morning.Weary", proud: "Daily.Greet.Morning.Proud", shrewd: "Daily.Greet.Morning.Shrewd",
    nervous: "Daily.Greet.Morning.Nervous", devout: "Daily.Greet.Morning.Devout", grasping: "Daily.Greet.Morning.Grasping",
    kindly: "Daily.Greet.Morning.Kindly", any1: "Daily.Greet.Morning.Any1", any2: "Daily.Greet.Morning.Any2"
  }),
  day: Object.freeze({
    genial: "Daily.Greet.Day.Genial", brisk: "Daily.Greet.Day.Brisk", suspicious: "Daily.Greet.Day.Suspicious",
    weary: "Daily.Greet.Day.Weary", proud: "Daily.Greet.Day.Proud", shrewd: "Daily.Greet.Day.Shrewd",
    nervous: "Daily.Greet.Day.Nervous", devout: "Daily.Greet.Day.Devout", grasping: "Daily.Greet.Day.Grasping",
    kindly: "Daily.Greet.Day.Kindly", any1: "Daily.Greet.Day.Any1", any2: "Daily.Greet.Day.Any2"
  }),
  evening: Object.freeze({
    genial: "Daily.Greet.Evening.Genial", brisk: "Daily.Greet.Evening.Brisk", suspicious: "Daily.Greet.Evening.Suspicious",
    weary: "Daily.Greet.Evening.Weary", proud: "Daily.Greet.Evening.Proud", shrewd: "Daily.Greet.Evening.Shrewd",
    nervous: "Daily.Greet.Evening.Nervous", devout: "Daily.Greet.Evening.Devout", grasping: "Daily.Greet.Evening.Grasping",
    kindly: "Daily.Greet.Evening.Kindly", any1: "Daily.Greet.Evening.Any1", any2: "Daily.Greet.Evening.Any2"
  }),
  night: Object.freeze({
    genial: "Daily.Greet.Night.Genial", brisk: "Daily.Greet.Night.Brisk", suspicious: "Daily.Greet.Night.Suspicious",
    weary: "Daily.Greet.Night.Weary", proud: "Daily.Greet.Night.Proud", shrewd: "Daily.Greet.Night.Shrewd",
    nervous: "Daily.Greet.Night.Nervous", devout: "Daily.Greet.Night.Devout", grasping: "Daily.Greet.Night.Grasping",
    kindly: "Daily.Greet.Night.Kindly", any1: "Daily.Greet.Night.Any1", any2: "Daily.Greet.Night.Any2"
  })
});

/**
 * Which greeting a keeper says: by the part of the day and their manner, picked by a seed the caller keeps steady
 * through a part of the day (the shop, the day and the band), so the sign does not change its words on every tick of
 * the clock. Their own manner's line half the time, else one any keeper might say.
 *
 * @param {{band?: string, manner?: string|null, seed?: string, who?: string}} p
 * @returns {{key: string, data: {who: string}}}
 */
function gbKeeperGreeting({ band = "day", manner = null, seed = "", who = "" } = {}) {
  const lines = GB_KEEPER_GREETINGS[band] ?? GB_KEEPER_GREETINGS.day;
  const own = manner && lines[manner] ? lines[manner] : null;
  const pool = own ? [own, own, lines.any1, lines.any2] : [lines.any1, lines.any2];
  return { key: pool[gbHashSeed(`${seed}:${band}`) % pool.length], data: { who: String(who ?? "") } };
}

/**
 * The freshest news a shop knows, or null: a list of {text, at} (at in world seconds, or null for "now"), none older
 * than maxAge. The seam a later feature (word travels) fills through the shop's flags.grand-bazaar.heard.
 *
 * @param {Array<{text: string, at?: number|null}>} items
 * @param {number} now
 * @param {number} maxAge  seconds
 * @returns {{text: string, at: number}|null}
 */
function gbFreshestNews(items, now, maxAge) {
  const fresh = (Array.isArray(items) ? items : [])
    .map(n => ({ text: String(n?.text ?? "").trim(), at: n?.at == null ? Number(now) : Number(n.at) }))
    .filter(n => n.text && Number.isFinite(n.at) && n.at <= Number(now) && Number(now) - n.at <= Number(maxAge));
  if (!fresh.length) return null;
  return fresh.reduce((best, n) => (n.at > best.at ? n : best));
}

Object.assign(globalThis, { GB_KEEPER_MANNERS, GB_KEEPER_HOOKS, GB_KEEPER_ATTACHMENTS, GB_KEEPER_GREETINGS });

(globalThis.GB_RAN ??= new Set()).add("scripts/keeper.js");
