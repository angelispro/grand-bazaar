/**
 * grand-bazaar | restock.js
 *
 * Hours and restock, applied on Foundry's own world clock.
 *
 * Item Piles cannot do this without Simple Calendar: its scheduler lives in a
 * plugin gated on that module, and item-piles.preRefreshInventory fires from
 * inside that same plugin, so hooking it would never fire. This owns the loop
 * instead, reading game.time.components and delegating every decision to the
 * pure scheduler.
 */

/**
 * Read a shop's stored configuration.
 * @param {Actor} actor
 * @returns {object|null} null when this is not one of our shops
 */
function gbShopData(actor) {
  return foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`) ?? null;
}

/**
 * Which shops need a write this tick, and what kind.
 *
 * Pure enough to test: it reads only the documents handed to it. Returning the
 * verdict rather than acting on it keeps the decision testable and the write in
 * one place.
 *
 * @param {Array} actors
 * @param {object} components  game.time.components
 * @param {number} worldTime
 * @returns {Array<{actor: object, closed: boolean, statusChanged: boolean, shouldRestock: boolean, needsStamp: boolean}>}
 */
function gbShopsNeedingUpdate(actors, components, worldTime) {
  const out = [];
  // The world's holiday today, if any: a shop that keeps hours shuts for it (shops with a daily life).
  const holiday = typeof gbHolidayAt === "function" ? gbHolidayAt(components) : null;

  for (const actor of actors ?? []) {
    const shop = foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`);
    // Not ours. A merchant someone else built is none of our business, and
    // rewriting its open status would be a genuine intrusion.
    if (!shop) continue;

    const verdict = gbEvaluateSchedule(components, worldTime, shop.hours, shop.restock, holiday);
    // Close now / Open now outlasts the hours until the GM presses the other (D-AE2).
    verdict.closed = gbHeldClosed(shop.held, verdict.closed);
    const wanted = verdict.closed ? "closed" : "open";

    // Item Piles prunes keys that equal its own defaults, so an absent status
    // means "open" rather than "unknown". Reading it as unset produced a write
    // every tick; reading it as closed would have shuttered every shop.
    const stored = foundry.utils.getProperty(actor, `flags.${GB_IP}.data.openTimes.status`);
    const current = stored ?? "open";

    // Deliberately NOT gated on hours.enabled. A shop left showing Closed and
    // then switched to always-open would otherwise stay shut forever, because
    // nothing would ever correct the stale flag.
    const statusChanged = current !== wanted;

    if (statusChanged || verdict.shouldRestock || verdict.needsStamp) {
      out.push({
        actor, closed: verdict.closed, statusChanged,
        shouldRestock: verdict.shouldRestock, needsStamp: verdict.needsStamp
      });
    }
  }

  return out;
}

/**
 * Regenerate a shop's stock from its stored theme and dials, with a fresh seed.
 * @param {Actor} actor
 * @param {object} [options]
 * @returns {Promise<object|null>} the report, or null if the shop is unreadable
 */
async function gbRestockShop(actor, { seed = null, keepShelf = true } = {}) {
  const shop = gbShopData(actor);
  if (!shop) return null;
  // A shop made from a book's table has no theme to rebuild from. It restocks
  // the way the book says instead: see gbRestockBookShop.
  if (shop.book) return gbRestockBookShop(actor);

  const theme = gbApplyPack(gbResolveTheme(shop.themeId, gbSetting("themeOverrides", {})), gbActivePack());
  if (!theme) {
    gbWarn("Restock.ThemeMissing", { actor: actor.name });
    return null;
  }

  const { entries, skippedPacks } = await gbBuildCatalog({
    includeSpells: !!theme.scrolls,
    // The shop's own setting, not the world's current one: a Norse shop keeps
    // refusing Exandria firearms even after the GM switches the world setting.
    settingPack: gbAllPacks().find(p => p.id === shop.settingPackId) ?? null
  });

  const dials = { ...shop.dials, seed: seed ?? `${shop.seed}:${game.time.worldTime}` };
  const plan = gbGenerateStock({ theme, dials, catalog: entries, vocab: gbActiveVocab(), skippedPacks });

  // Keep the shop's established identity. A restocked shop is the same shop,
  // and it still remembers its customers.
  plan.name = actor.name;
  plan.reputation = foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.reputation`) ?? [];
  // Restocking is not a change of ownership. The keeper stays, and so does the
  // thing they will not sell -- unless it sold out from under the flag, in
  // which case they will have grown attached to something else by now.
  const keeper = shop.pileKind && shop.pileKind !== "merchant"
    ? null
    : foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.keeper`);
  if (!keeper) plan.keeper = null;
  if (keeper?.name) {
    const stillStocked = plan.entries.some(e => e.uuid === keeper.notForSaleUuid);
    plan.keeper = { ...keeper, notForSaleUuid: stillStocked ? keeper.notForSaleUuid : (plan.keeper?.notForSaleUuid ?? null) };
  }
  plan.description = foundry.utils.getProperty(actor, `flags.${GB_IP}.data.description`) ?? plan.description;
  if (!shop.pileKind || shop.pileKind === "merchant") await gbShelfRarePart(plan, theme, dials);

  // One copy of the shelf as it was, for Undo the last restock (D-AE4, 0.159.0).
  // A caller that changed the shop's dials first (Back in town's level) kept
  // it already, before the change, and says so with keepShelf: false.
  if (keepShelf) await gbKeepLastShelf(actor);

  // Word to every screen with this shop's window open, before the shelf is
  // rewritten: a pen runs down it and the new rows ink in (motion.js, 0.163.0).
  if (typeof gbInkRestockSignal === "function") gbInkRestockSignal(actor);

  // A restocked shop forgets yesterday's bargains, and forgets being insulted.
  await gbResetHaggling(actor);

  const restock = { ...shop.restock, lastRestockWorldTime: game.time.worldTime };
  const report = await gbApplyPlanToActor(actor, plan, {
    // The identity it already had. Without this the fresh stock seed, which is
    // built FROM the identity, was written back over it and compounded on every
    // restock until the shop was no longer the shop it started as.
    seed: shop.seed,
    dials: shop.dials, hours: shop.hours, restock, theme,
    settingPackId: shop.settingPackId, replace: true,
    launders: typeof shop.launders === "boolean" ? shop.launders : null,
    // Restocking is not a change of nature. A refilled chest is still a chest.
    pileKind: shop.pileKind ?? "merchant",
    locked: !!foundry.utils.getProperty(actor, `flags.${GB_IP}.data.locked`),
    // Money is not restocked, it is earned. Writing the purse whole reset a
    // 9,999 gp till to 2,925, taking every commission fee and every coin the
    // party had spent there with it.
    writePurse: false
  });

  // Topped up instead, so a shop that has had a good month keeps it and one
  // that bought the party's whole hoard is not left destitute.
  await gbTopUpPurse(actor, plan.currencyGp);

  // And put the town's memory back on top. Applying the plan rewrites the
  // per-type modifiers from the THEME, which is right for a fresh shelf and
  // wrong for the street it stands on: measured, a restock took an
  // alchemist's scarcity of 1.28 back to 1 and the town forgot a shortage it
  // still had. The memory itself survives in its own setting, so this is only
  // a matter of writing it back where a shopper can see it.
  if (typeof gbApplyMarket === "function" && typeof gbMarketKey === "function") {
    await gbApplyMarket(gbMarketKey(actor));
  }
  return report;
}

/**
 * Apply this tick's verdicts.
 * @param {number} worldTime
 */
function gbHandleWorldTime(worldTime) {
  if (!gbResponsibleGM()) return Promise.resolve();
  // One tick at a time (0.153.0): a tick that arrived while the last was still
  // rebuilding a shelf found the same shop due and restocked it twice.
  return gbOneAtATime("world-clock", () => gbHandleWorldTimeNow(worldTime));
}

/** The tick itself, once the last one is done. */
async function gbHandleWorldTimeNow(worldTime) {
  const merchants = game.actors.filter(a => !!foundry.utils.getProperty(a, `flags.${GB_ID}.shop`));
  if (!merchants.length) return;

  // A kept shelf goes once its day is over: one copy per shop, not one forever (D-AE4).
  for (const actor of merchants) {
    const kept = foundry.utils.getProperty(actor, `flags.${GB_ID}.lastShelf`);
    if (kept && !gbShelfIsFresh(kept, worldTime)) {
      try { await actor.update({ [`flags.${GB_ID}.-=lastShelf`]: null }); }
      catch (err) { console.warn(`Angel's Emporium | could not drop ${actor.name}'s kept shelf:`, err); }
    }
  }

  const work = gbShopsNeedingUpdate(merchants, game.time.components, worldTime);

  for (const planned of work) {
    // Asked again just before acting: an earlier shop's restock awaits the
    // server, and this shop's own flags may have moved meanwhile.
    const job = gbShopsNeedingUpdate([planned.actor], game.time.components, worldTime)[0];
    if (!job) continue;
    try {
      if (job.shouldRestock) {
        // Said on the boards the shop is on, so players hear of new stock.
        if (await gbRestockShop(job.actor)) await gbBoardNews(job.actor, "Board.News.Restocked");
      } else if (job.needsStamp) {
        await job.actor.update({
          [`flags.${GB_ID}.shop.restock.lastRestockWorldTime`]: worldTime
        });
      }

      if (job.statusChanged) {
        await job.actor.update({
          [`flags.${GB_IP}.data.openTimes.status`]: job.closed ? "closed" : "open"
        });
        await gbSetShopTokensHidden(job.actor, job.closed);
      }
    } catch (err) {
      console.error(`Angel's Emporium | scheduling ${job.actor?.name} failed:`, err);
    }
  }
}

/**
 * A shop's tokens as it shuts or opens.
 * Item Piles' own hideTokenWhenClosed lives in the Simple Calendar plugin, so
 * it never runs here; this is the replacement. Since 2026-11-27 a shut shop
 * stays on the map with its shutters down unless the GM chose to hide it
 * (When a shop is shut); one that opens is shown either way, as it always was.
 * @param {Actor} actor
 * @param {boolean} closed
 */
async function gbSetShopTokensHidden(actor, closed) {
  const shop = gbShopData(actor);
  if (!shop?.hours?.enabled) return;
  const hidden = gbShutTokenHides(closed, gbSetting("shutShopTokens", "stay"));
  if (closed && !hidden) return;
  await gbHideShopTokens(actor, hidden);
}

/** Every token of a shop on every scene hidden or shown. */
async function gbHideShopTokens(actor, hidden) {
  for (const scene of game.scenes) {
    const updates = scene.tokens
      .filter(t => t.actorId === actor.id && t.hidden !== hidden)
      .map(t => ({ _id: t.id, hidden }));
    if (updates.length) await scene.updateEmbeddedDocuments("Token", updates, { animate: false });
  }
}

function gbRegisterRestockHooks() {
  gbOnGMHook("updateWorldTime", (worldTime) => {
    gbHandleWorldTime(worldTime).catch(err => console.error("Angel's Emporium | the clock's restock failed:", err));
  });
}

/**
 * Close now or Open now (D-AE2, 0.159.0): the open sign and the tokens at
 * once, held against the hours until the GM presses the other. When the hours
 * already agree, the hold is dropped and the shop is back on its hours.
 * @param {Actor} actor
 * @param {boolean} open
 * @returns {Promise<boolean>} whether the shop was one of ours
 */
async function gbSetShopOpen(actor, open) {
  const shop = gbShopData(actor);
  if (!shop) return false;
  const byHours = gbEvaluateSchedule(game.time?.components, game.time?.worldTime ?? 0, shop.hours, null, gbHolidayAt(game.time?.components)).closed;
  const held = gbHoldFor(!!open, byHours);
  await actor.update({
    [`flags.${GB_ID}.shop.held`]: held,
    [`flags.${GB_IP}.data.openTimes.status`]: open ? "open" : "closed"
  });
  await gbSetShopTokensHidden(actor, !open);
  return true;
}

/** The calendar's month lengths, for a holiday of several days. */
function gbMonthDays() {
  try { return (game.time?.calendar?.months?.values ?? []).map(m => Number(m?.days) || 0); } catch { return []; }
}

/** The world's holiday on the day these clock components fall on, or null. */
function gbHolidayAt(components) {
  const list = gbSetting("shopHolidays", []);
  return Array.isArray(list) && list.length && components ? gbHolidayOn(list, components, gbMonthDays()) : null;
}

/**
 * When a shop is shut changed: the GM's client shows or hides the tokens of every shop shut right now that keeps
 * hours, to match.
 */
async function gbShutTokensChanged() {
  if (!gbResponsibleGM()) return;
  const hide = gbSetting("shutShopTokens", "stay") === "hide";
  for (const actor of game.actors ?? []) {
    if (!gbShopData(actor)?.hours?.enabled || !gbShopShowsClosed(actor)) continue;
    await gbHideShopTokens(actor, hide);
  }
}

/** The holiday list changed: every screen's open shop signs, and on the GM's, every shop's open sign. */
async function gbHolidaysChanged() {
  if (typeof gbRedrawShopSigns === "function") gbRedrawShopSigns();
  if (!gbResponsibleGM() || typeof gbRefreshOpenStatus !== "function") return;
  await gbRefreshOpenStatus(game.actors.filter(a => !!gbShopData(a)));
}

/** Whether a shop shows Closed right now (Item Piles prunes "open"). */
function gbShopShowsClosed(actor) {
  return foundry.utils.getProperty(actor, `flags.${GB_IP}.data.openTimes.status`) === "closed";
}

/** How long Undo the last restock is offered: one day of world time (D-AE4). */
const GB_SHELF_FRESH_SECONDS = 86400;

/**
 * Whether a kept shelf can still be put back: kept less than a day of world
 * time ago, and the clock not wound back past it. Pure.
 * @param {{worldTime: number}|null} kept
 * @param {number} worldTime
 * @returns {boolean}
 */
function gbShelfIsFresh(kept, worldTime) {
  if (!kept || !Array.isArray(kept.items)) return false;
  const age = Number(worldTime) - Number(kept.worldTime);
  return Number.isFinite(age) && age >= 0 && age < GB_SHELF_FRESH_SECONDS;
}

/**
 * Keep one copy of a shop's shelf, purse and dials before a restock replaces
 * them (D-AE4, 0.159.0; dials since 0.162.2, so Undo puts the party level Back
 * in town set back too). The next restock replaces the copy; Undo spends it.
 * @param {Actor} actor
 */
async function gbKeepLastShelf(actor) {
  try {
    const kept = {
      worldTime: game.time?.worldTime ?? 0,
      items: actor.items.map(i => i.toObject()),
      currency: foundry.utils.deepClone(actor.system?.currency ?? {}),
      haggleLocked: !!foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.haggleLocked`),
      lastRestockWorldTime: foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.restock.lastRestockWorldTime`) ?? null,
      dials: foundry.utils.deepClone(foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.dials`) ?? null)
    };
    // Replaced whole, not merged: a shelf of 30 merged over one of 40 would keep ten.
    await actor.update({ [`flags.${GB_ID}.-=lastShelf`]: null });
    await actor.update({ [`flags.${GB_ID}.lastShelf`]: kept });
  } catch (err) {
    console.warn(`Angel's Emporium | could not keep ${actor?.name}'s shelf for undo:`, err);
  }
}

/** The kept shelf, while Undo can still put it back. */
function gbFreshShelf(actor) {
  const kept = foundry.utils.getProperty(actor, `flags.${GB_ID}.lastShelf`) ?? null;
  return gbShelfIsFresh(kept, game.time?.worldTime ?? 0) ? kept : null;
}

/**
 * Undo the last restock (D-AE4, 0.159.0): the shelf, the purse, the haggling
 * lock, the restock stamp and the shop's dials (its party level, 0.162.2) go
 * back to how they were. A shelf kept before 0.162.2 has no dials and leaves
 * them be. Anything the party
 * bought or sold since goes back too, so it asks first.
 * @param {Actor} actor
 * @returns {Promise<boolean>}
 */
async function gbUndoLastRestock(actor) {
  const kept = gbFreshShelf(actor);
  if (!kept) { gbWarn("Restock.UndoGone", { shop: actor?.name ?? "" }); return false; }
  const yes = await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.Actor.UndoRestock" },
    content: `<p>${gbEscapeHtml(gbCount("Restock.UndoAsk", kept.items.length, { shop: actor.name }))}</p>`,
    rejectClose: false
  });
  if (!yes) return false;
  const now = actor.items.map(i => i.id);
  if (now.length) await actor.deleteEmbeddedDocuments("Item", now);
  if (kept.items.length) await actor.createEmbeddedDocuments("Item", kept.items, { keepId: true });
  const back = {
    "system.currency": kept.currency ?? {},
    [`flags.${GB_ID}.shop.haggleLocked`]: !!kept.haggleLocked,
    [`flags.${GB_ID}.shop.restock.lastRestockWorldTime`]: kept.lastRestockWorldTime ?? null,
    [`flags.${GB_ID}.-=lastShelf`]: null
  };
  if (kept.dials && typeof kept.dials === "object") back[`flags.${GB_ID}.shop.dials`] = kept.dials;
  await actor.update(back);
  gbInfo("Restock.UndoDone", { shop: actor.name });
  return true;
}

(globalThis.GB_RAN ??= new Set()).add("scripts/restock.js");
