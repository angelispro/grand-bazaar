/**
 * grand-bazaar | coins.js
 *
 * Money written in prose.
 *
 * "250 gp" in a brief is not an item that failed to resolve, which is what the
 * importer used to make of it: the phrase went to the matcher, matched nothing,
 * and landed in "not in your compendiums" as though the GM had asked for a
 * compendium entry called "gp". Meanwhile the pile they were describing got the
 * generated purse for its tier and ignored the figure they had actually typed.
 *
 * The distinction that makes this tractable: a coin phrase is MONEY when it
 * stands alone, and a PRICE when it is attached to something.
 *
 *     "250 gp"                     money
 *     "a pouch with 40 gold"       money
 *     "Longsword, 15 gp"           the price of a longsword
 *     "3 potions of healing 50gp"  the price of the potions
 *
 * So nothing here fires on a line that also names a thing, and the existing
 * price parsing is untouched.
 *
 * Pure. No Foundry globals, at load time or call time; whether the world
 * plays SW5E is asked of gbIsSw5e when it is there.
 */

/** What each denomination is worth in gp, and the words people write for it. */
const GB_DENOMINATIONS = {
  pp: { gp: 10,   words: ["pp", "platinum"] },
  gp: { gp: 1,    words: ["gp", "gold"] },
  ep: { gp: 0.5,  words: ["ep", "electrum"] },
  sp: { gp: 0.1,  words: ["sp", "silver"] },
  cp: { gp: 0.01, words: ["cp", "copper"] }
};

/** Numbers people write out rather than in digits. */
const GB_WRITTEN_NUMBERS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80,
  ninety: 90, hundred: 100, thousand: 1000,
  // Vague amounts, kept deliberately small. A GM who wants a precise figure
  // writes one; "a few coins" should not fund a party.
  few: 3, couple: 2, handful: 5, several: 6, dozen: 12
};

/**
 * Words that may surround money without making it a thing.
 * "a pouch with 40 gold" is still just forty gold.
 */
/**
 * Money-context words that are ALSO things a shop sells.
 *
 * "coin", "money" and "cash" only ever mean money; a "pouch" is both a purse
 * and a 5 sp container in the packs. One of these standing alone in front of
 * a coin phrase is not enough to call the line a purse.
 */
const GB_ALSO_AN_ITEM = new Set(["pouch", "purse", "coinpurse", "moneybag"]);

const GB_MONEY_CONTEXT = new Set([
  "a", "an", "the", "and", "or", "of", "in", "with", "worth", "about", "some",
  "plus", "containing", "contains", "holding", "holds", "loose", "assorted",
  "mixed", "coin", "coins", "piece", "pieces", "money", "currency", "cash",
  "pouch", "purse", "coinpurse", "moneybag", "total", "value", "roughly",
  "around", "maybe", "perhaps", "there", "is", "are", "it", "its", "has", "have",
  // Trailing filler after an amount: "12 gp on it", "40 gp in there".
  "on", "at", "under", "beneath", "within", "them", "him", "her", "each", "all"
]);

/**
 * Verbs and prepositions that mean "this thing has that money in it".
 *
 * The signal that separates "the chest holds 40 gp" from "Longsword, 15 gp".
 * Both end in a coin phrase after a noun; only one of them says the noun
 * *contains* the coins. Without this, the only thing distinguishing them was
 * whether more coin clauses followed, and a lone sentence lost its money.
 */
const GB_POSSESSION_WORDS = new Set([
  "holds", "contains", "containing", "has", "have", "with", "inside",
  "carries", "carrying", "conceals", "hides", "stashed", "buried", "yields"
  // Deliberately NOT "holding": a Bag of Holding priced at 4,000 gp would
  // otherwise read as a bag containing four thousand gold.
]);

/**
 * Prepositions that put money somewhere rather than name a thing.
 * Only ever consulted for words AFTER an amount.
 */
const GB_LOCATIVE_WORDS = new Set([
  "in", "inside", "within", "under", "underneath", "beneath", "behind",
  "at", "on", "beside", "among", "amongst", "buried", "hidden", "stashed",
  "tucked", "wrapped", "sewn", "stuffed"
]);

/**
 * A credit's words, read as gold (1 cr = 1 gp) in an SW5E world alone
 * (review, 0.137.0). Elsewhere "CR" is a challenge rating.
 */
const GB_CREDIT_WORDS = Object.freeze(["cr", "credit", "credits"]);

/**
 * A price's coin words and what each is worth in gp, as a regex alternation
 * and a table: the five coins, and in an SW5E world the credit at one gold
 * (review, 0.139.1: "Blaster pistol, 400 cr" was read with no price).
 * @returns {{pattern: string, rate: Object<string, number>}}
 */
function gbPriceUnits() {
  const rate = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 };
  if (typeof gbIsSw5e === "function" && gbIsSw5e()) for (const word of GB_CREDIT_WORDS) rate[word] = 1;
  return { pattern: Object.keys(rate).sort((a, b) => b.length - a.length).join("|"), rate };
}

/** The denominations this world writes: the gold piece takes the credit's words in an SW5E world. */
function gbDenominations() {
  if (!(typeof gbIsSw5e === "function" && gbIsSw5e())) return GB_DENOMINATIONS;
  return { ...GB_DENOMINATIONS, gp: { ...GB_DENOMINATIONS.gp, words: [...GB_DENOMINATIONS.gp.words, ...GB_CREDIT_WORDS] } };
}

/** Every denomination word, longest first so "platinum" is not read as "pp". */
function gbDenominationPattern() {
  return Object.values(gbDenominations())
    .flatMap(d => d.words)
    .sort((a, b) => b.length - a.length)
    .join("|");
}

/** Which denomination key a written word means. */
function gbDenominationOf(word) {
  const lower = String(word ?? "").toLowerCase();
  for (const [key, d] of Object.entries(gbDenominations())) {
    if (d.words.includes(lower)) return key;
  }
  return null;
}

/**
 * Read the amount in front of a denomination.
 * Handles "250", "1,200", "a", "two hundred", "a few".
 *
 * @param {string} text
 * @returns {number|null}
 */
function gbReadAmount(text) {
  const raw = String(text ?? "").trim().toLowerCase();
  if (!raw) return null;

  // Digits, in whichever convention the writer uses. gbParseNumber decides
  // between "a thousand" and "one point nought" and says when it had to guess.
  const parsed = typeof gbParseNumber === "function" ? gbParseNumber(raw) : null;
  if (parsed) return parsed.value;

  // "two hundred", "a few", "three thousand". Multiplied rather than summed,
  // which is what those phrases mean; "twenty five" is rare enough in a brief
  // to leave alone rather than guess at.
  const words = raw.split(/[\s-]+/).filter(Boolean);
  if (!words.length || !words.every(w => w in GB_WRITTEN_NUMBERS)) return null;

  // "a few" is three and "a dozen" is twelve. A leading a/an in front of
  // another number word is an article, not a one to be added to it.
  const counted = words.length > 1 && (words[0] === "a" || words[0] === "an")
    ? words.slice(1)
    : words;

  return counted.reduce((total, word) => {
    const value = GB_WRITTEN_NUMBERS[word];
    return value >= 100 ? (total || 1) * value : total + value;
  }, 0) || null;
}

/**
 * Every coin phrase in a piece of text.
 *
 * @param {string} text
 * @returns {Array<{amount: number, denomination: string, match: string, index: number}>}
 */
function gbFindCoinPhrases(text) {
  const raw = String(text ?? "");
  // An amount, then a denomination, then optionally "pieces" or "coins".
  const re = new RegExp(
    String.raw`\b((?:\d[\d.,]*(?:\s\d{3})*)|(?:[a-z]+(?:[\s-][a-z]+)?))\s*(${gbDenominationPattern()})\b(?:\s+(?:pieces?|coins?))?`,
    "gi"
  );

  const found = [];
  for (const m of raw.matchAll(re)) {
    const amount = gbReadAmount(m[1]);
    const denomination = gbDenominationOf(m[2]);
    if (amount === null || !denomination) continue;
    // "a credit chip", "a gold ring": one of a thing made of the coin, not a
    // coin (review, 0.139.1: "a credit chip with 50 credits" read 51).
    const after = /^\s+([a-z]+)/i.exec(raw.slice(m.index + m[0].length))?.[1]?.toLowerCase();
    if (!/\d/.test(m[1]) && after && !GB_MONEY_CONTEXT.has(after) && !gbDenominationOf(after)) continue;

    const parsed = typeof gbParseNumber === "function" ? gbParseNumber(m[1]) : null;
    found.push({
      amount, denomination, match: m[0], index: m.index,
      ambiguous: !!parsed?.ambiguous, reading: parsed?.reading ?? ""
    });
  }
  return found;
}

/**
 * What a clause is, as far as money goes.
 *
 *   "250 gp"                  bare        money and nothing else
 *   "85 gp in loose coin"     contextual  money, wrapped in words about money
 *   "the chest holds 12 pp"   trailing    money at the end of something else
 *   "Longsword"               none
 *
 * The four-way split is what lets a price be told from a purse. "Longsword,
 * 15 gp" is an item and its price; "12 pp, 40 gp, 300 cp" is a purse. Both are
 * a noun-ish clause followed by bare coins, and only the run length tells them
 * apart.
 *
 * @param {string} clause
 * @returns {"bare"|"contextual"|"trailing"|"none"}
 */
function gbClassifyClause(clause) {
  const raw = String(clause ?? "").trim();
  const phrases = gbFindCoinPhrases(raw);
  if (!phrases.length) return "none";

  let rest = raw.toLowerCase();
  for (const phrase of phrases) rest = rest.replace(phrase.match.toLowerCase(), " ");

  const leftover = rest
    .split(/[^a-z0-9']+/)
    .filter(Boolean);

  if (!leftover.length) return "bare";
  if (leftover.every(w => GB_MONEY_CONTEXT.has(w) || w in GB_WRITTEN_NUMBERS)) {
    // A container word ALONE is not evidence of a purse, because a pouch is
    // also a thing a shop sells. "Pouch, 15 gp" was being swallowed whole:
    // not unmatched, not a candidate, gone, and the GM never told. It is the
    // only row in 1,179 whose whole name is made of these words, and a
    // general store stocks it.
    //
    // This file's own rule settles it: "only the verb says which is a purse".
    // An article, a possession verb or a locative is that verb's company, and
    // with none of them present a bare noun before a coin phrase is a price.
    // "a pouch with 40 gold pieces" still reads as money, on the article and
    // the preposition; "Pouch, 15 gp" now reads as an item at fifteen gold.
    if (leftover.every(w => GB_ALSO_AN_ITEM.has(w))) return "trailing";
    // Words that are only about money. "in loose coin" says purse out loud.
    return leftover.some(w => GB_MONEY_CONTEXT.has(w)) ? "contextual" : "bare";
  }

  // Something else is named here. The coin phrase has to be the end of the
  // clause -- give or take words that are themselves only about money, so
  // "12 gp on it" still counts as ending there.
  const last = phrases[phrases.length - 1];
  const tail = raw.slice(last.index + last.match.length)
    .split(/[^a-zA-Z0-9']+/)
    .filter(Boolean);

  // A tail that begins with a preposition is saying WHERE the money is, not
  // naming something being priced: "30 sp in a strongbox" is thirty silver.
  // Without this the strongbox read as an item, the clause read as a price,
  // and it took the "250 gp" beside it down with it.
  // A tail beginning with a preposition is itself the evidence: money that is
  // *somewhere* is money, whatever the somewhere is called.
  if (tail.length && GB_LOCATIVE_WORDS.has(tail[0].toLowerCase())) return "contextual";
  if (tail.some(w => !GB_MONEY_CONTEXT.has(w.toLowerCase()))) return "none";

  // "the chest holds 40 gp" says the chest contains the money. "Longsword,
  // 15 gp" says nothing of the kind, and is a price. Same shape otherwise, so
  // the verb is the only thing that can tell them apart.
  if (leftover.some(w => GB_POSSESSION_WORDS.has(w))) return "contextual";

  return "trailing";
}

/**
 * Is this fragment nothing but money?
 * @param {string} text
 * @returns {boolean}
 */
function gbIsMoneyOnly(text) {
  const kind = gbClassifyClause(text);
  return kind === "bare" || kind === "contextual";
}

/**
 * Sentences and lines: the units within which a run of coins can happen.
 *
 * A full stop between digits is a decimal point or a thousands separator, not
 * the end of a sentence. Splitting on it turned "1.000 gp" into "1" and
 * "000 gp", which read as nothing at all.
 */
function gbMoneyUnits(text) {
  return String(text ?? "")
    .split(/[\r\n;!?]+|\.(?!\d)/)
    .map(u => u.trim())
    .filter(Boolean);
}

/**
 * Clauses within a unit.
 *
 * A comma followed by a digit is a thousands separator, not a separator:
 * splitting "1,200 gp" naively turned twelve hundred gold into two hundred.
 */
function gbMoneyClauses(unit) {
  return String(unit ?? "")
    .split(/\s*,(?!\d)\s*|\s+and\s+/i)
    .map(c => c.trim())
    .filter(Boolean);
}

/**
 * Total up the loose money in a piece of text.
 *
 * A coin phrase counts when it stands on its own -- the whole line is money,
 * or the clause says "in coin", or it sits in a run of bare coin clauses. A
 * lone bare clause after something else is a price, and is left to the price
 * parser that already handles it.
 *
 * @param {string} text
 * @returns {{coins: {pp: number, gp: number, ep: number, sp: number, cp: number},
 *            totalGp: number, mentions: string[]}}
 */
function gbReadCoins(text) {
  const coins = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };
  const mentions = [];
  const ambiguities = [];

  const take = (clause) => {
    for (const phrase of gbFindCoinPhrases(clause)) {
      coins[phrase.denomination] += phrase.amount;
      mentions.push(phrase.match.trim());
      // "1.000 gp" is a thousand to most of the world and one to the rest.
      // We commit to a reading and then say which one, rather than picking
      // silently and being wrong by a factor of a thousand.
      if (phrase.ambiguous) ambiguities.push(`${phrase.reading} ${phrase.denomination}`);
    }
  };

  for (const unit of gbMoneyUnits(text)) {
    // The whole line is money. Tested before splitting, so "1,200 gp and 30 sp"
    // is read as written rather than as two unrelated clauses.
    if (gbIsMoneyOnly(unit)) { take(unit); continue; }

    const clauses = gbMoneyClauses(unit);
    const kinds = clauses.map(gbClassifyClause);

    for (let i = 0; i < clauses.length; i++) {
      // A clause that says money out loud is money wherever it appears.
      if (kinds[i] === "contextual") { take(clauses[i]); continue; }
      if (kinds[i] !== "bare" && kinds[i] !== "trailing") continue;

      // Otherwise it takes a run. A contextual clause counts as part of one:
      // in "250 gp and 30 sp in a strongbox" the strongbox half says money out
      // loud, which is enough to vouch for the bare half beside it.
      const inRun = (k) => k === "bare" || k === "trailing" || k === "contextual";
      let start = i;
      while (start > 0 && inRun(kinds[start - 1])) start--;
      let end = i;
      while (end + 1 < clauses.length && inRun(kinds[end + 1])) end++;

      const run = kinds.slice(start, end + 1);
      // Two or more coin clauses together is a purse being counted out. One on
      // its own, after something else, is that something else's price.
      const isPurse = run.length >= 2 && run.includes("bare");
      if (isPurse) take(clauses[i]);
    }
  }

  const whole = gbNormaliseCoins(coins);
  return { coins: whole, totalGp: gbCoinsToGp(whole), mentions, ambiguities };
}

/**
 * Make every denomination a whole number, carrying the remainder downward.
 *
 * "1.5 gp" is a perfectly ordinary thing to write and not a thing you can put
 * in a purse, and Foundry will happily show a token holding 1.5 gold. Half a
 * gold is five silver, so that is where it goes. Anything below a copper is
 * dropped rather than rounded up, because inventing a coin is worse than losing
 * a hundredth of one.
 *
 * @param {object} coins
 * @returns {{pp: number, gp: number, ep: number, sp: number, cp: number}}
 */
function gbNormaliseCoins(coins) {
  const out = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };

  // Electrum is skipped in the carry chain, though it is kept when the GM
  // writes it: half a gold is five silver at every table, and one electrum at
  // almost none. gbSplitPurse makes the same choice for the same reason.
  const order = ["pp", "gp", "sp", "cp"];
  let carry = 0;
  out.ep = Math.max(0, Math.floor(Number(coins?.ep) || 0));
  const epRemainder = (Number(coins?.ep) || 0) - out.ep;

  for (let i = 0; i < order.length; i++) {
    const key = order[i];
    // A fractional electrum is five copper, and joins the chain at silver.
    const seed = key === "sp" ? epRemainder * (GB_DENOMINATIONS.ep.gp / GB_DENOMINATIONS.sp.gp) : 0;
    const amount = (Number(coins?.[key]) || 0) + carry + seed;
    const whole = Math.floor(amount);
    out[key] = Math.max(0, whole);

    // Floating point: 0.1 + 0.2 style drift would otherwise turn 10 sp into
    // 9 sp and a carry of 9.999 copper.
    const remainder = Math.round((amount - whole) * 1e6) / 1e6;
    const next = order[i + 1];
    // How many of the next denomination one of these is worth. Below copper
    // there is nowhere to carry to, so the fraction is dropped: inventing a
    // coin is worse than losing a hundredth of one.
    carry = next ? remainder * (GB_DENOMINATIONS[key].gp / GB_DENOMINATIONS[next].gp) : 0;
  }

  return out;
}

/** Each denomination's value in copper, which is the only whole unit here. */
const GB_COIN_IN_CP = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };

/**
 * Take an amount out of a purse, making change.
 *
 * Not "work out the new total and re-derive a purse from it". That is what
 * gbSplitPurse does, and paying 37 gp out of a 5,000 gp till that way
 * reorganised the whole thing into a hundred and fifty platinum -- correct to
 * the copper, and a surprise nobody asked for.
 *
 * So: spend the small coins first, and break a larger one only when the small
 * ones will not reach. Which is how a person pays.
 *
 * @param {object} coins
 * @param {number} owedGp
 * @returns {object|null} the purse afterwards, or null if it will not cover it
 */
function gbTakeCoins(coins, owedGp) {
  const purse = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0, ...gbNormaliseCoins(coins) };
  let owed = Math.round((Number(owedGp) || 0) * 100);
  if (owed <= 0) return purse;

  const have = Object.entries(GB_COIN_IN_CP).reduce((sum, [k, unit]) => sum + purse[k] * unit, 0);
  if (have < owed) return null;

  // Smallest first, so the big coins stay whole while the change lasts.
  const ascending = ["cp", "sp", "ep", "gp", "pp"];
  for (const key of ascending) {
    if (owed <= 0) break;
    const unit = GB_COIN_IN_CP[key];
    const use = Math.min(purse[key], Math.floor(owed / unit));
    purse[key] -= use;
    owed -= use * unit;
  }

  // A remainder smaller than any coin still held. Break the next one up and
  // take the change back.
  while (owed > 0) {
    const key = ascending.find(k => purse[k] > 0 && GB_COIN_IN_CP[k] > owed);
    if (!key) return null;   // cannot happen once `have >= owed`, but do not loop
    purse[key] -= 1;
    let change = GB_COIN_IN_CP[key] - owed;
    owed = 0;
    // Give the change back in the largest coins that fit, ignoring electrum.
    for (const back of ["gp", "sp", "cp"]) {
      const unit = GB_COIN_IN_CP[back];
      const n = Math.floor(change / unit);
      purse[back] += n;
      change -= n * unit;
    }
  }

  return purse;
}

/**
 * What to add to bring a purse up to its usual working float.
 *
 * Null when it is already at or above it. A shop keeps what it has earned,
 * and is never left destitute by a night of buying the party's hoard: those
 * are the two failure modes, and the floor answers both.
 *
 * @param {object} coins
 * @param {number} floatGp  the working money this shop usually has
 * @returns {object|null} coins to add, or null to leave the purse alone
 */
function gbPurseTopUp(coins, floatGp) {
  const have = Math.round(gbCoinsToGp(gbNormaliseCoins(coins)) * 100) / 100;
  const target = Math.max(0, Number(floatGp) || 0);
  const shortfall = Math.round((target - have) * 100) / 100;

  return shortfall > 0 ? gbNormaliseCoins({ gp: shortfall }) : null;
}

/**
 * What a purse can actually hand over.
 *
 * gbTakeCoins is all or nothing, which is right for a price: a character who
 * cannot pay does not pay. A till handing back a refund is the other case. The
 * shop may have spent the money, or been deleted, and the player is still owed
 * it, so this pays what it can and says how much that was.
 *
 * @param {object} coins
 * @param {number} owedGp
 * @returns {{purse: object, paidGp: number}} the purse after, and what left it
 */
function gbPayFromPurse(coins, owedGp) {
  const purse = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0, ...gbNormaliseCoins(coins) };
  const owed = Math.max(0, Math.round((Number(owedGp) || 0) * 100) / 100);
  if (!owed) return { purse, paidGp: 0 };

  // Rounded to the copper before comparing, or a purse holding exactly the
  // amount can read as a hundredth short and pay nothing.
  const have = Math.round(gbCoinsToGp(purse) * 100) / 100;
  const paid = Math.min(have, owed);
  if (paid <= 0) return { purse, paidGp: 0 };

  return { purse: gbTakeCoins(purse, paid) ?? purse, paidGp: paid };
}

/**
 * @param {object} coins
 * @returns {number} the value in gp, rounded to the copper
 */
function gbCoinsToGp(coins) {
  let total = 0;
  for (const [key, d] of Object.entries(GB_DENOMINATIONS)) {
    total += (Number(coins?.[key]) || 0) * d.gp;
  }
  // A credit (SW5E's gc, 0.137.0) is worth what a gold piece was: sw5e-module
  // rules gc = former gp.
  total += Number(coins?.gc) || 0;
  return Math.round(total * 100) / 100;
}

/**
 * Does this pile hold any coins at all?
 * @param {object} coins
 * @returns {boolean}
 */
function gbHasCoins(coins) {
  return Object.keys(GB_DENOMINATIONS).some(key => (Number(coins?.[key]) || 0) > 0);
}

/**
 * Coins written the way a GM would say them: "40 gp, 12 sp".
 * @param {object} coins
 * @returns {string}
 */
function gbCoinsLabel(coins) {
  // One coin in an SW5E world: the purse is so many credits (review, 0.137.0).
  // Whole credits, as SW5E keeps them (gbMoneyStep).
  if (typeof gbIsSw5e === "function" && gbIsSw5e()) return gbHasCoins(coins) ? `${Math.round(gbCoinsToGp(coins))} cr` : "";
  const parts = [];
  // Largest first, which is how anyone counts out a purse.
  for (const key of ["pp", "gp", "ep", "sp", "cp"]) {
    const n = Number(coins?.[key]) || 0;
    if (n > 0) parts.push(`${n} ${key}`);
  }
  return parts.join(", ");
}

/**
 * A price as the shop window shows it: "1,250 gp", or "free" for something
 * Item Piles gives away (review, 0.130.0: the picker and the GM's prompt read
 * "0 gp", since a price of nothing is still a number).
 *
 * @param {number} gp
 * @returns {string}
 */
function gbShelfPriceText(gp) {
  return gp !== null && gp !== undefined && Number(gp) === 0 ? gbT("Haggle.Free") : gbMoneyText(gp);
}

/**
 * An amount of gold as a person reads it: "7,225", "0.5". The " gp" is the
 * caller's, as each string says it.
 */
function gbGpText(gp) {
  return (Number(gp) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/**
 * An amount of gold in coins, the way a purse is written (gbCoinsLabel):
 * "34 gp, 3 sp", "1 sp, 5 cp", "1,125 gp". Owner, 2026-10-31, look A of three:
 * the sell counter offered "34.3 gp" beside a shelf reading "34GP 3SP". To the
 * copper, so float dust never shows. In an SW5E world, credits as they are.
 *
 * @param {number|string} gp  a number, or one already written with commas
 * @returns {string}
 */
function gbMoneyText(gp) {
  const value = Number(String(gp ?? 0).replace(/,/g, "")) || 0;
  if (typeof gbIsSw5e === "function" && gbIsSw5e()) return `${gbGpText(value)} cr`;
  const cp = Math.round(Math.abs(value) * 100);
  const coins = [[Math.floor(cp / 100), "gp"], [Math.floor((cp % 100) / 10), "sp"], [cp % 10, "cp"]]
    .filter(([n]) => n > 0)
    .map(([n, key]) => `${n.toLocaleString("en-US")} ${key}`);
  return `${value < 0 ? "-" : ""}${coins.join(", ") || "0 gp"}`;
}

/**
 * A sentence's gold with a fraction in it, as coins: "Sell for 34.3 gp" reads
 * "Sell for 34 gp, 3 sp". Whole gold is left as it is, and so is anything that
 * is not gp. Run on every string the module fills in (gbT), which is how 95
 * sentences that each say "{price} gp" read as coins without being rewritten.
 *
 * @param {string} text
 * @returns {string}
 */
function gbCoinsInText(text) {
  if (typeof text !== "string" || (typeof gbIsSw5e === "function" && gbIsSw5e())) return text;
  return text.replace(/(\d{1,3}(?:,\d{3})+|\d+)\.(\d+) gp\b/g, (match, whole, fraction) => gbMoneyText(`${whole}.${fraction}`));
}

/**
 * Money as a window shows it (0.155.0, the shop-signs look): each coin with its mark, a small gold, silver or copper
 * disc before "34 gp" and "3 sp". The words stay, so it reads the same to a screen reader and when copied. Chat cards
 * and plain strings keep gbMoneyText. In an SW5E world, credits as text.
 *
 * @param {number|string} gp
 * @returns {string} HTML
 */
function gbMoneyHtml(gp) {
  const text = gbMoneyText(gp);
  if (typeof gbIsSw5e === "function" && gbIsSw5e()) return text;
  return `<span class="gb-money">${gbCoinMarks(text)}</span>`;
}

/** "34 gp, 3 sp" with a mark on each coin; the text is already escaped or made of numbers. */
function gbCoinMarks(text) {
  return text.replace(/(-?\d{1,3}(?:,\d{3})+|-?\d+) (pp|gp|ep|sp|cp)\b(, (?=-?\d[\d,]* (?:pp|gp|ep|sp|cp)\b))?/g,
    (m, n, coin, comma) => `<span class="gb-c gb-c-${coin}">${n} ${coin}</span>${comma ? " " : ""}`);
}

/**
 * A localized sentence for a window, its gold as coins with their marks: gbCoinsInText, escaped, then marked. What a
 * sentence fills in (an item's or a person's name) is escaped first, so nothing in it can be read as markup.
 *
 * @param {string} text
 * @returns {string} HTML
 */
function gbCoinsInHtml(text) {
  const safe = gbCoinsInText(String(text ?? "")).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  if (typeof gbIsSw5e === "function" && gbIsSw5e()) return safe;
  return gbCoinMarks(safe);
}

Object.assign(globalThis, {
  GB_DENOMINATIONS, GB_WRITTEN_NUMBERS, GB_MONEY_CONTEXT, GB_ALSO_AN_ITEM, GB_POSSESSION_WORDS,
  GB_LOCATIVE_WORDS, GB_COIN_IN_CP, gbPriceUnits
});

(globalThis.GB_RAN ??= new Set()).add("scripts/coins.js");
