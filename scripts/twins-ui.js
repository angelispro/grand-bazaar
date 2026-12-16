/**
 * grand-bazaar | twins-ui.js
 *
 * Reading a hundred and fifteen compendiums so a GM does not have to.
 *
 * Behind a button, never on render. Every other report in the merchants panel
 * reads documents already in memory and costs nothing; this one walks every
 * item pack's index and then loads the handful that match by name. On the world
 * it was written against that is a hundred and fifteen indexes, and doing it
 * every time the window repaints would make the window feel broken.
 */

/**
 * Every inert item in the world, with the shop holding it.
 *
 * @returns {Array<{actor: Actor, shopName: string, item: Item}>}
 */
function gbDeadStock() {
  const found = [];
  for (const shop of gbAllShops()) {
    const names = new Set(gbInertItems(shop.actor));
    if (!names.size) continue;
    for (const item of shop.actor.items) {
      if (names.has(item.name)) found.push({ actor: shop.actor, shopName: shop.name, item });
    }
  }
  return found;
}

/**
 * A plain record of what an item does, for the pure comparison.
 * @param {object} doc  an Item document or its source data
 * @param {string} [uuid]
 * @returns {object}
 */
function gbTwinRecord(doc, uuid = null) {
  const system = doc?.system ?? {};
  return {
    uuid: uuid ?? doc?.uuid ?? null,
    name: doc?.name ?? "",
    activities: system.activities?.size ?? Object.keys(system.activities ?? {}).length,
    effects: doc?.effects?.size ?? (doc?.effects ?? []).length,
    bonus: Number(system.magicalBonus ?? system.armor?.magicalBonus ?? 0)
  };
}

/**
 * Find a working version of every dead item, wherever it is installed.
 *
 * Names are matched through gbNormalizeName, the same way the importer matches
 * a pasted list, so "Spell Scroll 3rd Level" and "Spell Scroll, 3rd Level"
 * are the same item. They are the same item.
 *
 * @returns {Promise<{rows: object[], searched: number, dead: number}>}
 */
async function gbFindWorkingTwins() {
  const dead = gbDeadStock();
  if (!dead.length) return { rows: [], searched: 0, dead: 0 };

  // One entry per distinct name, so a ring stocked in four shops costs one
  // search rather than four.
  const wanted = new Map();
  for (const row of dead) wanted.set(gbNormalizeName(row.item.name), []);

  const packs = game.packs.filter(p => p.documentName === "Item");
  for (const pack of packs) {
    let index;
    try {
      index = await pack.getIndex();
    } catch (err) {
      // A pack that will not open is the GM's problem with that module, not a
      // reason to abandon the other hundred and fourteen.
      console.warn(`Angel's Emporium | could not read ${pack.collection}:`, err);
      continue;
    }
    for (const entry of index) {
      const key = gbNormalizeName(entry.name);
      if (wanted.has(key)) wanted.get(key).push({ pack, id: entry._id });
    }
  }

  // Only now are documents loaded, and only the ones that matched a name.
  const twins = new Map();
  for (const [key, found] of wanted) {
    const records = [];
    for (const { pack, id } of found) {
      try {
        const doc = await pack.getDocument(id);
        if (doc) records.push({ doc, record: gbTwinRecord(doc, doc.uuid), packName: pack.metadata.label });
      } catch (err) {
        console.warn(`Angel's Emporium | could not load ${pack.collection}.${id}:`, err);
      }
    }
    twins.set(key, records);
  }

  const rows = [];
  for (const row of dead) {
    const candidates = twins.get(gbNormalizeName(row.item.name)) ?? [];
    const best = gbBestTwin(gbTwinRecord(row.item, row.item.uuid), candidates.map(c => c.record));
    if (!best) continue;

    const source = candidates.find(c => c.record.uuid === best.uuid);
    rows.push({
      actor: row.actor, shopName: row.shopName, item: row.item,
      itemName: row.item.name, from: source?.packName ?? "",
      activities: best.activities, effects: best.effects, doc: source?.doc ?? null
    });
  }

  return { rows, searched: packs.length, dead: dead.length };
}

/**
 * The choices a GM has already made.
 * @returns {object}
 */
function gbAllPreferences() {
  const map = gbSetting("preferredSources", {});
  return map && typeof map === "object" ? map : {};
}

/**
 * @param {object} preferences
 * @returns {Promise<void>}
 */
async function gbSavePreferences(preferences) {
  await game.settings.set(GB_ID, "preferredSources", preferences ?? {});
}

/**
 * Forget every remembered choice.
 * @returns {Promise<number>} how many were dropped
 */
async function gbClearPreferences() {
  const count = Object.keys(gbAllPreferences()).length;
  if (count) await gbSavePreferences({});
  return count;
}

/**
 * Give those items their twin's mechanics, keeping everything else.
 *
 * Written through the same helpers a commission uses, so an item adopted here
 * ends up in exactly the state a grafted one does: activities replaced rather
 * than merged, effects created as documents, automation flags swapped in two
 * passes. Those were each a live bug once and are not worth having twice.
 *
 * @param {object[]} rows  as gbFindWorkingTwins returns them
 * @returns {Promise<number>} how many items changed
 */
async function gbAdoptTwins(rows) {
  let changed = 0;
  let preferences = gbAllPreferences();

  for (const row of rows ?? []) {
    const data = row.doc?.toObject?.();
    if (!data) continue;

    try {
      const update = gbTwinUpdate(row.item, data);
      update.system.activities = gbActivityReplacement(row.item, data.system?.activities);
      await row.item.update(update);

      await gbReplaceItemFlags(row.item, data.flags);
      await gbSetItemEffects(row.item, data.effects);

      // Remembered, not just applied. Without this the choice lasted exactly
      // until the next restock, which rebuilds a shelf from the catalogue and
      // put the dead copy straight back.
      preferences = gbRememberSource(preferences, row.itemName, row.doc.uuid);
      changed++;
    } catch (err) {
      console.error(`Angel's Emporium | ${row.itemName} could not adopt its twin:`, err);
    }
  }

  if (changed) {
    await gbSavePreferences(preferences);
    console.log(`Angel's Emporium | ${changed} item(s) adopted a working version`);
  }
  return changed;
}

(globalThis.GB_RAN ??= new Set()).add("scripts/twins-ui.js");
