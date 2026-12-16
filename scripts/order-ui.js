/**
 * grand-bazaar | order-ui.js
 *
 * Placing an order, and the day it arrives.
 *
 * Orders ride the machinery commissions already built: a world setting holding
 * records, a sweep on updateWorldTime, a deposit taken when the decision is
 * made, and a chat card when it lands. What is different is what arrives. A
 * commission hands back the sword you gave them; an order hands you something
 * that was never in the shop.
 */

const { ApplicationV2: GBOrderAppV2, HandlebarsApplicationMixin: GBOrderHbs } = foundry.applications.api;

GB_MSG.ORDER_REQUEST = "orderRequest";

/** @returns {object[]} */
function gbAllOrders() {
  const list = gbSetting("orders", []);
  return Array.isArray(list) ? list : [];
}

/** @param {object[]} list @returns {Promise<void>} */
/**
 * Change the order list as gbEditCommissions changes the job list: one change
 * at a time, each reading what the last one wrote, in the same queue as the
 * clock's deliveries (v0.113.6).
 */
function gbEditOrders(edit) {
  return gbOneAtATime("orders", async () => gbSaveOrders(await edit(gbAllOrders())));
}

async function gbSaveOrders(list) {
  await game.settings.set(GB_ID, "orders", Array.isArray(list) ? list : []);
}

/**
 * A player asking for something. Its own message kind, with the lookup on the
 * side that actually holds the thing: nothing, in this case, because the item
 * is in a compendium and the GM resolves it from the uuid.
 */
function gbRequestOrder(merchant, actor) {
  if (!merchant || !actor) return;
  gbAskGM(GB_MSG.ORDER_REQUEST, { merchantUuid: merchant.uuid, actorUuid: actor.uuid }, { asked: "Order.Asked" });
}

/**
 * The GM's side of that. A player who named a thing (E11, 0.160.0) puts a card
 * in the GM's chat with Accept, Price it and Turn down, to answer when there is
 * a moment; a bare request still opens the window, as before.
 */
async function gbOnOrderRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.ORDER_REQUEST) return;
  const asked = await gbFromRequest(data, senderId);
  if (!asked?.merchant) return;
  const requestedBy = asked.user?.id ?? null;
  if (!data.itemUuid) {
    new GBOrderDialog({ merchant: asked.merchant, actor: asked.actor, requestedBy }).render(true);
    return;
  }
  const ask = { merchantUuid: asked.merchant.uuid, actorUuid: asked.actor.uuid, itemUuid: String(data.itemUuid),
    itemName: String(data.itemName ?? "").slice(0, 200), requestedBy };
  await ChatMessage.create({
    speaker: { alias: asked.merchant.name },
    whisper: (game.users?.filter?.(u => u.isGM) ?? []).map(u => u.id),
    flags: { [GB_ID]: { orderAsk: ask } },
    content: gbOrderAskCard({ actor: asked.actor.name, shop: asked.merchant.name, item: ask.itemName,
      priceGp: Number(data.priceGp) || 0, days: Number(data.days) || 0 })
  });
}

/**
 * The GM's card for a named order (E11). Pure but for the words.
 * @returns {string}
 */
function gbOrderAskCard({ actor, shop, item, priceGp, days, answered = "" }) {
  const esc = gbEscapeHtml;
  const line = gbCount("Order.Ask.Line", days, { actor: esc(actor), shop: esc(shop), item: esc(item), price: esc(gbMoneyText(priceGp)) });
  const buttons = answered ? `<p><i>${esc(answered)}</i></p>` : `<p class="gb-order-ask-buttons">
    <button type="button" data-gb-order-ask="accept">${esc(gbT("Order.Ask.Accept"))}</button>
    <button type="button" data-gb-order-ask="price">${esc(gbT("Order.Ask.Price"))}</button>
    <button type="button" data-gb-order-ask="decline">${esc(gbT("Order.Ask.Decline"))}</button></p>`;
  return `<div class="grand-bazaar-report gb-order-ask"><p class="gb-order-ask-head">${esc(gbT("Order.Ask.Head", { shop }))}</p><p>${line}</p>${buttons}</div>`;
}

/** The buttons on that card, for a GM: each answers once and the card says how. */
function gbWireOrderAsk(message, html) {
  const ask = message?.flags?.[GB_ID]?.orderAsk;
  const el = typeof html?.querySelector === "function" ? html : html?.[0];
  if (!ask || !el) return;
  if (!game.user?.isGM) { el.querySelector(".gb-order-ask-buttons")?.remove(); return; }
  for (const btn of el.querySelectorAll("[data-gb-order-ask]")) btn.addEventListener("click", async (ev) => {
    ev.preventDefault();
    const merchant = await fromUuid(ask.merchantUuid), actor = await fromUuid(ask.actorUuid);
    if (!merchant || !actor) return;
    const how = btn.dataset.gbOrderAsk;
    const spend = (key, data = {}) => message.update({ content: message.content.replace(/<p class="gb-order-ask-buttons">[\s\S]*?<\/p>/, `<p><i>${gbEscapeHtml(gbT(key, data))}</i></p>`), [`flags.${GB_ID}.orderAsk`]: null });
    if (how === "decline") {
      gbTellDeclined(ask.requestedBy, "Order.Declined", { shop: merchant.name });
      await spend("Order.Ask.Declined");
      return;
    }
    const dialog = new GBOrderDialog({ merchant, actor, requestedBy: ask.requestedBy, chosen: ask.itemUuid });
    if (how === "price") { await spend("Order.Ask.Priced"); dialog.render(true); return; }
    if (await dialog.placeNow()) await spend("Order.Ask.Accepted");
    else { await spend("Order.Ask.Priced"); dialog.render(true); }
  });
}

/**
 * A player names what they want (E11, the owner's pick A): the shop's list of
 * what it could send for, searched, with the quote, and one button that asks.
 * Their own window; nothing is charged until the GM accepts.
 */
function gbOpenOrderAsk(merchant, actor) {
  if (!merchant || !actor) return null;
  return new GBOrderDialog({ merchant, actor, asking: true }).render(true);
}

/**
 * What this shop could plausibly send for.
 *
 * The gates themselves live in order.js, where they are tested. This resolves
 * the settlement's ceiling and hands them the theme's types.
 *
 * @param {object[]} entries  catalogue rows
 * @param {object} theme
 * @param {string} wealth
 * @returns {object[]}
 */
function gbOrderableFrom(entries, theme, wealth) {
  const ceiling = gbWealthTable()[wealth]?.maxRarity ?? "legendary";
  return gbOrderable(entries, theme?.itemTypes, ceiling, theme?.subtypes ?? null);
}

/**
 * The rows whose name holds what the GM typed, any case; all of them for nothing typed.
 * @param {object[]} rows
 * @param {string} query
 */
function gbOrderFilter(rows, query) {
  const q = String(query ?? "").trim().toLowerCase();
  return q ? (rows ?? []).filter(r => String(r?.name ?? "").toLowerCase().includes(q)) : [...(rows ?? [])];
}

/**
 * The rarest thing a place can source, as words for the Order window's line
 * ("A City can source up to very rare"), never the rarity's id. Lower case, as
 * it sits mid-sentence: the treasure ledger's own words for each rarity.
 * @param {string} rarity
 * @returns {string}
 */
function gbOrderCeilingWord(rarity) {
  if (!rarity) return "";
  const key = GB_LEDGER_RARITY_KEYS[rarity];
  return key ? gbT(key) : (CONFIG.DND5E?.itemRarity?.[rarity] ?? String(rarity));
}

class GBOrderDialog extends GBOrderHbs(GBOrderAppV2) {
  static DEFAULT_OPTIONS = {
    // 0.169.2: one window per request ({id} is filled per window), so a second order no longer replaces the first.
    id: "grand-bazaar-order-{id}",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Order.Window", icon: "fas fa-scroll", resizable: true },
    position: { width: 580, height: 560 },
    classes: ["grand-bazaar", "gb-dialog", "gb-order"],
    actions: { place: GBOrderDialog.#onPlace }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/order.hbs" } };

  /** As tall as what is in it (0.150.0): it opened far taller. */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFitToContent(this);
  }

  constructor(options = {}) {
    super(options);
    this.merchant = options.merchant ?? null;
    this.actor = options.actor ?? null;
    this.chosen = null;
    this.rows = null;
    // Who asked, so a window closed without an order tells them (0.135.0):
    // their "Waiting on the GM" otherwise waited for good.
    this.requestedBy = options.requestedBy ?? null;
    this.placed = false;
    // A player naming a thing for the GM to answer (E11), and the thing a GM's answer starts on.
    this.asking = !!options.asking;
    this.chosen = options.chosen ?? null;
    // What the GM typed to find a name in a list that can run to thousands.
    this.filter = "";
    this.filterTimer = null;
  }

  _onClose(options) {
    super._onClose?.(options);
    if (!this.placed && !this.asking) gbTellDeclined(this.requestedBy, "Order.Declined", { shop: this.merchant?.name ?? "" });
  }

  async _prepareContext() {
    const shop = gbShopData(this.merchant) ?? {};
    const theme = gbAllThemes(gbSetting("themeOverrides", {})).find(t => t.id === shop.themeId) ?? null;

    await this.#loadRows(theme, shop);

    const picked = this.rows.find(r => r.uuid === this.chosen) ?? null;
    const standing = gbStandingAt(this.merchant, this.actor);
    const quote = picked
      ? gbOrderQuote({ priceGp: picked.priceGp, rarity: picked.rarity, wealth: shop.dials?.wealth, standing })
      : null;

    return {
      shopName: this.merchant?.name ?? "",
      actorName: this.actor?.name ?? "",
      wealth: gbWealthTable()[shop.dials?.wealth] ? gbTierLabel(shop.dials.wealth) : "",
      ceiling: gbOrderCeilingWord(gbWealthTable()[shop.dials?.wealth]?.maxRarity),
      // Capped, because a metropolis catalogue is thousands of rows and a
      // select with thousands of options is not a choice, it is a wall.
      rows: gbOrderFilter(this.rows, this.filter).slice(0, 400).map(r => ({
        uuid: r.uuid, name: r.name, priceGp: r.priceGp,
        selected: r.uuid === this.chosen
      })),
      tooMany: Math.max(0, gbOrderFilter(this.rows, this.filter).length - 400),
      filter: this.filter,
      noMatch: !!this.filter.trim() && !gbOrderFilter(this.rows, this.filter).length,
      picked: picked ? { name: picked.name, rarity: picked.rarity, priceGp: picked.priceGp } : null,
      quote,
      // gbPurseOf hands back a coin object, not a total; the gp figure comes
      // from gbCoinsToGp. Comparing the object to a number silently answers
      // false for a character carrying a thousand gold.
      canAfford: quote ? gbCoinsToGp(gbPurseOf(this.actor)) >= quote.depositGp : false,
      asking: this.asking,
      askLabel: gbT("Order.Ask.Button", { shop: this.merchant?.name ?? "" }),
      // A player whose compendiums show nothing can still ask the GM as before.
      askBare: this.asking && !this.rows.length,
      purseGp: gbCoinsToGp(gbPurseOf(this.actor))
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // The slip appears under the choice once there is a quote: grow to show it (V, 2026-11-26), never to shrink.
    if (context?.quote && !this.slipShown) { this.slipShown = true; gbFitToContent(this); }
    const find = this.element.querySelector('[name="filter"]');
    if (find) {
      // Typing redraws the list a moment after the last key, and the box keeps
      // its focus and caret through the redraw.
      if (this.filterFocus) { find.focus(); find.setSelectionRange?.(find.value.length, find.value.length); }
      find.addEventListener("input", (event) => {
        clearTimeout(this.filterTimer);
        this.filterTimer = setTimeout(() => {
          this.filter = String(event.target.value ?? "");
          this.filterFocus = true;
          this.render();
        }, 250);
      });
      find.addEventListener("blur", () => { this.filterFocus = false; });
    }
    const select = this.element.querySelector('[name="item"]');
    select?.addEventListener("change", (event) => {
      const uuid = event.target.value;
      if (!uuid || uuid === this.chosen) return;
      this.chosen = uuid;
      this.render();
    });
  }

  /** What this shop could send for, read once. */
  async #loadRows(theme = null, shop = null) {
    if (this.rows) return this.rows;
    shop ??= gbShopData(this.merchant) ?? {};
    theme ??= gbAllThemes(gbSetting("themeOverrides", {})).find(t => t.id === shop.themeId) ?? null;
    const { entries } = await gbBuildCatalog({ includeSpells: false, settingPack: gbActivePack() });
    this.rows = gbOrderableFrom(entries, theme, shop.dials?.wealth);
    return this.rows;
  }

  /** The GM's Accept on a player's card (E11): place the chosen thing without the window. */
  async placeNow() {
    await this.#loadRows();
    const row = this.rows.find(r => r.uuid === this.chosen);
    if (!row || this.placing) return false;
    this.placing = true;
    try { return await this.#place(row); } finally { this.placing = false; }
  }

  static async #onPlace() {
    if (this.asking) return this.#ask();
    const row = this.rows?.find(r => r.uuid === this.chosen);
    if (!row || this.placing) return;
    // Pressed once (0.153.0): a double click took two deposits for two orders.
    this.placing = true;
    try {
      if (!(await this.#place(row))) this.placing = false;
    } catch (err) {
      this.placing = false;
      throw err;
    }
  }

  /** Place the order for this row. @returns {Promise<boolean>} whether it was placed */
  async #place(row) {

    const shop = gbShopData(this.merchant) ?? {};
    const standing = gbStandingAt(this.merchant, this.actor);
    const quote = gbOrderQuote({ priceGp: row.priceGp, rarity: row.rarity, wealth: shop.dials?.wealth, standing });

    // The deposit is taken now, because that is the moment the decision is made
    // and an order nobody paid for is a promise nobody keeps.
    // gbChargeCommission is the one place a character pays a shop: it makes
    // change out of the purse rather than rebuilding it from a total, and it
    // credits the till, which a commission once forgot to do and simply
    // destroyed the money.
    if (!(await gbChargeCommission(this.actor, quote.depositGp, this.merchant))) {
      gbWarn("Order.CannotAfford", { deposit: quote.depositGp, actor: this.actor.name });
      return false;
    }

    const record = gbOrderRecord({
      id: foundry.utils.randomID(),
      actorUuid: this.actor.uuid, actorName: this.actor.name,
      merchantUuid: this.merchant.uuid, merchantName: this.merchant.name,
      itemUuid: row.uuid, itemName: row.name, rarity: row.rarity,
      quote,
      dueWorldTime: (game.time?.worldTime ?? 0) + quote.days * 86400
    });
    await gbEditOrders(list => [...list, record]);

    await ChatMessage.create({
      speaker: { alias: this.merchant.name },
      content: `<div class="grand-bazaar-report">${gbCount("Order.Card.Placed", quote.days, {
        shop: this.merchant.name, actor: this.actor.name, item: row.name,
        deposit: quote.depositGp, balance: quote.balanceGp
      })}</div>`
    });

    gbInfoCount("Order.Placed", quote.days, { item: row.name });
    if (this.requestedBy && this.requestedBy !== game.user?.id) gbTellUser(this.requestedBy, "info", "Order.Ask.AcceptedTell", { item: row.name, shop: this.merchant.name });
    this.placed = true;
    if (this.rendered) await this.close();
    return true;
  }

  /** A player's ask: the thing and its quote go to the GM as a card (E11). */
  async #ask() {
    const row = this.rows?.find(r => r.uuid === this.chosen);
    if (!row) { gbRequestOrder(this.merchant, this.actor); this.placed = true; return this.close(); }
    const shop = gbShopData(this.merchant) ?? {};
    const quote = gbOrderQuote({ priceGp: row.priceGp, rarity: row.rarity, wealth: shop.dials?.wealth, standing: gbStandingAt(this.merchant, this.actor) });
    const sent = gbAskGM(GB_MSG.ORDER_REQUEST, { merchantUuid: this.merchant.uuid, actorUuid: this.actor.uuid,
      itemUuid: row.uuid, itemName: row.name, priceGp: quote.priceGp, days: quote.days }, { asked: "Order.AskedFor", askedData: { item: row.name } });
    if (sent) { this.placed = true; await this.close(); }
  }
}

/**
 * Deliver whatever the clock has caught up with.
 *
 * The balance is taken on delivery rather than up front, so a party that comes
 * back broke gets a scene instead of a silent failure: the order waits, and the
 * card says so.
 *
 * @param {number} worldTime
 * @returns {Promise<number>}
 */
async function gbResolveDueOrders(worldTime) {
  if (!gbResponsibleGM()) return 0;
  // In the order list's queue: two ticks at once deliver (and charge) once, and
  // an order placed meanwhile waits to be written rather than being written over.
  return gbOneAtATime("orders", () => gbResolveDueOrdersNow(worldTime));
}

/** The deliveries themselves, holding the order list's queue. */
async function gbResolveDueOrdersNow(worldTime) {
  const list = gbAllOrders();
  const due = gbOrdersDue(list, worldTime);
  if (!due.length) return 0;

  let delivered = 0;
  for (const record of due) {
    try {
      const actor = await fromUuid(record.actorUuid);
      const merchant = await fromUuid(record.merchantUuid);
      // gbCatalogItemData, not fromUuid: a catalogue row can be a service, a
      // material or one of the module's own goods, and fromUuid answers null
      // for all three. Ordering an Amber took a deposit and then abandoned
      // itself, because "grand-bazaar.item.gem-amber" is a catalogue key.
      const source = await gbCatalogItemData(record.itemUuid);

      if (!actor || !source) {
        // Nothing to hand over, so the deposit goes back: the shop took money
        // for something it turned out not to be able to get. Abandoning it in
        // silence, which is what this did, is the shop keeping the money and
        // nobody being told.
        record.state = "abandoned";
        // Refunded, not paid from the till (0.153.0): a till that could not
        // cover it refused, and the card still said the deposit came back.
        if (actor && record.depositGp > 0) await gbRefundCommission(actor, record.depositGp, merchant);
        await ChatMessage.create({
          speaker: { alias: record.merchantName },
          whisper: ChatMessage.getWhisperRecipients("GM"),
          content: `<div class="grand-bazaar-report">${gbT("Order.Card.Lost", {
            item: record.itemName, actor: record.actorName, deposit: record.depositGp
          })}</div>`
        });
        continue;
      }

      if (gbCoinsToGp(gbPurseOf(actor)) < record.balanceGp) {
        // Not a failure and not a loss: it sits on the shelf with their name on
        // it. Said once, rather than every tick, by moving the clock forward.
        record.dueWorldTime = (Number(worldTime) || 0) + 86400;
        await ChatMessage.create({
          speaker: { alias: record.merchantName },
          whisper: ChatMessage.getWhisperRecipients("GM"),
          content: `<div class="grand-bazaar-report">${gbT("Order.Card.Unpaid", {
            item: record.itemName, actor: record.actorName, balance: record.balanceGp
          })}</div>`
        });
        continue;
      }

      await gbChargeCommission(actor, record.balanceGp, merchant);
      await actor.createEmbeddedDocuments("Item", [source]);
      record.state = "delivered";
      delivered++;

      await ChatMessage.create({
        speaker: { alias: record.merchantName },
        content: `<div class="grand-bazaar-report">${gbT("Order.Card.Arrived", {
          shop: record.merchantName, actor: record.actorName,
          item: record.itemName, balance: record.balanceGp
        })}</div>`
      });
    } catch (err) {
      console.error(`Angel's Emporium | delivering ${record?.itemName} failed:`, err);
    }
  }

  await gbSaveOrders(list);
  return delivered;
}

function gbRegisterOrderHooks() {
  Hooks.on("renderChatMessageHTML", (message, html) => { try { gbWireOrderAsk(message, html); } catch (err) { console.warn("Angel's Emporium | order card:", err); } });
  gbOnGMHook("updateWorldTime", (worldTime) => {
    gbResolveDueOrders(worldTime).catch(err =>
      console.error("Angel's Emporium | delivering orders failed:", err));
  });
}

Object.assign(globalThis, { GBOrderDialog, gbOrderFilter });

(globalThis.GB_RAN ??= new Set()).add("scripts/order-ui.js");
