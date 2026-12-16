/**
 * grand-bazaar | archive.js
 *
 * Keeping a shop.
 *
 * Generation is cheap and prep is not. A GM who builds a town on Sunday wants
 * it again on Wednesday, in this world and the next one, without rolling the
 * dice a second time and getting a different town. Saving to a compendium is
 * the only storage in Foundry that survives a world, so that is where they go.
 *
 * A saved shop is the whole actor: its stock, its purse, its keeper, its want
 * list and every flag the module set. Dragging it back out gives you the shop
 * you had, not a shop like it.
 */

/** Where saved shops live. One world compendium, made on demand. */
const GB_ARCHIVE_KEY = "grand-bazaar-shops";
const GB_ARCHIVE_LABEL = "Angel's Emporium Shops";

/**
 * The archive compendium, created the first time anything is saved.
 *
 * Deliberately not created at startup: a world that never saves a shop should
 * not grow an empty compendium it has to look at forever.
 *
 * @returns {Promise<CompendiumCollection|null>}
 */
async function gbShopArchive() {
  const existing = game.packs.get(`world.${GB_ARCHIVE_KEY}`);
  if (existing) return existing;

  try {
    return await CompendiumCollection.createCompendium({
      type: "Actor",
      label: GB_ARCHIVE_LABEL,
      name: GB_ARCHIVE_KEY,
      packageType: "world"
    });
  } catch (err) {
    console.error("Angel's Emporium | could not create the archive compendium:", err);
    gbError("Archive.CompendiumFailed", { label: GB_ARCHIVE_LABEL });
    return null;
  }
}

/**
 * Save shops to the archive.
 *
 * A shop already in there under the same name is replaced rather than joined by
 * a twin: a GM saving the same shop after a restock means "this version now",
 * and a compendium with four Iron Hearths in it is a compendium nobody opens.
 *
 * @param {Actor[]} actors
 * @param {object} [options]
 * @param {string} [options.folder]  a folder name inside the compendium
 * @returns {Promise<{saved: number, replaced: number, pack: string}|null>}
 */
async function gbArchiveShops(actors, { folder = null } = {}) {
  const list = (Array.isArray(actors) ? actors : [actors]).filter(a => a instanceof Actor);
  if (!list.length) return null;

  const pack = await gbShopArchive();
  if (!pack) return null;

  const wasLocked = pack.locked;
  if (wasLocked) await pack.configure({ locked: false });

  try {
    const index = await pack.getIndex();
    const folderId = folder ? await gbArchiveFolder(pack, folder) : null;

    let saved = 0;
    let replaced = 0;

    for (const actor of list) {
      const clash = index.find(entry => entry.name === actor.name);
      if (clash) {
        const existing = await pack.getDocument(clash._id);
        await existing?.delete();
        replaced++;
      }

      const data = actor.toObject();
      // The id is dropped so the compendium assigns its own; keeping it makes a
      // re-import collide with the world actor it came from.
      delete data._id;
      if (folderId) data.folder = folderId;

      await Actor.implementation.create(data, { pack: pack.collection });
      saved++;
    }

    return { saved, replaced, pack: pack.collection };
  } finally {
    // Left exactly as it was found. A GM who locked their compendium meant it.
    if (wasLocked) await pack.configure({ locked: true });
  }
}

/**
 * Find or make a folder inside the archive, so a whole settlement stays together.
 *
 * @param {CompendiumCollection} pack
 * @param {string} name
 * @returns {Promise<string|null>} the folder id
 */
async function gbArchiveFolder(pack, name) {
  const existing = pack.folders?.find(f => f.name === name);
  if (existing) return existing.id;

  try {
    const folder = await Folder.implementation.create(
      { name, type: "Actor", folder: null }, { pack: pack.collection });
    return folder?.id ?? null;
  } catch (err) {
    // A missing folder is cosmetic; losing the save over it would not be.
    console.warn("Angel's Emporium | could not create the archive folder:", err);
    return null;
  }
}

/**
 * Save one shop and say so.
 * @param {Actor} actor
 * @returns {Promise<void>}
 */
async function gbArchiveOne(actor) {
  const result = await gbArchiveShops([actor]);
  if (!result) return;

  gbInfo(result.replaced ? "Archive.Updated" : "Archive.Saved",
         // The compendium's own name: one made before 0.158.0 is still "Grand Bazaar Shops".
         { actor: actor.name, label: game.packs?.get?.(`world.${GB_ARCHIVE_KEY}`)?.metadata?.label ?? GB_ARCHIVE_LABEL });
}

/** Is this something worth offering to save? */
function gbIsArchivable(actor) {
  return !!foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`);
}

Object.assign(globalThis, { GB_ARCHIVE_KEY, GB_ARCHIVE_LABEL });

(globalThis.GB_RAN ??= new Set()).add("scripts/archive.js");
