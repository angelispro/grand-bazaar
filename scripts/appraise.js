/**
 * grand-bazaar | appraise.js
 *
 * Every item that turns up has a price.
 *
 * A Sell counter offers only what is priced, so loot with no price (a book's
 * loot, a D&D Beyond import, a GM's homebrew) could never be sold, and a craft
 * had nothing to go on. The shops have always had a way to price what a pack
 * left blank (gbEffectivePriceGp); nothing applied one to items that turn up
 * anywhere else. This is the part that decides, for one item, whether it is
 * appraised and at what price, from its source. Writing it, and when, lives
 * in appraise-ui.js. See docs/superpowers/specs/2026-10-04-appraiser-design.md.
 *
 * A price that is set is never changed, however it was set.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** The kinds of item that are things: what a bag, a pile or a shelf holds. */
const GB_APPRAISE_TYPES = new Set(["weapon", "equipment", "consumable", "tool", "loot", "container"]);

/** An item's appraisal note, or null. */
function gbAppraisalNote(item) {
  return item?.flags?.["grand-bazaar"]?.appraised ?? null;
}

/**
 * Where an item stands with the Appraiser.
 *
 * "skip": not a thing (a spell, a feat), a natural weapon or armour, or one of
 * the Bazaar's own services. "priced": it has a price, its own or the one
 * Item Piles gives it. "leave": the GM left it unpriced on purpose. "undone":
 * an appraisal the GM undid, never priced again on its own. "wait": a magic
 * item not yet identified, whose price would give it away. "open": unpriced,
 * and the Appraiser's to price.
 *
 * @param {object} item  an Item or its data
 * @returns {"priced"|"skip"|"leave"|"undone"|"wait"|"open"}
 */
function gbAppraisalState(item) {
  if (!GB_APPRAISE_TYPES.has(item?.type)) return "skip";
  if (String(item.system?.type?.value ?? "") === "natural") return "skip";
  if (gbIsServiceStock(item)) return "skip";
  // A merchant's own price for it: Item Piles reads these before the item's.
  const piles = item.flags?.["item-piles"]?.item ?? {};
  if (piles.free || piles.disableNormalCost || (Array.isArray(piles.prices) && piles.prices.length)) return "priced";
  if (gbPriceToGp(item.system?.price) > 0) return "priced";
  const note = gbAppraisalNote(item);
  if (note?.leave) return "leave";
  if (note?.undone) return "undone";
  if (item.system?.identified === false) return "wait";
  return "open";
}

/**
 * The catalogue the shops are stocked from, read for appraising: each item's
 * price by its name, and each plain weapon or armour's by its base item id
 * (the cheapest common one: every +1 shares the id). Spells and anything
 * unpriced are left out.
 *
 * @param {object[]} entries  gbBuildCatalog's
 * @returns {{byName: Map<string, number>, byBase: Map<string, number>}}
 */
function gbAppraisalCatalog(entries) {
  const byName = new Map();
  const byBase = new Map();
  for (const entry of entries ?? []) {
    if (!entry || entry.isSpell) continue;
    const gp = Number(entry.priceGp) || 0;
    if (gp <= 0) continue;
    if (entry.normName && !byName.has(entry.normName)) byName.set(entry.normName, gp);
    if (entry.baseItem && entry.rarity === "common") {
      const was = byBase.get(entry.baseItem);
      if (was === undefined || gp < was) byBase.set(entry.baseItem, gp);
    }
  }
  return { byName, byBase };
}

/**
 * An item's price from the first source that gives one: the price list (a
 * magic item's, or by its exact name for anything else), a price its
 * description states, the same item in the compendiums by name, its plain
 * base item for a mundane weapon or armour, its rarity's band for a magic
 * item. Null when none does: the item needs the GM.
 *
 * @param {object} item
 * @param {{rulesVersion?: string, catalog?: {byName: Map, byBase: Map}}} ctx
 * @returns {{gp: number, source: "list"|"description"|"compendium"|"base"|"rarity"}|null}
 */
function gbAppraisePrice(item, { rulesVersion = "modern", catalog = null } = {}) {
  const name = String(item?.name ?? "");
  const norm = gbNormalizeName(name);
  const raw = String(item?.system?.rarity ?? "").trim();
  const rarity = raw ? gbNormalizeRarity(raw) : "";
  const magic = !!rarity && rarity !== "common";
  // An SW5E world (0.137.2) never reads D&D's price lists (its Backpack is 2 gp,
  // SW5E's 50 cr), and its rarities, standard included, are priced by SW5E's rule.
  const sw5e = gbCatalogSw5e();

  // Word matching only for magic: plain "Rope" is never a Rope of Climbing.
  const listed = sw5e ? 0
    : Number(magic ? gbCuratedPrice(norm, rulesVersion, name) : gbCuratedExactPrice(norm, rulesVersion)) || 0;
  if (listed > 0) return { gp: listed, source: "list" };

  const stated = Number(gbPriceFromDescription(item?.system?.description?.value)) || 0;
  if (stated > 0) return { gp: stated, source: "description" };

  const same = Number(catalog?.byName?.get(norm)) || 0;
  if (same > 0) return { gp: same, source: "compendium" };

  const base = String(item?.system?.type?.baseItem ?? "");
  // A rated SW5E item: its plain base item's price, when known, plus its
  // rarity's value, as the shelves price it (gbEffectivePriceGp).
  const enhanced = sw5e ? gbSw5eEnhancementCr(raw, item?.type, item?.system?.type?.value) : 0;
  if (enhanced > 0) return { gp: (base ? Number(catalog?.byBase?.get(base)) || 0 : 0) + enhanced, source: "rarity" };

  const plain = base && !magic ? Number(catalog?.byBase?.get(base)) || 0 : 0;
  if (plain > 0) return { gp: plain, source: "base" };

  const band = magic && !sw5e ? Number(GB_RARITY_FALLBACK_GP[rarity]) || 0 : 0;
  if (band > 0) return { gp: band, source: "rarity" };
  return null;
}

/**
 * What the Appraiser does with an item: price it (ready), ask the GM (needs:
 * nothing gives a price, or the GM undid one), wait for it to be identified,
 * or nothing at all (null: priced, not a thing, or left unpriced).
 *
 * @param {object} item
 * @param {object} ctx  as gbAppraisePrice takes it
 * @returns {{status: "ready", gp: number, source: string}|{status: "needs"}|{status: "wait"}|null}
 */
function gbAppraise(item, ctx) {
  const state = gbAppraisalState(item);
  if (state === "undone") return { status: "needs" };
  if (state === "wait") return { status: "wait" };
  if (state !== "open") return null;
  const price = gbAppraisePrice(item, ctx);
  return price ? { status: "ready", ...price } : { status: "needs" };
}

/**
 * A price in gp as dnd5e stores it: whole gold, else silver, else copper (0.1
 * gp is 1 sp; nothing is ever worth less than a copper).
 *
 * @param {number} gp
 * @returns {{value: number, denomination: "gp"|"sp"|"cp"|"gc"}}
 */
function gbAppraisalPriceFields(gp) {
  const cp = Math.round(Math.max(0, Number(gp) || 0) * 100);
  // SW5E has one coin, the credit, kept to the cent (0.137.0).
  if (gbIsSw5e()) return { value: Math.max(1, Math.round(cp / 100)), denomination: "gc" };
  if (cp >= 100 && cp % 100 === 0) return { value: cp / 100, denomination: "gp" };
  if (cp >= 10 && cp % 10 === 0) return { value: cp / 10, denomination: "sp" };
  return { value: Math.max(1, cp), denomination: "cp" };
}

/** The price an appraisal writes: half for battered gear, which keeps the whole for mending. Pure. */
function gbAppraisalWrittenGp(item, gp) {
  const whole = Number(gp) || 0;
  return item?.flags?.["grand-bazaar"]?.battered ? Math.round((whole / 2) * 100) / 100 : whole;
}

/**
 * The update an appraisal writes: the price, and a note of what was written
 * (as written, to the copper, so an undo can recognise it), from where, when
 * and by which press ("" for one priced as it appeared). The GM's own price is
 * written the same way, its source "gm". A price is per unit, as dnd5e's
 * always is: a stack's quantity is never read.
 *
 * Battered gear (a body's, harvest.js) is worth half until mended, and
 * mending restores the price it keeps: an item battered while unpriced is
 * written at half, and keeps the whole for its mending.
 *
 * @param {object} item
 * @param {{gp: number, source: string, at: number, press?: string}} what
 * @returns {object} flat keys, for item.update or updateEmbeddedDocuments
 */
function gbAppraisalUpdate(item, { gp, source, at, press = "" }) {
  const battered = item?.flags?.["grand-bazaar"]?.battered;
  const whole = Number(gp) || 0;
  const fields = gbAppraisalPriceFields(gbAppraisalWrittenGp(item, whole));
  return {
    "system.price": fields,
    "flags.grand-bazaar.appraised": { gp: gbPriceToGp(fields), source: String(source ?? ""), at: Number(at) || 0, press: String(press ?? "") },
    ...(battered ? { "flags.grand-bazaar.battered.priceGp": whole } : {})
  };
}

/** How many appraisals the world remembers for the window's recent view and its undo. */
const GB_APPRAISAL_LOG_CAP = 200;

/**
 * The log with new appraisals added, newest first (the last written first),
 * and only the newest kept, but never part of a press: a press bigger than
 * the cap is kept whole, so Undo the last press undoes all of it.
 *
 * @param {object[]} log  as stored
 * @param {Array<{uuid, name, holder, gp, source, at, press, rehearsal}>} rows  in the order written
 * @param {number} [cap]
 * @returns {object[]}
 */
function gbAppraisalLogAdd(log, rows, cap = GB_APPRAISAL_LOG_CAP) {
  const all = [...(rows ?? [])].reverse().concat(log ?? []);
  let end = Math.min(all.length, Math.max(0, cap));
  // A press's rows are written as one block: the one the cut falls in stays whole.
  const press = end > 0 ? all[end - 1]?.press : "";
  if (press) while (end < all.length && all[end]?.press === press) end++;
  return all.slice(0, end);
}

/**
 * Whether an appraisal can be undone: only while the item still carries the
 * price written. A price the GM changed since is theirs ("changed"); an item
 * that is no more is "gone".
 *
 * @param {object|null} item
 * @param {{gp: number}} row  a log row
 * @returns {"undo"|"changed"|"gone"}
 */
function gbUndoVerdict(item, row) {
  if (!item) return "gone";
  return Math.abs(gbPriceToGp(item.system?.price) - (Number(row?.gp) || 0)) > 0.001 ? "changed" : "undo";
}

/**
 * The update an undo writes: unpriced again, and marked so nothing prices it
 * on its own; battered gear forgets the price it kept for mending too.
 *
 * @param {object} [item]
 * @returns {object}
 */
function gbUndoUpdate(item = null) {
  return { "system.price.value": 0, "flags.grand-bazaar.appraised": { undone: true },
    ...(item?.flags?.["grand-bazaar"]?.battered ? { "flags.grand-bazaar.battered.priceGp": 0 } : {}) };
}

/** A price as it reads, with its coin: "300 gp", "1 sp", "5 cp", "12.5 cr". */
function gbAppraisalPriceText(gp) {
  const { value, denomination } = gbAppraisalPriceFields(gp);
  return `${gbGpText(value)} ${denomination === "gc" ? gbCoinWord() : denomination}`;
}

Object.assign(globalThis, { GB_APPRAISE_TYPES, GB_APPRAISAL_LOG_CAP });

(globalThis.GB_RAN ??= new Set()).add("scripts/appraise.js");
