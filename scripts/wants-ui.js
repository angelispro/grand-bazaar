/**
 * grand-bazaar | wants-ui.js
 *
 * Noticing when somebody brings in the thing the shop asked for.
 *
 * Item Piles resolves a sale price from the merchant's flags, the sold item's
 * own flags and the item's type, and nothing else -- so the premium cannot be
 * applied silently at the point of sale. That turns out to be the better shape.
 * The trade completes at the ordinary price, the GM is told what was promised,
 * and one click moves the difference. A shopkeeper paying over the odds is a
 * scene; a number that changed behind everyone's back is not.
 *
 * This rides the same Item Piles trade hook the stolen-goods screen uses.
 */

/**
 * Resolve an actor argument that may be a document or a uuid.
 *
 * Item Piles calls this hook through executeForEveryone, which is handed
 * uuids -- but on the client that ran the trade the hook arrives with the
 * resolved Actor documents instead. Captured live: assuming uuids meant
 * fromUuid was called on an Actor, returned nothing, and the whole feature
 * silently did nothing while the sale went through normally.
 *
 * @param {Actor|string} actorOrUuid
 * @returns {Promise<Actor|null>}
 */
async function gbResolveActorArg(actorOrUuid) {
  if (actorOrUuid instanceof Actor) return actorOrUuid;
  if (typeof actorOrUuid === "string") {
    const found = await fromUuid(actorOrUuid);
    return found instanceof Actor ? found : (found?.actor ?? null);
  }
  return null;
}

/**
 * A sale has completed. If it satisfied a want, say so.
 *
 * Registered on the post-trade hook, which fires for everyone, so only the
 * responsible GM speaks or the table gets one card per connected client.
 *
 * @param {Actor|string} sellerArg
 * @param {Actor|string} buyerArg
 * @param {object} itemPrices
 */
async function gbOnTradeComplete(sellerArg, buyerArg, itemPrices) {
  try {
    return await gbWantCheck(sellerArg, buyerArg, itemPrices);
  } catch (err) {
    gbNoteWantCheck("threw", String(err?.message ?? err));
    throw err;
  }
}

/** What the last want check on this game came to, for the rehearsal to say (0.139.2). */
let gbWantCheckLast = null;

/** @returns {{reason: string, detail?: string, at: number}|null} */
function gbLastWantCheck() {
  return gbWantCheckLast;
}

function gbNoteWantCheck(reason, detail = "") {
  gbWantCheckLast = { reason, detail, at: Date.now() };
}

async function gbWantCheck(sellerArg, buyerArg, itemPrices) {
  if (!gbResponsibleGM()) return gbNoteWantCheck("notResponsible");

  const merchant = await gbResolveActorArg(buyerArg);
  const seller = await gbResolveActorArg(sellerArg);
  if (!merchant || !seller) return gbNoteWantCheck("noActors");

  // One shop's wants at a time (0.153.0): two sales landing together each read
  // the want as still open and each posted a bonus card for it.
  return gbOneAtATime(`want-check:${merchant.uuid}`, () => gbWantCheckNow(merchant, seller, itemPrices));
}

/** The check itself, once it is this shop's turn: its wants read now, not before the wait. */
async function gbWantCheckNow(merchant, seller, itemPrices) {
  let wants = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wants`) ?? [];
  if (!wants.length) return gbNoteWantCheck("noWants");

  const sold = (itemPrices?.buyerReceive ?? []).filter(e => e?.type === "item" && e.item);
  if (!sold.length) return gbNoteWantCheck("nothingSold");
  let matched = false;

  // What the merchant actually paid, so the bonus is a percentage of the real
  // figure rather than of list. A shop that buys at half already offered half.
  const paidGp = Number(itemPrices?.totalCurrencyCost) || 0;

  // A poster taken off a notice board is held for the character who took it:
  // anyone else sells at the ordinary price. A token's own actor is matched
  // by the character it stands for.
  const sellerUuid = seller.isToken ? (game.actors.get(seller.id)?.uuid ?? seller.uuid) : seller.uuid;
  const now = game.time?.worldTime ?? 0;

  for (const entry of sold) {
    const want = gbMatchWant(entry.name ?? entry.item?.name, wants, gbHarvestFactsOf(entry.item), { sellerUuid, now });
    if (!want) continue;
    matched = true;

    const quantity = Number(entry.quantity) || 1;
    const share = sold.length === 1 ? paidGp : paidGp / sold.length;
    const bonus = gbWantBonus(want, share);

    const itemName = entry.name ?? entry.item?.name ?? want.name;
    const card = await gbWantSatisfiedCard({
      merchant, seller, want, itemName,
      quantity, paidGp: share, bonus
    });

    // Bringing a shopkeeper the thing they asked for is exactly the sort of
    // thing they remember.
    const moved = await gbAdjustReputation(merchant, seller, GB_REPUTATION_DEFAULTS.wantSatisfied ?? 1);

    // Found: the shop wanted one. Marked so it pays no second bonus, drops off
    // at the next revisit and leaves the town's notice board. Marked with who met it, with what, when, the standing
    // it bought and its card, so the market ledger's Undo can open it again (0.180.0).
    wants = gbMarkWantMet(wants, want, {
      metBy: seller.uuid, metItem: itemName, metAt: Date.now(),
      metRep: moved ? moved.after - moved.before : 0, ...(card?.id ? { metCard: card.id } : {})
    });
    await gbSetShopWants(merchant, wants);
  }
  // What was sold and what the part said of itself, when nothing matched.
  gbNoteWantCheck(matched ? "paid" : "noMatch", matched ? "" : sold.map(e => {
    const facts = gbHarvestFactsOf(e.item);
    return `${e.name ?? e.item?.name ?? "?"}${facts ? ` (${facts.part}, CR ${facts.cr})` : ""}`;
  }).join(", "));
}

/**
 * What a harvested part says about itself, for matching a part want: its part
 * and the challenge of what it came from. Null for anything else.
 *
 * @param {object} item  an item document or its data
 * @returns {{part: string, cr: number}|null}
 */
function gbHarvestFactsOf(item) {
  const h = foundry.utils.getProperty(item ?? {}, `flags.${GB_ID}.harvest`);
  return h?.part ? { part: String(h.part), cr: Number(h.cr) || 0, ...(h.spoiled ? { spoiled: true } : {}) } : null;
}

/**
 * Write a shop's Looking for list, and the block that says it in the shop's
 * description, together: the block is replaced where it sits and lists only
 * what is still wanted. See gbReplaceWantsBlock.
 *
 * @param {Actor} actor
 * @param {Array} wants
 * @returns {Promise<void>}
 */
async function gbSetShopWants(actor, wants) {
  const current = String(foundry.utils.getProperty(actor, `flags.${GB_IP}.data.description`) ?? "");
  const block = gbWantsDescription((wants ?? []).filter(w => !w?.met));
  const description = gbReplaceWantsBlock(current, game.i18n.localize("GRAND-BAZAAR.Shop.WantList"), block);
  await actor.update({
    [`flags.${GB_ID}.shop.wants`]: wants ?? [],
    [`flags.${GB_IP}.data.description`]: description
  });
}

/**
 * Tell the GM, and offer to make good on it.
 *
 * @param {object} args
 */
async function gbWantSatisfiedCard({ merchant, seller, want, itemName, quantity, paidGp, bonus }) {
  const payload = {
    merchantUuid: merchant.uuid, sellerUuid: seller.uuid,
    itemName, bonus, wantName: want.name
  };

  return ChatMessage.create(gbRehearsalMessage(merchant, {
    speaker: { alias: merchant.name },
    whisper: ChatMessage.getWhisperRecipients("GM"),
    // The premium, kept on the card: an undone sale takes back a premium already paid (0.180.0).
    flags: { [GB_ID]: { bonus } },
    content: `
      <div class="grand-bazaar-report gb-want-card">
        <div>${gbT("Card.Want.Sold", {
          shop: merchant.name, want: want.name, seller: seller.name,
          count: quantity > 1 ? `${quantity} ` : "", item: itemName
        })}</div>
        <div class="gb-report-meta">
          ${gbT("Card.Want.Terms", {
            label: want.label, percent: Math.round(want.multiplier * 100),
            paid: Math.round(paidGp * 100) / 100, bonus
          })}
        </div>
        <div class="gb-report-meta"><em>${want.reason}</em></div>
        ${bonus > 0
          ? `<button type="button" class="gb-pay-want" data-gb-want='${JSON.stringify(payload).replace(/'/g, "&apos;")}'>
               <i class="fas fa-coins"></i> ${gbT("Card.Want.Pay", { bonus })}
             </button>`
          : ""}
      </div>`
  }));
}

/**
 * Move the promised difference from the shop's till to the seller.
 *
 * Refuses rather than going overdrawn: a shop that cannot cover what it offered
 * is a scene the GM should get to play, not a negative number on a sheet.
 *
 * @param {object} payload
 * @returns {Promise<boolean>}
 */
function gbPayWant(payload, messageId = null) {
  // One press at a time for a card (0.153.0), and the card itself remembers it
  // was paid: the button came back after a reload or a redraw, or on a second
  // GM's screen, and paid the bonus again.
  return gbOneAtATime(`want-pay:${messageId ?? ""}`, () => gbPayWantNow(payload, messageId));
}

/** The payment, once it is this card's turn. */
async function gbPayWantNow({ merchantUuid, sellerUuid, bonus, itemName }, messageId = null) {
  const message = messageId ? game.messages?.get?.(messageId) ?? null : null;
  if (message?.getFlag?.(GB_ID, "paid")) { gbWarn("Wants.AlreadyPaid"); return false; }
  // The sale was undone from the market ledger (0.180.0): nothing is owed.
  if (message?.getFlag?.(GB_ID, "undone")) { gbWarn("Wants.Undone"); return false; }

  const merchant = await fromUuid(merchantUuid);
  const seller = await fromUuid(sellerUuid);
  if (!merchant || !seller) return false;

  const owed = Number(bonus) || 0;
  if (owed <= 0) return false;

  // Marked before the money moves, so a second press anywhere finds it paid.
  if (message) await message.setFlag(GB_ID, "paid", true);
  if (!(await gbPayFromTill(merchant, seller, owed))) {
    if (message) await message.unsetFlag(GB_ID, "paid");
    gbWarn("Wants.CannotCover", { merchant: merchant.name, owed, item: itemName });
    return false;
  }

  // The card that offered this was whispered to the GM, because what a shop is
  // quietly willing to overpay for is the GM's to reveal. A public payment card
  // hands the whole table the want list and the premium: found in a two-client
  // run, where a second player watched a shop announce what it had paid over
  // the odds for someone else's dragon scale. Whispered to the GM and to
  // whoever owns the character being paid, so the player still learns they
  // were paid extra.
  const told = new Set(ChatMessage.getWhisperRecipients("GM").map(u => u.id));
  for (const user of game.users) {
    if (seller.testUserPermission(user, "OWNER")) told.add(user.id);
  }

  await ChatMessage.create(gbRehearsalMessage(merchant, {
    speaker: { alias: merchant.name },
    whisper: [...told],
    content: `<div class="grand-bazaar-report">${gbT("Card.Want.Paid", {
      shop: merchant.name, seller: seller.name, owed, item: itemName
    })}</div>`
  }));
  return true;
}

/** The pay button in the whispered card. */
function gbRegisterWantHooks() {
  Hooks.on(`${GB_IP}-tradeItems`, gbOnTradeComplete);

  // Delegated, because chat cards are re-rendered constantly and a listener
  // bound to one node does not survive the next message.
  document.addEventListener("click", async (event) => {
    const button = event.target?.closest?.(".gb-pay-want");
    if (!button) return;
    event.preventDefault();
    button.disabled = true;
    try {
      const messageId = button.closest?.("[data-message-id]")?.dataset?.messageId ?? null;
      const paid = await gbPayWant(JSON.parse(button.dataset.gbWant), messageId);
      if (!paid) button.disabled = false;
      else button.remove();
    } catch (err) {
      console.error("Angel's Emporium | paying the want failed:", err);
      button.disabled = false;
    }
  });
  // A paid card shows no Pay button again, however often it is drawn (0.153.0).
  Hooks.on("renderChatMessageHTML", gbHidePaidButtons);
}

/**
 * Take the Pay button off a card already paid: a want's bonus or a bounty.
 *
 * @param {ChatMessage} message
 * @param {HTMLElement} html
 * @returns {number} how many buttons were taken off
 */
function gbHidePaidButtons(message, html) {
  if (!message?.getFlag?.(GB_ID, "paid") && !message?.getFlag?.(GB_ID, "undone")) return 0;
  const buttons = [...(html?.querySelectorAll?.(".gb-pay-want, .gb-pay-bounty") ?? [])];
  for (const b of buttons) b.remove();
  return buttons.length;
}

(globalThis.GB_RAN ??= new Set()).add("scripts/wants-ui.js");
