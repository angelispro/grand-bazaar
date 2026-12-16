/**
 * Angel's Emporium on the map (2026-12): the owner's picks drawn over the scene, not only in the windows.
 *   The sale            (look B, a tally thread) when the party buys from a shop
 *   Caught stealing     (look C, the shop's light flares) when a theft is caught
 *   A commission done   (look A, hammer and anvil, the name struck into its card) when a commission finishes
 *   The reveal          (look C, the burn) when an item is identified
 *   Open and closed     (look B, the lantern) on every shop token, lit or dark with its hours, and the change itself
 *   Restock day         (look A, lanterns in turn) when shops restock
 *
 * Only the GM's screen decides that a moment happens; it tells every screen through the module's one socket, and a
 * screen takes the word only from a GM (gbOnMapMoment judges the sender). What a message carries is ids, a picture's
 * path and the GM's words; nothing a player sends can make another screen play a moment or show words they chose.
 * The reveal carries no words at all: each screen reads the item for itself, and only a screen that may see the item
 * (the GM, or a user who can observe it) draws the card. A screen that cannot see a token draws nothing on the map
 * for it. Motion Off and reduced motion (gbCalm, motion.js) draw each moment's approved still; the lanterns then show
 * only lit or dark. The drawing is in scripts/map/ (an ES module, loaded on the first moment, never at load).
 */

const GB_MAP_MOMENT = "mapMoment";
const GB_MAP_KINDS = ["sale", "caught", "made", "reveal", "hours", "restock"];
/** Where the engine is, beside this script (a Forge or a routed install is not always at /modules). */
const GB_MAP_ENGINE_URL = (() => {
  try { return new URL("./map/engine.js", globalThis.document?.currentScript?.src ?? `${globalThis.location?.origin}/modules/grand-bazaar/scripts/map-moments.js`).href; }
  catch { return "/modules/grand-bazaar/scripts/map/engine.js"; }
})();
let gbMapEngineP = null;
/** The engine, imported once on first use. */
function gbMapEngine() {
  return (gbMapEngineP ??= import(GB_MAP_ENGINE_URL).catch((err) => { gbMapEngineP = null; throw err; }));
}

/* ---------- what a message may say ---------- */

/** A document reference a message carries: the actor's id, and the token's when the actor is a token's own. */
function gbMapRef(doc) {
  const actor = doc?.documentName === "Token" ? doc.actor : doc;
  if (!actor?.id) return null;
  const token = actor.isToken ? actor.token : null;
  return { a: String(actor.id), t: token?.id ? String(token.id) : null };
}
/** A reference from a message, held to its two short ids. */
function gbMapCleanRef(r) {
  if (!r || typeof r !== "object") return null;
  const id = (v) => (typeof v === "string" && /^[A-Za-z0-9]{1,32}$/.test(v) ? v : null);
  const a = id(r.a);
  return a ? { a, t: id(r.t) } : null;
}
const GB_MAP_WORD_KEYS = ["name", "kind", "by"];
/** The GM's words for a moment, held to the keys a moment reads and to a line's length. */
function gbMapCleanWords(w) {
  if (!w || typeof w !== "object") return null;
  const out = {};
  for (const k of GB_MAP_WORD_KEYS) if (typeof w[k] === "string" && w[k].trim()) out[k] = w[k].trim().slice(0, 80);
  return Object.keys(out).length ? out : null;
}
/** A picture's path from a message: a plain path or URL, never script. */
function gbMapCleanImg(src) {
  return typeof src === "string" && src.length < 400 && !/^\s*(javascript|data):/i.test(src) ? src : null;
}
/** A message as a screen will act on it, or null. Pure. */
function gbMapCleanMessage(data) {
  if (data?.kind !== GB_MAP_MOMENT || !GB_MAP_KINDS.includes(data.moment)) return null;
  const m = { moment: data.moment, shop: gbMapCleanRef(data.shop), actor: gbMapCleanRef(data.actor) };
  if (data.moment === "made") { m.words = gbMapCleanWords(data.words); m.img = gbMapCleanImg(data.img); m.owner = gbMapCleanRef(data.owner); }
  if (data.moment === "sale") m.img = gbMapCleanImg(data.img);
  if (data.moment === "reveal") m.item = typeof data.item === "string" && /^[A-Za-z0-9.]{1,200}$/.test(data.item) ? data.item : null;
  if (data.moment === "hours") m.open = data.open === true;
  if (data.moment === "restock") m.shops = (Array.isArray(data.shops) ? data.shops : []).slice(0, 60).map(gbMapCleanRef).filter(Boolean);
  return m;
}

/* ---------- the GM's side: deciding ---------- */

/** Whether this screen decides moments: a GM's, the responsible one when several are on. */
function gbMapDecides() {
  if (!game.user?.isGM) return false;
  return typeof gbResponsibleGM === "function" ? gbResponsibleGM() : true;
}

/**
 * Tells every screen a moment happened, and plays it here. GM only: a player's call does nothing.
 *   kind  one of GB_MAP_KINDS
 *   o     { shop, actor, item, img, words, open, shops, owner, only } (documents; only: this screen alone)
 */
function gbMapMoment(kind, o = {}) {
  if (!game.user?.isGM || !GB_MAP_KINDS.includes(kind)) return null;
  const data = { kind: GB_MAP_MOMENT, moment: kind, shop: gbMapRef(o.shop), actor: gbMapRef(o.actor) };
  if (kind === "made") { data.words = gbMapCleanWords(o.words); data.img = gbMapCleanImg(o.img); data.owner = gbMapRef(o.owner); }
  if (kind === "sale") data.img = gbMapCleanImg(o.img);
  if (kind === "reveal") data.item = o.item?.uuid ?? null;
  if (kind === "hours") data.open = o.open === true;
  if (kind === "restock") data.shops = (o.shops ?? []).map(gbMapRef).filter(Boolean);
  // A rehearsal (a GM's practice run) is the GM's alone.
  if (!o.only) { try { game.socket?.emit?.(GB_SOCKET, data); } catch (err) { console.warn("Angel's Emporium | could not tell the table of a moment:", err); } }
  gbMapPlay(gbMapCleanMessage(data));
  return data;
}

/** The word from the GM's client. Only a GM's is heard. */
function gbOnMapMoment(data, senderId = null) {
  if (data?.kind !== GB_MAP_MOMENT) return;
  if (!game.users?.get?.(String(senderId ?? ""))?.isGM) return;
  const m = gbMapCleanMessage(data);
  if (m) gbMapPlay(m);
}

/* ---------- every screen: playing ---------- */

/** The shop tokens and others on this screen's scene that a reference names. */
function gbMapTokensOf(ref) {
  if (!ref || !globalThis.canvas?.ready) return [];
  return (canvas.tokens?.placeables ?? []).filter((t) => (ref.t ? t.id === ref.t : t.document?.actorId === ref.a));
}
/** The two tokens a moment is laid on: a shop's and the nearest one of the other actor's. */
function gbMapPair(shopRef, actorRef) {
  const shops = gbMapTokensOf(shopRef), others = gbMapTokensOf(actorRef);
  const dist = (a, b) => Math.hypot((a.center?.x ?? 0) - (b.center?.x ?? 0), (a.center?.y ?? 0) - (b.center?.y ?? 0));
  let best = { shop: shops[0] ?? null, actor: others[0] ?? null, d: Infinity };
  for (const s of shops) for (const a of others) { const d = dist(s, a); if (d < best.d) best = { shop: s, actor: a, d }; }
  return best;
}
/** The table's palette for a shop: Gothic for Strahd's (and the lich's) look, Norse for the Raiders' and the rest. */
function gbMapPalette(shopActor) {
  let look = null;
  try { look = typeof gbShopLook === "function" ? gbShopLook(shopActor) : null; } catch { /* no look */ }
  return look === "gothic" || look === "lich" ? "gothic" : "norse";
}
const gbMapActor = (ref) => (ref ? (ref.t ? canvas.tokens?.get?.(ref.t)?.actor : null) ?? game.actors?.get?.(ref.a) ?? null : null);

/** Plays a clean message on this screen. */
async function gbMapPlay(m) {
  if (!m || !globalThis.canvas?.ready) return;
  const calm = typeof gbCalm === "function" ? gbCalm() : false;
  try {
    const E = await gbMapEngine();
    if (m.moment === "hours") {
      const pk = gbMapPalette(gbMapActor(m.shop));
      for (const t of gbMapTokensOf(m.shop)) if (gbMapIsShopToken(t)) { gbMapHeld.set(t.id, Date.now()); await E.changeLamp(t, { open: m.open, pk, calm }); }
      return;
    }
    if (m.moment === "restock") {
      const tokens = m.shops.flatMap(gbMapTokensOf).filter(gbMapIsShopToken);
      if (!tokens.length) return;
      await E.restockWave(tokens, { pk: gbMapPalette(tokens[0].actor), calm, state: (t) => !gbMapShut(t.actor) });
      return;
    }
    if (m.moment === "reveal") return await gbMapReveal(E, m, calm);
    const { shop, actor } = gbMapPair(m.shop, m.actor);
    const pk = gbMapPalette(shop?.actor ?? gbMapActor(m.shop));
    if (m.moment === "made") {
      // The card is for the screens that see the smith or the one it was made for, the maker's players and the GM.
      const owner = gbMapActor(m.owner);
      const shows = game.user?.isGM || !!owner?.isOwner || E.seen(shop) || E.seen(actor);
      if (!shows) return;
      await E.playMoment("made", { anchor: shop, actor, words: m.words, img: m.img, pk, calm });
      return;
    }
    // The sale and the caught thief are on the map only: both tokens in sight, or nothing.
    await E.playMoment(m.moment, { anchor: shop, actor, img: m.img, pk, calm });
  } catch (err) { console.warn(`Angel's Emporium | the ${m.moment} moment could not be drawn:`, err); }
}

/** The reveal: read on this screen, drawn only where the item may be seen. */
async function gbMapReveal(E, m, calm) {
  const item = m.item ? await fromUuid(m.item) : null;
  if (!item) return;
  if (!game.user?.isGM && !item.testUserPermission?.(game.user, "OBSERVER")) return;
  const holder = item.parent ? gbMapTokensOf(gbMapRef(item.parent))[0] ?? null : null;
  await E.playMoment("reveal", { anchor: holder, words: gbMapRevealWords(item), img: item.img, pk: gbMapPalette(item.parent), calm, world: !!holder });
}

/** The words on the reveal's card, from the item as it is now (identified). */
function gbMapRevealWords(item) {
  const sys = item?.system ?? {};
  const plain = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
  const firstLine = (html, max = 110) => { const t = plain(html), cut = t.match(/^.*?[.!?](\s|$)/)?.[0]?.trim() ?? t; return cut.length > max ? cut.slice(0, max - 3).trimEnd() + "..." : cut; };
  const rarity = gbMapRarity(sys.rarity), price = Number(sys.price?.value) || 0, coin = sys.price?.denomination ?? "gp";
  return {
    headKnown: (rarity ? gbT("Map.Reveal.KnownRare", { rarity }) : gbT("Map.Reveal.Known")).toUpperCase(),
    headUnknown: gbT("Map.Reveal.Unknown").toUpperCase(),
    item: item.name,
    unknown: sys.unidentified?.name || gbT("Map.Reveal.UnknownName"),
    sense: firstLine(sys.unidentified?.description) || gbT("Map.Reveal.Sense"),
    line: firstLine(sys.description?.value) || gbT("Map.Reveal.Line"),
    worth: price ? gbT("Map.Reveal.Worth", { price: `${price.toLocaleString()} ${coin}` }) : "",
    noPrice: gbT("Map.Reveal.NoPrice")
  };
}
/** An item's rarity in words ("Very Rare"), or "". */
function gbMapRarity(r) {
  if (!r) return "";
  const label = globalThis.CONFIG?.DND5E?.itemRarity?.[r];
  const text = typeof label === "string" ? game.i18n?.localize?.(label) ?? label : label?.label ?? "";
  return text || String(r).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}
/** A commission's words: the made thing's name, its kind, who finished it. */
function gbMapMadeWords(item, smith) {
  const sys = item?.system ?? {}, rarity = gbMapRarity(sys.rarity);
  const typeKey = globalThis.CONFIG?.Item?.typeLabels?.[item?.type];
  const type = sys.type?.label || (typeKey ? game.i18n?.localize?.(typeKey) : "") || "";
  return {
    name: item?.name ?? "",
    kind: [rarity, type].filter(Boolean).join(" ") || gbT("Map.Made.Kind"),
    by: smith ? gbT("Map.Made.By", { smith }) : gbT("Map.Made.ByHand")
  };
}

/* ---------- the lanterns: every shop token, lit or dark ---------- */

/** Whether a token is one of our shops (a merchant the Emporium made). */
function gbMapIsShopToken(t) {
  const actor = t?.actor;
  return !!actor && !!foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`) && foundry.utils.getProperty(actor, "flags.item-piles.data.type") === "merchant";
}
/** Whether a shop stands shut: the status the hours and Close now / Open now write. */
function gbMapShut(actor) {
  return foundry.utils.getProperty(actor ?? {}, "flags.item-piles.data.openTimes.status") === "closed";
}
/** Shops whose change is being drawn: their state is not snapped under it. */
const gbMapHeld = new Map();
/** Sets every shop token's lantern on this scene to its state (or one token's). */
async function gbMapSyncLamps(only = null) {
  if (!globalThis.canvas?.ready) return;
  const tokens = only ? [only] : (canvas.tokens?.placeables ?? []);
  const shops = tokens.filter(gbMapIsShopToken);
  if (!shops.length && !only) return;
  const E = await gbMapEngine();
  const calm = typeof gbCalm === "function" ? gbCalm() : false;
  for (const t of tokens) {
    if (!gbMapIsShopToken(t)) { E.dropLamp(t.id); continue; }
    if (Date.now() - (gbMapHeld.get(t.id) ?? 0) < 6000) continue;
    await E.setLamp(t, { open: !gbMapShut(t.actor), pk: gbMapPalette(t.actor), calm });
  }
}

/* ---------- the triggers ---------- */

let gbMapRestockList = [], gbMapRestockTimer = null;
/** A shop restocked (motion.js gbInkRestockSignal, on the GM's client): one wave for the shops that restock together. */
function gbMapRestock(actor) {
  if (!gbMapDecides() || !actor?.id) return;
  gbMapRestockList.push(actor);
  clearTimeout(gbMapRestockTimer);
  gbMapRestockTimer = setTimeout(() => {
    const shops = [...new Set(gbMapRestockList)];
    gbMapRestockList = [];
    gbMapMoment("restock", { shops });
  }, 1500);
}

/** A theft caught (steal-ui.js, on the GM's client). */
function gbMapCaught(merchant, thief) {
  if (!game.user?.isGM) return;
  gbMapMoment("caught", { shop: merchant, actor: thief });
}

/** A commission finished (commissions.js, on the GM's client): the made thing, its smith, who it was made for. */
async function gbMapMade(record, item, owner) {
  if (!game.user?.isGM || !item) return;
  let shop = null;
  try { shop = record?.merchantUuid ? await fromUuid(record.merchantUuid) : null; } catch { /* gone */ }
  const only = !!foundry.utils.getProperty(owner ?? {}, `flags.${GB_ID}.rehearsal`);
  gbMapMoment("made", { shop, actor: owner, owner, img: item.img, words: gbMapMadeWords(item, record?.merchantName || ""), only });
}

/** A trade (Item Piles' hook, on every client): the responsible GM's decides a sale when the party bought. */
function gbMapTrade(seller, buyer, results) {
  if (!gbMapDecides()) return;
  const actorOf = (x) => (x?.documentName === "Token" ? x.actor : x);
  const shop = actorOf(seller), party = actorOf(buyer);
  if (!shop || !foundry.utils.getProperty(shop, `flags.${GB_ID}.shop`)) return;
  const goods = (results?.buyerReceive ?? []).filter((e) => e?.type === "item" && e.item);
  if (!goods.length) return;
  gbMapMoment("sale", { shop, actor: party, img: goods[0].item?.img ?? null });
}

const gbMapRevealed = new Map();
/** An item identified (on every client): the responsible GM's decides the reveal, once a while per item. */
function gbMapIdentified(item, changes) {
  if (!gbMapDecides()) return;
  if (foundry.utils.getProperty(changes ?? {}, "system.identified") !== true) return;
  const holder = item?.parent;
  if (!holder || holder.documentName !== "Actor" || foundry.utils.getProperty(holder, `flags.${GB_ID}.shop`)) return;
  const last = gbMapRevealed.get(item.uuid) ?? 0;
  if (Date.now() - last < 10000) return;
  gbMapRevealed.set(item.uuid, Date.now());
  gbMapMoment("reveal", { item, only: !!foundry.utils.getProperty(holder, `flags.${GB_ID}.rehearsal`) });
}

/** A shop's open status changed (on every client): the GM's decides the lantern's change; every screen then settles. */
function gbMapActorChanged(actor, changes) {
  const status = foundry.utils.getProperty(changes ?? {}, "flags.item-piles.data.openTimes.status");
  if (status === undefined) {
    // The look or the shop itself changed: the lanterns are set again.
    if (foundry.utils.getProperty(changes ?? {}, `flags.${GB_ID}`) !== undefined || foundry.utils.getProperty(changes ?? {}, "flags.item-piles") !== undefined) gbMapSoon(actor);
    return;
  }
  if (gbMapDecides() && foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`)) gbMapMoment("hours", { shop: actor, open: status !== "closed" });
  // Every screen settles its lanterns a moment later, unless the GM's word of the change came first.
  gbMapSoon(actor, 900);
}
/** Sets the lanterns of an actor's tokens again, a moment from now. */
function gbMapSoon(actor, ms = 50) {
  setTimeout(() => {
    if (!globalThis.canvas?.ready) return;
    for (const t of canvas.tokens?.placeables ?? []) if (t.document?.actorId === actor?.id || t.actor === actor) gbMapSyncLamps(t).catch(() => {});
  }, ms);
}

/** The hooks, registered once at init. */
function gbRegisterMapMoments() {
  Hooks.on("item-piles-tradeItems", (seller, buyer, results) => { try { gbMapTrade(seller, buyer, results); } catch (err) { console.warn("Angel's Emporium | a sale's moment:", err); } });
  Hooks.on("updateItem", (item, changes) => { try { gbMapIdentified(item, changes); } catch (err) { console.warn("Angel's Emporium | a reveal's moment:", err); } });
  Hooks.on("updateActor", (actor, changes) => { try { gbMapActorChanged(actor, changes); } catch (err) { console.warn("Angel's Emporium | a lantern:", err); } });
  // The lanterns: lit after the scene is drawn (in idle time, never on the load path), and kept as tokens come and go.
  Hooks.on("canvasReady", () => {
    const go = () => gbMapSyncLamps().catch((err) => console.warn("Angel's Emporium | the lanterns:", err));
    if (globalThis.requestIdleCallback) requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 500);
  });
  Hooks.on("canvasTearDown", () => { if (gbMapEngineP) gbMapEngineP.then((E) => E.stopAll()).catch(() => {}); });
  Hooks.on("createToken", (doc) => setTimeout(() => { const t = doc?.object; if (t) gbMapSyncLamps(t).catch(() => {}); }, 100));
  Hooks.on("updateToken", (doc, changes) => { if ("actorId" in (changes ?? {}) || "delta" in (changes ?? {}) || "texture" in (changes ?? {})) setTimeout(() => { const t = doc?.object; if (t) gbMapSyncLamps(t).catch(() => {}); }, 100); });
  Hooks.on("deleteToken", (doc) => { if (gbMapEngineP) gbMapEngineP.then((E) => E.dropLamp(doc.id)).catch(() => {}); });
}
gbRegisterMapMoments();
// The module's one channel: this script's own listener (main.js lists the others), judged by sender.
Hooks.once("init", () => game.socket?.on?.(GB_SOCKET, gbOnMapMoment));

(globalThis.GB_RAN ??= new Set()).add("scripts/map-moments.js");
