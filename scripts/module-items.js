/**
 * grand-bazaar | module-items.js
 *
 * Items the module supplies itself, because no installed compendium has them.
 *
 * Land vehicles are not SRD content. Verified across all 49 Item compendiums in
 * a live world (SRD 2014, SRD 2024, and every Chris's Premades pack): there is
 * no Cart, no Wagon, no Chariot anywhere. Yet dnd5e models them properly, with a
 * `vehicle` value in CONFIG.DND5E.equipmentTypes, so a Stable that cannot stock
 * a cart is a gap in the data rather than in the system.
 *
 * These are ordinary equipment documents built from the standard equipment
 * table. They are appended to the catalogue like any other entry and are subject
 * to the same theme filtering, rarity gate and price ceiling, so a hamlet still
 * cannot stock a 250 gp chariot.
 *
 * Pure data. No Foundry globals, at load time or call time.
 */

/** Synthetic uuid prefix. The catalogue and the adapter both key off this. */
const GB_ITEM_PREFIX = "grand-bazaar.item.";

/**
 * An item the module supplies, in the shape dnd5e 5.x expects: what every one
 * of them shares (the vehicles, gems, drinks and services), with each kind's
 * own fields laid over it. Modelled on real compendium items rather than
 * invented, so the schema cannot drift.
 *
 * @param {object} args
 * @returns {object} item data
 */
function gbSuppliedItem({ uuid, name, type, img, priceGp, weightLb = 0, description, system = {},
  flags = { "grand-bazaar": { supplied: true } } }) {
  return {
    uuid, name, type, img,
    system: {
      description: { value: `<p>${description}</p>`, chat: "" },
      // Gold, as these are built when the script loads, before any setting can
      // be read; stocking writes each shelf price in the world's coin (0.137.0).
      price: { value: priceGp, denomination: "gp" },
      quantity: 1,
      weight: { value: weightLb, units: "lb" },
      rarity: "",
      identified: true,
      container: null,
      properties: [],
      ...system
    },
    effects: [],
    ownership: { default: 0 },
    flags
  };
}

/**
 * Build a mundane vehicle item.
 *
 * @param {object} args
 * @returns {object} item data
 */
function gbVehicleItem({ id, name, priceGp, weightLb, img, description }) {
  return gbSuppliedItem({ uuid: `${GB_ITEM_PREFIX}${id}`, name, type: "equipment", img, priceGp, weightLb, description,
    system: { attunement: "", attuned: false, equipped: false, type: { value: "vehicle", baseItem: "" }, proficient: null,
      identifier: id, activities: {}, uses: { max: "", spent: 0, recovery: [] } } });
}

/**
 * A gemstone, in the shape dnd5e 5.x expects for loot of the `gem` subtype.
 *
 * Same gap as the vehicles, verified the same way: `dnd5e.tradegoods` carries
 * metals, cloth, spices and livestock and not one gemstone, so a Jeweler had no
 * raw stock to sell and filled its counter with rings and amulets instead.
 * Values are the standard gemstone table, which is what a spell's components
 * line is written against.
 *
 * @param {object} args
 * @returns {object} item data
 */
function gbGemItem({ id, name, priceGp, img, description }) {
  // dnd5e's own loot subtype. A gem is not treasure and not a material.
  return gbSuppliedItem({ uuid: `${GB_ITEM_PREFIX}${id}`, name, type: "loot", img, priceGp, description,
    system: { type: { value: "gem", subtype: "" }, identifier: id } });
}

/**
 * The gemstones a jeweler keeps, across every price band.
 *
 * A hamlet's counter caps at 250 gp and a city's at 12,000, so a single band
 * would leave one of them empty. The reagents spells name by name are here
 * because a player asks for those at the counter: a pearl for identify, black
 * onyx for animate dead, diamonds for revivify and raise dead.
 */
const GB_GEMS = [
  gbGemItem({ id: "gem-turquoise", name: "Turquoise", priceGp: 10,
    img: "icons/commodities/gems/pearl-turquoise.webp",
    description: "An opaque light blue-green stone, cut smooth rather than faceted." }),
  gbGemItem({ id: "gem-obsidian", name: "Obsidian", priceGp: 10,
    img: "icons/commodities/gems/gem-rough-navette-blue.webp",
    description: "Black volcanic glass. Holds an edge, which is why it is as often a blade as an ornament." }),
  gbGemItem({ id: "gem-malachite", name: "Malachite", priceGp: 10,
    img: "icons/commodities/gems/gem-rough-cushion-green.webp",
    description: "Banded green stone, soft enough to carve and common enough to be affordable." }),
  gbGemItem({ id: "gem-onyx", name: "Black Onyx", priceGp: 50,
    img: "icons/commodities/gems/pearl-black.webp",
    description: "A polished black stone. Animate dead consumes one of these for every corpse it raises." }),
  gbGemItem({ id: "gem-moonstone", name: "Moonstone", priceGp: 50,
    img: "icons/commodities/gems/gem-rough-round-white.webp",
    description: "A translucent white stone with a blue sheen that moves as you turn it." }),
  gbGemItem({ id: "gem-quartz", name: "Smoky Quartz", priceGp: 50,
    img: "icons/commodities/gems/gem-faceted-rough-grey.webp",
    description: "A grey-brown crystal, faceted to catch what little light a shop window gives it." }),
  gbGemItem({ id: "gem-ruby-dust", name: "Powdered Ruby", priceGp: 50,
    img: "icons/commodities/gems/powder-red.webp",
    description: "A twist of paper holding ruby ground to dust. Sold by weight, and weighed carefully." }),
  gbGemItem({ id: "gem-pearl", name: "Pearl", priceGp: 100,
    img: "icons/commodities/gems/pearl-white.webp",
    description: "A matched river pearl. Identify wants one, and wants it back afterwards." }),
  gbGemItem({ id: "gem-amber", name: "Amber", priceGp: 100,
    img: "icons/commodities/gems/gem-rough-drop-orange.webp",
    description: "Fossil resin the colour of strong honey, sometimes with something small still inside it." }),
  gbGemItem({ id: "gem-garnet", name: "Garnet", priceGp: 100,
    img: "icons/commodities/gems/gem-faceted-hexagon-red.webp",
    description: "A deep red stone, faceted. Common enough to be bought in quantity, dear enough to be noticed." }),
  gbGemItem({ id: "gem-jade", name: "Jade", priceGp: 100,
    img: "icons/commodities/gems/gem-faceted-round-green.webp",
    description: "Dense green stone, worked by carving rather than cutting." }),
  gbGemItem({ id: "gem-diamond-dust", name: "Pouch of Diamond Dust", priceGp: 100,
    img: "icons/commodities/gems/powder-white.webp",
    description: "Industrial diamond, ground fine. Half the abjuration school runs on the stuff." }),
  gbGemItem({ id: "gem-aquamarine", name: "Aquamarine", priceGp: 500,
    img: "icons/commodities/gems/gem-faceted-navette-blue.webp",
    description: "A clear sea-blue stone, large and flawless enough that the jeweler watches your hands." }),
  gbGemItem({ id: "gem-black-pearl", name: "Black Pearl", priceGp: 500,
    img: "icons/commodities/gems/pearl-glass-purple.webp",
    description: "A dark pearl with a green sheen. Rare enough that its provenance is a question worth asking." }),
  gbGemItem({ id: "gem-diamond", name: "Diamond", priceGp: 500,
    img: "icons/commodities/gems/gem-faceted-radiant-white.webp",
    description: "A cut white diamond. Raise dead consumes one, which is why the price is never negotiable." }),
  gbGemItem({ id: "gem-emerald", name: "Emerald", priceGp: 1000,
    img: "icons/commodities/gems/gem-faceted-radiant-green.webp",
    description: "A deep green stone of real size. Kept in the back, and brought out for a serious buyer." }),
  gbGemItem({ id: "gem-sapphire", name: "Blue Sapphire", priceGp: 1000,
    img: "icons/commodities/gems/gem-faceted-navette-blue.webp",
    description: "A cornflower-blue stone, brilliant cut. The sort of thing a town remembers being sold." }),
  gbGemItem({ id: "gem-opal", name: "Fire Opal", priceGp: 1000,
    img: "icons/commodities/gems/gem-faceted-round-white.webp",
    description: "Milky white with red fire moving through it. No two are alike, which is half the price." })
];

/**
 * The land vehicles a stable, wainwright or livery would actually keep.
 * Prices and weights are the standard equipment-table values.
 */
const GB_MODULE_ITEMS = [
  gbVehicleItem({
    id: "cart", name: "Cart", priceGp: 15, weightLb: 200,
    img: "icons/environment/settlement/wagon-black.webp",
    description: "A one-axle cart, drawn by a single beast. Carries 200 pounds of goods and no dignity at all."
  }),
  gbVehicleItem({
    id: "wagon", name: "Wagon", priceGp: 35, weightLb: 400,
    img: "icons/environment/settlement/wagon-neutral.webp",
    description: "A four-wheeled wagon with a bed for cargo. The workhorse of every trade road."
  }),
  gbVehicleItem({
    id: "sled", name: "Sled", priceGp: 20, weightLb: 300,
    img: "icons/environment/settlement/wagon-black.webp",
    description: "Runners rather than wheels. Useless in summer, indispensable above the snowline."
  }),
  gbVehicleItem({
    id: "carriage", name: "Carriage", priceGp: 100, weightLb: 600,
    img: "icons/environment/settlement/wagon-covered.webp",
    description: "An enclosed carriage with seats for four. The point is being seen arriving in it."
  }),
  gbVehicleItem({
    id: "chariot", name: "Chariot", priceGp: 250, weightLb: 100,
    img: "icons/environment/settlement/wagon-black.webp",
    description: "A light two-wheeled fighting platform, built for speed over rough ground."
  }),
  ...GB_GEMS,
  // A temple's powdered silver (0.184.0), sold by the measure. Of the kind "resource", never "trade" or "material": those
  // are a rare craft's components, and its pick takes the cheapest first (gbAutoComponents), which would eat it unasked.
  gbSuppliedItem({ uuid: `${GB_ITEM_PREFIX}powdered-silver`, name: "Powdered Silver", type: "loot", priceGp: 10, weightLb: 0.1,
    img: "icons/commodities/materials/powder-grey.webp",
    description: "One measure of silver, ground fine and sifted. It goes into holy water, and into the circles drawn against fiends and the undead.",
    system: { type: { value: "resource", subtype: "" }, identifier: "powdered-silver" } })
];

/** Look one up by its synthetic uuid. */
function gbModuleItem(uuid) {
  return GB_MODULE_ITEMS.find(i => i.uuid === uuid) ?? null;
}

/** Whether a uuid refers to an item this module supplies rather than a compendium. */
function gbIsModuleItem(uuid) {
  return String(uuid ?? "").startsWith(GB_ITEM_PREFIX);
}

Object.assign(globalThis, { GB_ITEM_PREFIX, GB_MODULE_ITEMS });

(globalThis.GB_RAN ??= new Set()).add("scripts/module-items.js");
