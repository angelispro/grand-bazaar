/**
 * grand-bazaar | benches.js
 *
 * Other modules' benches (0.184.0): a crafting window that belongs to another
 * module, opened from the same two places as ours, a character's menu and the
 * Workbench, so a player has one place to look for making things.
 *
 * Asked for, never registered: each time a menu or a Workbench is drawn,
 *
 *   Hooks.on("grand-bazaar.benches", ({ actor, add }) => add({
 *     id: "my-module.forge",      // yours alone
 *     label: "The Forge",         // words, or a lang key
 *     hint: "What it is for.",    // optional
 *     icon: "fas fa-fire",        // optional
 *     status: "3 doses on hand",  // optional: what waits there
 *     open: () => openMyWindow(actor)
 *   }));
 *
 * so it does not matter which module is ready first, and a bench is offered
 * only to the characters its module says. GrandBazaar.api.benches is the
 * version of this agreement, for a module that wants to know it is here.
 */

/** The version of the agreement above. */
const GB_BENCHES_VERSION = 1;
const GB_BENCH_ICON = "fas fa-screwdriver-wrench";

/** One offered bench as we draw it, or null when it lacks an id, a name or a way to open it. Pure. */
function gbBenchOf(raw) {
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const id = text(raw?.id), label = text(raw?.label);
  if (!id || !label || typeof raw.open !== "function") return null;
  return { id, label, hint: text(raw.hint), icon: text(raw.icon) || GB_BENCH_ICON, status: text(raw.status), open: raw.open };
}

/**
 * The benches other modules offer this character, each once, in the order
 * offered. A shop is built as a character and is offered none.
 *
 * @param {Actor} actor
 * @returns {Array<{id: string, label: string, hint: string, icon: string, status: string, open: Function}>}
 */
function gbBenchesFor(actor) {
  if (actor?.type !== "character") return [];
  if (typeof gbShopData === "function" && gbShopData(actor)) return [];
  const found = new Map();
  Hooks.callAll("grand-bazaar.benches", { actor, add: (raw) => {
    const bench = gbBenchOf(raw);
    if (bench && !found.has(bench.id)) found.set(bench.id, bench);
  } });
  return [...found.values()];
}

/** Open one. Another module's error is said here and stops nothing of ours. */
async function gbOpenBench(bench) {
  try { await bench?.open?.(); }
  catch (err) {
    console.error(`Angel's Emporium | the bench ${bench?.id} failed to open:`, err);
    gbWarn("Bench.Failed", { bench: game.i18n.localize(bench?.label ?? "") });
  }
}

/** On a character's own menu, under the Workbench. */
function gbRegisterBenches() {
  gbAddSheetActions(({ kind, doc }) => (kind !== "actor" ? [] : gbBenchesFor(doc).map(b => ({
    key: `bench:${b.id}`, group: "workbench", label: b.label, hint: b.hint, icon: b.icon,
    badges: () => (b.status ? [{ text: b.status, tone: "ok" }] : []),
    onClick: () => gbOpenBench(b)
  }))));
}

Object.assign(globalThis, { GB_BENCHES_VERSION });
(globalThis.GB_RAN ??= new Set()).add("scripts/benches.js");
