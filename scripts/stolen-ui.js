/**
 * grand-bazaar | stolen-ui.js
 *
 * The two places the stolen-goods rules touch the world: marking an item when
 * it is taken, and screening it when someone tries to sell it on.
 *
 * The screening runs on Item Piles' own PRE_CALC_TRADE hook, which fires on the
 * GM's client before the transaction is built and aborts the whole sale if a
 * handler returns false. That is exactly the shape needed here -- refusing part
 * of a cart would leave the fiction and the ledger disagreeing.
 */

/**
 * Mark an item as stolen and drop its price to what a buyer who knows would pay.
 *
 * The real value is kept on the mark, so this is reversible and so an item
 * stolen twice is not discounted twice.
 *
 * @param {Item} item      the item, now in the thief's possession
 * @param {Actor} merchant the shop it came off
 * @param {Actor} thief
 * @returns {Promise<void>}
 */
async function gbMarkStolen(item, merchant, thief) {
  if (!item || !merchant) return;

  const existing = foundry.utils.getProperty(item, `flags.${GB_ID}.stolen`);
  // Already hot. Re-marking would halve an already-halved price and lose the
  // name of whoever it was actually taken from first.
  if (existing?.fromUuid) return;

  const truePrice = Number(foundry.utils.getProperty(item, "system.price.value")) || 0;
  const record = gbStolenRecord({
    merchantUuid: merchant.uuid,
    merchantName: merchant.name,
    thiefName: thief?.name ?? "",
    priceGp: truePrice,
    worldTime: game.time?.worldTime ?? 0
  });

  await item.update({
    [`flags.${GB_ID}.stolen`]: record,
    "system.price.value": gbStolenValue(truePrice, gbStolenRules())
  });
}

/**
 * Does this merchant deal in goods with a history?
 * A theme says so, and a GM can say so on any individual shop.
 *
 * @param {Actor} merchant
 * @returns {boolean}
 */
function gbMerchantLaunders(merchant) {
  const shop = gbShopData(merchant);
  // The per-shop override wins, so a GM can make one back-alley smith crooked
  // without editing a theme.
  const override = shop?.launders;
  if (typeof override === "boolean") return override;

  const theme = gbResolveTheme(shop?.themeId, gbSetting("themeOverrides", {}));
  return !!theme?.launders;
}

/**
 * Screen a sale to a merchant. Returns false to abort it.
 *
 * Registered on PRE_CALC_TRADE, whose signature is
 * (sellingActor, buyingActor, itemPrices, userId, interactionId). Read from
 * item-piles 3.2.32's own sourcemap rather than guessed: the TRADE hook beside
 * it puts interactionId BEFORE userId, so the two cannot both be assumed.
 *
 * @param {Actor} seller
 * @param {Actor} buyer
 * @param {object} itemPrices
 * @param {string} [userId]  whoever pressed the button, wherever they are
 * @returns {boolean}
 */
function gbScreenTrade(seller, buyer, itemPrices, userId = null) {
  // Only a sale *to* a merchant is screened. A merchant selling its own stock
  // is not fencing anything, and a shop's own goods carry no mark.
  const buyerIsMerchant = foundry.utils.getProperty(buyer, `flags.${GB_IP}.data.type`) === "merchant";
  if (!buyerIsMerchant || !seller) return true;

  // buyerReceive is the goods leg of the transaction; buyerChange is the money.
  // With the merchant as buyer, these are exactly the items being sold to them.
  const items = (itemPrices?.buyerReceive ?? [])
    .filter(entry => entry?.type === "item" && entry.item)
    .map(entry => entry.item);
  if (!items.length) return true;

  const screened = gbScreenSale(
    items.map(item => ({
      name: item.name,
      record: foundry.utils.getProperty(item, `flags.${GB_ID}.stolen`) ?? null
    })),
    { merchantUuid: buyer.uuid, launders: gbMerchantLaunders(buyer), worldTime: game.time?.worldTime ?? 0 },
    gbStolenRules()
  );

  // Whispered, and only whispered. A sale that goes through gets its line in
  // the market ledger from the trade hook, with the real price on it; writing
  // one here as well put the same sale in the window twice, the second time for
  // nothing. Seen in the window, not reasoned about.
  for (const note of screened.noticed) gbStolenToChat(buyer, note, false);

  if (screened.allow) return true;

  for (const note of screened.blocked) {
    gbStolenToChat(buyer, note, true);
    gbRecordEvent({ kind: "refused", actorName: seller?.name, actorUuid: seller?.uuid,
                    shopName: buyer?.name, shopUuid: buyer?.uuid, itemName: note.name,
                    detail: gbT(note.line) })
      .catch(err => console.error("Angel's Emporium | could not record a refused sale:", err));
  }
  // Both of them, and not twice. Item Piles runs this on the GM's client, so
  // the warning would otherwise go to the one person who pressed nothing while
  // the player who did watched their Sell button do nothing at all.
  gbWarn("Stolen.Refused", { buyer: buyer.name });
  if (userId && userId !== game.user?.id) {
    gbTellUser(userId, "warn", "Stolen.Refused", { buyer: buyer.name });
  }
  return false;
}

/**
 * Say it out loud. A shopkeeper refusing stolen goods is a scene, so the
 * refusal is public; merely noticing is not, so that one is whispered.
 *
 * @param {Actor} merchant
 * @param {{name: string, line: string}} note
 * @param {boolean} publicly
 */
function gbStolenToChat(merchant, note, publicly) {
  const moment = publicly ? ' data-gb-moment="refused"' : "";
  ChatMessage.create(gbRehearsalMessage(merchant, {
    speaker: { alias: merchant.name },
    ...(publicly ? {} : { whisper: ChatMessage.getWhisperRecipients("GM") }),
    content: `
      <div class="grand-bazaar-report"${moment}>
        <div><strong>${gbEscapeHtml(note.name)}</strong></div>
        <div class="${publicly ? "gb-no" : "gb-report-meta"}">${gbT(gbEscapeLine(note.line))}</div>
      </div>`
  }));
}

/** Screening is only useful if it runs before the money moves. */
function gbRegisterStolenHooks() {
  Hooks.on(`${GB_IP}-preCalculateTradeItems`, gbScreenTrade);
}

(globalThis.GB_RAN ??= new Set()).add("scripts/stolen-ui.js");
