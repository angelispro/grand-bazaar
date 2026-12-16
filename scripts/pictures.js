/**
 * grand-bazaar | pictures.js
 *
 * The strip of pictures a GM picks from when making a shop.
 *
 * Three sources, in order of how specific they are to this shop: the trade's
 * own sign, a few alternates that ship with every Foundry install, and whatever
 * the GM has put in their art folder for that trade. One click, and they can
 * see what they are choosing.
 *
 * The alternates exist so the feature does something in a world with no art
 * folder, which is every world on the day it is installed. They are Foundry's
 * own icons, so there is nothing to download and no licence to think about.
 *
 * EVERY PATH HERE WAS CHECKED against the files Foundry actually ships, and
 * there is a test that re-checks them. A curated list of paths is exactly the
 * kind of data that rots silently: a typo renders a broken image box in the
 * create form and nothing else would notice.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** A handful of alternates per trade. Verified paths only. */
const GB_THEME_ALTERNATES = Object.freeze({
  blacksmith: ["icons/tools/smithing/anvil.webp",
               "icons/tools/smithing/crucible.webp",
               "icons/environment/settlement/house-poles.webp"],
  armorer: ["icons/environment/settlement/blacksmith.webp",
            "icons/tools/smithing/anvil.webp",
            "icons/environment/settlement/house-two-stories.webp"],
  "general-store": ["icons/environment/settlement/wood-stall.webp",
                    "icons/environment/settlement/warehouse-crates.webp",
                    "icons/environment/settlement/pottery-shop-shed-red.webp"],
  alchemist: ["icons/consumables/potions/bottle-bulb-corked-green.webp",
              "icons/consumables/potions/bottle-bulb-corked-purple.webp",
              "icons/environment/settlement/hut.webp"],
  herbalist: ["icons/environment/settlement/house-woods.webp",
              "icons/environment/settlement/hut.webp",
              "icons/consumables/potions/bottle-bulb-corked-green.webp"],
  temple: ["icons/environment/settlement/temple-night.webp",
           "icons/magic/symbols/cross-circle-blue.webp",
           "icons/environment/settlement/house-manor.webp"],
  "magic-shop": ["icons/environment/settlement/tower-stone-blue.webp",
                 "icons/magic/symbols/circle-ouroboros.webp",
                 "icons/environment/settlement/watchtower-moonlit-blue.webp"],
  scribe: ["icons/sundries/books/book-backed-blue-gold.webp",
           "icons/sundries/books/book-backed-silver-gold.webp",
           "icons/environment/settlement/house-city.webp"],
  tavern: ["icons/environment/settlement/tavern-tan.webp",
           "icons/environment/settlement/winemaker-still-vintner.webp",
           "icons/environment/settlement/house-two-stories.webp"],
  stable: ["icons/environment/settlement/stable.webp",
           "icons/environment/settlement/stables-logo.webp",
           "icons/environment/settlement/warehouse-barn-crates.webp"],
  jeweler: ["icons/commodities/gems/gem-cluster-blue-white.webp",
            "icons/commodities/gems/gem-cluster-purple.webp",
            "icons/environment/settlement/house-city.webp"],
  "traveling-peddler": ["icons/environment/settlement/wagon-black.webp",
                        "icons/environment/settlement/tent.webp",
                        "icons/environment/settlement/tent-flag.webp"],
  "exotic-bazaar": ["icons/environment/settlement/tent-flag.webp",
                    "icons/environment/settlement/market-stall.webp",
                    "icons/commodities/gems/gem-amber-insect-orange.webp"],
  // Not sewer-entrance: that is this trade's own sign, and listing it here
  // offered the same picture twice and left the strip one tile short.
  "black-market": ["icons/environment/settlement/house-construction.webp",
                   "icons/environment/settlement/warehouse-crates.webp",
                   "icons/environment/settlement/abandoned-pier.webp"],
  fence: ["icons/environment/settlement/warehouse-crates.webp",
          "icons/environment/settlement/sewer-entrance.webp",
          "icons/environment/settlement/house-construction.webp"],
  "necromancers-curio": ["icons/environment/settlement/graveyard-tombstone-night.webp",
                         "icons/environment/settlement/hut.webp",
                         "icons/magic/symbols/circle-ouroboros.webp"]
});

/** When there is no theme at all. */
const GB_PICTURE_FALLBACKS = Object.freeze([
  "icons/environment/settlement/market-stall.webp",
  "icons/environment/settlement/wood-stall.webp",
  "icons/environment/settlement/house-two-stories.webp",
  "icons/environment/settlement/tent.webp"
]);

/**
 * The alternates offered for a trade.
 * @param {string} themeId
 * @returns {string[]}
 */
function gbThemeAlternates(themeId) {
  return [...(GB_THEME_ALTERNATES[themeId] ?? GB_PICTURE_FALLBACKS)];
}

/**
 * A picture's name, for the people who cannot see it.
 *
 * The strip is a row of buttons whose only content is an image, and the image
 * carried alt="". A button with no text and no alt has no accessible name at
 * all: a screen reader announces every tile as "button". The file name is not
 * elegant, but it is what distinguishes one sign from another, and it is
 * already what a GM browsing the folder reads.
 *
 * @param {string} path
 * @returns {string}
 */
function gbPictureName(path) {
  const file = String(path ?? "").split("/").pop() ?? "";
  const bare = file.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();
  if (!bare) return "";
  return bare[0].toUpperCase() + bare.slice(1);
}

/**
 * The strip: every picture this shop could wear, in the order to show them.
 *
 * A picture the GM browsed to from somewhere else is included even though it
 * belongs to no list, because dropping it would silently unpick their choice.
 *
 * @param {object} args
 * @param {object} [args.theme]
 * @param {string[]} [args.folder]  their art folder for this trade
 * @param {string} [args.chosen]
 * @returns {Array<{path: string, name: string, selected: boolean, own: boolean}>}
 */
function gbPictureChoices({ theme, folder = [], chosen = "" } = {}) {
  const picked = String(chosen ?? "").trim();
  const own = new Set((folder ?? []).filter(Boolean));

  const ordered = [
    ...(theme?.img ? [theme.img] : []),
    ...gbThemeAlternates(theme?.id),
    ...own
  ];

  // A hand-picked file belongs to no list, and must not be dropped.
  if (picked && !ordered.includes(picked)) ordered.push(picked);

  const seen = new Set();
  const choices = [];
  for (const path of ordered) {
    if (!path || seen.has(path)) continue;
    seen.add(path);
    choices.push({
      path,
      name: gbPictureName(path),
      selected: path === picked,
      own: own.has(path) || (!!picked && path === picked && !own.size && path !== theme?.img)
    });
  }

  // Nothing chosen means the trade's own sign, which is what the generator
  // would have used anyway.
  if (!choices.some(c => c.selected) && choices.length) choices[0].selected = true;

  return choices;
}

Object.assign(globalThis, { GB_THEME_ALTERNATES, GB_PICTURE_FALLBACKS });

(globalThis.GB_RAN ??= new Set()).add("scripts/pictures.js");
