/**
 * grand-bazaar | wants-lookup.js
 *
 * Asking the world who wants a thing.
 *
 * Every shop keeps a want list, written when it was made and read only when
 * something crossed that shop's own counter. There was no way to ask a question
 * across all of them, so the party came back with a chest of dragon scale and
 * the GM had to remember which of eleven shops had asked after it.
 *
 * Two ways in, because there are two ways the question arrives at a table. From
 * an item the party is holding, which is the common one, and from a name typed
 * into a box, which is how it arrives when the loot is still in the fiction.
 */

const { ApplicationV2: GBWantsAppV2, HandlebarsApplicationMixin: GBWantsHbs } = foundry.applications.api;

class GBWantLookup extends GBWantsHbs(GBWantsAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-wants",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.WhoWants", icon: "fas fa-magnifying-glass-dollar", resizable: true },
    position: { width: 560, height: 520 },
    classes: ["grand-bazaar", "gb-dialog", "gb-wants"],
    actions: { reveal: GBWantLookup.#onReveal }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/wants-lookup.hbs" } };

  constructor(options = {}) {
    super(options);
    this.query = options.query ?? "";
    // The item's own facts when opened from a harvested part's sheet.
    this.facts = options.facts ?? null;
  }

  async _prepareContext() {
    const shops = gbShopsWithWants();
    // A harvested part is matched on what it is; a bare part name typed in
    // ("hide") asks after every shop that wants that kind.
    const facts = this.facts ?? gbPartFromQuery(this.query);
    const rows = this.query ? gbShopsWanting(this.query, shops, facts) : [];

    return {
      query: this.query,
      asked: !!this.query,
      shopCount: shops.length,
      isGM: game.user.isGM,
      rows: rows.map(row => ({
        ...row,
        // As a percentage, the way the want list itself is written.
        percent: Math.round(row.multiplier * 100),
        label: row.want.label,
        reason: row.want.reason ?? "",
        // Taken off a notice board: held for that character, so anyone else
        // selling it gets the ordinary price.
        heldFor: gbClaimHeld(row.want, game.time?.worldTime ?? 0)
          ? gbT("Board.HeldFor", { name: row.want.claim.name, date: gbClaimDate(row.want.claim.until) }) : ""
      }))
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const field = this.element.querySelector("[name=query]");

    // On change rather than on every keystroke: this walks every shop in the
    // world, and a GM typing "dragon scale" should not do that eleven times.
    field?.addEventListener("change", (event) => {
      this.query = event.currentTarget.value.trim();
      // A new question: the item it was opened from no longer applies.
      this.facts = null;
      this.render();
    });
    field?.focus();
  }

  /** Open the shop that wants it. */
  static async #onReveal(event, target) {
    const uuid = target?.closest("[data-uuid]")?.dataset?.uuid;
    const actor = uuid ? await fromUuid(uuid) : null;
    if (!actor) {
      gbWarn("Ledger.DocumentGone");
      return;
    }
    if (game.user.isGM) { actor.sheet?.render(true); return; }
    // A shop's sheet is not a player's to open. Show them where it stands.
    const token = canvas?.tokens?.placeables?.find(t => t.document.actorId === actor.id && !t.document.hidden);
    if (!token) { gbInfo("Wants.NotOnMap", { shop: actor.name }); return; }
    await canvas.animatePan({ x: token.center.x, y: token.center.y, scale: Math.max(canvas.stage?.scale?.x ?? 1, 1), duration: 400 });
  }
}

/**
 * Every shop in the world that is after anything, as plain data.
 *
 * @returns {Array<{name: string, uuid: string, wants: Array}>}
 */
function gbShopsWithWants(user = game.user) {
  const all = game.actors
    .filter(actor => (foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.wants`) ?? []).length)
    .map(actor => ({
      name: actor.name,
      uuid: actor.uuid,
      wants: foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.wants`) ?? [],
      reputation: foundry.utils.getProperty(actor, `flags.${GB_ID}.shop.reputation`) ?? []
    }));
  if (user?.isGM) return all;
  // A player hears of what they could walk into from here, and of shops that
  // already know one of their characters. See gbShopsHeardOf.
  const onMap = (canvas?.scene?.tokens ?? []).filter(t => !t.hidden && t.actorId).map(t => `Actor.${t.actorId}`);
  const mine = game.actors.filter(a => a.testUserPermission(user, "OWNER")).map(a => a.uuid);
  return gbShopsHeardOf(all, { isGM: false, onMap, mine });
}

/**
 * Ask about a particular item.
 * @param {string} query
 * @returns {void}
 */
function gbOpenWantLookup(query = "", facts = null) {
  new GBWantLookup({ query, facts }).render(true);
}

/**
 * "Who wants this?" on an item's sheet: the shops that would pay for it,
 * looked up by the item's own name, or by what a harvested part is. A GM asks
 * of every shop; a player of their own items, and of the shops they know.
 * Drawn by main.js; see gbSheetMenu.
 */
function gbRegisterWantLookup() {
  gbAddSheetActions(({ kind, doc }) => {
    // A player may ask about their own things; the lookup tells them only of
    // shops they would know. See gbShopsWithWants.
    if (kind !== "item" || !(game.user?.isGM || doc?.isOwner)) return [];
    return [{ key: "wants", label: "GRAND-BAZAAR.Window.WhoWants", icon: "fas fa-magnifying-glass-dollar",
              group: "item", hint: "GRAND-BAZAAR.Panel.Hint.Wants",
              onClick: () => gbOpenWantLookup(doc?.name ?? "", gbHarvestFactsOf(doc)) }];
  });
}

/** Posted notice boards follow their shops. See gbWatchBoards. */
function gbRegisterNoticeBoardHooks() {
  gbOnGMHook("updateActor", gbWatchBoards);
  Hooks.on("createActor", gbWatchBoardShops);
  Hooks.on("deleteActor", gbWatchBoardShops);
  // A claim that runs out takes its stamp off the poster. See gbWatchClaims.
  gbOnGMHook("updateWorldTime", gbWatchClaims);

  // Take it, on a poster. Delegated: the page is Foundry's journal sheet, and
  // it re-renders whenever the board is rewritten.
  document.addEventListener("click", (event) => {
    const link = event.target?.closest?.(".gb-board-take");
    if (!link) return;
    event.preventDefault();
    gbTakePoster(link.dataset.gbShop, link.dataset.gbWant).catch(err =>
      console.error("Angel's Emporium | taking the poster failed:", err));
  });
  // Turn in, on a bounty: the same door, for hand-written posters.
  document.addEventListener("click", (event) => {
    const link = event.target?.closest?.(".gb-board-turnin");
    if (!link) return;
    event.preventDefault();
    gbTurnInBounty(link.dataset.gbBoard, link.dataset.gbBounty).catch(err =>
      console.error("Angel's Emporium | turning in the bounty failed:", err));
  });
  // Pay, on the GM's whispered bounty card.
  document.addEventListener("click", async (event) => {
    const button = event.target?.closest?.(".gb-pay-bounty");
    if (!button || !game.user?.isGM) return;
    event.preventDefault();
    button.disabled = true;
    try {
      const messageId = button.closest?.("[data-message-id]")?.dataset?.messageId ?? null;
      if (await gbPayBounty(JSON.parse(button.dataset.gbBounty), messageId)) button.remove();
      else button.disabled = false;
    } catch (err) {
      console.error("Angel's Emporium | paying the bounty failed:", err);
      button.disabled = false;
    }
  });
  // A hand-written poster's fields, shared by two windows. See gbRegisterSchedulePartial.
  foundry.applications.handlebars.getTemplate?.("modules/grand-bazaar/templates/poster-fields.hbs")
    ?.then?.(fn => Handlebars.registerPartial("posterFields", fn))
    ?.catch?.(err => console.error("Angel's Emporium | could not register the poster fields:", err));
}

// ── the market notice board ───────────────────────────────────────────────

/**
 * Every shop, with its town and its wants, as gbNoticeBoardRows reads them.
 * Shops only: a journal's loot pile carries the same flags and wants nothing,
 * and listed it crowded the New board picker and "Paid by" (seen live: twelve
 * piles among twenty-five shops).
 */
function gbShopsByTown() {
  return game.actors
    .filter(a => typeof gbShopData === "function" && gbShopData(a))
    .filter(a => (gbShopData(a).pileKind ?? "merchant") === "merchant")
    .map(a => ({
      name: a.name, uuid: a.uuid,
      // One meaning of town (idea 4): its settlement, else its folder, as the market reads it. See gbShopTown.
      town: gbShopTown(a),
      wants: foundry.utils.getProperty(a, `flags.${GB_ID}.shop.wants`) ?? []
    }));
}

/** This town's board, if one has been posted. */
function gbNoticeBoardOf(town) {
  return game.journal.find(j => j.getFlag?.(GB_ID, "noticeBoard") === town) ?? null;
}

/**
 * A board's page: a short "Around the market" list, then the hand-written
 * posters (notices and bounties), then a WANTED poster for every want still
 * open at the board's shops, the best paying first. Each poster has a picture,
 * who is asking and why. A poster a character has taken carries a stamp and
 * whose it is until when; an open one carries Take it; a bounty carries Turn
 * in. Stored, not rendered, so it is said now in this world's words; styled
 * by the module's own sheet (.gb-board-*), which every client has.
 *
 * @param {string} town   the board's name, a town for a town's board
 * @param {Array} rows    from gbNoticeBoardRows
 * @param {number} [now]  world time, to tell a running claim from a spent one
 * @param {{hand?: Array, news?: Array, key?: string}} [extra]
 * @returns {string}
 */
function gbNoticeBoardHtml(town, rows, now = 0, { hand = [], news = [], key = town, prices = null } = {}) {
  const intro = `<p class="gb-board-intro"><em>${gbEscapeHtml(gbT("Board.Intro", { town }))}</em></p>`;
  const newsHtml = news.length
    ? `<div class="gb-board-news"><div class="gb-board-news-title">${gbEscapeHtml(gbT("Board.News.Title"))}</div><ul>${
        news.map(n => { const day = gbWorldDay(n.at); return `<li>${gbEscapeHtml(n.text)}${day ? ` <em>${gbEscapeHtml(day)}</em>` : ""}</li>`; }).join("")
      }</ul></div>`
    : "";
  const seal = (img) => img ? `<div class="gb-board-seal"><img src="${gbEscapeHtml(img)}" alt=""></div>` : "";
  const sheetHtml = prices ? gbPriceSheetHtml(town, prices) : "";

  const handHtml = hand.map(p => {
    if (p.kind === "bounty" && (p.danger || p.seen)) return gbShopBountyPosterHtml(p, key);
    const bounty = p.kind === "bounty";
    const reward = bounty ? gbT("Board.Bounty.Reward", { gp: p.perGp, part: p.part }) : (p.reward ?? "");
    const from = p.by && p.why ? gbT("Board.From", { shop: p.by, reason: p.why }) : (p.by || p.why || "");
    return `<div class="gb-board-poster gb-board-hand${bounty ? " gb-board-bounty" : ""}">` + seal(p.img) +
      `<div class="gb-board-wanted">${gbEscapeHtml(gbT(bounty ? "Board.Bounty.Head" : "Board.Wanted"))}</div>` +
      `<div class="gb-board-what">${gbEscapeHtml(p.what)}</div>` +
      (reward ? `<div class="gb-board-reward">${gbEscapeHtml(reward)}</div>` : "") +
      (from ? `<div class="gb-board-from">${gbEscapeHtml(from)}</div>` : "") +
      (bounty ? `<a class="gb-board-turnin" data-gb-board="${gbEscapeHtml(key)}" data-gb-bounty="${gbEscapeHtml(p.id)}">${gbEscapeHtml(gbT("Board.Bounty.TurnIn"))}</a>` : "") +
      `</div>`;
  }).join("");

  const shopHtml = gbNoticeBoardPosters(rows).map(p => {
    const taken = gbClaimHeld(p, now);
    return `<div class="gb-board-poster${taken ? " gb-board-taken" : ""}">` + seal(p.img) +
      `<div class="gb-board-wanted">${gbEscapeHtml(gbT("Board.Wanted"))}</div>` +
      `<div class="gb-board-what">${gbEscapeHtml(p.name)}</div>` +
      `<div class="gb-board-reward">${gbEscapeHtml(gbT("Board.Reward", { percent: p.percent }))}</div>` +
      `<div class="gb-board-from">${gbEscapeHtml(p.reason ? gbT("Board.From", { shop: p.shop, reason: p.reason }) : p.shop)}</div>` +
      (taken
        ? `<div class="gb-board-stamp">${gbEscapeHtml(gbT("Board.Taken"))}</div>` +
          `<div class="gb-board-by">${gbEscapeHtml(gbT("Board.TakenBy", { name: p.claim.name, date: gbClaimDate(p.claim.until) }))}</div>`
        : `<a class="gb-board-take" data-gb-shop="${gbEscapeHtml(p.uuid)}" data-gb-want="${gbEscapeHtml(p.key)}">${gbEscapeHtml(gbT("Board.Take"))}</a>`) +
      `</div>`;
  }).join("");

  if (!handHtml && !shopHtml) return `${intro}${newsHtml}${sheetHtml}<p>${gbEscapeHtml(gbT("Board.Empty", { town }))}</p>`;
  return `${intro}${newsHtml}${sheetHtml}<div class="gb-board-posters">${handHtml}${shopHtml}</div>`;
}

/**
 * The town's price sheet (idea 4, look C, the owner's pick of 2026-11-27): a printed list pinned at the top of the
 * board, each kind of goods with how far it stands from a common year. A figure changed since the morning's print is
 * struck through with the new one written over it in red ink and dated. The kinds that have not moved share one
 * line at the foot.
 *
 * @param {string} town
 * @param {{lines: Array<{type: string, pct: number, was?: number, at?: number}>, steady: string[]}} prices  from gbPriceSheetFor
 * @returns {string}
 */
function gbPriceSheetHtml(town, prices) {
  const e = gbEscapeHtml;
  const figure = (pct) => pct > 0 ? gbT("PriceBoard.Sheet.Dearer", { pct }) : pct < 0 ? gbT("PriceBoard.Sheet.Cheaper", { pct: -pct }) : gbT("PriceBoard.Sheet.Usual");
  const arrow = (pct) => pct > 0 ? ["is-up", "&#9650;"] : pct < 0 ? ["is-down", "&#9660;"] : ["is-steady", "&#9679;"];
  const line = (label, pct, value) => {
    const [cls, mark] = arrow(pct);
    return `<div class="gb-board-prices-line ${cls}"><span class="gb-board-prices-kind">${e(label)}</span><span class="gb-board-prices-dots"></span>`
      + `<span class="gb-board-prices-v">${value}</span><span class="gb-board-prices-arrow" aria-hidden="true">${mark}</span></div>`;
  };
  const rows = (prices?.lines ?? []).map(l => {
    if (l.was === undefined) return line(gbPriceUpper(gbPriceKindLabel(l.type)), l.pct, e(figure(l.pct)));
    const day = l.at ? gbWorldDay(l.at) : "";
    const fixed = day ? gbT("PriceBoard.Sheet.Fixed", { figure: figure(l.pct), date: day }) : figure(l.pct);
    return line(gbPriceUpper(gbPriceKindLabel(l.type)), l.pct, `<span class="gb-board-prices-inked"><s>${e(figure(l.was))}</s><em>${e(fixed)}</em></span>`);
  });
  if (prices?.steady?.length) rows.push(line(gbPriceUpper(gbPriceKindsText(prices.steady)), 0, e(figure(0))));
  return `<div class="gb-board-prices">`
    + `<div class="gb-board-prices-title">${e(gbT("PriceBoard.Sheet.Title", { town }))}</div>`
    + `<div class="gb-board-prices-sub">${e(gbT("PriceBoard.Sheet.Sub"))}</div>`
    + rows.join("")
    + `<div class="gb-board-prices-foot">${e(gbT("PriceBoard.Sheet.Foot"))}</div>`
    + `</div>`;
}

/**
 * A shop's own bounty on the board (look A, the owner's pick of 2026-11-27): the WANTED poster the party knows, with the
 * creature's face, the price and how many, where it was seen, a danger stamp, and the paying shop's wax seal at its foot.
 *
 * @param {object} p    the poster, as gbHandPoster keeps it, with its picture
 * @param {string} key  the board's name
 * @returns {string}
 */
function gbShopBountyPosterHtml(p, key) {
  const face = p.face || p.img;
  const pay = p.wanted ? gbT("ShopBounty.Poster.Pays", { gp: p.perGp, wanted: p.wanted }) : gbT("Board.Bounty.Reward", { gp: p.perGp, part: p.part });
  const day = p.seen?.at ? gbWorldDay(p.seen.at) : "";
  const place = p.seen?.place ?? "", away = Number(p.seen?.away) || 0;
  let seen = "";
  if (p.seen && away) seen = day ? gbCount("ShopBounty.Poster.Away", away, { place, date: day }) : gbCount("ShopBounty.Poster.AwayAt", away, { place });
  else if (p.seen) seen = day ? gbT("ShopBounty.Poster.Seen", { place, date: day }) : gbT("ShopBounty.Poster.SeenAt", { place });
  const paidAt = p.town ? gbT("ShopBounty.Poster.PaidAt", { shop: p.by, town: p.town }) : p.by;
  const danger = { nuisance: "ShopBounty.Danger.Nuisance", danger: "ShopBounty.Danger.Danger", deadly: "ShopBounty.Danger.Deadly" }[p.danger];
  return `<div class="gb-board-poster gb-board-hand gb-board-bounty gb-board-own${p.danger ? ` is-${p.danger}` : ""}">`
    + `<div class="gb-board-wanted">${gbEscapeHtml(gbT("Board.Wanted"))}</div>`
    + `<div class="gb-board-sub">${gbEscapeHtml(gbT("ShopBounty.Poster.Sub"))}</div>`
    + (face ? `<div class="gb-board-face"><img src="${gbEscapeHtml(face)}" alt=""></div>` : "")
    + `<div class="gb-board-what">${gbEscapeHtml(p.what)}</div>`
    + `<div class="gb-board-reward">${gbEscapeHtml(pay)}</div>`
    + (seen || p.why ? `<div class="gb-board-say">${gbEscapeHtml([seen, p.why].filter(Boolean).join(" "))}</div>` : "")
    + `<div class="gb-board-foot"><span class="gb-board-wax">${gbEscapeHtml(gbSealInitial(p.by))}</span><span>${gbEscapeHtml(paidAt)}</span></div>`
    + (danger ? `<div class="gb-board-danger">${gbEscapeHtml(gbT(danger))}</div>` : "")
    + `<a class="gb-board-turnin" data-gb-board="${gbEscapeHtml(key)}" data-gb-bounty="${gbEscapeHtml(p.id)}">${gbEscapeHtml(gbT("Board.Bounty.TurnIn"))}</a>`
    + `</div>`;
}

/** A hand-written poster's picture: the part a bounty wants, or a sealed letter. */
function gbHandPosterImage(poster) {
  return poster?.kind === "bounty" && poster.part ? gbPartIcon(poster.part) : GB_NOTICE_ICON;
}

/**
 * The picture for a want: a part's own (see gbPartIcon), or the wanted item's
 * art from where the want was drawn, or a plain bag.
 *
 * @param {object} want
 * @returns {string}
 */
function gbWantImage(want) {
  if (want?.part) return gbPartIcon(want.part);
  if (want?.img) return String(want.img);
  try {
    const found = want?.uuid ? fromUuidSync(want.uuid) : null;
    if (found?.img) return found.img;
  } catch { /* an index that is not loaded yet: the bag will do */ }
  return "icons/svg/item-bag.svg";
}

/** How many seconds this world's calendar gives a day. */
function gbSecondsPerDay() {
  const d = game.time?.calendar?.days;
  const n = Number(d?.secondsPerMinute) * Number(d?.minutesPerHour) * Number(d?.hoursPerDay);
  return Number.isFinite(n) && n > 0 ? n : 86400;
}

/**
 * A claim's last day, in this world's calendar: "14 Frostmoon". Written into
 * the board, so it is a date rather than "three days", which would be wrong
 * the next morning.
 *
 * @param {number} until  world time, in seconds
 * @returns {string}
 */
function gbClaimDate(until) {
  const day = gbWorldDay(until);
  if (day) return gbT("Board.Date", { date: day });
  const days = Math.max(1, Math.ceil(((Number(until) || 0) - (game.time?.worldTime ?? 0)) / gbSecondsPerDay()));
  return gbCount("Board.InDays", days);
}

/**
 * A world time as a day of this world's calendar: "12 August". Empty when the
 * world has no calendar to say it in.
 *
 * @param {number} t  world time, in seconds
 * @returns {string}
 */
function gbWorldDay(t) {
  try {
    const cal = game.time?.calendar;
    const c = cal?.timeToComponents?.(Number(t) || 0);
    const month = cal?.months?.values?.[c?.month];
    if (c && month) return gbT("Board.Day", { day: c.dayOfMonth + 1, month: game.i18n.localize(month.name) });
  } catch { /* no calendar */ }
  return "";
}

/** The journal folder boards live in, made once. */
async function gbNoticeBoardFolder(tag = null) {
  const found = game.folders.find(f => f.type === "JournalEntry" && f.getFlag?.(GB_ID, "noticeBoards"));
  if (found) return found;
  // A rehearsal that makes the folder tags it, so its clear-up takes it too.
  return Folder.create({ name: gbT("Board.Folder"), type: "JournalEntry", flags: { [GB_ID]: { noticeBoards: true, ...(tag ?? {}) } } });
}

/**
 * What a posted board is made of, as kept on its journal: the shops picked
 * for it (null for a town's own board, which lists its town), the posters
 * written by hand, and its market news.
 *
 * @param {JournalEntry} board
 * @returns {{key: string, shops: string[]|null, hand: Array, news: Array}}
 */
function gbBoardSpec(board) {
  const f = board?.flags?.[GB_ID] ?? {};
  return {
    key: String(f.noticeBoard ?? ""),
    shops: Array.isArray(f.boardShops) ? f.boardShops : null,
    hand: Array.isArray(f.posters) ? f.posters : [],
    news: Array.isArray(f.news) ? f.news : []
  };
}

/** Every board that has been posted. */
function gbPostedBoards() {
  return game.journal.filter(j => j.getFlag?.(GB_ID, "noticeBoard"));
}

/**
 * Post, or bring up to date, one notice board: a journal players can read,
 * listing what its shops still want and what has been written on it by hand.
 * A board's own shops, posters and news are kept on its journal; `create`
 * gives them to a board that does not exist yet. Written only when the page
 * would change.
 *
 * @param {string} key  the board's name: a town, for a town's board
 * @param {{shops?: string[]|null, hand?: Array, flags?: object}} [create]
 * @returns {Promise<JournalEntry|null>}
 */
async function gbPostNoticeBoard(key, create = {}) {
  if (!key) return null;
  const existing = gbNoticeBoardOf(key);
  const spec = existing ? gbBoardSpec(existing)
    : { key, shops: Array.isArray(create.shops) ? create.shops : null, hand: create.hand ?? [], news: [] };
  const shops = gbBoardShopsPick(gbShopsByTown(), key, spec.shops)
    .map(s => ({ ...s, wants: s.wants.map(w => ({ ...w, img: gbWantImage(w) })) }));
  const now = game.time?.worldTime ?? 0;
  // A town's own board carries its price sheet (idea 4); a board made by hand is no town's.
  const prices = !spec.shops && typeof gbPriceSheetFor === "function" ? gbPriceSheetFor(key, existing) : null;
  let news = spec.news;
  for (const text of prices?.newsLines ?? []) news = gbBoardNewsAdd(news, { text, at: now });
  const content = gbNoticeBoardHtml(key, gbNoticeBoardRows(shops), now, {
    hand: spec.hand.map(p => ({ ...p, img: gbHandPosterImage(p) })), news, key, prices
  });
  if (existing) {
    const page = existing.pages.contents[0];
    if (!page) await existing.createEmbeddedDocuments("JournalEntryPage", [{ name: key, type: "text", text: { content, format: 1 } }]);
    else if (page.text?.content !== content) await page.update({ "text.content": content });
    // What the sheet printed and corrected, and the lines it owes Around the market, kept for its next reading.
    const kept = {};
    if (prices && !gbPriceSheetSame(gbPriceSheetKept(existing), prices.state)) kept[`flags.${GB_ID}.prices`] = JSON.stringify(prices.state);
    if (news !== spec.news) kept[`flags.${GB_ID}.news`] = news;
    if (Object.keys(kept).length) await existing.update(kept);
    return existing;
  }
  const folder = await gbNoticeBoardFolder(create.flags ?? null);
  return JournalEntry.create({
    // A town's board says whose it is; a board made by hand is called what it was called.
    name: spec.shops ? key : gbT("Board.Name", { town: key }),
    folder: folder?.id ?? null,
    // A board is for the players. They read it; only the GM writes it.
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    flags: { [GB_ID]: {
      noticeBoard: key, ...(spec.shops ? { boardShops: spec.shops } : {}), posters: spec.hand, news,
      ...(prices ? { prices: JSON.stringify(prices.state) } : {}),
      ...(create.flags ?? {})
    } },
    pages: [{ name: key, type: "text", text: { content, format: 1 } }]
  });
}

/** Boards waiting to be rewritten, by town: a burst of changes is one write. */
const GB_BOARD_PENDING = new Map();

/**
 * The posted boards a shop is on: its town's own board, and any board it was
 * picked for.
 *
 * @param {Actor} actor
 * @returns {string[]} board keys
 */
function gbBoardKeysForShop(actor) {
  const town = gbShopTown(actor);
  return gbPostedBoards().map(gbBoardSpec)
    .filter(spec => spec.shops ? spec.shops.includes(actor?.uuid) : (!!town && spec.key === town))
    .map(spec => spec.key);
}

/**
 * Rewrite a posted board shortly, once. A town with no board is left alone,
 * and so is a board deleted while the rewrite waited: the rewrite only ever
 * updates, never posts. Found live, where deleting a shop queued a rewrite,
 * the board was deleted in the meantime, and the rewrite posted it again.
 */
function gbQueueBoard(town) {
  if (!town || !gbNoticeBoardOf(town)) return;
  clearTimeout(GB_BOARD_PENDING.get(town));
  GB_BOARD_PENDING.set(town, setTimeout(() => {
    GB_BOARD_PENDING.delete(town);
    if (!gbNoticeBoardOf(town)) return;
    gbPostNoticeBoard(town).catch(err => console.error(`Angel's Emporium | updating ${town}'s notice board failed:`, err));
  }, 400));
}

/**
 * Keep posted boards true: a shop's wants changed (a sale found one, a revisit
 * drew new ones), it was renamed, or it moved town. One GM writes.
 *
 * @param {Actor} actor
 * @param {object} changes
 */
function gbWatchBoards(actor, changes) {
  if (!gbResponsibleGM()) return;
  const shopChange = foundry.utils.getProperty(changes ?? {}, `flags.${GB_ID}.shop`);
  const folder = Object.hasOwn(changes ?? {}, "folder");
  if (shopChange === undefined && !Object.hasOwn(changes ?? {}, "name") && !folder) return;
  // A shop with no settlement is in its folder's town, so another folder is another town.
  if (folder || (shopChange && Object.hasOwn(shopChange, "settlement"))) {
    // Moved town: the one it left needs rewriting as well as the one it joined.
    for (const j of gbPostedBoards()) gbQueueBoard(j.getFlag(GB_ID, "noticeBoard"));
    return;
  }
  for (const key of gbBoardKeysForShop(actor)) gbQueueBoard(key);
}

/** A shop opening or closing in a town changes that town's board. */
function gbWatchBoardShops(actor) {
  if (!gbResponsibleGM()) return;
  if (!foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`)) return;
  for (const key of gbBoardKeysForShop(actor)) gbQueueBoard(key);
}

/**
 * Time moved: rewrite the boards of any town where a claim is on the books,
 * so one that has run out loses its stamp. A board whose page would not
 * change is not written (see gbPostNoticeBoard), so this costs a comparison.
 */
function gbWatchClaims() {
  if (!gbResponsibleGM()) return;
  const shops = gbShopsByTown();
  for (const spec of gbPostedBoards().map(gbBoardSpec)) {
    const listed = gbBoardShopsPick(shops, spec.key, spec.shops);
    if (listed.some(s => s.wants.some(w => w?.claim?.actorUuid && !w.met))) gbQueueBoard(spec.key);
  }
}

/** The socket kind a poster's Take it travels as. */
const GB_CLAIM_REQUEST = "claimRequest";

/**
 * Take it, pressed on a poster by whoever is reading the board: which of
 * their characters is taking it, then the GM's client writes it (the shop is
 * the GM's). The same list a harvest's "Taken apart by" offers: player
 * characters, the selected one first.
 *
 * @param {string} shopUuid
 * @param {string} key  the want's key, see gbWantKey
 */
async function gbTakePoster(shopUuid, key) {
  let shop = null;
  try { shop = shopUuid ? fromUuidSync(shopUuid) : null; } catch { shop = null; }
  const want = (foundry.utils.getProperty(shop ?? {}, `flags.${GB_ID}.shop.wants`) ?? []).find(w => gbWantKey(w) === key);
  if (!shop || !want || want.met) { gbWarn("Board.Claim.Gone"); return; }

  const choices = gbButcherChoices(gbCharacterRows(), {
    firstId: canvas?.tokens?.controlled?.[0]?.actor?.id ?? game.user.character?.id ?? null
  });
  if (!choices.length) { gbWarn("Board.Claim.NoCharacter"); return; }
  const id = choices.length === 1 ? choices[0].id : await gbAskWhoTakes(choices, want.name);
  const actor = id ? game.actors.get(id) : null;
  if (!actor) return;

  const now = game.time?.worldTime ?? 0;
  if (!gbCanClaim(want, actor.uuid, now)) {
    gbWarn("Board.Claim.Held", { name: want.claim?.name ?? "", date: gbClaimDate(want.claim?.until) });
    return;
  }
  if (game.user.isGM) { await gbClaimPoster({ shopUuid, key, actorUuid: actor.uuid }); return; }
  gbAskGM(GB_CLAIM_REQUEST, { shopUuid, key, actorUuid: actor.uuid }, { asked: "Board.Claim.Asked", askedData: { want: want.name } });
}

/**
 * Which character is taking the poster, when the player has several.
 *
 * @param {Array<{id: string, name: string}>} choices
 * @param {string} what
 * @returns {Promise<string|null>}
 */
async function gbAskWhoTakes(choices, what, { ask = "Board.Claim.Who", ok = "GRAND-BAZAAR.Board.Take" } = {}) {
  const id = await gbDialog.prompt({
    window: { title: "GRAND-BAZAAR.Board.Claim.Title", icon: "fas fa-thumbtack" },
    content: `<p>${gbEscapeHtml(gbT(ask, { want: what }))}</p>
      <select name="who">${gbPeopleOptionsHtml(choices)}</select>`,
    ok: { label: ok, callback: (event, button) => button.form.elements.who.value },
    rejectClose: false
  });
  return id ?? null;
}

/**
 * Write a claim, on the GM's client: the character must be the asker's, the
 * want still open and not held for anyone else. One shop's claims one at a
 * time, so two players pressing at once cannot both take the same poster.
 *
 * @param {{shopUuid: string, key: string, actorUuid: string, userId?: string|null}} request
 * @returns {Promise<boolean>}
 */
function gbClaimPoster(request) {
  return gbOneAtATime(`claim:${request?.shopUuid ?? ""}`, () => gbClaimPosterNow(request));
}

/** The claim itself, once it is this shop's turn. */
async function gbClaimPosterNow({ shopUuid, key, actorUuid, userId = null }) {
  const shop = shopUuid ? await fromUuid(shopUuid) : null;
  const actor = actorUuid ? await fromUuid(actorUuid) : null;
  const user = userId ? game.users.get(userId) : game.user;
  const tell = (level, k, data) => gbTellUser(user?.id ?? game.user.id, level, k, data);
  if (!shop || !actor || !gbShopData(shop)) return false;
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER")) {
    console.warn(`Angel's Emporium | a claim named ${actor.name} (${actor.uuid}), which ` +
      `${userId ?? "no user"} does not own. Nothing was taken.`);
    return false;
  }

  const wants = foundry.utils.getProperty(shop, `flags.${GB_ID}.shop.wants`) ?? [];
  const want = wants.find(w => gbWantKey(w) === key);
  const now = game.time?.worldTime ?? 0;
  if (!want || want.met) { tell("warn", "Board.Claim.Gone"); return false; }
  if (!gbCanClaim(want, actor.uuid, now)) {
    tell("warn", "Board.Claim.Held", { name: want.claim?.name ?? "", date: gbClaimDate(want.claim?.until) });
    return false;
  }

  const until = gbClaimUntil(now, gbSetting("claimDays", GB_CLAIM_DAYS_DEFAULT), gbSecondsPerDay());
  await gbSetShopWants(shop, gbClaimWant(wants, key, { actorUuid: actor.uuid, name: actor.name, until }));
  tell("info", "Board.Claim.Done", { actor: actor.name, want: want.name, shop: shop.name, date: gbClaimDate(until) });
  return true;
}

/** A player's Take it, arriving at the responsible GM. */
async function gbOnClaimRequest(data, senderId = null) {
  if (data?.kind !== GB_CLAIM_REQUEST) return;
  if (!gbResponsibleGM()) return;
  // For whoever really sent it: gbClaimPoster checks that they own the character.
  const from = senderId;
  await gbClaimPoster({
    shopUuid: String(data.shopUuid ?? ""), key: String(data.key ?? ""),
    actorUuid: String(data.actorUuid ?? ""), userId: from ? String(from) : null
  });
}

/**
 * Every claim still running in a town, for the GM's window.
 *
 * @param {string} town
 * @param {number} now
 * @returns {Array<{shopUuid: string, key: string, what: string, shop: string, by: string}>}
 */
function gbTownClaims(town, now, picked = null) {
  const out = [];
  for (const s of gbBoardShopsPick(gbShopsByTown(), town, picked)) {
    for (const w of s.wants) {
      if (w?.met || !gbClaimHeld(w, now)) continue;
      out.push({ shopUuid: s.uuid, key: gbWantKey(w), what: w.name, shop: s.name,
        by: gbT("Board.TakenBy", { name: w.claim.name, date: gbClaimDate(w.claim.until) }) });
    }
  }
  return out;
}

// ── writing on a board by hand ────────────────────────────────────────────

/**
 * Pin a hand-written poster (a notice or a bounty) to a board, posting the
 * board first if it has not been. A bounty with no one named as asking takes
 * the name of the shop paying it.
 *
 * @param {string} key    the board's name
 * @param {object} input  the form's fields, see gbHandPoster
 * @returns {Promise<{board: JournalEntry, poster: object}|{error: string}>}
 */
async function gbAddHandPoster(key, input) {
  if (!key) return { error: "Board.Hand.NeedBoard" };
  const made = gbHandPoster(input, foundry.utils.randomID());
  if (made.error) return made;
  const poster = made.poster;
  if (poster.kind === "bounty" && !poster.by && poster.payer) {
    try { poster.by = fromUuidSync(poster.payer)?.name ?? ""; } catch { poster.by = ""; }
  }
  let board = gbNoticeBoardOf(key);
  if (!board) board = await gbPostNoticeBoard(key, { hand: [poster] });
  else {
    await board.setFlag(GB_ID, "posters", [...gbBoardSpec(board).hand, poster]);
    await gbPostNoticeBoard(key);
  }
  return { board, poster };
}

/** Take a hand-written poster down. */
async function gbRemoveHandPoster(key, posterId) {
  const board = gbNoticeBoardOf(key);
  if (!board) return false;
  const hand = gbBoardSpec(board).hand;
  if (!hand.some(p => p.id === posterId)) return false;
  await board.setFlag(GB_ID, "posters", hand.filter(p => p.id !== posterId));
  await gbPostNoticeBoard(key);
  return true;
}

/**
 * A line of market news on every posted board a shop is on: "New stock at the
 * Hallharn Stall". Said now, in this world's words, and dated.
 *
 * @param {Actor} shop
 * @param {string} textKey
 * @param {{force?: boolean}} [opts]
 * @returns {Promise<number>} how many boards heard it
 */
async function gbBoardNews(shop, textKey, { force = false } = {}) {
  // `force` (0.169.2): the GM who pressed a button writes the news even when another GM keeps the clocks.
  if (!shop || !(gbResponsibleGM() || (force && game.user?.isGM))) return 0;
  const text = gbT(textKey, { shop: shop.name });
  const at = game.time?.worldTime ?? 0;
  let told = 0;
  for (const key of gbBoardKeysForShop(shop)) {
    const board = gbNoticeBoardOf(key);
    if (!board) continue;
    await board.setFlag(GB_ID, "news", gbBoardNewsAdd(gbBoardSpec(board).news, { text, at }));
    gbQueueBoard(key);
    told++;
  }
  return told;
}

// ── bounties, paid on proof ──────────────────────────────────────────────

/** The socket kind a player's Turn in travels as. */
const GB_BOUNTY_REQUEST = "bountyRequest";

/** A character's things, as gbBountyProof reads them. */
function gbProofItems(actor) {
  return (actor?.items ?? []).map(i => ({
    id: i.id, name: i.name, qty: Number(i.system?.quantity) || 1,
    harvest: foundry.utils.getProperty(i, `flags.${GB_ID}.harvest`) ?? null,
    claims: foundry.utils.getProperty(i, `flags.${GB_ID}.bountyClaims`) ?? {}
  }));
}

/** A bounty on a posted board, or null. */
function gbFindBounty(key, bountyId) {
  const board = gbNoticeBoardOf(key);
  const bounty = board ? gbBoardSpec(board).hand.find(p => p.id === bountyId && p.kind === "bounty") : null;
  return bounty ? { board, bounty } : null;
}

/**
 * Turn in, pressed on a bounty by whoever is reading the board: which of their
 * characters brings the proof, then the GM is asked to pay. Nothing moves
 * until the GM presses Pay.
 *
 * @param {string} key       the board's name
 * @param {string} bountyId
 */
async function gbTurnInBounty(key, bountyId) {
  const found = gbFindBounty(key, bountyId);
  if (!found) { gbWarn("Board.Bounty.Gone"); return; }
  const { bounty } = found;
  // A trader's bounty pinned here is turned in at that trader, from the party's pool of kills.
  if (bounty.trader) {
    const shop = await fromUuid(bounty.trader.shop);
    if (!shop) { gbWarn("Board.Bounty.Gone"); return; }
    await gbTurnInTraderBounty(shop, bounty.trader.id);
    return;
  }
  const choices = gbButcherChoices(gbCharacterRows(), {
    firstId: canvas?.tokens?.controlled?.[0]?.actor?.id ?? game.user.character?.id ?? null
  });
  if (!choices.length) { gbWarn("Board.Claim.NoCharacter"); return; }
  const id = choices.length === 1 ? choices[0].id
    : await gbAskWhoTakes(choices, bounty.what, { ask: "Board.Bounty.Who", ok: "GRAND-BAZAAR.Board.Bounty.TurnIn" });
  const actor = id ? game.actors.get(id) : null;
  if (!actor) return;
  if (!gbBountyProof(bounty, gbProofItems(actor)).count) {
    gbWarn("Board.Bounty.NoProof", { actor: actor.name, part: bounty.part, creature: bounty.creature });
    return;
  }
  if (game.user.isGM) { await gbOfferBounty({ key, bountyId, actorUuid: actor.uuid }); return; }
  gbAskGM(GB_BOUNTY_REQUEST, { key, bountyId, actorUuid: actor.uuid }, { asked: "Board.Bounty.Asked", askedData: { what: bounty.what } });
}

/**
 * On the GM's client: check the proof again and whisper the GM a card with
 * what it comes to and a Pay button.
 *
 * @param {{key: string, bountyId: string, actorUuid: string, userId?: string|null}} request
 * @returns {Promise<boolean>}
 */
async function gbOfferBounty({ key, bountyId, actorUuid, userId = null }) {
  const found = gbFindBounty(key, bountyId);
  const actor = actorUuid ? await fromUuid(actorUuid) : null;
  const user = userId ? game.users.get(userId) : game.user;
  const tell = (level, k, data) => gbTellUser(user?.id ?? game.user.id, level, k, data);
  // A trader's bounty is never paid as a board's: its own door counts the pool and pays once.
  if (!found || !actor || found.bounty.trader) { tell("warn", "Board.Bounty.Gone"); return false; }
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER")) {
    console.warn(`Angel's Emporium | a bounty turn-in named ${actor.name} (${actor.uuid}), which ` +
      `${userId ?? "no user"} does not own. Nothing was offered.`);
    return false;
  }
  const { bounty } = found;
  const proof = gbBountyProof(bounty, gbProofItems(actor));
  if (!proof.count) {
    tell("warn", "Board.Bounty.NoProof", { actor: actor.name, part: bounty.part, creature: bounty.creature });
    return false;
  }
  const gp = gbBountyAmount(bounty, proof.count);
  const payload = { key, bountyId, actorUuid: actor.uuid, userId: user?.id ?? null };
  await ChatMessage.create(gbRehearsalMessage(actor, {
    speaker: { alias: bounty.by || GB_TITLE },
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="grand-bazaar-report">
      <div>${gbEscapeHtml(gbCount("Board.Bounty.Card", proof.count, { actor: actor.name, what: bounty.what, part: bounty.part, gp }))}</div>
      <div class="gb-report-meta">${gbEscapeHtml(proof.rows.map(r => `${r.count} ${r.name}`).join(", "))}</div>
      <button type="button" class="gb-pay-bounty" data-gb-bounty='${JSON.stringify(payload).replace(/'/g, "&apos;")}'>
        <i class="fas fa-coins"></i> ${gbEscapeHtml(gbT("Board.Bounty.Pay", { gp }))}
      </button>
    </div>`
  }));
  if (user && user.id !== game.user.id) tell("info", "Board.Bounty.Sent", { what: bounty.what });
  return true;
}

/** A player's Turn in, arriving at the responsible GM. */
async function gbOnBountyRequest(data, senderId = null) {
  if (data?.kind !== GB_BOUNTY_REQUEST) return;
  if (!gbResponsibleGM()) return;
  // For whoever really sent it: gbOfferBounty checks that they own the character.
  const from = senderId;
  await gbOfferBounty({
    key: String(data.key ?? ""), bountyId: String(data.bountyId ?? ""),
    actorUuid: String(data.actorUuid ?? ""), userId: from ? String(from) : null
  });
}

/**
 * Pay a bounty, on the GM's press: the proof counted again, the reward paid
 * (from the till of the shop that posted it, or from nowhere when the town
 * did), and each piece of proof marked as counted for this bounty. The party
 * keeps its parts, and can still sell them. One bounty and character at a
 * time, so a double press pays once.
 *
 * @param {{key: string, bountyId: string, actorUuid: string, userId?: string|null}} payload
 * @returns {Promise<boolean>}
 */
function gbPayBounty(payload, messageId = null) {
  return gbOneAtATime(`bounty:${payload?.bountyId ?? ""}:${payload?.actorUuid ?? ""}`, async () => {
    // The card remembers it was paid (0.153.0), so a second GM's press, or one
    // after a reload, finds it paid. Marked first; taken off again if nothing was paid.
    const message = messageId ? game.messages?.get?.(messageId) ?? null : null;
    if (message?.getFlag?.(GB_ID, "paid")) { gbWarn("Board.Bounty.CardPaid"); return false; }
    if (message) await message.setFlag(GB_ID, "paid", true);
    let paid = false;
    try { paid = await gbPayBountyNow(payload); }
    finally { if (!paid && message) await message.unsetFlag(GB_ID, "paid"); }
    return paid;
  });
}

/**
 * Write what a bounty has paid for on the bounty itself (0.153.0): how many of
 * each harvest's parts. A part's own mark is lost when Item Piles stacks it
 * into another of the same name; this is not.
 *
 * @param {JournalEntry} board
 * @param {string} bountyId
 * @param {Array<{cut?: string, count: number}>} rows
 * @returns {Promise<boolean>}
 */
async function gbRecordBountyPaid(board, bountyId, rows) {
  const cuts = (rows ?? []).filter(r => r?.cut);
  if (!board || !cuts.length) return false;
  const hand = gbBoardSpec(board).hand.map(p => {
    if (p.id !== bountyId) return p;
    const paid = { ...(p.paid && typeof p.paid === "object" ? p.paid : {}) };
    for (const r of cuts) paid[r.cut] = (Number(paid[r.cut]) || 0) + (Number(r.count) || 0);
    return { ...p, paid };
  });
  await board.setFlag(GB_ID, "posters", hand);
  return true;
}

/** The payment itself, once it is this bounty's turn. */
async function gbPayBountyNow({ key, bountyId, actorUuid, userId = null }) {
  const found = gbFindBounty(key, bountyId);
  const actor = actorUuid ? await fromUuid(actorUuid) : null;
  if (!found || !actor || found.bounty.trader) { gbWarn("Board.Bounty.Gone"); return false; }
  const { bounty } = found;
  const proof = gbBountyProof(bounty, gbProofItems(actor));
  if (!proof.count) { gbWarn("Board.Bounty.AlreadyPaid", { actor: actor.name }); return false; }
  const gp = gbBountyAmount(bounty, proof.count);

  const payer = bounty.payer ? await fromUuid(bounty.payer) : null;
  if (bounty.payer && !payer) { gbWarn("Board.Bounty.NoPayer", { what: bounty.what }); return false; }
  const by = payer?.name ?? bounty.by ?? "";
  const payTo = gbBountyPayee(actor, { gp, by, what: bounty.what, kind: "board" });
  if (payer) {
    if (!(await gbPayFromTill(payer, payTo, gp))) { gbWarn("Board.Bounty.CannotCover", { shop: payer.name, gp }); return false; }
  } else {
    await gbAddCoins(payTo, gbNormaliseCoins({ gp }));
  }
  gbBountyPaid({ hero: actor, payTo, gp, by, what: bounty.what, kind: "board" });

  await actor.updateEmbeddedDocuments("Item", proof.rows.map(r => {
    const claims = { ...(foundry.utils.getProperty(actor.items.get(r.id), `flags.${GB_ID}.bountyClaims`) ?? {}) };
    claims[bountyId] = (Number(claims[bountyId]) || 0) + r.count;
    return { _id: r.id, [`flags.${GB_ID}.bountyClaims`]: claims };
  }));
  await gbRecordBountyPaid(found.board, bountyId, proof.rows);
  try { await gbWordFromBounty(actor, payer, bounty.what); } catch (err) { console.warn("Angel's Emporium | word of the bounty:", err); }

  // Whispered to the GM and whoever owns the character, like a want's payment.
  const told = new Set(ChatMessage.getWhisperRecipients("GM").map(u => u.id));
  for (const u of game.users) if (actor.testUserPermission(u, "OWNER")) told.add(u.id);
  await ChatMessage.create(gbRehearsalMessage(actor, {
    speaker: { alias: bounty.by || GB_TITLE },
    whisper: [...told],
    content: `<div class="grand-bazaar-report">${gbEscapeHtml(
      gbCount("Board.Bounty.Paid", proof.count, { actor: actor.name, gp, what: bounty.what, part: bounty.part }))}</div>`
  }));
  return true;
}

// ── a board on the map ───────────────────────────────────────────────────

/**
 * Drop a pin for a posted board on a scene, in the middle of the view when it
 * is the scene being looked at, or the middle of the scene otherwise. Players
 * who can read the board open it by clicking the pin.
 *
 * @param {string} key
 * @param {Scene} [scene]
 * @returns {Promise<NoteDocument|null>}
 */
async function gbPinBoard(key, scene = canvas?.scene ?? null) {
  const board = gbNoticeBoardOf(key);
  if (!board) { gbWarn("Board.Pin.NotPosted"); return null; }
  if (!scene) { gbWarn("Board.Pin.NoScene"); return null; }
  const d = scene.dimensions ?? {};
  const viewed = scene === canvas?.scene && canvas?.stage?.pivot;
  const x = Math.round(viewed ? canvas.stage.pivot.x : (Number(d.sceneX) || 0) + (Number(d.sceneWidth) || 1000) / 2);
  const y = Math.round(viewed ? canvas.stage.pivot.y : (Number(d.sceneY) || 0) + (Number(d.sceneHeight) || 1000) / 2);
  const [note] = await scene.createEmbeddedDocuments("Note", [{
    entryId: board.id, x, y, texture: { src: GB_BOARD_PIN_ICON }, iconSize: 48, text: board.name, fontSize: 24
  }]);
  if (note) gbInfo("Board.Pin.Done", { board: board.name, scene: scene.name });
  return note ?? null;
}

/**
 * Every board the window can offer: each town with shops, and each board made
 * by hand, posted or not, with what it holds.
 *
 * @returns {Array<{key: string, label: string, shops: number, open: number, posted: boolean, custom: boolean, picked: string[]|null}>}
 */
function gbBoardRows() {
  const shops = gbShopsByTown();
  const rows = gbBoardTowns(shops).map(t => ({ key: t.town, label: t.town, shops: t.shops, open: t.open, custom: false, picked: null }));
  for (const board of gbPostedBoards()) {
    const spec = gbBoardSpec(board);
    if (rows.some(r => r.key === spec.key)) continue;
    const listed = gbBoardShopsPick(shops, spec.key, spec.shops);
    rows.push({
      key: spec.key, label: spec.shops ? board.name : spec.key, custom: !!spec.shops, picked: spec.shops,
      shops: listed.length, open: listed.reduce((n, s) => n + s.wants.filter(w => !w?.met).length, 0)
    });
  }
  return rows.map(r => ({ ...r, posted: !!gbNoticeBoardOf(r.key) }));
}

/** The words for a hand-written poster's kind. A switch, so the lang test finds both. */
function gbHandKindLabel(kind) {
  return gbT(kind === "bounty" ? "Board.Hand.KindBounty" : "Board.Hand.KindNotice");
}

/** The fields of a poster form, read off the element that holds them. */
function gbReadPosterForm(root) {
  const get = (n) => root?.querySelector?.(`[name="${n}"]`)?.value ?? "";
  return {
    kind: get("kind"), what: get("what"), reward: get("reward"), by: get("by"), why: get("why"),
    creature: get("creature"), part: get("part"), perGp: get("perGp"), payer: get("payer")
  };
}

/** Show a poster form's notice fields or its bounty fields, by its kind. */
function gbWirePosterKind(root) {
  const set = root?.querySelector?.(".gb-board-write");
  const kind = set?.querySelector?.('[name="kind"]');
  if (!set || !kind) return;
  set.dataset.kind = kind.value;
  kind.addEventListener("change", () => { set.dataset.kind = kind.value; });
}

/** What a poster form offers: the parts a bounty can ask for, and who can pay. */
function gbPosterFormContext() {
  return {
    parts: Object.keys(GB_PART_ICONS).sort(),
    payers: gbShopsByTown().map(s => ({ uuid: s.uuid, name: s.name })).sort((a, b) => a.name.localeCompare(b.name))
  };
}

const { ApplicationV2: GBBoardsAppV2, HandlebarsApplicationMixin: GBBoardsHbs } = foundry.applications.api;

/** Every board: post it, bring it up to date, open it, show it, pin it, write on it. */
class GBNoticeBoards extends GBBoardsHbs(GBBoardsAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-notice-boards",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.NoticeBoards", icon: "fas fa-thumbtack", resizable: true },
    position: { width: 640, height: 720 },
    classes: ["grand-bazaar", "gb-dialog", "gb-notice-boards"],
    actions: {
      post: GBNoticeBoards.#onPost, open: GBNoticeBoards.#onOpen, show: GBNoticeBoards.#onShow,
      pin: GBNoticeBoards.#onPin, release: GBNoticeBoards.#onRelease, takeDown: GBNoticeBoards.#onTakeDown,
      writePoster: GBNoticeBoards.#onWritePoster, newBoard: GBNoticeBoards.#onNewBoard,
      postAll: GBNoticeBoards.#onPostAll, factionTowns: GBNoticeBoards.#onFactionTowns, towns: GBNoticeBoards.#onTowns,
      priceNewsAdd: GBNoticeBoards.#onPriceNewsAdd, priceNewsEnd: GBNoticeBoards.#onPriceNewsEnd
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/notice-boards.hbs" } };

  async _prepareContext() {
    const now = game.time?.worldTime ?? 0;
    const rows = gbBoardRows();
    return {
      boards: rows.map(r => {
        const board = gbNoticeBoardOf(r.key);
        return {
          ...r,
          // "8 shops · asking for 16" (0.154.0); it read "Shops: 8. Asked for: 16."
          counts: [gbCount("Board.Shops", r.shops), gbCount("Board.Asking", r.open)].join(" · "),
          claims: gbTownClaims(r.key, now, r.picked),
          hand: board ? gbBoardSpec(board).hand.map(p => ({ id: p.id, what: p.what, kindLabel: gbHandKindLabel(p.kind) })) : [],
          // Price news for a town (2026-11-27): its live lines, each with End it, and Add news. The GM's alone.
          priceNews: !r.custom && typeof gbPriceNewsTownContext === "function" ? gbPriceNewsTownContext(r.key) : null
        };
      }),
      boardOptions: rows.map(r => ({ key: r.key, label: r.label })),
      none: !rows.length,
      // Lorekeeper's factions tied to towns, for its feuds to move prices (idea 4).
      lore: typeof gbPriceLoreActive === "function" && gbPriceLoreActive(),
      ...gbPosterFormContext()
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    gbWirePosterKind(this.element);
  }

  static async #onPost(event, target) {
    const town = target?.closest("[data-town]")?.dataset?.town;
    if (!town) return;
    await gbPostNoticeBoard(town);
    gbInfo("Board.Done", { town });
    this.render();
  }

  static async #onOpen(event, target) {
    const town = target?.closest("[data-town]")?.dataset?.town;
    gbNoticeBoardOf(town)?.sheet?.render(true);
  }

  /** Open the board on every connected player's screen. */
  static async #onShow(event, target) {
    const town = target?.closest("[data-town]")?.dataset?.town;
    const board = gbNoticeBoardOf(town);
    if (!board) return;
    await foundry.documents.collections.Journal.show(board, { force: true });
  }

  /** Drop a pin for the board on the scene being looked at. */
  static async #onPin(event, target) {
    const town = target?.closest("[data-town]")?.dataset?.town;
    if (town) await gbPinBoard(town);
  }

  /** Put a taken poster back on the board. */
  static async #onRelease(event, target) {
    const row = target?.closest("[data-claim]");
    const shop = row?.dataset?.shop ? await fromUuid(row.dataset.shop) : null;
    if (!shop) return;
    const wants = foundry.utils.getProperty(shop, `flags.${GB_ID}.shop.wants`) ?? [];
    await gbSetShopWants(shop, gbReleaseClaim(wants, row.dataset.claim));
    this.render();
  }

  /** Take a hand-written poster down. */
  static async #onTakeDown(event, target) {
    const town = target?.closest("[data-town]")?.dataset?.town;
    const id = target?.closest("[data-poster]")?.dataset?.poster;
    if (town && id && await gbRemoveHandPoster(town, id)) this.render();
  }

  /** Pin up the poster written in the form. */
  static async #onWritePoster() {
    const form = this.element.querySelector(".gb-board-write");
    const key = form?.querySelector('[name="board"]')?.value ?? "";
    const made = await gbAddHandPoster(key, gbReadPosterForm(form));
    if (made.error) { gbWarn(made.error); return; }
    gbInfo("Board.Hand.Done", { what: made.poster.what, board: made.board?.name ?? key });
    this.render();
  }

  static async #onNewBoard() {
    new GBNewBoard({ onMade: () => this.render() }).render(true);
  }

  /** The Towns page (0.173.0): which shop is in which town. The boards follow when it closes. */
  static async #onTowns() {
    const app = gbOpenTowns();
    app?.addEventListener?.("close", () => { if (this.rendered) this.render(); }, { once: true });
  }

  /** Which towns each Lorekeeper faction trades in. */
  static async #onFactionTowns() {
    await gbFactionTownsDialog();
  }

  /** Price news: put news on this town's prices by hand. */
  static async #onPriceNewsAdd(event, target) {
    const town = target?.closest("[data-town]")?.dataset?.town;
    if (town && await gbPriceNewsAddDialog(town)) this.render();
  }

  /** Price news: end one piece of news early in this town. */
  static async #onPriceNewsEnd(event, target) {
    const town = target?.closest("[data-town]")?.dataset?.town;
    const id = target?.closest("[data-news]")?.dataset?.news;
    if (town && id && await gbPriceNewsEndAsk(id, town)) this.render();
  }

  static async #onPostAll() {
    const keys = gbBoardRows().map(r => r.key);
    for (const key of keys) await gbPostNoticeBoard(key);
    gbInfoCount("Board.DoneAll", keys.length);
    this.render();
  }
}

/**
 * A board made by hand: name it, pick any shops (a town's, or ones with no
 * town at all), and write posters of your own, with the board as it will read
 * beside the form.
 */
class GBNewBoard extends GBBoardsHbs(GBBoardsAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-new-board",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Board.New.Title", icon: "fas fa-thumbtack", resizable: true },
    position: { width: 860, height: 680 },
    classes: ["grand-bazaar", "gb-dialog", "gb-new-board"],
    actions: { addPoster: GBNewBoard.#onAddPoster, dropPoster: GBNewBoard.#onDropPoster, create: GBNewBoard.#onCreate }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/new-board.hbs" } };

  #name = "";
  #picked = new Set();
  #hand = [];

  async _prepareContext() {
    const shops = gbShopsByTown();
    const byTown = new Map();
    for (const s of shops) {
      const town = s.town || gbT("Board.New.NoTown");
      if (!byTown.has(town)) byTown.set(town, []);
      byTown.get(town).push({ uuid: s.uuid, name: s.name, picked: this.#picked.has(s.uuid), open: s.wants.filter(w => !w?.met).length });
    }
    const groups = [...byTown.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([town, list]) => ({ town, shops: list.sort((a, b) => a.name.localeCompare(b.name)) }));
    const listed = gbBoardShopsPick(shops, this.#name, [...this.#picked])
      .map(s => ({ ...s, wants: s.wants.map(w => ({ ...w, img: gbWantImage(w) })) }));
    return {
      name: this.#name,
      groups,
      hand: this.#hand.map(p => ({ id: p.id, what: p.what, kindLabel: gbHandKindLabel(p.kind) })),
      preview: gbNoticeBoardHtml(this.#name || gbT("Board.New.Unnamed"), gbNoticeBoardRows(listed), game.time?.worldTime ?? 0,
        { hand: this.#hand.map(p => ({ ...p, img: gbHandPosterImage(p) })), key: this.#name }),
      ...gbPosterFormContext()
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    gbWirePosterKind(this.element);
    // On change, not on every keystroke: the preview walks every shop.
    this.element.querySelector('[name="name"]')?.addEventListener("change", (event) => {
      this.#name = event.target.value;
      this.render();
    });
    for (const box of this.element.querySelectorAll('input[name="shop"]')) {
      box.addEventListener("change", () => {
        if (box.checked) this.#picked.add(box.value); else this.#picked.delete(box.value);
        this.render();
      });
    }
  }

  static async #onAddPoster() {
    const made = gbHandPoster(gbReadPosterForm(this.element.querySelector(".gb-board-write")), foundry.utils.randomID());
    if (made.error) { gbWarn(made.error); return; }
    const poster = made.poster;
    if (poster.kind === "bounty" && !poster.by && poster.payer) {
      try { poster.by = fromUuidSync(poster.payer)?.name ?? ""; } catch { poster.by = ""; }
    }
    this.#hand.push(poster);
    this.render();
  }

  static async #onDropPoster(event, target) {
    const id = target?.closest("[data-poster]")?.dataset?.poster;
    this.#hand = this.#hand.filter(p => p.id !== id);
    this.render();
  }

  static async #onCreate() {
    const name = String(this.element.querySelector('[name="name"]')?.value ?? this.#name).trim();
    if (!name) { gbWarn("Board.New.NeedName"); return; }
    if (gbNoticeBoardOf(name)) { gbWarn("Board.New.Exists", { name }); return; }
    if (gbShopsByTown().some(s => s.town === name)) { gbWarn("Board.New.IsTown", { name }); return; }
    if (!this.#picked.size && !this.#hand.length) { gbWarn("Board.New.Empty"); return; }
    const board = await gbPostNoticeBoard(name, { shops: [...this.#picked], hand: this.#hand });
    if (!board) return;
    gbInfo("Board.New.Done", { name });
    board.sheet?.render(true);
    this.options.onMade?.();
    await this.close();
  }
}

Object.assign(globalThis, {
  GBWantLookup, GB_BOUNTY_REQUEST, GBNewBoard, GB_CLAIM_REQUEST, GB_BOARD_PENDING, GBNoticeBoards
});

(globalThis.GB_RAN ??= new Set()).add("scripts/wants-lookup.js");
