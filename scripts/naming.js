/**
 * grand-bazaar | naming.js
 *
 * Shop names and descriptions, drawn from the theme's patterns and the active
 * setting pack's vocabulary. Cosmetic, but it is the first thing a GM sees, and
 * a shop called "Blacksmith 3" undercuts everything else the module does.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * @param {object} theme
 * @param {Object<string, string[]>} vocab
 * @param {{pick: function(Array): *}} rng
 * @returns {string}
 */
function gbGenerateName(theme, vocab, rng) {
  const patterns = theme?.naming?.patterns ?? [];
  if (!patterns.length) return theme?.label ?? "Shop";
  const name = gbTitleCase(gbFillSlots(rng.pick(patterns), vocab, rng));
  // A pattern made entirely of empty slots would otherwise yield "".
  return name || theme.label || "Shop";
}

/**
 * Title-case a shop name.
 *
 * Vocabulary is written to read mid-sentence ("sundries", "the valley") because
 * the same words feed descriptions. Dropped into a name that produced
 * "Yesenia's necessaries", which looks like a bug rather than a shop. Small
 * words stay lowercase unless they lead, the way signage actually reads.
 *
 * @param {string} text
 * @returns {string}
 */
function gbTitleCase(text) {
  const small = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to", "&"]);
  const words = String(text ?? "").split(" ").filter(Boolean);

  return words.map((word, i) => {
    const lower = word.toLowerCase();
    if (i > 0 && small.has(lower)) return lower;
    // Preserve deliberate internal capitals ("McRae", "d'Arbeau").
    return word[0].toUpperCase() + word.slice(1);
  }).join(" ");
}

/**
 * @param {object} theme
 * @param {Object<string, string[]>} vocab
 * @param {{pick: function(Array): *}} rng
 * @returns {string}
 */
function gbGenerateDescription(theme, vocab, rng) {
  const lines = theme?.naming?.descriptions ?? [];
  if (!lines.length) return "";
  return gbFillSlots(rng.pick(lines), vocab, rng);
}

(globalThis.GB_RAN ??= new Set()).add("scripts/naming.js");
