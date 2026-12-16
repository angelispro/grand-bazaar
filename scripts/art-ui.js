/**
 * grand-bazaar | art-ui.js
 *
 * The impure half of merchant art: reading the GM's folder, writing a picture
 * onto an actor, and the control that lets them change one later.
 *
 * The choosing logic lives in art.js and is tested there. This file does the
 * three things that need Foundry: browse a directory, update a document, and
 * hang a button on a sheet.
 */

/**
 * What is in a theme's art folder.
 *
 * Cached per theme for the session. A browse is a round trip to the server, and
 * building a region asks for the same folder up to eight times in a row; on a
 * hosted game that is eight requests to list the same unchanged directory.
 * gbRescanArt clears it for a GM who has just added files.
 *
 * A missing folder is the normal case, not an error: most worlds will never
 * make one. It caches the empty result so the miss costs one request, not one
 * per shop.
 */
const GB_ART_CACHE = new Map();

/**
 * The pictures a GM has put in this theme's folder.
 *
 * @param {string} themeId
 * @returns {Promise<string[]>} empty when there is no folder, which is normal
 */
async function gbArtPool(themeId) {
  const folders = gbArtFolders(themeId, gbWorldId());
  if (!folders.length) return [];

  const key = folders.join("|");
  if (GB_ART_CACHE.has(key)) return GB_ART_CACHE.get(key);

  // Both are read: this world's own art first, then the shared library every
  // world sees. A GM who has built up a library keeps it in every campaign,
  // and can still put one campaign's pictures somewhere only it looks.
  const files = [];
  for (const folder of folders) {
    for (const file of await gbBrowseArt(folder)) {
      if (!files.includes(file)) files.push(file);
    }
  }

  GB_ART_CACHE.set(key, files);
  return files;
}

/**
 * The image files in one folder, or none when it does not exist.
 * @param {string} folder
 * @returns {Promise<string[]>}
 */
async function gbBrowseArt(folder) {
  try {
    // v13 moved FilePicker under foundry.applications.apps; the old global is
    // still there but deprecated and due to be removed.
    const picker = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
    const result = await picker.browse("data", folder);
    return (result?.files ?? []).filter(gbIsArtFile);
  } catch {
    // The folder does not exist, which is what "browse" throws for. Not worth
    // a warning: a world with no art folder of its own is the normal state.
    return [];
  }
}

/**
 * This world's id, as a path segment.
 *
 * Its own function so the pure core never reaches for a Foundry global and the
 * tests can exercise the pathing without one.
 *
 * @returns {string}
 */
function gbWorldId() {
  return String(game?.world?.id ?? "");
}

/**
 * Forget what was in the art folders, so the next shop sees new files.
 * @returns {number} how many folders were being remembered
 */
function gbRescanArt() {
  const n = GB_ART_CACHE.size;
  GB_ART_CACHE.clear();
  return n;
}

/**
 * The picture a shop about to be built should wear.
 *
 * @param {object} args
 * @returns {Promise<string>}
 */
async function gbShopImage({ chosen = "", theme = null, themeId = null, seed = "", pileKind = "merchant", taken = null } = {}) {
  const id = themeId ?? theme?.id ?? "";

  // Skip the browse entirely when the GM has already named a file. Building a
  // region would otherwise hit the server once per shop for a pool it is not
  // going to use.
  if (String(chosen ?? "").trim()) {
    return gbResolveShopImage({ chosen, pool: [], theme, seed, pileKind });
  }

  const picked = gbResolveShopImage({ chosen, pool: await gbArtPool(id), theme, seed, pileKind, taken });
  // Only art actually drawn from the folder is claimed. A theme's own icon is
  // shared by design, so recording it would make the second shop of a trade
  // think the pool was exhausted.
  if (taken && picked.startsWith(GB_ART_ROOT)) taken.add(picked);
  return picked;
}

/**
 * Put a picture on a shop: the portrait and the token both.
 *
 * A merchant dropped on a map should wear the same face it wears in the
 * sidebar, so this writes the prototype token too. Tokens already placed keep
 * their own texture, which is Foundry's rule for every actor, not ours.
 *
 * @param {Actor} actor
 * @param {string} path
 * @returns {Promise<boolean>}
 */
async function gbApplyShopImage(actor, path) {
  const img = String(path ?? "").trim();
  if (!actor || !img) return false;

  try {
    await actor.update({
      img,
      "prototypeToken.texture.src": img,
      [`flags.${GB_ID}.shop.img`]: img
    });
    return true;
  } catch (err) {
    console.error("Angel's Emporium | could not set the shop picture:", err);
    gbWarn("Art.Failed", { shop: actor.name });
    return false;
  }
}

/**
 * Ask for a file, starting wherever this shop's art would live.
 *
 * @param {Actor} actor
 * @returns {Promise<void>}
 */
async function gbPickShopImage(actor) {
  const shop = gbShopData(actor);
  const folder = gbArtFolder(shop?.themeId ?? "", gbWorldId());
  const picker = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;

  // Open where the GM's own files are. A shop that already has a chosen
  // picture opens beside it; otherwise this lands in the theme's art folder,
  // which is what makes a batch of Midjourney art usable, because the same
  // dialog uploads as well as browses.
  const current = shop?.img || (folder ? `${folder}/` : actor.img);

  new picker({
    type: "image",
    current,
    displayMode: "tiles",
    callback: async (path) => {
      if (await gbApplyShopImage(actor, path)) gbInfo("Art.Set", { shop: actor.name });
    }
  }).render(true);
}

/**
 * "Change picture" on a shop that already exists: on its sheet, on its shop
 * window and on any other window that carries it, for a GM. Drawn by main.js
 * with everything else the module offers there; see gbSheetMenu.
 */
function gbRegisterArtControl() {
  gbAddSheetActions(({ kind, doc }) => {
    if (!["actor", "merchant", "pile"].includes(kind) || !game.user?.isGM || !gbShopData(doc)) return [];
    return [{ key: "picture", label: "GRAND-BAZAAR.Art.Change", icon: "fas fa-image",
              group: "shop", hint: "GRAND-BAZAAR.Panel.Hint.Picture",
              onClick: () => gbPickShopImage(doc) }];
  });
}

(globalThis.GB_RAN ??= new Set()).add("scripts/art-ui.js");
