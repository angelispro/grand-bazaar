/**
 * grand-bazaar | art.js
 *
 * Which picture a shop wears.
 *
 * Pure core. Every shop had exactly one picture per theme, which meant a region
 * of 23 shops wore 10 faces and six taverns were the same inn. This adds two
 * things above that: a picture the GM chose for one shop, and a folder of their
 * own art the generator draws from.
 *
 * The precedence is the whole design: chosen beats folder beats theme. A GM who
 * points one shop at one file has said something specific, and nothing the
 * generator does later may overrule it.
 */

/** Where a GM's own merchant art lives, under the Foundry data directory. */
const GB_ART_ROOT = "grand-bazaar-art";

/** What counts as a picture. Foundry serves all of these as an actor image. */
const GB_ART_EXTENSIONS = Object.freeze(["webp", "png", "jpg", "jpeg", "gif", "svg", "avif"]);

/** The fallback when there is no theme and no art at all. */
const GB_ART_FALLBACK = Object.freeze({
  container: "icons/containers/chest/chest-worn-oak-tan.webp",
  pile: "icons/containers/bags/sack-simple-leather-brown.webp",
  // A journal pile. It fell through to the market stall before this was here.
  loot: "icons/containers/bags/sack-simple-leather-brown.webp",
  merchant: "icons/environment/settlement/market-stall.webp"
});

/**
 * One path segment, safe to put in a filesystem path.
 *
 * A custom theme's id is typed by a GM, and a world id, while Foundry's own,
 * still reaches a directory listing. Without this an id containing "../" would
 * point the scan at an arbitrary part of the data tree.
 *
 * @param {string} value
 * @returns {string}
 */
function gbArtSegment(value) {
  return String(value ?? "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The folder one theme's art lives in, for one world.
 *
 * With a world named, the world's own folder. Without one, the shared library
 * that every world sees, which is where all art lived before this and where it
 * stays unless a GM moves it.
 *
 * @param {string} themeId
 * @param {string} [worldId]
 * @returns {string} "" when there is no theme to draw for
 */
function gbArtFolder(themeId, worldId = "") {
  const theme = gbArtSegment(themeId);
  if (!theme) return "";

  const world = gbArtSegment(worldId);
  return world ? `${GB_ART_ROOT}/${world}/${theme}` : `${GB_ART_ROOT}/${theme}`;
}

/**
 * Every folder to look in for a theme's art, in the order they win.
 *
 * A shared library plus per-campaign overrides, rather than one or the other.
 * Art used to live in one place shared by every world on the server, so a GM
 * running two campaigns found one campaign's pictures in the other's shops. Making
 * it per-world alone would have silently emptied every existing art folder, so
 * the world's own comes first and the shared library still answers.
 *
 * @param {string} themeId
 * @param {string} [worldId]
 * @returns {string[]}
 */
function gbArtFolders(themeId, worldId = "") {
  const own = gbArtFolder(themeId, worldId);
  const shared = gbArtFolder(themeId);
  if (!shared) return [];

  return own && own !== shared ? [own, shared] : [shared];
}

/**
 * Whether a path names a picture this can use.
 * @param {string} path
 * @returns {boolean}
 */
function gbIsArtFile(path) {
  const match = /\.([a-zA-Z0-9]+)$/.exec(String(path ?? ""));
  return !!match && GB_ART_EXTENSIONS.includes(match[1].toLowerCase());
}

/**
 * One picture from a pool, the same one every time for the same shop.
 *
 * Sorted first, because a directory listing has no ordering contract: the same
 * seed against the same folder must give the same file on every machine, or a
 * rebuild stops reproducing the world it built last time.
 *
 * `taken` is what makes a town look like a town. Six independent draws from six
 * files give about four distinct pictures, not six -- that is the birthday
 * problem, not a weak generator -- and measured on six taverns of one campaign it
 * gave three. So a shop built alongside others prefers a picture none of them
 * took, exactly as keeper names already work. Built alone, with no set passed,
 * a shop still draws by its own seed and keeps that picture forever.
 *
 * @param {string[]} pool
 * @param {string} seed
 * @param {Set<string>} [taken]  pictures already used by this settlement
 * @returns {string} "" when the pool is empty
 */
function gbPickArt(pool, seed, taken = null) {
  const files = [...(pool ?? [])].filter(Boolean).sort();
  if (!files.length) return "";

  // Once every picture is spoken for, sharing is the only option left, so fall
  // back to the whole pool rather than returning nothing.
  const free = taken ? files.filter(f => !taken.has(f)) : files;
  const from = free.length ? free : files;

  return from[gbMakeRng(`art:${seed}`).int(0, from.length - 1)];
}

/**
 * The picture a shop should wear.
 *
 * @param {object} args
 * @param {string} [args.chosen]   a path the GM set for this shop
 * @param {string[]} [args.pool]   their art folder for this theme
 * @param {object} [args.theme]
 * @param {string} [args.seed]
 * @param {string} [args.pileKind]
 * @param {Set<string>} [args.taken]  pictures this settlement has already used
 * @returns {string} never empty, because Foundry draws a broken image for ""
 */
function gbResolveShopImage({ chosen, pool, theme, seed, pileKind = "merchant", taken = null } = {}) {
  const picked = String(chosen ?? "").trim();
  if (picked) return picked;

  const fromFolder = gbPickArt(pool, seed ?? "", taken);
  if (fromFolder) return fromFolder;

  return theme?.img || GB_ART_FALLBACK[pileKind] || GB_ART_FALLBACK.merchant;
}

/**
 * How many shops each trade has, whether or not their art was chosen by hand.
 *
 * For the art panel to say "Tavern: 6 pictures, 6 shops" and so answer the
 * question a GM actually has, which is why nothing changed.
 *
 * @param {Array<{themeId: string}>} shops
 * @returns {Object<string, number>}
 */
function gbShopsByTheme(shops) {
  const counts = {};
  for (const shop of shops ?? []) {
    const id = String(shop?.themeId ?? "");
    if (id) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/**
 * Which existing shops should get which picture.
 *
 * The art folder only ever reached shops built after the files went in, because
 * a restock carries the stored picture across and never resolves a new one. So
 * a world with shops already in it got nothing from the feature at all, which
 * is the case that matters most: a GM adds art because they already have a
 * world, not before they have one.
 *
 * Two rules. A shop whose picture the GM chose is never touched, because that
 * choice is the one thing in the module they made by hand. And the whole pass
 * shares a taken set, so a town does not come out of a bulk re-art with the
 * same signboard twice.
 *
 * Returns only changes, so running it twice is a no-op the second time.
 *
 * @param {Array<{name: string, themeId: string, chosen: string}>} shops
 * @param {Object<string, string[]>} poolsByTheme
 * @returns {Array<{name: string, themeId: string, img: string}>}
 */
function gbReartPlan(shops, poolsByTheme) {
  const taken = new Set();
  const plan = [];

  // The shop's own name seeds the pick, exactly as it does at creation, so a
  // bulk pass and a fresh build agree about which inn is which.
  for (const shop of shops ?? []) {
    if (String(shop?.chosen ?? "").trim()) {
      // Already spoken for, and it still occupies that picture for the others.
      taken.add(String(shop.chosen).trim());
      continue;
    }

    const pool = poolsByTheme?.[shop?.themeId] ?? [];
    const img = gbPickArt(pool, shop?.name ?? "", taken);
    if (!img) continue;

    taken.add(img);
    plan.push({ name: shop.name, themeId: shop.themeId, img });
  }

  return plan;
}

/**
 * A place's own picture, as the header of its index journal.
 *
 * Escaped, because this path is typed by a GM into a form field and lands
 * inside an HTML attribute in a journal page every player can open.
 *
 * @param {string} [img]
 * @returns {string} HTML, or "" when there is no picture
 */
function gbPlaceArtHtml(img) {
  const src = String(img ?? "").trim();
  if (!src) return "";

  return `<figure class="gb-place-art"><img src="${gbEscapeHtml(src)}" alt=""></figure>`;
}

Object.assign(globalThis, { GB_ART_ROOT, GB_ART_EXTENSIONS, GB_ART_FALLBACK });

(globalThis.GB_RAN ??= new Set()).add("scripts/art.js");
