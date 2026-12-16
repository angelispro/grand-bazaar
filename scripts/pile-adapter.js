/**
 * grand-bazaar | pile-adapter.js
 *
 * The only file that writes to an actor.
 *
 * Everything upstream decides; this executes. Keeping that boundary means there
 * is exactly one place a bug can corrupt a merchant, and it is short enough to
 * read in one sitting.
 *
 * The Item Piles flag vocabulary here is load-bearing and was read from
 * item-piles 3.2.32 rather than remembered. Three traps, all silent:
 *
 *   - openTimes.status must be the literal "open" or "closed". Writing "auto"
 *     without Simple Calendar makes the merchant sheet rewrite it to "open" and
 *     persist that, so the value does not survive.
 *   - infiniteCurrencies defaults to TRUE. Left alone, every shop has unlimited
 *     money and the purse is decorative.
 *   - closedDays, refreshItemsOnOpen and friends are Simple Calendar only. With
 *     no calendar they are inert, so we own that scheduling ourselves.
 */

const GB_IP = "item-piles";

/**
 * The world clock, or zero if there is not one yet.
 * @returns {number}
 */
function gbNowWorldTime() {
  try { return Number(game.time.worldTime) || 0; } catch { return 0; }
}

/**
 * Whether a shop with these hours is shut at the current world time.
 *
 * Shell-side, because it reads the clock; the decision itself belongs to the
 * pure scheduler.
 *
 * @param {object} [hours]
 * @returns {boolean}
 */
function gbCurrentlyClosed(hours) {
  if (!hours?.enabled) return false;
  try {
    const holiday = typeof gbHolidayAt === "function" ? gbHolidayAt(game.time.components) : null;
    return gbEvaluateSchedule(game.time.components, game.time.worldTime, hours, null, holiday).closed;
  } catch {
    // No usable clock is not a reason to shutter the shop.
    return false;
  }
}

/**
 * Turn a theme's `trades` table into Item Piles' per-type price modifiers.
 *
 * Item Piles MULTIPLIES these into the shop's base rates rather than replacing
 * them (unless `override` is set, which we never do), so a value of 1.4 means
 * "this shop pays forty per cent over its usual rate for these", not "1.4 flat".
 * That composes correctly with the per-shop rates the dialog already sets.
 *
 * Only the sell side is written. What a shop CHARGES is its markup and belongs
 * to the shop; what it PAYS is about what it wants, which is the theme's business.
 *
 * @param {object} theme
 * @returns {Array<{type: string, buyPriceModifier: number, sellPriceModifier: number, override: boolean}>}
 */
function gbItemTypePriceModifiers(theme, knownTypes = gbKnownItemTypes()) {
  const trades = theme?.trades;
  if (!trades || typeof trades !== "object") return [];

  return Object.entries(trades)
    .map(([type, value]) => {
      // A bare number is the sell multiplier, which is the common case; an
      // object can move both sides.
      const sell = typeof value === "number" ? value : Number(value?.sell);
      const buy = typeof value === "number" ? 1 : Number(value?.buy ?? 1);
      if (!Number.isFinite(sell) || sell <= 0) return null;
      // `category` is not optional, whatever the shape of the rest suggests.
      // MerchantStore.updatePriceModifiers reduces over these calling
      // `priceData.category.toLowerCase()`, so an entry without one throws
      // while the Svelte shell is still initialising and the merchant sheet
      // never renders at all -- no partial UI, no error the GM can attribute.
      // Item Piles' own addOverrideTypePrice writes "" for a standard type and
      // the category name with type "custom" for anything else, so this matches
      // that rather than inventing a third convention.
      const known = knownTypes.includes(type);
      return {
        type: known ? type : "custom",
        category: known ? "" : type,
        buyPriceModifier: Number.isFinite(buy) && buy > 0 ? buy : 1,
        sellPriceModifier: sell,
        override: false
      };
    })
    .filter(Boolean);
}

/**
 * The item types this system defines, which decides whether a trades key is a
 * standard type or a custom category. Read from CONFIG so a system that adds
 * types is handled, with the dnd5e set as the fallback for tests.
 *
 * @returns {string[]}
 */
function gbKnownItemTypes() {
  const labels = globalThis.CONFIG?.Item?.typeLabels;
  const fromConfig = labels ? Object.keys(labels) : [];
  return fromConfig.length ? fromConfig
    : ["weapon", "equipment", "consumable", "tool", "loot", "container", "spell", "feat", "background", "class", "subclass", "race"];
}

/**
 * What the module's own table says a scroll of this level costs.
 *
 * @param {number} level
 * @returns {number|null}
 */
function gbCuratedScrollPrice(level) {
  if (typeof gbCuratedPrice !== "function" || typeof gbNormalizeName !== "function") return null;
  const name = gbScrollPriceKey(level);
  const ruleset = typeof gbCurrentRuleset === "function" ? gbCurrentRuleset() : "modern";
  const gp = gbCuratedPrice(gbNormalizeName(name), ruleset, name);
  return Number.isFinite(Number(gp)) ? Number(gp) : null;
}

/**
 * Take back the spells dnd5e adds when a scroll lands on an actor.
 *
 * Measured, because it is not obvious and it cost a live campaign 28 items to
 * learn: creating a consumable with a cast activity on an actor makes dnd5e
 * create the spell it casts as an item on that actor too, twice over on a clean
 * probe. On a character that is correct and is how the scroll knows what to
 * cast. On a merchant it is litter on the shelf, of exactly the kind this
 * change exists to remove.
 *
 * Nothing is lost by sweeping: the scroll carries its own spell data, so a
 * player who buys one gets the spell on their own sheet at that point.
 *
 * A shop holds no spells. That is the invariant, so this sweeps rather than
 * trying to track which ones arrived when.
 *
 * dnd5e's own copies (flags.dnd5e.cachedFor) are left to gbOnCompanionSpellCreated,
 * which takes each one back as it arrives (review, 0.129.0): when both deleted
 * it, the second delete named an id already gone, Foundry rejected the whole
 * batch, and a new shop was thrown away by the catch that wraps its stocking.
 *
 * @param {Actor} actor
 * @returns {Promise<number>} how many were swept
 */
async function gbSweepCompanionSpells(actor) {
  const ids = (actor?.items ?? [])
    .filter(i => i.type === "spell" && !i.getFlag?.("dnd5e", "cachedFor"))
    .map(i => i.id);
  if (!ids.length) return 0;
  await actor.deleteEmbeddedDocuments("Item", ids);
  return ids.length;
}

/**
 * A companion spell arriving on a shop, taken back as it arrives (found live,
 * 0.129.0): dnd5e makes the spell behind a scroll without anything waiting
 * for it, so the sweep right after Item Piles' addItems could run first and
 * leave a bare spell for sale. Only dnd5e's own copies (flags.dnd5e.cachedFor),
 * only on a Bazaar shop, and on the one GM client that writes for the world.
 * On a character the companion is how the scroll knows what to cast.
 *
 * @param {Item} item  just created
 * @param {string|null} [userId]  who made it: a GM's own client judges what it
 *   made, since only it knows whether it was casting (review, 0.131.2); what a
 *   player's client made, the GM that writes for the world
 * @returns {Promise<boolean>} whether it was taken back
 */
async function gbOnCompanionSpellCreated(item, userId = null) {
  if (item?.type !== "spell" || !item.getFlag?.("dnd5e", "cachedFor")) return false;
  const actor = item.parent;
  if (!actor || typeof gbShopData !== "function" || !gbShopData(actor)) return false;
  const maker = userId ? game.users?.get?.(userId) : null;
  const judge = maker?.isGM ? userId === game.user?.id : gbResponsibleGM();
  if (!judge) return false;
  // A player's own pile or vault with the shop flag is theirs, and a cast from
  // the shop's own wand needs the spell it just made (review, 0.129.0).
  // Diagnostics' Spells on shelves finds anything that is left.
  if (actor.hasPlayerOwner || gbCastingFrom(actor)) return false;
  try {
    await item.delete();
    return true;
  } catch (err) {
    console.warn(`Angel's Emporium | could not take ${item.name} back off ${item.parent.name}'s shelf:`, err);
    return false;
  }
}
Hooks.on("createItem", (item, options, userId) => gbOnCompanionSpellCreated(item, userId));

/** Actors something was cast from lately, by uuid, and when: see gbNoteCasting. */
const GB_CASTING = new Map();

/**
 * Someone is using an activity on this actor's item, a wand's spell among
 * them: for a minute its companion spells are left where dnd5e puts them.
 *
 * @param {Actor|null} actor
 */
function gbNoteCasting(actor) {
  if (actor?.uuid) GB_CASTING.set(actor.uuid, Date.now());
}

/** Whether something was cast from this actor in the last minute. */
function gbCastingFrom(actor) {
  const at = GB_CASTING.get(actor?.uuid);
  return at !== undefined && Date.now() - at < 60000;
}
// A wand or scroll makes its spell before the spell's own use begins: the
// linked-spell hook comes first (review, 0.131.2), the activity's after.
Hooks.on("dnd5e.preUseLinkedSpell", (activity) => gbNoteCasting(activity?.actor));
Hooks.on("dnd5e.preUseActivity", (activity) => gbNoteCasting(activity?.actor));

/**
 * A spell, as a scroll a shop can actually sell.
 *
 * `dialog: false` is the whole trick and it is not optional. dnd5e's
 * createScrollFromCompendiumSpell opens a modal asking about scroll level
 * unless it is told not to, which is fine for a GM making one scroll by hand
 * and catastrophic in a loop that is stocking a shelf.
 *
 * @param {string} uuid  a spell's uuid
 * @returns {Promise<object|null>} item data, or null if dnd5e could not build it
 */
async function gbScrollFromSpell(uuid) {
  const make = Item.implementation?.createScrollFromCompendiumSpell;
  if (typeof make !== "function") return null;

  try {
    const scroll = await Item.implementation.createScrollFromCompendiumSpell(uuid, { dialog: false });
    if (!scroll) return null;
    return scroll.toObject ? scroll.toObject() : scroll;
  } catch (err) {
    console.warn(`Angel's Emporium | could not build a scroll from ${uuid}:`, err);
    return null;
  }
}

/**
 * Build the Item Piles merchant flag block.
 * Pure, so the trap-avoidance above is testable without a world.
 *
 * @param {object} plan  StockPlan
 * @param {object} hours
 * @param {object} restock
 * @param {boolean} [closed]  current computed state
 * @returns {object}
 */
function gbMerchantFlags(plan, hours, restock, closed = false, theme = null) {
  // Reputation rides on the plan so a restock does not wipe who the shopkeeper
  // remembers. Being restocked is not amnesia.
  return {
    enabled: true,
    type: "merchant",

    buyPriceModifier: Number(plan.buyMod ?? 1),
    sellPriceModifier: Number(plan.sellMod ?? 0.5),
    itemTypePriceModifiers: gbItemTypePriceModifiers(theme),
    actorPriceModifiers: gbActorPriceModifiers(plan.reputation),

    infiniteQuantity: false,
    // Explicit: the default is true, which would make the purse meaningless.
    infiniteCurrencies: false,
    keepZeroQuantity: false,
    hideNewItems: false,
    displayQuantity: "yes",
    merchantColumns: [],

    // Static only. Never "auto" -- see the header.
    openTimes: {
      enabled: false,
      status: closed ? "closed" : "open",
      open: { hour: hours?.open?.hour ?? 9, minute: hours?.open?.minute ?? 0 },
      close: { hour: hours?.close?.hour ?? 18, minute: hours?.close?.minute ?? 0 }
    },

    // Population is ours; leaving this empty keeps Item Piles out of the loop.
    tablesForPopulate: [],

    // The keeper is named first, then the room. A shop sheet that opens with a
    // person reads as a scene; one that opens with masonry reads as inventory.
    description: gbComposeShopDescription(plan)
  };
}

/** Marks the rule this module inserts, so its own block can be found again. */
const GB_KEEPER_RULE = '<hr class="gb-keeper-rule">';

/**
 * The merchant sheet's description: the keeper, then the premises.
 *
 * Must be idempotent. A restock carries the existing description forward -- the
 * GM may have edited it -- and that description already begins with the keeper,
 * so composing naively prepended a second copy on every restock and a third on
 * the one after that. Marking our own rule is what makes the previous block
 * findable without guessing at prose the GM may have rewritten.
 *
 * @param {object} plan
 * @returns {string}
 */
function gbComposeShopDescription(plan) {
  const place = gbStripShopHowTo(gbStripKeeperBlock(plan?.description ?? ""));
  const person = typeof gbKeeperDescription === "function" ? gbKeeperDescription(plan?.keeper) : "";
  // Only a merchant is looking for anything. A chest wants nothing.
  const wants = typeof gbWantsDescription === "function" ? gbWantsDescription(plan?.wants) : "";

  const body = wants ? `${place}${wants}` : place;
  if (!person) return body;
  return body ? `${person}${GB_KEEPER_RULE}${body}${gbShopHowTo()}` : `${person}${gbShopHowTo()}`;
}

/** Marks the line that says where the counter's actions are, so it is written once. */
const GB_SHOP_HOWTO_RE = /<p class="gb-shop-howto">[\s\S]*?<\/p>/g;

/**
 * Where haggling, selling for more, orders and commissions are: nothing inside
 * a shop said (0.135.0). A merchant's only, since a pile has no counter; empty
 * where the strings are not loaded.
 */
function gbShopHowTo() {
  return typeof gbT === "function" ? `<p class="gb-shop-howto"><em>${gbT("Shop.HowTo")}</em></p>` : "";
}

/** A description without the line gbShopHowTo wrote, so composing it again does not add a second. */
function gbStripShopHowTo(html) {
  return String(html ?? "").replace(GB_SHOP_HOWTO_RE, "");
}

/**
 * The keeper a shopfront currently names, or "" if it names nobody of ours.
 *
 * Anchored at the start on purpose. The block this module writes always opens
 * with the keeper's name in bold, so a description that does not is prose the
 * GM wrote, and rewriting that would be worse than leaving a stale name.
 *
 * @param {string} html
 * @returns {string}
 */
function gbBlurbKeeperName(html) {
  const text = String(html ?? "").trim();
  const at = text.indexOf(GB_KEEPER_RULE);
  // A shop with no premises text has a keeper block and no rule after it, so
  // the head is the whole description in that case.
  const head = at === -1 ? text : text.slice(0, at);
  const named = head.match(/^\s*<strong>([^<]*)<\/strong>/);
  return named ? named[1].trim() : "";
}

/**
 * Remove a keeper block this module previously wrote, leaving the premises.
 * @param {string} html
 * @returns {string}
 */
function gbStripKeeperBlock(html) {
  const text = String(html ?? "");
  const at = text.indexOf(GB_KEEPER_RULE);
  const body = at === -1 ? text : text.slice(at + GB_KEEPER_RULE.length);
  // The want list is rewritten every restock, so the previous one has to go
  // with the keeper block or a shop accumulates every list it ever had.
  const wantsAt = body.indexOf("<p><strong>Looking for:</strong></p>");
  return wantsAt === -1 ? body : body.slice(0, wantsAt);
}

/**
 * Build the Item Piles flag block for a pile nobody owns.
 *
 * Pointedly not gbMerchantFlags with fields blanked out. A pile has no purse to
 * be infinite, no price modifiers, no opening hours and no keeper; writing them
 * as zeroes would leave a merchant's worth of dead configuration on a chest,
 * and the next person to read that sheet would reasonably wonder what it meant.
 *
 * @param {object} plan  StockPlan
 * @param {"pile"|"container"} kind
 * @param {object} [options]
 * @param {boolean} [options.locked]  containers only
 * @returns {object}
 */
function gbPileFlags(plan, kind = "pile", { locked = false } = {}) {
  const container = kind === "container";

  return {
    enabled: true,
    type: container ? "container" : "pile",

    canInspectItems: true,
    canStackItems: "yes",
    displayItemTypes: false,
    // "default" defers to the world setting, which is where a GM has already
    // decided whether emptied piles should vanish. Overriding it here would be
    // this module having an opinion about somebody else's table.
    deleteWhenEmpty: "default",

    // Loot is shared out, not sold. takeAll is on because the alternative is
    // clicking twenty rows one at a time.
    shareItemsEnabled: false,
    shareCurrenciesEnabled: true,
    takeAllEnabled: true,
    splitAllEnabled: true,
    activePlayers: false,

    // A loose pile is always open; a container starts shut, and locked only if
    // the GM asked -- an unlocked chest still has to be opened, which is the
    // beat a container exists for.
    closed: container,
    locked: container && !!locked,

    displayOne: false,
    showItemName: false,

    description: plan.description ?? ""
  };
}

/**
 * Build our own flag block: everything needed to regenerate this shop later.
 * @param {object} plan
 * @param {object} dials
 * @param {object} hours
 * @param {object} restock
 * @param {string|null} settingPackId
 * @returns {object}
 */
function gbShopFlags(plan, dials, hours, restock, settingPackId = null, launders = null, pileKind = "merchant", img = null, seed = null) {
  return {
    themeId: plan.themeId,
    // The picture the GM chose for this shop, if they chose one. Kept in the
    // flags rather than read off the actor, because a restock rewrites this
    // whole block and anything not carried here is silently lost.
    img: img || null,
    // What this is. Merchants restock and haggle; piles do neither, and the
    // rest of the module reads this to know which of them it is looking at.
    pileKind,
    settingPackId,
    // The shop's identity, which is not the seed that rolled its current stock.
    // Restock derives a fresh stock seed as `${shop.seed}:${worldTime}` and used
    // to write the result back here, so every restock appended to the identity:
    // measured on a live shop, `rotss:The Trading Warehouses` had become
    // `rotss:The Trading Warehouses:28117721160:28117721160` after two. The
    // string grew without limit, the shop stopped being reproducible, and its
    // original stock could no longer be regenerated. A caller that is restocking
    // passes the identity it already had; one that is genuinely making a shop
    // passes nothing and the plan's seed becomes the identity.
    seed: seed || plan.seed,
    keeper: plan.keeper ?? null,
    wants: plan.wants ?? [],
    // Tri-state on purpose: null means "whatever the theme says", so a shop made
    // before this existed follows its theme rather than silently going honest.
    launders: typeof launders === "boolean" ? launders : null,
    dials: {
      level: dials.level, wealth: dials.wealth, count: dials.count,
      buyMod: dials.buyMod, sellMod: dials.sellMod, seed: dials.seed
    },
    hours: {
      enabled: !!hours?.enabled,
      open: { hour: hours?.open?.hour ?? 9, minute: hours?.open?.minute ?? 0 },
      close: { hour: hours?.close?.hour ?? 18, minute: hours?.close?.minute ?? 0 },
      closedWeekdays: [...(hours?.closedWeekdays ?? [])]
    },
    restock: {
      mode: restock?.mode ?? "manual",
      intervalDays: Number(restock?.intervalDays ?? 0),
      lastRestockWorldTime: restock?.lastRestockWorldTime ?? null
    }
  };
}

/**
 * The document behind a catalogue row, whatever kind of row it is.
 *
 * Four kinds reach this, and only one of them is a compendium document. A
 * service, a campaign's own material and the module's own goods (the gems, the
 * tavern's drinks, a creature's harvested parts) all carry a synthetic uuid
 * that is a catalogue key and not a document reference: fromUuid returns null
 * for every one of them.
 *
 * It lives here, alone, because it did not: stocking a shop resolved all four
 * and ordering one in resolved the last. An order for an Amber went out, took
 * a deposit, came due, found nothing at the end of "grand-bazaar.item.gem-amber"
 * and was quietly marked abandoned. The player paid and got nothing, and the
 * only record was a state on a setting nobody reads.
 *
 * @param {string} uuid  a catalogue row's uuid
 * @returns {Promise<object|null>}  item data ready to create, or null
 */
async function gbCatalogItemData(uuid) {
  if (gbIsServiceItem(uuid)) {
    // A service is not in any compendium; it is a document this module
    // defines, carrying the Item Piles flags that make it infinite and
    // keep it on the shelf after purchase.
    const supplied = gbServiceItemByUuid(uuid);
    if (!supplied) return null;
    const data = foundry.utils.deepClone(supplied);
    delete data.uuid;
    return data;
  }

  if (gbIsMaterialVariant(uuid)) {
    // A campaign's own material. The catalogue row only says what the variant
    // IS; the base document is resolved here and transformed into the
    // material's version of it. Built from the row alone it would be a
    // correctly named shell with no damage, no armour class and no weight.
    return (await gbBuildMaterialVariant(uuid)) ?? null;
  }

  if (gbIsModuleItem(uuid)) {
    // Supplied by the module rather than a compendium, so there is nothing to
    // resolve: clone the definition and strip the synthetic uuid.
    const supplied = gbModuleItem(uuid);
    if (!supplied) return null;
    const data = foundry.utils.deepClone(supplied);
    delete data.uuid;
    return data;
  }

  const doc = await fromUuid(uuid);
  if (!doc) return null;
  let data = doc.toObject();

  // A GM who has said "this item should come from that pack" has said it about
  // the item, not about one shelf. Honoured here so it survives a restock:
  // without it, adopting a working version lasted exactly until the shop next
  // rebuilt its stock and put the dead copy back.
  //
  // After the load rather than before, because the preference is filed under
  // the name and a plan entry carries only a uuid. One extra load, and only
  // for an item a GM has actually chosen.
  const instead = gbPreferredSource(data.name, uuid, gbAllPreferences());
  if (instead) {
    const better = await fromUuid(instead);
    // A preference pointing at a pack that has since been uninstalled is not a
    // reason to stock nothing. The original still works.
    if (better) data = better.toObject();
    else console.warn(`Angel's Emporium | ${data.name} prefers ${instead}, which is not installed`);
  }
  return data;
}

/**
 * Turn a plan's entries into item documents ready for Item Piles.
 *
 * Spell entries become real scrolls via the system's own helper, so a Scribe
 * sells something a player can actually buy and use rather than a raw spell.
 * A scroll that fails to build is reported and skipped, not fatal.
 *
 * @param {object} plan
 * @returns {Promise<{items: object[], scrollFailures: string[]}>}
 */
async function gbBuildItemData(plan) {
  const scrollFailures = [];
  const notForSaleUuid = plan.keeper?.notForSaleUuid ?? null;

  // Resolved in parallel rather than one at a time. Each compendium lookup is
  // a round trip, and measured on a live town they cost 161ms for 23 items
  // sequentially. Order is preserved by mapping rather than pushing, because
  // the order of this array is the order of the merchant's shelf.
  const resolved = await Promise.all(plan.entries.map(async (entry) => {
    try {
      // A rare part from the monster packs carries its own item (gbShelfRarePart).
      let data = entry.data ? foundry.utils.deepClone(entry.data) : await gbCatalogItemData(entry.uuid);
      if (!data) { scrollFailures.push(entry.uuid); return null; }

      // Whatever path produced it, a spell is not a thing a shop can sell.
      // Checked on the built data rather than on a flag the entry might carry,
      // because the flag is exactly what went missing: the importer matches the
      // same catalogue the generator filters spells out of, and its entries
      // never said they were spells.
      let scrollGp = null;
      let scrollLevel = null;
      if (gbIsSpellData(data)) {
        // Read off the spell itself rather than the plan entry: an importer's
        // entry carries a uuid and a quantity and nothing about levels.
        scrollLevel = gbSpellLevel(data);
        const scroll = await gbScrollFromSpell(entry.uuid);
        if (!scroll) { scrollFailures.push(entry.uuid); return null; }
        scrollGp = Number(foundry.utils.getProperty(scroll, "system.price.value")) || null;
        data = scroll;
      }

      // The document still carries whatever the compendium said, so the
      // catalogue's effective price has to be written on explicitly. Without
      // this, curated prices and the rarity-band fallback affected which items
      // were chosen but never what they cost, and a legendary with no listed
      // price reached the shelf at 0 gp.
      //
      // A converted scroll is the one case where the plan's price must not win:
      // a spell entry is priced at zero, and zero is finite, so it would be
      // written straight over the price dnd5e just worked out.
      const price = scrollGp !== null
        ? gbScrollPriceGp({
            curatedGp: gbCuratedScrollPrice(scrollLevel),
            scrollGp,
            entryGp: entry.priceOverrideGp ?? entry.priceGp
          })
        : entry.priceOverrideGp ?? entry.priceGp;
      if (price != null && Number.isFinite(Number(price))) {
        foundry.utils.setProperty(data, "system.price.value", Number(price));
        foundry.utils.setProperty(data, "system.price.denomination", gbCoinKey());
      }

      // An item the book leaves open is decided here and written down, rather
      // than sold as a question. Armor of Resistance never says what it
      // resists: the book hands that to the GM and ships a table to roll on,
      // so this rolls it, names the armour for it, and gives it the effect
      // that makes the resistance real.
      const open = gbUndecided(data.name);
      if (open === "resistance" && !(data.effects ?? []).length) {
        const type = gbDecideResistance(data.name, plan.seed ?? plan.name ?? "");
        data.name = gbDecidedName(data.name, type);
        data.effects = [gbResistanceEffect(type, data.name)];
        foundry.utils.setProperty(data, `flags.${GB_ID}.decided`, { kind: "resistance", type });
      }

      // The one thing the keeper will not part with. Item Piles' own flag, so
      // the sheet greys it out rather than us policing the transaction.
      if (notForSaleUuid && entry.uuid === notForSaleUuid) {
        foundry.utils.setProperty(data, `flags.${GB_IP}.item.notForSale`, true);
      }

      return { item: data, quantity: entry.qty };
    } catch (err) {
      console.warn(`Angel's Emporium | could not build ${entry.uuid}:`, err);
      scrollFailures.push(entry.uuid);
      return null;
    }
  }));

  return { items: resolved.filter(Boolean), scrollFailures };
}

/**
 * Apply a plan to an existing actor, replacing its stock.
 * @param {Actor} actor
 * @param {object} plan
 * @param {object} options
 * @returns {Promise<object>} the report, with any late failures folded in
 */
async function gbApplyPlanToActor(actor, plan, { dials, hours, restock, settingPackId = null, replace = true, theme = null, launders = null, pileKind = "merchant", locked = false, writePurse = true, img = null, seed = null } = {}) {
  // Evaluate the schedule now rather than defaulting to open. A shop created at
  // two in the morning with nine-to-five hours would otherwise advertise itself
  // as open until the world clock next moved, which may be the whole session.
  const closed = gbCurrentlyClosed(hours);

  // A shop is stocked the moment it is made, so its restock clock starts now.
  // Leaving this null meant the first movement of the world clock was spent
  // stamping rather than restocking: a GM who created a shop and then advanced
  // three days would see no restock at all, and the interval they chose would
  // silently begin from whenever they next touched the clock.
  const stamped = {
    mode: restock?.mode ?? "manual",
    intervalDays: Number(restock?.intervalDays ?? 0),
    lastRestockWorldTime: restock?.lastRestockWorldTime ?? gbNowWorldTime()
  };

  const isLoot = pileKind !== "merchant";

  await actor.update({
    [`flags.${GB_IP}.data`]: isLoot
      ? gbPileFlags(plan, pileKind, { locked })
      : gbMerchantFlags(plan, hours, stamped, closed, theme),
    [`flags.${GB_ID}.shop`]: gbShopFlags(plan, dials, hours, stamped, settingPackId, launders, pileKind,
      // A shop being restocked keeps the picture it already had. Only a fresh
      // choice replaces it, so re-rolling stock never undoes the GM's art.
      img ?? gbShopData(actor)?.img ?? null,
      // Same rule as the picture above, and for a sharper reason: re-rolling
      // stock must not rewrite which shop this is.
      seed)
  });

  if (replace) {
    const existing = actor.items.map(i => i.id);
    if (existing.length) await actor.deleteEmbeddedDocuments("Item", existing);
  }

  // What it held before, so only what arrives now can be hidden.
  const before = new Set([...(actor.items ?? [])].map(i => i.id));
  const { items, scrollFailures } = await gbBuildItemData(plan);
  if (items.length) {
    await game.itempiles.API.addItems(actor, items, { interactionId: GB_ID });
    await gbSweepCompanionSpells(actor);
  }
  // A loot pile's new magic, unidentified when the GM wants it so
  // (unidentified-ui.js). A failure costs the veil, never the pile.
  try { if (isLoot) await gbVeilPile(actor, { only: gbArrivedSince(actor, before), anyGM: true }); } catch (err) { console.warn("Angel's Emporium | could not make the loot's magic unidentified:", err); }

  // An import leaves the till alone. Rewriting it from the plan would replace
  // the shop's money with whatever the sampler rolled, and even round-tripping
  // the existing figure through gbSplitPurse loses value: it reads gp only, so
  // platinum and copper are re-derived rather than preserved.
  if (writePurse) await gbSetPurse(actor, plan.currencyGp, plan.coins ?? null);

  return { ...plan.report, scrollFailures: [...plan.report.scrollFailures, ...scrollFailures] };
}

/**
 * Add stock to an actor without touching how it is configured.
 *
 * The path for everything that is not one of our merchants: a loot pile, a
 * container, a vault, a merchant somebody else made, or a plain NPC. Writing
 * merchant flags onto any of those would quietly convert it into something it
 * is not, which is the one thing an importer must never do to a document the
 * GM already set up.
 *
 * @param {Actor} actor
 * @param {object} plan
 * @returns {Promise<object>} the report, with any late failures folded in
 */
async function gbAddItemsToActor(actor, plan) {
  // Coins go in even when nothing else about the target is ours to touch: they
  // are contents, not configuration.
  if (gbHasCoins(plan.coins)) await gbAddCoins(actor, plan.coins);

  const { items, scrollFailures } = await gbBuildItemData(plan);
  // What it held before, so only what arrives now can be hidden.
  const before = new Set([...(actor.items ?? [])].map(i => i.id));

  // addItems goes through Item Piles when the target is one, so quantities
  // stack and its own flags are respected; a plain actor takes the documents
  // directly, because Item Piles will not touch an actor that is not a pile.
  const isPile = !!foundry.utils.getProperty(actor, `flags.${GB_IP}.data.enabled`);
  if (items.length) {
    if (isPile) await game.itempiles.API.addItems(actor, items, { interactionId: GB_ID });
    else await actor.createEmbeddedDocuments("Item", items.map(i => ({ ...i.item, "system.quantity": i.quantity })));
    // dnd5e adds the spell behind every scroll; a shop holds no spells.
    await gbSweepCompanionSpells(actor);
  }
  // Added to a pile that is not a shop: its magic, unidentified when the GM wants it so.
  try { if (isPile && !gbIsMerchantPile(actor)) await gbVeilPile(actor, { only: gbArrivedSince(actor, before), anyGM: true }); } catch (err) { console.warn("Angel's Emporium | could not make the loot's magic unidentified:", err); }

  return { ...plan.report, scrollFailures: [...(plan.report?.scrollFailures ?? []), ...scrollFailures] };
}

/**
 * Repair shops written before `category` was known to be required.
 *
 * Without this the fix only reaches shops made from now on, and every shop
 * already in the world stays unopenable -- which from the GM's side looks
 * exactly like the fix not working.
 *
 * @returns {Promise<number>} how many shops were repaired
 */
async function gbRepairPriceModifiers() {
  const broken = game.actors.filter(actor => {
    if (!foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`)) return false;
    const mods = foundry.utils.getProperty(actor, `flags.${GB_IP}.data.itemTypePriceModifiers`);
    return Array.isArray(mods) && mods.some(m => typeof m?.category !== "string");
  });
  if (!broken.length) return 0;

  const known = gbKnownItemTypes();
  for (const actor of broken) {
    const mods = foundry.utils.getProperty(actor, `flags.${GB_IP}.data.itemTypePriceModifiers`) ?? [];
    const fixed = mods.map(m => {
      if (typeof m?.category === "string") return m;
      const isKnown = known.includes(m?.type);
      return { ...m, type: isKnown ? m.type : "custom", category: isKnown ? "" : String(m?.type ?? "") };
    });
    await actor.update({ [`flags.${GB_IP}.data.itemTypePriceModifiers`]: fixed });
  }

  console.log(`Angel's Emporium | repaired price modifiers on ${broken.length} shop(s)`);
  return broken.length;
}

/**
 * Does this shopfront introduce somebody the shop no longer has?
 *
 * The read half of the repair below, split out so the diagnostics panel can ask
 * the question without answering it. Both go through this, so a report that
 * says a shopfront is wrong and a repair that then finds nothing to do cannot
 * disagree with each other.
 *
 * The blurb a player reads is composed when the pile flags are written, which
 * is to say at generation and at restock. Change the keeper between those two
 * moments -- a GM editing the flag, an installer script deduping names across a
 * region -- and the shop goes on introducing somebody who is not there.
 * Measured live: a forge told players its old keeper "keeps a ledger of
 * everyone who owes them" three sessions after the keeper had changed.
 *
 * Only ever rewrites a block this module wrote, and only when the name in it
 * disagrees with the shop. A GM who has taken the keeper out of the blurb, or
 * written their own, keeps what they wrote.
 *
 * @param {Actor} actor
 * @returns {boolean}
 */
function gbShopfrontKeeperWrong(actor) {
  const shop = foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`);
  if (!shop?.keeper?.name) return false;

  const current = String(foundry.utils.getProperty(actor, `flags.${GB_IP}.data.description`) ?? "");
  const named = gbBlurbKeeperName(current);
  return !!named && named !== shop.keeper.name;
}

/**
 * Put the right keeper's name back on a shopfront.
 *
 * @param {Actor} actor
 * @returns {Promise<boolean>} whether anything needed changing
 */
async function gbRefreshShopfront(actor) {
  if (!gbShopfrontKeeperWrong(actor)) return false;

  const shop = foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`);
  const current = String(foundry.utils.getProperty(actor, `flags.${GB_IP}.data.description`) ?? "");

  const wanted = gbComposeShopDescription({
    description: current, keeper: shop.keeper, wants: shop.wants
  });
  if (wanted === current) return false;

  await actor.update({ [`flags.${GB_IP}.data.description`]: wanted });
  return true;
}

/**
 * Walk the world and reconcile every shopfront with its keeper.
 *
 * Runs at ready beside the price-modifier repair, for the same reason that one
 * does: a fix that only reaches shops made from now on leaves every shop
 * already in the world wrong, which from the GM's side is indistinguishable
 * from the fix not working.
 *
 * @returns {Promise<number>} how many shopfronts were corrected
 */
async function gbRepairShopfronts() {
  let fixed = 0;
  for (const actor of game.actors) {
    if (await gbRefreshShopfront(actor)) fixed++;
  }
  if (fixed) console.log(`Angel's Emporium | put the right keeper back on ${fixed} shopfront(s)`);
  return fixed;
}

/**
 * Who a bounty's coin goes to (0.175.0). The hero who earned it, unless a
 * listener of the hook `grand-bazaar.bountyPayee` sets `ask.payTo` to another
 * actor (Party Stash sends it to the party's stash). The parts, the claim and
 * the card stay with the hero; only the coin goes elsewhere.
 *
 * @param {Actor} hero
 * @param {{gp: number, by?: string, what?: string, kind: "trader"|"board"}} info
 * @returns {Actor}
 */
function gbBountyPayee(hero, info = {}) {
  const ask = { ...info, hero, payTo: hero };
  try { Hooks.callAll("grand-bazaar.bountyPayee", ask); }
  catch (err) { console.warn("Angel's Emporium | bountyPayee hook:", err); }
  return ask.payTo instanceof Actor ? ask.payTo : hero;
}

/** Told once a bounty's coin has moved: `grand-bazaar.bountyPaid` with {hero, payTo, gp, by, what, kind} (0.175.0). */
function gbBountyPaid(info) {
  try { Hooks.callAll("grand-bazaar.bountyPaid", info); }
  catch (err) { console.warn("Angel's Emporium | bountyPaid hook:", err); }
}

/**
 * Move coin from a shop's till into somebody's purse.
 *
 * Item Piles resolves a sale price from the merchant's flags, the item's own
 * flags and the item TYPE, and consults nothing else, so there is no supported
 * way to say "this merchant pays extra for this particular dagger". Everything
 * in this module that promises somebody more than the counter price therefore
 * settles it the same way: state the figure, and move the difference here.
 *
 * Refuses rather than going overdrawn. A shop that cannot cover what it offered
 * is a scene the GM should get to play, not a negative number on a sheet.
 *
 * @param {Actor} merchant
 * @param {Actor} recipient
 * @param {number} gp
 * @returns {Promise<boolean>} false when the till could not cover it
 */
async function gbPayFromTill(merchant, recipient, gp) {
  const owed = gbWholeMoney(gp);
  if (!merchant || !recipient || owed <= 0) return false;

  const before = gbPurseOf(merchant);

  // Change is made out of the till rather than the till being rebuilt from a
  // new total: paying 37 gp should not turn five thousand gold into platinum.
  const after = gbTakeCoins(before, owed);
  if (!after) return false;

  await merchant.update(gbPurseWrite(after));
  await gbAddCoins(recipient, gbNormaliseCoins({ gp: owed }));
  return true;
}

/**
 * Add coins to whatever is already there.
 *
 * Adding rather than setting, because this is reached from an import, and an
 * import tops up. Replacing a chest's contents with the forty gold somebody
 * pasted would be the same expensive surprise as replacing its items.
 *
 * @param {Actor} actor
 * @param {object} coins
 * @returns {Promise<void>}
 */
async function gbAddCoins(actor, coins) {
  if (gbIsSw5e()) {
    const add = gbWholeMoney(gbCoinsToGp(coins));
    if (!add) return;
    const have = Number(foundry.utils.getProperty(actor, "system.currency.gc")) || 0;
    await actor.update({ "system.currency.gc": Math.round(have + add) });
    return;
  }
  const update = {};
  for (const key of ["pp", "gp", "ep", "sp", "cp"]) {
    const add = Number(coins?.[key]) || 0;
    if (!add) continue;
    const have = Number(foundry.utils.getProperty(actor, `system.currency.${key}`)) || 0;
    update[`system.currency.${key}`] = have + add;
  }
  if (Object.keys(update).length) await actor.update(update);
}

/**
 * Split a gp value into a plausible till.
 *
 * Pure and separate from the write so the arithmetic is testable. Two properties
 * matter: the coins must be worth exactly what was asked for, and the counts must
 * look like a shop's cash box.
 *
 * Small change is a fixed amount, not a percentage. Treating it proportionally
 * put 144 sp and 360 cp in a town blacksmith and over a thousand silver in a
 * city one: correct to the copper and obviously wrong to a reader. A shop keeps
 * a few gold worth of small coins whether it is rich or poor.
 *
 * @param {number} gp
 * @returns {{pp: number, gp: number, ep: number, sp: number, cp: number}}
 */
function gbSplitPurse(gp) {
  const total = Math.max(0, Math.round(Number(gp) || 0));
  if (!total) return { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };

  // At most 12 gp of small change, and never more than a fifth of a small purse.
  const smallGp = Math.min(12, total * 0.2);
  const cpValue = Math.round(smallGp * (1 / 6) * 100) / 100;
  const spValue = Math.round((smallGp - cpValue) * 10) / 10;

  let cp = Math.round(cpValue * 100);
  const sp = Math.round(spValue * 10);

  // Whatever is left, in the two large denominations. Platinum is a minority of
  // the float because most trade is in gold.
  const largeGp = total - cp / 100 - sp / 10;
  const pp = Math.floor(largeGp * 0.3 / 10);
  const gpCoins = Math.floor(largeGp - pp * 10);

  // Rounding the small denominations can leave a few copper unaccounted for.
  // Fold it back in rather than quietly losing it, so the purse is worth exactly
  // what the generator decided it should be.
  const residualGp = largeGp - pp * 10 - gpCoins;
  cp += Math.round(residualGp * 100);

  return { pp, gp: gpCoins, ep: 0, sp, cp };
}

/**
 * An actor's coins, as a plain purse.
 * @param {Actor} actor
 * @returns {object}
 */
function gbPurseOf(actor) {
  const c = actor?.system?.currency ?? {};
  // An SW5E purse is its credits alone (0.137.0), held here as gold so the
  // change-making below works unchanged. Coin keys left from before SW5E are
  // sw5e-module's to fold, and are not counted twice.
  if (gbIsSw5e()) return { pp: 0, gp: Number(c.gc) || 0, ep: 0, sp: 0, cp: 0 };
  return { pp: c.pp ?? 0, gp: c.gp ?? 0, ep: c.ep ?? 0, sp: c.sp ?? 0, cp: c.cp ?? 0 };
}

/**
 * An amount of money as it can move (0.137.1): whole credits in an SW5E world
 * (gbMoneyStep), rounded once here so both sides of a payment agree; as given
 * otherwise, where the change is made in coins.
 * @param {number} gp
 * @returns {number}
 */
function gbWholeMoney(gp) {
  const amount = Number(gp) || 0;
  return gbIsSw5e() ? Math.round(amount) : amount;
}

/**
 * A purse as an actor update: the five coins, or in an SW5E world the one
 * credit total, whole, as dnd5e stores it (0.137.0). pp/gp/ep/sp/cp are never
 * written there.
 * @param {object} coins
 * @returns {object} flat keys for actor.update
 */
function gbPurseWrite(coins) {
  if (gbIsSw5e()) return { "system.currency.gc": Math.round(gbCoinsToGp(coins)) };
  return {
    "system.currency.pp": coins?.pp ?? 0, "system.currency.gp": coins?.gp ?? 0,
    "system.currency.ep": coins?.ep ?? 0, "system.currency.sp": coins?.sp ?? 0,
    "system.currency.cp": coins?.cp ?? 0
  };
}

/**
 * Bring a shop's working money up to its usual float, keeping anything above.
 *
 * A restock wrote the purse whole, which reset a shop's till to the tier
 * default: measured at 9,999 gp in and 2,925 gp out. Everything a shop had
 * earned from commissions, and everything the party had spent there, went with
 * it. Restocking already keeps the name, the keeper, the reputation and the
 * description on the principle that a restocked shop is the same shop. The
 * money simply was not on that list.
 *
 * @param {Actor} actor
 * @param {number} floatGp
 * @returns {Promise<boolean>} whether anything was added
 */
async function gbTopUpPurse(actor, floatGp) {
  const add = gbPurseTopUp(gbPurseOf(actor), floatGp);
  if (!add) return false;

  await gbAddCoins(actor, add);
  return true;
}

/**
 * Seed the merchant's own money.
 *
 * Item Piles reads currency through the system's own attribute paths, so for
 * dnd5e this is simply the actor's currency block.
 *
 * @param {Actor} actor
 * @param {number} gp
 */
async function gbSetPurse(actor, gp, coins = null) {
  // An explicit breakdown is written as written. A GM who typed "30 sp" means
  // thirty silver on the token, not three gold: converting it would quietly
  // reject the denominations they chose.
  const purse = gbHasCoins(coins) ? { pp: 0, ep: 0, sp: 0, cp: 0, gp: 0, ...coins } : gbSplitPurse(gp);
  await actor.update(gbPurseWrite(purse));
}

/**
 * Create a shop actor from scratch and stock it.
 *
 * Transactional by hand: if anything after creation throws, the actor this
 * function made is deleted. A half-stocked merchant with no flags is worse than
 * no merchant, because it looks like it worked.
 *
 * @param {object} plan
 * @param {object} options
 * @returns {Promise<{actor: Actor, report: object}>}
 */
async function gbCreateShopActor(plan, options = {}) {
  // Chosen beats the GM's art folder beats the theme's own icon. See art.js.
  const img = await gbShopImage({
    chosen: options.img ?? "",
    theme: options.theme,
    seed: plan.seed ?? plan.name,
    pileKind: options.pileKind,
    // A settlement hands one set down so its shops do not share a signboard
    // while unused pictures sit in the folder. See gbPickArt.
    taken: options.takenArt ?? null
  });

  const actor = await Actor.implementation.create({
    name: plan.name,
    type: gbMerchantActorType(),
    img,
    // So a merchant dropped on a map wears the same face as in the sidebar.
    prototypeToken: { texture: { src: img } },
    ownership: { default: 0 },
    // Filed where the GM will look for it (0.164.0); null is the top of the tab, as before.
    folder: options.folder?.id ?? null
  });

  if (!actor) throw new Error("Angel's Emporium | actor creation returned nothing");

  try {
    const report = await gbApplyPlanToActor(actor, plan, { ...options, replace: false });
    return { actor, report };
  } catch (err) {
    console.error("Angel's Emporium | stocking failed, removing the half-built shop:", err);
    try { await actor.delete(); } catch { /* nothing more we can do */ }
    throw err;
  }
}

/* ---------- Where a new pile or shop is filed (0.164.0, the owner's pick B) ----------
 * A new pile used to land at the top of the Actors tab, so a campaign's loot
 * ended up in a heap there. Now it goes into the chapter of the scene the GM is
 * on ("Chapter 3 > Loot", shops in "Chapter 3 > Shops"), or into one catch-all
 * folder when the scene sits in no chapter. The dialog shows where and offers
 * Change. A town keeps its own folder (settlement-ui.js) and a journal's piles
 * keep theirs (journal-loot.js). */

/** "Chapter_02", "chapter 2" and "Chapter 02" are all Chapter 2; "Part iv" is Part IV. Not a chapter: null. Pure. */
const GB_FILE_CHAPTER = /^(chapter|part|act)[\s_-]*0*(\d+|[ivxlcdm]+)\b/i;
function gbFolderChapter(name) {
  const m = GB_FILE_CHAPTER.exec(String(name ?? "").trim());
  if (!m) return null;
  const word = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  const num = /^\d+$/.test(m[2]) ? String(Number(m[2])) : m[2].toUpperCase();
  return `${word} ${num}`;
}

/**
 * Where a new pile goes, as folder names from the top of the Actors tab. Pure.
 * @param {object} args
 * @param {string[]} args.sceneFolders  the scene's folders, nearest first
 * @param {boolean} args.loot           a pile (true) or a shop (false)
 * @param {{loot: string, shops: string, lootFolder: string, shopFolder: string}} args.labels
 * @returns {string[]}
 */
function gbPileFolderPath({ sceneFolders = [], loot = true, labels }) {
  const chapter = (sceneFolders ?? []).map(gbFolderChapter).find(Boolean) ?? null;
  if (chapter) return [chapter, loot ? labels.loot : labels.shops];
  return [loot ? labels.lootFolder : labels.shopFolder];
}

/** The folder words, in the GM's language. */
function gbPileFolderLabels() {
  return { loot: gbT("Files.Loot"), shops: gbT("Files.Shops"), lootFolder: gbT("Files.LootFolder"), shopFolder: gbT("Files.ShopFolder") };
}

/** The scene the GM is looking at, else the one the players are on. */
function gbFilingScene() {
  return globalThis.canvas?.scene ?? game.scenes?.viewed ?? game.scenes?.active ?? null;
}

/** A scene's folder names, nearest first. */
function gbSceneFolderNames(scene) {
  const out = [];
  for (let f = scene?.folder, depth = 0; f && depth < 10; f = f.folder, depth++) out.push(f.name);
  return out;
}

/** "Chapter 3 › Loot". */
function gbFolderPathText(path) {
  return (path ?? []).join(" › ");
}

/** An Actors folder's names from the top. */
function gbActorFolderNames(folder) {
  const out = [];
  for (let f = folder, depth = 0; f && depth < 10; f = f.folder, depth++) out.unshift(f.name);
  return out;
}

/**
 * Find or make the Actors folders along a path. The first name is matched
 * anywhere in the tab (a GM who keeps "Chapter 3" inside a campaign folder
 * keeps it there); every later name is matched under the one before.
 * @param {string[]} path
 * @returns {Promise<Folder|null>}
 */
async function gbEnsureActorFolderPath(path) {
  let parent = null;
  for (const [i, name] of (path ?? []).entries()) {
    const found = i === 0
      ? (game.folders.find(f => f.type === "Actor" && f.name === name && !f.folder)
        ?? game.folders.find(f => f.type === "Actor" && f.name === name))
      : game.folders.find(f => f.type === "Actor" && f.name === name && f.folder?.id === parent.id);
    parent = found ?? await Folder.implementation.create({ name, type: "Actor", folder: parent?.id ?? null, sorting: "a" });
    if (!parent) return null;
  }
  return parent;
}

/**
 * The folder a new pile goes in. `choice` is what the dialog says: "auto" (the
 * scene's chapter), "catchall" (Loot piles or Other shops), "none" (the top of
 * the tab), or an Actors folder's id. Never throws: a pile in the wrong folder
 * is better than no pile.
 * @returns {Promise<Folder|null>}
 */
async function gbPileFolderFor(choice = "auto", { loot = true } = {}) {
  if (choice === "none") return null;
  if (choice && choice !== "auto" && choice !== "catchall") return game.folders.get(choice) ?? null;
  const labels = gbPileFolderLabels();
  const path = choice === "catchall"
    ? [loot ? labels.lootFolder : labels.shopFolder]
    : gbPileFolderPath({ sceneFolders: gbSceneFolderNames(gbFilingScene()), loot, labels });
  try {
    return await gbEnsureActorFolderPath(path);
  } catch (err) {
    console.warn("Angel's Emporium | could not make the folder for a new pile:", err);
    return null;
  }
}

/**
 * The actor type Item Piles is configured to use for piles in this system.
 * Falls back to "npc", which is what dnd5e uses.
 * @returns {string}
 */
function gbMerchantActorType() {
  try {
    const configured = game.settings.get(GB_IP, "actorClassType");
    if (configured) return configured;
  } catch { /* item-piles not ready; fall through */ }
  return "npc";
}

Object.assign(globalThis, { GB_IP, GB_CASTING });

(globalThis.GB_RAN ??= new Set()).add("scripts/pile-adapter.js");
