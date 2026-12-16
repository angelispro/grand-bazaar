/**
 * grand-bazaar | sell-ui.js
 *
 * Selling at the counter, start to finish.
 *
 * The owner's rule, 2026-09-27. A shop offers its own rate for something (half
 * the list at most shops). The party can take it, or haggle: a win climbs to
 * 55, 65 and 70 per cent of the list, and a miss at any rung leaves the offer
 * where it stood. The shop is then done haggling for the day, but the party can
 * still sell at the price it reached. Taking the offer finishes the sale here:
 * the item goes onto the shop's shelf, the gold into the character's coins.
 *
 * Until v0.82 this file only argued the price. The sale itself was left to Item
 * Piles' own Sell tab and a Pay button settled the difference, so a player
 * pressing Sell and winning the argument kept the sword and was paid only the
 * extra. Seen at the table, and the reason the sale lives here now.
 *
 * The money comes from the shop's purse, which is not coin on the shop: a
 * figure (see gbShopPurseGp) that refills each day and that a thief cannot take.
 */

/** A haggle over a sale, asked of the GM. */
GB_MSG.SELL_REQUEST = "sellRequest";

/** Taking the offer, asked of the GM, who is the one who can move the goods. */
GB_MSG.SALE_REQUEST = "saleRequest";

/**
 * What a shop offers for something, as a fraction of list.
 *
 * Read off the merchant rather than assumed: a fence pays well, a pawnbroker
 * badly, and every sale opens here.
 *
 * @param {Actor} merchant
 * @returns {number}
 */
function gbSellModifier(merchant, item = null) {
  // For an item, what Item Piles' own Sell tab pays for it, as a share of its
  // list price: the shop's base rate, its theme's keenness for that kind of
  // thing and its standing with the seller (playtest, 0.130.0). The counter read
  // only the base rate, so the tab paid 53.9 gp for a fang it offered 49 for.
  const api = game.itempiles?.API;
  const merchantToIp = typeof api?.isItemPileMerchant !== "function" || api.isItemPileMerchant(merchant);
  if (item && merchantToIp) {
    const list = gbPriceToGp(item.system?.price);
    const paid = list > 0 ? gbItemPilesPriceGp(item, { seller: item.parent ?? null, buyer: merchant }) : null;
    if (paid > 0) return Math.round((paid / list) * 10000) / 10000;
    // Item Piles will not buy it (cantBeSoldToMerchants, free, a modifier of
    // nothing): neither will the counter (review, 0.130.0).
    if (paid === 0) return 0;
  }
  const mod = Number(foundry.utils.getProperty(merchant, `flags.${GB_IP}.data.sellPriceModifier`));
  return Number.isFinite(mod) && mod > 0 ? mod : 0.5;
}

/**
 * What Item Piles itself charges or pays for one of an item, in gp: the price a
 * player sees in the shop window, with every modifier it applies. Null when
 * Item Piles cannot say (absent, or the actor is no merchant).
 *
 * @param {Item} item
 * @param {{seller: Actor|null, buyer: Actor|null}} parties
 * @returns {number|null}
 */
function gbItemPilesPriceGp(item, { seller = null, buyer = null } = {}) {
  const api = game.itempiles?.API;
  if (!item || typeof api?.getPricesForItem !== "function") return null;
  try {
    const prices = api.getPricesForItem(item, { seller, buyer, quantity: 1 }) ?? [];
    const main = prices.find(p => p?.primary) ?? prices[0];
    const gp = Number(main?.baseCost);
    return Number.isFinite(gp) ? gp : null;
  } catch (err) {
    return null;
  }
}

/** Today, as a whole number of days: the offer and the purse both run by it. */
function gbSellDay() {
  const perDay = typeof gbSecondsPerDay === "function" ? Number(gbSecondsPerDay()) || 86400 : 86400;
  return Math.floor((Number(game.time?.worldTime) || 0) / perDay);
}

/**
 * A shop's purse: what it can pay sellers today, and how much of that is left.
 *
 * @param {Actor} merchant
 * @returns {{size: number, left: number}}
 */
function gbShopPurse(merchant) {
  const shop = gbShopData(merchant) ?? {};
  const size = gbShopPurseGp({ wealth: shop.dials?.wealth, themeId: shop.themeId }, gbHaggleRules());
  return { size, left: gbPurseLeft(size, shop.purse ?? null, gbSellDay()) };
}

/**
 * The offer on the table for one of an item at a shop, today, and what a won
 * haggle would make it.
 *
 * @param {Actor} merchant
 * @param {Item} item  the seller's own
 * @returns {object}
 */
function gbSellOffer(merchant, item) {
  const config = gbHaggleRules();
  const listGp = gbPriceToGp(item?.system?.price);
  const state = gbSellOfferState(foundry.utils.getProperty(item, `flags.${GB_ID}.sellOffer`) ?? null,
    merchant?.uuid, gbSellDay());
  // The rate the day's first haggle was quoted on, else today's (gbSellModifier).
  const rate = state.rate ?? gbSellModifier(merchant, item);
  const purse = gbShopPurse(merchant);
  const locked = gbHaggleIsLocked(merchant);
  if (!(rate > 0)) {
    return { listGp, rate: 0, rung: 0, done: true, gp: 0, percent: 0, next: null, nextGp: null, nextPercent: null,
      ceilingGp: null, locked, purseLeft: purse.left, affordable: false, refused: true };
  }
  // Never more than the shop would charge this character for the same thing
  // (review, 0.130.0): keenness and standing under the ladder let a haggled
  // sale beat the shelf price, and buying and selling back turned a profit.
  const shelf = gbItemPilesPriceGp(item, { seller: merchant, buyer: item?.parent ?? null });
  const ceilingGp = shelf > 0 ? shelf : null;
  const capped = (v) => (ceilingGp === null ? v : Math.min(v, ceilingGp));
  // Held to the shelf when there is one, else to list (gbSellShare).
  const max = ceilingGp === null ? 1 : Infinity;
  const share = (gp) => (listGp > 0 ? Math.round((gp / listGp) * 100) : 0);
  const gp = capped(gbSellOfferGp(listGp, rate, state.rung, config, max));
  let next = state.done ? null : gbSellNextRung(rate, state.rung, config, max);
  let nextGp = next === null ? null : capped(gbSellOfferGp(listGp, rate, next, config, max));
  if (nextGp !== null && !(nextGp > gp)) { next = null; nextGp = null; }
  // Whether any rung above would pay more, a miss or not: the counter's "as
  // high as they go" against "held" (review, 0.131.2).
  const climb = gbSellNextRung(rate, state.rung, config, max);
  const top = climb === null || !(capped(gbSellOfferGp(listGp, rate, climb, config, max)) > gp);
  return {
    listGp, rate, rung: state.rung, done: state.done, gp,
    percent: share(gp),
    next, nextGp,
    nextPercent: nextGp === null ? null : share(nextGp),
    ceilingGp,
    // The share cap every rung was read at, for whatever climbs from here.
    max,
    top,
    locked,
    purseLeft: purse.left,
    affordable: gp <= purse.left
  };
}

/**
 * The line a shop would refuse this item with at its counter, or null when it
 * would buy it: the same screen the sale itself runs (playtest, 0.130.0: the
 * counter offered 2.5 gp for a scroll stolen off its own shelf, then refused).
 *
 * @param {Actor} merchant
 * @param {Item} item
 * @returns {string|object|null}
 */
function gbCounterRefusal(merchant, item) {
  if (!merchant || !item) return null;
  const screened = gbScreenSale(
    [{ name: item.name, record: foundry.utils.getProperty(item, `flags.${GB_ID}.stolen`) ?? null }],
    { merchantUuid: merchant.uuid, launders: gbMerchantLaunders(merchant), worldTime: game.time?.worldTime ?? 0 },
    gbStolenRules()
  );
  if (!screened.allow) return screened.blocked[0]?.line ?? { key: "Stolen.Refused", data: { buyer: merchant.name } };
  return gbSellModifier(merchant, item) === 0 ? { key: "Sell.WontBuy", data: { shop: merchant.name } } : null;
}

/**
 * What a character could sell here: priced, and not a service. You cannot sell
 * a shop its own night's lodging back.
 *
 * @param {Actor} actor
 * @returns {Item[]}
 */
function gbSellable(actor) {
  return (actor?.items?.contents ?? [])
    // Never an unidentified one: its offer would tell the seller what it is.
    .filter(i => gbPriceToGp(i.system?.price) > 0 && !gbIsServiceStock(i) && i.system?.identified !== false)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * How many priced things the counter leaves out because they are not yet
 * identified. Left out without a word, a pack of them read as "nothing this
 * shop would put a price on" (0.135.0).
 * @param {Actor} actor
 * @returns {number}
 */
function gbUnsellableUnidentified(actor) {
  return (actor?.items?.contents ?? [])
    .filter(i => i.system?.identified === false && gbPriceToGp(i.system?.price) > 0).length;
}

/** Everyone a sale concerns: the GMs, and whoever owns the seller. */
function gbSellWitnesses(actor, extra = []) {
  const told = new Set(ChatMessage.getWhisperRecipients("GM").map(u => u.id));
  // A character everyone owns by default would tell the whole table (review,
  // 0.130.0): then only those who own it in their own right, or play it.
  const OWNER = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const byDefault = (Number(actor?.ownership?.default) || 0) >= OWNER;
  for (const user of game.users ?? []) {
    if (!actor?.testUserPermission?.(user, "OWNER")) continue;
    if (byDefault && !user.isGM && (Number(actor.ownership?.[user.id]) || 0) < OWNER
        && !(user.character && user.character.id === actor.id)) continue;
    told.add(user.id);
  }
  for (const id of extra ?? []) if (id) told.add(String(id));
  return [...told];
}

/**
 * A player asking to haggle over a sale. Runs on their client and writes
 * nothing.
 *
 * Its own message, not the buy side's: gbOnHaggleRequest looks the item up on
 * the merchant, because when you are buying the thing is on the shelf. When you
 * are selling it is in your own pack, so that lookup found nothing and a player
 * pressing Sell got no prompt, no GM and no warning.
 *
 * @param {Actor} merchant
 * @param {Item} item   the seller's own
 * @param {Actor} actor
 * @returns {boolean} whether it was asked
 */
function gbRequestSell(merchant, item, actor, { from = null } = {}) {
  if (!merchant || !item || !actor) return false;

  if (gbHaggleIsLocked(merchant)) {
    gbWarn("Haggle.DoneForToday");
    return false;
  }
  if (gbResponsibleGM()) {
    gbPromptSell({ merchant, item, actor, requestedBy: game.user.id })
      .catch(err => console.error("Angel's Emporium | the sale haggle failed:", err));
    return true;
  }
  return gbAskGM(GB_MSG.SELL_REQUEST, { merchantUuid: merchant.uuid, itemId: item.id, actorUuid: actor.uuid, ...(from === "stash" ? { from } : {}) },
    { asked: "Sell.Asked", askedData: { item: item.name } });
}

/**
 * The GM's side of that. The item is looked up on the SELLER, which is the
 * whole difference from the haggle path.
 *
 * @param {object} data
 */
async function gbOnSellRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.SELL_REQUEST) return;
  const asked = await gbFromRequest(data, senderId);
  // A haggle over the stash's thing (0.180.0): the item is the party's, the haggler the hero who asked.
  const stash = data.from === "stash" && asked && typeof gbStashFor === "function" ? gbStashFor(asked.actor, asked.user) : null;
  if (data.from === "stash" && !stash) return;
  const item = stash ? stash.items?.get(data.itemId) : asked?.actor?.items?.get(data.itemId);
  if (!asked?.merchant || !item) return;
  // A shop that is open, and not done haggling today, asked here too (0.153.0).
  if (gbShopRefusal(asked.merchant)) { gbTellUser(asked.user.id, "warn", "Shop.NotOpen", { shop: asked.merchant.name }); return; }
  if (gbHaggleIsLocked(asked.merchant)) { gbTellUser(asked.user.id, "warn", "Haggle.DoneForToday"); return; }
  await gbPromptSell({ merchant: asked.merchant, item, actor: asked.actor, requestedBy: asked.user.id });
}

/**
 * Items being haggled over right now, by seller and item. One haggle at a
 * time per item, and no sale while one is open: found live, the counter brings
 * its Haggle button back after a minute, so a GM slow to answer got a second
 * prompt for an item whose first roll was still pending.
 */
const GB_SELL_ASKING = new Set();

/** @returns {string} the key an item is haggled over under */
function gbSellAskKey(actor, item) {
  return `${actor?.uuid}:${item?.id}`;
}

/**
 * Ask the GM for a DC and a skill, then roll for the next rung. Every haggle,
 * the first and every push after it, comes through here: the DC is the GM's to
 * set, and the box starts at a suggestion.
 *
 * @param {object} args
 */
async function gbPromptSell({ merchant, item, actor, requestedBy = null }) {
  const key = gbSellAskKey(actor, item);
  if (GB_SELL_ASKING.has(key)) {
    gbTellUser(requestedBy ?? game.user.id, "warn", "Sell.Pending", { item: item.name });
    return;
  }
  GB_SELL_ASKING.add(key);
  try {
    await gbAskSell({ merchant, item, actor, requestedBy });
  } finally {
    GB_SELL_ASKING.delete(key);
  }
}

/** The prompt and the roll, while gbPromptSell holds the item. */
async function gbAskSell({ merchant, item, actor, requestedBy }) {
  const offer = gbSellOffer(merchant, item);
  if (offer.next === null || offer.locked) {
    gbTellUser(requestedBy ?? game.user.id, "warn", offer.locked ? "Haggle.DoneForToday" : "Sell.NoHigher",
      { shop: merchant.name, item: item.name });
    return;
  }

  const shop = gbShopData(merchant) ?? {};
  const config = gbHaggleRules();
  const keeperAdj = gbKeeperHaggleAdjustment(shop.keeper);
  const standing = gbStandingAt(merchant, actor);
  const suggestedSkill = gbHaggleSkill(shop.themeId, gbIsSw5e());
  // Each rung above the first is harder by the same step the buy side uses.
  const dcFor = (skill) => gbSuggestedSellDC(
    { sellMod: offer.rate, wealth: shop.dials?.wealth, priceGp: offer.gp, keeperAdj, standing, skill }, config)
    + (offer.next - 1) * (Number(config.rungDC) || 0);

  const skills = gbHaggleSkillChoices(gbIsSw5e())
    .map(k => {
      const label = CONFIG.DND5E.skills[k]?.label ?? k;
      const note = k === "itm" ? ` ${gbT("Haggle.Skill.Intimidation", { dc: dcFor(k) })}`
                 : k === "dec" ? ` ${gbT("Haggle.Skill.Deception", { dc: dcFor(k) })}`
                 : "";
      return `<option value="${k}" ${k === suggestedSkill ? "selected" : ""}>${label}${note}</option>`;
    })
    .join("");

  const suggestedDC = dcFor(suggestedSkill);
  // Let the keeper answer (0.180.0): a player's ask over something cheap rolls at the suggestion, the GM told and free
  // to step in.
  if (requestedBy && requestedBy !== game.user?.id && gbKeeperAnswers(offer.listGp)) {
    const answered = await gbKeeperAnswer({ merchant, actor, item, dc: suggestedDC, skill: suggestedSkill, kind: "sell", priceGp: offer.listGp });
    if (answered) {
      await gbResolveSell({ merchant, item, actor, dc: suggestedDC, skill: suggestedSkill, requestedBy });
      return;
    }
  }

  // Across the counter (audit 2026-12-11): the buy side's counter, its mood and its odds, with the GM's half; it was a
  // plain form with "DC" and "Skill" in English and no odds.
  const manner = shop.keeper?.name ? gbEscapeHtml(gbT("Counter.Manner", { keeper: shop.keeper.name, manner: (shop.keeper.manner?.label ?? "").toLowerCase(), line: shop.keeper.manner?.line ?? "" })) : "";
  const content = gbCounterHtml({
    merchant, actor, mode: "haggle",
    thing: `<b>${gbEscapeHtml(item.name)}</b><small>${gbEscapeHtml(gbT("Counter.Offers", { price: gbMoneyText(offer.gp) }))}</small>`,
    judge: { dcId: "gb-sell-dc", dc: suggestedDC, skillId: "gb-sell-skill", skill: suggestedSkill, skillsHtml: skills,
             manner: [manner, gbEscapeHtml(gbT("Counter.Suggested.Sell"))].filter(Boolean).join(" ") },
    stakes: gbEscapeHtml(gbT("Sell.Offer", {
      offer: offer.gp, percent: offer.percent, list: offer.listGp, next: offer.nextGp, nextPercent: offer.nextPercent
    }))
  });

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: gbT("Sell.Window", { shop: merchant.name }), icon: "fas fa-hand-holding-dollar" },
    ...gbCounterDialogOptions(actor),
    content,
    buttons: [
      { action: "roll", label: gbT("Counter.Roll"), default: true,
        callback: (event, button) => ({
          dc: Number(button.form.elements.dc.value) || suggestedDC,
          skill: button.form.elements.skill.value
        }) },
      { action: "decline", label: gbT("Counter.NotToday"), callback: () => false }
    ],
    rejectClose: false
  });

  if (!result) {
    // Said to whoever asked, so their counter is not left waiting on nothing.
    if (requestedBy && requestedBy !== game.user.id) gbTellUser(requestedBy, "info", "Sell.Declined", { shop: merchant.name });
    return;
  }
  await gbResolveSell({ merchant, item, actor, dc: result.dc, skill: result.skill, requestedBy });
}

/**
 * Roll for the next rung, and write where the offer landed onto the seller's
 * item: the offer is theirs to take, today, at this shop.
 *
 * @param {object} args
 * @returns {Promise<object|null>} gbSellHaggle's result, or null
 */
async function gbResolveSell({ merchant, item, actor, dc, skill, requestedBy = null }) {
  const before = gbSellOffer(merchant, item);
  if (before.next === null) return null;

  const total = await gbRollSkillCheck({
    actor, skill, dc, requestedBy,
    label: gbT("Sell.RollLabel", { item: item.name, shop: merchant.name })
  });
  if (total === null) {
    gbWarn("Haggle.RollEmpty");
    return null;
  }

  const config = gbHaggleRules();
  const result = gbSellHaggle({ total, dc, rung: before.rung, rate: before.rate, max: before.max }, config);
  await item.update({
    [`flags.${GB_ID}.sellOffer`]: { shopUuid: merchant.uuid, day: gbSellDay(), rung: result.rung, done: result.done, rate: before.rate }
  });
  // A miss ends the haggling here for the day. Selling stays open: see the top of this file.
  if (result.locksShop) await gbLockHaggling(merchant);

  // The offer as the counter now shows it: the day's rate, capped at the shelf.
  const after = gbSellOffer(merchant, item);
  const line = gbSellCardLine(result, {
    item: item.name, shop: merchant.name, list: before.listGp,
    gp: after.gp,
    percent: after.percent
  });
  const skillLabel = CONFIG.DND5E.skills[skill]?.label ?? skill;

  // The total, again, where a script can read it in any language: the Rolls
  // rehearsal holds it against the number the Epic Roll showed.
  await ChatMessage.create(gbRehearsalMessage(merchant, {
    speaker: { alias: merchant.name },
    whisper: gbSellWitnesses(actor, [requestedBy]),
    content: `
      <div class="grand-bazaar-report" data-gb-check="sell" data-gb-total="${total}" data-gb-moment="verdict" data-gb-verdict="${gbInkVerdict(result.outcome)}" data-gb-margin="${(Number(total) || 0) - (Number(dc) || 0)}" data-gb-scale-left="${gbEscapeHtml(actor.name)}" data-gb-scale-right="${gbEscapeHtml(merchant.name)}">
        ${gbT(line.key, line.data)}
        <div class="gb-report-meta">${gbT("Sell.Meta", { actor: actor.name, skill: skillLabel, total, dc })}</div>
      </div>`
  }));

  await gbRecordOutcome({ merchant, actor, kind: "haggle", outcome: result.outcome, skill });
  await gbRecordEvent({
    kind: "haggle", actorName: actor?.name, actorUuid: actor?.uuid,
    shopName: merchant?.name, shopUuid: merchant?.uuid, itemName: item?.name,
    outcome: result.outcome,
    detail: gbT(line.key, line.data), gp: 0
  });
  return result;
}

/**
 * Take the offer. The GM's client does the moving, because only it may write
 * the shop, so a player's press is a request.
 *
 * @param {Actor} merchant
 * @param {Item} item
 * @param {Actor} actor
 * @returns {boolean} whether it was asked
 */
function gbRequestSale(merchant, item, actor, { from = null } = {}) {
  // One item, or the counter's ticked lines (0.149.0): [{ itemId, qty }].
  const lines = Array.isArray(item) ? gbSellLines({ lines: item }) : item ? [{ itemId: item.id, qty: 1 }] : [];
  if (!merchant || !lines.length || !actor) return false;
  const data = { kind: GB_MSG.SALE_REQUEST, merchantUuid: merchant.uuid, actorUuid: actor.uuid, lines, userId: game.user.id, from };
  if (gbResponsibleGM()) {
    gbCompleteSale(data).catch(err => console.error("Angel's Emporium | the sale failed:", err));
    return true;
  }
  return gbAskGM(GB_MSG.SALE_REQUEST, { merchantUuid: data.merchantUuid, actorUuid: data.actorUuid, lines, ...(from === "stash" ? { from } : {}) });
}

/**
 * The rows Tick all shown ticks (audit 2026-12-11): those the counter shows now (its kind chip and worn line already
 * chose the rows) that the find box also leaves in view, and the shop would buy. Pure.
 * @param {Array<{id: string, refused?: boolean, find?: string}>} rows
 * @param {string} find
 * @returns {string[]}
 */
function gbSellShownIds(rows, find = "") {
  const q = String(find ?? "").trim().toLowerCase();
  return (rows ?? []).filter(r => r && !r.refused && (!q || String(r.find ?? "").includes(q))).map(r => r.id);
}

/** Whether every row Tick all shown would tick is ticked already. Pure. */
function gbSellAllShownTicked(rows, find = "") {
  const ids = new Set(gbSellShownIds(rows, find));
  return ids.size > 0 && (rows ?? []).filter(r => ids.has(r.id)).every(r => r.ticked);
}

/**
 * What a sale request asks to sell: its lines, each item once and at least one
 * of it, or the one item a request named before there were lines. Pure.
 *
 * @param {{itemId?: string, lines?: Array<{itemId: string, qty?: number}>}} data
 * @returns {Array<{itemId: string, qty: number}>}
 */
function gbSellLines(data) {
  const asked = Array.isArray(data?.lines) ? data.lines : data?.itemId ? [{ itemId: data.itemId, qty: 1 }] : [];
  const seen = new Set();
  const out = [];
  for (const line of asked) {
    const itemId = String(line?.itemId ?? "");
    if (!itemId || seen.has(itemId)) continue;
    seen.add(itemId);
    out.push({ itemId, qty: Math.max(1, Math.floor(Number(line?.qty) || 1)) });
  }
  return out;
}

/** The GM's side of taking an offer. */
async function gbOnSaleRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.SALE_REQUEST) return;
  const asked = await gbFromRequest(data, senderId);
  if (asked) await gbCompleteSale({ ...data, userId: asked.user.id });
}

/**
 * The sale: each line's goods onto the shop's shelf, the offer into the
 * seller's coins, and the shop's purse lighter by as much. A request names one
 * item, or several lines from the counter's ticks (0.149.0), each sold in turn
 * at its own offer; one card says what went.
 *
 * One seller's sale at a time, so a second press while the first is moving
 * the goods finds them already sold rather than selling them twice. And one
 * sale at a time at a shop (0.180.0): two players selling to one shop at once
 * each read the day's purse before the other's goods had moved, so together
 * they could spend more than it held, or one wrote over the other's spending.
 * The purse is read inside the shop's turn and taken before the goods move,
 * and given back when they do not.
 *
 * From the party's stash (0.180.0, idea 7 look A): `from: "stash"` sells the
 * stash's things for the party. The goods leave the stash, the coins go into
 * it, and the character who asked is named on the card and in the stash's log.
 *
 * @param {{merchantUuid: string, actorUuid: string, itemId?: string, lines?: Array<{itemId: string, qty: number}>, userId?: string, from?: string|null}} data
 * @returns {Promise<{gp: number}|null>} the total paid, or null when nothing sold
 */
function gbCompleteSale({ merchantUuid, actorUuid, itemId = null, lines = null, userId = null, from = null }) {
  return gbOneAtATime(`sale:${actorUuid}`, async () => {
    const shopAt = await fromUuid(merchantUuid);
    // The stash's things are one pack for the whole party: one of its sales at a time too.
    const stashTurn = (task) => (from === "stash" ? gbOneAtATime("sale:party-stash", task) : task());
    return stashTurn(() => gbOneAtATime(`sale-shop:${shopAt?.uuid ?? merchantUuid}`, async () => {
    const tell = (level, key, data = null) => gbTellUser(userId ?? game.user.id, level, key, data);
    const merchant = await fromUuid(merchantUuid);
    const hero = await fromUuid(actorUuid);
    // Whose goods and whose coins: the character's own, or the party's stash, which only a hero of the party may use.
    let actor = hero;
    if (from === "stash") {
      actor = typeof gbStashFor === "function" ? gbStashFor(hero, game.users?.get?.(String(userId ?? "")) ?? game.user) : null;
      if (hero && !actor) { tell("warn", "Stash.NotYours"); return null; }
    }
    const asked = gbSellLines({ itemId, lines });
    if (!merchant || !actor || !asked.length) {
      tell("warn", "Sell.Gone");
      return null;
    }
    // Sold only to one of our shops, and one that is open (0.153.0).
    const refused = gbShopRefusal(merchant);
    if (refused) {
      if (refused === "notShop") console.warn(`Angel's Emporium | a sale named ${merchant.name} as the shop, which is no shop. Nothing was sold.`);
      else tell("warn", "Shop.NotOpen", { shop: merchant.name });
      return null;
    }

    /** The day's purse, read now (inside the shop's turn) and moved by `delta`: taken before the goods move, given back if they do not. */
    const spend = async (delta) => {
      const day = gbSellDay();
      const record = gbShopData(merchant)?.purse ?? null;
      const spent = Math.max(0, (record && Number(record.day) === day ? Number(record.spent) || 0 : 0) + delta);
      await merchant.update({ [`flags.${GB_ID}.shop.purse`]: { day, spent: Math.round(spent * 100) / 100 } });
    };

    const sold = [];
    let warned = false;
    for (const line of asked) {
      const item = actor.items?.get(line.itemId);
      if (!item) {
        tell("warn", "Sell.Gone");
        continue;
      }
      if (GB_SELL_ASKING.has(gbSellAskKey(actor, item))) {
        tell("warn", "Sell.Pending", { item: item.name });
        continue;
      }

      const offer = gbSellOffer(merchant, item);
      if (offer.refused) {
        tell("warn", "Sell.WontBuy", { shop: merchant.name });
        continue;
      }
      if (!(offer.gp > 0)) {
        tell("warn", "Main.NothingToSell");
        continue;
      }
      // Never more of a stack than is held.
      const qty = Math.min(line.qty, Math.max(1, Number(item.system?.quantity) || 1));
      const gp = Math.round(offer.gp * qty * 100) / 100;
      if (!offer.affordable || gp > offer.purseLeft) {
        tell("warn", "Sell.PurseShort", { shop: merchant.name, left: offer.purseLeft, gp });
        continue;
      }

      // Stolen goods at the counter get the same screen an Item Piles sale does.
      const screened = gbScreenSale(
        [{ name: item.name, record: foundry.utils.getProperty(item, `flags.${GB_ID}.stolen`) ?? null }],
        { merchantUuid: merchant.uuid, launders: gbMerchantLaunders(merchant), worldTime: game.time?.worldTime ?? 0 },
        gbStolenRules()
      );
      for (const note of screened.noticed) gbStolenToChat(merchant, note, false);
      if (!screened.allow) {
        for (const note of screened.blocked) {
          gbStolenToChat(merchant, note, true);
          await gbRecordEvent({ kind: "refused", actorName: actor.name, actorUuid: actor.uuid,
                                shopName: merchant.name, shopUuid: merchant.uuid, itemName: note.name,
                                detail: gbT(note.line) });
        }
        tell("warn", "Stolen.Refused", { buyer: merchant.name });
        continue;
      }

      const itemName = item.name;
      const itemType = item.type;
      // The purse is taken first (0.180.0), so a second sale waiting its turn reads what is left after this one.
      try { await spend(gp); } catch (err) {
        console.error("Angel's Emporium | the shop's purse could not be charged; nothing was sold:", err);
        tell("warn", "Sell.NotMoved", { item: itemName });
        continue;
      }
      const giveBack = async () => { try { await spend(-gp); } catch (err) { console.error("Angel's Emporium | the shop's purse could not be given back:", err); } };
      let moved;
      try {
        moved = await game.itempiles.API.transferItems(actor, merchant, [{ _id: item.id, quantity: qty }],
                                                       { interactionId: gbSaleMark(actor, hero) });
      } catch (err) {
        console.error("Angel's Emporium | the goods could not be moved:", err);
        moved = false;
      }
      // The one on the shelf is the shop's now, and carries no offer of the seller's.
      // Nothing moved (Item Piles refused, or a hook stopped it): nothing is paid
      // (review, 0.131.2: the answer was never read before the coins went).
      if (moved === false || (Array.isArray(moved) && !moved.length)) {
        await giveBack();
        tell("warn", "Sell.NotMoved", { item: itemName });
        continue;
      }
      const shelved = gbFindTransferred(merchant, moved, itemName);
      // 0.179.0: all or nothing. Coins that cannot be paid put the goods back, so a seller never loses an item unpaid.
      try {
        await gbAddCoins(actor, gbNormaliseCoins({ gp }));
      } catch (err) {
        console.error("Angel's Emporium | the coins for a sale could not be paid; putting the item back:", err);
        let back = false;
        try {
          if (shelved) back = (await game.itempiles.API.transferItems(merchant, actor, [{ _id: shelved.id, quantity: qty }], { interactionId: gbSaleMark(actor, hero) })) !== false;
        } catch (err2) { console.error("Angel's Emporium | the item could not be put back:", err2); }
        if (back) await giveBack();
        tell("warn", back ? "Sell.Unpaid" : "Sell.UnpaidStuck", { item: itemName, shop: merchant.name });
        continue;
      }
      sold.push({ name: itemName, qty, gp });

      // The goods and the coins have moved: what is left is bookkeeping, and no
      // one step of it failing may stop the rest (review, 0.130.0: a wanted
      // poster that threw left the shop never remembering the trade).
      const step = async (what, run) => {
        try { await run(); } catch (err) {
          console.error(`Angel's Emporium | the sale went through, but ${what} failed:`, err);
          // Said once to the GM whose client wrote it, so a purse that was not
          // charged is not found only in the console.
          if (!warned) { warned = true; gbWarn("Sell.Bookkeeping", { item: itemName }); }
        }
      };
      await step("clearing the shelf's offer", async () => {
        if (shelved && foundry.utils.getProperty(shelved, `flags.${GB_ID}.sellOffer`)) {
          await shelved.update({ [`flags.${GB_ID}.-=sellOffer`]: null });
        }
      });
      await step("the market ledger", () => gbRecordEvent({
        kind: "sell", actorName: actor.name, actorUuid: actor.uuid,
        shopName: merchant.name, shopUuid: merchant.uuid, itemName, qty, gp
      }));
      // A wanted item pays its premium here as on Item Piles' Sell tab (playtest,
      // 0.130.0): only a trade there reached the want check, so the counter, the
      // one that haggles, never paid it. The same check, handed the same facts.
      await step("the wanted premium", () => gbOnTradeComplete(actor, merchant, {
        buyerReceive: [{ type: "item", item: shelved ?? item, name: itemName, quantity: qty }],
        totalCurrencyCost: gp
      }));
      if (typeof gbRememberTrade === "function") {
        await step("the market's memory", () => gbRememberTrade(merchant,
          Array.from({ length: qty }, () => ({ type: itemType, gp: offer.gp }))));
      }
    }

    if (!sold.length) return null;
    const total = Math.round(sold.reduce((sum, line) => sum + line.gp, 0) * 100) / 100;
    // One card for the lot: one thing reads as it always did.
    const named = sold.map(line => (line.qty > 1 ? `${line.name} × ${line.qty}` : line.name));
    const party = actor !== hero;
    try {
      await ChatMessage.create(gbRehearsalMessage(merchant, {
        speaker: { alias: merchant.name },
        whisper: gbSellWitnesses(actor, [userId]),
        content: party ? gbStashSoldCard(merchant, hero, actor, sold, total)
          : `<div class="grand-bazaar-report" data-gb-check="sale" data-gb-total="${total}" data-gb-moment="sold"><div>${
          sold.length === 1 && sold[0].qty === 1
            ? gbT(gbEscapeLine({ key: "Card.Sell.Sold", data: { shop: merchant.name, item: sold[0].name, seller: actor.name, gp: total } }))
            : gbT(gbEscapeLine({ key: "Card.Sell.SoldMany", data: { shop: merchant.name, items: named.join(", "), seller: actor.name, gp: total } }))
        }</div></div>`
      }));
    } catch (err) {
      console.error("Angel's Emporium | the sale went through, but the sale's card failed:", err);
      if (!warned) { warned = true; gbWarn("Sell.Bookkeeping", { item: sold[0].name }); }
    }
    // The stash's own log says who sold what for the party, and the coin that came in.
    if (party) { try { gbStashLogSale(merchant, hero, sold, total); } catch (err) { console.warn("Angel's Emporium | the stash's log:", err); } }
    // A sale worth the shop's whole till is word in the town (word travels). The counter pays from its purse, so the
    // till is as it was.
    try {
      await gbWordFromTrade(merchant, actor, { bought: false, gp: total, tillBefore: gbWordTill(merchant) ?? 0,
        what: sold.length > 1 ? gbT("Word.What.Goods", { item: sold[0].name }) : sold[0].name });
    } catch (err) { console.warn("Angel's Emporium | word of the sale:", err); }
    return { gp: total };
    }));
  });
}

/**
 * The interaction id of a sale's move: ours, or for the party's stash one Party Stash knows as the GM's own move for the
 * hero (0.180.0), so its ask-first guard lets it by and its log is left to the sale's one line.
 */
function gbSaleMark(actor, hero) {
  return actor && hero && actor !== hero && typeof gbStashMark === "function" ? gbStashMark(hero) : GB_ID;
}

const { ApplicationV2: GBSellAppV2, HandlebarsApplicationMixin: GBSellHbs } = foundry.applications.api;

/** How long a pressed sale is waited for, in ms: a GM's client does the moving. */
const GB_COUNTER_WAIT = 15000;

/** How long a figure takes to turn over, in ms (gbTurnOver's two halves). */
const GB_COUNTER_TURN = 380;

/** A box inside the counter's window, in the window's own pixels (Foundry may draw it scaled). */
function gbBoxIn(root, el) {
  const frame = root.getBoundingClientRect(), box = el.getBoundingClientRect();
  const scale = root.offsetWidth ? frame.width / root.offsetWidth || 1 : 1;
  return { left: (box.left - frame.left) / scale, top: (box.top - frame.top) / scale, width: box.width / scale, height: box.height / scale };
}

/** Whether a thing in the counter's scrolling list is in sight. */
function gbSeenIn(root, el) {
  const view = root.querySelector(".gb-body")?.getBoundingClientRect(), box = el.getBoundingClientRect();
  return !!view && box.height > 0 && box.top >= view.top - 2 && box.bottom <= view.bottom + 2;
}

/**
 * A figure turning over from its old words to its new ones, about its own middle. The counter's markup is ours, so
 * the old words are put back for the first half of the turn.
 *
 * @param {HTMLElement|null} el  already showing the new words
 * @param {string} was           the old words' HTML
 * @param {number} [delay]       seconds
 */
function gbTurnOver(el, was, delay = 0) {
  if (!el || !was || el.innerHTML === was || typeof el.animate !== "function") return;
  const now = el.innerHTML;
  el.innerHTML = was;
  el.animate([{ transform: "rotateX(0deg)" }, { transform: "rotateX(90deg)" }], { duration: 160, delay: delay * 1000, easing: "ease-in" })
    .finished.then(() => {
      el.innerHTML = now;
      el.animate([{ transform: "rotateX(-90deg)" }, { transform: "rotateX(0deg)" }], { duration: 220, easing: "ease-out" });
    }).catch(() => { el.innerHTML = now; });
}

/** Something laid over the counter's window and taken off when it has played. */
function gbOverCounter(root, el, box) {
  el.setAttribute("aria-hidden", "true");
  Object.assign(el.style, { position: "absolute", left: `${Math.round(box.left)}px`, top: `${Math.round(box.top)}px`, width: `${Math.ceil(box.width)}px`, zIndex: 5, pointerEvents: "none" });
  root.append(el);
  return el;
}

/** A row that was sold: its copy, where it stood, drains away. */
function gbDrainGhost(root, { box, ghost }) {
  const el = gbOverCounter(root, ghost, box);
  el.style.transformOrigin = "center top";
  el.animate([{ opacity: 1, transform: "scaleY(1)" }, { opacity: 0, transform: "scaleY(0)" }], { duration: 400, easing: "cubic-bezier(.25, .8, .3, 1)", fill: "both" })
    .finished.finally(() => el.remove());
}

/** Three coins slide from the offer into the purse. */
function gbCoinsToPurse(root, from, purse) {
  if (!from || !purse) return;
  const to = gbBoxIn(root, purse);
  for (let i = 0; i < 3; i++) {
    const coin = document.createElement("i");
    coin.className = "gb-ink-counter-coin gb-c-gp";
    const el = gbOverCounter(root, coin, { left: 0, top: 0, width: 14 });
    const x0 = from.left + 6 + i * 9, y0 = from.top + from.height / 2 - 6;
    const x1 = to.left + to.width / 2 - 6, y1 = to.top + to.height / 2 - 6;
    el.animate([
      { transform: `translate(${x0}px, ${y0}px)`, opacity: 0 },
      { transform: `translate(${x0}px, ${y0 - 6}px)`, opacity: 1, offset: 0.12 },
      { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 26}px) scale(1.05)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${x1}px, ${y1}px) scale(0.6)`, opacity: 0 }
    ], { duration: 560, delay: i * 130, easing: "cubic-bezier(.45, 0, .3, 1)", fill: "both" }).finished.finally(() => el.remove());
  }
}

/**
 * The counter: what the shop offers for each thing in the pack, and the three
 * things a seller can do about it. Stays open while the GM rolls, and redraws
 * itself when the offer, the pack or the shop changes.
 */
class GBSellCounter extends GBSellHbs(GBSellAppV2) {
  static DEFAULT_OPTIONS = {
    tag: "div",
    window: { title: "GRAND-BAZAAR.Sell.CounterTitle", icon: "fas fa-hand-holding-dollar", resizable: true },
    position: { width: 440, height: 410 },
    classes: ["grand-bazaar", "gb-dialog", "gb-sell-counter"],
    actions: {
      sell: GBSellCounter.#onSell,
      haggle: GBSellCounter.#onHaggle,
      leave: GBSellCounter.#onLeave,
      tick: GBSellCounter.#onTick,
      focus: GBSellCounter.#onFocus,
      kind: GBSellCounter.#onKind,
      worn: GBSellCounter.#onWorn,
      tickAll: GBSellCounter.#onTickAll,
      from: GBSellCounter.#onFrom
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/sell-counter.hbs" } };

  /** @param {{merchant: Actor, actor: Actor, itemId?: string}} options */
  constructor({ merchant, actor, itemId = null, ...options } = {}) {
    super({ id: `grand-bazaar-sell-${merchant?.id}-${actor?.id}`, ...options });
    this.merchant = merchant;
    this.actor = actor;
    this.#itemId = itemId;
  }

  #itemId = null;
  /** What is ticked to sell together, and how many of a stack (0.149.0, look A). */
  #ticked = new Set();
  #qty = new Map();
  /** A haggle asked and not yet answered: the button waits rather than asking twice. */
  #asked = false;
  #askedTimer = null;
  /** E8 (pick B): worn gear left out until asked for, a type chip, and the find box's words. */
  #showWorn = false;
  #kind = "all";
  #find = "";
  /** Sell from the hero's pack or the party's stash (idea 7, look A, 0.180.0); the rows last drawn, for Tick all shown. */
  #from = "hero";
  #rows = [];
  #hooks = [];
  /** The last figures drawn, so a changed one turns over; a sale pressed and not yet seen to land (2026-11). */
  #shown = null;
  #sale = null;
  /** Figures turning over now, by where they are: a redraw in the middle (a haggle writes twice) starts them again. */
  #turns = new Map();

  get title() {
    return gbT("Sell.CounterTitle", { shop: this.merchant?.name ?? "" });
  }

  /** The party's stash, when this counter's player may sell from it; else null. */
  #stash() {
    if (game.user?.isGM || typeof gbStashFor !== "function") return null;
    return gbStashFor(this.actor, game.user);
  }

  /** Whose things are on the counter: the hero's, or the stash's when Sell from says so. */
  #source() {
    const stash = this.#from === "stash" ? this.#stash() : null;
    if (!stash) this.#from = "hero";
    return stash ?? this.actor;
  }

  /** What Sell from adds to a request: nothing for the hero's own things. */
  #fromOpt() {
    return { from: this.#from === "stash" && this.#stash() ? "stash" : null };
  }

  async _prepareContext() {
    const source = this.#source();
    const stash = this.#stash();
    const all = gbSellable(source);
    // What the seller wears, wields or is attuned to stays off the counter until asked for (E8).
    const wornCount = all.filter(i => gbIsWornGear(i)).length;
    const shown = this.#showWorn ? all : all.filter(i => !gbIsWornGear(i));
    const kinds = gbSellKindChips(shown, this.#kind);
    if (!kinds.some(k => k.id === this.#kind)) this.#kind = "all";
    const items = this.#kind === "all" ? shown : shown.filter(i => gbSellKind(i) === this.#kind);
    if (!items.some(i => i.id === this.#itemId)) this.#itemId = items[0]?.id ?? null;
    for (const id of [...this.#ticked]) if (!items.some(i => i.id === id)) this.#ticked.delete(id);
    const item = items.find(i => i.id === this.#itemId) ?? null;
    // Something it will not buy is said up front, not offered and then refused.
    const refusal = item ? gbCounterRefusal(this.merchant, item) : null;
    const offer = item && !refusal ? gbSellOffer(this.merchant, item) : null;
    // Every row with its offer, for as many as would go (0.149.0, look A).
    const rows = items.map(i => {
      const held = this.#held(i);
      const refused = i === item ? !!refusal : !!gbCounterRefusal(this.merchant, i);
      const each = refused ? null : i === item ? offer : gbSellOffer(this.merchant, i);
      const sellQty = Math.min(held, Math.max(1, this.#qty.get(i.id) ?? held));
      const gp = each ? Math.round(each.gp * sellQty * 100) / 100 : 0;
      return {
        id: i.id, held, stack: held > 1, sellQty, gp, refused,
        ticked: !refused && this.#ticked.has(i.id),
        focused: i.id === this.#itemId,
        // The count apart from a name's own brackets: "Fangs (damaged) × 3", not "(damaged) (3)".
        label: held > 1 ? `${i.name} × ${held}` : i.name,
        find: i.name.toLowerCase(),
        worn: gbIsWornGear(i),
        offerText: refused ? gbT("Sell.ShopWontBuy") : gbMoneyText(gp),
        purseLeft: each?.purseLeft ?? null
      };
    });
    this.#rows = rows;
    const ticked = rows.filter(r => r.ticked);
    const totalGp = Math.round(ticked.reduce((sum, r) => sum + r.gp, 0) * 100) / 100;
    const purseLeft = rows.find(r => r.purseLeft !== null)?.purseLeft ?? null;
    const together = ticked.length > 0;
    const affordable = together ? purseLeft === null || totalGp <= purseLeft : !!offer?.affordable;
    // Done means either the top rung was reached or a haggle missed; the
    // ladder says which, since a miss leaves a rung above standing.
    const top = !!offer && offer.top;
    const note = together && !affordable ? gbT("Sell.PurseShort", { shop: this.merchant.name, left: purseLeft, gp: totalGp })
      : refusal ? gbT(refusal)
      : !offer ? ""
      : !offer.affordable ? gbT("Sell.PurseShort", { shop: this.merchant.name, left: offer.purseLeft, gp: offer.gp })
      : offer.done ? gbT(top ? "Sell.Top" : "Sell.Held")
      : offer.locked ? gbT("Haggle.DoneForToday")
      : this.#asked ? gbT("Sell.Waiting")
      : "";
    return {
      rows,
      kinds: kinds.length > 2 ? kinds : [],
      find: this.#find,
      wornLine: wornCount ? (this.#showWorn ? gbCount("Sell.WornShown", wornCount) : gbCount("Sell.WornLeftOut", wornCount)) : "",
      wornButton: wornCount ? gbT(this.#showWorn ? "Sell.WornHide" : "Sell.WornShow") : "",
      ticked: ticked.length,
      item: !!item,
      refused: !!refusal,
      theyOffer: offer ? gbT("Sell.TheyOffer", { shop: this.merchant.name }) : "",
      gp: offer?.gp ?? 0,
      purse: gbT(source === this.actor ? "Sell.Purse" : "Stash.Purse", { coins: gbCoinsLabel(source?.system?.currency) || gbMoneyText(0) }),
      purseGp: gbCoinsToGp(source?.system?.currency),
      // Sell from (0.180.0): shown to a player of a party hero while Party Stash has a stash.
      sellFrom: stash ? { hero: this.actor.name, stash: gbT("Stash.PartyStash"), onStash: source !== this.actor } : null,
      tickAllLabel: gbT(gbSellAllShownTicked(rows, this.#find) ? "Sell.UntickShown" : "Sell.TickShown"),
      canTickAll: gbSellShownIds(rows, this.#find).length > 1,
      focusId: item?.id ?? null,
      focusQty: item ? this.#held(item) : 0,
      share: offer ? gbT("Sell.Share", { percent: offer.percent, list: offer.listGp }) : "",
      note,
      affordable,
      // Ticked, the lot; else the one in front, as the counter always sold.
      canSell: together || (!!offer && !refusal),
      sellLabel: together ? gbCount("Sell.SellMany", ticked.length, { gp: totalGp })
        : offer ? gbT("Sell.SellFor", { gp: offer.gp }) : "",
      canHaggle: !!offer && offer.next !== null && !offer.locked && !this.#asked,
      haggleLabel: offer && offer.next !== null ? gbT("Sell.HaggleFor", { gp: offer.nextGp }) : "",
      unidentified: gbUnsellableUnidentified(source) ? gbCount("Sell.Unidentified", gbUnsellableUnidentified(source)) : "",
      // What this shop thinks of the seller, in its word and number (pick 4A).
      standing: gbStandingHtml(this.merchant, this.actor)
    };
  }

  /** How many of a thing the seller holds. */
  #held(item) {
    return Math.max(1, Number(item?.system?.quantity) || 1);
  }

  /**
   * Tick a thing to sell with the rest, or untick it. Ticking brings it in
   * front, where its offer and its haggle are.
   * @param {string} id
   * @param {boolean} on
   */
  tick(id, on) {
    if (!id) return;
    if (on) { this.#ticked.add(id); this.#itemId = id; this.#asked = false; }
    else this.#ticked.delete(id);
  }

  /**
   * Tick all shown (audit 2026-12-11): every row the kind chip, the worn line and the find box leave in view, or untick
   * them all when they are all ticked already. Rows it will not buy are left alone.
   */
  tickAllShown() {
    const ids = gbSellShownIds(this.#rows, this.#find);
    if (!ids.length) return;
    if (gbSellAllShownTicked(this.#rows, this.#find)) { for (const id of ids) this.#ticked.delete(id); return; }
    for (const id of ids) this.#ticked.add(id);
    if (!ids.includes(this.#itemId)) this.#itemId = ids[0];
    this.#asked = false;
  }

  /** How many of a stack to sell. */
  setQty(id, n) {
    if (id) this.#qty.set(id, Math.max(1, Math.floor(Number(n) || 1)));
  }

  /** Sell everything ticked, each for as many as asked, in one request. */
  sellTicked() {
    const items = gbSellable(this.#source());
    const lines = items.filter(i => this.#ticked.has(i.id))
      .map(i => ({ itemId: i.id, qty: Math.min(this.#held(i), Math.max(1, this.#qty.get(i.id) ?? this.#held(i))) }));
    if (!lines.length) return false;
    const asked = gbRequestSale(this.merchant, lines, this.actor, this.#fromOpt());
    if (asked) { this.#watchSale(lines.map(l => l.itemId)); this.#ticked.clear(); }
    return asked;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // The find box narrows the rows in place, so the caret stays where it is (E8).
    const find = this.element.querySelector("input[name=gbSellFind]");
    const narrow = () => {
      const q = this.#find.trim().toLowerCase();
      for (const row of this.element.querySelectorAll(".gb-sell-row")) row.hidden = !!q && !(row.dataset.find ?? "").includes(q);
      // Tick all shown says what it would do to the rows in view now.
      const all = this.element.querySelector("[data-action=tickAll]");
      if (all) {
        all.textContent = gbT(gbSellAllShownTicked(this.#rows, this.#find) ? "Sell.UntickShown" : "Sell.TickShown");
        all.hidden = gbSellShownIds(this.#rows, this.#find).length < 2;
      }
    };
    find?.addEventListener("input", (event) => { this.#find = event.target.value; narrow(); });
    narrow();
    for (const input of this.element.querySelectorAll("input[name=qty]")) {
      input.addEventListener("change", (event) => {
        this.setQty(event.target.dataset.id, event.target.value);
        this.render();
      });
    }
    try { this.#playRender(context); } catch (err) { console.warn("Angel's Emporium | the counter's motion failed:", err); }
  }

  /**
   * After a redraw: an offer that moved (a haggle won) turns over, and a sale that landed drains its rows and slides
   * its coins into the purse (2026-11, the owner's pick B). With motion off only the figures are kept.
   */
  #playRender(context) {
    const root = this.element;
    const price = root.querySelector(".gb-sell-price");
    const purse = root.querySelector(".gb-sell-purse");
    const row = root.querySelector(".gb-sell-row.gb-on .gb-sell-offer");
    const press = root.querySelector("[data-action=sell]");
    const now = { press: press?.innerHTML ?? "", id: context.focusId, qty: context.focusQty, gp: context.gp, price: price?.innerHTML ?? "", offer: row?.innerHTML ?? "", purseGp: context.purseGp, purse: purse?.innerHTML ?? "" };
    const was = this.#shown;
    this.#shown = now;
    if (gbCalm()) { this.#sale = null; this.#turns.clear(); return; }
    const at = Date.now();
    const turn = (key, html, delay = 0) => this.#turns.set(key, { was: html, id: now.id, from: at + delay * 1000, until: at + delay * 1000 + GB_COUNTER_TURN });
    if (was && was.id === now.id && was.qty === now.qty && was.gp !== now.gp && now.gp) {
      turn("price", was.price);
      turn("offer", was.offer);
      turn("press", was.press);
    }
    this.#playSale(now, at, purse, turn);
    const places = { price, offer: row, press, purse };
    for (const [key, t] of this.#turns) {
      // A figure of another thing, or one that has had its turn.
      if (at >= t.until || (key !== "purse" && t.id !== now.id)) { this.#turns.delete(key); continue; }
      gbTurnOver(places[key], t.was, Math.max(0, t.from - at) / 1000);
    }
  }

  /** A pressed sale, once it lands: its rows drain, its coins slide into the purse, and the purse turns over. */
  #playSale(now, at, purse, turn) {
    const root = this.element;
    const sale = this.#sale;
    if (!sale) return;
    if (at > sale.until) { this.#sale = null; return; }
    // The pack and the purse may be written apart: the rows drain as they go, the coins slide as they come.
    const still = new Set([...root.querySelectorAll(".gb-sell-row [data-action=focus]")].map(el => el.dataset.id));
    const gone = sale.rows.filter(r => !still.has(r.id));
    if (gone.length) {
      sale.rows = sale.rows.filter(r => still.has(r.id));
      for (const r of gone) gbDrainGhost(root, r);
    }
    if (now.purseGp > sale.purseGp) {
      this.#sale = null;
      gbCoinsToPurse(root, sale.from, purse);
      turn("purse", sale.purse, 0.65);
    }
  }

  /** A sale as it is pressed: what is on the page now, for when it lands. Nothing plays until it does. */
  #watchSale(ids) {
    const root = this.element;
    if (!root?.isConnected || gbCalm()) return;
    const want = new Set(ids);
    const rows = [...root.querySelectorAll(".gb-sell-row")]
      .map(el => ({ id: el.querySelector("[data-action=focus]")?.dataset.id, el }))
      .filter(r => r.id && want.has(r.id))
      .filter(r => gbSeenIn(root, r.el))
      .map(r => ({ id: r.id, box: gbBoxIn(root, r.el), ghost: r.el.cloneNode(true) }));
    // From the offer when it is in sight, else from the press that took it.
    const price = root.querySelector(".gb-sell-price");
    const from = price && gbSeenIn(root, price) ? price : root.querySelector("[data-action=sell]");
    this.#sale = {
      until: Date.now() + GB_COUNTER_WAIT, rows, purseGp: gbCoinsToGp(this.#source()?.system?.currency),
      purse: root.querySelector(".gb-sell-purse")?.innerHTML ?? "",
      from: from ? gbBoxIn(root, from) : null
    };
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFitToContent(this);
    // Redrawn when the offer is written, the pack changes, or the shop's purse
    // or patience does. Only for this seller and this shop.
    const mine = (doc) => doc?.parent === this.actor || (!!doc?.parent && doc.parent === this.#stash());
    const refresh = () => { this.#asked = false; this.render(); };
    this.#hooks = [
      ["updateItem", (doc) => { if (mine(doc)) refresh(); }],
      ["deleteItem", (doc) => { if (mine(doc)) refresh(); }],
      ["createItem", (doc) => { if (mine(doc)) refresh(); }],
      ["updateActor", (doc) => { if (doc === this.merchant || doc === this.actor || (!!doc && doc === this.#stash())) this.render(); }]
    ].map(([name, fn]) => [name, Hooks.on(name, fn)]);
  }

  _onClose(options) {
    super._onClose?.(options);
    for (const [name, id] of this.#hooks) Hooks.off(name, id);
    this.#hooks = [];
    clearTimeout(this.#askedTimer);
  }

  /** The item the counter is showing, looked up fresh on the seller. */
  #item() {
    return this.#source()?.items?.get(this.#itemId) ?? null;
  }

  static #onSell() {
    if (this.#ticked.size) {
      // Unticked at once: the goods leaving the pack redraw the rest.
      if (this.sellTicked()) this.render();
      return;
    }
    const item = this.#item();
    if (item && gbRequestSale(this.merchant, item, this.actor, this.#fromOpt())) this.#watchSale([item.id]);
  }

  static #onTick(event, target) {
    this.tick(target?.dataset?.id, !!target?.checked);
    this.render();
  }

  static #onFocus(event, target) {
    const id = target?.dataset?.id;
    if (!id || id === this.#itemId) return;
    this.#itemId = id;
    this.#asked = false;
    this.render();
  }

  /** A type chip: only that kind of thing on the counter (E8). */
  static #onKind(event, target) {
    this.#kind = target?.dataset?.kind ?? "all";
    this.render();
  }

  /** Show what the seller wears and holds, or leave it out again (E8). */
  static #onWorn() {
    this.#showWorn = !this.#showWorn;
    if (!this.#showWorn) for (const i of gbSellable(this.#source())) if (gbIsWornGear(i)) this.#ticked.delete(i.id);
    this.render();
  }

  /** Tick all shown, or untick them. */
  static #onTickAll() {
    this.tickAllShown();
    this.render();
  }

  /** Sell from the hero's pack or the party's stash: the ticks and the thing in front start again. */
  static #onFrom(event, target) {
    const from = target?.dataset?.from === "stash" ? "stash" : "hero";
    if (from === this.#from) return;
    this.#from = from;
    this.#ticked.clear();
    this.#qty.clear();
    this.#itemId = null;
    this.#asked = false;
    this.render();
  }

  static #onHaggle() {
    const item = this.#item();
    if (!item || !gbRequestSell(this.merchant, item, this.actor, this.#fromOpt())) return;
    this.#asked = true;
    // An answer redraws this anyway. A GM who never answers should not leave
    // the button gone for good.
    clearTimeout(this.#askedTimer);
    this.#askedTimer = setTimeout(() => { this.#asked = false; if (this.rendered) this.render(); }, 60000);
    this.render();
  }

  static #onLeave() {
    this.close();
  }
}

/**
 * Open the counter for a seller at a shop, or bring the open one forward.
 *
 * @param {Actor} merchant
 * @param {Actor} actor
 * @returns {GBSellCounter}
 */
function gbOpenSellCounter(merchant, actor) {
  const id = `grand-bazaar-sell-${merchant?.id}-${actor?.id}`;
  const open = foundry.applications.instances.get(id);
  if (open) {
    open.bringToFront?.();
    return open;
  }
  const counter = new GBSellCounter({ merchant, actor });
  counter.render(true);
  return counter;
}

Object.assign(globalThis, { GB_SELL_ASKING, GBSellCounter });

/**
 * Whether a seller wears, wields or is attuned to a thing (E8, 0.160.0): kept
 * off the counter until asked for, so a bulk sale never takes the armour off
 * someone's back. Pure.
 * @param {{type?: string, system?: object}} item
 * @returns {boolean}
 */
function gbIsWornGear(item) {
  const sys = item?.system ?? {};
  if (sys.attuned === true || sys.attunement === 2) return true;
  return sys.equipped === true && ["weapon", "equipment", "tool"].includes(item?.type);
}

/** The counter's type chips, in order (E8). */
const GB_SELL_KINDS = Object.freeze(["weapon", "armour", "gear", "consumable", "treasure", "other"]);
const GB_SELL_KIND_LABELS = Object.freeze({ weapon: "Sell.Kind.weapon", armour: "Sell.Kind.armour", gear: "Sell.Kind.gear",
  consumable: "Sell.Kind.consumable", treasure: "Sell.Kind.treasure", other: "Sell.Kind.other" });

/**
 * Which chip a thing falls under. Pure.
 * @param {{type?: string, system?: object}} item
 * @returns {string}
 */
function gbSellKind(item) {
  const type = item?.type;
  if (type === "weapon") return "weapon";
  if (type === "equipment") {
    const armour = ["light", "medium", "heavy", "shield", "natural"].includes(item?.system?.type?.value ?? item?.system?.armor?.type);
    return armour ? "armour" : "gear";
  }
  if (type === "consumable") return "consumable";
  if (type === "loot") return "treasure";
  if (type === "tool" || type === "container" || type === "backpack") return "gear";
  return "other";
}

/**
 * The chips to show: All, then each kind the counter holds, with counts. Pure.
 * @param {object[]} items
 * @param {string} on  the chip that is on
 * @returns {Array<{id: string, label: string, count: number, on: boolean}>}
 */
function gbSellKindChips(items, on = "all") {
  const counts = new Map();
  for (const i of items ?? []) counts.set(gbSellKind(i), (counts.get(gbSellKind(i)) ?? 0) + 1);
  return [{ id: "all", label: gbT("Sell.Kind.all"), count: (items ?? []).length, on: on === "all" },
    ...GB_SELL_KINDS.filter(k => counts.has(k)).map(k => ({ id: k, label: gbT(GB_SELL_KIND_LABELS[k]), count: counts.get(k), on: on === k }))];
}

(globalThis.GB_RAN ??= new Set()).add("scripts/sell-ui.js");
