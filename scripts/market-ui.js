/**
 * grand-bazaar | market-ui.js
 *
 * Remembering a trade, and pushing it into the prices of a whole settlement.
 *
 * Kept apart from market.js so the arithmetic stays pure and this file holds
 * the only thing that reads documents and writes flags.
 *
 * What counts as one market is the shop's TOWN (idea 4, 2026-11-27): the
 * settlement it was made for when it says one, else its folder, the one
 * meaning of "town" the notice boards read as well (gbShopTown). Before, the
 * market went by folder alone and the boards by settlement alone, so a shop
 * moved between folders could show one town's prices on another town's
 * board. A shop in neither is its own little market, which is right: a lone
 * roadside trader is not glutted by what you sold in the city.
 */

/**
 * The town a shop is in: its settlement, else its folder's name, else "".
 * The market groups by this and so do the notice boards.
 *
 * @param {Actor} actor
 * @returns {string}
 */
function gbShopTown(actor) {
  return gbTownName({
    settlement: foundry.utils.getProperty(actor ?? {}, `flags.${GB_ID}.shop.settlement`),
    folderName: actor?.folder?.name, shopName: actor?.name
  });
}

/** Which market a shop trades in: its town's, or its own when it has none. */
function gbMarketKey(actor) {
  return gbMarketKeyFor({
    settlement: foundry.utils.getProperty(actor ?? {}, `flags.${GB_ID}.shop.settlement`),
    folderName: actor?.folder?.name, shopName: actor?.name, id: actor?.id
  });
}

/** Every shop of ours trading in the same market. */
function gbMarketShops(key) {
  return game.actors.filter(a => gbShopData(a) && gbMarketKey(a) === key);
}

/** @returns {object} the whole world's memory */
function gbAllMarkets() {
  const stored = gbSetting("marketMemory", {});
  return stored && typeof stored === "object" ? stored : {};
}

/** @param {object} memory @returns {Promise<void>} */
async function gbSaveMarkets(memory) {
  await game.settings.set(GB_ID, "marketMemory", memory ?? {});
}

/**
 * What one settlement can absorb, read off the shops in it.
 *
 * The wealth dial rather than the settlement journal, because every shop has
 * a dial and only a generated settlement has a journal. The dial most of the
 * town's shops carry (the richer on a tie), so every shop in a town and its
 * price sheet read one figure: the board must never disagree with the shelf.
 *
 * @param {Actor} actor
 * @param {Actor[]|null} [shops]  the market's shops, when the caller has them already
 * @returns {number}
 */
function gbMarketReferenceFor(actor, shops = null) {
  const steps = gbWealthTable();
  shops ??= actor ? gbMarketShops(gbMarketKey(actor)) : [];
  const counts = new Map();
  for (const a of shops.length ? shops : [actor]) {
    const w = gbShopData(a)?.dials?.wealth;
    const id = steps[w] ? w : "town";
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let best = "town", most = -1;
  for (const [id, n] of counts) {
    if (n > most || (n === most && (steps[id]?.purseGp ?? 0) > (steps[best]?.purseGp ?? 0))) { best = id; most = n; }
  }
  return gbMarketReference(steps[best]?.purseGp ?? steps.town.purseGp, GB_MARKET_DEFAULTS);
}

/**
 * Trade and news together for one market, as the shelf and the board read
 * them. News is a town's, so a lone shop's market feels none.
 *
 * @param {string} key
 * @param {Actor} actor  any shop in it, for the town's wealth
 * @param {number} [now]
 * @param {Actor[]|null} [shops]  the market's shops, when the caller has them already
 * @returns {Object<string, number>}
 */
function gbMarketPressures(key, actor, now = gbNowWorldTime(), shops = null) {
  const trade = gbMarketState(gbAllMarkets()[key] ?? {}, now, gbMarketReferenceFor(actor, shops), GB_MARKET_DEFAULTS);
  const news = gbPriceNewsPressures(gbPriceNewsAll(), gbMarketKeyTown(key), now);
  return gbMarketCombine(trade, news, GB_MARKET_DEFAULTS);
}

/**
 * Write a market's current pressure onto every shop in it.
 *
 * The theme's own table is rebuilt from the theme rather than read back off
 * the actor, because reading back would compound: yesterday's glut is already
 * in the number, and multiplying it again every trade would run a price to
 * nothing in a week.
 *
 * @param {string} key
 * @returns {Promise<number>} how many shops were rewritten
 */
async function gbApplyMarket(key) {
  if (!gbResponsibleGM()) return 0;

  const shops = gbMarketShops(key);
  if (!shops.length) return 0;

  const overrides = gbSetting("themeOverrides", {});
  const known = gbKnownItemTypes();
  // One town, one figure for every shop in it, and the same one its price sheet prints.
  const pressures = gbMarketPressures(key, shops[0], gbNowWorldTime(), shops);
  const dayFactors = gbMarketDayFactors(gbPriceNewsAll(), gbMarketKeyTown(key), gbNowWorldTime());
  let written = 0;

  for (const actor of shops) {
    const shop = gbShopData(actor);
    const theme = gbResolveTheme(shop?.themeId, overrides);

    const base = gbItemTypePriceModifiers(theme, known);
    const rows = gbMarketModifiers(base, pressures, known);
    // A market day moves both sides of the shelf (idea 9, 0.180.0).
    const dayRows = gbMarketDayRows(rows, dayFactors, known);

    // Only when it would actually say something different. This runs on every
    // tick of the world clock as well as on every trade, and a settlement that
    // remembers nothing must not rewrite four shops a second time for it.
    const current = foundry.utils.getProperty(actor, `flags.${GB_IP}.data.itemTypePriceModifiers`) ?? [];
    if (gbSameModifiers(current, dayRows)) continue;
    // Rows the GM set by hand are theirs (0.153.0): every tick of the clock
    // wrote over them. The market remembers what it wrote, to know its own.
    if (!gbMarketOwnsRows(current, base, shop?.marketRows)) continue;

    try {
      await actor.update({ [`flags.${GB_IP}.data.itemTypePriceModifiers`]: dayRows, [`flags.${GB_ID}.shop.marketRows`]: dayRows });
      written++;
    } catch (err) {
      console.error(`Angel's Emporium | could not price ${actor.name} to its market:`, err);
    }
  }
  // The town's price sheet follows its shelves.
  if (written && typeof gbQueueBoard === "function") gbQueueBoard(gbMarketKeyTown(key));
  return written;
}

/**
 * Bring every market up to date with the clock.
 *
 * The decay is computed when a number is READ, which is the right way to store
 * it and not enough on its own: nothing read it between trades, so a glutted
 * town stayed glutted until somebody traded there again. Measured -- a
 * fortnight passed, the memory correctly halved from 0.24 to 0.12, and the
 * smith went on offering the old figure.
 *
 * Cheap in the ordinary case because gbApplyMarket writes only when a row
 * would actually change, and a settled market changes nothing.
 *
 * @returns {Promise<number>} how many shops were repriced
 */
async function gbRefreshMarkets() {
  if (!gbResponsibleGM()) return 0;
  if (!gbSetting("marketEnabled", true)) return 0;

  // Every market that remembers a trade, and every town news has touched, lapsed news included: it is read as
  // ended here, so its prices go back, and only then swept away.
  const keys = new Set(Object.keys(gbAllMarkets()));
  for (const n of gbPriceNewsAll()) for (const town of n?.towns ?? []) keys.add(`town:${town}`);
  let written = 0;
  for (const key of keys) written += await gbApplyMarket(key);
  await gbPriceNewsSweep();
  gbPriceBoardsNewDay();
  return written;
}

function gbRegisterMarketHooks() {
  gbOnGMHook("updateWorldTime", () => {
    gbRefreshMarkets().catch(err =>
      console.error("Angel's Emporium | repricing the markets failed:", err));
  });
  // A shop moved town (another folder, another settlement): it trades in its new town's market.
  gbOnGMHook("updateActor", (actor, changes) => {
    if (!gbResponsibleGM() || !gbSetting("marketEnabled", true) || !gbShopData(actor)) return;
    const moved = Object.hasOwn(changes ?? {}, "folder") || foundry.utils.hasProperty(changes ?? {}, `flags.${GB_ID}.shop.settlement`);
    if (moved) gbApplyMarket(gbMarketKey(actor)).catch(err => console.warn("Angel's Emporium | repricing a moved shop failed:", err));
  });
  gbRegisterPriceNewsHooks();
  // While the party is away (2026-11-27): Lorekeeper's hook, the clock, the Hours window.
  gbRegisterAwayHooks();
}

/**
 * A trade happened. Remember it, and reprice the street.
 *
 * Called with the goods themselves rather than a total, because the item type
 * is what a market remembers and only the documents know it. The journal
 * records the trade but not the type, and it prunes; this needs its own store
 * for both reasons.
 *
 * @param {Actor} shop
 * @param {Array<{type: string, gp: number}>} lines  gp positive when the party SOLD
 * @returns {Promise<void>}
 */
async function gbRememberTrade(shop, lines) {
  if (!gbResponsibleGM()) return;
  if (!gbSetting("marketEnabled", true)) return;
  if (!shop || !lines?.length) return;
  // A rehearsal's trades are not the campaign's, and its shop is thrown away:
  // an entry for it would outlive it in the world's settings. Found live.
  if (foundry.utils.getProperty(shop, `flags.${GB_ID}.rehearsal`)) return;

  const key = gbMarketKey(shop);
  const all = gbAllMarkets();
  let memory = all[key] ?? {};
  const now = gbNowWorldTime();

  for (const line of lines) {
    if (!line?.type || !line?.gp) continue;
    memory = gbMarketRecord(memory, { type: line.type, gp: line.gp, worldTime: now }, GB_MARKET_DEFAULTS);
  }

  await gbSaveMarkets({ ...all, [key]: memory });
  await gbApplyMarket(key);
}

// ── While the party is away (2026-11-27): the answer to Lorekeeper's "lorekeeper.whileAway" ──
//
// The pure half is at the foot of market.js. This half reads the shops, answers
// the hook with Lorekeeper's away.add and away.note, writes a change only when
// Lorekeeper calls its apply (Begin tonight pressed, the change let stand,
// changed or held back; never one struck), takes each change off again on the
// world clock, and adds the three fields a shop needs to its Hours window.

/** Whether shops change while the party is away: the world setting, off until the GM turns it on. */
function gbAwayOn() {
  return gbSetting("awayShops", false) === true;
}

/** Every shop of ours as gbAwayPlan wants it, rehearsal shops left out. */
function gbAwayShops() {
  return game.actors.filter(a => gbShopData(a) && !foundry.utils.getProperty(a, `flags.${GB_ID}.rehearsal`)).map(a => ({
    id: a.id, name: a.name, town: typeof gbShopTown === "function" ? gbShopTown(a) : String(gbShopData(a)?.settlement || a.folder?.name || ""), market: gbMarketKey(a), shop: gbShopData(a)
  }));
}

/** A few names as one phrase: "A, B and C", at most three and how many more. */
function gbAwayList(names) {
  const list = [...new Set((names ?? []).filter(Boolean))];
  const shown = list.slice(0, 3);
  if (list.length > 3) shown.push(gbCount("Art.AndMore", list.length - 3));
  try { return new Intl.ListFormat(game.i18n?.lang ?? "en", { style: "long", type: "conjunction" }).format(shown); }
  catch { return shown.join(", "); }
}

/** An item type's name as Foundry says it, or the type itself for one of a GM's own categories. */
function gbAwayTypeLabel(type) {
  const key = CONFIG.Item?.typeLabels?.[type];
  return key ? game.i18n.localize(key) : String(type ?? "");
}

/**
 * Lorekeeper is building the GM's page: offer the shops' changes and say what
 * is already so. The GM's client only, with the world setting on.
 * @param {object} away  Lorekeeper's payload: days, weeks, worldFrom, worldTo, seed, moves, flares, add, note
 */
function gbAwayAnswer(away) {
  if (!game.user?.isGM || !gbAwayOn() || !away || typeof away.add !== "function") return;
  const shops = gbAwayShops();
  const group = gbT("Away.Group");
  for (const c of gbAwayPlan(shops, away)) {
    const actor = game.actors.get(c.shopId);
    if (!actor) continue;
    if (c.kind === "price") {
      const share = gbT(Math.abs(c.sixths) >= 2 ? "Away.Third" : "Away.Sixth");
      const up = c.sixths > 0;
      away.add({
        id: `gb:price:${c.shopId}`, group, label: c.name,
        detail: [c.town, up ? gbCount("Away.PriceUp", c.days, { share, faction: c.faction }) : gbCount("Away.PriceDown", c.days, { share, faction: c.faction })].filter(Boolean).join(" · "),
        say: up ? gbT("Away.SayUp", { faction: c.faction, shop: c.name }) : gbT("Away.SayDown", { faction: c.faction, shop: c.name }),
        edit: { price: c.sixths, days: c.days },
        apply: (edited) => gbAwayApplyPrice(actor, edited?.price ?? c.sixths, edited?.days ?? c.days)
      });
    } else {
      away.add({
        id: `gb:shut:${c.shopId}`, group, label: c.name,
        detail: [c.town, gbCount("Away.Shut", c.days, { week: c.week })].filter(Boolean).join(" · "),
        say: gbT("Away.SayShut", { shop: c.name }),
        edit: { days: c.days },
        apply: (edited) => gbAwayApplyShut(actor, edited?.days ?? c.days)
      });
    }
  }
  if (typeof away.note !== "function") return;
  const markets = Object.entries(gbAllMarkets()).map(([key, memory]) => {
    const first = gbMarketShops(key)[0];
    return first ? { town: gbShopTown(first) || first.name, memory, referenceGp: gbMarketReferenceFor(first) } : null;
  }).filter(Boolean);
  const so = gbAwayAlreadySo(shops, markets, away, GB_MARKET_DEFAULTS);
  const notes = [];
  if (so.restocked.length) notes.push(gbT("Away.NoteRestocked", { shops: gbAwayList(so.restocked) }));
  if (so.eased.length) notes.push(gbT("Away.NoteEased", { list: gbAwayList(so.eased.map(e => gbT("Away.EasedIn", { type: gbAwayTypeLabel(e.type), town: e.town }))) }));
  for (const n of notes.slice(0, GB_AWAY.maxNotes)) away.note(n);
}

/**
 * A price change let stand (or changed, or held back: it happens either way):
 * the shop's buy price moves by sixths, on top of anything already there, and
 * comes off by itself when its days are up. "As they were" changes nothing.
 */
async function gbAwayApplyPrice(actor, sixths, days) {
  const shop = gbShopData(actor);
  if (!shop || !game.user?.isGM || !Math.round(Number(sixths) || 0)) return false;
  const current = Number(foundry.utils.getProperty(actor, `flags.${GB_IP}.data.buyPriceModifier`)) || 1;
  const { awayPrice, buy } = gbAwayPriceOn(shop.awayPrice ?? null, current, sixths, gbNowWorldTime(), days);
  await actor.update({ [`flags.${GB_IP}.data.buyPriceModifier`]: buy, [`flags.${GB_ID}.shop.awayPrice`]: awayPrice });
  return true;
}

/**
 * A closure let stand: the shop is held shut against its hours, as Close now
 * does, until its days are up. Held shut outright, even where the hours already
 * have it shut, so the morning does not open it.
 */
async function gbAwayApplyShut(actor, days) {
  if (!gbShopData(actor) || !game.user?.isGM) return false;
  const n = Math.max(1, Math.min(60, Math.round(Number(days)) || 1));
  await actor.update({
    [`flags.${GB_ID}.shop.held`]: "closed",
    [`flags.${GB_ID}.shop.awayShut`]: { until: gbNowWorldTime() + n * GB_MARKET_DAY },
    [`flags.${GB_IP}.data.openTimes.status`]: "closed"
  });
  await gbSetShopTokensHidden(actor, true);
  return true;
}

/** A closure over: back on its hours, the hold let go. */
async function gbAwayReopen(actor) {
  const shop = gbShopData(actor);
  const closed = gbEvaluateSchedule(game.time?.components, gbNowWorldTime(), shop?.hours, null).closed;
  await actor.update({
    [`flags.${GB_ID}.shop.held`]: null,
    [`flags.${GB_ID}.shop.-=awayShut`]: null,
    [`flags.${GB_IP}.data.openTimes.status`]: closed ? "closed" : "open"
  });
  await gbSetShopTokensHidden(actor, closed);
}

/**
 * The world clock moved: each price change and closure kept in step. After the
 * clock's own restocks (the same one-at-a-time line), so a restock that wrote
 * the dial's price back is put right, and a lapsed change comes off once.
 */
function gbAwayTick(worldTime) {
  if (!gbResponsibleGM()) return Promise.resolve();
  return gbOneAtATime("world-clock", async () => {
    for (const actor of game.actors.filter(a => gbShopData(a)?.awayPrice || gbShopData(a)?.awayShut)) {
      const shop = gbShopData(actor);
      try {
        const price = gbAwayPriceStep(shop.awayPrice, Number(foundry.utils.getProperty(actor, `flags.${GB_IP}.data.buyPriceModifier`)) || 1, worldTime);
        const changes = {};
        if (price.buy !== null) changes[`flags.${GB_IP}.data.buyPriceModifier`] = price.buy;
        if (price.drop) changes[`flags.${GB_ID}.shop.-=awayPrice`] = null;
        if (Object.keys(changes).length) await actor.update(changes);
        const shut = gbAwayShutStep(shop.awayShut, shop.held, worldTime);
        if (shut.open) await gbAwayReopen(actor);
        else if (shut.drop) await actor.update({ [`flags.${GB_ID}.shop.-=awayShut`]: null });
      } catch (err) {
        console.warn(`Angel's Emporium | while the party was away, ${actor.name}:`, err);
      }
    }
  });
}

/**
 * The Hours window for one shop gains three fields, with the setting on and
 * Lorekeeper there to ask: the faction it answers to, which way its prices go
 * when that faction moves, and whether it may shut while the party is away.
 * Kept at once, for this shop only; the window's own Save never reads them.
 */
function gbAwayDressSchedule(app, element) {
  const actor = app?.actor;
  const root = element instanceof HTMLElement ? element : app?.element;
  const api = game.modules.get("the-lorekeeper");
  if (!actor || !root || !game.user?.isGM || !gbAwayOn() || !api?.active || !api.api?.whileAway) return;
  if (root.querySelector("[data-gb-away]")) return;
  const shop = gbShopData(actor) ?? {};
  const tie = gbAwayTie(shop);
  const factions = (api.api.factions?.() ?? []).filter(f => f?.id);
  const option = (value, label, on) => `<option value="${gbEscapeHtml(value)}"${on ? " selected" : ""}>${gbEscapeHtml(label)}</option>`;
  const box = document.createElement("fieldset");
  box.className = "gb-away-fields";
  box.dataset.gbAway = "";
  box.innerHTML = `<legend>${gbEscapeHtml(gbT("Away.Legend"))}</legend>`
    + `<div class="form-group"><label for="gb-away-faction">${gbEscapeHtml(gbT("Away.AnswersTo"))}</label><select id="gb-away-faction" data-gb-away-field="faction">`
    + option("", gbT("Away.AnswersNone"), !tie) + factions.map(f => option(f.id, f.name, tie?.faction === f.id)).join("") + `</select></div>`
    + `<div class="form-group"><label for="gb-away-way">${gbEscapeHtml(gbT("Away.Way"))}</label><select id="gb-away-way" data-gb-away-field="way">`
    + option("up", gbT("Away.WayUp"), tie?.way !== "down") + option("down", gbT("Away.WayDown"), tie?.way === "down") + `</select></div>`
    + `<div class="form-group"><label><input type="checkbox" data-gb-away-field="shut"${shop.mayShut ? " checked" : ""}> ${gbEscapeHtml(gbT("Away.MayShut"))}</label></div>`
    + `<p class="hint">${gbEscapeHtml(gbT("Away.FieldsHint"))}</p>`;
  const write = () => {
    const faction = box.querySelector('[data-gb-away-field="faction"]')?.value ?? "";
    const way = box.querySelector('[data-gb-away-field="way"]')?.value === "down" ? "down" : "up";
    const shut = !!box.querySelector('[data-gb-away-field="shut"]')?.checked;
    return actor.update({
      ...(faction ? { [`flags.${GB_ID}.shop.tiedTo`]: { faction, way } } : { [`flags.${GB_ID}.shop.-=tiedTo`]: null }),
      ...(shut ? { [`flags.${GB_ID}.shop.mayShut`]: true } : { [`flags.${GB_ID}.shop.-=mayShut`]: null })
    }).catch(err => console.warn("Angel's Emporium | the shop's ties while away:", err));
  };
  for (const el of box.querySelectorAll("[data-gb-away-field]")) el.addEventListener("change", write);
  (root.querySelector(".gb-body") ?? root.querySelector(".window-content") ?? root).append(box);
}

/** The hook Lorekeeper calls, the world clock, and the Hours window. */
function gbRegisterAwayHooks() {
  Hooks.on("lorekeeper.whileAway", (away) => {
    try { gbAwayAnswer(away); } catch (err) { console.warn("Angel's Emporium | while the party was away:", err); }
  });
  gbOnGMHook("updateWorldTime", (worldTime) => {
    gbAwayTick(worldTime).catch(err => console.warn("Angel's Emporium | while the party was away, the clock:", err));
  });
  Hooks.on("renderGBScheduleDialog", (app, element) => {
    try { gbAwayDressSchedule(app, element); } catch (err) { console.warn("Angel's Emporium | the shop's ties while away:", err); }
  });
}

// ── the price board: Lorekeeper's feuds and each town's price sheet (idea 4, look C) ──

/**
 * A printed price sheet pinned on each town's notice board lists the town's going prices; a change is a red ink
 * correction over the printed figure, with a dated line in Around the market. Two things move a price: the party's
 * own trade (the market above) and news, which today is a feud in Lorekeeper between factions tied to the town.
 * A feud moves nothing until the GM says so on a whispered card. With no Lorekeeper none of the news runs, and the
 * sheet still shows the market's own gluts.
 */

/** Lorekeeper's id: its record (a world setting) holds the factions and their feuds. */
const GB_LORE_ID = "the-lorekeeper";

/** The feuds as last seen on this client, to tell what changed. Null until first read. */
let GB_PRICE_FEUDS_SEEN = null;

/** The world day the boards were last brought to, for the morning's reprint. */
let GB_PRICE_LAST_DAY = null;

/** Every piece of price news, running or lapsed. */
function gbPriceNewsAll() {
  const list = gbSetting("marketNews", []);
  return Array.isArray(list) ? list : [];
}

/** @param {Array} list */
async function gbSavePriceNews(list) {
  await game.settings.set(GB_ID, "marketNews", Array.isArray(list) ? list : []);
}

/** Which towns each Lorekeeper faction trades in, as the GM tied them: { factionId: [town] }. */
function gbFactionTowns() {
  const map = gbSetting("factionTowns", {});
  return map && typeof map === "object" ? map : {};
}

/** Whether Lorekeeper is on in this world. */
function gbPriceLoreActive() {
  return !!game.modules?.get?.(GB_LORE_ID)?.active;
}

/** Lorekeeper's record, read only. Null when it is not there. */
function gbPriceLoreRecord() {
  if (!gbPriceLoreActive()) return null;
  try {
    const record = game.settings.get(GB_LORE_ID, "record");
    return record && typeof record === "object" ? record : null;
  } catch { return null; }
}

/** Ask (the default) or off. There is no "by itself": a feud moves prices only on the GM's yes. */
function gbPriceNewsMode() {
  return gbSetting("priceNews", "ask") === "off" ? "off" : "ask";
}

/** Every town with a shop in it, by name. */
function gbPriceTownNames() {
  return [...new Set(gbShopsByTown().map(s => s.town).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** A kind of goods as the sheet says it, in lower case: "weapons", "armour". */
function gbPriceKindLabel(type) {
  const label = CONFIG?.Item?.typeLabels?.[type];
  const fallback = label ? game.i18n.localize(label).toLowerCase() : String(type ?? "");
  return gbLabel("PriceKind", type, fallback);
}

/** A run of kinds of goods as words: "weapons and armour". */
function gbPriceKindsText(types) {
  return gbListWords((types ?? []).map(gbPriceKindLabel));
}

/** The first letter up, for a line that starts with a kind. */
function gbPriceUpper(text) {
  const s = String(text ?? "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── the sheet ──

/**
 * A town's price sheet as its board should print it now, with any lines it owes Around the market. Null when the
 * sheet is off, the market is off, or the town has no shops. News already said its own line when the GM let it
 * move, so only what trade turned gets a line here.
 *
 * @param {string} town
 * @param {JournalEntry|null} [board]  the board, for the sheet it last printed
 * @returns {{state: object, lines: Array, steady: string[], told: Array, newsLines: string[]}|null}
 */
function gbPriceSheetFor(town, board = null) {
  try {
    if (!town || !gbSetting("priceSheet", true) || !gbSetting("marketEnabled", true)) return null;
    const key = `town:${town}`;
    const shops = gbMarketShops(key);
    if (!shops.length) return null;
    const now = gbNowWorldTime();
    const sheet = gbPriceSheet(gbPriceSheetKept(board), gbPricePercents(gbMarketPressures(key, shops[0], now, shops)),
      { day: Math.floor(now / gbSecondsPerDay()), at: now });
    const byNews = new Set(Object.keys(gbPriceNewsPressures(gbPriceNewsAll(), town, now)));
    const groups = new Map();
    for (const t of sheet.told) {
      if (byNews.has(t.type)) continue;
      groups.set(t.dir, [...(groups.get(t.dir) ?? []), t.type]);
    }
    const newsLines = [];
    for (const [dir, types] of groups) {
      const kinds = gbPriceUpper(gbPriceKindsText(types));
      if (dir > 0) newsLines.push(gbT("PriceBoard.News.Dearer", { kinds, why: gbT("PriceBoard.Trade.Dearer") }));
      else if (dir < 0) newsLines.push(gbT("PriceBoard.News.Cheaper", { kinds, why: gbT("PriceBoard.Trade.Cheaper") }));
      else newsLines.push(gbT("PriceBoard.News.Usual", { kinds }));
    }
    return { ...sheet, newsLines };
  } catch (err) {
    console.warn(`Angel's Emporium | ${town}'s price sheet could not be read:`, err);
    return null;
  }
}

/**
 * What a board's sheet last printed. Kept as a JSON string, so each write replaces it whole: Foundry merges an
 * object flag on update, and a correction taken off would have stayed.
 *
 * @param {JournalEntry|null} board
 * @returns {object|null}
 */
function gbPriceSheetKept(board) {
  const raw = board?.getFlag?.(GB_ID, "prices");
  if (!raw) return null;
  try { return typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
}

/** A new world day: every town's board reprints its sheet, its corrections folded in. Only boards that change are written. */
function gbPriceBoardsNewDay() {
  if (typeof gbPostedBoards !== "function") return;
  const day = Math.floor(gbNowWorldTime() / gbSecondsPerDay());
  if (GB_PRICE_LAST_DAY === day) return;
  GB_PRICE_LAST_DAY = day;
  for (const spec of gbPostedBoards().map(gbBoardSpec)) if (!spec.shops) gbQueueBoard(spec.key);
}

/** A line in Around the market on a town's board, if it has one. */
async function gbPriceBoardNews(town, text) {
  const board = typeof gbNoticeBoardOf === "function" ? gbNoticeBoardOf(town) : null;
  if (!board || !text) return false;
  await board.setFlag(GB_ID, "news", gbBoardNewsAdd(gbBoardSpec(board).news, { text, at: gbNowWorldTime() }));
  gbQueueBoard(town);
  return true;
}

/** News that ran its time is taken off the books. The refresh before this already read it as ended. */
async function gbPriceNewsSweep(now = gbNowWorldTime()) {
  const list = gbPriceNewsAll();
  const live = gbPriceNewsActive(list, now);
  if (live.length === list.length) return 0;
  await gbSavePriceNews(live);
  return list.length - live.length;
}

// ── Lorekeeper's feuds, and the GM's card ──

/** Remember the feuds as they stand, so the next change can be told apart. */
function gbPriceLoreSeen() {
  const feuds = gbPriceLoreRecord()?.feuds;
  GB_PRICE_FEUDS_SEEN = structuredClone(Array.isArray(feuds) ? feuds : []);
}

/**
 * Lorekeeper saved its record. Every GM's client keeps its copy of the feuds; the GM who writes drafts a card for
 * each feud that should move prices, or let them go. Lorekeeper fires no hook for feuds, so the record is read.
 *
 * @returns {Promise<number>} cards drafted
 */
async function gbPriceOnLoreRecord() {
  const record = gbPriceLoreRecord();
  const feuds = Array.isArray(record?.feuds) ? record.feuds : [];
  const before = GB_PRICE_FEUDS_SEEN;
  GB_PRICE_FEUDS_SEEN = structuredClone(feuds);
  if (before === null) return 0;
  if (!gbResponsibleGM() || gbPriceNewsMode() === "off" || !gbSetting("marketEnabled", true)) return 0;
  let drafted = 0;
  for (const change of gbPriceFeudChanges(before, feuds)) {
    if (await gbPriceDraftCard(change, record)) drafted++;
  }
  return drafted;
}

/** Every price news card the chat holds, with its message. */
function gbPriceNewsCards() {
  const out = [];
  for (const message of game.messages ?? []) {
    const d = message?.getFlag?.(GB_ID, "priceNews");
    if (d) out.push({ message, d });
  }
  return out;
}

/**
 * One change to a feud, drafted as the GM's card. A card still waiting on the same feud is written over rather than
 * a second one sent. A start that would push what is already pushed, or an end with nothing running, asks nothing.
 *
 * @param {{kind: string, feud: object, was: string|null}} change
 * @param {object} record  Lorekeeper's record, for the factions' names
 * @returns {Promise<ChatMessage|null>}
 */
async function gbPriceDraftCard(change, record) {
  const feudId = String(change?.feud?.id ?? "");
  if (!feudId) return null;
  const open = gbPriceNewsCards().find(c => c.d.feudId === feudId && c.d.state === "open");
  const running = gbPriceNewsAll().find(n => n?.id === `feud:${feudId}`);
  const same = (a, b) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());
  const lapse = async () => { if (open) await gbPriceNewsWrite(open.message, { ...open.d, state: "lapsed" }); return null; };
  if (change.kind === "end" && !running) return lapse();
  const d = gbPriceFeudDraft(change, { factionTowns: gbFactionTowns(), now: gbNowWorldTime(), dayLength: gbSecondsPerDay() });
  if (!d) return null;
  if (d.kind === "start" && running && same(running.push, d.push)) return lapse();
  if (d.kind === "end") d.push = { ...(running.push ?? {}) };
  const names = new Map((record?.factions ?? []).map(f => [f?.id, String(f?.name ?? f?.id ?? "")]));
  d.names = { a: names.get(d.a) ?? d.a, b: names.get(d.b) ?? d.b };
  d.state = "open";
  if (open) return gbPriceNewsWrite(open.message, d);
  return ChatMessage.create({
    speaker: { alias: GB_TITLE },
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    content: gbPriceNewsCardHtml(d),
    flags: { [GB_ID]: { priceNews: d } }
  });
}

/** The card, written again as the draft now stands. */
async function gbPriceNewsWrite(message, d) {
  if (!message) return null;
  return message.update({ content: gbPriceNewsCardHtml(d), [`flags.${GB_ID}.priceNews`]: d });
}

/** When news lapses, as a day of this world's calendar, or a count of days. */
function gbPriceNewsUntilText(d) {
  const day = d.until ? gbWorldDay(d.until) : "";
  if (day) return gbT("PriceBoard.Card.Until", { date: day });
  const days = Math.max(1, Math.round(((Number(d.until) || 0) - (Number(d.at) || 0)) / gbSecondsPerDay()));
  return gbCount("PriceBoard.Card.ForDays", days);
}

/**
 * The GM's card (look C): which feud, which goods, how much and for how long, where, and what players will read;
 * Let it move in the rubric, Towns, Not this time. Once answered, the last line says what was done.
 *
 * @param {object} d  the draft
 * @returns {string}
 */
function gbPriceNewsCardHtml(d) {
  const e = gbEscapeHtml;
  const words = gbPriceFeudWords(d, d.kind, d.names);
  const why = gbT(words.why.key, words.why.data);
  const say = gbT(words.say.key, words.say.data);
  const types = Object.keys(d.push ?? {});
  const kinds = gbPriceKindsText(types);
  const towns = d.state === "open" ? gbPriceFeudTowns(d, gbFactionTowns()) : (d.towns ?? []);
  const start = d.kind === "start";
  const why2 = [towns.length ? gbT("PriceBoard.Card.Towns", { towns: gbListWords(towns) }) : gbT("PriceBoard.Card.NoTowns")];
  if (start) {
    const sizes = gbListWords(types.map(t => gbT("PriceBoard.Card.Size", { kind: gbPriceKindLabel(t), pct: Math.round((Number(d.push[t]) || 0) * 100) })));
    why2.push(gbT("PriceBoard.Card.Sizes", { sizes: gbPriceUpper(sizes), until: gbPriceNewsUntilText(d) }));
  } else why2.push(gbT("PriceBoard.Card.Back", { kinds: gbPriceUpper(kinds) }));
  why2.push(gbT(d.shown ? "PriceBoard.Card.Shown" : "PriceBoard.Card.Hidden", { say }));
  const foot = { moved: start ? "PriceBoard.Card.Moved" : "PriceBoard.Card.Eased", not: "PriceBoard.Card.Left", lapsed: "PriceBoard.Card.Lapsed" }[d.state];
  const button = (act, word, main = false) =>
    `<button type="button" class="gb-price-news-btn${main ? " gb-act" : ""}" data-gb-price-news="${act}">${e(word)}</button>`;
  return `<div class="grand-bazaar-report gb-price-news-card is-${e(d.state)}">`
    + `<div class="gb-pn-head">${e(gbT("PriceBoard.Card.Head"))}</div>`
    + `<p class="gb-pn-lead"><b>${e(gbT("PriceBoard.Card.Why", { why }))}</b> ${e(gbT(start ? "PriceBoard.Card.AskStart" : "PriceBoard.Card.AskEnd", { kinds }))}</p>`
    + `<ul class="gb-pn-why">${why2.map(l => `<li>${e(l)}</li>`).join("")}</ul>`
    + (d.state === "open"
      ? `<div class="gb-pn-btns">${button("move", gbT("PriceBoard.Card.Move"), true)}${button("towns", gbT("PriceBoard.Card.TownsButton"))}${button("not", gbT("PriceBoard.Card.Not"))}</div>`
      : `<div class="gb-pn-foot">${e(gbT(foot, { towns: gbListWords(towns) }))}</div>`)
    + `</div>`;
}

/**
 * The GM's yes: the news goes on the books (or comes off), the shops of each town are priced to it, and each
 * town's board gets a line saying why, in the words players may read.
 *
 * @param {object} d       the draft
 * @param {string[]} towns
 * @returns {Promise<void>}
 */
async function gbPriceNewsMove(d, towns) {
  const now = gbNowWorldTime();
  const id = `feud:${d.feudId}`;
  const list = gbPriceNewsAll();
  const old = list.find(n => n?.id === id);
  const words = gbPriceFeudWords(d, d.kind, d.names);
  const say = gbT(words.say.key, words.say.data);
  const start = d.kind === "start";
  const span = Math.max(gbSecondsPerDay(), (Number(d.until) || 0) - (Number(d.at) || 0));
  await gbSavePriceNews(start
    ? gbPriceNewsPut(list, { id, source: { kind: "feud", id: d.feudId }, towns, push: { ...d.push }, say, why: gbT(words.why.key, words.why.data), at: now, until: now + span })
    : gbPriceNewsDrop(list, id));
  const touched = [...new Set([...towns, ...(old?.towns ?? [])])];
  const kinds = gbPriceUpper(gbPriceKindsText(Object.keys(start ? d.push : (old?.push ?? d.push))));
  const text = gbT(start ? "PriceBoard.News.Dearer" : "PriceBoard.News.Easing", { kinds, why: say });
  for (const town of touched) {
    await gbApplyMarket(`town:${town}`);
    await gbPriceBoardNews(town, text);
  }
}

/** A button on the card, pressed by a GM. */
async function gbPriceNewsPress(action, messageId) {
  const message = game.messages?.get?.(messageId);
  const d = message?.getFlag?.(GB_ID, "priceNews");
  if (!d || d.state !== "open") return;
  if (action === "towns") {
    if (await gbFactionTownsDialog([d.a, d.b])) await gbPriceNewsWrite(message, d);
    return;
  }
  if (action === "not") { await gbPriceNewsWrite(message, { ...d, state: "not" }); return; }
  if (action !== "move") return;
  const towns = gbPriceFeudTowns(d, gbFactionTowns());
  if (!towns.length) { gbWarn("PriceBoard.Card.NeedTowns"); return; }
  await gbPriceNewsMove(d, towns);
  await gbPriceNewsWrite(message, { ...d, towns, state: "moved" });
}

// ── price news by hand, and ending it early (the Notice boards window, 2026-11-27) ──

/** One kind moved, in words: "weapons 10% dearer". */
function gbPriceNewsSizeText(size) {
  return gbT(size.dir > 0 ? "PriceNews.Size.Dearer" : "PriceNews.Size.Cheaper", { kind: gbPriceKindLabel(size.type), pct: size.pct });
}

/**
 * A town's live price news for the GM, as the Notice boards window lists it: what moves and how much, until when,
 * what players read, and where it came from. GM only; null for a player.
 *
 * @param {string} town
 * @returns {{lines: Array<{id: string, text: string, reads: string, from: string}>, count: number}|null}
 */
function gbPriceNewsTownContext(town) {
  if (!game.user?.isGM || !town) return null;
  const now = gbNowWorldTime();
  const lines = gbPriceNewsLines(gbPriceNewsAll(), town, now).map(l => {
    const sizes = gbPriceUpper(gbListWords(l.sizes.map(gbPriceNewsSizeText)));
    const date = l.until ? gbWorldDay(l.until) : "";
    const days = l.until ? Math.max(1, Math.ceil((l.until - now) / gbSecondsPerDay())) : 0;
    const text = date ? gbT("PriceNews.Line.Until", { sizes, date }) : days ? gbCount("PriceNews.Line.ForDays", days, { sizes }) : gbT("PriceNews.Line.Open", { sizes });
    return {
      id: l.id, text, reads: gbT("PriceNews.Line.Reads", { say: l.say }),
      from: l.source === "feud" ? gbT("PriceNews.Line.Feud", { why: l.why }) : gbT("PriceNews.Line.Hand")
    };
  });
  return { lines, count: lines.length };
}

/**
 * The town's shops priced to its news again and its board told, so board and shelf agree, with its line in Around
 * the market (the sheet leaves news to say its own).
 */
async function gbPriceNewsReprice(town, line = "") {
  await gbApplyMarket(`town:${town}`);
  if (line) await gbPriceBoardNews(town, line);
  else if (typeof gbQueueBoard === "function") gbQueueBoard(town);
}

/**
 * Put news on a town's books by hand. GM only.
 * @param {string} town
 * @param {{type: string, dir: string, pct: number, days: number, reason: string}} fields
 * @returns {Promise<{news: object}|{error: string}>}
 */
async function gbPriceNewsAddNow(town, fields) {
  if (!game.user?.isGM) return { error: "PriceNews.GmOnly" };
  const made = gbPriceNewsHand({ ...fields, id: `hand:${foundry.utils.randomID()}`, town, now: gbNowWorldTime(), dayLength: gbSecondsPerDay() });
  if (made.error) return made;
  await gbSavePriceNews(gbPriceNewsPut(gbPriceNewsAll(), made.news));
  const kinds = gbPriceUpper(gbPriceKindLabel(fields.type));
  await gbPriceNewsReprice(town, gbT(fields.dir === "cheaper" ? "PriceBoard.News.Cheaper" : "PriceBoard.News.Dearer", { kinds, why: made.news.say }));
  return made;
}

/**
 * End news early in one town: off the books there, the shops priced back and the board corrected. GM only.
 * @returns {Promise<boolean>}
 */
async function gbPriceNewsEndNow(id, town) {
  if (!game.user?.isGM || !id || !town) return false;
  const list = gbPriceNewsAll();
  const old = list.find(n => n?.id === id && (n.towns ?? []).includes(town));
  if (!old) return false;
  await gbSavePriceNews(gbPriceNewsEndIn(list, id, town));
  // The kinds it moved that are back to usual say so; one trade still moves is left to the sheet's own correction.
  const shops = gbMarketShops(`town:${town}`);
  const now = shops.length ? gbPricePercents(gbMarketPressures(`town:${town}`, shops[0], gbNowWorldTime(), shops)) : {};
  const back = Object.keys(old.push ?? {}).filter(t => Number(old.push[t]) && !now[t]);
  await gbPriceNewsReprice(town, back.length ? gbT("PriceBoard.News.Usual", { kinds: gbPriceUpper(gbPriceKindsText(back)) }) : "");
  return true;
}

/**
 * Add news, grown into a market day (idea 9, the owner's look B, 0.180.0): from a preset (Harvest Fair, Iron shortage,
 * Midwinter Feast) or the GM's own, with a name, several kinds of goods each dearer, cheaper or as usual by a step, a
 * start (today, tomorrow, or in some days), how many days it lasts and the line players read. One kind, no name and
 * today is price news as it always was.
 */
async function gbPriceNewsAddDialog(town) {
  if (!game.user?.isGM || !town) return null;
  const e = gbEscapeHtml;
  const steps = (on) => GB_PRICE_NEWS_STEPS.map(p => `<option value="${p}"${p === on ? " selected" : ""}>${Math.round(p * 100)}%</option>`).join("");
  const goods = GB_PRICE_SHEET_KINDS.map(t => `<div class="gb-day-good" data-kind="${e(t)}"><span class="gb-day-kind">${e(gbPriceUpper(gbPriceKindLabel(t)))}</span>`
    + `<select name="way-${e(t)}" aria-label="${e(gbT("PriceNews.Add.Way"))}"><option value="usual">${e(gbT("MarketDay.Usual"))}</option>`
    + `<option value="dearer">${e(gbT("PriceNews.Add.Dearer"))}</option><option value="cheaper">${e(gbT("PriceNews.Add.Cheaper"))}</option></select>`
    + `<select name="pct-${e(t)}" aria-label="${e(gbT("PriceNews.Add.Size"))}">${steps(0.10)}</select></div>`).join("");
  const presets = GB_MARKET_DAY_PRESETS.map(p => `<option value="${e(p.id)}">${e(gbT(p.name))}</option>`).join("");
  const shops = gbMarketShops(`town:${town}`).length;
  const content = `<div class="gb-price-news-add gb-day-form">
    <p class="hint">${e(gbT("PriceNews.Add.Lead", { town, cap: Math.round(GB_PRICE_NEWS.cap * 100) }))}</p>
    <div class="form-group"><label for="gb-pn-what">${e(gbT("MarketDay.What"))}</label><select id="gb-pn-what" name="what"><option value="">${e(gbT("MarketDay.Own"))}</option>${presets}</select></div>
    <div class="form-group"><label for="gb-pn-name">${e(gbT("MarketDay.Name"))}</label><input id="gb-pn-name" type="text" name="name" maxlength="40" placeholder="${e(gbT("MarketDay.NameHint"))}" autocomplete="off"></div>
    <fieldset class="gb-day-goods"><legend>${e(gbT("PriceNews.Add.Kind"))}</legend>${goods}</fieldset>
    <div class="form-group"><label for="gb-pn-start">${e(gbT("MarketDay.Starts"))}</label><select id="gb-pn-start" name="start">`
      + `<option value="0">${e(gbT("MarketDay.Today"))}</option><option value="1">${e(gbT("MarketDay.Tomorrow"))}</option><option value="later">${e(gbT("MarketDay.Later"))}</option></select>`
      + `<input type="number" name="ahead" min="2" max="${GB_MARKET_DAY_LIMITS.aheadDays}" step="1" value="3" aria-label="${e(gbT("MarketDay.InDays"))}" hidden></div>
    <div class="form-group"><label for="gb-pn-days">${e(gbT("MarketDay.Lasts"))}</label><input id="gb-pn-days" type="number" name="days" min="1" max="${GB_PRICE_NEWS_HAND_DAYS}" step="1" value="7"></div>
    <div class="form-group"><label for="gb-pn-why">${e(gbT("PriceNews.Add.Reason"))}</label><input id="gb-pn-why" type="text" name="reason" placeholder="${e(gbT("PriceNews.Add.ReasonHint"))}" autocomplete="off"></div>
    <p class="gb-day-preview" data-gb-preview></p>
  </div>`;
  const read = (form) => {
    const f = form.elements;
    const push = {};
    for (const t of GB_PRICE_SHEET_KINDS) {
      const way = f[`way-${t}`].value;
      if (way !== "usual") push[t] = (way === "cheaper" ? -1 : 1) * Number(f[`pct-${t}`].value);
    }
    const start = f.start.value === "later" ? Math.max(2, Math.floor(Number(f.ahead.value) || 2)) : Number(f.start.value) || 0;
    const preset = GB_MARKET_DAY_PRESETS.find(p => p.id === f.what.value);
    return { name: f.name.value, slate: preset && f.name.value === gbT(preset.name) ? gbT(preset.slate) : "", push, startDays: start, days: Number(f.days.value), reason: f.reason.value };
  };
  const preview = (form) => {
    const got = read(form);
    const el = form.querySelector("[data-gb-preview]");
    const line = gbMarketDayNoticeText({ name: got.name.trim() || gbT("MarketDay.TheNews"), startsIn: got.startDays, days: got.days });
    el.textContent = gbCount("MarketDay.Preview", shops, { town, line, say: got.reason.trim() || "..." });
  };
  const wire = (event, dialog) => {
    const form = (dialog?.element ?? event?.target?.element)?.querySelector?.("form") ?? (dialog?.element ?? event?.target?.element);
    if (!form?.elements?.what) return;
    const f = form.elements;
    f.what.addEventListener("change", () => {
      const p = GB_MARKET_DAY_PRESETS.find(x => x.id === f.what.value);
      if (!p) return preview(form);
      f.name.value = gbT(p.name);
      f.reason.value = gbT(p.say);
      f.days.value = String(p.days);
      for (const t of GB_PRICE_SHEET_KINDS) {
        const v = Number(p.push[t]) || 0;
        f[`way-${t}`].value = v > 0 ? "dearer" : v < 0 ? "cheaper" : "usual";
        if (v) f[`pct-${t}`].value = String(Math.abs(v));
      }
      preview(form);
    });
    f.start.addEventListener("change", () => { f.ahead.hidden = f.start.value !== "later"; preview(form); });
    form.addEventListener("input", () => preview(form));
    form.addEventListener("change", () => preview(form));
    preview(form);
  };
  const got = await gbDialog.prompt({
    window: { title: gbT("PriceNews.Add.Title", { town }), icon: "fas fa-scale-balanced" }, content, rejectClose: false,
    position: { width: 500 }, render: (event, dialog) => { try { wire(event, dialog); } catch (err) { console.warn("Angel's Emporium | the market day form:", err); } },
    ok: { label: gbT("PriceNews.Add.Ok"), callback: (event, button) => read(button.form) }
  });
  if (!got) return null;
  const kinds = Object.keys(got.push);
  // One kind, no name, from today: price news as before (feud-style pressure, cheaper lowers what the shop pays).
  const made = !got.name.trim() && kinds.length === 1 && !got.startDays
    ? await gbPriceNewsAddNow(town, { type: kinds[0], dir: got.push[kinds[0]] < 0 ? "cheaper" : "dearer", pct: Math.abs(got.push[kinds[0]]), days: got.days, reason: got.reason })
    : await gbMarketDayAddNow(town, got);
  if (made.error) { gbWarn(made.error); return null; }
  gbInfo("PriceNews.Added", { town });
  return made.news;
}

/** End it: asked first, then off the books in that town. */
async function gbPriceNewsEndAsk(id, town) {
  const line = gbPriceNewsTownContext(town)?.lines.find(l => l.id === id);
  if (!line) return false;
  const yes = await gbDialog.confirm({ window: { title: gbT("PriceNews.End.Title") },
    content: `<p>${gbEscapeHtml(gbT("PriceNews.End.Ask", { town, line: line.text }))}</p>`, rejectClose: false });
  if (!yes) return false;
  const done = await gbPriceNewsEndNow(id, town);
  if (done) gbInfo("PriceNews.Ended", { town });
  return done;
}

/**
 * Tie Lorekeeper's factions to the towns they trade in: once per faction, from the Notice boards window or a card's
 * Towns. A tick box per town under each faction.
 *
 * @param {string[]|null} [only]  these factions only
 * @returns {Promise<object|null>} the ties as saved, or null when nothing was saved
 */
async function gbFactionTownsDialog(only = null) {
  if (!game.user?.isGM) return null;
  const factions = (gbPriceLoreRecord()?.factions ?? []).filter(f => f?.id && (!only || only.includes(f.id)));
  if (!factions.length) { gbWarn("PriceBoard.Towns.NoFactions"); return null; }
  const towns = gbPriceTownNames();
  if (!towns.length) { gbWarn("PriceBoard.Towns.NoTowns"); return null; }
  const tied = gbFactionTowns();
  const e = gbEscapeHtml;
  const rows = factions.map(f => `<fieldset class="gb-faction-towns-row" data-faction="${e(f.id)}"><legend>${e(f.name ?? f.id)}</legend>`
    + `<div class="gb-faction-towns-ticks">${towns.map(t => `<label><input type="checkbox" value="${e(t)}"${(tied[f.id] ?? []).includes(t) ? " checked" : ""}> ${e(t)}</label>`).join("")}</div></fieldset>`).join("");
  const picked = await gbDialog.prompt({
    window: { title: "GRAND-BAZAAR.PriceBoard.Towns.Title", icon: "fas fa-scale-balanced" },
    content: `<p>${e(gbT("PriceBoard.Towns.Intro"))}</p><div class="gb-faction-towns">${rows}</div>`,
    ok: {
      label: "GRAND-BAZAAR.PriceBoard.Towns.Save",
      callback: (event, button) => Object.fromEntries([...button.form.querySelectorAll("[data-faction]")]
        .map(set => [set.dataset.faction, [...set.querySelectorAll("input:checked")].map(i => i.value)]))
    },
    rejectClose: false
  });
  if (!picked) return null;
  const next = { ...tied };
  for (const [id, list] of Object.entries(picked)) { if (list.length) next[id] = list; else delete next[id]; }
  await game.settings.set(GB_ID, "factionTowns", next);
  gbInfo("PriceBoard.Towns.Saved");
  return next;
}

/**
 * Markets kept by folder before they were kept by town (idea 4): each old folder's memory joins the town its shops
 * are in now, faded to today. A lone shop's that now has a town joins it too. Once, on the GM's client that writes;
 * a world already kept by town finds nothing to do.
 *
 * @returns {Promise<number>} how many old markets were moved
 */
async function gbMigrateMarketKeys() {
  if (!gbResponsibleGM()) return 0;
  const all = gbAllMarkets();
  const now = gbNowWorldTime();
  const next = { ...all };
  let moved = 0;
  for (const key of Object.keys(all)) {
    let shops;
    if (key.startsWith("folder:")) shops = game.actors.filter(a => gbShopData(a) && a.folder?.id === key.slice(7));
    else if (key.startsWith("actor:")) { const a = game.actors.get(key.slice(6)); shops = a && gbShopData(a) ? [a] : []; }
    else continue;
    const to = [...new Set(shops.map(gbMarketKey))].filter(k => k !== key);
    if (!to.length) continue;
    for (const k of to) next[k] = gbMarketMerge(next[k], all[key], now, GB_MARKET_DEFAULTS);
    delete next[key];
    moved++;
  }
  if (moved) await gbSaveMarkets(next);
  return moved;
}

/** The wiring: the old markets moved once, Lorekeeper's record watched, the card's buttons. */
function gbRegisterPriceNewsHooks() {
  Hooks.once("ready", () => {
    if (!game.user?.isGM) return;
    gbMigrateMarketKeys().catch(err => console.warn("Angel's Emporium | moving the markets to their towns failed:", err));
    if (gbPriceLoreActive()) gbPriceLoreSeen();
  });
  for (const hook of ["updateSetting", "createSetting"]) {
    Hooks.on(hook, (setting) => {
      if (setting?.key !== `${GB_LORE_ID}.record` || !game.user?.isGM) return;
      gbPriceOnLoreRecord().catch(err => console.warn("Angel's Emporium | reading Lorekeeper's feuds failed:", err));
    });
  }
  document.addEventListener("click", (event) => {
    const button = event.target?.closest?.(".gb-price-news-btn");
    if (!button) return;
    event.preventDefault();
    const messageId = button.closest("[data-message-id]")?.dataset?.messageId ?? null;
    if (!game.user?.isGM || !messageId) return;
    button.disabled = true;
    gbPriceNewsPress(button.dataset.gbPriceNews, messageId)
      .catch(err => console.error("Angel's Emporium | the price card's button failed:", err))
      .finally(() => { if (button.isConnected) button.disabled = false; });
  });
}

// ── The Towns page (0.173.0, the owner's pick B) ───────────────────────

/** Every shop of ours as the Towns page lists it, rehearsal shops left out. */
function gbTownsShops() {
  return game.actors.filter(a => gbShopData(a) && !foundry.utils.getProperty(a, `flags.${GB_ID}.rehearsal`)).map(a => ({
    id: a.id, name: a.name, town: gbShopTown(a), folder: String(a.folder?.name ?? "").trim(),
    settlement: String(gbShopData(a)?.settlement ?? "").trim()
  }));
}

/** Where a loose shop sits, in words: "in the folder Chapter 11", "in a folder of its own name", "said to be in no town". */
function gbTownsWhere(s) {
  if (s.settlement === GB_NO_TOWN) return gbT("Towns.WhereNone");
  if (!s.folder) return gbT("Towns.WhereNoFolder");
  if (s.folder.toLowerCase() === String(s.name).trim().toLowerCase()) return gbT("Towns.WhereOwnName");
  return gbT("Towns.WhereFolder", { folder: s.folder });
}

/** Put one shop in a town, a new town, or no town (GB_NO_TOWN). */
async function gbTownsPut(actorId, town) {
  const actor = game.actors.get(actorId);
  const name = String(town ?? "").trim();
  if (!actor || !name) return false;
  await actor.update({ [`flags.${GB_ID}.shop.settlement`]: name });
  return true;
}

/** Ask for a new town's name; null when the GM backs out. */
async function gbTownsAskName({ title = "GRAND-BAZAAR.Towns.NewTitle", lead = "", value = "" } = {}) {
  const name = await gbDialog.prompt({
    window: { title, icon: "fas fa-map-location-dot" },
    classes: ["grand-bazaar", "gb-dialog"],
    content: `${lead ? `<p>${gbEscapeHtml(lead)}</p>` : ""}<div class="form-group"><label for="gb-town-name">${gbEscapeHtml(gbT("Towns.NameField"))}</label>`
      + `<input id="gb-town-name" name="town" type="text" value="${gbEscapeHtml(value)}" autofocus></div>`,
    ok: { label: gbT("Towns.NameSave"), callback: (event, button) => button.form.elements.town.value },
    rejectClose: false
  });
  const out = String(name ?? "").trim();
  return out && out !== GB_NO_TOWN ? out : null;
}

/** Move one shop: any town, a new one, or no town at all. */
async function gbTownsMoveAsk(actorId) {
  const actor = game.actors.get(actorId);
  if (!actor) return false;
  const now = gbShopTown(actor);
  const towns = gbTownsPlan(gbTownsShops()).towns.map(t => t.name);
  const opt = (v, label, on) => `<option value="${gbEscapeHtml(v)}" ${on ? "selected" : ""}>${gbEscapeHtml(label)}</option>`;
  const options = towns.map(t => opt(t, t, t === now)).join("") + opt("__new", gbT("Towns.PutNew"), false) + opt(GB_NO_TOWN, gbT("Towns.PutNone"), !now);
  const pick = await gbDialog.prompt({
    window: { title: "GRAND-BAZAAR.Towns.MoveTitle", icon: "fas fa-map-location-dot" },
    classes: ["grand-bazaar", "gb-dialog"],
    content: `<p>${gbEscapeHtml(gbT("Towns.MoveLead", { shop: actor.name }))}</p>`
      + `<div class="form-group"><label for="gb-town-move">${gbEscapeHtml(gbT("Towns.NameField"))}</label><select id="gb-town-move" name="town">${options}</select></div>`,
    ok: { label: gbT("Towns.MoveSave"), callback: (event, button) => button.form.elements.town.value },
    rejectClose: false
  });
  if (pick === null || pick === undefined || pick === now) return false;
  const town = pick === "__new" ? await gbTownsAskName({ lead: gbT("Towns.NewLead", { shop: actor.name }) }) : pick;
  return town ? gbTownsPut(actorId, town) : false;
}

/**
 * Rename a town everywhere: every shop in it says the new name, and what the world keeps about the town (its market,
 * price news, faction towns, steal notices, word) and its posted board follow.
 */
async function gbTownsRename(from, to) {
  const a = String(from ?? "").trim(), b = String(to ?? "").trim();
  if (!a || !b || a === b) return false;
  for (const actor of game.actors.filter(x => gbShopData(x) && gbShopTown(x) === a)) {
    await actor.update({ [`flags.${GB_ID}.shop.settlement`]: b });
  }
  for (const key of ["marketMemory", "marketNews", "factionTowns", "notices", "wordDeeds"]) {
    let was; try { was = game.settings.get(GB_ID, key); } catch { continue; }
    const now = gbTownRenameIn(was, a, b);
    if (JSON.stringify(now) !== JSON.stringify(was)) await game.settings.set(GB_ID, key, now);
  }
  for (const j of game.journal.filter(x => x.getFlag?.(GB_ID, "noticeBoard") === a)) {
    const update = { [`flags.${GB_ID}.noticeBoard`]: b };
    if (j.name === gbT("Board.Name", { town: a })) update.name = gbT("Board.Name", { town: b });
    await j.update(update);
    const pages = j.pages?.filter?.(p => p.name === a).map(p => ({ _id: p.id, name: b })) ?? [];
    if (pages.length) await j.updateEmbeddedDocuments("JournalEntryPage", pages);
    if (typeof gbQueueBoard === "function") gbQueueBoard(b);
  }
  return true;
}

const { ApplicationV2: GBTownsAppV2, HandlebarsApplicationMixin: GBTownsHbs } = foundry.applications.api;

/** Every town with its shops, the shops in none at the top: put them in, move them, rename a town. */
class GBTowns extends GBTownsHbs(GBTownsAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-towns",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Towns.Title", icon: "fas fa-map-location-dot", resizable: true },
    position: { width: 600, height: 680 },
    classes: ["grand-bazaar", "gb-dialog", "gb-towns"],
    actions: { move: GBTowns.#onMove, rename: GBTowns.#onRename, done: GBTowns.#onDone }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/towns.hbs" } };

  async _prepareContext() {
    const plan = gbTownsPlan(gbTownsShops());
    const names = plan.towns.map(t => t.name);
    return {
      loose: plan.loose.map(s => ({ ...s, where: gbTownsWhere(s) })),
      towns: plan.towns.map(t => ({ name: t.name, count: gbCount("Board.Shops", t.shops.length), shops: t.shops })),
      options: names,
      none: !plan.loose.length && !plan.towns.length
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const sel of this.element?.querySelectorAll?.("select[data-put]") ?? []) {
      sel.addEventListener("change", async () => {
        const v = sel.value;
        if (!v) return;
        const town = v === "__new" ? await gbTownsAskName({ lead: gbT("Towns.NewLead", { shop: game.actors.get(sel.dataset.put)?.name ?? "" }) }) : v;
        if (town && await gbTownsPut(sel.dataset.put, town)) { gbInfo("Towns.Put", { shop: game.actors.get(sel.dataset.put)?.name ?? "", town: town === GB_NO_TOWN ? gbT("Towns.PutNone") : town }); this.render(); }
        else sel.value = "";
      });
    }
  }

  static async #onMove(event, target) {
    const id = target?.closest("[data-shop]")?.dataset?.shop;
    if (id && await gbTownsMoveAsk(id)) this.render();
  }

  static async #onRename(event, target) {
    const from = target?.closest("[data-town]")?.dataset?.town;
    if (!from) return;
    const to = await gbTownsAskName({ title: "GRAND-BAZAAR.Towns.RenameTitle", lead: gbT("Towns.RenameLead", { town: from }), value: from });
    if (!to || to === from) return;
    if (await gbTownsRename(from, to)) { gbInfo("Towns.Renamed", { from, to }); this.render(); }
  }

  static async #onDone() {
    this.close();
  }
}

/** Open the Towns page; the GM's alone. */
function gbOpenTowns() {
  if (!game.user?.isGM) return null;
  const open = foundry.applications.instances?.get?.("grand-bazaar-towns");
  if (open) { open.render({ force: true }); open.bringToFront?.(); return open; }
  const app = new GBTowns();
  app.render({ force: true });
  return app;
}

Object.assign(globalThis, { GBTowns, gbOpenTowns, gbTownsShops, gbTownsRename, gbTownsPut });

(globalThis.GB_RAN ??= new Set()).add("scripts/market-ui.js");
