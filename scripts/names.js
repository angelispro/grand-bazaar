/**
 * grand-bazaar | names.js
 *
 * Your own names, and a button to try again.
 *
 * Shop and keeper names come from the active setting pack's vocabulary, which
 * is good enough to never leave a shop called "Blacksmith 3" and not good
 * enough to sound like *your* campaign. Editing a whole pack to change eight
 * proprietor names is far more ceremony than the job deserves, and the answer a
 * GM actually wants is "let me paste my list in".
 *
 * So a name list is a thin overlay on top of whatever pack is active: paste
 * names, they win; clear them, the pack comes back. Nothing is destroyed, and
 * switching packs still works.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * Read a pasted list of names.
 *
 * Permissive in the same spirit as the stock importer: people paste bullets,
 * commas, one per line, numbered lists, and quoted strings, and being strict
 * would only move the failure somewhere the GM cannot see it.
 *
 * @param {string} text
 * @returns {string[]} names, trimmed, deduped, in the order given
 */
function gbParseNameList(text) {
  const raw = String(text ?? "");

  // A line with commas is a comma list; a line without is one name that may
  // legitimately contain spaces ("Madam Eva's cousin"). Splitting everything on
  // whitespace would shred exactly the names worth having.
  const pieces = raw
    .split(/\r?\n/)
    .flatMap(line => (line.includes(",") ? line.split(",") : [line]));

  const seen = new Set();
  const out = [];

  for (const piece of pieces) {
    const name = gbCleanName(piece);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/**
 * Strip list decoration and stray punctuation from one name.
 * @param {string} text
 * @returns {string}
 */
function gbCleanName(text) {
  let name = String(text ?? "")
    .replace(/^\s*[-*+•]\s+/, "")            // bullets
    .replace(/^\s*\d+[.)]\s+/, "")           // 1. or 2)
    .replace(/\*\*/g, "").replace(/__/g, "") // bold
    .trim();

  // Looped, because a name arrives wrapped in any order: `"Name",` needs the
  // comma off before the closing quote is at the end, and a single pass in a
  // fixed order leaves whichever layer happened to be outermost.
  let before;
  do {
    before = name;
    name = name.replace(/^["“”']+|["“”']+$/g, "").replace(/^[;,.]+|[;,.]+$/g, "").trim();
  } while (name !== before);

  return name;
}

/**
 * Lay a GM's own lists over a pack's vocabulary.
 *
 * A slot with names replaces the pack's entirely rather than joining it: a GM
 * who pastes twelve Norse names does not want Yesenia turning up one time in
 * three. An empty or absent list leaves the pack's own words alone, which is
 * what makes clearing the box an undo.
 *
 * @param {Object<string, string[]>} vocab
 * @param {Object<string, string[]>} lists
 * @returns {Object<string, string[]>} a new object; neither input is mutated
 */
function gbMergeVocab(vocab, lists) {
  const merged = { ...(vocab ?? {}) };
  for (const [slot, names] of Object.entries(lists ?? {})) {
    if (Array.isArray(names) && names.length) merged[slot] = [...names];
  }
  return merged;
}

/**
 * How many names a slot is drawing on, and where they came from.
 * Shown in the editor so "am I actually using my list?" is answerable.
 *
 * @param {string} slot
 * @param {Object<string, string[]>} packVocab
 * @param {Object<string, string[]>} lists
 * @returns {{count: number, source: "yours"|"pack"|"empty"}}
 */
function gbNameSlotStatus(slot, packVocab, lists) {
  const mine = lists?.[slot];
  if (Array.isArray(mine) && mine.length) return { count: mine.length, source: "yours" };
  const theirs = packVocab?.[slot];
  if (Array.isArray(theirs) && theirs.length) return { count: theirs.length, source: "pack" };
  return { count: 0, source: "empty" };
}

/**
 * Which slots a naming pattern draws on.
 * @param {string} pattern
 * @returns {string[]}
 */
function gbSlotsInPattern(pattern) {
  return [...String(pattern ?? "").matchAll(/\{(\w+)\}/g)].map(m => m[1]);
}

/**
 * Which slots a theme's names are built from, and which of its patterns use each.
 *
 * The screen was previously a list of seven abstract slots with no indication
 * that "signage" is what puts the word on a tavern's sign. Editing a slot
 * without being able to see what reads it is guesswork, and guesswork is what
 * makes a settings screen feel like somebody else's.
 *
 * @param {object} theme
 * @returns {Array<{slot: string, patterns: string[]}>} in the order the theme uses them
 */
function gbThemeSlotUsage(theme) {
  const patterns = theme?.naming?.patterns ?? [];
  const order = [];
  const bySlot = new Map();

  for (const pattern of patterns) {
    for (const slot of gbSlotsInPattern(pattern)) {
      if (!bySlot.has(slot)) { bySlot.set(slot, []); order.push(slot); }
      const list = bySlot.get(slot);
      if (!list.includes(pattern)) list.push(pattern);
    }
  }
  return order.map(slot => ({ slot, patterns: bySlot.get(slot) }));
}

/**
 * Every theme that draws on a given slot, so the editor can say who is
 * listening before a GM changes something.
 *
 * @param {string} slot
 * @param {object[]} themes
 * @returns {string[]} theme labels
 */
function gbThemesUsingSlot(slot, themes) {
  return (themes ?? [])
    .filter(theme => (theme?.naming?.patterns ?? []).some(p => gbSlotsInPattern(p).includes(slot)))
    .map(theme => theme.label ?? theme.id);
}

/**
 * Show a pattern with its slots filled by the slot's own name, so
 * "The {signage} Tankard" reads as "The [Sign] Tankard" -- legible without
 * knowing the syntax, which is the point.
 *
 * @param {string} pattern
 * @param {Array<{id: string, label: string}>} slots
 * @returns {string}
 */
function gbAnnotatePattern(pattern, slots) {
  const labels = new Map((slots ?? []).map(s => [s.id, s.label]));
  return String(pattern ?? "").replace(/\{(\w+)\}/g, (_, id) => `[${labels.get(id) ?? id}]`);
}

(globalThis.GB_RAN ??= new Set()).add("scripts/names.js");
