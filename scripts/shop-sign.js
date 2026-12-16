/**
 * grand-bazaar | shop-sign.js
 *
 * Shop signs (0.155.0, the owner's pick B of three): every shop this module made opens on a sign, a coloured plate
 * with the keeper's portrait in an arch, the shop's name and a line about them, above its wares printed as a paper
 * price list. The window is Item Piles' own (its MerchantApp, drawn by Svelte), so nothing here renders it: the sign
 * is one element set in front of Item Piles' top bar, which Svelte leaves alone, and the rest is the stylesheet
 * reading the `gb-shop-sign` class on the window. Item Piles' rows, buttons and purse are untouched, and a shop this
 * module did not make is not dressed at all.
 *
 * The line is pure (gbShopSignLine, tested in tests/shop-signs-0155.test.mjs); the hooks below only read the page.
 */

/**
 * The sign's words for a shop: its name, who keeps it, and one line about them ("Ragna was a soldier, and still
 * stands like one."), or their manner's line when the keeper has no story.
 *
 * @param {string} shopName
 * @param {object|null} keeper  flags.grand-bazaar.shop.keeper
 * @returns {{name: string, keeper: string, line: string}}
 */
function gbShopSignLine(shopName, keeper) {
  const who = String(keeper?.name ?? "").trim();
  const hook = String(keeper?.hook ?? "").trim();
  const manner = String(keeper?.manner?.line ?? "").trim();
  const line = who && hook ? `${who} ${hook}.` : manner;
  return { name: String(shopName ?? "").trim(), keeper: who, line };
}

/** The sign for one open shop window; drawn once, and its words brought up to date when called again. */
function gbDressShop(app) {
  const root = app?.element?.[0] ?? app?.element;
  const merchant = app?.merchant;
  if (!(root instanceof HTMLElement) || !merchant || !foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop`)) return false;
  const bar = root.querySelector(".merchant-top-bar");
  if (!bar) return false;
  root.classList.add("gb-shop-sign");
  // The shop's campaign theme: its own, else the world's, else plain (campaign themes, 2026-11-26).
  if (typeof gbShopLook === "function") gbWearLook(root, gbShopLook(merchant));
  const words = gbShopSignLine(merchant.name, foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.keeper`));
  let sign = root.querySelector(":scope .gb-sign");
  const fresh = !sign;
  if (fresh) {
    sign = document.createElement("header");
    sign.className = "gb-sign";
    // The night's shade, the holiday's greenery and the lantern (shops with a daily life) sit behind and beside the
    // words, shown only by the window's classes.
    sign.innerHTML = `<span class="gb-sign-dark" aria-hidden="true"></span><span class="gb-sign-garland" aria-hidden="true"></span>`
      + `<span class="gb-lantern" aria-hidden="true"><i class="gb-lantern-hook"></i><i class="gb-lantern-cap"></i><i class="gb-lantern-box"></i><i class="gb-lantern-base"></i></span>`
      + `<div class="gb-sign-arch"><img alt=""></div><div class="gb-sign-words"><span class="gb-sign-keeper"></span><h1 class="gb-sign-name"></h1><p class="gb-sign-line"></p></div>`;
    bar.before(sign);
  }
  const img = sign.querySelector("img");
  const src = merchant.img || merchant.prototypeToken?.texture?.src || "";
  if (img.getAttribute("src") !== src) img.setAttribute("src", src);
  sign.querySelector(".gb-sign-arch").hidden = !src;
  sign.querySelector(".gb-sign-name").textContent = words.name;
  sign.querySelector(".gb-sign-keeper").textContent = words.keeper ? gbT("Sign.KeptBy", { name: words.keeper }) : "";
  sign.querySelector(".gb-sign-line").textContent = words.line;
  try { gbDressShopDay(app, root, sign, merchant, words); }
  catch (err) { console.warn("Angel's Emporium | the shop's day on its sign failed:", err); }
  if (fresh && !gbCalm()) {
    sign.classList.add("gb-sign-hang");
    sign.addEventListener("animationend", () => sign.classList.remove("gb-sign-hang"), { once: true });
  }
  // The door's bell on a spring as the shop opens (the owner's pick B, 2026-11-26), with or without motion.
  if (fresh && typeof gbSound === "function") gbSound("bell", { delay: 0.05 });
  gbDressShopBand(sign, merchant, fresh);
  try { gbDressShopWord(root, sign, merchant, app); }
  catch (err) { console.warn("Angel's Emporium | the keeper's word on the sign failed:", err); }
  // 0.180.0: what the keeper remembers (idea 8), the market day's slate (idea 9) and Pay from (idea 7).
  for (const [what, dress] of [["memory", globalThis.gbDressShopMemory], ["market day", globalThis.gbDressMarketDay], ["pay from", globalThis.gbDressPayFrom]]) {
    try { if (typeof dress === "function") dress(root, merchant, app, sign); } catch (err) { console.warn(`Angel's Emporium | the shop's ${what} failed:`, err); }
  }
  return true;
}

/**
 * The keeper's line under the sign when word has reached this town about the character at the window (word travels,
 * look A): what they say, in their manner, and how much warmer or cooler it makes them. Under the band when a shop is
 * done haggling; gone while the shop is shut, or when there is no word.
 *
 * @param {HTMLElement} root
 * @param {HTMLElement} sign
 * @param {Actor} merchant
 * @param {object} app
 */
function gbDressShopWord(root, sign, merchant, app) {
  let line = root.querySelector(":scope .gb-sign-heard");
  const words = root.dataset.gbDay === "shut" ? null : gbWordSignLine(merchant, gbGreetedActor(merchant, app));
  if (!words) { if (line) line.hidden = true; return; }
  if (!line) {
    line = document.createElement("div");
    line.className = "gb-sign-heard";
    line.innerHTML = `<q class="gb-sign-heard-say"></q><span class="gb-sign-heard-mood"></span>`;
    const band = sign.nextElementSibling?.classList.contains("gb-sign-band") ? sign.nextElementSibling : null;
    (band ?? sign).after(line);
  }
  line.hidden = false;
  line.querySelector(".gb-sign-heard-say").textContent = words.say;
  const mood = line.querySelector(".gb-sign-heard-mood");
  mood.textContent = words.mood;
  mood.hidden = !words.mood;
  line.dataset.tone = words.tone;
}

/**
 * The band under the sign while a shop is done haggling for the day (2026-11, the owner's pick C): a thief was caught
 * or a haggle insulted them, and nothing on the window said so. It never says who. It bleeds in when the lock begins
 * with the window open, and is simply there when the window opens on a shop already locked.
 *
 * @param {HTMLElement} sign
 * @param {Actor} merchant
 * @param {boolean} fresh  the sign was drawn just now
 */
function gbDressShopBand(sign, merchant, fresh) {
  const next = sign.nextElementSibling;
  let band = next?.classList.contains("gb-sign-band") ? next : null;
  const locked = gbHaggleIsLocked(merchant);
  if (!band) {
    if (!locked) return;
    band = document.createElement("div");
    band.className = "gb-sign-band";
    band.hidden = true;
    sign.after(band);
  }
  band.textContent = gbT("Sign.NoHaggling");
  const begins = locked && band.hidden && !fresh;
  band.hidden = !locked;
  // Hidden in the middle of its entrance, it would never hear the end of it and would play again when next shown.
  if (!locked || gbCalm()) band.classList.remove("gb-ink-play");
  if (!begins || gbCalm()) return;
  band.classList.add("gb-ink-play");
  band.addEventListener("animationend", () => band.classList.remove("gb-ink-play"), { once: true });
}

/* ── Shops with a daily life (idea 5, the owner's look A "Lantern and shutters", 2026-11-27) ──────────────────────
 * The sign follows the world's clock and calendar: by night the board darkens and an iron lantern burns at its corner
 * while the shop is open; whenever it is shut, shutters come down over the price list with a notice saying why and
 * when it opens again, and on a holiday a sprig is nailed to the notice and greenery hangs on the board. The keeper's
 * greeting takes the sign's line, by the part of the day, with the freshest news the shop knows. The pure half is in
 * scheduler.js (bands, holidays, sign state) and keeper.js (the greeting).
 */

/** How long news stays fresh enough to tell, in days of the world's calendar. */
const GB_NEWS_FRESH_DAYS = 3;

/**
 * What the clock and the calendar say about a shop right now. Shell: reads the world.
 * @param {Actor} merchant
 */
function gbShopDay(merchant) {
  const mode = gbSetting("shopsKeepClock", "greetings");
  const comps = game.time?.components ?? {};
  const band = gbDayBand(comps.hour, { from: gbSetting("nightStarts", 20), until: gbSetting("nightEnds", 6) });
  const shop = gbShopData(merchant) ?? {};
  const holiday = gbHolidayAt(comps);
  const verdict = gbEvaluateSchedule(comps, game.time?.worldTime ?? 0, shop.hours, null, holiday);
  const reason = gbShutReason({ shut: gbShopShowsClosed(merchant), held: shop.held ?? null, why: verdict.why });
  return { mode, band, reason, shop, holiday: reason === "holiday" ? holiday : null, state: gbSignState({ mode, band, reason }) };
}

/**
 * Who the keeper greets at this window: the character shopping, by name once they have dealt here (the shop
 * remembers them) or once word of them has reached this town (its talk or its news name them), else a traveller.
 * Found live at Giladdon Market: "Afternoon, traveller!" over a line saying they brought down the Wyvern.
 * Quiet: never warns, unlike the haggle's own pick.
 */
function gbGreetedName(merchant, app) {
  const who = gbGreetedActor(merchant, app);
  const known = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.reputation`);
  const met = !!who && Array.isArray(known) && known.some(r => r?.actorUuid && r.actorUuid === who.uuid);
  const heard = !!who && typeof gbWordReached === "function" && gbWordReached(merchant, who);
  return met || heard ? who.name : gbT("Daily.Stranger");
}

/** The character at this window: the one Item Piles shops as, when that is someone and not a shop, else the user's own. */
function gbGreetedActor(merchant, app) {
  let who = app?.recipient ?? null;
  if (typeof who === "string") { try { who = gbInkFrom(who); } catch { who = null; } }
  if (who && !(who instanceof Actor) && who.actor instanceof Actor) who = who.actor;
  if (!(who instanceof Actor) || who.id === merchant?.id || gbShopData(who)) who = game.user?.character ?? null;
  return who instanceof Actor ? who : null;
}

/**
 * The news a shop knows, freshest first by gbFreshestNews: word heard (flags.grand-bazaar.heard, a list of
 * {text, at, actorUuid} that word travels fills), tomorrow's holiday, and its own fresh stock. Word about the
 * character at the window is left to the keeper's own line under the sign (gbDressShopWord).
 * @param {Actor} merchant
 * @param {string|null} [skipUuid]  the character greeted
 * @returns {string}
 */
function gbShopNews(merchant, skipUuid = null) {
  const now = game.time?.worldTime ?? 0;
  const day = gbSecondsPerDay();
  const items = [];
  const heard = foundry.utils.getProperty(merchant, `flags.${GB_ID}.heard`);
  if (Array.isArray(heard)) items.push(...heard.filter(n => !skipUuid || n?.actorUuid !== skipUuid));
  try {
    const cal = game.time?.calendar;
    const today = gbHolidayAt(game.time?.components);
    const tomorrow = cal?.timeToComponents ? gbHolidayAt(cal.timeToComponents(now + day)) : null;
    if (tomorrow && tomorrow.name !== today?.name) items.push({ text: gbT("Daily.News.Holiday", { holiday: tomorrow.name }), at: now });
  } catch { /* no calendar: no holiday news */ }
  const stocked = Number(gbShopData(merchant)?.restock?.lastRestockWorldTime);
  if (Number.isFinite(stocked) && Math.floor(stocked / day) === Math.floor(now / day)) items.push({ text: gbT("Daily.News.Restocked"), at: stocked });
  return gbFreshestNews(items, now, GB_NEWS_FRESH_DAYS * day)?.text ?? "";
}

/**
 * The keeper's greeting for the sign's line, or "" for a shop with no keeper. Steady through a part of the day: the
 * seed is the shop, the day and the band, so it changes when they do, or when the news does.
 */
function gbShopGreetingLine(merchant, app, band) {
  const keeper = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.keeper`);
  if (!keeper?.name) return "";
  // What the keeper remembers comes first (idea 8, 0.180.0): a debt, a theft here, a long absence, a regular.
  const remembered = typeof gbShopMemoryLine === "function" ? gbShopMemoryLine(merchant, app) : "";
  if (remembered) return remembered;
  const dayNo = Math.floor((game.time?.worldTime ?? 0) / gbSecondsPerDay());
  const pick = gbKeeperGreeting({ band, manner: keeper.manner?.id ?? null, seed: `${merchant.id}:${dayNo}`, who: gbGreetedName(merchant, app) });
  const news = gbShopNews(merchant, gbGreetedActor(merchant, app)?.uuid ?? null);
  return [gbT(pick.key, pick.data), news].filter(Boolean).join(" ");
}

/**
 * When a shut shop opens again, for its notice: a time when it opens within the day, else a date; "" when the GM
 * shut it by hand, or the world has no calendar to say it in.
 */
function gbShopOpensAgain(shop, reason) {
  if (!shop?.hours?.enabled || !["holiday", "weekday", "hours"].includes(reason)) return "";
  const cal = game.time?.calendar;
  if (typeof cal?.timeToComponents !== "function") return "";
  const day = gbSecondsPerDay();
  const hoursPerDay = Number(cal.days?.hoursPerDay) || 24;
  const now = game.time?.worldTime ?? 0;
  const closedAt = (t) => {
    const c = cal.timeToComponents(t);
    return gbEvaluateSchedule(c, t, shop.hours, null, gbHolidayAt(c)).closed;
  };
  const at = gbFirstOpenAfter(closedAt, now, day / hoursPerDay, hoursPerDay * 15);
  if (at == null) return "";
  if (reason === "hours" && at - now <= day) return gbT("Daily.Notice.OpensAt", { time: gbTimeText(shop.hours.open) });
  const date = gbWorldDay(at);
  return date ? gbT("Daily.Notice.OpensOn", { date }) : "";
}

/** The notice's heading for why a shop is shut. */
function gbShutNoticeTitle(day) {
  if (day.reason === "holiday") return day.holiday?.notice || gbT("Daily.Notice.Holiday", { holiday: day.holiday?.name ?? "" });
  if (day.reason === "weekday") return gbT("Daily.Notice.Today");
  if (day.reason === "hours") return gbT(day.band === "night" ? "Daily.Notice.Night" : "Daily.Notice.Shut");
  return gbT("Daily.Notice.Closed");
}

/**
 * The shop's day on its sign: the window's classes (the stylesheet draws the dark, the lantern and the greenery),
 * the sign's line, and the shutters over the price list.
 */
function gbDressShopDay(app, root, sign, merchant, words) {
  const day = gbShopDay(merchant);
  const state = day.state;
  // Open on this screen until now: the shutters come down as it shuts.
  const wasOpen = root.dataset.gbDay === "open";
  root.dataset.gbDay = state.shut ? "shut" : "open";
  root.classList.toggle("gb-day-dressed", state.dressed);
  root.classList.toggle("gb-sign-night", state.night);
  root.classList.toggle("gb-sign-lit", state.lit);
  root.classList.toggle("gb-sign-shut", state.shut);
  root.classList.toggle("gb-sign-holiday", state.holiday);
  // The lantern's flame moves only with motion on.
  root.classList.toggle("gb-sign-flicker", state.lit && !gbCalm());
  const line = sign.querySelector(".gb-sign-line");
  let text = words.line;
  let greets = false;
  if (state.greets && state.holiday) text = gbT("Daily.Holiday.Gone", { holiday: day.holiday?.name ?? "" });
  else if (state.greets && !state.shut) {
    const greeting = gbShopGreetingLine(merchant, app, day.band);
    if (greeting) { text = greeting; greets = true; }
  }
  line.textContent = text;
  line.classList.toggle("gb-sign-greet", greets);
  gbDressShutters(root, day, wasOpen);
}

/**
 * The shutters over a shut shop's price list, with their notice. Set inside Item Piles' right pane, after what Svelte
 * put there, which it never moves. They come down while the window is open; a window opened on a shut shop finds
 * them down. A GM can lift them on their own screen to see the shelf.
 */
function gbDressShutters(root, day, wasOpen = false) {
  const pane = root.querySelector(".merchant-right-pane");
  let shutters = pane?.querySelector(":scope > .gb-shutters") ?? null;
  if (!day.state.shut) {
    if (shutters) { shutters.hidden = true; delete shutters.dataset.lifted; shutters.classList.remove("gb-shutters-drop"); }
    return;
  }
  if (!pane) return;
  if (!shutters) {
    shutters = document.createElement("div");
    shutters.className = "gb-shutters";
    shutters.hidden = true;
    shutters.innerHTML = `<span class="gb-shutters-bar" aria-hidden="true"></span><div class="gb-shutters-notice">`
      + `<span class="gb-sprig" aria-hidden="true"><i></i><i></i><b></b><b></b><b></b></span>`
      + `<strong class="gb-shutters-title"></strong><span class="gb-shutters-when"></span></div>`;
    if (game.user?.isGM) {
      const lift = document.createElement("button");
      lift.type = "button";
      lift.className = "gb-shutters-lift";
      lift.textContent = gbT("Daily.Lift");
      lift.addEventListener("click", () => { shutters.dataset.lifted = "1"; shutters.hidden = true; });
      shutters.querySelector(".gb-shutters-notice").append(lift);
    }
    pane.append(shutters);
  }
  shutters.querySelector(".gb-shutters-title").textContent = gbShutNoticeTitle(day);
  const when = gbShopOpensAgain(day.shop, day.reason);
  const whenEl = shutters.querySelector(".gb-shutters-when");
  whenEl.textContent = when;
  whenEl.hidden = !when;
  const comes = wasOpen && !shutters.dataset.lifted;
  shutters.hidden = !!shutters.dataset.lifted;
  if (!comes || gbCalm()) return;
  shutters.classList.add("gb-shutters-drop");
  shutters.addEventListener("animationend", () => shutters.classList.remove("gb-shutters-drop"), { once: true });
}

/** Every open shop window's sign drawn again: a setting or the holidays changed. */
function gbRedrawShopSigns() {
  for (const app of Object.values(globalThis.ui?.windows ?? {})) if (app?.merchant) { try { gbDressShop(app); } catch { /* the window is closing */ } }
}

/** How long a window is watched for its markup before giving up, in ms. */
const GB_DRESS_WAIT = 5000;

/**
 * Run `dress(app)` once a shop window's markup is there: now, else each time the window's markup changes, for up to
 * five seconds. Item Piles mounts its window a frame or two after it says it is opening, and on a slow screen many
 * more: forty frames was not enough on a player's seat, which then showed the plain window (2026-11-26).
 * @param {Application} app
 * @param {(app: Application) => boolean} dress  true once it has done its work
 */
function gbWhenShopWindowReady(app, dress) {
  if (dress(app)) return;
  const root = app?.element?.[0] ?? app?.element;
  const watched = root instanceof HTMLElement ? root : globalThis.document?.body;
  if (!watched || typeof MutationObserver !== "function") return;
  const watch = new MutationObserver(() => { let done = false; try { done = dress(app); } catch { done = true; } if (done) stop(); });
  const timer = setTimeout(() => stop(), GB_DRESS_WAIT);
  function stop() { watch.disconnect(); clearTimeout(timer); }
  watch.observe(watched, { childList: true, subtree: true });
}

/** The sign, once the window is there. */
function gbDressShopSoon(app) {
  gbWhenShopWindowReady(app, gbDressShop);
}

/** Every open window on this merchant. */
function gbShopWindowsOf(actor) {
  return Object.values(ui.windows ?? {}).filter(w => w?.merchant && w.merchant.id === actor?.id);
}

/*
 * The scales on a shelf row (E9, the owner's look A of three, 2026-11-20): a small round mark beside Buy on every row of
 * a shop this module made, which opens the haggle for that one thing. Always shown, so a touch screen can press it. The
 * title bar's Haggle, with its list of every priced thing, stays for anyone who looks there. Item Piles draws the row
 * (Svelte) and calls item-piles-renderMerchantItem on mount and on every change to the item; the mark is one element set
 * before its Buy, which Svelte never moves once the row is drawn.
 */

/** What a greyed mark says, and a live one. Literal keys, so the language test can read them. */
const GB_SHELF_HAGGLE_TIPS = Object.freeze({
  "": "Haggle.Shelf.Mark",
  closed: "Haggle.Shelf.Closed",
  done: "Haggle.Shelf.Done",
  notForSale: "Haggle.Shelf.NotForSale",
  soldOut: "Haggle.Shelf.SoldOut",
  haggled: "Haggle.Shelf.Haggled",
  free: "Haggle.Shelf.Free"
});

/**
 * Why a row's mark is greyed, or "" when it is live. Pure: gbShelfHaggleFacts reads the documents. The shop comes
 * before the thing: a shut shop or one done haggling says so on every row, whatever is on it.
 *
 * @param {{closed?: boolean, locked?: boolean, notForSale?: boolean, quantity?: number, haggled?: boolean, priceGp?: number}} facts
 * @returns {""|"closed"|"done"|"notForSale"|"soldOut"|"haggled"|"free"}
 */
function gbShelfHaggleBlock({ closed = false, locked = false, notForSale = false, quantity = 1, haggled = false, priceGp = 1 } = {}) {
  if (closed) return "closed";
  if (locked) return "done";
  if (notForSale) return "notForSale";
  if (!(Number(quantity) > 0)) return "soldOut";
  // One haggle per item until the shop restocks: more comes from its chat card's Push (gbPromptHaggle refuses another).
  if (haggled) return "haggled";
  if (!(Number(priceGp) > 0)) return "free";
  return "";
}

/**
 * The facts gbShelfHaggleBlock judges, read off the shop and the thing. Sold out is what greys Item Piles' own Buy
 * (a quantity of 0); not for sale is its own flag on the item.
 *
 * @param {Actor} merchant
 * @param {Item} item
 */
function gbShelfHaggleFacts(merchant, item) {
  let quantity = Number(foundry.utils.getProperty(item, "system.quantity") ?? 1);
  try {
    const ip = game.itempiles?.API;
    if (typeof ip?.getItemQuantity === "function") quantity = Number(ip.getItemQuantity(item));
  } catch { /* Item Piles could not say: the item's own count stands */ }
  return {
    closed: gbShopRefusal(merchant) === "closed",
    locked: gbHaggleIsLocked(merchant),
    notForSale: !!foundry.utils.getProperty(item, `flags.${GB_IP}.item.notForSale`),
    quantity: Number.isFinite(quantity) ? quantity : 1,
    haggled: foundry.utils.getProperty(item, `flags.${GB_ID}.haggle.originalGp`) != null,
    priceGp: Number(foundry.utils.getProperty(item, "system.price.value")) || 0
  };
}

/** A mark brought up to date: live or greyed, and its words (the tooltip, and the name a screen reader says). */
function gbSetHaggleMark(mark, merchant, item) {
  const why = item ? gbShelfHaggleBlock(gbShelfHaggleFacts(merchant, item)) : "soldOut";
  const words = gbT(GB_SHELF_HAGGLE_TIPS[why]);
  mark.dataset.why = why;
  mark.dataset.tooltip = words;
  mark.setAttribute("aria-label", words);
  mark.setAttribute("aria-disabled", why ? "true" : "false");
  mark.classList.toggle("gb-off", !!why);
  return why;
}

/**
 * The mark on one row of Item Piles' shop window: made once, set in front of Buy, and brought up to date each time
 * Item Piles redraws the row. Only a shop this module made, and only its own wares (the Sell tab's rows are the
 * buyer's things, whose parent is no shop).
 *
 * @param {HTMLElement} row   Item Piles' .item-piles-item-row
 * @param {Item} item
 * @returns {HTMLElement|null} the mark, or null where there is none
 */
function gbHaggleMark(row, item) {
  const merchant = item?.parent;
  if (typeof row?.querySelector !== "function" || !merchant || !gbShopData(merchant)) return null;
  if (gbShopRefusal(merchant) === "notShop") return null;
  const side = row.querySelector(":scope > .sidebar-buttons");
  if (!side) return null;
  let mark = side.querySelector(":scope > .gb-haggle-mark");
  if (!mark) {
    mark = document.createElement("button");
    mark.type = "button";
    mark.className = "gb-haggle-mark";
    mark.innerHTML = `<i class="fas fa-scale-balanced" aria-hidden="true"></i>`;
    mark.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      gbHaggleFromShelf(mark).catch(err => console.error("Angel's Emporium | haggling from the shelf failed:", err));
    });
    const buy = [...side.children].find(el => el.querySelector?.(".fa-shopping-cart"));
    if (buy) buy.before(mark);
    else side.append(mark);
  }
  mark.dataset.itemId = item.id;
  mark.dataset.itemUuid = item.uuid ?? "";
  gbSetHaggleMark(mark, merchant, item);
  return mark;
}

/** The Item Piles window a mark sits in, if it is still open. */
function gbShopWindowOfMark(mark) {
  return Object.values(globalThis.ui?.windows ?? {})
    .find(w => w?.merchant && (w.element?.[0] ?? w.element)?.contains?.(mark)) ?? null;
}

/**
 * Who is haggling from this window: the character Item Piles is shopping as, when that is someone and not a shop;
 * else whoever the title bar's Haggle would pick (gbShopperAt), which says why when it is nobody.
 *
 * @param {Actor} merchant
 * @param {object|null} app  Item Piles' window
 * @returns {Actor|null}
 */
function gbShelfShopper(merchant, app) {
  let who = app?.recipient ?? null;
  if (typeof who === "string") who = gbInkFrom(who);
  if (who && !(who instanceof Actor) && who.actor instanceof Actor) who = who.actor;
  if (who instanceof Actor) {
    const isShop = !!gbShopData(who) || !!foundry.utils.getProperty(who, `flags.${GB_IP}.data.enabled`);
    const found = gbShopperFrom(merchant, [{ actor: who, isShop }]);
    if (found) return found;
  }
  return gbShopperAt(merchant);
}

/**
 * A mark pressed: the haggle for that one thing, as the title bar's picker would have asked it. A greyed mark does
 * nothing; the shop is read again first, since it may have stopped haggling since the row was drawn.
 *
 * @param {HTMLElement} mark
 */
async function gbHaggleFromShelf(mark) {
  if (!mark || mark.getAttribute("aria-disabled") === "true") return;
  const app = gbShopWindowOfMark(mark);
  const item = gbInkFrom(mark.dataset.itemUuid) ?? app?.merchant?.items?.get?.(mark.dataset.itemId) ?? null;
  const merchant = item?.parent ?? app?.merchant ?? null;
  if (!item || !merchant) return;
  if (gbSetHaggleMark(mark, merchant, item)) return;
  const actor = gbShelfShopper(merchant, app);
  if (!actor) return;
  // What the window charges this character: free to them is nothing to haggle down from (as the picker leaves it off).
  const shelf = gbItemPilesPriceGp(item, { seller: merchant, buyer: actor }) ?? gbPriceToGp(item.system?.price);
  if (shelf === 0) {
    gbWarn("Haggle.Shelf.FreeToYou", { item: item.name });
    return;
  }
  await gbHaggleOver(merchant, item, actor);
}

/** Every mark in the open windows on this shop (or on every shop), read again: the shop's state changed, not a row's. */
function gbRefreshHaggleMarks(actor = null) {
  const apps = actor ? gbShopWindowsOf(actor) : Object.values(globalThis.ui?.windows ?? {}).filter(w => w?.merchant);
  for (const app of apps) {
    const root = app.element?.[0] ?? app.element;
    if (typeof root?.querySelectorAll !== "function") continue;
    for (const mark of root.querySelectorAll(".gb-haggle-mark")) {
      try { gbSetHaggleMark(mark, app.merchant, app.merchant.items?.get?.(mark.dataset.itemId) ?? null); }
      catch { /* the window is closing */ }
    }
  }
}

function gbRegisterShopSign() {
  Hooks.on("item-piles-openInterface", (app) => {
    try { gbDressShopSoon(app); } catch (err) { console.warn("Angel's Emporium | the shop sign failed:", err); }
  });
  // Opened again while it is open, Item Piles draws the window afresh without saying it is opening, and the sign and
  // its classes were lost (2026-11-26): every draw of a merchant window is dressed.
  Hooks.on("renderMerchantApp", (app) => {
    try { gbDressShopSoon(app); } catch (err) { console.warn("Angel's Emporium | the shop sign failed:", err); }
  });
  // The scales beside Buy, on every row of our shops (E9).
  Hooks.on("item-piles-renderMerchantItem", (row, item) => {
    try { gbHaggleMark(row, item); } catch (err) { console.warn("Angel's Emporium | the haggle mark failed:", err); }
    // 0.180.0: the row says which thing it is (Pay from), and a market day's moved price is corrected by hand.
    try { if (typeof gbStashTagRow === "function") gbStashTagRow(row, item); } catch { /* the row is gone */ }
    try { if (typeof gbMarketDayInk === "function") gbMarketDayInk(row, item); } catch (err) { console.warn("Angel's Emporium | the market day's price:", err); }
  });
  // Done haggling, closed, opened again: the shop's flags, not a row's item, so Item Piles redraws no row.
  Hooks.on("updateActor", (actor, changes) => {
    if (!foundry.utils.hasProperty(changes ?? {}, "flags") || !gbShopData(actor)) return;
    gbRefreshHaggleMarks(actor);
  });
  // A shop done haggling is done for the day: the next day's mark is live again.
  Hooks.on("updateWorldTime", () => {
    gbRefreshHaggleMarks();
    // And the band under its sign comes off.
    for (const app of Object.values(globalThis.ui?.windows ?? {})) if (app?.merchant) { try { gbDressShop(app); } catch { /* the window is closing */ } }
  });
  // A name or a picture changed while the shop is open: the sign follows.
  Hooks.on("updateActor", (actor, changes) => {
    // Shut or opened too: the shutters follow Item Piles' open sign (shops with a daily life).
    if (!("name" in (changes ?? {})) && !("img" in (changes ?? {})) && !foundry.utils.hasProperty(changes ?? {}, `flags.${GB_ID}`)
      && !foundry.utils.hasProperty(changes ?? {}, `flags.${GB_IP}.data.openTimes`)) return;
    for (const app of gbShopWindowsOf(actor)) { try { gbDressShop(app); } catch { /* the window is closing */ } }
  });
}

gbRegisterShopSign();

Object.assign(globalThis, { GB_SHELF_HAGGLE_TIPS, GB_NEWS_FRESH_DAYS });

(globalThis.GB_RAN ??= new Set()).add("scripts/shop-sign.js");
