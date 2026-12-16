/**
 * grand-bazaar | market-day-ui.js
 *
 * Chalked on a slate, corrected by hand (idea 9, the owner's look B, 0.180.0). A market day is price news grown up: a
 * name, several kinds of goods, a start that may be later and a length (the pure half is in market.js, the form is
 * Add news in market-ui.js). Here: putting one on the books, the small chalk slate where the night lantern hangs on a
 * shop's sign ("Fair, 3 more days", "Soon", "from tomorrow"), the notice under the sign, and each moved price on the
 * list struck through in the look's rubric with the new figure written in by hand. Item Piles' list is not reordered:
 * the old figure is set beside its price.
 */

/** "<Name> prices, corrected by hand until <date>", or "<Name> from tomorrow. Prices as usual today." */
function gbMarketDayNoticeText({ name, startsIn = 0, days = 1, until = null }) {
  if (startsIn >= 1) return startsIn === 1 ? gbT("MarketDay.Notice.Tomorrow", { name }) : gbCount("MarketDay.Notice.InDays", startsIn, { name });
  const date = until ? gbWorldDay(until) : "";
  return date ? gbT("MarketDay.Notice.Until", { name, date }) : gbCount("MarketDay.Notice.ForDays", Math.max(1, days), { name });
}

/**
 * Put a market day on a town's books: the shops priced (at once when it starts today, by the clock when later) and the
 * board told. GM only.
 */
async function gbMarketDayAddNow(town, fields) {
  if (!game.user?.isGM) return { error: "PriceNews.GmOnly" };
  const now = gbNowWorldTime();
  const made = gbMarketDayMake({ ...fields, say: fields.reason ?? fields.say, id: `day:${foundry.utils.randomID()}`, town, now, dayLength: gbSecondsPerDay() });
  if (made.error) return made;
  await gbSavePriceNews(gbPriceNewsPut(gbPriceNewsAll(), made.news));
  const n = made.news;
  const startsIn = Math.max(0, Math.round((n.from - Math.floor(now / gbSecondsPerDay()) * gbSecondsPerDay()) / gbSecondsPerDay()));
  const notice = gbMarketDayNoticeText({ name: n.name, startsIn: n.from > now ? startsIn : 0, days: fields.days, until: n.until });
  await gbPriceNewsReprice(town, `${notice} ${n.say}`);
  gbRedrawShopSigns();
  return made;
}

/** The market day this shop's town shows now, or null. */
function gbShopMarketDay(merchant) {
  if (!merchant || !gbShopData(merchant)) return null;
  return gbMarketDayFor(gbPriceNewsAll(), gbShopTown(merchant), gbNowWorldTime(), gbSecondsPerDay());
}

/**
 * The slate on the sign (where the lantern hangs; at night the lantern hangs beside it and the slate moves left), and
 * the notice under the sign. Gone when the town has no market day near.
 */
function gbDressMarketDay(root, merchant, app, sign) {
  const day = gbShopMarketDay(merchant);
  root.classList.toggle("gb-has-slate", !!day);
  let slate = sign?.querySelector?.(":scope > .gb-sign-slate") ?? null;
  let notice = root.querySelector(".gb-day-notice");
  if (!day || !sign) { slate?.remove(); notice?.remove(); return; }
  if (!slate) {
    slate = document.createElement("span");
    slate.className = "gb-sign-slate";
    slate.innerHTML = `<i class="gb-slate-string" aria-hidden="true"></i><span class="gb-slate-board"><b></b><small></small></span>`;
    sign.append(slate);
  }
  const e = day.entry;
  slate.querySelector("b").textContent = e.slate || e.name;
  slate.querySelector("small").textContent = day.live ? gbCount("MarketDay.Slate.Left", day.left)
    : day.startsIn === 1 ? gbT("MarketDay.Slate.Tomorrow") : gbT("MarketDay.Slate.Soon");
  slate.setAttribute("title", e.name);
  slate.classList.toggle("gb-slate-soon", !day.live);
  if (!notice) {
    notice = document.createElement("p");
    notice.className = "gb-day-notice";
    (root.querySelector(".gb-sign-band") ?? sign).after(notice);
  }
  notice.textContent = `${gbMarketDayNoticeText({ name: e.name, startsIn: day.live ? 0 : day.startsIn, until: e.until })} ${e.say ?? ""}`.trim();
}

/**
 * A shelf row's price, corrected by hand while a market day moves its kind: the figure it had struck through in the
 * rubric, and Item Piles' own figure (already the new one) written beside it in a hand. Rows of other kinds are left.
 * @param {HTMLElement} row
 * @param {Item} item
 */
function gbMarketDayInk(row, item) {
  const merchant = item?.parent;
  const cell = row?.querySelector?.(".price-container");
  if (!cell || !merchant || !gbShopData(merchant)) return;
  const factor = gbMarketDayFactors(gbPriceNewsAll(), gbShopTown(merchant), gbNowWorldTime())[item.type];
  let was = cell.querySelector(":scope > .gb-day-was");
  const price = cell.querySelector("small");
  if (!factor || !price) { was?.remove(); price?.classList.remove("gb-day-now"); return; }
  const now = gbItemPilesPriceGp(item, { seller: merchant, buyer: gbGreetedActor(merchant, null) });
  if (!(now > 0)) { was?.remove(); return; }
  if (!was) {
    was = document.createElement("s");
    was.className = "gb-day-was";
    price.before(was);
  }
  was.textContent = gbShelfPriceText(Math.round((now / factor) * 100) / 100);
  price.classList.add("gb-day-now");
}

Object.assign(globalThis, { gbDressMarketDay, gbMarketDayInk });

(globalThis.GB_RAN ??= new Set()).add("scripts/market-day-ui.js");
