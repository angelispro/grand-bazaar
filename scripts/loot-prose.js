/**
 * grand-bazaar | loot-prose.js
 *
 * Reading a room description for the things lying in it.
 *
 * prose.js already reads a SHOP BRIEF: what kind of shop, how big a place, how
 * richly stocked. This is the other prose job and a different one. A GM's own
 * journal says what is actually there:
 *
 *   "A rotting chest holds a longsword, three potions of healing and forty
 *    gold pieces."
 *
 * Three things stand between that sentence and a pile, and the shop reader
 * solves none of them because a brief never needed them.
 *
 * The LEAD-IN. Splitting on commas gives "a rotting chest holds a longsword",
 * and the thing wanted is the last three words. Prose puts the container first
 * and the loot last, so the verb is the seam: everything before "holds" is
 * scenery.
 *
 * The NUMERAL. "three potions" is three. GB_COUNT_WORDS is the shop reader's
 * vocabulary and says nothing about plain numbers, because "a shelf of" and
 * "well stocked" are what a brief says and never what a room description does.
 *
 * The COINS. gbReadCoins is built for a purse line and reads "forty gold
 * pieces" inside a sentence as a price rather than as treasure, which is right
 * for an invoice and wrong for a crypt.
 *
 * What this does NOT do is decide anything. It returns names and numbers, the
 * existing resolver matches them against the catalogue, and the review screen
 * shows the GM what was found before a single document is written.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Verbs that mean "and here is what is in it".
 *
 * Longest first, so "is filled with" is taken before "is". Every one of these
 * puts scenery on the left and loot on the right, which is the only reason the
 * split works at all.
 */
const GB_LOOT_VERBS = Object.freeze([
  "is filled with", "are filled with", "is stuffed with", "are stuffed with",
  "is piled with", "are piled with", "is littered with", "are littered with",
  "you will find", "you can find", "you find", "they find", "reveals", "reveal",
  "contains", "contain", "containing", "holds", "hold", "holding",
  "conceals", "conceal", "concealing", "carries", "carry", "carrying",
  "stores", "store", "houses", "house",
  "lie scattered", "lies", "lie", "lying", "sits", "sit", "sitting",
  // Openers that describe how loot is arranged. Cutting after one leaves the
  // place behind it -- "scattered among the bones" becomes "among the bones",
  // which gbLootIsScenery then drops rather than offering as an item.
  "scattered", "strewn", "piled", "heaped", "stacked", "spilled", "spilt",
  "tucked", "stashed", "hidden", "buried", "wedged", "propped",
  "rests", "rest", "resting", "stands", "stand",
  "yields", "yield", "there is", "there are",
  // A reward handed over rather than found: "each hero is granted a charm of
  // Hel". Not "are given": Last of the Örn's "they are given the ivory and
  // mirror" names loot the block already priced, and offered it twice.
  "is granted", "are granted"
]);

/**
 * Words after which what follows is a place, not a thing.
 *
 * "scattered among the bones" names no loot; "among the bones" is where. A
 * fragment that is nothing but one of these and a noun is scenery and is
 * dropped rather than offered as an item nobody can match.
 */
const GB_LOOT_PLACE_LEADS = Object.freeze([
  "among", "amongst", "beneath", "under", "behind", "beside", "inside",
  "within", "atop", "above", "below", "near", "around", "between", "across",
  // "beyond the rack, they find a cavity" was becoming an item called Beyond
  // the Rack, which is the cost of inventing things and the reason this list
  // is worth extending whenever a real chapter shows a gap in it.
  "beyond", "past", "through", "opposite", "alongside",
  // From the full twelve-chapter sweep: "In a Pouch", "On a Bed", "At Each
  // Location", "Throughout the Camp", "In the Tusser Cache". A fragment that
  // OPENS with one of these is saying where, and gbLootStripLeadIn already
  // rescues the ones that go on to say what ("amongst the equipment is").
  "in", "on", "at", "throughout", "upon", "outside", "onto", "into"
]);

/** Numbers a GM writes in a sentence. */
const GB_LOOT_NUMBERS = Object.freeze({
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  // Vague amounts, kept small on purpose. A GM who wants a number writes one,
  // and "a few coins" should not fund a party.
  few: 3, couple: 2, several: 4, handful: 5, dozen: 12
});

/** Coin names as they appear in prose, to their denomination. */
const GB_LOOT_COIN_WORDS = Object.freeze({
  "platinum pieces": "pp", "platinum piece": "pp", platinum: "pp", pp: "pp",
  "gold pieces": "gp", "gold piece": "gp", gold: "gp", gp: "gp",
  "electrum pieces": "ep", "electrum piece": "ep", electrum: "ep", ep: "ep",
  "silver pieces": "sp", "silver piece": "sp", silver: "sp", sp: "sp",
  "copper pieces": "cp", "copper piece": "cp", copper: "cp", cp: "cp"
});

/** Coin names that are also the name of a metal, and so describe things too. */
const GB_LOOT_BARE_METALS = Object.freeze(new Set(["platinum", "gold", "electrum", "silver", "copper"]));

/** What can follow a bare metal word when it does mean coins. */
const GB_LOOT_AFTER_MONEY = /^\s+(?:coins?|and|or|in|on|at|from|with|inside|within|among|scattered|strewn|lying|total|each|remaining|found|left|hidden)\b/;

/**
 * Cut the scenery off the front of a fragment.
 *
 * Splits on the LAST loot verb rather than the first, because a sentence can
 * stack them: "the chest you find behind the altar contains a sword" has two,
 * and the loot is after the second.
 *
 * @param {string} fragment
 * @returns {string}
 */
function gbLootStripLeadIn(fragment) {
  let s = String(fragment ?? "").toLowerCase().trim();

  // Nothing but a lead-in: "the average noble home contains" once its rolled
  // amount is taken out. Only verbs that cannot end a noun, so "a hat stand"
  // and "the old house" are still things.
  if (/(?:^|\s)(?:contains|contain|containing|holds|holding|reveals|conceals|carries|(?:you|they)(?: will| can)? find|(?:filled|stuffed|littered|piled) with)$/.test(s)) return "";

  let cut = -1;
  let cutLength = 0;
  for (const verb of GB_LOOT_VERBS) {
    const at = s.lastIndexOf(` ${verb} `);
    if (at > cut) { cut = at; cutLength = verb.length + 2; }
    // A fragment can also OPEN with the verb: "containing a sword".
    if (cut < 0 && s.startsWith(`${verb} `)) { cut = 0; cutLength = verb.length + 1; }
  }
  if (cut >= 0) s = s.slice(cut + cutLength).trim();

  // A fragment that OPENS with a place word is usually scenery and is dropped
  // by gbLootIsScenery, but "amongst the equipment is a cloak" is a lead-in
  // like any other and the loot is after the "is". A bare "is" cannot join the
  // verb list -- "the door is locked" would become an item called locked --
  // so it counts only here, where a place word has already announced that the
  // rest of the fragment describes a location holding something.
  //
  // Found live: the magical item bootleather was dropped before it ever
  // reached the matcher, because the sentence began "amongst the equipment".
  if (gbLootIsScenery(s)) {
    const plain = s.match(/\s(?:is|are|was|were|lay|lies)\s+(.+)$/);
    if (plain) s = plain[1].trim();
  }

  // A colon does the same work as a verb: "Among the bones: a breastplate".
  const colon = s.lastIndexOf(":");
  if (colon >= 0) s = s.slice(colon + 1).trim();

  return s;
}

/**
 * Is this fragment a place rather than a thing?
 *
 * @param {string} phrase
 * @returns {boolean}
 */
function gbLootIsScenery(phrase) {
  const first = String(phrase ?? "").toLowerCase().trim().split(/\s+/)[0] ?? "";
  return GB_LOOT_PLACE_LEADS.includes(first);
}

/**
 * Take a count off the front of a phrase.
 *
 * @param {string} phrase
 * @returns {{text: string, qty: number}}
 */
function gbLootQuantity(phrase) {
  let s = String(phrase ?? "").toLowerCase().trim();
  let qty = 1;

  const digits = s.match(/^(\d+)\s+/);
  if (digits) {
    qty = Number(digits[1]);
    s = s.slice(digits[0].length);
  } else {
    // Up to two words, because "a few" and "a couple" put an article in front
    // of the number. Taking the "a" alone read "a few daggers" as one dagger
    // and left the word "few" sitting in the name.
    const two = s.match(/^([a-z]+)\s+([a-z]+)\s+/);
    const one = s.match(/^([a-z]+)\s+/);
    const second = two ? GB_LOOT_NUMBERS[two[2]] : null;
    const first = one ? GB_LOOT_NUMBERS[one[1]] : null;

    if (second && first === 1) { qty = second; s = s.slice(two[0].length); }
    else if (first) { qty = first; s = s.slice(one[0].length); }
  }

  // "a few of the potions" and "a handful of coins" leave "of ..." behind.
  let before;
  do {
    before = s;
    s = s.replace(/^(?:a|an|the|some|of|and|or|with|plus|also|more|other)\s+/, "").trim();
  } while (s !== before);

  return { text: s, qty: Math.max(1, Math.min(999, Math.round(qty) || 1)) };
}

/**
 * Trim the qualifiers a GM writes after a thing's name.
 *
 * "a breastplate, badly dented" arrives as two fragments and the second is not
 * an item; but "a spellbook bound in green leather" is one fragment and the
 * tail has to go. Cut at a preposition or a participle, both of which begin a
 * description of the thing rather than a second thing.
 *
 * @param {string} phrase
 * @returns {string}
 */
function gbLootTrimTail(phrase) {
  let s = String(phrase ?? "").trim();
  // A relative clause or a modal is the sentence carrying on past the name.
  // Measured across the campaign's own treasure blocks: "weapons that fell",
  // "five paintings could be recovered", "toy raiders can be found". The name
  // is everything before the clause resumes.
  s = s.replace(/\s+(?:that|which|who|whose|could|can|will|would|should|may|might|are|is|were|was|has|have|had)\b.*$/i, "");
  // Past-tense narration is the sentence too, but it cannot be truncated the
  // same way. What sits before "collected" or "hid" is the SUBJECT of the
  // verb, and a subject is never the loot: the loot is its object, which the
  // cut throws away. So the whole fragment goes. Measured -- truncating left
  // items called Chuul and Halflings, which are the creatures that hid the
  // treasure rather than treasure.
  if (/\s+(?:collected|gathered|took|hid|hides?|left|dropped|kept|stored|stashed|placed|put|threw|abandoned|carried|owned|perished|died|fell|fought|slew|killed|guards?|guarded)\b/i.test(s)) return "";

  // The participle first, then the preposition. The other way round, "spellbook
  // bound in green leather" loses its tail at "in" and the participle rule
  // finds nothing after "bound", leaving "spellbook bound".
  s = s.replace(/\s+(?:bound|wrapped|covered|marked|engraved|stained|painted|carved|set|inlaid|tied|sealed)\b.*$/i, "");
  s = s.replace(/\s+(?:in|on|at|by|from|under|behind|beside|near|within|inside|against|about)\s+.+$/i, "");
  // A trailing adjective clause a comma would have separated: "sword, rusted".
  s = s.replace(/[,;].*$/, "");
  // An aside cut in half by the fragmenter: "half-kegs full of salt (and
  // numerous more damaged kegs)" split at the "and" and kept the "(".
  s = s.replace(/\s*\([^)]*$/, "");
  return s.replace(/[.!?]+$/, "").trim();
}

/**
 * Coins named anywhere in a passage.
 *
 * Deliberately its own reader rather than gbReadCoins, which classifies a
 * whole clause and decides whether it is a purse. In a room description every
 * coin phrase is treasure: there is no invoice to confuse it with.
 *
 * @param {string} text
 * @returns {{pp: number, gp: number, ep: number, sp: number, cp: number}}
 */
function gbLootCoins(text) {
  const out = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };
  const s = String(text ?? "").toLowerCase().replace(/,(?=\d)/g, "");

  // Longest coin names first, or "gold" matches inside "gold pieces" and the
  // count is read twice.
  const names = Object.keys(GB_LOOT_COIN_WORDS).sort((a, b) => b.length - a.length);
  const numberWords = Object.keys(GB_LOOT_NUMBERS).join("|");

  // Blanked as they are read, so "gold" cannot count again what "gold pieces"
  // already counted. The first version called String.replace and threw the
  // result away, which is why forty gold pieces came to eighty.
  let rest = s;
  for (const name of names) {
    const pattern = new RegExp(`(\\d+|${numberWords})\\s+(?:${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "g");
    for (const match of rest.matchAll(pattern)) {
      // A PER-ITEM value is not money in the room. "three diamonds, each worth
      // 500 gp" is three diamonds, and the five hundred describes one of them.
      //
      // The marker is "each", and only "each". A bare "worth" is the opposite:
      // "a dwarven crown of platinum worth 1200 gp" IS the treasure, and that
      // figure is the only record of it, because no compendium has a dwarven
      // crown to match against. Driven against a real chapter, dropping every
      // "worth" took a 2,200 gp hoard down to nothing.
      const before = rest.slice(Math.max(0, match.index - 24), match.index).toLowerCase();
      if (/\beach\s+(?:worth|valued at|at)\s*$/.test(before)) continue;

      // A bare metal word is money only when it stands for coins. "a silver
      // plated warhammer" read as one silver piece and "eight copper rings" as
      // eight copper: followed by another word, the metal describes a thing.
      if (GB_LOOT_BARE_METALS.has(name)) {
        const after = rest.slice(match.index + match[0].length);
        if (/^\s+[a-z]/.test(after) && !GB_LOOT_AFTER_MONEY.test(after)) continue;
      }

      const raw = match[1];
      const amount = /^\d+$/.test(raw) ? Number(raw) : (GB_LOOT_NUMBERS[raw] ?? 0);
      if (amount > 0) out[GB_LOOT_COIN_WORDS[name]] += amount;
    }
    rest = rest.replace(pattern, " ");
  }
  return out;
}

/** A coin denomination in gold. */
const GB_LOOT_DENOMINATION_GP = Object.freeze({ cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 });

/**
 * Verbs that open a list of loot but are not in GB_LOOT_VERBS, because as a
 * general lead-in they cut too much ("is" would turn "the door is locked" into
 * an item called locked). Before a PRICED object they are always the sentence
 * reaching the thing: "Within they find incense (worth 25 gp)".
 */
// A form of "to be" may also END the phrase: "all together they are worth
// 1000 gp" puts it right before the price, and nothing after it names a thing.
// Only "to be": "the five paintings could be recovered, each worth 100 gp"
// ends on a participle, and there the thing is BEFORE it.
const GB_LOOT_PRICED_LEADS = /\b(?:finds?|found|discovers?|discovered|recovers?|recovered|are|is|was|were|there's|has|have|had|includes?|included)\s+|\b(?:are|is|was|were)$/g;

/** A price as written: an amount and a denomination. */
// Abbreviated or spelled out: "worth 4000 gold pieces" is as much a price as
// "worth 4000 gp", and missing it read the Witching Grove's gems as coin.
const GB_LOOT_PRICE = String.raw`(\d[\d,]*)\s*(gp|sp|cp|pp|ep|(?:platinum|gold|electrum|silver|copper)\s+pieces?)\b`;

/** @returns {number} gold, to the copper */
function gbLootPriceGp(amount, denomination) {
  const n = Number(String(amount ?? "").replace(/,/g, "")) || 0;
  const d = String(denomination ?? "").toLowerCase();
  const key = GB_LOOT_COIN_WORDS[d] ?? GB_LOOT_COIN_WORDS[d.replace(/s$/, "")] ?? d;
  return Math.round(n * (GB_LOOT_DENOMINATION_GP[key] ?? 1) * 100) / 100;
}

/**
 * Where the object a price describes begins, looking back from `end`.
 *
 * At punctuation, at a span already taken, or at "and"/"or" when what follows
 * starts a new thing. Not at every "and": "a pouch of powdered iron and silver"
 * and "bundles of charcoal and incense" are one object each, and cutting there
 * priced the silver and the incense on their own.
 */
function gbLootObjectStart(text, end) {
  const counts = Object.keys(GB_LOOT_NUMBERS).join("|");
  // A price ends the thing it priced, so the next object starts after it:
  // "a crown worth 1200 gp and assorted gems worth 1000 gp" is two objects,
  // and the second has no count to start it.
  const re = new RegExp(String.raw`[,.;:()\u2014]|\s(?:and|or)\s+(?=(?:\d+|${counts}|the)\b)|\b\d[\d,]*\s*(?:gp|sp|cp|pp|ep|(?:platinum|gold|electrum|silver|copper)\s+pieces?)\b(?:\s+in total)?`, "g");
  const head = text.slice(0, end);
  let start = 0;
  for (const m of head.matchAll(re)) start = m.index + m[0].length;
  return start;
}

/** Where the object after a price ends, for "12 (50 gp) gemstones". */
function gbLootObjectEnd(text, start) {
  const counts = Object.keys(GB_LOOT_NUMBERS).join("|");
  const re = new RegExp(String.raw`[,.;:()\u2014]|\s(?:and|or)\s+(?=(?:\d+|${counts}|the)\b)`, "g");
  re.lastIndex = start;
  const m = re.exec(text);
  return m ? m.index : text.length;
}

/**
 * The name and count of a priced object, from the words before its price.
 *
 * @param {string} phrase
 * @returns {{name: string, qty: number}}
 */
function gbLootValuableName(phrase) {
  let s = gbLootStripLeadIn(String(phrase ?? "").toLowerCase().replace(/\s+/g, " ").trim());
  // "the skull's black opal eye-gems are worth 1000 gp apiece": the thing is
  // BEFORE a closing "are". Taken off the end first, or the lead loop below
  // slices everything before it away and prices nothing.
  s = s.replace(/\s+(?:are|is|was|were)$/, "");
  let lead;
  while ((lead = [...s.matchAll(GB_LOOT_PRICED_LEADS)].pop())) s = s.slice(lead.index + lead[0].length);
  // "if recovered, there's 2 diamonds": the count is where the thing starts.
  const counts = Object.keys(GB_LOOT_NUMBERS).join("|");
  // "along with assorted gems" joins the list; it is not part of the name.
  s = s.replace(/^(?:along with|together with|as well as)\s+/, "");
  const first = s.match(new RegExp(String.raw`\b(?:\d+|${counts})\b`));
  if (first && first.index > 0) s = s.slice(first.index);
  const { text, qty } = gbLootQuantity(s);
  // The same tail trim every other name gets: "the five paintings could be
  // recovered, each worth 100 gp" is five paintings, not a thing called
  // Paintings Could Be Recovered.
  const name = gbLootTrimTail(text.replace(/\s+in total$/, "").replace(/\s+/g, " ").trim());
  return { name: String(name ?? "").trim(), qty };
}

/** One of several: "diamonds" priced one at a time is a diamond each. */
function gbLootSingular(name) {
  const s = String(name ?? "");
  if (/ies$/.test(s)) return s.replace(/ies$/, "y");
  if (/(?:ss|us)$/.test(s)) return s;
  return s.replace(/s$/, "");
}

/**
 * Amounts the book leaves to the dice: "d100 + 50 gp value in gems, jewels,
 * and coins", "4d6 × 100 gp".
 *
 * Taken out whole, with whatever the amount is said to be paid in, so neither
 * the bonus nor the "jewels" and "coins" after it are read again. The roll is
 * made when the pile is built, not here: this file decides nothing.
 *
 * Only dice that end in a coin count. "22 (5d8) cold damage" is a trap.
 *
 * @param {string} text  already lowercased
 * @returns {{rolls: Array<{formula: string, denomination: string, asWritten: string}>, rest: string}}
 */
function gbLootRolls(text) {
  let s = String(text ?? "");
  const rolls = [];
  const re = new RegExp(String.raw`\b(\d*)d(\d+)(?:\s*([+\-x×*])\s*(\d+))?\s*(gp|sp|cp|pp|ep|(?:platinum|gold|electrum|silver|copper)\s+pieces?)\b(?:\s+(?:value|worth))?(?:\s+(?:in|of)\s+[^.;]*)?`, "g");
  for (const m of s.matchAll(re)) {
    const op = m[3] ? (/[x×*]/.test(m[3]) ? "*" : m[3]) : "";
    const formula = `${m[1] || "1"}d${m[2]}${op ? ` ${op} ${m[4]}` : ""}`;
    const d = m[5].toLowerCase();
    const denomination = GB_LOOT_COIN_WORDS[d] ?? GB_LOOT_COIN_WORDS[d.replace(/s$/, "")] ?? d;
    const asWritten = m[0].slice(0, m[0].indexOf(m[5]) + m[5].length).trim();
    rolls.push({ formula, denomination, asWritten });
  }
  // Blanked to the same length, like a priced object, so later indexes hold.
  s = s.replace(re, (all) => "," + " ".repeat(Math.max(0, all.length - 1)));
  return { rolls, rest: s };
}

/**
 * Objects the passage puts a price on, taken out before anything else reads it.
 *
 * A price attached to an object belongs to that object. Before this every such
 * price leaked into the coin count once, whatever the quantity, and the object
 * was thrown away: "twelve garnets (50 gp each)" came out as 50 gp of loose
 * coin and no garnets, and a tower's "12 (50 gp) gemstones" as 50 gp and
 * nothing. Measured across the campaign's 85 treasure blocks, a third of them
 * price something.
 *
 * Coins priced in brackets stay coins ("some additional coins the Lutans stole
 * (40 sp)"), and a figure with no object that reads as a thing ("all together
 * they are worth 1000 gp") is left for the coin count, which keeps the value
 * the book gave rather than losing it.
 *
 * @param {string} text
 * @returns {{valuables: Array<{name: string, qty: number, unitGp: number, at: number}>, rest: string}}
 */
function gbLootValuables(text) {
  let s = String(text ?? "").toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1");
  const found = [];
  const P = GB_LOOT_PRICE;

  // A taken span becomes a comma and spaces: the same length, so every index
  // found later still points where it should, and a boundary, so the next
  // object back does not run into it.
  const take = (from, to) => { s = s.slice(0, from) + "," + " ".repeat(Math.max(0, to - from - 1)) + s.slice(to); };
  const keep = (name, qty, unitGp, at) => {
    if (!name || !gbLooksLikeAnItem(name) || /\bcoins?\b/.test(name) || !(unitGp > 0)) return false;
    found.push({ name, qty: Math.max(1, qty), unitGp, at });
    return true;
  };

  // "about 5000 gp worth of various paintings, statues, and scattered gems":
  // one lot at that price. A lot that holds coins is money, and stays so.
  for (const m of [...s.matchAll(new RegExp(String.raw`(?:\b(?:about|around|roughly|approximately|nearly|some|over)\s+)?${P}\s+worth\s+of\s+([^.;:]+)`, "g"))].reverse()) {
    const name = m[3].replace(/^(?:various|assorted|miscellaneous|mixed|sundry)\s+/, "").replace(/\s+/g, " ").trim();
    const price = gbLootPriceGp(m[1], m[2]);
    if (!name || /\bcoins?\b/.test(name) || !(price > 0) || !gbLooksLikeAnItem(name)) continue;
    found.push({ name, qty: 1, unitGp: price, at: m.index, lot: true });
    take(m.index, m.index + m[0].length);
  }

  // "three bulky paintings, worth 60 gp, 80 gp, and 100 gp, respectively"
  for (const m of [...s.matchAll(new RegExp(String.raw`,?\s*worth\s+((?:${P}\s*,?\s*(?:and\s+)?)+)respectively`, "g"))].reverse()) {
    const start = gbLootObjectStart(s, m.index);
    const { name, qty } = gbLootValuableName(s.slice(start, m.index));
    const prices = [...m[1].matchAll(new RegExp(P, "g"))].map(p => gbLootPriceGp(p[1], p[2]));
    if (!name || prices.length < 2 || !gbLooksLikeAnItem(name)) continue;
    if (qty !== 1 && qty !== prices.length) continue;
    prices.forEach(price => keep(gbLootSingular(name), 1, price, start));
    take(start, m.index + m[0].length);
  }

  // "2 diamonds (one worth 750 gp, the other 1250 gp)"
  for (const m of [...s.matchAll(new RegExp(String.raw`\(\s*one\s+(?:worth\s+|valued at\s+)?${P}\s*,\s*(?:and\s+)?the other\s+(?:worth\s+|valued at\s+)?${P}\s*\)`, "g"))].reverse()) {
    const start = gbLootObjectStart(s, m.index);
    const { name } = gbLootValuableName(s.slice(start, m.index));
    if (!name || !gbLooksLikeAnItem(name)) continue;
    keep(gbLootSingular(name), 1, gbLootPriceGp(m[1], m[2]), start);
    keep(gbLootSingular(name), 1, gbLootPriceGp(m[3], m[4]), start);
    take(start, m.index + m[0].length);
  }

  // "12 (50 gp) gemstones": the count first, the price each, the thing after.
  const counts = Object.keys(GB_LOOT_NUMBERS).join("|");
  for (const m of [...s.matchAll(new RegExp(String.raw`\b(\d+|${counts})\s*\(\s*(?:worth\s+)?${P}(?:\s+each)?\s*\)\s+`, "g"))].reverse()) {
    const end = gbLootObjectEnd(s, m.index + m[0].length);
    const name = s.slice(m.index + m[0].length, end).trim();
    const qty = /^\d+$/.test(m[1]) ? Number(m[1]) : (GB_LOOT_NUMBERS[m[1]] ?? 1);
    if (keep(name, qty, gbLootPriceGp(m[2], m[3]), m.index)) take(m.index, end);
  }

  // "golden teeth (10 gp each)", "garnets (each worth 50 gp)", "a glass eye (100 gp)"
  for (const m of [...s.matchAll(new RegExp(String.raw`\(\s*(each\s+)?(?:worth\s+|valued at\s+)?${P}(\s+each)?\s*\)`, "g"))].reverse()) {
    const start = gbLootObjectStart(s, m.index);
    const { name, qty } = gbLootValuableName(s.slice(start, m.index));
    const price = gbLootPriceGp(m[2], m[3]);
    const each = !!(m[1] || m[4]);
    // Without "each", a price after several of a thing is for all of them.
    const unit = each || qty === 1 ? price : Math.round((price / qty) * 100) / 100;
    if (keep(name, qty, unit, start)) take(start, m.index + m[0].length);
  }

  // "three diamonds, each worth 500 gp" and "fifty gems in total, each worth 10 gp"
  for (const m of [...s.matchAll(new RegExp(String.raw`,\s*each\s+(?:worth|valued at)\s+${P}`, "g"))].reverse()) {
    const start = gbLootObjectStart(s, m.index);
    const { name, qty } = gbLootValuableName(s.slice(start, m.index));
    if (keep(name, qty, gbLootPriceGp(m[1], m[2]), start)) take(start, m.index + m[0].length);
  }

  // "can be sold for 3 gp each" is what a thing fetches, not money lying there.
  for (const m of [...s.matchAll(new RegExp(String.raw`\bsold\s+for\s+${P}(?:\s+each)?`, "g"))].reverse()) {
    take(m.index, m.index + m[0].length);
  }

  // "a dwarven crown of platinum worth 1200 gp", "assorted gems worth 1000 gp in total"
  for (const m of [...s.matchAll(new RegExp(String.raw`\bworth\s+${P}(?:\s+in total)?(\s+(?:each|apiece))?`, "g"))].reverse()) {
    let start = gbLootObjectStart(s, m.index);
    let { name, qty } = gbLootValuableName(s.slice(start, m.index));
    // "the thin layer of gold, if peeled from the corpse, is worth 500 gp": a
    // condition sits between the thing and its price. Step back over it once.
    if (!name && start > 0) {
      const before = gbLootObjectStart(s, start - 1);
      const clause = s.slice(before, start - 1).trim();
      if (/^(?:if|when|once|after|should)\b/.test(clause) && before > 0) {
        start = gbLootObjectStart(s, before - 1);
        ({ name, qty } = gbLootValuableName(s.slice(start, before - 1)));
      }
    }
    const price = gbLootPriceGp(m[1], m[2]);
    const unit = m[3] || qty === 1 ? price : Math.round((price / qty) * 100) / 100;
    if (keep(name, qty, unit, start)) take(start, m.index + m[0].length);
  }

  // In the order the book lists them, which is the order a GM reads them in.
  found.sort((a, b) => a.at - b.at);
  return { valuables: found, rest: s };
}

/**
 * Read a passage of a GM's prose into things and money.
 *
 * @param {string} text
 * @param {function} fragmenter  gbProseFragments, injected so this file stays pure
 * @returns {{items: Array<{name: string, qty: number, unitGp?: number, lot?: boolean}>, coins: object,
 *            rolls: Array<{formula: string, denomination: string, asWritten: string}>}}
 */
function gbReadLootProse(text, fragmenter) {
  // Priced objects first, so their prices are not read again as money lying
  // in the room and the objects are not read again as unpriced things.
  // Rolls before prices: "d100 + 50 gp value in gems" is neither a price on
  // gems nor 50 gp.
  // Foundry's inline roll, "[[/r 2d4]] small gemstones", is a count: the
  // average, since the reader decides nothing by chance. Left as written it
  // read the gems' price as coin and lost the gems.
  const counted = String(text ?? "").replace(/\[\[\/?(?:r|roll)\s+(\d*)d(\d+)(?:\s*\+\s*(\d+))?\s*\]\]/gi,
    (all, n, faces, plus) => String(Math.max(1, Math.floor((Number(n) || 1) * (Number(faces) + 1) / 2) + (Number(plus) || 0))));
  const rolled = gbLootRolls(counted.toLowerCase());
  const priced = gbLootValuables(rolled.rest);
  const passage = priced.rest;
  const coins = gbLootCoins(passage);

  const split = typeof fragmenter === "function"
    ? fragmenter
    : (t) => String(t ?? "").split(/[,;.]|\band\b/i);

  const items = [];
  const seen = new Set();

  for (const fragment of split(passage) ?? []) {
    // "This is a +2 skeggøx": the reward named in a sentence of its own. A bare
    // "is" cannot be a lead-in ("the door is locked"), but "this is a" and "it
    // is a" only ever go on to name a thing.
    const withoutLead = gbLootStripLeadIn(fragment).replace(/^(?:this|it) is\s+(?=(?:a|an)\s)/, "")
      // "the source of the glow is a +1 shortsword": what it IS is the thing.
      .replace(/^.+?\s+is\s+(?=(?:a|an)\s)/, "")
      // "a sentient lawful good +1 shortsword": the alignment and the
      // sentience describe it; the name starts at the weapon.
      .replace(/^(?:(?:a|an)\s+)?(?:sentient\s+)?(?:(?:lawful|neutral|chaotic)\s+(?:good|neutral|evil)|neutral|unaligned)\s+(?=\+\d|\w)/, "")
      // "there are also two potions": the count is behind the "also".
      .replace(/^(?:also|additionally|besides)\s+/, "");
    if (!withoutLead || gbLootIsScenery(withoutLead)) continue;

    // "but two suits of chain mail can be salvaged": a "but" followed by a count
    // introduces the loot, the same test the object boundaries use for "and".
    // Taken off before the count is read, so it is two suits. A "but" followed
    // by anything else ("but with a much higher sentimental value", "but not
    // magical") is the book qualifying the last thing, and gbLooksLikeAnItem
    // refuses it.
    const butCount = new RegExp(String.raw`^but\s+(?=(?:\d+|${Object.keys(GB_LOOT_NUMBERS).join("|")})\b)`);
    const { text: counted, qty } = gbLootQuantity(withoutLead.replace(butCount, ""));
    // "the magical item bootleather": the label is the book introducing the
    // name, and matching "magical item bootleather" finds nothing.
    const name = gbLootTrimTail(counted).replace(/^(?:magic(?:al)?|wondrous) items?\s+/, "");
    if (!name || name.length < 3) continue;

    // Scenery, standing alone, is where the loot is: W16's "stump" and "wood",
    // H5's "cabinets", a camp's "tents", S8's "corpse of a raider". Measured
    // across the campaign's treasure blocks. Only a bare word, and never a
    // priced one (those are read before this), so "a carved wooden stump
    // worth 20 gp" and "a bundle of ironwood" are still things.
    if (GB_LOOT_SCENERY.test(name)) continue;

    // "badly dented" is the GM still describing the last thing, not a new one.
    // An adverb cannot open the name of an object, so this costs nothing and
    // saves the GM a line of rubbish to dismiss in the review.
    if (/^\w+ly\b/.test(name)) continue;

    // A coin phrase is money, and money is counted above. Offering "forty gold
    // pieces" as an item would have the GM matching it against a compendium.
    // Opening with a coin name counts too: "500 platinum pieces to be found"
    // was counted as 5,000 gp AND offered as 500 of an item. Only a name that
    // says "pieces", though: a bare metal opens the name of plenty of things,
    // and "silver plated warhammer" is one.
    // A bare metal only when it IS the name: "a hairbrush plated with polished
    // copper" ends in a coin word and is a hairbrush, which this dropped.
    if (Object.keys(GB_LOOT_COIN_WORDS).some(c => name === c ||
        (!GB_LOOT_BARE_METALS.has(c) && name.endsWith(` ${c}`)) ||
        (/piece/.test(c) && name.startsWith(`${c} `)))) continue;
    // "10 gold coins can be scooped up" was counted as 10 gp AND offered as
    // ten of an item called gold coins.
    if (/^(?:platinum|gold|electrum|silver|copper) coins?$/.test(name)) continue;

    const key = `${name}|${qty}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ name, qty });
  }

  for (const v of priced.valuables) {
    items.push(v.lot ? { name: v.name, qty: v.qty, unitGp: v.unitGp, lot: true } : { name: v.name, qty: v.qty, unitGp: v.unitGp });
  }

  return { items, coins, rolls: rolled.rolls };
}

/** A bare scene word, or the dead the loot is on. See gbReadLootProse. */
const GB_LOOT_SCENERY = /^(?:stumps?|wood|trees?|roots?|rocks?|boulders?|ice|snow|water|mud|dirt|rubble|debris|cabinets?|shelf|shelves|furniture|tents?|outposts?|camps?|bedrolls?)$|^(?:corpses?|bod(?:y|ies)|skeletons?|remains) of\b/;

/**
 * Could this phrase be the name of a thing?
 *
 * Asked before making an item out of something no compendium matched. The
 * reader produces both "bootleather", which is a real item the book invented,
 * and "chest can be opened with a successful dc 16 dexterity check with
 * thieves' tools", which is a rule. Making the second into an object would put
 * rubbish in a pile the party opens.
 *
 * Short, and free of the words a rule is written with. A name is a noun
 * phrase: "cloak of the tallfolk" is four words and no verb, and every false
 * positive costs one item to delete while every false negative costs loot the
 * book gave them.
 *
 * @param {string} phrase
 * @returns {boolean}
 */
function gbLooksLikeAnItem(phrase) {
  const s = String(phrase ?? "").trim().toLowerCase();
  if (!s || s.length < 3) return false;

  const words = s.split(/\s+/);
  // Six, not five. "Idin s fabled hammer of thunderbolts" is a real item in
  // the SRD and six words long, and the cap was losing it.
  if (words.length > 8) return false;

  // The language of a rule rather than of a thing.
  if (/\b(?:dc|check|save|saving|throw|damage|advantage|disadvantage|usable|only|can be|will be|must|should|if|when|unless)\b/.test(s)) return false;
  // A number that is not part of a name: "+1 spear" keeps its plus.
  if (/\b\d+\b/.test(s) && !/\+\s*\d/.test(s)) return false;
  // Quantifiers that mean the GM was describing a group, not naming one.
  if (/^(?:most|some|several|many|all|any|each|other|more|rest)\b/.test(s)) return false;

  // A room is where loot is, not loot. "Aldyhn's Room" and "Father's Room" are
  // section labels in the middle of a treasure block and were becoming objects.
  if (/\b(?:room|chamber|quarters|bedroom|bedchamber|hall|cellar|kitchen|tower|gate|door|floor|wall|ceiling)$/.test(s)) return false;

  // The block still talking rather than naming: "in addition", "items of
  // interest", "these are all", "now worthless", "long ago rusted".
  if (/^(?:in addition|also|including|these|those|this|that|here|there|now|then|long|first|second|third|next|finally|items? of|nothing|everything)\b/.test(s)) return false;

  // A cross-reference points at another page; it is not a thing in this room.
  // From the full sweep: "See the Sleeping Chambers (w13) For Details", "See
  // the Upgrading Ships Section", "See the Creating Magical Items Section".
  if (/\b(?:see|refer|described|listed|detailed)\b/.test(s) || /\bsection\b|\bfor details\b/.test(s)) return false;

  // A pronoun or a role is the sentence's subject, not its loot: "they", "the
  // heroes", "anyone", "the man", "he also". These survive every clause rule
  // because they are short and contain no verb.
  if (/^(?:they|he|she|it|we|you|i|him|her|them|us|anyone|someone|everyone|nobody|heroes?|characters?|players?|party|man|woman|explorer|survivors?|looters?)\b/.test(s)) return false;
  // The same, qualified: "a good-aligned character", "an evil creature".
  if (/\b(?:characters?|creatures?|persons?|people|adventurers?|humanoids?)$/.test(s)) return false;
  // An outcome, not a thing: "the spell fails", "the wish succeeds".
  if (/\b(?:fails|succeeds|works|happens|occurs|ends|begins)$/.test(s)) return false;

  // Instructions to the GM about generating loot are not loot. "Roll Three
  // Times", "Rerolling Any Duplicates", "For Each Room Roll Once", "d100 + 50
  // gp value".
  if (/\b(?:roll|rolls|rolled|rerolling|reroll|d\d+|table|randomly|at random)\b/.test(s)) return false;

  // Foundry's own link syntax, half-eaten by the tag stripper. A journal that
  // links to a compendium item is naming it exactly, and reading the wreckage
  // of that link as an item name is worse than reading nothing: the sweep
  // produced "Njdhy2y4mgexogjm]{charm of Hel}".
  if (/[@\[\]{}]|^[a-z0-9]{12,}$/i.test(s)) return false;

  // A generic word for treasure, with or without a participle, names nothing
  // in particular: "valuables frozen" is the GM describing the hoard.
  if (/^(?:valuables?|treasures?|loot|riches|spoils|goods|equipment|belongings|possessions)\b/.test(s)) return false;

  // A bare category or container, standing alone, is what a rule sentence
  // leaves behind once its clause is cut off: "the chest can be opened" became
  // "chest", "armor are only usable" became "armor". Two words or more is a
  // name ("adamantine chest", "studded leather armor"); one is a leftover.
  if (words.length === 1 &&
      /^(?:armou?r|weapons?|chest|box|crate|barrel|sack|bag|pack|table|rack|shelf|gear|supplies|equipment|items?|things?|stuff|coins?|pieces?|pile|heap|cache|hoard)$/.test(s)) {
    return false;
  }
  // A qualifier is the book still talking about the last thing. Once a priced
  // object is read, "a fine robe of raven feathers (worth 3000 gp) but not
  // magical" leaves "but not magical" behind, and it was being offered.
  // A "but" that introduces the loot ("but two suits of chain mail") has been
  // taken off by the reader before it gets here, so any "but" left is one.
  if (/^(?:but|not|yet|though|although|except)\b/.test(s)) return false;
  // A connective opening the next sentence: "However, a successful DC 10
  // check..." left "however" behind as a thing on the tomb floor.
  if (/^(?:however|therefore|otherwise|meanwhile|instead|moreover|furthermore|thus|hence)\b/.test(s)) return false;

  // A connective is the sentence joining itself up, not a thing in the room.
  // "However" was being made into an object called However.
  if (/^(?:however|although|though|meanwhile|otherwise|besides|furthermore|moreover|instead|therefore|thus|hence|also|and|but|or|so|then|yet)$/.test(s)) return false;

  // Measured against every treasure block in the campaign: a third of what was
  // offered as "made from the book" was narration. Four shapes of it.
  //
  // A clause, not a name: a verb in it. "door opens", "brush belongs to wisest
  // jorei", "whar looted all the weapons", "attacks the looters", "is revealed".
  // Only forms a thing's name never carries, so "covered wagon" and "cask half
  // full of mead" are untouched.
  if (/\b(?:is|are|was|were|be|been|becomes?|belongs?|opens|looted|sailed|provided|played|attacks|revealed|acquired|includes|pillaging|appears|than|not)\b/.test(s)) return false;
  // A participle closing it: "axe embedded", "covered", "taken", "stranger
  // among the belongings found", "fused together", "weapons themselves".
  if (/\b(?:embedded|covered|taken|found|depicted|together|themselves|itself)$/.test(s)) return false;
  // An opener no name starts with: "about the rooms", "for heroes", "as
  // well", "enough leaves", "both items", "once this charm", "their
  // belongings", "a variety of victims", "half of it". "Half plate" is armour,
  // so only "half of" and "half the".
  if (/^(?:about|for|as|to|while|much|even|both|enough|once|their|his|her|its|our|your|numerous|variety|wide variety|half (?:of|the))\b/.test(s)) return false;
  // A measurement ("3 feet wide", "3 fingers") or a reference ("location c",
  // "epic background") is the book describing, not the room holding.
  if (/^(?:feet|foot|inch(?:es)?|fingers?|miles?|yards?|days?|hours?|minutes?|rounds?)\b/.test(s)) return false;
  if (/^(?:location|epic background|chapter|appendix|section|page)\b/.test(s)) return false;

  return true;
}

/**
 * The name a made-up item should wear.
 *
 * Title case, because it sits in a list beside Spear +1 and a lowercase
 * "bootleather" reads as a mistake rather than as a name.
 *
 * @param {string} phrase
 * @returns {string}
 */
function gbItemNameFrom(phrase) {
  return String(phrase ?? "")
    .trim()
    // A possessive owner is not part of the name: the journal writes "Idin's
    // fabled hammer of thunderbolts" and the item is a hammer of thunderbolts.
    .replace(/^\w+(?:’s|'s|\ss)\s+/i, "")
    .replace(/^(?:the|a|an)\s+/i, "")
    .replace(/\bmagical item\s+/i, "")
    .split(/\s+/)
    .map(w => /^(?:of|the|a|an|and|in|on)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .replace(/^./, c => c.toUpperCase());
}

Object.assign(globalThis, {
  GB_LOOT_VERBS, GB_LOOT_BARE_METALS, GB_LOOT_AFTER_MONEY, GB_LOOT_PLACE_LEADS, GB_LOOT_NUMBERS,
  GB_LOOT_COIN_WORDS, GB_LOOT_DENOMINATION_GP, GB_LOOT_SCENERY
});

(globalThis.GB_RAN ??= new Set()).add("scripts/loot-prose.js");
