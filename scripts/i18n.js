/**
 * grand-bazaar | i18n.js
 *
 * Every string a GM or player reads, in one file rather than seventy.
 *
 * Two jobs. The obvious one is translation: until this existed the module was
 * 13,000 lines of hardcoded English with a three-line lang file, and a
 * translator had nowhere to start.
 *
 * The less obvious one is that every notification in this module opens with the
 * same prefix, which was written out seventy-one times. The helpers below own
 * that, so a call site says what it is telling the GM and nothing else.
 *
 * Keys live under GRAND-BAZAAR and are grouped by the surface they appear on:
 * GRAND-BAZAAR.Ledger.ItemGone, not GRAND-BAZAAR.ItemGone. A key that
 * is missing falls back to itself, which is ugly and visible rather than blank,
 * and that is the right failure: a blank notification looks like a bug in the
 * feature rather than a missing translation.
 */

/** The namespace every key in this module sits under. */
const GB_I18N = "GRAND-BAZAAR";

/**
 * A localised string.
 *
 * @param {string|{key: string, data: object}} key  without the namespace, e.g.
 *   "Ledger.ItemGone", or a core builder's result
 * @param {object} [data]  values for {placeholders}
 * @returns {string}
 */
function gbT(key, data = null) {
  // The core hands back { key, data } rather than a finished sentence, because
  // it never touches game.i18n. Taking that shape here means a call site can
  // pass a builder's result straight through.
  //
  // A builder that counts something says so with a count, and then this is the
  // one place that has to know. Without it a pure builder could carry a plural
  // and never reach gbCount, because every one of its call sites goes through
  // here: "restocks every 1 days" was exactly that.
  if (key && typeof key === "object") {
    return key.count == null
      ? gbT(key.key, key.data ?? null)
      : gbCount(key.key, key.count, key.data ?? {});
  }

  const full = `${GB_I18N}.${key}`;
  // format() and localize() differ by more than the arguments: format runs the
  // placeholder substitution, and calling it with no data leaves {braces} in
  // the output of any string that has them. A gold amount filled in reads as
  // coins, "34 gp, 3 sp" (0.149.0, gbCoinsInText).
  return data ? gbCoinsInText(game.i18n.format(full, data)) : game.i18n.localize(full);
}

/**
 * A sentence that agrees with the number in it.
 *
 * Foundry's format() is a straight substitution with no plural rules, so
 * "{count} shops have new pictures" reads "1 shops have new pictures" the one
 * time it matters most, which is a GM pressing a button and getting one result.
 * Twenty-four strings in this file said something like it, and the count was
 * first written here as fourteen because a regex was doing the counting.
 *
 * The convention is a sibling key ending "_one", used when the count is exactly
 * one. The underscore is not decoration: Foundry expands the flat lang file
 * into an object, so a key that is both a string and a branch throws while
 * loading and the module ends up with no translations at all, in every
 * language. "Art.Rearted" and "Art.Rearted.One" are exactly that pair. The
 * module's own i18n test caught it the moment the dotted form was tried.
 *
 * A key without an "_one" falls through to the plural, so adding the singular
 * later is a lang-file change and nothing else: no call site moves. That also
 * means a translation that has not caught up still works, in a language whose
 * rules this English convention would be wrong for anyway.
 *
 * @param {string} key    without the namespace
 * @param {number} count  substituted as {count}
 * @param {object} [data] any other placeholders
 * @returns {string}
 */
function gbCount(key, count, data = {}) {
  const n = Number(count) || 0;
  const singular = `${key}_one`;
  const useSingular = Math.abs(n) === 1 && game.i18n.has(`${GB_I18N}.${singular}`, false);
  return gbT(useSingular ? singular : key, { ...data, count: n });
}

/**
 * The same rule, for templates.
 *
 * Registered rather than pre-formatted in every _prepareContext, because four
 * of the strings that needed it live only in .hbs files and threading a
 * finished sentence through the context for each one would put the copy in the
 * code and the layout in the template, which is backwards.
 *
 * Used as {{gbCount "Packs.FolderCount" folders}}, with any other placeholders
 * as hash arguments.
 *
 * @returns {void}
 */
function gbRegisterCountHelper() {
  Handlebars.registerHelper("gbCount", (key, count, options) =>
    gbCount(key, count, options?.hash ?? {}));
  // The coin a price is in, as {{gbCoin}}: gp, or cr in an SW5E world (0.137.0).
  Handlebars.registerHelper("gbCoin", () => gbCoinWord());
  // Money in coins (0.149.0): {{gbMoney priceGp}} reads "34 gp, 3 sp".
  // Each coin with its mark since 0.155.0 (gbMoneyHtml); the words are the same.
  Handlebars.registerHelper("gbMoney", (gp) => new Handlebars.SafeString(gbMoneyHtml(gp)));
  // Foundry's {{localize}} with the gold read as coins: {{gbSay "GRAND-BAZAAR.Sell.Price" gp=gp}}. Escaped, then marked.
  Handlebars.registerHelper("gbSay", (key, options) => new Handlebars.SafeString(gbCoinsInHtml(game.i18n.format(key, options?.hash ?? {}))));
  // A price already written as words, its coins marked (0.155.0): {{gbMarks offerText}}.
  Handlebars.registerHelper("gbMarks", (text) => new Handlebars.SafeString(gbCoinsInHtml(text)));
  // A list of people as options, the party and Others (0.149.0): {{gbPeopleOptions butchers}}.
  Handlebars.registerHelper("gbPeopleOptions", (list, options) =>
    new Handlebars.SafeString(gbPeopleOptionsHtml(list, options?.hash ?? {})));
}

/**
 * Credit words for gold ones (0.137.0): a whole-word gp becomes cr and gold
 * becomes credits. {placeholders} and <markup> are left as they are, so a {gp}
 * still fills and a class name still matches; "group" and "golden" are words
 * of their own.
 * @param {string} text
 * @returns {string}
 */
function gbCreditWords(text) {
  return String(text ?? "").split(/(\{[^}]*\}|<[^>]*>)/).map((part, i) => i % 2 ? part : part
    .replace(/\bgp\b/g, "cr").replace(/\bGP\b/g, "CR")
    // A price as one word is one credit: "a two-gold fire-wine" (review, 0.137.0).
    .replace(/\b(\w+)-gold\b/g, "$1-credit")
    .replace(/\bgold\b/g, "credits").replace(/\bGold\b/g, "Credits")).join("");
}

/** A line in the world's coin: credit words in an SW5E world, as written otherwise. */
function gbCreditText(text) {
  return gbIsSw5e() ? gbCreditWords(text) : text;
}

/** The coin's short word: "cr" in an SW5E world, else "gp". */
function gbCoinWord() {
  return gbIsSw5e() ? "cr" : "gp";
}

/** The coin's long word: "credits" in an SW5E world, else "gold". */
function gbCoinName() {
  return gbIsSw5e() ? "credits" : "gold";
}

/**
 * This module's own strings in credits, rewritten in place, in an SW5E world.
 * Takes Foundry's translations, nested one object per dot, or flat keys; any
 * other module's strings are never touched.
 * @param {object} translations
 * @returns {number} how many strings changed
 */
function gbApplyCreditWords(translations) {
  if (!translations || typeof translations !== "object" || !gbIsSw5e()) return 0;
  let changed = 0;
  const swap = (holder, key) => {
    const was = holder[key];
    if (typeof was === "string") {
      const now = gbCreditWords(was);
      if (now !== was) { holder[key] = now; changed++; }
    } else if (was && typeof was === "object") {
      for (const inner of Object.keys(was)) swap(was, inner);
    }
  };
  for (const key of Object.keys(translations)) {
    if (key === GB_I18N || key.startsWith(`${GB_I18N}.`)) swap(translations, key);
  }
  return changed;
}

/**
 * Once Foundry has read the strings (i18nInit), an SW5E world's are rewritten
 * into credits, the English fallback a translated table falls back on too.
 * Every gbT, gbCount and {{localize}} after reads them.
 * @returns {number}
 */
function gbCreditWordsAtInit() {
  return gbApplyCreditWords(game.i18n?.translations) + gbApplyCreditWords(game.i18n?._fallback);
}

/**
 * Tell the user something, prefixed with the module's name.
 *
 * @param {"info"|"warn"|"error"} kind
 * @param {string} key
 * @param {object} [data]
 * @param {object} [options]  passed through to Foundry, e.g. { permanent: true }
 * @returns {void}
 */
function gbNotify(kind, key, data = null, options = {}) {
  ui.notifications[kind](`${GB_TITLE}: ${gbT(key, data)}`, options);
}

const gbInfo = (key, data = null, options = {}) => gbNotify("info", key, data, options);
const gbInfoCount = (key, count, data = {}, options = {}) => ui.notifications.info(`${GB_TITLE}: ${gbCount(key, count, data)}`, options);
const gbWarn = (key, data = null, options = {}) => gbNotify("warn", key, data, options);
const gbError = (key, data = null, options = {}) => gbNotify("error", key, data, options);

/**
 * A label from the module's own data, translated if anyone has translated it.
 *
 * The data tables (themes, wealth tiers, keeper manners, want tiers) keep their
 * English, and this looks for a key derived from the id beside it. That way a
 * translator has something to translate and a site that has not been taught
 * about this helper still shows English rather than a raw key. The failure mode
 * of the obvious design, where the data holds keys, is a GM staring at
 * GRAND-BAZAAR.Theme.blacksmith in a dropdown.
 *
 * @param {string} kind      the group, e.g. "Theme"
 * @param {string} id        the entry's id
 * @param {string} fallback  the English written in the data
 * @returns {string}
 */
function gbLabel(kind, id, fallback) {
  const key = `${GB_I18N}.${kind}.${id}`;
  return game.i18n?.has?.(key) ? game.i18n.localize(key) : String(fallback ?? "");
}

Object.assign(globalThis, { GB_I18N, gbInfo, gbInfoCount, gbWarn, gbError });

(globalThis.GB_RAN ??= new Set()).add("scripts/i18n.js");
