/**
 * grand-bazaar | steal-ui.js
 *
 * The steal flow, which is the haggle flow with different stakes: a player asks,
 * the GM sets a DC and a skill, Epic Rolls decides, and on a success the item
 * genuinely moves from the shop to the character.
 *
 * It reuses the haggle socket, prompt shape and roll helper rather than growing
 * a parallel copy of them. What differs is the arithmetic, the consequence, and
 * that the result is whispered to the GM rather than announced: a successful
 * theft that the table reads in chat is not a theft.
 */

/** Socket message kind, alongside the haggle request on the same channel. */
GB_MSG.STEAL_REQUEST = "stealRequest";

/**
 * A player asking to steal. Runs on the player's client and writes nothing.
 * @param {Actor} merchant
 * @param {Item} item
 * @param {Actor} actor
 */
function gbRequestSteal(merchant, item, actor) {
  if (!merchant || !item || !actor) return;
  // A Steal left open after this world stopped playing it: said, not sent (0.143.0).
  if (!gbPlaysOn("stealing")) { gbWarn("Plays.Off.Stealing"); return; }

  if (gbHaggleIsLocked(merchant)) {
    gbWarn("Steal.TooClosely");
    return;
  }
  // Deliberately vague when it goes: the other players are reading this too.
  gbAskGM(GB_MSG.STEAL_REQUEST, { merchantUuid: merchant.uuid, itemId: item.id, actorUuid: actor.uuid },
    { asked: "Steal.Attempted", noGm: "Steal.NoGm" });
}

/**
 * Handle an incoming steal request. Only the responsible GM acts.
 * @param {object} data
 */
async function gbOnStealRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.STEAL_REQUEST) return;
  // Not where this world does not play stealing (0.140.0), whatever a client
  // sends; the one who sent it is told why (0.143.0).
  if (!gbPlaysOn("stealing")) { gbTellUser(senderId, "warn", "Plays.Off.Stealing"); return; }
  const asked = await gbFromRequest(data, senderId);
  const item = asked?.merchant?.items?.get(data.itemId);
  if (!item) return;
  // An open shop of ours, and the shop watching too closely after a botch, on
  // the GM's side as well as the player's (0.153.0).
  if (gbShopRefusal(asked.merchant)) { gbTellUser(asked.user.id, "warn", "Shop.NotOpen", { shop: asked.merchant.name }); return; }
  if (gbHaggleIsLocked(asked.merchant)) { gbTellUser(asked.user.id, "warn", "Steal.TooClosely"); return; }
  await gbPromptSteal({ merchant: asked.merchant, item, actor: asked.actor, requestedBy: asked.user.id });
}

/**
 * Ask the GM for a DC and a skill, then resolve.
 * @param {object} args
 */
async function gbPromptSteal({ merchant, item, actor, requestedBy = null }) {
  const shop = gbShopData(merchant) ?? {};
  const priceGp = Number(foundry.utils.getProperty(item, "system.price.value")) || 0;
  const weightLb = Number(foundry.utils.getProperty(item, "system.weight.value")) || 0;

  const keeperAdj = gbKeeperHaggleAdjustment(shop.keeper);
  // Word may already have reached this street about this character.
  const notice = gbNoticeAtShop(merchant, actor);
  // A face they know is a face they stop watching, which cuts both ways.
  const standing = gbStandingAt(merchant, actor);
  const suggestedDC = gbSuggestedStealDC(
    { priceGp, weightLb, wealth: shop.dials?.wealth, keeperAdj, noticed: !!notice, standing },
    gbStealRules());
  const suggestedSkill = gbStealSkill(shop.themeId);

  const skills = ["slt", "ste", "dec", "prf"]
    .map(k => `<option value="${k}" ${k === suggestedSkill ? "selected" : ""}>${CONFIG.DND5E.skills[k]?.label ?? k}</option>`)
    .join("");

  // Across the counter (II, owner's pick A, 2026-11-26).
  const content = gbCounterHtml({
    merchant, actor, mode: "steal",
    thing: `<b>${gbEscapeHtml(item.name)}</b><small>${gbEscapeHtml(gbT("Counter.StealWhat", { price: gbMoneyText(priceGp), weight: weightLb }))}</small>`,
    judge: { dcId: "gb-steal-dc", dc: suggestedDC, skillId: "gb-steal-skill", skill: suggestedSkill, skillsHtml: skills,
             manner: gbEscapeHtml(gbT("Counter.Suggested.Steal")) },
    warn: notice ? gbNoticeLine(notice) : "",
    stakes: gbStealStakes(gbStealRules())
  });

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "GRAND-BAZAAR.Window.Steal", icon: "fas fa-hand" },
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
      { action: "decline", label: gbT("Counter.NoChance"), callback: () => false }
    ],
    rejectClose: false
  });

  if (!result) {
    if (requestedBy && requestedBy !== game.user.id) gbTellUser(requestedBy, "info", "Steal.Declined", { item: item.name, actor: actor?.name ?? "" });
    return;
  }
  await gbResolveSteal({ merchant, item, actor, dc: result.dc, skill: result.skill, requestedBy });
}

/**
 * Roll it, then move the item or shut the shop.
 * @param {object} args
 * @returns {Promise<object|null>}
 */
/** 0.179.0: a theft that moved nothing is said to the GM, and to the player who rolled for it (found in the live check: they heard nothing). */
function gbStealNotMoved(itemName, requestedBy = null) {
  gbError("Steal.MoveFailed", { item: itemName });
  if (requestedBy && requestedBy !== game.user?.id) gbTellUser(requestedBy, "warn", "Steal.NotTaken", { item: itemName });
}

async function gbResolveSteal({ merchant, item, actor, dc, skill, requestedBy = null }) {
  const itemName = item.name;

  const total = await gbRollSkillCheck({
    actor, skill, dc, requestedBy,
    // The label is deliberately plain: an Epic Roll titled "Steal the Flame
    // Tongue" tells the whole table what is being attempted.
    label: `${CONFIG.DND5E.skills[skill]?.label ?? skill} check`
  });
  if (total === null) return null;

  const outcome = gbStealOutcome({ total, dc });

  if (outcome.takesItem) {
    try {
      const moved = await game.itempiles.API.transferItems(merchant, actor, [{ _id: item.id, quantity: 1 }],
                                                          { interactionId: GB_ID });
      // 0.179.0: Item Piles answers false (it does not throw) when it moved nothing; then nothing was stolen,
      // and the card must not say it was.
      if (moved === false || (Array.isArray(moved) && !moved.length)) {
        gbStealNotMoved(itemName, requestedBy);
        return outcome;
      }
      // Mark it where it landed. Goods with a history are the whole point of
      // the theft having consequences beyond the roll.
      const taken = gbFindTransferred(actor, moved, itemName);
      if (taken) await gbMarkStolen(taken, merchant, actor);
    } catch (err) {
      console.error("Angel's Emporium | the stolen item could not be moved:", err);
      gbStealNotMoved(itemName, requestedBy);
      return outcome;
    }
  }

  if (outcome.locksShop) {
    if (typeof gbMapCaught === "function") gbMapCaught(merchant, actor);   // the shop's light flares, on the map
    await gbLockHaggling(merchant);
    // The shop you were caught in is only the start of it. A market is a place
    // where people talk to each other, so every other shop on the street is
    // watching this character until the notice lapses.
    await gbPostNotice(merchant, actor);
    // And past it, town to town, once the GM lets it be known (word travels).
    try { await gbWordFromTheft(merchant, actor); } catch (err) { console.warn("Angel's Emporium | word of the theft:", err); }
  }

  await gbStealToChat({ merchant, actor, outcome, total, dc, skill, itemName, requestedBy });
  await gbRecordOutcome({ merchant, actor, kind: "steal", outcome: outcome.outcome });
  await gbRecordEvent({
    kind: "steal", actorName: actor?.name, actorUuid: actor?.uuid,
    shopName: merchant?.name, shopUuid: merchant?.uuid, itemName,
    outcome: outcome.outcome,
    detail: gbT(gbStealSummary(outcome, itemName))
  });
  return outcome;
}

/**
 * Whispered to the GM and the thief's own players, not announced.
 *
 * A theft the whole table reads in chat is not a theft. The GM decides what the
 * other characters notice, which is the one part of this a module should not do.
 * The thief is told (playtest, 0.130.0): it went to the GM alone, and a player
 * whose steal worked was left to find the item in their pack.
 *
 * @param {object} args
 */
async function gbStealToChat({ merchant, actor, outcome, total, dc, skill, itemName, requestedBy = null }) {
  const skillLabel = CONFIG.DND5E.skills[skill]?.label ?? skill;
  const tone = outcome.outcome === "success" ? "gb-ok" : "gb-no";
  // The GM, the thief's own players, and whoever asked (gbSellWitnesses).
  const told = new Set(gbSellWitnesses(actor, [requestedBy]));

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    whisper: [...told],
    // The total, again, where a script can read it in any language: the Rolls
    // rehearsal holds it against the number the Epic Roll showed.
    content: `
      <div class="grand-bazaar-report" data-gb-check="steal" data-gb-total="${total}" data-gb-moment="${outcome.outcome === "success" ? "lifted" : "caught"}" data-gb-item="${gbEscapeHtml(itemName)}">
        <div><strong>${gbEscapeHtml(actor.name)}</strong> at <strong>${gbEscapeHtml(merchant.name)}</strong>.</div>
        <div class="gb-report-meta">${gbEscapeHtml(skillLabel)} ${Number(total) || 0} vs DC ${Number(dc) || 0}</div>
        <div class="${tone}">${gbT(gbEscapeLine(gbStealSummary(outcome, itemName)))}</div>
      </div>`
  });
}

/**
 * Find the item that just arrived in the thief's inventory.
 *
 * transferItems reports deltas rather than handing back documents, and the id
 * changes on the way across, so the item has to be located again. Newest match
 * by name, because a thief may already own one.
 *
 * @param {Actor} actor
 * @param {object} [result]  whatever transferItems returned
 * @param {string} itemName
 * @returns {Item|null}
 */
function gbFindTransferred(actor, result, itemName) {
  const delta = (result?.itemDeltas ?? []).find(d => d?.item?.name === itemName || d?.name === itemName);
  const byId = delta?._id ?? delta?.id;
  if (byId && actor.items.get(byId)) return actor.items.get(byId);

  const matches = actor.items.filter(i => i.name === itemName);
  return matches.length ? matches[matches.length - 1] : null;
}

/**
 * What the roll is worth, said before the GM calls for it. "Any failure is
 * noticed" did not say what noticing does (0.135.0).
 * @param {object} config  the steal rules in force
 * @returns {string}
 */
function gbStealStakes(config) {
  const cost = Math.abs(Number(GB_REPUTATION_DEFAULTS?.stealCaught) || 0);
  const days = Number(config?.noticeDays) || 0;
  return days > 0 ? gbCount("Steal.Stakes", days, { cost }) : gbT("Steal.StakesQuiet", { cost });
}

(globalThis.GB_RAN ??= new Set()).add("scripts/steal-ui.js");
