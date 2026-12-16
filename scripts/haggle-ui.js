/**
 * grand-bazaar | haggle-ui.js
 *
 * The haggle flow: a player asks, the GM approves, Epic Rolls resolves it, and
 * the price on that merchant changes.
 *
 * This is the one place the module steps outside its GM-only boundary. Players
 * cannot write to an actor, so the button they click only sends a request; every
 * decision and every write still happens on the GM's client. Foundry's own
 * socket carries the request, rather than taking a dependency on socketlib for
 * one message.
 *
 * Epic Rolls integration: `ui.EpicRolls5e.requestRoll(rollData)` is awaitable and
 * resolves to the roll response. Roll data is
 * `{actors: [uuid], contestants: [], type: "skill.<key>", contest: null, options: {DC, ...}}`.
 */

const GB_SOCKET = `module.${GB_ID}`;

/** Message kinds carried over the socket. */
const GB_MSG = { HAGGLE_REQUEST: "haggleRequest", HAGGLE_PUSH: "hagglePush" };

/**
 * A player asking to haggle. Runs on the player's client and writes nothing:
 * it hands the request to the GM and stops.
 *
 * @param {Actor} merchant
 * @param {Item} item
 * @param {Actor} actor  the character doing the talking
 */
function gbRequestHaggle(merchant, item, actor) {
  if (!merchant || !item || !actor) return;

  if (gbHaggleIsLocked(merchant)) {
    gbWarn("Haggle.DoneForToday");
    return;
  }
  gbAskGM(GB_MSG.HAGGLE_REQUEST, { merchantUuid: merchant.uuid, itemId: item.id, actorUuid: actor.uuid },
    { asked: "Haggle.Asked", askedData: { item: item.name } });
}

/**
 * Whether this shop has closed itself to haggling, after someone botched.
 * @param {Actor} merchant
 * @returns {boolean}
 */
function gbHaggleIsLocked(merchant) {
  // One lock for both: a shopkeeper who caught you stealing is not going to
  // haggle with you either.
  return gbHaggleLockActive(foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop`), gbHaggleToday());
}

/**
 * Whether a shop is still done haggling, today being `today`.
 *
 * It said "done haggling today" and meant until the next restock, and a shop
 * restocked by hand (every settlement shop, by default) never restocked, so
 * the lock was for good (0.135.0). It lasts the day it was set. A lock from
 * before the day was kept has had its day: it was set at an earlier table.
 *
 * @param {object|null} shop  the shop's flags
 * @param {number} today      whole days of world time
 * @returns {boolean}
 */
function gbHaggleLockActive(shop, today) {
  if (!shop?.haggleLocked) return false;
  const day = Number(shop.haggleLockedDay);
  return Number.isFinite(day) && day >= today;
}

/** Today, as whole days of world time in this world's calendar. */
function gbHaggleToday() {
  const perDay = typeof gbSecondsPerDay === "function" ? Number(gbSecondsPerDay()) || 86400 : 86400;
  return Math.floor((Number(game.time?.worldTime) || 0) / perDay);
}

/**
 * What the roll is worth, said before the GM calls for it: what beating it
 * gives, what missing costs, and what a bad miss does (0.135.0).
 * @param {object} config  the haggle rules in force
 * @returns {string}
 */
function gbHaggleStakes(config) {
  const pct = (n) => Math.round((Number(n) || 0) * 100);
  return gbT("Haggle.Stakes", {
    first: pct(config.rung1), second: pct(config.rung2), third: pct(config.rung3),
    step: Number(config.rungDC) || 0, botch: Number(config.botchMargin) || 0, penalty: pct(config.botchPenalty)
  });
}

/**
 * Done haggling for today. Every lock goes through here so the day goes with it.
 * @param {Actor} merchant
 */
async function gbLockHaggling(merchant) {
  await merchant.update({
    [`flags.${GB_ID}.shop.haggleLocked`]: true,
    [`flags.${GB_ID}.shop.haggleLockedDay`]: gbHaggleToday()
  });
}

/**
 * Let them haggle again, now: the lock only. Bargains already struck stay
 * struck, unlike gbResetHaggling, which a restock runs.
 * @param {Actor} merchant
 * @param {{tell?: boolean}} [options]
 */
async function gbLiftHaggleLock(merchant, { tell = false } = {}) {
  if (!foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.haggleLocked`)) return false;
  await merchant.update({ [`flags.${GB_ID}.shop.haggleLocked`]: false });
  if (tell) gbInfo("Haggle.Lifted", { shop: merchant.name });
  return true;
}

/**
 * Handle an incoming request. Only the responsible GM acts, so a table with two
 * GMs does not open two prompts for one request.
 * @param {object} data
 */
async function gbOnHaggleRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.HAGGLE_REQUEST) return;
  const asked = await gbFromRequest(data, senderId);
  const item = asked?.merchant?.items?.get(data.itemId);
  if (!item) return;
  // An open shop of ours, not done haggling today, asked here too (0.153.0).
  if (gbShopRefusal(asked.merchant)) { gbTellUser(asked.user.id, "warn", "Shop.NotOpen", { shop: asked.merchant.name }); return; }
  if (gbHaggleIsLocked(asked.merchant)) { gbTellUser(asked.user.id, "warn", "Haggle.DoneForToday"); return; }
  await gbPromptHaggle({ merchant: asked.merchant, item, actor: asked.actor, requestedBy: asked.user.id });
}

/**
 * Ask the GM to set a DC and a skill, then resolve the haggle.
 *
 * The DC and skill arrive pre-filled from the shop's own greed, its settlement
 * and the item's price, because a GM interrupted mid-scene should be able to
 * press Enter and get a sensible answer.
 *
 * @param {object} args
 */
async function gbPromptHaggle({ merchant, item, actor, requestedBy = null }) {
  // One haggle per item, climbed by its Push button. A fresh one over a
  // lowered price stacked (15, 14, 13...) and a miss wiped the first win, so
  // the price was never 10, 20 or 35 off. Restocking clears it.
  if (foundry.utils.getProperty(item, `flags.${GB_ID}.haggle.originalGp`) != null) {
    if (requestedBy) gbTellUser(requestedBy, "warn", "Haggle.AlreadyHaggled", { item: item.name });
    else gbWarn("Haggle.AlreadyHaggled", { item: item.name });
    return;
  }

  const shop = gbShopData(merchant) ?? {};
  // In gold, whatever it is priced in: "5 sp" read as 5 became 4.5 gp.
  const priceGp = gbPriceToGp(item.system?.price);
  const buyMod = Number(foundry.utils.getProperty(merchant, `flags.${GB_IP}.data.buyPriceModifier`)) || 1;

  const keeperAdj = gbKeeperHaggleAdjustment(shop.keeper);
  // What this shop already thinks of this character. It has fed their prices
  // since the reputation system shipped; it feeds the DC as well now.
  const standing = gbStandingAt(merchant, actor);
  const suggestedSkill = gbHaggleSkill(shop.themeId, gbIsSw5e());
  const dcFor = (skill) => gbSuggestedHaggleDC(
    { buyMod, wealth: shop.dials?.wealth, priceGp, keeperAdj, standing, skill }, gbHaggleRules());
  const suggestedDC = dcFor(suggestedSkill);
  // What the player sees on the shelf, beside the list price the DC is read from.
  const shelfGp = gbItemPilesPriceGp(item, { seller: merchant, buyer: actor });
  const priceText = shelfGp !== null && shelfGp !== priceGp
    ? gbT("Haggle.PriceBoth", { shelf: gbShelfPriceText(shelfGp), list: gbMoneyText(priceGp) }) : gbShelfPriceText(priceGp);

  // Let the keeper answer (0.180.0): a player's haggle over something cheap rolls at the suggestion, the GM told and free
  // to step in. Anything dearer, the GM's own haggle, and a GM who steps in, all get the counter below.
  if (requestedBy && requestedBy !== game.user?.id && gbKeeperAnswers(priceGp)) {
    const answered = await gbKeeperAnswer({ merchant, actor, item, dc: suggestedDC, skill: suggestedSkill, kind: "haggle", priceGp });
    if (answered) {
      await gbResolveHaggle({ merchant, item, actor, dc: suggestedDC, skill: suggestedSkill, requestedBy });
      return;
    }
  }

  const skills = gbHaggleSkillChoices(gbIsSw5e())
    .map(k => {
      const label = CONFIG.DND5E.skills[k]?.label ?? k;
      // The dropdown used to change nothing. Say what each one is worth, and
      // what it costs, rather than making a GM read the rules screen to find out.
      const note = k === "itm" ? ` ${gbT("Haggle.Skill.Intimidation", { dc: dcFor(k) })}`
                 : k === "dec" ? ` ${gbT("Haggle.Skill.Deception", { dc: dcFor(k) })}`
                 : "";
      return `<option value="${k}" ${k === suggestedSkill ? "selected" : ""}>${label}${note}</option>`;
    })
    .join("");

  // Across the counter (II, owner's pick A, 2026-11-26): the same counter the player picked from, with the GM's half.
  const manner = shop.keeper?.name ? gbEscapeHtml(gbT("Counter.Manner", { keeper: shop.keeper.name, manner: (shop.keeper.manner?.label ?? "").toLowerCase(), line: shop.keeper.manner?.line ?? "" })) : "";
  const content = gbCounterHtml({
    merchant, actor, mode: "haggle",
    thing: `<b>${gbEscapeHtml(item.name)}</b><small>${gbEscapeHtml(gbT("Counter.Asks", { price: priceText }))}</small>`,
    judge: { dcId: "gb-haggle-dc", dc: suggestedDC, skillId: "gb-haggle-skill", skill: suggestedSkill, skillsHtml: skills,
             manner: [manner, gbEscapeHtml(gbT("Counter.Suggested.Haggle"))].filter(Boolean).join(" ") },
    stakes: gbHaggleStakes(gbHaggleRules())
  });

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "GRAND-BAZAAR.Window.Haggle", icon: "fas fa-comments-dollar" },
    ...gbCounterDialogOptions(actor),
    content,
    buttons: [
      {
        action: "roll", label: gbT("Counter.Roll"), default: true,
        callback: (event, button) => ({
          dc: Number(button.form.elements.dc.value),
          skill: button.form.elements.skill.value
        })
      },
      { action: "decline", label: gbT("Counter.NotToday"), callback: () => false }
    ],
    rejectClose: false
  });

  if (!result) {
    // Said to whoever asked, so they are not left waiting on a roll that never comes.
    if (requestedBy && requestedBy !== game.user.id) gbTellUser(requestedBy, "info", "Haggle.Declined", { item: item.name });
    return;
  }
  await gbResolveHaggle({ merchant, item, actor, dc: result.dc, skill: result.skill, requestedBy });
}

/**
 * Run the Epic Roll and apply whatever it says.
 * @param {object} args
 * @returns {Promise<object|null>} the outcome, or null if the roll produced nothing
 */
async function gbResolveHaggle({ merchant, item, actor, dc, skill, requestedBy = null,
                                 rung = 1, baseDC = null, originalGp = null }) {
  // The ORIGINAL list price, carried across rungs rather than re-read off the
  // item: rung one has already written a discounted price onto it, and reading
  // that back would make rung two 20% off 45 gp instead of off 50, so the
  // ladder would quietly become 10 / 28 / 53.
  const priceGp = originalGp ?? gbPriceToGp(item.system?.price);
  const config = gbHaggleRules();
  const first = Number(baseDC ?? dc) || 0;
  const rungDC = gbRungDC(first, rung, config);

  const total = await gbRollSkillCheck({
    actor, skill, dc: rungDC, requestedBy,
    label: gbT("Haggle.RollLabel", { item: item.name, shop: merchant.name })
  });
  if (total === null) {
    gbWarn("Haggle.RollEmpty");
    return null;
  }

  const outcome = gbHaggleOutcome({ total, dc: rungDC, priceGp, skill, rung }, config);
  await gbApplyHaggle({ merchant, item, outcome, originalGp: priceGp, baseDC: first, skill, rung, actorUuid: actor?.uuid ?? null });
  // The standing the haggle earns first: it is part of the price the shelf then
  // charges (live, 0.130.0: the card said 212.4 gp and the warmer shop charged 207).
  await gbRecordOutcome({ merchant, actor, kind: "haggle", outcome: outcome.outcome, skill });
  // Read after the haggle is written: the shelf price with the shop's markup on.
  // Whenever a price was written (a win, or a botch's mark-up), not only a win.
  const shelfGp = outcome.outcome !== "fail" ? gbItemPilesPriceGp(item, { seller: merchant, buyer: actor }) : null;
  await gbHaggleToChat({ merchant, item, actor, outcome, total, dc: rungDC, skill,
                         baseDC: first, originalGp: priceGp, requestedBy, shelfGp });
  await gbRecordEvent({
    kind: "haggle", actorName: actor?.name, actorUuid: actor?.uuid,
    shopName: merchant?.name, shopUuid: merchant?.uuid, itemName: item?.name,
    outcome: outcome.outcome,
    detail: gbT(gbHaggleSummary(outcome, item?.name ?? "", shelfGp))
  });
  return outcome;
}

/**
 * The mark on every Epic Roll this module sends, so the one-roll guard below
 * can tell our checks from a GM's own ceremonies and other modules'.
 */
const GB_EPIC_MARK = "grandBazaar";

/**
 * Ask Epic Rolls for a check and return its total.
 *
 * Shared by haggling and stealing: nothing here is specific to either beyond
 * the label it is handed.
 *
 * @param {object} args
 * @returns {Promise<number|null>} the total, or null if there is nothing usable
 */
/**
 * How long an Epic Roll may go unanswered before it is set aside (v0.124.0):
 * long enough for a whole table's ceremony. Without it, a ceremony nobody
 * concluded held whatever waited on it for ever: a body's harvest queue, a
 * character's study.
 */
const GB_EPIC_ROLL_TIMEOUT_MS = 5 * 60 * 1000;

/** GB_EPIC_ROLL_TIMEOUT_MS, read through a function so a test can shorten it. */
function gbEpicRollTimeoutMs() {
  return GB_EPIC_ROLL_TIMEOUT_MS;
}

/**
 * One Epic Roll, opened from this GM's screen, and its answer read from the
 * window here.
 *
 * Not Epic Rolls' own routeRequest, which waits for every connected screen to
 * say the window opened there. One screen that does not say so within 30
 * seconds (a player still loading, a tab asleep) lost the number the player
 * had rolled, and Epic Rolls opened nothing it was asked for after it until
 * the GM reloaded. Found live with harvests: a 22 on screen and nothing cut,
 * then no dice at all for the next body.
 *
 * dispatchEpicRoll opens the window on every screen at once, or puts it behind
 * one already up, with this very rollData; the window's promise settles with
 * what was rolled, whoever concludes it. routeRequest stays for a player's
 * screen and for an Epic Rolls that keeps its windows some other way.
 *
 * @param {object} rollData
 * @returns {Promise<*>} as gbReadRollResponse reads it
 */
function gbOpenEpicRoll(rollData) {
  const er = ui.EpicRolls5e;
  if (!game.user?.isGM || !Array.isArray(er._queue) || typeof er.Socket.dispatchEpicRoll !== "function") {
    return er.Socket.routeRequest(rollData, { users: [game.users.activeGM?.id ?? game.user.id] });
  }
  er.Socket.dispatchEpicRoll(rollData).catch(err =>
    console.warn("Angel's Emporium | a connected screen did not answer Epic Rolls; the roll goes on without it:", err));
  return [er._currentRoll, ...er._queue].find(roll => roll?.rollData === rollData)?.promise ?? null;
}

async function gbRollSkillCheck({ actor, skill, tool = null, dc, label, requestedBy = null, advantage = false, disadvantage = false, wantNatural = false }) {
  const rollData = {
    actors: [actor.uuid],
    contestants: [],
    // A tool check (crafting's help) goes as a tool, which Epic Rolls rolls
    // with actor.rollToolCheck; everything else is a skill.
    type: tool ? `tool.${tool}` : `skill.${skill}`,
    contest: null,
    options: { DC: dc, showDC: true, customLabel: label, [GB_EPIC_MARK]: true }
  };

  // Epic Rolls is not told about advantage or disadvantage, so a helped or a
  // rushed check is not sent there: it goes to the owner with it chosen.
  if (gbEpicRollsAvailable() && !advantage && !disadvantage) {
    try {
      // Hosted on a GM, deliberately. The Epic Roll UI appears on every client
      // and the character's owner rolls their own dice, but only a GM can
      // conclude it: the Conclude button carries a hidden class for players.
      // Routing the hosting to the player left the ceremony unconcludable and
      // the awaited promise never settled. See gbOpenEpicRoll.
      // Set aside if nobody finishes it (gbEpicRollTimeoutMs): a late answer is not read.
      const lapsed = Symbol("lapsed");
      let timer = null;
      const lapse = new Promise((resolve) => { timer = setTimeout(() => resolve(lapsed), gbEpicRollTimeoutMs()); });
      const response = await Promise.race([gbOpenEpicRoll(rollData), lapse])
        .finally(() => clearTimeout(timer));
      if (response === lapsed) {
        gbWarn("Roll.EpicTimedOut", { label });
        return null;
      }

      const read = gbReadRollResponse(response);
      if (read?.canceled) return null;
      if (read && Number.isFinite(read.total)) return wantNatural ? { total: read.total, fumble: !!read.fumble } : read.total;

      console.warn("Angel's Emporium | Epic Rolls returned no usable total:", response);
      gbWarn("Haggle.EpicRollEmpty");
      return null;
    } catch (err) {
      console.error("Angel's Emporium | Epic Rolls request failed:", err);
      gbError("Haggle.EpicRollFailed");
      // Deliberately NOT falling back to a GM-side roll. Rolling a player's
      // character on the GM's screen is the failure being reported, not a
      // graceful degradation of it.
      return null;
    }
  }

  // No Epic Rolls, or the GM has turned it off here. The check goes to whoever
  // owns the character, and only reaches the GM's own dice when there is nobody
  // to ask -- which is said out loud when it happens. See roll.js.
  return gbRequestPlayerRoll({ actor, skill, tool, dc, label, requestedBy, advantage, disadvantage, wantNatural });
}

/**
 * Whether an Epic Roll is the right way to run this check.
 *
 * Two conditions, not one: the module has to be there, and the GM has to still
 * want it. A GM who installed Epic Rolls for boss saves may well not want every
 * haggle over a rope to become a ceremony.
 *
 * @returns {boolean}
 */
function gbEpicRollsAvailable() {
  if (!gbSetting("useEpicRolls", true)) return false;
  return !!game.modules.get("epic-rolls-5e")?.active && !!ui.EpicRolls5e;
}

/** Ceremonies already guarded, so a re-render does not stack a second guard. */
const GB_GUARDED_CEREMONIES = new WeakSet();

/** Whether the latest Bazaar ceremony had no finished number for the guard to watch. */
let gbEpicBlind = false;

/** @returns {boolean} see gbEpicBlind; read by Diagnostics */
function gbEpicGuardBlind() {
  return gbEpicBlind;
}

/**
 * One roll per check: a finished number on one of our Epic Rolls cannot be
 * clicked into a second roll.
 *
 * Epic Rolls hands back the first number the moment every card has one, and
 * that is the number the check uses. It then keeps the ceremony up for a few
 * seconds more, and binds a click on a finished number to roll again for any
 * GM, whatever allowReroll says. Found on a GM and a player in two windows: the
 * steal counted a 3, a click on the 3 rolled a 7, and the ceremony and chat
 * showed the 7 over a card that said 3. The first roll is the one that counts,
 * so the click that would make a second one is swallowed here instead.
 *
 * A capture listener on the ceremony's root, because Epic Rolls' own listener
 * sits on the number and a capture on an ancestor runs first. The dice, before
 * anyone has rolled, are never touched; nor is any Epic Roll we did not send.
 *
 * @param {object} app        any ApplicationV2 being rendered
 * @param {HTMLElement} element
 */
function gbGuardEpicRoll(app, element) {
  if (!app?.rollData?.options?.[GB_EPIC_MARK]) return;
  if (!element?.addEventListener || GB_GUARDED_CEREMONIES.has(element)) return;
  GB_GUARDED_CEREMONIES.add(element);
  // The guard leans on how Epic Rolls draws its window. One that draws its
  // numbers some other way leaves this guarding nothing, silently, so it is
  // noticed here and Diagnostics says so.
  if (typeof element.querySelector === "function") {
    gbEpicBlind = !element.querySelector(".actor-card .result");
    if (gbEpicBlind) console.warn("Angel's Emporium | an Epic Roll has no finished number to guard; a GM's click may roll again.");
  }
  element.addEventListener("click", (event) => {
    if (!event.target?.closest?.(".result")) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    gbInfo("Haggle.EpicRollCounted");
  }, { capture: true });
}

Hooks.on("renderApplicationV2", (app, element) => gbGuardEpicRoll(app, element));

/**
 * Read a total out of an Epic Rolls response.
 *
 * The real shape, captured from a live two-client roll rather than guessed:
 *
 *   [ { user: {...},
 *       response: { canceled: false, success: false,
 *                   results: [ { actor: {...}, value: 9, roll: { total: 9 } } ] } } ]
 *
 * An earlier version guessed six plausible paths and none of them was this one,
 * so every roll came back unreadable and the haggle silently fell through to a
 * GM-side roll. Hence the fixture test: this shape is now pinned.
 *
 * @param {*} response
 * @returns {{total: number}|{canceled: true}|null} null when nothing readable
 */
function gbReadRollResponse(response) {
  const payload = Array.isArray(response) ? response[0]?.response : response;
  if (!payload) return null;

  if (payload.canceled) return { canceled: true };

  const result = Array.isArray(payload.results) ? payload.results[0] : null;
  const total = [result?.value, result?.roll?.total, payload.total, payload.result]
    .find(v => Number.isFinite(v));

  return Number.isFinite(total) ? { total, fumble: gbRollFumbled(result ?? payload) } : null;
}

/**
 * Write the new price, remembering the original so a haggle can be undone and so
 * the shop can be told apart from one that was simply generated cheap.
 * @param {object} args
 */
async function gbApplyHaggle({ merchant, item, outcome, originalGp, baseDC = null, skill = null, rung = null, actorUuid = null }) {
  // A fail used to mean "leave the price alone", which was right when a haggle
  // was one roll: nothing had been written yet, so there was nothing to undo.
  // With rungs it is wrong and expensively so. Rung one has already written
  // its discount onto the item, and leaving it there after a failed PUSH means
  // the push cost nothing, so a party pushes every single time and the ladder
  // is a formality. Driven live: rung one wrote 18 gp, the push missed, and
  // the sword stayed at 18.
  //
  // So a fail actively restores the figure the haggle started from.
  if (outcome.outcome === "fail") {
    const started = foundry.utils.getProperty(item, `flags.${GB_ID}.haggle.originalGp`) ?? originalGp;
    const current = gbPriceToGp(item.system?.price);
    if (Number.isFinite(Number(started)) && Number(started) !== current) {
      await item.update({
        "system.price.value": Number(started),
        "system.price.denomination": gbCoinKey(),
        // The haggle is over and nothing of it survives, so the record of it
        // goes too. Leaving it would tell a later restock there is a discount
        // to preserve.
        [`flags.${GB_ID}.-=haggle`]: null
      });
    }
    if (outcome.locksShop) {
      await gbLockHaggling(merchant);
    }
    return;
  }

  if (outcome.outcome !== "fail") {
    const already = foundry.utils.getProperty(item, `flags.${GB_ID}.haggle.originalGp`);
    await item.update({
      "system.price.value": outcome.newPriceGp,
      "system.price.denomination": gbCoinKey(),
      [`flags.${GB_ID}.haggle`]: {
        originalGp: already ?? originalGp,
        adjustment: outcome.adjustment,
        outcome: outcome.outcome,
        // What a push needs, kept by the GM's client so a player's push is
        // judged by the GM's own DC and skill, never by the card's (0.130.0).
        rung: outcome.rung ?? rung ?? 1,
        baseDC: baseDC ?? foundry.utils.getProperty(item, `flags.${GB_ID}.haggle.baseDC`) ?? null,
        skill: skill ?? foundry.utils.getProperty(item, `flags.${GB_ID}.haggle.skill`) ?? null,
        // Who haggled: only their card pushes it (review, 0.130.0).
        actorUuid: actorUuid ?? foundry.utils.getProperty(item, `flags.${GB_ID}.haggle.actorUuid`) ?? null
      }
    });
  }

  if (outcome.locksShop) {
    await gbLockHaggling(merchant);
  }
}

/**
 * Clear a shop's haggle lock and restore every haggled price.
 * Called on restock, and available to the GM directly.
 * @param {Actor} merchant
 */
async function gbResetHaggling(merchant) {
  const updates = merchant.items
    .filter(i => foundry.utils.getProperty(i, `flags.${GB_ID}.haggle.originalGp`) != null)
    .map(i => ({
      _id: i.id,
      "system.price.value": foundry.utils.getProperty(i, `flags.${GB_ID}.haggle.originalGp`),
      [`flags.${GB_ID}.-=haggle`]: null
    }));

  if (updates.length) await merchant.updateEmbeddedDocuments("Item", updates);
  if (gbHaggleIsLocked(merchant)) {
    await merchant.update({ [`flags.${GB_ID}.shop.haggleLocked`]: false });
  }
  return updates.length;
}

/**
 * Tell the table what happened. Public, because a haggle is a scene beat and
 * the other players should see it land.
 * @param {object} args
 */
async function gbHaggleToChat({ merchant, item, actor, outcome, total, dc, skill,
                                baseDC = null, originalGp = null, requestedBy = null, shelfGp = null }) {
  const skillLabel = CONFIG.DND5E.skills[skill]?.label ?? skill;
  const tone = { success: "gb-ok", fail: "gb-maybe", botch: "gb-no" }[outcome.outcome];
  const config = gbHaggleRules();

  // Only a landed rung with another above it can be pushed. A fail has already
  // lost the lot and a botch has shut the shop.
  const canPush = outcome.outcome === "success" && !outcome.lastRung;
  const nextRung = (outcome.rung ?? 1) + 1;
  const nextDC = gbRungDC(Number(baseDC ?? dc) || 0, nextRung, config);
  const nextPct = Math.round(gbRungDiscount(nextRung, config) * 100);

  const payload = canPush ? {
    merchantUuid: merchant.uuid, itemId: item.id, actorUuid: actor.uuid,
    skill, baseDC: Number(baseDC ?? dc) || 0, rung: nextRung,
    originalGp: Number(originalGp) || 0, requestedBy
  } : null;

  await ChatMessage.create(gbRehearsalMessage(merchant, {
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `
      <div class="grand-bazaar-report" data-gb-moment="verdict" data-gb-verdict="${gbInkVerdict(outcome.outcome)}" data-gb-margin="${(Number(total) || 0) - (Number(dc) || 0)}" data-gb-scale-left="${gbEscapeHtml(actor.name)}" data-gb-scale-right="${gbEscapeHtml(merchant.name)}">
        <strong>${gbEscapeHtml(actor.name)}</strong> haggles at <strong>${gbEscapeHtml(merchant.name)}</strong>.
        <div class="gb-report-meta">${gbEscapeHtml(skillLabel)} ${Number(total) || 0} vs DC ${Number(dc) || 0}</div>
        <div class="${tone}">${gbT(gbHaggleSummary(outcome, gbEscapeHtml(item.name), shelfGp))}</div>
        ${payload ? `
        <div class="gb-report-meta">${gbT("Haggle.PushWarning")}</div>
        <button type="button" class="gb-haggle-push" data-gb-push='${JSON.stringify(payload).replace(/'/g, "&apos;")}'>
          <i class="fas fa-hand-holding-dollar"></i> ${gbT("Haggle.Push", { percent: nextPct, dc: nextDC })}
        </button>` : ""}
      </div>`
  }));
}

/**
 * Push for the next rung.
 *
 * The button carries everything the next roll needs, because a chat card
 * outlives the dialog that made it and there is nowhere else to keep it.
 *
 * @param {object} payload
 * @returns {Promise<object|null>}
 */
async function gbPushHaggle(payload) {
  if (!gbResponsibleGM()) return null;

  const merchant = await fromUuid(payload?.merchantUuid);
  const actor = await fromUuid(payload?.actorUuid);
  const item = merchant?.items?.get(payload?.itemId);
  if (!merchant || !actor || !item) {
    gbWarn(actor ? "Haggle.GoneFromShelf" : "Haggle.PushCharacterGone");
    return null;
  }
  // One push at a time on one item, judged on the record as it stands then.
  return gbOneAtATime(`push:${merchant.uuid}:${item.id}`, async () => {
    const verdict = gbPushVerdict(merchant, item, payload?.rung, actor.uuid);
    if (verdict !== "ok") {
      gbWarn(verdict === "locked" ? "Haggle.DoneForToday" : "Haggle.PushStale", { item: item.name });
      return null;
    }
    const record = foundry.utils.getProperty(item, `flags.${GB_ID}.haggle`) ?? {};
    return gbResolveHaggle({
      merchant, item, actor,
      dc: record.baseDC ?? payload.baseDC, baseDC: record.baseDC ?? payload.baseDC, skill: record.skill ?? payload.skill,
      rung: payload.rung, originalGp: record.originalGp ?? payload.originalGp,
      requestedBy: payload.requestedBy ?? null
    });
  });
}

/**
 * Whether a push to a rung may go ahead now (review, 0.130.0): "locked" when
 * the shop is done haggling, "stale" when the haggle is over, the rung is not
 * the one after the record's, or there is no rung above it; else "ok".
 *
 * @param {Actor} merchant
 * @param {Item} item
 * @param {number} rung  the rung the push is for
 * @param {string} [actorUuid]  whose card it is: a record that names someone
 *   else is another character's haggle (review, 0.130.0)
 * @returns {"ok"|"locked"|"stale"}
 */
function gbPushVerdict(merchant, item, rung, actorUuid = null) {
  if (gbHaggleIsLocked(merchant)) return "locked";
  const record = foundry.utils.getProperty(item, `flags.${GB_ID}.haggle`) ?? null;
  if (!record || (record.outcome && record.outcome !== "success")) return "stale";
  if (record.actorUuid && actorUuid && record.actorUuid !== actorUuid) return "stale";
  const at = Number(record.rung) || 1;
  if (Number(rung) !== at + 1 || !gbHasNextRung(at, gbHaggleRules())) return "stale";
  return "ok";
}

/**
 * A press on a haggle card's Push. The GM's own press pushes at once; a
 * player's goes to the GM (playtest, 0.130.0: the push runs only where the GM
 * writes, so a player's press removed the button and did nothing). Only what
 * names the haggle travels: the DC and skill are the GM's own record.
 *
 * @param {object} payload  the card's
 * @returns {Promise<object|null>}
 */
async function gbOnPushPressed(payload) {
  if (game.user?.isGM) return gbPushHaggle(payload);
  const { merchantUuid, itemId, actorUuid, rung } = payload ?? {};
  gbAskGM(GB_MSG.HAGGLE_PUSH, { merchantUuid, itemId, actorUuid, rung }, { asked: "Haggle.PushAsked" });
  return null;
}

/**
 * A player's push, on the GM's client that writes: for a character the sender
 * owns, at the rung after the one the item records, with the record's own DC
 * and skill. Anything else is refused and said so.
 *
 * @param {object} data
 * @param {string|null} [senderId]
 */
async function gbOnHagglePushRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.HAGGLE_PUSH) return;
  const asked = await gbFromRequest(data, senderId);
  // Answered, never left at "Asked the GM" (review, 0.130.0): someone else's
  // card, or an item sold or gone. Only by the one GM client that answers.
  if (!asked) {
    const sender = senderId;
    if (sender && gbResponsibleGM()) {
      const named = data?.actorUuid ? await fromUuid(data.actorUuid) : null;
      gbTellUser(String(sender), "warn", named ? "Haggle.PushNotYours" : "Haggle.PushCharacterGone", { actor: named?.name ?? "" });
    }
    return;
  }
  const item = asked.merchant?.items?.get?.(data.itemId);
  if (!item) {
    gbTellUser(asked.user.id, "warn", "Haggle.GoneFromShelf");
    return;
  }
  // One push at a time on one item (review, 0.130.0: two presses read the same
  // rung and both rolled), judged on the record as it stands when its turn comes.
  await gbOneAtATime(`push:${asked.merchant.uuid}:${item.id}`, async () => {
    const verdict = gbPushVerdict(asked.merchant, item, data.rung, asked.actor?.uuid ?? data.actorUuid);
    const record = foundry.utils.getProperty(item, `flags.${GB_ID}.haggle`) ?? null;
    if (verdict === "locked") {
      gbTellUser(asked.user.id, "warn", "Haggle.DoneForToday", { item: item.name });
      return;
    }
    if (verdict !== "ok") {
      gbTellUser(asked.user.id, "warn", "Haggle.PushStale", { item: item.name });
      return;
    }
    // A card from before the GM's client kept the DC and skill: the GM's own
    // press still pushes it, from the card (review, 0.130.0).
    if (record?.baseDC == null || !record?.skill) {
      gbTellUser(asked.user.id, "warn", "Haggle.PushAskGM", { item: item.name });
      return;
    }
    await gbResolveHaggle({
      merchant: asked.merchant, item, actor: asked.actor,
      dc: record.baseDC, baseDC: record.baseDC, skill: record.skill, rung: Number(data.rung),
      originalGp: record.originalGp, requestedBy: asked.user.id
    });
  });
}

/**
 * The push button, delegated because chat cards are re-rendered constantly.
 *
 * Removed rather than merely disabled once it is pressed: a rung is offered
 * once, and a card left sitting in the log with a live button would let a
 * party come back to a haggle three scenes later.
 */
function gbRegisterHagglePushHook() {
  document.addEventListener("click", async (event) => {
    const button = event.target?.closest?.(".gb-haggle-push");
    if (!button) return;
    event.preventDefault();
    button.disabled = true;
    const payload = button.dataset.gbPush;
    button.remove();
    try {
      await gbOnPushPressed(JSON.parse(payload));
    } catch (err) {
      console.error("Angel's Emporium | pushing the haggle failed:", err);
    }
  });
}

/**
 * Bring this module's Epic Roll in front of every window (playtest, 0.130.0).
 * The roll opened under the Workbench, the shop, the sell counter and the
 * harvest window that asked for it: Foundry's bringToFront skips a window with
 * no frame, and the Epic Roll has none. Took from the same count Foundry's
 * windows use, so the next window brought up still goes above it.
 *
 * @param {object} app  the EpicRoll application
 * @param {HTMLElement} element
 */
function gbRaiseEpicRoll(app, element) {
  if (!app?.rollData?.options?.[GB_EPIC_MARK]) return;
  const windows = foundry.applications.api.ApplicationV2;
  const z = (Number(windows._maxZ) || 0) + 1;
  windows._maxZ = z;
  const el = element?.style ? element : app.element;
  if (el?.style) el.style.zIndex = String(z);
}
Hooks.on("renderEpicRoll", gbRaiseEpicRoll);

Object.assign(globalThis, { GB_SOCKET, GB_MSG, GB_EPIC_MARK });

(globalThis.GB_RAN ??= new Set()).add("scripts/haggle-ui.js");
