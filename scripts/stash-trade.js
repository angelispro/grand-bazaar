/**
 * grand-bazaar | stash-trade.js
 *
 * One switch where the money shows (idea 7, the owner's look A, 0.180.0). With Party Stash on and a stash made, a
 * player of one of the party's heroes gets "Pay from: <hero> / Party stash" in a shop window's purse line, and "Sell
 * from" at the top of the sell counter. Bought goods go into the stash (or, by the little "goes to", to the hero); the
 * stash's things sold pay the stash. Party Stash makes its heroes' players Observers of the stash, not Owners, so the
 * player asks and the GM's screen moves the coin and the goods: the request is tied to its sender, their hero must be
 * in the party, and price, stock and coin are read again on the GM's side. The stash's own log gets one line.
 *
 * Without Party Stash, or without a stash, there is no switch and nothing here runs.
 *
 * Also here: gbOnCounterRequest, the GM's side of the counter's own requests (a stash purchase, a visit, a debt paid),
 * one listener in main.js's loop for all of them.
 */

GB_MSG.STASH_BUY = "stashBuyRequest";
GB_MSG.VISIT_RECORD = "visitRecord";
GB_MSG.DEBT_PAY = "debtPayRequest";

/** This client's switch for each shop window: pay from the hero or the stash, and where bought goods go. */
const GB_PAY_FROM = new Map();

/* ---------- the party and its stash ---------- */

/** Party Stash's api when it is on and has one, else null. */
function gbStashApi() {
  const mod = game.modules?.get?.("party-stash");
  return mod?.active && mod.api ? mod.api : null;
}

/** The party's stash actor, or null (Party Stash off, or no stash made yet). */
function gbPartyStash() {
  try { return gbStashApi()?.stash?.() ?? null; } catch { return null; }
}

/**
 * The party's heroes: Party Stash's own list (api 4), else, on an older Party Stash, the characters a player is
 * assigned. Shell.
 * @returns {Actor[]}
 */
function gbStashHeroes() {
  const api = gbStashApi();
  try { if (typeof api?.heroes === "function") return api.heroes() ?? []; } catch { /* the fallback below */ }
  return [...(game.users ?? [])].filter(u => !u.isGM && u.character).map(u => u.character);
}

/**
 * Whether a hero is in the party, pure: by id among the heroes'.
 * @param {{id: string}|null} hero
 * @param {Array<{id: string}>} heroes
 */
function gbStashHasHero(hero, heroes) {
  return !!hero?.id && (heroes ?? []).some(h => h?.id === hero.id);
}

/**
 * The stash a user may trade from for this hero: the party's, when the hero is in the party and the user plays it
 * (or is a GM). Null otherwise.
 * @param {Actor|null} hero
 * @param {User|null} user
 */
function gbStashFor(hero, user) {
  const stash = gbPartyStash();
  if (!stash || !hero || hero.id === stash.id) return null;
  if (!gbStashHasHero(hero, gbStashHeroes())) return null;
  if (!user?.isGM && !hero.testUserPermission?.(user, "OWNER")) return null;
  return stash;
}

/** The hero at this shop window whose player gets the switch, or null: players only, of a party hero. */
function gbStashSwitchHero(merchant, app) {
  if (game.user?.isGM || !merchant) return null;
  const hero = gbGreetedActor(merchant, app);
  return hero && gbStashFor(hero, game.user) ? hero : null;
}

/** An interaction id Party Stash calls its own for a move made for a hero (api 4), quiet: we write its one line. */
function gbStashMark(hero) {
  try { return gbStashApi()?.mark?.({ by: hero?.name ?? "", quiet: true }) || GB_ID; } catch { return GB_ID; }
}

/** One line in the stash's log, when Party Stash can write one. */
function gbStashLog(entry) {
  try { gbStashApi()?.log?.(entry); } catch (err) { console.warn("Angel's Emporium | the stash's log:", err); }
}

/* ---------- the purse line's switch (players) ---------- */

/** This window's switch, kept for the session. */
function gbPayFromOf(merchant) {
  return GB_PAY_FROM.get(merchant?.uuid) ?? { from: "hero", to: "stash" };
}

/**
 * The switch in the purse line of a shop window: drawn for a player of a party hero, taken away for anyone else.
 * Item Piles redraws its purse line now and then, so this is called on every dressing of the window.
 * @param {HTMLElement} root
 * @param {Actor} merchant
 * @param {object} app
 */
function gbDressPayFrom(root, merchant, app) {
  const row = [...root.querySelectorAll(".merchant-bottom-row")].find(r => !r.querySelector("a"));
  const hero = gbStashSwitchHero(merchant, app);
  const stash = hero ? gbPartyStash() : null;
  root.querySelectorAll(".gb-payfrom").forEach(el => { if (!hero || el.parentElement !== row) el.remove(); });
  root.classList.toggle("gb-paying-stash", !!hero && gbPayFromOf(merchant).from === "stash");
  if (!hero || !row || !stash) return;
  const pick = gbPayFromOf(merchant);
  let box = row.querySelector(":scope > .gb-payfrom");
  if (!box) {
    box = document.createElement("span");
    box.className = "gb-payfrom";
    box.setAttribute("role", "group");
    box.innerHTML = `<span class="gb-payfrom-k"></span><span class="gb-seg"><button type="button" data-gb-from="hero"></button>`
      + `<button type="button" data-gb-from="stash"><i class="gb-chest" aria-hidden="true"></i><span></span></button></span>`
      + `<label class="gb-payfrom-to"><span></span> <select name="gbGoesTo"><option value="stash"></option><option value="hero"></option></select></label>`;
    box.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-gb-from]");
      if (!button) return;
      event.preventDefault();
      GB_PAY_FROM.set(merchant.uuid, { ...gbPayFromOf(merchant), from: button.dataset.gbFrom });
      gbDressPayFrom(root, merchant, app);
    });
    box.querySelector("select").addEventListener("change", (event) => {
      GB_PAY_FROM.set(merchant.uuid, { ...gbPayFromOf(merchant), to: event.target.value === "hero" ? "hero" : "stash" });
    });
    row.append(box);
  }
  box.setAttribute("aria-label", gbT("Stash.PayFrom"));
  box.querySelector(".gb-payfrom-k").textContent = gbT("Stash.PayFrom");
  const [mine, party] = box.querySelectorAll("[data-gb-from]");
  mine.textContent = hero.name;
  party.querySelector("span").textContent = gbT("Stash.HoldsLabel", { coins: gbMoneyText(gbCoinsToGp(stash.system?.currency)) });
  for (const b of [mine, party]) {
    const on = b.dataset.gbFrom === pick.from;
    b.classList.toggle("gb-on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  }
  const to = box.querySelector(".gb-payfrom-to");
  to.hidden = pick.from !== "stash";
  to.querySelector("span").textContent = gbT("Stash.GoesTo");
  const [toStash, toHero] = to.querySelectorAll("option");
  toStash.textContent = gbT("Stash.ToStash");
  toHero.textContent = hero.name;
  to.querySelector("select").value = pick.to;
  // The Buy press is ours while the stash pays: caught before Item Piles' own buys for the hero.
  if (!root.dataset.gbStashBuy) {
    root.dataset.gbStashBuy = "1";
    root.addEventListener("click", (event) => gbStashBuyPress(event, root, app), true);
  }
}

/**
 * A Buy pressed on a shelf row while Pay from says the stash: Item Piles' own purchase is stopped and ours asked.
 * @param {MouseEvent} event
 * @param {HTMLElement} root
 * @param {object} app
 */
function gbStashBuyPress(event, root, app) {
  const merchant = app?.merchant;
  if (!merchant || gbPayFromOf(merchant).from !== "stash" || !root.classList.contains("gb-paying-stash")) return;
  const side = event.target?.closest?.(".sidebar-buttons");
  if (!side) return;
  const buy = [...side.children].find(el => el.contains(event.target) && el.querySelector?.(".fa-shopping-cart"))
    ?? (event.target.closest?.(".fa-shopping-cart") ? event.target : null);
  if (!buy) return;
  const itemId = side.closest(".item-piles-item-row")?.dataset?.gbItemId ?? side.dataset?.gbItemId ?? side.parentElement?.dataset?.gbItemId;
  const item = itemId ? merchant.items?.get?.(itemId) : null;
  if (!item) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  gbStashBuyAsk(merchant, item, app).catch(err => console.error("Angel's Emporium | buying for the party failed:", err));
}

/** Each shelf row says which thing it is, so a Buy pressed on it can be told apart (rows are display: contents). */
function gbStashTagRow(row, item) {
  if (!row?.dataset || !item?.id || !gbShopData(item.parent)) return;
  row.dataset.gbItemId = item.id;
  const side = row.querySelector?.(":scope > .sidebar-buttons");
  if (side) side.dataset.gbItemId = item.id;
}

/**
 * How many to buy for the party, asked on a small slip, then asked of the GM. The price on the slip is Item Piles'
 * own for the stash as buyer; the GM's side reads it again.
 */
async function gbStashBuyAsk(merchant, item, app) {
  const hero = gbStashSwitchHero(merchant, app);
  const stash = hero ? gbPartyStash() : null;
  if (!hero || !stash) return false;
  const each = gbItemPilesPriceGp(item, { seller: merchant, buyer: stash }) ?? gbPriceToGp(item.system?.price);
  const stock = gbStashStock(merchant, item);
  const pick = gbPayFromOf(merchant);
  const max = Number.isFinite(stock) ? Math.max(1, stock) : 99;
  const qty = await gbDialog.prompt({
    window: { title: gbT("Stash.BuyTitle", { item: item.name }), icon: "fas fa-coins" },
    content: `<div class="grand-bazaar gb-stash-buy"><p>${gbEscapeHtml(gbT("Stash.BuyLine", { item: item.name, price: gbMoneyText(each),
      coins: gbMoneyText(gbCoinsToGp(stash.system?.currency)) }))}</p>`
      + `<div class="form-group"><label for="gb-stash-qty">${gbEscapeHtml(gbT("Stash.HowMany"))}</label>`
      + `<input id="gb-stash-qty" type="number" name="qty" value="1" min="1" max="${max}" step="1"></div>`
      + `<p class="hint">${gbEscapeHtml(gbT(pick.to === "hero" ? "Stash.GoesToHero" : "Stash.GoesToStash", { hero: hero.name }))}</p></div>`,
    ok: { label: gbT("Stash.BuyButton"), callback: (event, button) => Math.max(1, Math.min(max, Math.floor(Number(button.form.elements.qty.value) || 1))) },
    rejectClose: false
  });
  if (!qty) return false;
  return gbAskGM(GB_MSG.STASH_BUY, { merchantUuid: merchant.uuid, actorUuid: hero.uuid, itemId: item.id, qty, to: pick.to },
    { asked: "Stash.Asked", askedData: { item: item.name } });
}

/** How many of a thing the shop has, or Infinity when it never runs out. */
function gbStashStock(merchant, item) {
  const ipData = foundry.utils.getProperty(merchant, `flags.${GB_IP}.data`) ?? {};
  const own = foundry.utils.getProperty(item, `flags.${GB_IP}.item.infiniteQuantity`);
  if (own === "yes" || (ipData.infiniteQuantity && own !== "no")) return Infinity;
  let n = Number(item.system?.quantity ?? 1);
  try { if (typeof game.itempiles?.API?.getItemQuantity === "function") n = Number(game.itempiles.API.getItemQuantity(item)); } catch { /* its own count */ }
  return Number.isFinite(n) ? n : 0;
}

/* ---------- the GM's side ---------- */

/**
 * Why a stash purchase cannot go, or "" when it can. Pure: the facts read on the GM's side.
 * @param {{inParty: boolean, refusal: string, found: boolean, notForSale: boolean, stock: number, qty: number, costGp: number, stashGp: number, affordable: boolean}} f
 */
function gbStashBuyBlock(f) {
  if (!f.inParty) return "Stash.NotYours";
  if (f.refusal) return f.refusal === "closed" ? "Shop.NotOpen" : "Stash.NoShop";
  if (!f.found) return "Stash.Gone";
  if (f.notForSale) return "Stash.NotForSale";
  if (!(f.qty >= 1) || f.qty > f.stock) return "Stash.TooMany";
  if (!f.affordable || f.costGp > f.stashGp + 1e-6) return "Stash.Short";
  return "";
}

/**
 * Buy for the party, on the GM's screen: the stash pays Item Piles' price for it, the goods go into the stash (or on to
 * the hero), a receipt is posted, and the stash's log gets one line. One stash purchase at a time.
 * @param {{merchant: Actor, hero: Actor, user: User, itemId: string, qty: number, to: string}} a
 */
function gbStashBuyNow({ merchant, hero, user, itemId, qty, to = "stash" }) {
  return gbOneAtATime("stash-buy", async () => {
    const tell = (key, data = null) => gbTellUser(user?.id ?? game.user.id, "warn", key, data);
    const stash = gbStashFor(hero, user);
    const item = merchant?.items?.get?.(String(itemId ?? "")) ?? null;
    const n = Math.max(0, Math.floor(Number(qty) || 0));
    let prices = [];
    try { prices = item && stash ? (game.itempiles?.API?.getPricesForItem?.(item, { seller: merchant, buyer: stash, quantity: n }) ?? []) : []; } catch { prices = []; }
    const each = item && stash ? (gbItemPilesPriceGp(item, { seller: merchant, buyer: stash }) ?? gbPriceToGp(item.system?.price)) : 0;
    const costGp = Math.round(each * n * 100) / 100;
    const before = gbCoinsToGp(stash?.system?.currency);
    const block = gbStashBuyBlock({
      inParty: !!stash, refusal: gbShopRefusal(merchant), found: !!item,
      notForSale: !!item && !!foundry.utils.getProperty(item, `flags.${GB_IP}.item.notForSale`),
      stock: item ? gbStashStock(merchant, item) : 0, qty: n, costGp, stashGp: before,
      affordable: !prices.length || (Number(prices[0]?.maxQuantity) || 0) >= n
    });
    if (block) { tell(block, { shop: merchant?.name ?? "", item: item?.name ?? "", gp: costGp }); return null; }
    const name = item.name;
    let traded;
    try {
      traded = await game.itempiles.API.tradeItems(merchant, stash, [{ item: item.id, quantity: n }], { interactionId: gbStashMark(hero) });
    } catch (err) {
      console.error("Angel's Emporium | the stash's purchase did not go through:", err);
      traded = false;
    }
    if (!traded) { tell("Stash.NotBought", { item: name }); return null; }
    const paid = Math.max(0, Math.round((before - gbCoinsToGp(stash.system?.currency)) * 100) / 100) || costGp;
    // On to the hero, when the switch said so: a move out of the stash Party Stash knows as the GM's own.
    let toHero = false;
    if (to === "hero") {
      const got = (traded.itemDeltas ?? []).map(d => ({ _id: d?.item?._id ?? d?.item?.id, quantity: Math.abs(Number(d?.quantity) || 0) }))
        .filter(r => r._id && r.quantity);
      try {
        if (got.length) toHero = !!(await game.itempiles.API.transferItems(stash, hero, got, { interactionId: gbStashMark(hero) }));
      } catch (err) { console.error("Angel's Emporium | the goods stayed in the stash:", err); }
      if (!toHero) tell("Stash.StayedInStash", { item: name, hero: hero.name });
    }
    const lines = [{ name, qty: n, gp: paid }];
    try {
      await ChatMessage.create({
        speaker: { alias: merchant.name },
        whisper: gbSellWitnesses(hero, [user?.id]),
        content: gbStashBoughtCard(merchant, hero, stash, lines, paid, toHero)
      });
    } catch (err) { console.warn("Angel's Emporium | the stash's receipt:", err); }
    gbStashLog({ verb: toHero ? "boughtWith" : "boughtFor", who: hero.name, by: hero.name,
      what: n > 1 ? `${name} × ${n}` : name, price: gbMoneyText(paid) });
    return { gp: paid, toHero };
  });
}

/** The receipt: "Bought for the party", its lines, "Paid from the party stash by Halvard", and what the stash holds now. */
function gbStashBoughtCard(merchant, hero, stash, lines, total, toHero) {
  const esc = gbEscapeHtml;
  const rows = lines.map(l => `<p class="gb-rcpt-line"><span>${esc(l.qty > 1 ? `${l.name} × ${l.qty}` : l.name)}</span><span>${esc(gbMoneyText(l.gp))}</span></p>`).join("");
  return `<div class="grand-bazaar-report" data-gb-check="stash-buy" data-gb-total="${Number(total) || 0}" data-gb-moment="paid">`
    + `<p class="gb-rcpt-head">${esc(gbT("Stash.Card.Bought"))}</p>${rows}`
    + `<p class="gb-rcpt-total"><span>${esc(gbT("Stash.Card.PaidBy", { hero: hero.name }))}</span><span>${esc(gbMoneyText(total))}</span></p>`
    + `<p class="gb-rcpt-small">${esc(gbT(toHero ? "Stash.Card.IntoHero" : "Stash.Card.IntoStash", { hero: hero.name, coins: gbMoneyText(gbCoinsToGp(stash.system?.currency)) }))}</p></div>`;
}

/** The sale card when the stash sold: "Sold for the party", its lines, "Paid into the party stash", by whom. */
function gbStashSoldCard(merchant, hero, stash, sold, total) {
  const esc = gbEscapeHtml;
  const rows = sold.map(l => `<p class="gb-rcpt-line"><span>${esc(l.qty > 1 ? `${l.name} × ${l.qty}` : l.name)}</span><span>${esc(gbMoneyText(l.gp))}</span></p>`).join("");
  return `<div class="grand-bazaar-report" data-gb-check="sale" data-gb-total="${Number(total) || 0}" data-gb-moment="sold">`
    + `<p class="gb-rcpt-head">${esc(gbT("Stash.Card.Sold", { shop: merchant.name }))}</p>${rows}`
    + `<p class="gb-rcpt-total"><span>${esc(gbT("Stash.Card.PaidInto"))}</span><span>${esc(gbMoneyText(total))}</span></p>`
    + `<p class="gb-rcpt-small">${esc(gbT("Stash.Card.SoldBy", { hero: hero?.name ?? "", coins: gbMoneyText(gbCoinsToGp(stash.system?.currency)) }))}</p></div>`;
}

/** The stash's log line for a sale from it. */
function gbStashLogSale(merchant, hero, sold, total) {
  gbStashLog({ verb: "soldFor", who: hero?.name ?? "", by: hero?.name ?? "",
    what: sold.map(l => (l.qty > 1 ? `${l.name} × ${l.qty}` : l.name)).join(", "), price: gbMoneyText(total) });
}

/**
 * The GM's side of the counter's own requests (0.180.0): a stash purchase, a visit to a shop, a debt paid. One listener,
 * each judged by its sender (gbFromRequest: the sender must own the hero named, and the shop must be ours).
 * @param {object} data
 * @param {string|null} senderId
 */
async function gbOnCounterRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.STASH_BUY && data?.kind !== GB_MSG.VISIT_RECORD && data?.kind !== GB_MSG.DEBT_PAY) return;
  const asked = await gbFromRequest(data, senderId);
  if (!asked?.merchant) return;
  if (data.kind === GB_MSG.STASH_BUY) {
    await gbStashBuyNow({ merchant: asked.merchant, hero: asked.actor, user: asked.user, itemId: data.itemId, qty: data.qty, to: data.to === "hero" ? "hero" : "stash" });
  } else if (data.kind === GB_MSG.VISIT_RECORD) {
    if (typeof gbRecordVisit === "function") await gbRecordVisit(asked.merchant, asked.actor);
  } else if (data.kind === GB_MSG.DEBT_PAY) {
    if (typeof gbPayDebtNow === "function") await gbPayDebtNow(asked.merchant, asked.actor, asked.user);
  }
}

(globalThis.GB_RAN ??= new Set()).add("scripts/stash-trade.js");
