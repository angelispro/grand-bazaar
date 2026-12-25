/**
 * grand-bazaar | reputation-ui.js
 *
 * Recording what a shopkeeper thinks of someone, and pushing it into prices.
 *
 * Kept apart from reputation.js so the arithmetic stays pure and this file holds
 * the only thing that touches flags.
 */

/**
 * Adjust a character's standing at a shop and rewrite the price modifiers.
 *
 * @param {Actor} merchant
 * @param {Actor} actor
 * @param {number} delta
 * @returns {Promise<{before: number, after: number}|null>}
 */
async function gbAdjustReputation(merchant, actor, delta) {
  if (!merchant || !actor || !delta) return null;

  const path = `flags.${GB_ID}.shop.reputation`;
  const current = foundry.utils.getProperty(merchant, path);
  const before = gbReputationOf(current, actor.uuid);
  const after = gbApplyReputation(before, delta);
  if (after === before) return { before, after };

  // A list, because a uuid contains a dot and Document.update() would expand it
  // into nested objects if it were an object key. See gbReputationOf.
  const next = gbSetReputation(current, actor.uuid, after);
  await merchant.update({
    [path]: next,
    // Item Piles multiplies these into the shop's own rates, so they compose
    // with the theme's trades table rather than fighting it. Built from the
    // standing in force: the town's talk (word travels) rides on top of it.
    [`flags.${GB_IP}.data.actorPriceModifiers`]: gbActorPriceModifiers(
      gbStandingInForce(next, foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wordTalk`)))
  });
  return { before, after };
}

/**
 * Fold a haggle or steal outcome into a standing, and tell the GM if it moved.
 *
 * @param {object} args
 * @param {string} [args.skill]  which way they asked; only haggling cares
 * @returns {Promise<void>}
 */
async function gbRecordOutcome({ merchant, actor, kind, outcome, skill = "" }) {
  // A theft caught here is remembered by the keeper (idea 8, 0.180.0).
  if (kind === "steal" && outcome !== "success" && typeof gbRememberCaught === "function") {
    try { await gbRememberCaught(merchant, actor); } catch (err) { console.warn("Angel's Emporium | remembering a theft:", err); }
  }
  const delta = gbOutcomeDelta({ kind, outcome, skill });
  if (!delta) return;

  const moved = await gbAdjustReputation(merchant, actor, delta);
  if (!moved || moved.after === moved.before) return;

  await gbTellReputationMoved(actor, moved);
}

/** The GM's whisper when a standing moves: "They are warmer towards Brynja (2 → 3)." */
async function gbTellReputationMoved(actor, moved) {
  if (!moved || moved.after === moved.before) return;
  const line = gbT(gbReputationSummary(actor.name, moved.before, moved.after));
  if (!line) return;

  await ChatMessage.create({
    content: `<div class="grand-bazaar-report"><div class="gb-report-meta">${line}</div></div>`,
    whisper: ChatMessage.getWhisperRecipients("GM")
  });
}

/*
 * Standing made visible (owner's pick 4A, 0.135.0). A shop has remembered each
 * character from -5 to +5 since v0.30, moving their prices and DCs, and nobody
 * could see it: a word and the number, and what it does.
 */

/** The word for a standing, as a lang key. */
function gbStandingBand(value) {
  const v = Math.max(-5, Math.min(5, Math.round(Number(value) || 0)));
  if (v <= -4) return "GRAND-BAZAAR.Standing.Band.Hostile";
  if (v <= -2) return "GRAND-BAZAAR.Standing.Band.Cold";
  if (v === -1) return "GRAND-BAZAAR.Standing.Band.Cool";
  if (v === 0) return "GRAND-BAZAAR.Standing.Band.Stranger";
  if (v === 1) return "GRAND-BAZAAR.Standing.Band.Friendly";
  if (v <= 3) return "GRAND-BAZAAR.Standing.Band.Warm";
  return "GRAND-BAZAAR.Standing.Band.Trusted";
}

/** "Warm, +2", "Cold, -3", "Stranger, 0". */
function gbStandingLabel(value) {
  const v = Math.round(Number(value) || 0);
  return gbT("Standing.Label", { band: game.i18n.localize(gbStandingBand(v)), value: v > 0 ? `+${v}` : String(v) });
}

/** What a standing does to this character's prices and haggles, in the rules in force. */
function gbStandingNumbers(value) {
  const v = Math.round(Number(value) || 0);
  const pct = Math.round(Math.abs(v) * (Number(GB_REPUTATION_DEFAULTS?.perPoint) || 0.02) * 100);
  const adj = Number(gbHaggleRules()?.standingAdj);
  const dc = Math.abs(v) * (Number.isFinite(adj) ? adj : 1);
  return { v, pct, dc };
}

/** For the player: "Prices 4% better for you. Haggles 2 easier." */
function gbStandingEffectText(value) {
  const { v, pct, dc } = gbStandingNumbers(value);
  if (!v) return gbT("Standing.None");
  return gbT(v > 0 ? "Standing.Better" : "Standing.Worse", { pct, dc });
}

/** For the GM's list: "4% better prices, haggles 2 easier". */
function gbStandingEffectShort(value) {
  const { v, pct, dc } = gbStandingNumbers(value);
  if (!v) return "";
  return gbT(v > 0 ? "Standing.BetterShort" : "Standing.WorseShort", { pct, dc });
}

/** The block a player's haggle, steal and sell prompts carry. */
function gbStandingHtml(merchant, actor) {
  // Own memory and the town's talk together, as the price and the DC read it (word travels).
  const value = gbStandingAt(merchant, actor);
  const word = gbWordTalkLine(merchant, actor);
  const effect = gbEscapeHtml([word, gbStandingEffectText(value)].filter(Boolean).join(" "));
  const tone = value > 0 ? "gb-pill gb-pill-ok" : value < 0 ? "gb-pill gb-pill-bad" : "gb-standing-zero";
  // A stranger read "Stranger, 0 with the shop", which looked like a bug (audit, 2026-11-26): new here, in words.
  if (!value) return `<div class="gb-standing"><div><span class="${tone}">${gbEscapeHtml(gbT("Standing.NewHere", { shop: merchant?.name ?? "" }))}</span></div>`
    + `<span class="hint">${effect}</span></div>`;
  return `<div class="gb-standing"><div><span class="${tone}">${gbEscapeHtml(gbStandingLabel(value))}</span> `
    + `<span>${gbEscapeHtml(gbT("Standing.With", { shop: merchant?.name ?? "" }))}</span></div>`
    + `<span class="hint">${effect}</span></div>`;
}

/**
 * Who a shop knows, warmest first: everyone it has a standing with, by name.
 * A stranger (0) is not listed, nor a character that no longer exists.
 * @param {Actor} merchant
 */
function gbWhoTheyKnow(merchant) {
  const list = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.reputation`);
  // The town's talk too (word travels): a character known only by word is listed, and the row says how much is talk.
  const talk = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wordTalk`);
  // Which one (0.149.0): two of one name told apart by their players.
  const labels = gbPeopleLabels();
  const nameOf = (actor) => (actor ? labels.get(actor.id) ?? actor.name : null);
  return gbStandingInForce(list, talk)
    .map(r => ({ uuid: r.actorUuid, value: Number(r.value), talk: gbWordTalkOf(talk, r.actorUuid), name: nameOf(fromUuidSync(r.actorUuid)) }))
    .filter(r => r.name)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .map(r => ({ ...r, label: gbStandingLabel(r.value), effect: gbStandingEffectShort(r.value),
                 word: gbWordWhoLine(merchant, r.uuid, r.talk, r.value), tone: r.value > 0 ? "gb-ok" : "gb-no" }));
}

/** How much of a standing is talk, for Who they know: "All of it from the Wyvern.", "+1 of it from the Wyvern." */
function gbWordWhoLine(merchant, uuid, talk, value) {
  if (!talk) return "";
  const entry = (foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wordTalk`) ?? []).find?.(t => t?.actorUuid === uuid);
  const what = (entry?.deeds ?? []).map(d => gbWordDeedById(d.id)).filter(Boolean).map(d => gbWordWhat(d) || d.actorName).slice(0, 2).join(", ");
  return talk === value ? gbT("Word.Who.All", { what }) : gbT("Word.Who.Some", { talk: gbWordSigned(talk), what });
}

/* ── Word travels: the shell (idea 1, the owner's look A "In the margins", 2026-11-27) ────────────────────────────
 * The rules are pure, in reputation.js. Here: the world's deeds (setting wordDeeds, a list), where a shop is, the
 * deeds as they happen, and the one write that matters: on the responsible GM's client, each shop's talk
 * (flags.grand-bazaar.shop.wordTalk), the price modifiers built from its standing in force, and its news
 * (flags.grand-bazaar.heard, the seam the keeper's greeting reads). Written only on change, on every tick of the clock
 * and every change to the deeds, as the markets are. Every price and every DC reads gbStandingAt, which reads the same
 * stored talk the prices were built from, so the two cannot disagree.
 */

/** Whether word travels in this world. Off, every shop forgets its talk; the deeds are kept for when it is on again. */
function gbWordOn() {
  return gbSetting("wordTravels", true) !== false;
}

/** The GM's rules: days a hop (0: word stays in its town) and whether word waits for their yes. */
function gbWordConfig() {
  const hop = Number(gbSetting("wordHopDays", GB_WORD_DEFAULTS.hopDays));
  return { hopDays: Number.isFinite(hop) ? Math.max(0, hop) : GB_WORD_DEFAULTS.hopDays, askFirst: gbSetting("wordAskFirst", true) !== false };
}

/** @returns {object[]} every deed the world keeps */
function gbAllDeeds() {
  const list = gbSetting("wordDeeds", []);
  return Array.isArray(list) ? list : [];
}

/** @param {object[]} list */
async function gbSaveDeeds(list) {
  await game.settings.set(GB_ID, "wordDeeds", Array.isArray(list) ? list : []);
}

/**
 * Where a shop is, for word: its town (its settlement, else its folder, else the shop itself) and its region (the
 * folder above its town's; a shop filed straight under a region is in that region). Regions are folders: shops filed
 * by hand may have none.
 * @param {Actor} actor
 * @returns {{town: string, region: string}}
 */
function gbWordPlace(actor) {
  const folder = actor?.folder ?? null;
  // The one meaning of a town (gbShopTown, market-ui.js), else the shop on its own.
  const town = (typeof gbShopTown === "function" ? String(gbShopTown(actor) ?? "").trim() : String(gbShopData(actor)?.settlement ?? "").trim() || String(folder?.name ?? "").trim()) || String(actor?.name ?? "");
  const up = folder && String(folder.name ?? "").trim() !== town ? folder : folder?.folder;
  // A chapter or a Loot/Shops folder is no region either (0.173.0).
  const region = up && (typeof gbFolderIsTown !== "function" || gbFolderIsTown(up.name)) ? up.name : "";
  return { town, region: String(region ?? "").trim() };
}

/** Every shop of ours that keeps a counter, rehearsals left out. */
function gbWordShops() {
  return game.actors?.filter?.(a => {
    const shop = gbShopData(a);
    return shop && (shop.pileKind ?? "merchant") === "merchant" && !foundry.utils.getProperty(a, `flags.${GB_ID}.rehearsal`);
  }) ?? [];
}

/** The place a town's name stands for: a shop's there, else the name alone. */
function gbWordPlaceOfTown(name) {
  const n = String(name ?? "").trim();
  if (!n) return { town: "", region: "" };
  const shop = gbWordShops().find(s => gbWordNorm(gbWordPlace(s).town) === gbWordNorm(n));
  return shop ? gbWordPlace(shop) : { town: n, region: "" };
}

/** Every town the shops are in, once each. */
function gbWordTowns() {
  const seen = new Map();
  for (const shop of gbWordShops()) {
    const place = gbWordPlace(shop);
    if (place.town && !seen.has(gbWordNorm(place.town))) seen.set(gbWordNorm(place.town), place);
  }
  return [...seen.values()];
}

/** The town a scene is near: the GM's word on the scene or its shop tokens (as shops' bounties read it), else a town named in the scene's name. */
function gbWordSceneTown(scene) {
  if (!scene) return "";
  try {
    const found = typeof gbShopBountyTownOf === "function" ? gbShopBountyTownOf(scene) : null;
    if (found?.town) return found.town;
  } catch { /* no guess from the shops */ }
  const name = gbWordNorm(`${scene.navName ?? ""} ${scene.name ?? ""}`);
  return gbWordTowns().find(p => name.includes(gbWordNorm(p.town)))?.town ?? "";
}

/** What a shop's town has heard by now, live from the world's deeds. [] while word is off. */
function gbWordHeardHere(merchant, now = game.time?.worldTime ?? 0) {
  if (!merchant || !gbWordOn()) return [];
  return gbWordHeardAt(gbAllDeeds(), gbWordPlace(merchant), now, gbWordConfig());
}

/**
 * Whether word of a character has reached this shop: its talk or its news names them, as the GM's client wrote them.
 * The keeper's greeting then knows their name.
 * @param {Actor} merchant
 * @param {Actor|null} actor
 * @returns {boolean}
 */
function gbWordReached(merchant, actor) {
  if (!actor?.uuid || !merchant || !gbWordOn()) return false;
  const names = (list) => Array.isArray(list) && list.some(e => e?.actorUuid === actor.uuid);
  return names(foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wordTalk`)) || names(foundry.utils.getProperty(merchant, `flags.${GB_ID}.heard`));
}

/** A character's talk at a shop, as its prices carry it. */
function gbWordTalkAt(merchant, actor) {
  if (!actor?.uuid) return 0;
  return gbWordTalkOf(foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wordTalk`), actor.uuid);
}

/**
 * The standing in force at a shop for a character: the shop's own memory plus the town's talk, within -5 to +5.
 * The one reader of standing for prices and DCs (haggle, sell, steal, order, the counter): see tests/word-travels.
 * @param {Actor} merchant
 * @param {Actor} actor
 * @returns {number}
 */
function gbStandingAt(merchant, actor) {
  if (!actor?.uuid) return 0;
  const own = gbReputationOf(foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.reputation`), actor.uuid);
  return gbStandingWithTalk(own, gbWordTalkAt(merchant, actor));
}

/** A deed by its id, from the world's list, cleaned; null when it is gone. */
function gbWordDeedById(id) {
  const raw = id ? gbAllDeeds().find(d => d?.id === id) : null;
  return raw ? gbWordDeed(raw) : null;
}

/** "+1", "-2". */
function gbWordSigned(n) {
  const v = Math.round(Number(n) || 0);
  return v > 0 ? `+${v}` : String(v);
}

/** The thing a deed was about, as a sentence wants it ("the Wyvern", "Grimtooth"). */
function gbWordWhat(deed) {
  return deed?.what || deed?.shop || "";
}

/** A deed in a sentence: "Erling Luta brought down the Wyvern". */
function gbWordDeedText(deed) {
  const who = deed?.actorName || gbT("Word.Someone");
  const what = gbWordWhat(deed);
  switch (deed?.kind) {
    case "kill": return gbT("Word.Deed.Kill", { who, what });
    case "bounty": return gbT("Word.Deed.Bounty", { who, what });
    case "theft": return gbT("Word.Deed.Theft", { who, shop: deed.shop || what });
    case "trade": return gbT(deed.bought ? "Word.Deed.Bought" : "Word.Deed.Sold", { who, what, gp: gbMoneyText(deed.gp) });
    default: return deed?.text ? gbT("Word.Deed.Own", { who, text: deed.text }) : who;
  }
}

/** What the talk is of: "Word of the Wyvern". */
function gbWordOfText(deed) {
  const what = gbWordWhat(deed);
  switch (deed?.kind) {
    case "kill": return gbT("Word.Of.Kill", { what });
    case "bounty": return gbT("Word.Of.Bounty", { what });
    case "theft": return gbT("Word.Of.Theft", { shop: deed.shop || what });
    case "trade": return gbT("Word.Of.Trade", { shop: deed.shop || what });
    default: return gbT("Word.Of.Own");
  }
}

/**
 * The words of a character's talk at a shop, one per deed that makes it, heaviest first: "Word of the Wyvern, +1."
 * Read from the shop's stored talk, so it is what the price carries. "" when there is none.
 */
function gbWordTalkLine(merchant, actor) {
  const entry = (foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wordTalk`) ?? []).find?.(t => t?.actorUuid === actor?.uuid);
  if (!entry?.value) return "";
  return [...(entry.deeds ?? [])].sort((a, b) => Math.abs(b.mood) - Math.abs(a.mood)).slice(0, 2)
    .map(d => { const deed = gbWordDeedById(d.id); return deed ? gbT("Word.Line", { word: gbWordOfText(deed), mood: gbWordSigned(d.mood) }) : ""; })
    .filter(Boolean).join(" ");
}

/**
 * What one shop should carry now: its talk, its price modifiers (only when the talk moved, so a GM's own rows are
 * not rewritten for nothing) and its news. Null when nothing would change.
 * @param {Actor} merchant
 * @param {number} [now]
 * @returns {object|null} an update
 */
function gbWordShopUpdate(merchant, now = game.time?.worldTime ?? 0) {
  const heard = gbWordHeardHere(merchant, now);
  const talk = gbWordTalk(heard);
  const byId = new Map(heard.map(r => [r.deed.id, r.deed]));
  const news = gbWordNews(heard).map(n => ({ ...n, text: gbT("Word.News", { deed: gbWordDeedText(byId.get(n.id)) }) }));
  const same = (a, b) => JSON.stringify(Array.isArray(a) ? a : []) === JSON.stringify(b);
  const update = {};
  const priced = gbActorPriceModifiers(gbStandingInForce(foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.reputation`), talk));
  // While there is talk, the prices must carry it, even after something else (a restock) rewrote them from the shop's
  // own memory alone. Compared by who and how much, whatever else Item Piles keeps on a row.
  const key = (rows) => JSON.stringify((Array.isArray(rows) ? rows : []).map(r => [r?.actorUuid, Number(r?.buyPriceModifier), Number(r?.sellPriceModifier)]).sort());
  const stale = talk.length && key(foundry.utils.getProperty(merchant, `flags.${GB_IP}.data.actorPriceModifiers`)) !== key(priced);
  if (stale || !same(foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.wordTalk`), talk)) {
    update[`flags.${GB_ID}.shop.wordTalk`] = talk;
    update[`flags.${GB_IP}.data.actorPriceModifiers`] = priced;
  }
  if (!same(foundry.utils.getProperty(merchant, `flags.${GB_ID}.heard`), news)) update[`flags.${GB_ID}.heard`] = news;
  return Object.keys(update).length ? update : null;
}

/**
 * Bring every shop's talk, prices and news up to date with the deeds and the clock. The responsible GM's client only,
 * one run at a time, writing only where something changed.
 * @returns {Promise<number>} how many shops were written
 */
function gbRefreshWord() {
  if (!gbResponsibleGM()) return Promise.resolve(0);
  return gbOneAtATime("word-travels", async () => {
    let written = 0;
    const now = game.time?.worldTime ?? 0;
    for (const shop of gbWordShops()) {
      const update = gbWordShopUpdate(shop, now);
      if (!update) continue;
      try { await shop.update(update); written++; }
      catch (err) { console.error(`Angel's Emporium | word could not reach ${shop.name}:`, err); }
    }
    return written;
  });
}

/** The deeds or the rules changed: shops brought up to date, and open cards and signs drawn again. */
function gbWordChanged() {
  gbRefreshWord().catch(err => console.error("Angel's Emporium | word travels:", err));
  for (const app of foundry.applications?.instances?.values?.() ?? []) {
    if (typeof GBBazaarPanel === "function" && app instanceof GBBazaarPanel && app.rendered) app.render();
  }
  if (typeof gbRedrawShopSigns === "function") gbRedrawShopSigns();
}

/**
 * Keep a deed, on the responsible GM's client: once (a deed with a key, such as a kill's, is kept once), not from a
 * rehearsal, not while word is off. Waiting for the GM's yes while they ask first; the GM is told it waits.
 * @param {object} fields  as gbWordDeed takes them, without id, time or state
 * @returns {Promise<object|null>} the deed kept
 */
async function gbWordRecord(fields) {
  if (!gbResponsibleGM() || !gbWordOn() || !fields?.actorUuid) return null;
  if (typeof gbIsRehearsalEvent === "function" && gbIsRehearsalEvent({ actorUuid: fields.actorUuid, shopUuid: fields.shopUuid })) return null;
  const now = game.time?.worldTime ?? 0;
  const deed = gbWordDeed({ ...fields, id: foundry.utils.randomID(), at: now, state: gbWordConfig().askFirst ? "waiting" : "known" });
  const kept = await gbOneAtATime("word-deeds", async () => {
    const all = gbAllDeeds();
    if (deed.key && all.some(d => d?.key === deed.key)) return null;
    // The forgotten leave on the way in: nothing else ever drops one.
    await gbSaveDeeds([...all.filter(d => !gbWordForgotten(d, now)), deed]);
    return deed;
  });
  if (kept?.state === "waiting" && kept.reach !== "quiet" && gbWordConfig().hopDays > 0) gbInfo("Word.Waits", { deed: gbWordDeedText(kept) });
  return kept;
}

/** One deed changed by the GM's hand: let it be known, kept quiet, players may hear of it or not. */
async function gbWordEdit(id, change) {
  if (!game.user?.isGM || !id) return false;
  return gbOneAtATime("word-deeds", async () => {
    const all = gbAllDeeds();
    if (!all.some(d => d?.id === id)) return false;
    await gbSaveDeeds(all.map(d => (d?.id === id ? gbWordDeed({ ...d, ...change }) : d)));
    return true;
  });
}

/** Forget a deed: gone from every town at once. Asked first. */
async function gbWordForget(id) {
  const deed = gbWordDeedById(id);
  if (!game.user?.isGM || !deed) return false;
  const yes = await gbDialog.confirm({ window: { title: gbT("Word.Forget.Title") }, content: `<p>${gbEscapeHtml(gbT("Word.Forget.Ask", { deed: gbWordDeedText(deed) }))}</p>`, rejectClose: false });
  if (!yes) return false;
  return gbOneAtATime("word-deeds", async () => {
    await gbSaveDeeds(gbAllDeeds().filter(d => d?.id !== id));
    return true;
  });
}

/** Where a deed done at a shop happened. */
function gbWordAtShop(shop) {
  const place = gbWordPlace(shop);
  return { town: place.town, region: place.region, shop: String(shop?.name ?? ""), shopUuid: String(shop?.uuid ?? "") };
}

/** Caught stealing: talked of, -2 where it is heard (but not in its own town, where the notice answers it). */
function gbWordFromTheft(merchant, actor) {
  if (!merchant || !actor) return Promise.resolve(null);
  return gbWordRecord({ kind: "theft", actorUuid: actor.uuid, actorName: actor.name, ...gbWordAtShop(merchant) });
}

/**
 * A bounty collected: talked of, +1. Where the shop that paid it is, else the town the scene is near.
 * @param {Actor} actor
 * @param {Actor|null} shop  who paid
 * @param {string} what      the bounty's quarry
 */
function gbWordFromBounty(actor, shop, what) {
  if (!actor) return Promise.resolve(null);
  const at = shop ? gbWordAtShop(shop) : { ...gbWordPlaceOfTown(gbWordSceneTown(globalThis.canvas?.scene ?? game.scenes?.current ?? null)) };
  return gbWordRecord({ kind: "bounty", actorUuid: actor.uuid, actorName: actor.name, what: String(what ?? ""), ...at });
}

/**
 * One cart worth at least what the shop had in its till before it: quiet, +1.
 * @param {Actor} shop
 * @param {Actor} actor
 * @param {{bought: boolean, gp: number, what: string, tillBefore: number}} trade
 */
function gbWordFromTrade(shop, actor, { bought = false, gp = 0, what = "", tillBefore = 0 } = {}) {
  const cost = Math.abs(Number(gp) || 0);
  const till = Number(tillBefore) || 0;
  if (!shop || !actor) return Promise.resolve(null);
  // 0.177.0: the party's stash (Party Stash) trades for the whole party: word names the party, and a sale or buy of
  // GB_WORD_STASH_GP or more is word even when the till is deep.
  const stash = gbIsPartyStash(actor);
  if (!(stash ? cost >= GB_WORD_STASH_GP || (till > 0 && cost >= till) : till > 0 && cost >= till)) return Promise.resolve(null);
  return gbWordRecord({ kind: "trade", actorUuid: actor.uuid, actorName: stash ? gbT("Word.TheParty") : actor.name, what: String(what ?? ""), gp: cost, bought, ...gbWordAtShop(shop) });
}

/** 0.177.0: the gold at which a trade from the party's stash is word in the town. */
const GB_WORD_STASH_GP = 100;

/** Whether this actor is Party Stash's stash (its api.stash()). */
function gbIsPartyStash(actor) {
  try {
    const mod = game.modules?.get?.("party-stash");
    const stash = mod?.active && typeof mod.api?.stash === "function" ? mod.api.stash() : null;
    return !!(stash && actor && stash.id === actor.id);
  } catch { return false; }
}

/** A shop's till in gold, for the big-trade rule; null when it cannot be read. */
function gbWordTill(shop) {
  try { return gbCoinsToGp(shop?.system?.currency ?? {}); } catch { return null; }
}

/**
 * A famous kill from the tally: a great foe (legendary, or a named creature), sung of, +1 or +2 for a named one. Never
 * a creature the GM hid or another module keeps from the players.
 * @param {object} entry  the tally's entry
 * @param {TokenDocument|null} token
 */
function gbWordFromKill(entry, token) {
  if (!entry?.great || !entry.by) return Promise.resolve(null);
  if (token?.hidden || (typeof gbBountyVeiledFromAll === "function" && gbBountyVeiledFromAll(token))) return Promise.resolve(null);
  let actor = null;
  try { actor = fromUuidSync(entry.by); } catch { actor = null; }
  const named = entry.great === "named";
  const place = gbWordPlaceOfTown(gbWordSceneTown(token?.parent ?? null));
  return gbWordRecord({
    kind: "kill", key: `kill:${entry.id}`, actorUuid: entry.by, actorName: actor?.name ?? entry.byName ?? "",
    what: named ? entry.creature : gbT("Word.What.Creature", { creature: entry.creature }), mood: named ? 2 : 1, ...place
  });
}

/** When word arrived, from whole days ago: "Arrived today.", "Here since yesterday.", "Here these 3 days." */
function gbWordArrivedText(days) {
  const n = Math.max(0, Math.floor(Number(days) || 0));
  return n ? gbCount("Word.Card.Arrived", n) : gbT("Word.Card.ArrivedToday");
}

/** How far word goes, in words. Literal keys, so the language test can read them. */
const GB_WORD_REACH_LABELS = Object.freeze({ quiet: "Word.Reach.Quiet", talked: "Word.Reach.Talked", sung: "Word.Reach.Sung" });

/** The short words on the reach chips. Literal keys, so the language test can read them. */
const GB_WORD_REACH_CHIPS = Object.freeze({ quiet: "Word.Reach.Chip.Quiet", talked: "Word.Reach.Chip.Talked", sung: "Word.Reach.Chip.Sung" });

/**
 * Louder or quieter (2026-11-27): a deed the GM has let be known gets three chips, Quiet (its town), Talked of (its
 * region), Sung of (everywhere), its own reach pressed. Null for word still waiting, kept quiet or forgotten.
 * @param {object} deed
 * @returns {Array<{value: string, label: string, hint: string, on: boolean}>|null}
 */
function gbWordReachChips(deed) {
  if (deed?.state !== "known") return null;
  return GB_WORD_REACH.map(value => ({ value, label: gbT(GB_WORD_REACH_CHIPS[value]), hint: gbT(GB_WORD_REACH_LABELS[value]), on: deed.reach === value }));
}

/** Change how far a deed reaches; every town's talk is worked out again from it. GM only. */
async function gbWordSetReach(id, reach) {
  if (!GB_WORD_REACH.includes(reach)) return false;
  const deed = gbWordDeedById(id);
  if (!deed || deed.reach === reach) return false;
  return gbWordEdit(id, { reach });
}

/** How long word has left, for the GM. */
function gbWordFadesText(deed, now) {
  const left = gbWordFadesIn(deed, now);
  if (!left) return gbT("Word.Card.Faded");
  return left > 10 ? gbCount("Word.Card.FadesWeeks", Math.round(left / 7)) : gbCount("Word.Card.FadesDays", left);
}

/**
 * The "What <town> has heard" list on a shop's card (look A): each deed this town has heard, on its way, or kept to a
 * town in its region, with its chip (+1 Erling) and where it came from, when, and how long it has. GM only.
 * @param {Actor} shop
 * @returns {object|null}
 */
function gbWordCardContext(shop) {
  if (!game.user?.isGM || !shop || !gbShopData(shop)) return null;
  const place = gbWordPlace(shop);
  if (!gbWordOn()) return { title: gbT("Word.Card.Title", { town: place.town }), rows: [], hint: gbT("Word.Card.Off"), foot: "" };
  const cfg = gbWordConfig();
  const now = game.time?.worldTime ?? 0;
  const day = GB_WORD_DEFAULTS.day;
  const deeds = gbAllDeeds();
  const first = (name) => String(name ?? "").split(/\s+/)[0] || "";
  const chip = (deed, mood) => (mood ? { text: `${gbWordSigned(mood)} ${first(deed.actorName)}`, tone: mood > 0 ? "ok" : "bad" } : null);
  const row = (deed, mood, lines, { held = false, dim = false } = {}) => ({
    id: deed.id, text: gbWordDeedText(deed), chip: chip(deed, mood), lines: lines.filter(Boolean).join(" "), held, dim,
    hear: deed.hear, know: deed.state !== "known", quiet: deed.state !== "quiet", reach: gbWordReachChips(deed)
  });
  const rows = [];
  const seen = new Set();
  for (const r of gbWordHeardAt(deeds, place, now, cfg)) {
    seen.add(r.deed.id);
    const would = gbWordRound(r.weight);
    if (r.home && r.deed.kind === "theft") {
      rows.push(row(r.deed, 0, [gbT("Word.Card.HereTheft", { town: place.town })]));
      continue;
    }
    rows.push(row(r.deed, r.held ? would : r.mood, [
      r.home ? gbT("Word.Card.Here", { town: place.town }) : gbT("Word.Card.From", { town: r.deed.town || gbT("Word.Card.Afar") }),
      r.home ? "" : gbWordArrivedText((now - r.arrives) / day),
      r.held ? gbT("Word.Card.Waiting") : r.deed.state === "quiet" ? gbT("Word.Card.KeptHome") : gbWordFadesText(r.deed, now)
    ], { held: r.held }));
  }
  for (const w of gbWordOnTheWay(deeds, place, now, cfg)) {
    seen.add(w.deed.id);
    rows.push(row(w.deed, 0, [
      gbCount("Word.Card.OnTheWay", Math.max(1, Math.ceil((w.arrives - now) / day)), { town: w.deed.town || gbT("Word.Card.Afar") }),
      cfg.askFirst && w.deed.state === "waiting" ? gbT("Word.Card.WillWait") : ""
    ], { dim: true }));
  }
  // Word kept to another town of this region, so the GM sees what is not coming and why.
  const region = gbWordNorm(place.region);
  for (const raw of deeds) {
    const deed = gbWordDeed(raw);
    if (!deed.id || seen.has(deed.id) || deed.at > now || gbWordForgotten(deed, now) || !region || gbWordNorm(deed.region) !== region) continue;
    if (deed.state !== "quiet" && deed.reach !== "quiet") continue;
    rows.push(row(deed, 0, [gbT(deed.state === "quiet" ? "Word.Card.KeptQuiet" : "Word.Card.TooSmall", { town: deed.town })], { dim: true }));
  }
  const foot = cfg.hopDays > 0 ? gbCount("Word.Card.Foot", cfg.hopDays) : gbT("Word.Card.FootStill");
  return {
    title: gbT("Word.Card.Title", { town: place.town }),
    rows,
    hint: rows.length ? "" : gbT("Word.Card.None"),
    foot: [foot, place.region ? "" : gbT("Word.Card.NoRegion", { town: place.town })].filter(Boolean).join(" ")
  };
}

/** The GM's own word about a character, heard first at this shop's town. */
async function gbWordAddDialog(shop) {
  if (!game.user?.isGM || !shop) return null;
  const labels = gbPeopleLabels();
  const people = (game.actors?.contents ?? [...(game.actors ?? [])])
    .filter(a => a.type === "character" && !gbShopData(a))
    .map(a => ({ uuid: a.uuid, name: labels.get(a.id) ?? a.name, other: gbIsBlankSheet(a) }))
    .sort((a, b) => (Number(a.other) - Number(b.other)) || a.name.localeCompare(b.name));
  if (!people.length) { gbWarn("Word.Add.Nobody"); return null; }
  const esc = gbEscapeHtml;
  const reach = GB_WORD_REACH.map(r => `<option value="${r}"${r === "talked" ? " selected" : ""}>${esc(gbT(GB_WORD_REACH_LABELS[r]))}</option>`).join("");
  const moods = [2, 1, 0, -1, -2].map(m => `<option value="${m}"${m === 1 ? " selected" : ""}>${esc(gbWordSigned(m))}</option>`).join("");
  const content = `<div class="gb-word-add">
    <p class="hint">${esc(gbT("Word.Add.Lead", { town: gbWordPlace(shop).town }))}</p>
    <div class="form-group"><label for="gb-word-who">${esc(gbT("Word.Add.Who"))}</label><select id="gb-word-who" name="who">${gbPeopleOptionsHtml(people, { value: "uuid" })}</select></div>
    <div class="form-group"><label for="gb-word-text">${esc(gbT("Word.Add.What"))}</label><input id="gb-word-text" type="text" name="text" placeholder="${esc(gbT("Word.Add.WhatHint"))}" autocomplete="off"></div>
    <div class="form-group"><label for="gb-word-reach">${esc(gbT("Word.Add.Reach"))}</label><select id="gb-word-reach" name="reach">${reach}</select></div>
    <div class="form-group"><label for="gb-word-mood">${esc(gbT("Word.Add.Mood"))}</label><select id="gb-word-mood" name="mood">${moods}</select></div>
  </div>`;
  const got = await gbDialog.prompt({ window: { title: gbT("Word.Add.Title") }, content, rejectClose: false,
    ok: { label: gbT("Word.Add.Ok"), callback: (ev, button) => {
      const f = button.form.elements;
      return { who: f.who.value, text: f.text.value, reach: f.reach.value, mood: Number(f.mood.value) };
    } } });
  if (!got?.who || !String(got.text ?? "").trim()) return null;
  const actor = await fromUuid(got.who);
  if (!actor) return null;
  // The GM's own word is already their yes.
  const deed = gbWordDeed({ kind: "gm", id: foundry.utils.randomID(), at: game.time?.worldTime ?? 0, state: "known",
    actorUuid: actor.uuid, actorName: actor.name, text: got.text, reach: got.reach, mood: got.mood, ...gbWordAtShop(shop) });
  await gbOneAtATime("word-deeds", () => gbSaveDeeds([...gbAllDeeds(), deed]));
  return deed;
}

/**
 * The keeper's line under the sign (look A): when this town has heard word of the character at the window, the keeper
 * says so in their voice, and how much warmer or cooler it makes them. Nothing for a stranger the town has no word of.
 * @param {Actor} merchant
 * @param {Actor|null} actor
 * @returns {{say: string, mood: string, tone: string}|null}
 */
function gbWordSignLine(merchant, actor) {
  if (!actor?.uuid || !gbWordOn()) return null;
  // From the shop's own news (the GM's client wrote it), so a player's screen needs no folders to know the town.
  const now = game.time?.worldTime ?? 0;
  const rows = (foundry.utils.getProperty(merchant, `flags.${GB_ID}.heard`) ?? []).filter?.(n => n?.actorUuid === actor.uuid)
    .map(n => ({ n, deed: gbWordDeedById(n.id) })).filter(r => r.deed)
    .map(({ n, deed }) => ({ deed, weight: gbWordWeight(deed, now), arrives: Number(n.at) || 0, held: false, home: false })) ?? [];
  const loud = gbWordLoudest(rows, actor.uuid);
  if (!loud) return null;
  const keeper = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.keeper`);
  const say = gbT(gbWordGreetingKey(loud.deed, keeper?.manner?.id ?? null), { what: gbWordWhat(loud.deed), shop: loud.deed.shop, town: loud.deed.town });
  const talk = gbWordTalkAt(merchant, actor);
  const { pct, dc } = gbStandingNumbers(talk);
  const who = keeper?.name || merchant?.name || "";
  const mood = talk ? gbT(talk > 0 ? "Word.Sign.Warmer" : "Word.Sign.Cooler", { keeper: who, pct, dc }) : "";
  return { say, mood, tone: talk > 0 ? "ok" : talk < 0 ? "bad" : "" };
}

/**
 * For Lorekeeper's rumours (wordApi 1): what a town has heard about the party that the players may hear, never word
 * the GM kept quiet, held back or marked not for the players. The town by name, else the scene's (sceneId).
 * @param {{sceneId?: string|null, town?: string|null}} [opts]
 * @returns {{town: string, rumours: Array<{id: string, kind: string, actorUuid: string, actorName: string, deed: string, text: string, mood: number, at: number, from: string, heardIn: string[]}>}}
 */
function gbWordHeardApi({ sceneId = null, town = null } = {}) {
  try {
    if (!gbWordOn()) return { town: "", rumours: [] };
    const name = String(town ?? "").trim() || gbWordSceneTown(sceneId ? game.scenes?.get?.(sceneId) : null);
    if (!name) return { town: "", rumours: [] };
    const place = gbWordPlaceOfTown(name);
    const now = game.time?.worldTime ?? 0;
    const cfg = gbWordConfig();
    const towns = gbWordTowns();
    const rumours = gbWordHeardAt(gbAllDeeds(), place, now, cfg)
      .filter(r => !r.held && r.deed.state !== "quiet" && r.deed.hear)
      .map(r => ({
        id: r.deed.id, kind: r.deed.kind, actorUuid: r.deed.actorUuid, actorName: r.deed.actorName,
        deed: gbWordDeedText(r.deed), text: gbT("Word.Rumour", { town: place.town, deed: gbWordDeedText(r.deed) }),
        mood: r.mood, at: r.deed.at, from: r.deed.town,
        heardIn: towns.filter(p => gbWordHeardAt([r.deed], p, now, cfg).some(x => !x.held)).map(p => p.town)
      }));
    return { town: place.town, rumours };
  } catch (err) {
    console.warn("Angel's Emporium | word for Lorekeeper:", err);
    return { town: "", rumours: [] };
  }
}

/** What Lorekeeper is handed for word (wordApi 1). */
const GB_WORD_API = Object.freeze({ wordHeard: gbWordHeardApi, wordApi: 1 });

function gbRegisterWordHooks() {
  Hooks.once("init", () => {
    const mod = game.modules?.get?.(GB_ID);
    if (mod) mod.api = { ...(mod.api ?? {}), ...GB_WORD_API };
  });
  // The clock moved: word arrives and fades.
  gbOnGMHook("updateWorldTime", () => { gbRefreshWord().catch(err => console.error("Angel's Emporium | word travels:", err)); });
  // Once the world is up, prices brought up to date with any time that passed while it was down.
  Hooks.once("ready", () => { gbRefreshWord().catch(err => console.error("Angel's Emporium | word travels:", err)); });
  // A shop moved to another town or region hears what that place has heard; one whose prices were rewritten by
  // something else (a restock) has its talk put back into them.
  gbOnGMHook("updateActor", (actor, changes) => {
    const c = changes ?? {};
    const moved = "folder" in c || foundry.utils.hasProperty(c, `flags.${GB_ID}.shop.settlement`);
    const repriced = foundry.utils.hasProperty(c, `flags.${GB_IP}.data.actorPriceModifiers`) && !foundry.utils.hasProperty(c, `flags.${GB_ID}.shop.wordTalk`);
    if (!gbShopData(actor) || !(moved || repriced)) return;
    gbRefreshWord().catch(err => console.error("Angel's Emporium | word travels:", err));
  });
}

gbRegisterWordHooks();

Object.assign(globalThis, { GB_WORD_API, GB_WORD_REACH_LABELS, GB_WORD_REACH_CHIPS });

(globalThis.GB_RAN ??= new Set()).add("scripts/reputation-ui.js");
