/**
 * grand-bazaar | services.js
 *
 * Things a shop does rather than sells.
 *
 * A temple that will cast Lesser Restoration, an inn with a bed, a scribe who
 * will copy a spell into your book. None of it exists in any compendium because
 * none of it is an object, so the module supplies it the same way it supplies
 * carts: as ordinary item documents, flagged for Item Piles as services.
 *
 * A service is infinite and stays on the merchant when bought. Item Piles knows
 * how to do that through flags.item-piles.item, which is why these are items at
 * all rather than a parallel mechanism.
 *
 * Prices follow the published guidance where there is any: spellcasting by spell
 * level, lodging by lifestyle. Everything else is priced to sit beside those.
 *
 * Pure data. No Foundry globals, at load time or call time.
 */

const GB_SERVICE_PREFIX = "grand-bazaar.service.";

/**
 * @param {object} args
 * @returns {object} an item document, flagged as a service
 */
function gbServiceItem({ id, name, priceGp, description, img }) {
  return gbSuppliedItem({
    uuid: `${GB_SERVICE_PREFIX}${id}`, name, type: "loot", img: img ?? "icons/sundries/scrolls/scroll-writing-tan.webp",
    priceGp, description, system: { type: { value: "", baseItem: "" }, identifier: id },
    flags: {
      "grand-bazaar": { supplied: true, service: true },
      // What makes Item Piles treat it as a service rather than stock: never
      // runs out, never leaves the shop, and sits in its own category.
      "item-piles": {
        item: {
          isService: true,
          infiniteQuantity: true,
          keepOnMerchant: true,
          customCategory: "Services"
        }
      }
    }
  });
}

/**
 * The library. Themes name the ones they offer, so a custom theme can too.
 */
const GB_SERVICES = [
  // ── temple ────────────────────────────────────────────────────────────────
  gbServiceItem({ id: "cure-wounds", name: "Cure Wounds", priceGp: 10,
    description: "A cleric lays hands on you and closes what is open.",
    img: "icons/magic/life/heart-cross-strong-green.webp" }),
  gbServiceItem({ id: "lesser-restoration", name: "Lesser Restoration", priceGp: 40,
    description: "One disease or condition lifted: blinded, deafened, paralysed or poisoned.",
    img: "icons/magic/life/cross-area-circle-green-white.webp" }),
  gbServiceItem({ id: "remove-curse", name: "Remove Curse", priceGp: 90,
    description: "One curse broken. What is cursed is not always what you brought in.",
    img: "icons/magic/unholy/hand-marked-pink.webp" }),
  gbServiceItem({ id: "raise-dead", name: "Raise Dead", priceGp: 1250,
    description: "The diamond is included in the price. The conversation beforehand is not.",
    img: "icons/magic/life/heart-cross-strong-blue.webp" }),
  gbServiceItem({ id: "blessing", name: "A Blessing", priceGp: 25,
    description: "Words said over you before the road. Whether they help is between you and the god.",
    img: "icons/magic/holy/prayer-hands-glowing-yellow.webp" }),

  // ── tavern and inn ────────────────────────────────────────────────────────
  gbServiceItem({ id: "lodging-modest", name: "A Bed (modest)", priceGp: 1,
    description: "A night indoors, a straw mattress, and nobody going through your pack.",
    img: "icons/environment/settlement/bedroll.webp" }),
  gbServiceItem({ id: "lodging-comfortable", name: "A Room (comfortable)", priceGp: 2,
    description: "A room of your own, a door that latches, and hot water in the morning.",
    img: "icons/environment/settlement/house-two-stories.webp" }),
  gbServiceItem({ id: "hot-meal", name: "A Hot Meal", priceGp: 0.3,
    description: "Stew, bread, and whatever the cook is not admitting to.",
    img: "icons/consumables/food/bowl-stew-blue.webp" }),

  // ── stable ────────────────────────────────────────────────────────────────
  gbServiceItem({ id: "stabling", name: "Stabling, per night", priceGp: 0.5,
    description: "Your animal fed, watered and still there in the morning.",
    img: "icons/environment/settlement/stable.webp" }),
  gbServiceItem({ id: "cart-hire", name: "Cart and Driver, per day", priceGp: 2,
    description: "Someone else's cart, someone else's problem, as far as the next town.",
    img: "icons/environment/settlement/wagon-black.webp" }),

  // ── scribe ────────────────────────────────────────────────────────────────
  gbServiceItem({ id: "copy-spell", name: "Copy a Spell (per level)", priceGp: 50,
    description: "Your book, their ink, their hand. Priced per level of the spell copied.",
    img: "icons/sundries/books/book-open-purple.webp" }),
  gbServiceItem({ id: "translation", name: "Translation", priceGp: 25,
    description: "A document rendered into a language you read. Accuracy not guaranteed if it is old.",
    img: "icons/sundries/scrolls/scroll-writing-tan.webp" }),

  // ── alchemist and magic shop ──────────────────────────────────────────────
  gbServiceItem({ id: "identify", name: "Identify", priceGp: 20,
    description: "What it is, what it does, and whether it wants anything from you.",
    img: "icons/magic/perception/eye-ringed-glow-angry-small-teal.webp" }),
  gbServiceItem({ id: "appraisal", name: "Appraisal", priceGp: 5,
    description: "An honest valuation, or at least a confident one.",
    img: "icons/commodities/gems/gem-faceted-round-white.webp" }),

  // ── smith ─────────────────────────────────────────────────────────────────
  gbServiceItem({ id: "repair", name: "Repairs", priceGp: 10,
    description: "Dents beaten out, straps replaced, an edge put back on.",
    img: "icons/tools/smithing/anvil.webp" }),
  gbServiceItem({ id: "reforge", name: "Reforging", priceGp: 100,
    description: "A broken blade made whole. It will not be quite the same blade.",
    img: "icons/tools/smithing/hammer-sledge-steel-grey.webp" })
];

/** Which services each shipped theme offers. Custom themes can list their own. */
const GB_THEME_SERVICES = {
  temple: ["cure-wounds", "lesser-restoration", "remove-curse", "raise-dead", "blessing"],
  tavern: ["lodging-modest", "lodging-comfortable", "hot-meal", "stabling"],
  stable: ["stabling", "cart-hire"],
  scribe: ["copy-spell", "translation"],
  alchemist: ["identify"],
  "magic-shop": ["identify", "appraisal"],
  jeweler: ["appraisal"],
  blacksmith: ["repair", "reforge"],
  armorer: ["repair"],
  herbalist: ["cure-wounds"],
  "necromancers-curio": ["identify", "remove-curse"]
};

/**
 * The services a theme offers, resolved to item data.
 *
 * A theme's own `services` list wins when it has one, so a custom theme (or a
 * setting pack overlay) can decide for itself.
 *
 * @param {object} theme
 * @returns {object[]}
 */
function gbServicesForTheme(theme) {
  if (!theme) return [];
  const ids = Array.isArray(theme.services)
    ? theme.services
    : (GB_THEME_SERVICES[theme.id] ?? []);
  return ids.map(id => GB_SERVICES.find(s => s.uuid === `${GB_SERVICE_PREFIX}${id}`)).filter(Boolean);
}

/** Whether a uuid names a service this module supplies. */
function gbIsServiceItem(uuid) {
  return String(uuid ?? "").startsWith(GB_SERVICE_PREFIX);
}

/** Look one up by uuid. */
function gbServiceItemByUuid(uuid) {
  return GB_SERVICES.find(s => s.uuid === uuid) ?? null;
}

/**
 * Whether a document already on a shelf is a service rather than goods.
 *
 * The uuid check above cannot answer this: once a service is stocked it is an
 * ordinary embedded item with an id of its own, and the synthetic uuid it was
 * built from is gone. The flags are what survive, so the flags are what this
 * reads. Either one is enough: ours says what the module made it, Item Piles'
 * says how the sheet treats it, and a GM who has flagged their own item as a
 * service on a shop of their own means it.
 *
 * Found live: the steal picker filtered on price alone, so "Reforging, 100 gp,
 * 0 lb" and "Repairs, 10 gp, 0 lb" sat on the list of things to pocket.
 *
 * @param {object} item  an item document or its source data
 * @returns {boolean}
 */
function gbIsServiceStock(item) {
  const flags = item?.flags ?? {};
  return !!(flags["grand-bazaar"]?.service || flags["item-piles"]?.item?.isService);
}

Object.assign(globalThis, { GB_SERVICE_PREFIX, GB_SERVICES, GB_THEME_SERVICES });

(globalThis.GB_RAN ??= new Set()).add("scripts/services.js");
