/**
 * grand-bazaar | prose.js
 *
 * Reading a description of a shop rather than a list of its stock.
 *
 * The importer already handled "here are twelve items". What it could not
 * handle is how people actually write when they are not making a list:
 *
 *   "a dusty alchemist in a river village, a few healing potions, some
 *    antitoxin, and something cursed under the counter"
 *
 * There is no LLM at the other end of this, and there should not be: a module
 * that needs an API key to make a shop is a module most tables cannot use. So
 * this reads the brief the way a person skimming it would -- what kind of shop,
 * how big a place, how rich, roughly how much, and which specific things were
 * named -- and hands the rest to the existing generator.
 *
 * The design rule throughout: leftover words become *weight*, not noise. A
 * brief mentioning "dwarven" and "cursed" that matches no item still tilts the
 * generated stock toward dwarven and cursed things, because those words were
 * the whole reason the GM typed them.
 *
 * Everything here is a guess, and every guess is shown to the GM before
 * anything is written. That is what makes guessing acceptable.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** Settlement words, mapped onto the wealth tiers the generator already knows. */
const GB_PLACE_WORDS = {
  hamlet: ["hamlet", "crossroads", "outpost", "steading", "farmstead", "waystation"],
  village: ["village", "thorp", "hollow", "parish", "fishing village", "river village"],
  town: ["town", "market town", "river town", "walled town", "borough"],
  city: ["city", "port city", "free city", "capital", "citadel"],
  metropolis: ["metropolis", "great city", "imperial capital", "megacity"]
};

/** Vague amounts, since nobody writes "12 items" in prose. */
const GB_COUNT_WORDS = {
  "a couple": 2, "a pair": 2, "a handful": 5, "a few": 4, "several": 6,
  "a half dozen": 6, "half a dozen": 6, "a dozen": 12, "two dozen": 24,
  "a shelf": 8, "a modest": 6, "a small": 5, "a large": 20, "a great many": 30,
  "well stocked": 24, "well-stocked": 24, "sparse": 4, "sparsely": 4,
  "picked over": 3, "picked-over": 3, "overflowing": 30, "cramped": 16
};

/** Words that mean the shop does not ask where things came from. */
const GB_CROOKED_WORDS = [
  "stolen", "black market", "blackmarket", "contraband", "fence", "fencing",
  "smuggl", "illicit", "under the counter", "under-the-counter", "back room",
  "backroom", "no questions", "hot goods", "thieves guild", "thieves' guild"
];

/**
 * Words that carry no signal about what a shop sells. Stripped before a
 * fragment is offered as an item, and before leftovers become weights.
 *
 * Deliberately generous: a word wrongly kept becomes a candidate row the GM
 * skips, while a word wrongly dropped becomes a shop that ignores what they
 * asked for. The first mistake is visible and cheap.
 */
/**
 * Small words that mean nothing on their own but hold an item name together.
 * "Potion of Healing" survives; a fragment that is only these does not.
 */
const GB_PROSE_CONNECTIVES = new Set(["of", "the"]);

const GB_PROSE_STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "of", "in", "on", "at", "by", "for",
  "with", "from", "to", "into", "over", "under", "behind", "beside", "near",
  "some", "few", "couple", "several", "handful", "dozen", "many", "much",
  "is", "are", "was", "were", "be", "being", "been", "has", "have", "had",
  "it", "its", "they", "them", "their", "there", "here", "this", "that",
  "these", "those", "who", "which", "what", "run", "runs", "ran", "keep",
  "keeps", "kept", "sell", "sells", "selling", "sold", "stock", "stocks",
  "stocked", "stocking", "carry", "carries", "carrying", "offer", "offers",
  "shop", "store", "stall", "shopkeeper", "merchant", "owner", "proprietor",
  "counter", "shelf", "shelves", "wall", "walls", "room", "place", "sign",
  "also", "plus", "including", "include", "includes", "such", "as", "well",
  "maybe", "perhaps", "something", "anything", "nothing", "things", "thing",
  "items", "item", "goods", "wares", "stuff", "sort", "kind", "bit", "lot",
  "very", "quite", "rather", "just", "only", "mostly", "mainly", "little",
  // How things are described as being displayed, which is never part of a name.
  "hanging", "hangs", "sitting", "sits", "lying", "lies", "resting", "rests",
  "displayed", "tucked", "stacked", "piled", "propped", "leaning", "gathering",
  "dusty", "dust", "old", "worn", "battered", "fine", "good", "cheap"
]);

/** Split a brief into the fragments a person would read as separate claims. */
function gbProseFragments(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .split(/[,;:.!?\n]+|\s[–—]\s|\band\b|\balong with\b|\bas well as\b|\bplus\b/i)
    .map(f => f.trim())
    .filter(Boolean);
}

/**
 * Strip the words that decorate an item name in prose but are not part of it.
 * "a few dusty healing potions" -> "healing potions"
 *
 * @param {string} fragment
 * @returns {{text: string, qty: number}}
 */
function gbProseItemPhrase(fragment) {
  let s = String(fragment ?? "").toLowerCase().trim();

  // A written amount at the front is a quantity, not part of the name.
  let qty = 1;
  for (const [phrase, n] of Object.entries(GB_COUNT_WORDS)) {
    if (s.startsWith(phrase + " ")) { qty = n; s = s.slice(phrase.length + 1); break; }
  }
  const digits = s.match(/^(\d+)\s+/);
  if (digits) { qty = Number(digits[1]); s = s.slice(digits[0].length); }

  // Leading filler that survives the count pass. Repeated, because "a handful
  // of potions" leaves "of potions" once the count is taken off the front.
  let before;
  do {
    before = s;
    s = s.replace(/^(?:a|an|the|some|of|and|with|plus|also|maybe|perhaps|more)\s+/, "").trim();
  } while (s !== before);
  // Trailing prepositional phrases: "potions under the counter" -> "potions".
  s = s.replace(/\s+(?:under|behind|beside|near|on|in|at|by|from)\s+.*$/, "").trim();

  return { text: s, qty: Math.max(1, Math.min(99, qty)) };
}

/**
 * The words of a phrase that carry meaning, with the connectives that hold an
 * item name together kept only where they actually connect something.
 *
 * @param {string} phrase
 * @returns {string[]}
 */
function gbProseWords(phrase) {
  const tokens = String(phrase ?? "").toLowerCase().split(/[^a-z0-9'’-]+/).filter(Boolean);
  const kept = tokens.filter(w =>
    (w.length > 2 && !GB_PROSE_STOPWORDS.has(w)) || GB_PROSE_CONNECTIVES.has(w));

  // Trim connectives from the ends, where they connect nothing.
  while (kept.length && GB_PROSE_CONNECTIVES.has(kept[0])) kept.shift();
  while (kept.length && GB_PROSE_CONNECTIVES.has(kept[kept.length - 1])) kept.pop();

  // And drop a phrase that turned out to be nothing but connectives.
  return kept.some(w => !GB_PROSE_CONNECTIVES.has(w)) ? kept : [];
}

/**
 * Score every theme against the brief.
 *
 * A theme's own keyword boosts are the best available description of what it
 * sells, so they are reused here rather than maintaining a second list that
 * would drift out of step with the first.
 *
 * @param {string} text
 * @param {object[]} themes
 * @returns {Array<{id: string, label: string, score: number, hits: string[]}>}
 */
function gbScoreThemes(text, themes) {
  const haystack = ` ${String(text ?? "").toLowerCase()} `;
  const out = [];

  for (const theme of themes ?? []) {
    const hits = [];
    let score = 0;

    // The label is the strongest signal: someone who writes "alchemist" means
    // the alchemist, whatever else the sentence contains.
    for (const word of String(theme.label ?? "").toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3)) {
      if (haystack.includes(` ${word}`)) { score += 6; hits.push(word); }
    }

    for (const [word, weight] of Object.entries(theme.keywords?.boost ?? {})) {
      if (word.length < 4) continue;   // "vial" is fine; "gem" matches "gemstone" in every jeweller's sentence
      if (haystack.includes(word)) { score += Math.min(3, Number(weight) || 1); hits.push(word); }
    }

    if (score) out.push({ id: theme.id, label: theme.label, score, hits });
  }

  out.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return out;
}

/** Find the settlement size, if the brief names one. */
function gbReadPlace(text) {
  const haystack = ` ${String(text ?? "").toLowerCase()} `;
  // Longest phrase first, so "market town" is not read as "town" alone and
  // "great city" is not read as "city".
  const pairs = Object.entries(GB_PLACE_WORDS)
    .flatMap(([tier, words]) => words.map(w => [w, tier]))
    .sort((a, b) => b[0].length - a[0].length);

  for (const [word, tier] of pairs) {
    if (haystack.includes(` ${word}`)) return { wealth: tier, evidence: word };
  }
  return { wealth: null, evidence: null };
}

/** Find a rough item count, if the brief implies one. */
function gbReadCount(text) {
  const haystack = ` ${String(text ?? "").toLowerCase()} `;

  const explicit = haystack.match(/\b(\d+)\s+(?:items|things|pieces|entries)\b/);
  if (explicit) return { count: Number(explicit[1]), evidence: explicit[0].trim() };

  // "a few" is a quantity on an item at least as often as it is the size of a
  // shop: in "a few healing potions" it means three potions, not a three-item
  // shop. So a vague count only sizes the shop when it is attached to the shop
  // -- either qualifying the shop's stock in so many words, or standing in the
  // opening clause, where the premise is written.
  const opening = ` ${gbProseFragments(text)[0]?.toLowerCase() ?? ""} `;
  const pairs = Object.entries(GB_COUNT_WORDS).sort((a, b) => b[0].length - a[0].length);

  for (const [phrase, n] of pairs) {
    const qualified = new RegExp(`\\b${phrase}\\b\\s+(?:items|things|stock|wares|selection|goods|shelves)\\b`);
    if (qualified.test(haystack)) return { count: n, evidence: phrase };
  }
  for (const [phrase, n] of pairs) {
    if (opening.includes(` ${phrase} `) || opening.includes(` ${phrase}`)) {
      return { count: n, evidence: phrase };
    }
  }
  return { count: null, evidence: null };
}

/** A name the GM gave the shop, if they gave one. */
function gbReadName(text) {
  const raw = String(text ?? "");

  const quoted = raw.match(/["“”']([^"“”']{2,60})["“”']/);
  if (quoted) return quoted[1].trim();

  const called = raw.match(/\b(?:called|named)\s+(?:the\s+)?([A-Z][\w'’-]*(?:\s+(?:of|the|and|[A-Z][\w'’-]*)){0,4})/);
  if (called) return called[1].trim().replace(/[,.;:]$/, "");

  return null;
}

/**
 * Read a party level, so the generator can pitch the stock.
 * @param {string} text
 * @returns {number|null}
 */
function gbReadLevel(text) {
  const m = String(text ?? "").toLowerCase().match(/\b(?:level|lvl|tier)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)[- ]level\b/);
  if (!m) return null;
  const level = Number(m[1] ?? m[2]);
  return level >= 1 && level <= 20 ? level : null;
}

/**
 * Read a whole brief.
 *
 * @param {string} text
 * @param {object[]} themes  every theme available in this world
 * @returns {{name, themeId, themeLabel, wealth, level, count, launders,
 *            itemPhrases, boosts, alternatives, evidence}}
 */
function gbReadShopBrief(text, themes) {
  const raw = String(text ?? "");
  const lower = raw.toLowerCase();
  const evidence = [];

  const scored = gbScoreThemes(raw, themes);
  const best = scored[0] ?? null;
  if (best) {
    const label = best.label.toLowerCase();
    const article = /^[aeiou]/.test(label) ? "an" : "a";
    evidence.push(`reads as ${article} ${label} (${best.hits.slice(0, 4).join(", ")})`);
  }

  const place = gbReadPlace(raw);
  if (place.wealth) evidence.push(`in a ${place.evidence}`);

  const counted = gbReadCount(raw);
  if (counted.count) evidence.push(`about ${counted.count} items (${counted.evidence})`);

  const level = gbReadLevel(raw);
  if (level) evidence.push(`pitched at level ${level}`);

  const crooked = GB_CROOKED_WORDS.find(w => lower.includes(w)) ?? null;
  if (crooked) evidence.push(`deals in stolen goods ("${crooked}")`);

  const money = typeof gbReadCoins === "function" ? gbReadCoins(raw) : { coins: {}, totalGp: 0, mentions: [] };
  if (money.mentions.length) evidence.push(`holds ${gbCoinsLabel(money.coins)}`);

  const name = gbReadName(raw);
  if (name) evidence.push(`called ${name}`);

  // Fragments become candidate item names. The theme's own evidence words are
  // not removed from them: "healing potions" is both a clue about the theme and
  // an actual request for healing potions, and the review screen is where a
  // wrong guess gets dropped.
  const itemPhrases = [];
  const boostWords = new Set();

  // Anything that told us what kind of shop this is has already been used. A
  // fragment reading "a dusty alchemist in a river village" is the premise, not
  // an order for one dusty alchemist.
  // The theme's *label*, not its keyword hits: those hits are item words by
  // construction ("healing", "armor"), and spending them would eat exactly the
  // fragments the GM wrote to ask for those items.
  const spent = [
    ...String(best?.label ?? "").toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3),
    place.evidence, name?.toLowerCase(),
    ...GB_CROOKED_WORDS.filter(w => lower.includes(w))
  ].filter(Boolean);

  for (const fragment of gbProseFragments(raw)) {
    const lowerFragment = fragment.toLowerCase();
    // A fragment that is only money is the purse. Offering "250 gp" to the item
    // matcher produced a guaranteed miss and lost the figure the GM typed.
    if (typeof gbIsMoneyOnly === "function" && gbIsMoneyOnly(fragment)) continue;

    const { text: phrase, qty } = gbProseItemPhrase(fragment);
    if (!phrase) continue;

    const kept = gbProseWords(phrase);
    if (!kept.length) continue;

    for (const word of kept) if (!GB_PROSE_CONNECTIVES.has(word)) boostWords.add(word);

    // Descriptive fragments are still read for weight, above, but are not
    // offered as items: they are how we decided the theme in the first place.
    if (spent.some(word => lowerFragment.includes(word))) continue;
    if (gbReadLevel(fragment)) continue;

    // A long clause is describing the shop, not naming an item. Six words is
    // past the longest real item name in the SRD ("Potion of Greater Healing"
    // is four) with room for an adjective.
    if (kept.length <= 6) itemPhrases.push({ rawName: kept.join(" "), qty });
  }

  return {
    name,
    themeId: best?.id ?? null,
    themeLabel: best?.label ?? null,
    wealth: place.wealth,
    level,
    count: counted.count,
    launders: !!crooked,
    coins: money.coins,
    coinsGp: money.totalGp,
    itemPhrases,
    // Leftover words become weight rather than being thrown away: this is what
    // makes "dwarven" and "cursed" change the shop even when they name no item.
    boosts: [...boostWords],
    alternatives: scored.slice(1, 4).map(s => ({ id: s.id, label: s.label })),
    evidence
  };
}

/**
 * Fold a brief's leftover words into a theme's keyword boosts.
 *
 * A modest weight on purpose. These words are a hint about flavour, and should
 * tilt the sampling rather than override a theme that the GM also chose.
 *
 * @param {object} theme
 * @param {string[]} boosts
 * @param {number} [weight]
 * @returns {object} a new theme; the input is not mutated
 */
function gbThemeWithBriefBoosts(theme, boosts, weight = 2) {
  if (!theme || !boosts?.length) return theme;

  const merged = structuredClone(theme);
  merged.keywords ??= {};
  merged.keywords.boost = { ...(merged.keywords.boost ?? {}) };

  for (const word of boosts) {
    if (word.length < 4) continue;
    // Never lower a weight the theme already set: the theme knows its own trade
    // better than a sentence typed in a hurry.
    merged.keywords.boost[word] = Math.max(merged.keywords.boost[word] ?? 0, weight);
  }
  return merged;
}

Object.assign(globalThis, {
  GB_PLACE_WORDS, GB_COUNT_WORDS, GB_CROOKED_WORDS, GB_PROSE_STOPWORDS, GB_PROSE_CONNECTIVES
});

(globalThis.GB_RAN ??= new Set()).add("scripts/prose.js");
