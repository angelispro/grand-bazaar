/**
 * grand-bazaar | bounties-ui.js
 *
 * The world's side of trader bounties (bounties.js is the pure half): a shop's
 * bounties kept on the shop itself (flags.grand-bazaar.bounties), the form that
 * posts one, the gold coin and wax seal over every creature one names, the
 * token HUD button that opens it, the kill counted as it happens, the "Bounties
 * this shop pays" strip in the shop's window, and Turn in, which asks the GM
 * and pays from that shop's till.
 *
 * Nothing here needs another module of ours. Other modules read bounties
 * through GrandBazaar.api.bounties (forToken, forCreature, all) and may ask
 * for one not to be shown to players (veil).
 */

const { ApplicationV2: GBBountyAppV2, HandlebarsApplicationMixin: GBBountyHbs } = foundry.applications.api;

/** The socket kind a player's Turn in at a trader travels as. */
const GB_TRADER_BOUNTY_REQUEST = "traderBountyRequest";

/** Every live bounty in the world with its shop, read once and forgotten when a shop's bounties change. */
let GB_BOUNTY_INDEX = null;
/** Counts up whenever a token's coin may have changed, so a redraw that changes nothing costs one comparison. */
let GB_BOUNTY_EPOCH = 0;
/** Whether the look's two faces have been asked for: a canvas draws text in whatever is loaded, and nothing on the map asks for these. */
let GB_BOUNTY_FACES = "";
/** Other modules' reasons to keep a bounty from a player's eyes (api.bounties.veil). */
const GB_BOUNTY_VEILS = [];

/** A shop's bounties, as kept. */
function gbShopBounties(shop) {
  const list = foundry.utils.getProperty(shop ?? {}, `flags.${GB_ID}.bounties`);
  return Array.isArray(list) ? list : [];
}

/** One of a shop's bounties, or null. */
function gbShopBounty(shop, id) {
  return gbShopBounties(shop).find(b => b?.id === id) ?? null;
}

/** Every live bounty with the shop that pays it. */
function gbBountyIndex() {
  if (GB_BOUNTY_INDEX) return GB_BOUNTY_INDEX;
  const out = [];
  for (const actor of game.actors ?? []) {
    const list = actor?.flags?.[GB_ID]?.bounties;
    if (!Array.isArray(list)) continue;
    for (const bounty of list) if (gbBountyLive(bounty)) out.push({ shop: actor, bounty });
  }
  GB_BOUNTY_INDEX = out;
  return out;
}

/** A shop's bounties changed, or a shop came or went. */
function gbForgetBounties() {
  GB_BOUNTY_INDEX = null;
  gbBountiesChangedSoon();
}

let gbBountySoon = null;
/** Coins, strips and open bounty windows drawn again, once, a moment after whatever changed. */
function gbBountiesChangedSoon() {
  GB_BOUNTY_EPOCH++;
  clearTimeout(gbBountySoon);
  gbBountySoon = setTimeout(() => {
    try { gbDressBountyTokens(); } catch (err) { console.warn("Angel's Emporium | the bounty coins failed:", err); }
    try { gbRefreshBountyStrips(); } catch (err) { console.warn("Angel's Emporium | the bounty strip failed:", err); }
    for (const app of foundry.applications?.instances?.values?.() ?? []) {
      if (app instanceof GBBountyWindow && app.rendered) app.render();
    }
  }, 120);
}

/** A creature kind in this world's words, lower case: "undead", "beast". */
function gbBountyKindWord(type) {
  const entry = CONFIG.DND5E?.creatureTypes?.[type];
  const label = typeof entry === "string" ? entry : entry?.label;
  return String(label ? game.i18n.localize(label) : type ?? "").toLowerCase();
}

/** What a bounty is on, as a line's name: the creature, or "Any undead". */
function gbBountyLabel(bounty) {
  const t = bounty?.target;
  if (t?.kind === "type") return gbT("Bounty.Any", { kind: gbBountyKindWord(t.type) });
  return String(t?.name ?? "");
}

/** The same inside a sentence: "the bounty on any undead", a creature's name as it is. */
function gbBountyWhat(bounty) {
  const label = gbBountyLabel(bounty);
  return bounty?.target?.kind === "type" ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}

/**
 * A creature as gbBountyNames reads it: its base stat block (the sheet its
 * token was made from, so a renamed token is still that creature), its kind,
 * and whose it is.
 *
 * @param {Actor} actor
 * @param {TokenDocument|null} [tokenDoc]
 */
function gbBountyFacts(actor, tokenDoc = null) {
  const token = tokenDoc ?? actor?.token ?? null;
  const base = token?.baseActor ?? (token?.actorId ? game.actors?.get?.(token.actorId) : null) ?? actor;
  const kind = actor?.system?.details?.type ?? {};
  let type = "";
  try { type = gbHarvestType(kind.value, kind.custom)?.type ?? ""; } catch { type = String(kind.value ?? ""); }
  const friendly = globalThis.CONST?.TOKEN_DISPOSITIONS?.FRIENDLY ?? 1;
  return {
    npc: actor?.type === "npc",
    playerOwned: !!actor?.hasPlayerOwner,
    shop: !!gbShopData(actor),
    uuid: String(base?.uuid ?? ""),
    source: String(base?._stats?.compendiumSource ?? base?.flags?.core?.sourceId ?? ""),
    name: String(base?.name ?? actor?.name ?? ""),
    type,
    friendly: (token?.disposition ?? actor?.prototypeToken?.disposition) === friendly
  };
}

/** What one creature is counted by: its token on its scene, or its own sheet when it is a linked one of a kind. */
function gbBountyKillKey(actor) {
  return String(actor?.isToken ? actor.token?.uuid ?? actor.uuid : actor?.uuid ?? "");
}

/** Whether the GM said "not this one" of a creature. */
function gbBountyNotThisOne(actor) {
  return !!foundry.utils.getProperty(actor ?? {}, `flags.${GB_ID}.bountyNot`);
}

/** How many of a part bounty's parts the party carries, unpaid: what a character could turn in today. */
function gbBountyPartsCarried(bounty) {
  const poster = gbBountyAsPoster(bounty);
  let n = 0;
  for (const a of game.actors ?? []) {
    if (a.type !== "character" || !a.hasPlayerOwner) continue;
    n += gbBountyProof(poster, gbProofItems(a)).count;
  }
  return n;
}

/** A part bounty in the shape a board's bounty has, so one proof counter serves both (gbBountyProof). */
function gbBountyAsPoster(bounty) {
  return { id: bounty.id, creature: bounty.target?.kind === "type" ? "" : bounty.target?.name, part: bounty.part, perGp: bounty.perGp, paid: bounty.paidCuts ?? {} };
}

/** A bounty as another module, a window or the strip reads it. */
function gbBountyRowOf(shop, bounty) {
  const part = bounty.proof === "part";
  let waiting = null;
  if (part) {
    waiting = bounty.target?.kind === "type" ? 0 : gbBountyPartsCarried(bounty);
    const left = (Number(bounty.limit) || 0) ? Math.max(0, bounty.limit - (Number(bounty.paid) || 0)) : Infinity;
    waiting = Math.min(waiting, left);
  }
  return gbBountyRow(bounty, shop, { label: gbBountyLabel(bounty), waiting });
}

/**
 * The bounties on a token: every live one that names the creature it stands
 * for. A token the GM marked "not this one" has none, unless asked for all.
 *
 * @param {Token|TokenDocument} tokenLike
 * @param {{marked?: boolean}} [opts]  marked: also a token marked "not this one"
 * @returns {object[]} rows, see gbBountyRow
 */
function gbBountiesForToken(tokenLike, { marked = false } = {}) {
  const doc = tokenLike?.document ?? tokenLike;
  const actor = doc?.actor ?? null;
  if (!actor || !gbBountyIndex().length) return [];
  if (!marked && gbBountyNotThisOne(actor)) return [];
  const facts = gbBountyFacts(actor, doc);
  return gbBountyIndex().filter(e => gbBountyNames(e.bounty, facts)).map(e => gbBountyRowOf(e.shop, e.bounty));
}

/**
 * The bounties on a creature, by its sheet or by what is known of it.
 *
 * @param {Actor|{name?: string, type?: string, uuid?: string, source?: string}|string} what
 * @returns {object[]}
 */
function gbBountiesForCreature(what) {
  if (!what || !gbBountyIndex().length) return [];
  let facts;
  if (typeof what === "string") facts = { npc: true, name: what };
  else if (what instanceof Actor) facts = { ...gbBountyFacts(what, what.token ?? null), friendly: false };
  else facts = { npc: true, name: String(what.name ?? ""), type: String(what.type ?? "").toLowerCase(), uuid: String(what.uuid ?? ""), source: String(what.source ?? "") };
  return gbBountyIndex().filter(e => gbBountyNames(e.bounty, facts)).map(e => gbBountyRowOf(e.shop, e.bounty));
}

/**
 * Whether a token's bounty is kept from this user: never from a GM; from a
 * player while the token is hidden, or while another module says so (Bestiary
 * keeps a mystery creature's bounty to the GM).
 */
function gbBountyVeiled(tokenDoc, user = game.user) {
  if (user?.isGM) return false;
  if (tokenDoc?.hidden) return true;
  for (const veil of GB_BOUNTY_VEILS) {
    try { if (veil(tokenDoc, user)) return true; } catch (err) { console.warn("Angel's Emporium | a bounty veil failed:", err); }
  }
  return false;
}

// ── the coin and the seal on a token ─────────────────────────────────────

/** The coin a token carries for this viewer, or null: a living creature with an open bounty on it, not marked and not veiled. */
function gbBountyCoinFor(token) {
  const doc = token?.document;
  const actor = token?.actor;
  if (!doc || actor?.type !== "npc" || !gbBountyIndex().length) return null;
  const hp = Number(foundry.utils.getProperty(actor, "system.attributes.hp.value"));
  if ((Number.isFinite(hp) && hp <= 0) || actor.statuses?.has?.("dead")) return null;
  if (gbBountyNotThisOne(actor) || gbBountyVeiled(doc)) return null;
  return gbBountyCoin(gbBountiesForToken(doc).map(r => ({ perGp: r.perGp, shopName: r.shop.name, open: r.open })));
}

/** Whether this module draws a coin on this token for this viewer: Bestiary asks, so a token never gets two. */
function gbBountyCoinOn(tokenLike) {
  const token = tokenLike?.object ?? tokenLike;
  try { return !!gbBountyCoinFor(token); } catch { return false; }
}

/**
 * The gold coin with the price at a token's top right, and the trader's wax
 * seal under it with the trader's initial (the owner's pick A of three). Drawn
 * on this client for what this viewer may see; drawn again only when what it
 * shows has changed.
 *
 * @param {Token} token
 */
function gbDressBountyToken(token) {
  try {
    if (!token?.document || !globalThis.PIXI) return;
    const size = Math.min(Number(token.w) || 0, Number(token.h) || 0);
    if (token._gbBountyEpoch === GB_BOUNTY_EPOCH && token._gbBountySize === size) return;
    token._gbBountyEpoch = GB_BOUNTY_EPOCH;
    token._gbBountySize = size;
    const coin = gbBountyCoinFor(token);
    if (coin) gbBountyFaces();
    const sig = coin ? `${coin.gp}|${coin.initial}|${size}|${GB_BOUNTY_FACES}` : "";
    if (token._gbBountySig === sig) return;
    token._gbBountySig = sig;
    token._gbBounty?.destroy?.({ children: true });
    token._gbBounty = null;
    if (!coin || !(size > 0)) return;

    const Text = foundry.canvas?.containers?.PreciseText ?? PIXI.Text;
    const box = new PIXI.Container();
    // A little over the mock-up's share of a medium token, so the price reads on a small one; never so large it hides a huge one.
    const r = Math.min(34, Math.max(14, Math.round(size * 0.18)));
    const figure = gbCoinFigure(coin.gp);
    const disc = new PIXI.Graphics();
    disc.lineStyle(Math.max(2, r / 11), 0x7a5a1a, 1).beginFill(0xd9b24c).drawCircle(0, 0, r).endFill();
    const price = new Text(figure, new PIXI.TextStyle({
      fontFamily: "EB Garamond, Signika, serif", fontWeight: "600", fill: 0x2b2215,
      fontSize: Math.round(r * (figure.length > 3 ? 0.62 : figure.length > 2 ? 0.76 : 0.92))
    }));
    price.anchor?.set?.(0.5, 0.5);
    box.addChild(disc, price);
    if (coin.initial) {
      const rs = Math.max(8, Math.round(r * 0.59));
      const seal = new PIXI.Container();
      const wax = new PIXI.Graphics();
      wax.lineStyle(Math.max(1, rs / 9), 0x5c1b14, 1).beginFill(0x8f2f24).drawCircle(0, 0, rs).endFill();
      const letter = new Text(coin.initial, new PIXI.TextStyle({
        fontFamily: "IM Fell English SC, Signika, serif", fill: 0xf3ecd8, fontSize: Math.round(rs * 1.25)
      }));
      letter.anchor?.set?.(0.5, 0.5);
      seal.addChild(wax, letter);
      seal.position.set(r * 0.68, r * 1.05);
      box.addChild(seal);
    }
    // The mock-up's place: the coin hangs a little over the token's top right corner.
    box.position.set(Number(token.w) - r * 0.64, r * 0.64);
    box.eventMode = "none";
    token.addChild(box);
    token._gbBounty = box;
  } catch (err) {
    console.warn("Angel's Emporium | a bounty coin failed:", err);
  }
}

/**
 * The coin's two faces, asked for once: text on the canvas is drawn in a fallback until a face is loaded, and no window
 * may be open to have loaded them. Drawn again when they arrive.
 */
function gbBountyFaces() {
  if (GB_BOUNTY_FACES || !globalThis.document?.fonts?.load) return;
  GB_BOUNTY_FACES = "asked";
  Promise.all([document.fonts.load('600 20px "EB Garamond"'), document.fonts.load('20px "IM Fell English SC"')])
    .then(() => { GB_BOUNTY_FACES = "loaded"; gbBountiesChangedSoon(); })
    .catch(() => { /* the fallback face stays */ });
}

/** Every token on the map, read again. */
function gbDressBountyTokens() {
  for (const t of globalThis.canvas?.tokens?.placeables ?? []) gbDressBountyToken(t);
}

// ── the kill ──────────────────────────────────────────────────────────────

/**
 * A creature has died: every bounty that names it counts it, once, into the
 * party's pool at the shop that pays. On the client that writes, one shop's
 * bounties at a time, so four wolves in one fireball are four.
 *
 * @param {Actor} actor
 * @returns {Promise<Array<{shop: Actor, bounty: object}>>} the bounties that counted it
 */
async function gbBountyKill(actor) {
  if (!gbResponsibleGM() || actor?.type !== "npc" || !gbBountyIndex().length) return [];
  // A player's companion fell: it is not prey, whatever its kind.
  try { if (gbHarvestState(actor, null).companion) return []; } catch { /* a sheet that cannot be read is no companion */ }
  const token = actor.token ?? actor.getActiveTokens?.()?.[0]?.document ?? null;
  const facts = gbBountyFacts(actor, token);
  const kill = { key: gbBountyKillKey(actor), excluded: gbBountyNotThisOne(actor) };
  const shops = [...new Set(gbBountyIndex().filter(e => gbBountyNames(e.bounty, facts)).map(e => e.shop))];
  const counted = [];
  for (const shop of shops) {
    const hits = await gbOneAtATime(`bounties:${shop.id}`, async () => {
      const r = gbBountiesCountKill(gbShopBounties(shop), facts, kill);
      if (!r.hits.length) return [];
      await shop.setFlag(GB_ID, "bounties", r.bounties);
      return r.hits;
    });
    for (const bounty of hits) counted.push({ shop, bounty });
  }
  if (counted.length) gbBountySay(counted, { quiet: !!token?.hidden || gbBountyVeiledFromAll(token) });
  return counted;
}

/** Whether any module keeps this token's bounty from the players (a mystery creature): its kills are then the GM's to read. */
function gbBountyVeiledFromAll(tokenDoc) {
  if (!tokenDoc) return false;
  for (const veil of GB_BOUNTY_VEILS) {
    try { if (veil(tokenDoc, null)) return true; } catch { /* a veil that fails keeps nothing back */ }
  }
  return false;
}

/** Kills waiting to be said, by bounty: a fireball's four wolves make one card. */
const GB_BOUNTY_SAYING = new Map();
let gbBountySayTimer = null;

/** Say the kills counted, gathered for a moment so one blast is one card. */
function gbBountySay(counted, { quiet = false } = {}) {
  for (const { shop, bounty } of counted) {
    const key = `${shop.id}:${bounty.id}`;
    const was = GB_BOUNTY_SAYING.get(key);
    GB_BOUNTY_SAYING.set(key, { shop, bounty, more: (was?.more ?? 0) + 1, quiet: quiet || !!was?.quiet });
  }
  clearTimeout(gbBountySayTimer);
  gbBountySayTimer = setTimeout(() => {
    const rows = [...GB_BOUNTY_SAYING.values()];
    GB_BOUNTY_SAYING.clear();
    gbBountyCards(rows).catch(err => console.warn("Angel's Emporium | saying a bounty's kill failed:", err));
  }, 1200);
}

/** One line for a bounty's new kills, in this world's words. */
function gbBountyKillLine({ shop, bounty, more }) {
  const what = gbBountyLabel(bounty);
  const done = !gbBountyOpen(bounty) ? ` ${gbT("Bounty.Card.Enough", { shop: shop.name })}` : "";
  if (bounty.proof === "part") {
    return gbCount("Bounty.Card.KillPart", more, { what, shop: shop.name, gp: bounty.perGp, part: String(bounty.part).toLowerCase() }) + done;
  }
  return gbCount("Bounty.Card.Kill", more, { what, shop: shop.name, gp: gbBountyGp(bounty, gbBountyWaiting(bounty)) }) + done;
}

/** The cards themselves: one for the table, and one for the GM alone for creatures the players may not know of. */
async function gbBountyCards(rows) {
  for (const quiet of [false, true]) {
    const mine = rows.filter(r => !!r.quiet === quiet);
    if (!mine.length) continue;
    await ChatMessage.create({
      speaker: { alias: mine.every(r => r.shop === mine[0].shop) ? mine[0].shop.name : GB_TITLE },
      ...(quiet ? { whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id) } : {}),
      // The poster, with the kills written under it (IV, owner's pick A).
      content: gbPosterCardHtml({ lines: mine.map(r => gbBountyKillLine(r)) })
    });
  }
}

/** The Dead status put on a creature whose hit points nobody zeroed: a GM who marks the defeated counts too. */
function gbBountyOnEffect(effect) {
  const actor = effect?.parent;
  if (actor?.type !== "npc" || effect?.disabled || !effect?.statuses?.has?.("dead")) return;
  gbBountiesChangedSoon();
  if (!gbResponsibleGM()) return;
  gbBountyKill(actor).catch(err => console.warn("Angel's Emporium | counting a bounty's kill failed:", err));
}

// ── posting, changing and taking down ────────────────────────────────────

/** A world creature by its name, for a bounty written by name: the sheet a token would be made from. */
function gbBountyCreatureByName(name) {
  const want = gbNormalizeName(name);
  if (!want) return null;
  return game.actors?.find?.(a => a.type === "npc" && !gbShopData(a) && gbNormalizeName(a.name) === want) ?? null;
}

/** The form's creature made a target: the world's sheet of that name when there is one, else the name alone. */
function gbBountyTargetFrom(input) {
  if (input?.target?.kind === "type") return { kind: "type", type: input.target.type };
  const name = String(input?.target?.name ?? "").trim();
  let sheet = null;
  try { sheet = input?.target?.uuid ? fromUuidSync(input.target.uuid) : null; } catch { sheet = null; }
  sheet = sheet?.baseActor ?? sheet?.actor ?? sheet;
  if (!(sheet instanceof Actor) || (name && gbNormalizeName(sheet.name) !== gbNormalizeName(name))) sheet = gbBountyCreatureByName(name);
  return {
    kind: "creature", name: name || String(sheet?.name ?? ""), uuid: String(sheet?.uuid ?? ""),
    source: String(sheet?._stats?.compendiumSource ?? sheet?.flags?.core?.sourceId ?? "")
  };
}

/** A bounty's poster on a notice board, as a board's own bounty is written, marked as this trader's. */
function gbBountyPosterInput(shop, bounty) {
  return {
    kind: "bounty", creature: gbBountyLabel(bounty), what: gbBountyLabel(bounty),
    part: bounty.proof === "part" ? bounty.part : gbT("Bounty.Head"), perGp: bounty.perGp,
    payer: shop.uuid, why: bounty.note, trader: { shop: shop.uuid, id: bounty.id },
    // A shop's own bounty: its danger stamp, where it was seen, the creature's face, how many and the town.
    ...(bounty.danger ? { danger: bounty.danger } : {}), ...(bounty.seen ? { seen: bounty.seen } : {}),
    ...(bounty.auto?.img ? { face: bounty.auto.img } : {}), ...(bounty.auto && bounty.limit ? { wanted: bounty.limit } : {}),
    ...(bounty.auto?.town ? { town: bounty.auto.town } : {})
  };
}

/**
 * Post a bounty at a shop, or change one it has (input.id). GM only. A changed
 * bounty keeps its kills and what it has paid.
 *
 * @param {Actor} shop
 * @param {object} input  the form's fields: target, perGp, limit, proof, part, note, board, id
 * @returns {Promise<{bounty: object}|{error: string}>}  error is a sentence
 */
async function gbPostTraderBounty(shop, input) {
  if (!game.user?.isGM) return { error: gbT("Bounty.GmOnly") };
  if (!shop || !gbShopData(shop)) return { error: gbT("Bounty.NotAShop") };
  return gbOneAtATime(`bounties:${shop.id}`, async () => {
    const list = gbShopBounties(shop);
    const old = input?.id ? list.find(b => b.id === input.id) ?? null : null;
    const made = gbTraderBounty({
      ...input, target: gbBountyTargetFrom(input),
      slain: old?.slain ?? 0, paid: old?.paid ?? 0, counted: old?.counted ?? [], paidCuts: old?.paidCuts,
      at: old?.at ?? Date.now(), board: "", posterId: "",
      // A shop's own bounty changed by hand stays the shop's own: where it came from, its danger and where it was seen.
      auto: input?.auto ?? old?.auto, danger: input?.danger ?? old?.danger, seen: input?.seen ?? old?.seen
    }, old?.id ?? foundry.utils.randomID());
    if (made.error) return { error: gbT(made.error) };
    const bounty = made.bounty;
    // Its poster on a board: the old one down, and a new one up when a board is named.
    if (old?.board && old.posterId) { try { await gbRemoveHandPoster(old.board, old.posterId); } catch (err) { console.warn("Angel's Emporium | taking a bounty's poster down failed:", err); } }
    const board = String(input?.board ?? "");
    if (board) {
      // A town with no board yet gets one (gbAddHandPoster puts it up). Should that fail, the bounty stays at the shop.
      let pinned = null;
      try { pinned = await gbAddHandPoster(board, gbBountyPosterInput(shop, bounty)); }
      catch (err) { console.warn("Angel's Emporium | pinning a bounty to its board failed:", err); }
      if (pinned?.poster && !pinned.error) { bounty.board = board; bounty.posterId = pinned.poster.id; }
    }
    await shop.setFlag(GB_ID, "bounties", old ? list.map(b => (b.id === old.id ? bounty : b)) : [...list, bounty]);
    return { bounty };
  });
}

/** Take a bounty down: off the shop, and its poster off its board. GM only. */
async function gbTakeDownTraderBounty(shop, id) {
  if (!game.user?.isGM || !shop) return false;
  return gbOneAtATime(`bounties:${shop.id}`, async () => {
    const list = gbShopBounties(shop);
    const old = list.find(b => b.id === id);
    if (!old) return false;
    if (old.board && old.posterId) { try { await gbRemoveHandPoster(old.board, old.posterId); } catch (err) { console.warn("Angel's Emporium | taking a bounty's poster down failed:", err); } }
    await shop.setFlag(GB_ID, "bounties", list.filter(b => b.id !== id));
    return true;
  });
}

/** The count set by the GM's hand (gbBountyCorrect). */
async function gbCorrectTraderBounty(shop, id, slain) {
  if (!game.user?.isGM || !shop) return false;
  return gbOneAtATime(`bounties:${shop.id}`, async () => {
    const list = gbShopBounties(shop);
    if (!list.some(b => b.id === id)) return false;
    await shop.setFlag(GB_ID, "bounties", list.map(b => (b.id === id ? gbBountyCorrect(b, slain) : b)));
    return true;
  });
}

/** "Not this one", put on a creature or taken off: it carries no coin and its death counts for nothing. GM only. */
async function gbSetBountyNotThisOne(tokenDoc, not) {
  const actor = tokenDoc?.actor;
  if (!game.user?.isGM || !actor) return false;
  if (not) await actor.setFlag(GB_ID, "bountyNot", true);
  else await actor.unsetFlag(GB_ID, "bountyNot");
  gbBountiesChangedSoon();
  return true;
}

/** A reward to start from, by a creature's challenge: ten gold a point, five at the least. */
function gbBountySuggestGp(cr) {
  const c = Number(cr);
  return Number.isFinite(c) && c > 0 ? Math.max(5, Math.round(c * 10)) : 5;
}

/** The creature the GM most likely means: the one they target, else the one they have selected, never a shop or a character. */
function gbBountyCreatureInHand() {
  const picks = [...(game.user?.targets ?? []), ...(globalThis.canvas?.tokens?.controlled ?? [])];
  for (const t of picks) {
    const a = t?.actor;
    if (a?.type === "npc" && !a.hasPlayerOwner && !gbShopData(a)) return t.document?.baseActor ?? game.actors?.get?.(t.document?.actorId) ?? a;
  }
  return null;
}

/**
 * The form that posts a bounty at a shop, or changes one (the shared look,
 * "Paper under the plate"): which creature or kind, the price for each, how
 * many, what proves one, a note, and a board to pin it to.
 */
class GBBountyForm extends GBBountyHbs(GBBountyAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-bounty-form-{id}",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.BountyForm", icon: "fas fa-scroll", resizable: true },
    position: { width: 520, height: 720 },
    classes: ["grand-bazaar", "gb-dialog", "gb-bounty-form"],
    form: { handler: GBBountyForm.#onSubmit, closeOnSubmit: false },
    actions: { down: GBBountyForm.#onDown }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/bounty-form.hbs" } };

  /**
   * @param {{shop: Actor, bountyId?: string, creature?: Actor, draft?: object, onPosted?: Function}} options
   *   draft: a shop's own bounty from its chat card (Change), the form filled in from it; onPosted is told once it is up
   */
  constructor(options = {}) {
    super(options);
    this.shop = options.shop ?? null;
    this.bountyId = options.bountyId ?? null;
    this.creature = options.creature ?? null;
    this.draft = options.draft ?? null;
    this.onPosted = options.onPosted ?? null;
  }

  async _prepareContext() {
    const old = this.bountyId ? gbShopBounty(this.shop, this.bountyId) : null;
    const inHand = old ? null : this.creature ?? gbBountyCreatureInHand();
    const onScene = new Map();
    for (const t of globalThis.canvas?.tokens?.placeables ?? []) {
      const a = t?.actor;
      if (a?.type !== "npc" || a.hasPlayerOwner || gbShopData(a)) continue;
      const base = t.document?.baseActor ?? a;
      onScene.set(base.name, true);
    }
    const names = new Set(onScene.keys());
    for (const a of game.actors ?? []) if (a.type === "npc" && !a.hasPlayerOwner && !gbShopData(a)) names.add(a.name);
    const isType = old?.target?.kind === "type";
    const type = isType ? old.target.type : "";
    const proof = old?.proof === "part" ? "part" : "kill";
    const draft = old ? null : this.draft;
    const board = old?.board ?? draft?.board ?? "";
    return {
      shop: this.shop?.name ?? "",
      uid: this.id,
      editing: !!old,
      isCreature: !isType, isType,
      creature: old && !isType ? old.target.name : draft?.target?.name ?? inHand?.name ?? "",
      creatureUuid: old && !isType ? old.target.uuid : draft?.target?.uuid ?? inHand?.uuid ?? "",
      names: [...names].sort((a, b) => a.localeCompare(b)),
      kinds: GB_CREATURE_TYPES.map(t => ({ value: t, label: gbBountyKindWord(t), selected: t === type })),
      perGp: old?.perGp ?? draft?.perGp ?? gbBountySuggestGp(inHand?.system?.details?.cr),
      limit: old?.limit || draft?.limit || "",
      proofKill: proof === "kill", proofPart: proof === "part",
      parts: Object.keys(GB_PART_ICONS).sort().map(p => ({ value: p, selected: p === old?.part })),
      note: old?.note ?? draft?.note ?? "",
      boards: [
        ...gbPostedBoards().map(j => { const key = gbBoardSpec(j).key; return { key, name: j.name, selected: key === board }; }),
        // A shop's draft for a town with no board yet: that town's new board, put up as it is posted.
        ...(board && !gbNoticeBoardOf(board) ? [{ key: board, name: gbT("ShopBounty.Form.NewBoard", { town: board }), selected: true }] : [])
      ],
      counted: old ? gbT(gbBountyLine(old).stands) : ""
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    const show = () => {
      const kind = root.querySelector("[name=kind]:checked")?.value ?? "creature";
      for (const el of root.querySelectorAll("[data-gb-for]")) el.hidden = el.dataset.gbFor !== kind;
      // A whole kind is proved by the kill: a part says which creature it came off, never which kind.
      const proof = root.querySelector("[name=proof]");
      if (proof) { if (kind === "type") proof.value = "kill"; proof.disabled = kind === "type"; }
      const part = proof?.value === "part";
      for (const el of root.querySelectorAll("[data-gb-proof=part]")) el.hidden = !part;
    };
    for (const el of root.querySelectorAll("[name=kind], [name=proof]")) el.addEventListener("change", show);
    // A creature typed by hand is no longer the sheet the form opened with.
    root.querySelector("[name=creature]")?.addEventListener("input", () => { const u = root.querySelector("[name=creatureUuid]"); if (u) u.value = ""; });
    show();
  }

  static async #onSubmit(event, form, data) {
    const f = data.object ?? {};
    const input = {
      id: this.bountyId ?? undefined,
      target: f.kind === "type" ? { kind: "type", type: f.type } : { kind: "creature", name: f.creature, uuid: f.creatureUuid },
      perGp: f.perGp, limit: f.limit, proof: f.kind === "type" ? "kill" : f.proof, part: f.part, note: f.note, board: f.board,
      // A shop's own draft, changed: still the shop's own, with where it came from and comes down.
      ...(this.draft && !this.bountyId ? { auto: this.draft.auto, danger: this.draft.danger, seen: this.draft.seen } : {})
    };
    const made = await gbPostTraderBounty(this.shop, input);
    if (made?.error) { ui.notifications.warn(made.error); return; }
    try { await this.onPosted?.(made.bounty); } catch (err) { console.warn("Angel's Emporium | marking the draft posted failed:", err); }
    gbInfo(this.bountyId ? "Bounty.Changed" : "Bounty.Posted", { shop: this.shop.name, what: gbBountyWhat(made.bounty) });
    this.close();
  }

  static async #onDown() {
    if (await gbAskTakeDown(this.shop, this.bountyId)) this.close();
  }
}

/** Take a bounty down, asked first, and told plainly when kills are still waiting to be paid. */
async function gbAskTakeDown(shop, id) {
  const bounty = gbShopBounty(shop, id);
  if (!bounty) return false;
  const waiting = bounty.proof === "part" ? 0 : gbBountyWaiting(bounty);
  const yes = await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.Bounty.Down.Title" },
    classes: ["grand-bazaar", "gb-dialog"],
    content: `<p>${gbEscapeHtml(waiting
      ? gbCount("Bounty.Down.AskWaiting", waiting, { what: gbBountyWhat(bounty), shop: shop.name })
      : gbT("Bounty.Down.Ask", { what: gbBountyWhat(bounty), shop: shop.name }))}</p>`
  });
  if (!yes) return false;
  const done = await gbTakeDownTraderBounty(shop, id);
  if (done) gbInfo("Bounty.Down.Done", { what: gbBountyWhat(bounty), shop: shop.name });
  return done;
}

// ── the bounty's own window ──────────────────────────────────────────────

/**
 * A bounty opened: from a token's HUD button, the bounties on that creature;
 * from a shop, every bounty the shop pays. Anyone reads it. The GM also
 * corrects a count by hand, changes or takes a bounty down, and says "not this
 * one" of the token it was opened from.
 */
class GBBountyWindow extends GBBountyHbs(GBBountyAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-bounties-{id}",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.Bounties", icon: "fas fa-scroll", resizable: true },
    position: { width: 480, height: 440 },
    classes: ["grand-bazaar", "gb-dialog", "gb-bounty-window"],
    actions: {
      turnIn: GBBountyWindow.#onTurnIn, less: GBBountyWindow.#onLess, more: GBBountyWindow.#onMore,
      change: GBBountyWindow.#onChange, not: GBBountyWindow.#onNot, post: GBBountyWindow.#onPost
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/bounty-window.hbs" } };

  /** @param {{shop?: Actor, tokenUuid?: string}} options */
  constructor(options = {}) {
    super(options);
    this.shop = options.shop ?? null;
    this.tokenUuid = options.tokenUuid ?? null;
  }

  #token() {
    try { return this.tokenUuid ? fromUuidSync(this.tokenUuid) : null; } catch { return null; }
  }

  async _prepareContext() {
    const isGM = !!game.user?.isGM;
    const token = this.#token();
    const rows = this.shop
      ? gbShopBounties(this.shop).filter(gbBountyLive).map(b => ({ shop: this.shop, row: gbBountyRowOf(this.shop, b), bounty: b }))
      : gbBountyIndex().filter(e => token?.actor && gbBountyNames(e.bounty, gbBountyFacts(token.actor, token)))
        .map(e => ({ shop: e.shop, row: gbBountyRowOf(e.shop, e.bounty), bounty: e.bounty }));
    const not = !!token?.actor && gbBountyNotThisOne(token.actor);
    return {
      isGM,
      lead: this.shop ? gbT("Bounty.Window.LeadShop", { shop: this.shop.name })
        : token ? gbT(not ? "Bounty.Window.LeadNot" : "Bounty.Window.LeadToken", { name: token.name }) : "",
      none: !rows.length,
      noneText: gbT(this.shop ? "Bounty.Window.NoneShop" : "Bounty.Window.NoneToken"),
      rows: rows.map(({ shop, row, bounty }) => {
        const line = gbBountyLine(bounty);
        return {
          shopUuid: shop.uuid, id: row.id, label: row.creature, shop: shop.name, showShop: !this.shop,
          line: `${gbT(line.pays)} ${gbT(line.stands)}`, note: row.note,
          canTurnIn: row.proof === "part" ? row.open : row.waiting > 0,
          slain: row.slain, canLess: row.slain > row.paid, canMore: !row.limit || row.slain < row.limit,
          // Where it stands, posted to paid (IV, owner's pick A, 2026-11-26).
          steps: gbBountyStepsView(bounty)
        };
      }),
      token: token ? { not, label: gbT(not ? "Bounty.Window.ThisOne" : "Bounty.Window.NotThisOne") } : null,
      canPost: isGM && !!this.shop
    };
  }

  static #find(target) {
    const el = target?.closest?.("[data-shop]");
    let shop = null;
    try { shop = el ? fromUuidSync(el.dataset.shop) : null; } catch { shop = null; }
    return { shop, id: el?.dataset?.id ?? "" };
  }

  static async #onTurnIn(event, target) {
    const { shop, id } = GBBountyWindow.#find(target);
    if (shop) await gbTurnInTraderBounty(shop, id);
  }

  static async #onLess(event, target) {
    const { shop, id } = GBBountyWindow.#find(target);
    const b = shop ? gbShopBounty(shop, id) : null;
    if (b) await gbCorrectTraderBounty(shop, id, (Number(b.slain) || 0) - 1);
  }

  static async #onMore(event, target) {
    const { shop, id } = GBBountyWindow.#find(target);
    const b = shop ? gbShopBounty(shop, id) : null;
    if (b) await gbCorrectTraderBounty(shop, id, (Number(b.slain) || 0) + 1);
  }

  static #onChange(event, target) {
    const { shop, id } = GBBountyWindow.#find(target);
    if (shop && game.user?.isGM) new GBBountyForm({ shop, bountyId: id }).render(true);
  }

  static async #onNot() {
    const token = this.#token();
    if (!token?.actor) return;
    await gbSetBountyNotThisOne(token, !gbBountyNotThisOne(token.actor));
    this.render();
  }

  static #onPost() {
    if (this.shop && game.user?.isGM) new GBBountyForm({ shop: this.shop }).render(true);
  }
}

// ── the token HUD ────────────────────────────────────────────────────────

/**
 * The bounty button on a token's HUD (the owner's pick A): on every creature a
 * live bounty names, in the right column, ringed in gold. It opens the bounty.
 * A token marked "not this one" keeps the button, dimmed, so the mark can be
 * taken off again.
 */
function gbBountyHudButton(hud, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  const doc = hud?.object?.document ?? hud?.document ?? null;
  if (!root || !doc?.actor || root.querySelector(".grand-bazaar-bounty")) return;
  if (gbBountyVeiled(doc)) return;
  const rows = gbBountiesForToken(doc, { marked: true });
  if (!rows.length) return;
  const col = root.querySelector(".col.right") ?? root.querySelector(".col");
  if (!col) return;
  const not = gbBountyNotThisOne(doc.actor);
  const words = not ? gbT("Bounty.Hud.Not")
    : rows.length === 1 ? gbT("Bounty.Hud.From", { shop: rows[0].shop.name }) : gbT("Bounty.Hud.Several", { n: rows.length });
  const button = document.createElement("button");
  button.type = "button";
  button.className = `control-icon grand-bazaar-bounty${not ? " gb-off" : ""}`;
  button.dataset.tooltip = words;
  button.setAttribute("aria-label", words);
  // 0.180.0: a sack of coin, not a scroll: Bestiary's board bounty puts a scroll on the same HUD.
  button.innerHTML = '<i class="fas fa-sack-dollar" aria-hidden="true"></i>';
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    new GBBountyWindow({ tokenUuid: doc.uuid }).render(true);
  });
  col.prepend(button);
}

// ── the strip in the shop's window ───────────────────────────────────────

/**
 * "Bounties this shop pays" (the owner's pick A of three): a strip above the
 * wares in the shop's own window, one line a bounty with what it pays, how many
 * are slain and what is waiting, and Turn in. Made once a window and brought up
 * to date when called again; gone when the shop pays no bounty.
 *
 * @param {object} app  Item Piles' merchant window
 * @returns {boolean} whether the window was there to dress
 */
function gbDressBountyStrip(app) {
  const root = app?.element?.[0] ?? app?.element;
  const merchant = app?.merchant;
  if (!(root instanceof HTMLElement) || !merchant || !gbShopData(merchant)) return false;
  const pane = root.querySelector(".merchant-right-pane");
  if (!pane) return false;
  const rows = gbShopBounties(merchant).filter(gbBountyLive);
  let strip = root.querySelector(":scope .gb-bounty-strip");
  if (!rows.length) { strip?.remove(); return true; }
  if (!strip) {
    strip = document.createElement("section");
    strip.className = "gb-bounty-strip";
    strip.addEventListener("click", (event) => {
      const press = event.target?.closest?.("[data-gb-bounty-do]");
      if (!press) return;
      event.preventDefault();
      event.stopPropagation();
      const shop = app.merchant;
      if (press.dataset.gbBountyDo === "turnin") gbTurnInTraderBounty(shop, press.dataset.id).catch(err => console.error("Angel's Emporium | turning in a bounty failed:", err));
      else if (press.dataset.gbBountyDo === "ledger") new GBBountyWindow({ shop }).render(true);
    });
  }
  if (strip.parentElement !== pane || pane.firstElementChild !== strip) pane.prepend(strip);
  const head = `<div class="gb-bounty-strip-head"><h4>${gbEscapeHtml(gbT("Bounty.Strip.Head"))}</h4>${
    game.user?.isGM ? `<button type="button" class="gb-bounty-ledger" data-gb-bounty-do="ledger">${gbEscapeHtml(gbT("Bounty.Strip.Ledger"))}</button>` : ""}</div>`;
  const html = head + rows.map(b => {
    const row = gbBountyRowOf(merchant, b);
    const line = gbBountyLine(b);
    const can = row.proof === "part" ? row.open : row.waiting > 0;
    return `<div class="gb-bounty-row"><span class="gb-bounty-words"><strong>${gbEscapeHtml(row.creature)}</strong>` +
      `<span class="gb-bounty-line">${gbCoinsInHtml(`${gbT(line.pays)} ${gbT(line.stands)}`)}</span>` +
      (row.note ? `<span class="gb-bounty-note">${gbEscapeHtml(row.note)}</span>` : "") + `</span>` +
      (can ? `<button type="button" class="gb-bounty-turnin" data-gb-bounty-do="turnin" data-id="${gbEscapeHtml(row.id)}">${gbEscapeHtml(gbT("Bounty.TurnIn"))}</button>` : "") +
      `</div>`;
  }).join("");
  if (strip.dataset.gbHtml !== html) { strip.innerHTML = html; strip.dataset.gbHtml = html; }
  return true;
}

/** Item Piles mounts its window a frame or two after it says it is opening. */
function gbDressBountyStripSoon(app) {
  // Watched until the window is there, as the sign is (2026-11-26: forty frames missed it on a player's seat).
  if (typeof gbWhenShopWindowReady === "function") gbWhenShopWindowReady(app, gbDressBountyStrip);
  else gbDressBountyStrip(app);
}

/** Every open shop window's strip, read again. */
function gbRefreshBountyStrips() {
  for (const app of Object.values(globalThis.ui?.windows ?? {})) {
    if (!app?.merchant) continue;
    try { gbDressBountyStrip(app); } catch { /* the window is closing */ }
  }
}

// ── turning in ───────────────────────────────────────────────────────────

/**
 * Turn in, pressed at a trader by whoever is at the counter: which of their
 * characters is paid, then the GM is asked. Nothing moves until the GM presses
 * Pay. The kills are the party's, so any character may bring them in.
 *
 * @param {Actor} shop
 * @param {string} bountyId
 */
async function gbTurnInTraderBounty(shop, bountyId) {
  const bounty = gbShopBounty(shop, bountyId);
  if (!bounty || bounty.closed) { gbWarn("Bounty.Gone"); return; }
  const what = gbBountyWhat(bounty);
  if (bounty.proof !== "part" && !gbBountyWaiting(bounty)) { gbWarn("Bounty.NothingWaiting", { what, shop: shop.name }); return; }
  const choices = gbButcherChoices(gbCharacterRows(), {
    firstId: globalThis.canvas?.tokens?.controlled?.map(t => t?.actor).find(a => a?.type === "character")?.id ?? game.user.character?.id ?? null
  });
  if (!choices.length) { gbWarn("Bounty.NoCharacter"); return; }
  const id = choices.length === 1 ? choices[0].id
    : await gbAskWhoTakes(choices, what, { ask: "Bounty.Who", ok: "GRAND-BAZAAR.Bounty.TurnIn" });
  const actor = id ? game.actors.get(id) : null;
  if (!actor) return;
  if (bounty.proof === "part" && !gbBountyProof(gbBountyAsPoster(bounty), gbProofItems(actor)).count) {
    gbWarn("Bounty.NoPart", { actor: actor.name, part: String(bounty.part).toLowerCase(), what });
    return;
  }
  if (game.user.isGM) { await gbOfferTraderBounty({ shopUuid: shop.uuid, bountyId, actorUuid: actor.uuid }); return; }
  gbAskGM(GB_TRADER_BOUNTY_REQUEST, { shopUuid: shop.uuid, bountyId, actorUuid: actor.uuid }, { asked: "Bounty.Asked", askedData: { what, shop: shop.name } });
}

/** What a turn-in comes to now: how many, the gold, and for a part bounty which parts. Null when there is nothing. */
function gbTraderBountyDue(bounty, actor) {
  if (!bounty || bounty.closed) return null;
  if (bounty.proof !== "part") {
    const count = gbBountyWaiting(bounty);
    return count ? { count, gp: gbBountyGp(bounty, count), rows: [] } : null;
  }
  const proof = gbBountyProof(gbBountyAsPoster(bounty), gbProofItems(actor));
  const limit = Number(bounty.limit) || 0;
  let left = limit ? Math.max(0, limit - (Number(bounty.paid) || 0)) : Infinity;
  const rows = [];
  for (const r of proof.rows) {
    const take = Math.min(r.count, left);
    if (take > 0) { rows.push({ ...r, count: take }); left -= take; }
  }
  const count = rows.reduce((n, r) => n + r.count, 0);
  return count ? { count, gp: gbBountyGp(bounty, count), rows } : null;
}

/**
 * On the GM's client: check the turn-in again and whisper the GM a card with
 * what it comes to and a Pay button, as a board's bounty does.
 *
 * @param {{shopUuid: string, bountyId: string, actorUuid: string, userId?: string|null}} request
 * @returns {Promise<boolean>}
 */
async function gbOfferTraderBounty({ shopUuid, bountyId, actorUuid, userId = null }) {
  const shop = shopUuid ? await fromUuid(shopUuid) : null;
  const actor = actorUuid ? await fromUuid(actorUuid) : null;
  const user = userId ? game.users.get(userId) : game.user;
  const tell = (level, k, data) => gbTellUser(user?.id ?? game.user.id, level, k, data);
  const bounty = shop && gbShopData(shop) ? gbShopBounty(shop, bountyId) : null;
  if (!bounty || !actor) { tell("warn", "Bounty.Gone"); return false; }
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER")) {
    console.warn(`Angel's Emporium | a bounty turn-in named ${actor.name} (${actor.uuid}), which ${userId ?? "no user"} does not own. Nothing was offered.`);
    return false;
  }
  const what = gbBountyWhat(bounty);
  const due = gbTraderBountyDue(bounty, actor);
  if (!due) { tell("warn", "Bounty.NothingWaiting", { what, shop: shop.name }); return false; }
  const payload = { shopUuid: shop.uuid, bountyId, actorUuid: actor.uuid, userId: user?.id ?? null };
  await ChatMessage.create(gbRehearsalMessage(actor, {
    speaker: { alias: shop.name },
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="grand-bazaar-report gb-bounty-card">
      <div>${gbEscapeHtml(gbCount("Bounty.Card.Offer", due.count, { actor: actor.name, what, shop: shop.name, gp: due.gp }))}</div>
      <button type="button" class="gb-pay-trader-bounty" data-gb-trader-bounty='${JSON.stringify(payload).replace(/'/g, "&apos;")}'>
        <i class="fas fa-coins"></i> ${gbEscapeHtml(gbT("Bounty.Card.Pay", { gp: due.gp }))}
      </button>
    </div>`
  }));
  if (user && user.id !== game.user.id) tell("info", "Bounty.Sent", { what, shop: shop.name });
  return true;
}

/** A player's Turn in at a trader, arriving at the responsible GM. */
async function gbOnTraderBountyRequest(data, senderId = null) {
  if (data?.kind !== GB_TRADER_BOUNTY_REQUEST) return;
  if (!gbResponsibleGM()) return;
  // For whoever really sent it: gbOfferTraderBounty checks that they own the character.
  const from = senderId;
  await gbOfferTraderBounty({
    shopUuid: String(data.shopUuid ?? ""), bountyId: String(data.bountyId ?? ""),
    actorUuid: String(data.actorUuid ?? ""), userId: from ? String(from) : null
  });
}

/**
 * Pay a trader's bounty, on the GM's press: from that trader's till, to the
 * character who brought it in. One shop's bounties at a time, and the same
 * line a kill is counted in, so a double press pays once and a kill landing
 * mid-payment waits its turn.
 *
 * @param {{shopUuid: string, bountyId: string, actorUuid: string}} payload
 * @param {string|null} [messageId]  the GM's card, which remembers it was paid
 * @returns {Promise<boolean>}
 */
async function gbPayTraderBounty(payload, messageId = null) {
  const shop = payload?.shopUuid ? await fromUuid(payload.shopUuid) : null;
  return gbOneAtATime(`bounties:${shop?.id ?? ""}`, async () => {
    const message = messageId ? game.messages?.get?.(messageId) ?? null : null;
    if (message?.getFlag?.(GB_ID, "paid")) { gbWarn("Board.Bounty.CardPaid"); return false; }
    if (message) await message.setFlag(GB_ID, "paid", true);
    let paid = false;
    try { paid = await gbPayTraderBountyNow(shop, payload); }
    finally { if (!paid && message) await message.unsetFlag(GB_ID, "paid"); }
    return paid;
  });
}

/** The payment itself, once it is this shop's turn. */
async function gbPayTraderBountyNow(shop, { bountyId, actorUuid }) {
  const actor = actorUuid ? await fromUuid(actorUuid) : null;
  const bounty = shop && gbShopData(shop) ? gbShopBounty(shop, bountyId) : null;
  if (!bounty || !actor) { gbWarn("Bounty.Gone"); return false; }
  const what = gbBountyWhat(bounty);
  const write = (next) => shop.setFlag(GB_ID, "bounties", gbShopBounties(shop).map(b => (b.id === bountyId ? next : b)));

  let count = 0;
  let gp = 0;
  let payTo = actor;
  if (bounty.proof === "part") {
    const due = gbTraderBountyDue(bounty, actor);
    if (!due) { gbWarn("Bounty.AlreadyPaid", { what }); return false; }
    ({ count, gp } = due);
    payTo = gbBountyPayee(actor, { gp, by: shop.name, what, kind: "trader" });
    if (!(await gbPayFromTill(shop, payTo, gp))) { gbWarn("Bounty.CannotCover", { shop: shop.name, gp }); return false; }
    // Each part marked as counted for this bounty, and each harvest's share kept on the bounty, as a board's does.
    await actor.updateEmbeddedDocuments("Item", due.rows.map(r => {
      const claims = { ...(foundry.utils.getProperty(actor.items.get(r.id), `flags.${GB_ID}.bountyClaims`) ?? {}) };
      claims[bountyId] = (Number(claims[bountyId]) || 0) + r.count;
      return { _id: r.id, [`flags.${GB_ID}.bountyClaims`]: claims };
    }));
    const paidCuts = { ...(bounty.paidCuts ?? {}) };
    for (const r of due.rows) if (r.cut) paidCuts[r.cut] = (Number(paidCuts[r.cut]) || 0) + r.count;
    const paid = (Number(bounty.paid) || 0) + count;
    const limit = Number(bounty.limit) || 0;
    await write({ ...bounty, paid, paidCuts, ...(limit && paid >= limit ? { closed: true } : {}) });
  } else {
    // The kills leave the pool before a coin moves, and go back if the till cannot cover them.
    const claim = gbBountyClaim(bounty);
    if (!claim) { gbWarn("Bounty.AlreadyPaid", { what }); return false; }
    ({ count, gp } = claim);
    payTo = gbBountyPayee(actor, { gp, by: shop.name, what, kind: "trader" });
    await write(claim.bounty);
    let ok = false;
    try { ok = await gbPayFromTill(shop, payTo, gp); }
    finally { if (!ok) await write(gbBountyUnclaim(claim.bounty, count)); }
    if (!ok) { gbWarn("Bounty.CannotCover", { shop: shop.name, gp }); return false; }
  }
  gbBountyPaid({ hero: actor, payTo, gp, by: shop.name, what, kind: "trader" });
  const after = gbShopBounty(shop, bountyId);
  if (after?.closed && after.board && after.posterId) { try { await gbRemoveHandPoster(after.board, after.posterId); } catch { /* the poster was already down */ } }

  // A bounty collected is word in the town that paid it, and its region (word travels).
  try { await gbWordFromBounty(actor, shop, what); } catch (err) { console.warn("Angel's Emporium | word of the bounty:", err); }

  // Told to the table: the pool was everyone's.
  await ChatMessage.create(gbRehearsalMessage(actor, {
    speaker: { alias: shop.name },
    // The poster with PAID stamped across it (IV, owner's pick A).
    content: gbPosterCardHtml({ what, paid: true, lines: [gbCount("Bounty.Card.Paid", count, { actor: actor.name, gp, what, shop: shop.name })] })
  }));
  return true;
}

// ── for other modules ────────────────────────────────────────────────────

/** A board's own bounties (posters written by hand, proved by a part) on a creature's name, as rows like a trader's. */
function gbBoardBountiesFor(name) {
  const out = [];
  if (!name) return out;
  for (const board of gbPostedBoards()) {
    for (const p of gbBoardSpec(board).hand) {
      if (p?.kind !== "bounty" || p.trader || !p.creature) continue;
      if (!gbBountyMatch(p, { part: p.part, creature: name })) continue;
      let waiting = 0;
      for (const a of game.actors ?? []) if (a.type === "character" && a.hasPlayerOwner) waiting += gbBountyProof(p, gbProofItems(a)).count;
      out.push({
        id: p.id, source: "board", board: gbBoardSpec(board).key,
        shop: { uuid: String(p.payer ?? ""), name: String(p.by || board.name), initial: gbSealInitial(p.by || board.name) },
        kind: "creature", type: "", creature: String(p.creature), perGp: Number(p.perGp) || 0, proof: "part", part: String(p.part ?? ""),
        limit: 0, slain: 0, paid: 0, waiting, waitingGp: gbBountyAmount(p, waiting), open: true, note: String(p.why ?? "")
      });
    }
  }
  return out;
}

/**
 * What GrandBazaar.api.bounties gains (version 2). Reading is for anyone:
 * forToken and forCreature answer with rows of who pays, how much, what proves
 * it and how many are waiting; a board's own bounties are in forCreature's
 * answer too, marked source "board". Writing is the GM's.
 */
function gbTraderBountyApi() {
  return {
    /** Every live bounty on the creature a token stands for, however the token is named. */
    forToken: (token) => { try { return gbBountiesForToken(token); } catch { return []; } },
    /** Every live bounty on a creature: an Actor, a name, or { name, type, uuid, source }. Boards' bounties by name too. */
    forCreature: (what) => {
      try {
        const name = typeof what === "string" ? what : what?.name ?? "";
        return [...gbBountiesForCreature(what), ...gbBoardBountiesFor(name)];
      } catch { return []; }
    },
    /** Every live trader bounty in the world. */
    all: () => { try { return gbBountyIndex().map(e => gbBountyRowOf(e.shop, e.bounty)); } catch { return []; } },
    /** Whether this module draws its coin on a token for this viewer, so no other module draws a second. */
    coinOn: (token) => gbBountyCoinOn(token),
    /** Keep a token's bounty from a player: fn(tokenDocument, user) answers true to hide it. user is null when asked for all players. */
    veil: (fn) => { if (typeof fn === "function" && !GB_BOUNTY_VEILS.includes(fn)) { GB_BOUNTY_VEILS.push(fn); gbBountiesChangedSoon(); } },
    /** Draw every coin again, when what a veil answers has changed. */
    redraw: () => gbBountiesChangedSoon(),
    /** Post a bounty at a shop: { target: {kind: "creature", name, uuid} | {kind: "type", type}, perGp, limit, proof, part, note, board }. GM only. */
    postAt: async (shop, input) => { const made = await gbPostTraderBounty(shop, input); return made?.error ? { error: made.error } : { id: made.bounty.id }; },
    /** Take one down. GM only. */
    takeDown: (shop, id) => gbTakeDownTraderBounty(shop, id),
    /** Open the form for a shop, or the bounty window for a shop or a token. */
    openForm: (shop, opts = {}) => (game.user?.isGM ? new GBBountyForm({ shop, ...opts }).render(true) : null),
    open: ({ shop = null, token = null } = {}) => new GBBountyWindow({ shop, tokenUuid: (token?.document ?? token)?.uuid ?? null }).render(true)
  };
}

// ── a shop's own bounty, drafted from Bestiary's news (idea 3, look A) ────

/**
 * When Bestiary records a meeting, an escape or a fall ("bestiary.met", from a Bestiary new enough to call it), the shops of the town
 * the scene is near draft a bounty on that creature, priced by how dangerous it is (bounties.js gbShopBountyPrice). The
 * GM gets the draft as a whispered chat card: the poster marked Draft, the reasons under it, and Post it, Change, Not
 * this one. Set to post by themselves, shops post it at once, a nuisance aside. One draft per kind per town at a time; a
 * later meeting changes the draft waiting rather than making a second. With no Bestiary, or an older one, the hook never
 * fires and none of this runs.
 */

/** The socket kind Bestiary's news travels as, from a GM who is not the one writing here. */
const GB_SHOP_BOUNTY_MET = "shopBountyMet";

/** Off, ask (the default) or self. */
function gbShopBountyMode() {
  const mode = gbSetting("shopBounties", "ask");
  return ["off", "ask", "self"].includes(mode) ? mode : "ask";
}

/** The town each shop token standing on a scene says it is in, blanks included. */
function gbShopBountySceneTowns(scene) {
  const out = [];
  for (const t of scene?.tokens ?? []) {
    const actor = t?.actor ?? (t?.actorId ? game.actors?.get?.(t.actorId) : null);
    // Its town as the market and the boards read it (idea 4): settlement, else folder.
    if (actor && gbShopData(actor)) out.push(gbShopTown(actor));
  }
  return out;
}

/** The town a scene is near: the GM's own word on the scene, else a guess from its shops. Null when neither says. */
function gbShopBountyTownOf(scene) {
  if (!scene) return null;
  return gbShopBountyTown(foundry.utils.getProperty(scene, `flags.${GB_ID}.town`), gbShopBountySceneTowns(scene));
}

/** The party's level: the players' characters, averaged. 1 when there are none. */
function gbShopBountyPartyLevel() {
  const levels = [];
  for (const a of game.actors ?? []) {
    if (a?.type !== "character" || !a.hasPlayerOwner) continue;
    const level = Number(a.system?.details?.level);
    if (level > 0) levels.push(level);
  }
  return levels.length ? Math.round(levels.reduce((x, y) => x + y, 0) / levels.length) : 1;
}

/**
 * The creature Bestiary's news is about: its sheet where one can be found (the news's own, the draft's, else a world
 * sheet of the name), what gbBountyNames reads of it, its challenge and kind. The news may carry cr and type itself.
 */
function gbShopBountyCreature(news, draft = null) {
  const find = (uuid) => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
  let actor = find(news?.actorUuid) ?? (news?.actorId ? game.actors?.get?.(news.actorId) ?? null : null) ?? find(draft?.creature?.uuid);
  if (!(actor?.system)) actor = gbBountyCreatureByName(news?.name || draft?.creature?.name) ?? null;
  const token = actor?.token ?? null;
  const base = token?.baseActor ?? (token?.actorId ? game.actors?.get?.(token.actorId) : null) ?? actor;
  const facts = actor ? gbBountyFacts(actor, token) : { npc: true, name: String(news?.name || draft?.creature?.name || "") };
  const crOf = [news?.cr, actor?.system?.details?.cr, draft?.creature?.cr].find(v => v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v)));
  const type = String(news?.type || facts.type || draft?.creature?.type || "").toLowerCase();
  return {
    actor, facts: { ...facts, type: facts.type || type }, cr: crOf === undefined ? null : Number(crOf), type,
    name: String(base?.name || news?.name || draft?.creature?.name || ""), uuid: String(base?.uuid || draft?.creature?.uuid || ""),
    img: news?.img ?? draft?.creature?.img ?? null
  };
}

/** A town's shops as gbShopBountyShops reads them: theme, till in gold, want list. */
function gbShopBountyTownShops(town) {
  return gbShopsByTown().filter(s => s.town === town).map(s => {
    let actor = null;
    try { actor = fromUuidSync(s.uuid); } catch { actor = null; }
    return { uuid: s.uuid, name: s.name, theme: String(gbShopData(actor)?.theme ?? ""), till: gbCoinsToGp(gbPurseOf(actor)), wants: s.wants };
  });
}

/** Whether a live bounty in the town already names the creature: a trader's, or a board's own. */
function gbShopBountyCovered(town, facts, name) {
  const inTown = (shop) => gbShopTown(shop) === town;
  if (gbBountyIndex().some(e => inTown(e.shop) && gbBountyNames(e.bounty, facts))) return true;
  return gbBoardBountiesFor(name).some(r => r.board === town);
}

/** Every shop's draft the chat holds, with its card's id. */
function gbShopBountyDrafts() {
  const out = [];
  for (const m of game.messages ?? []) {
    const d = m?.getFlag?.(GB_ID, "shopBounty");
    if (d) out.push({ ...d, messageId: m.id });
  }
  return out;
}

/**
 * The draft as the card keeps it: who would post, the price and how many, the danger, and the tallies behind them.
 * Null when no shop in the town can pay for even one head.
 */
function gbShopBountyDraftOf(news, town, c, open = null) {
  const level = gbShopBountyPartyLevel();
  const parts = (GB_HARVEST_BY_TYPE[c.type] ?? []).map(p => p.part);
  const fell = Number(news?.fell) || 0;
  const away = Number(news?.escaped) || 0;
  for (const pick of gbShopBountyShops(gbShopBountyTownShops(town.town), { type: c.type, cr: c.cr, parts })) {
    const price = gbShopBountyPrice({ cr: c.cr, perPoint: gbSetting("shopBountyGp", 10), fell, level, away, till: pick.shop.till });
    if (!price) continue;
    const now = game.time?.worldTime ?? 0;
    return {
      state: "open", town: town.town, how: town.how, key: String(news.key), sceneId: String(news.sceneId ?? ""),
      place: String(news.sceneName || open?.place || ""), shopUuid: pick.shop.uuid, shopName: pick.shop.name, why: pick.why, part: pick.part ?? "",
      creature: { name: c.name, uuid: c.uuid, cr: c.cr, type: c.type, img: c.img },
      perGp: price.perGp, wanted: price.wanted, base: price.base, raised: price.raised, lowered: price.lowered, capped: price.capped,
      till: pick.shop.till, level, danger: gbShopBountyDanger({ cr: c.cr, level, fell }),
      met: Number(news?.met) || 1, slain: Number(news?.slain) || 0, away, fell, fellNames: [...(news?.fellNames ?? [])].map(String),
      at: open?.at ?? now, lapse: now + Math.max(1, Number(gbSetting("shopBountyDays", 14)) || 14) * gbSecondsPerDay(),
      // The town's board, put up for it when the town has none yet (2026-11-27).
      board: town.town, newBoard: !gbNoticeBoardOf(town.town)
    };
  }
  return null;
}

/** The form's fields for a draft, as gbPostTraderBounty takes them, with where it came from and when it comes down. */
function gbShopBountyInput(d) {
  const now = game.time?.worldTime ?? 0;
  return {
    target: { kind: "creature", name: d.creature?.name, uuid: d.creature?.uuid }, perGp: d.perGp, limit: d.wanted, proof: "kill", note: "",
    // Always on its town's board: Post it puts the board up when the town has none (2026-11-27).
    board: String(d.town ?? ""),
    auto: { from: "bestiary", key: d.key, sceneId: d.sceneId, town: d.town, at: now,
      lapse: now + Math.max(1, Number(gbSetting("shopBountyDays", 14)) || 14) * gbSecondsPerDay(), img: d.creature?.img ?? "" },
    danger: d.danger, seen: { place: d.place, at: d.at, away: d.away }
  };
}

/** A sentence with one name in bold, said in this world's words: the name escaped, the rest escaped. */
function gbShopBountyBold(key, data, bold) {
  const mark = "\u0001";
  return gbEscapeHtml(gbT(key, { ...data, [bold]: mark })).replace(mark, `<b>${gbEscapeHtml(data[bold])}</b>`);
}

/** The reasons pencilled under the draft, the GM's alone: how many were met, the price, the till, why that shop, the town. */
function gbShopBountyWhy(d) {
  const lines = [];
  lines.push(`${gbCount("ShopBounty.Why.Met", d.met, { place: d.place })} ${gbT("ShopBounty.Why.Tally", { slain: d.slain, away: d.away })}`);
  const who = d.fellNames?.length ? d.fellNames.join(", ") : gbT("ShopBounty.Why.Someone");
  const crText = typeof gbCrText === "function" ? gbCrText(d.creature?.cr) : String(d.creature?.cr ?? 0);
  lines.push(gbT("ShopBounty.Why.Base", { cr: crText, gp: d.base })
    + (d.raised ? ` ${gbT("ShopBounty.Why.Raised", { who })}` : d.lowered ? ` ${gbT("ShopBounty.Why.Lowered", { level: d.level })}` : ""));
  lines.push(gbCount("ShopBounty.Why.Till", d.wanted, { shop: d.shopName, till: Math.floor(Number(d.till) || 0), gp: d.perGp * d.wanted })
    + (d.capped ? ` ${gbT("ShopBounty.Why.Fewer", { away: d.away })}` : ""));
  if (d.why === "wants") lines.push(gbT("ShopBounty.Why.Wants", { shop: d.shopName, part: String(d.part).toLowerCase() }));
  else if (d.why === "temple") lines.push(gbT("ShopBounty.Why.Temple", { shop: d.shopName }));
  else if (d.why === "smith") lines.push(gbT("ShopBounty.Why.Smith", { shop: d.shopName }));
  else lines.push(gbT("ShopBounty.Why.Rich", { shop: d.shopName, town: d.town }));
  lines.push(d.how === "set" ? gbT("ShopBounty.Why.TownSet", { town: d.town }) : gbT("ShopBounty.Why.TownGuess", { town: d.town }));
  return lines;
}

/** When a posted bounty comes down with nobody hunting it, as a day of this world's calendar or a count of days. */
function gbShopBountyLapseText(d) {
  const day = gbWorldDay(d.lapse);
  if (day) return gbT("ShopBounty.Card.Lapse", { date: day });
  const days = Math.max(1, Math.round(((Number(d.lapse) || 0) - (game.time?.worldTime ?? 0)) / gbSecondsPerDay()));
  return gbCount("ShopBounty.Card.LapseIn", days);
}

/** The danger word for a poster or a card. */
function gbShopBountyDangerWord(danger) {
  return danger === "deadly" ? gbT("ShopBounty.Danger.Deadly") : danger === "nuisance" ? gbT("ShopBounty.Danger.Nuisance") : gbT("ShopBounty.Danger.Danger");
}

/**
 * The GM's card (look A): the poster itself, small, marked Draft; who would post it and where; the reasons; Post it
 * (the one that acts), Change and Not this one; and when it comes down. Once decided, the stamp and the last line say so.
 */
function gbShopBountyCardHtml(d) {
  const e = gbEscapeHtml;
  const open = d.state === "open";
  const stamp = open ? gbT("ShopBounty.Card.Draft") : d.state === "not" ? gbT("ShopBounty.Card.NotStamp") : gbT("ShopBounty.Card.PostedStamp");
  const pay = gbT(gbBountyLine({ perGp: d.perGp, limit: d.wanted, proof: "kill" }).pays);
  // Whether the board is there yet is read as the card is written, so an older draft says it too.
  const fresh = open && d.town && !gbNoticeBoardOf(d.town);
  const lead = gbShopBountyBold(fresh ? "ShopBounty.Card.LeadNewBoard" : "ShopBounty.Card.LeadBoard", { shop: d.shopName, town: d.town }, "shop");
  let foot = gbShopBountyLapseText(d);
  if (d.state === "posted") foot = `${gbT("ShopBounty.Card.Posted", { shop: d.shopName })} ${foot}`;
  else if (d.state === "self") foot = `${gbT("ShopBounty.Card.PostedSelf", { shop: d.shopName })} ${foot}`;
  else if (d.state === "not") foot = gbT("ShopBounty.Card.NotDone", { what: d.creature?.name ?? "", town: d.town });
  const button = (act, word, main = false) =>
    `<button type="button" class="gb-shop-bounty-btn${main ? " gb-act" : ""}" data-gb-shop-bounty="${act}">${e(word)}</button>`;
  return `<div class="grand-bazaar-report gb-shop-bounty-card is-${e(d.state)}">`
    + `<div class="gb-sb-poster"><span class="gb-sb-stamp">${e(stamp)}</span>`
    + `<div class="gb-sb-w">${e(gbT("Poster.Wanted"))}</div>`
    + `<div class="gb-sb-name">${e(d.creature?.name ?? "")}</div>`
    + `<div class="gb-sb-pay">${e(pay)}</div>`
    + `<div class="gb-sb-danger">${e(gbShopBountyDangerWord(d.danger))}</div></div>`
    + `<p class="gb-sb-lead">${lead}</p>`
    + `<ul class="gb-sb-why">${gbShopBountyWhy(d).map(l => `<li>${e(l)}</li>`).join("")}</ul>`
    + (open ? `<div class="gb-sb-btns">${button("post", gbT("ShopBounty.Card.Post"), true)}${button("change", gbT("ShopBounty.Card.Change"))}${button("not", gbT("ShopBounty.Card.Not"))}</div>` : "")
    + `<div class="gb-sb-foot">${e(foot)}</div>`
    + `</div>`;
}

/** The card, written again with the draft as it now stands. */
async function gbShopBountyWrite(message, d) {
  if (!message) return null;
  return message.update({ content: gbShopBountyCardHtml(d), [`flags.${GB_ID}.shopBounty`]: d });
}

/** A new card, to the GMs only. */
async function gbShopBountyCard(d) {
  return ChatMessage.create({
    speaker: { alias: GB_TITLE },
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    content: gbShopBountyCardHtml(d),
    flags: { [GB_ID]: { shopBounty: d } }
  });
}

/** Post a draft at its shop, pinned to the town's board (put up now if the town has none), with a line in Around the market. */
async function gbShopBountyPostDraft(d) {
  let shop = null;
  try { shop = d?.shopUuid ? fromUuidSync(d.shopUuid) : null; } catch { shop = null; }
  if (!shop) return { error: gbT("Bounty.NotAShop") };
  const made = await gbPostTraderBounty(shop, gbShopBountyInput(d));
  if (made?.error) return made;
  const board = gbNoticeBoardOf(d.town);
  if (board) {
    try {
      await board.setFlag(GB_ID, "news", gbBoardNewsAdd(gbBoardSpec(board).news, { text: gbT("ShopBounty.News", { what: d.creature?.name ?? "", shop: shop.name }), at: game.time?.worldTime ?? 0 }));
      gbQueueBoard(d.town);
    } catch (err) { console.warn("Angel's Emporium | the board's news failed:", err); }
  }
  return made;
}

/** Post a draft now and mark its card: "posted" by the GM's press, "self" when the shop posted it by itself. */
async function gbShopBountyPostNow(message, d, state) {
  const made = await gbShopBountyPostDraft(d);
  if (made?.error) { ui.notifications?.warn?.(made.error); return made; }
  const next = { ...d, state, bountyId: made.bounty.id };
  if (message) await gbShopBountyWrite(message, next); else await gbShopBountyCard(next);
  if (state === "posted") gbInfo("ShopBounty.Done", { shop: d.shopName, what: d.creature?.name ?? "" });
  return { posted: next };
}

/**
 * Bestiary's news, on the GM's client that writes: a draft, a draft changed, a bounty posted, or nothing, with why.
 *
 * @param {object} news  the "bestiary.met" payload: key, name, sceneId, sceneName, actorUuid, met, slain, escaped, fell...
 * @returns {Promise<object>}
 */
async function gbShopBountyConsider(news) {
  const mode = gbShopBountyMode();
  if (mode === "off" || !news?.key) return { skip: "off" };
  // A mystery, a hidden page or one nobody saw: never by name on a board the players read.
  if (news.veiled || news.hidden || news.mystery || news.unmet) return { skip: "veiled" };
  const town = gbShopBountyTownOf(game.scenes?.get?.(news.sceneId) ?? null);
  if (!town) return { skip: "town" };
  const open = gbShopBountyOpenDraft(gbShopBountyDrafts(), town.town, String(news.key));
  const c = gbShopBountyCreature(news, open);
  if (c.cr === null || !c.name) return { skip: "unknown" };
  const f = c.facts;
  if (!f.npc || f.playerOwned || f.shop || f.friendly) return { skip: "friendly" };
  if (!open) {
    if (gbShopBountyCovered(town.town, f, c.name)) return { skip: "covered" };
    const not = gbSetting("shopBountyNot", {}) ?? {};
    const now = game.time?.worldTime ?? 0;
    if (gbShopBountyNotHeld(not, town.town, String(news.key), now, gbSecondsPerDay())) return { skip: "not" };
    // Met again long after Not this one: forgotten, and drafted anew.
    if (not?.[town.town]?.[news.key] !== undefined) await game.settings.set(GB_ID, "shopBountyNot", gbShopBountyNotSet(not, town.town, String(news.key), null));
  }
  const d = gbShopBountyDraftOf(news, town, c, open);
  if (!d) return { skip: "till" };
  const message = open ? game.messages?.get?.(open.messageId) ?? null : null;
  // Posting by themselves: never a nuisance, which waits for the GM's word.
  if (mode === "self" && d.danger !== "nuisance") return gbShopBountyPostNow(message, d, "self");
  if (message) { await gbShopBountyWrite(message, d); return { updated: d }; }
  await gbShopBountyCard(d);
  return { drafted: d };
}

/** Bestiary's news arrives: acted on by the GM who writes; another GM hands it over. */
async function gbShopBountyOnMet(news) {
  if (!news?.key || !game.user?.isGM || gbShopBountyMode() === "off") return null;
  if (!gbResponsibleGM()) {
    try { game.socket?.emit?.(GB_SOCKET, { kind: GB_SHOP_BOUNTY_MET, news }); } catch (err) { console.warn("Angel's Emporium | handing Bestiary's news on failed:", err); }
    return null;
  }
  return gbOneAtATime("shopBounty", () => gbShopBountyConsider(news));
}

/** Bestiary's news handed over by another GM. */
function gbOnShopBountyMet(data, senderId = null) {
  if (data?.kind !== GB_SHOP_BOUNTY_MET || !gbResponsibleGM()) return;
  if (!game.users?.get?.(String(senderId ?? ""))?.isGM) return;
  gbShopBountyOnMet(data.news).catch(err => console.warn("Angel's Emporium | a shop's bounty failed:", err));
}

/** A press on the GM's card: Post it, Change or Not this one. */
async function gbShopBountyPress(action, messageId) {
  if (!game.user?.isGM) return false;
  return gbOneAtATime(`shopBounty:${messageId}`, async () => {
    const message = game.messages?.get?.(messageId) ?? null;
    const d = message?.getFlag?.(GB_ID, "shopBounty");
    if (!d) return false;
    if (d.state !== "open") { gbWarn("ShopBounty.Card.Gone"); return false; }
    if (action === "post") return !(await gbShopBountyPostNow(message, d, "posted"))?.error;
    if (action === "not") {
      await game.settings.set(GB_ID, "shopBountyNot", gbShopBountyNotSet(gbSetting("shopBountyNot", {}) ?? {}, d.town, d.key, game.time?.worldTime ?? 0));
      await gbShopBountyWrite(message, { ...d, state: "not" });
      return true;
    }
    if (action === "change") {
      let shop = null;
      try { shop = fromUuidSync(d.shopUuid); } catch { shop = null; }
      if (!shop) { gbWarn("Bounty.Gone"); return false; }
      const input = gbShopBountyInput(d);
      new GBBountyForm({
        shop, draft: { ...input, board: input.board || d.board },
        onPosted: async (bounty) => {
          const now = game.messages?.get?.(messageId);
          const still = now?.getFlag?.(GB_ID, "shopBounty");
          if (still?.state === "open") await gbShopBountyWrite(now, { ...still, state: "posted", bountyId: bounty.id, perGp: bounty.perGp, wanted: bounty.limit || still.wanted });
        }
      }).render(true);
      return true;
    }
    return false;
  });
}

/** Shops' own bounties that ran their time with nobody hunting them come down. On the GM's client that writes. */
async function gbShopBountySweep(now = game.time?.worldTime ?? 0) {
  if (!gbResponsibleGM()) return 0;
  let down = 0;
  for (const { shop, bounty } of [...gbBountyIndex()]) {
    if (!gbShopBountyLapsed(bounty, now)) continue;
    if (await gbTakeDownTraderBounty(shop, bounty.id)) down++;
  }
  return down;
}

/** "Near which town" on a scene's settings: blank, the town is guessed from the shops on it. GM only. */
function gbShopBountySceneField(app, html) {
  if (!game.user?.isGM || gbShopBountyMode() === "off") return;
  const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element;
  const scene = app?.document ?? app?.object ?? null;
  if (!root || !scene || root.querySelector(".gb-scene-town")) return;
  const tab = root.querySelector('.tab[data-tab="basics"]') ?? root.querySelector("form .tab") ?? root.querySelector("form");
  if (!tab) return;
  const set = String(foundry.utils.getProperty(scene, `flags.${GB_ID}.town`) ?? "");
  const guess = gbShopBountyTown("", gbShopBountySceneTowns(scene));
  const towns = [...new Set(gbShopsByTown().map(s => s.town).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const listId = `gb-towns-${scene.id}`;
  const e = gbEscapeHtml;
  const group = document.createElement("div");
  group.className = "form-group gb-scene-town";
  group.innerHTML = `<label>${e(gbT("ShopBounty.Scene.Label"))}</label>`
    + `<div class="form-fields"><input type="text" name="flags.${GB_ID}.town" value="${e(set)}" list="${e(listId)}" placeholder="${e(guess ? gbT("ShopBounty.Scene.Guess", { town: guess.town }) : gbT("ShopBounty.Scene.None"))}"></div>`
    + `<datalist id="${e(listId)}">${towns.map(t => `<option value="${e(t)}"></option>`).join("")}</datalist>`
    + `<p class="hint">${e(gbT("ShopBounty.Scene.Hint"))}</p>`;
  tab.append(group);
}

/** The wiring of shops' own bounties: Bestiary's hook, the card's buttons, the sweep, the scene's town. */
function gbRegisterShopBountyHooks() {
  // What "Not this one" remembers, per town: { town: { pageKey: worldTime } }.
  game.settings.register(GB_ID, "shopBountyNot", { scope: "world", config: false, type: Object, default: {} });
  game.socket?.on?.(GB_SOCKET, gbOnShopBountyMet);
  Hooks.on("bestiary.met", (news) => { gbShopBountyOnMet(news).catch(err => console.warn("Angel's Emporium | a shop's bounty failed:", err)); });
  gbOnGMHook("updateWorldTime", (now) => { gbShopBountySweep(now).catch(err => console.warn("Angel's Emporium | taking a lapsed bounty down failed:", err)); });
  Hooks.on("renderSceneConfig", (app, html) => { try { gbShopBountySceneField(app, html); } catch (err) { console.warn("Angel's Emporium | the scene's town field failed:", err); } });
  document.addEventListener("click", (event) => {
    const button = event.target?.closest?.(".gb-shop-bounty-btn");
    if (!button) return;
    event.preventDefault();
    const messageId = button.closest("[data-message-id]")?.dataset?.messageId ?? null;
    if (!game.user?.isGM || !messageId) return;
    button.disabled = true;
    gbShopBountyPress(button.dataset.gbShopBounty, messageId)
      .catch(err => console.error("Angel's Emporium | the draft's button failed:", err))
      .finally(() => { if (button.isConnected) button.disabled = false; });
  });
}

// ── wiring ───────────────────────────────────────────────────────────────

/** What a shop's sheet card and its window offer the GM: post a bounty, and its bounties once it has one. */
function gbBountySheetActions(shop) {
  if (!game.user?.isGM || !shop || !gbShopData(shop)) return [];
  const rows = [{
    key: "postbounty", label: "GRAND-BAZAAR.Bounty.Action.Post", icon: "fas fa-scroll", group: "shop",
    hint: "GRAND-BAZAAR.Bounty.Action.PostHint", onClick: () => new GBBountyForm({ shop }).render(true)
  }];
  if (gbShopBounties(shop).some(gbBountyLive)) {
    rows.push({
      key: "bounties", label: "GRAND-BAZAAR.Bounty.Action.List", icon: "fas fa-list-check", group: "shop",
      hint: "GRAND-BAZAAR.Bounty.Action.ListHint", onClick: () => new GBBountyWindow({ shop }).render(true)
    });
  }
  return rows;
}

function gbRegisterBountyHooks() {
  // Shops post their own bounties on what Bestiary records near their town (2026-11-27).
  gbRegisterShopBountyHooks();
  gbAddSheetActions(({ kind, doc, app }) => {
    if (kind === "actor") return gbBountySheetActions(doc);
    if (kind === "merchant") return gbBountySheetActions(gbMerchantOfWindow(app));
    return [];
  });

  // A shop's bounties changed (posted, a kill counted, paid): everything that shows them reads again.
  Hooks.on("updateActor", (actor, changes, options) => {
    if (foundry.utils.hasProperty(changes ?? {}, `flags.${GB_ID}.bounties`) || foundry.utils.hasProperty(changes ?? {}, `flags.${GB_ID}.-=bounties`)) gbForgetBounties();
    else if (actor?.type === "npc" && (foundry.utils.hasProperty(changes ?? {}, "system.attributes.hp") || foundry.utils.hasProperty(changes ?? {}, `flags.${GB_ID}`)
      || foundry.utils.hasProperty(changes ?? {}, "system.details.type"))) gbBountiesChangedSoon();
    // The death itself, marked by gbMarkDown on whichever client wrote it.
    if (options?.grandBazaarDown && gbResponsibleGM()) {
      gbBountyKill(actor).catch(err => console.warn("Angel's Emporium | counting a bounty's kill failed:", err));
    }
  });
  for (const hook of ["createActor", "deleteActor"]) Hooks.on(hook, (actor) => { if (actor?.flags?.[GB_ID]?.bounties) gbForgetBounties(); });
  Hooks.on("createActiveEffect", (effect) => { try { gbBountyOnEffect(effect); } catch (err) { console.warn("Angel's Emporium | a bounty's dead mark failed:", err); } });
  Hooks.on("updateActiveEffect", (effect) => { try { gbBountyOnEffect(effect); } catch (err) { console.warn("Angel's Emporium | a bounty's dead mark failed:", err); } });
  Hooks.on("deleteActiveEffect", (effect) => { if (effect?.parent?.type === "npc" && effect?.statuses?.has?.("dead")) gbBountiesChangedSoon(); });

  // The coin and seal: as each token draws, and when it is hidden, shown or changes sides.
  Hooks.on("refreshToken", (token) => gbDressBountyToken(token));
  Hooks.on("canvasReady", () => { GB_BOUNTY_EPOCH++; gbDressBountyTokens(); });
  Hooks.on("updateToken", (doc, changes) => { if ("hidden" in (changes ?? {}) || "disposition" in (changes ?? {}) || "actorId" in (changes ?? {})) gbBountiesChangedSoon(); });

  Hooks.on("renderTokenHUD", (hud, html) => {
    try { gbBountyHudButton(hud, html); } catch (err) { console.error("Angel's Emporium | the bounty button failed:", err); }
  });
  Hooks.on("item-piles-openInterface", (app) => {
    try { gbDressBountyStripSoon(app); } catch (err) { console.warn("Angel's Emporium | the bounty strip failed:", err); }
  });
  // Every draw of the window, as the sign: opened again while open, Item Piles never says it is opening.
  Hooks.on("renderMerchantApp", (app) => {
    try { gbDressBountyStripSoon(app); } catch (err) { console.warn("Angel's Emporium | the bounty strip failed:", err); }
  });

  // A paid card has no Pay button, for a second GM or after a reload.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!message?.getFlag?.(GB_ID, "paid")) return;
    for (const b of html?.querySelectorAll?.(".gb-pay-trader-bounty") ?? []) b.remove();
  });

  // Pay, on the GM's whispered card.
  document.addEventListener("click", async (event) => {
    const button = event.target?.closest?.(".gb-pay-trader-bounty");
    if (!button) return;
    event.preventDefault();
    if (!game.user?.isGM) return;
    const messageId = button.closest("[data-message-id]")?.dataset?.messageId ?? null;
    button.disabled = true;
    try {
      if (await gbPayTraderBounty(JSON.parse(button.dataset.gbTraderBounty), messageId)) button.remove();
      else button.disabled = false;
    } catch (err) {
      button.disabled = false;
      console.error("Angel's Emporium | paying the bounty failed:", err);
    }
  });
}

Object.assign(globalThis, { GBBountyForm, GBBountyWindow, GB_TRADER_BOUNTY_REQUEST, GB_SHOP_BOUNTY_MET });

(globalThis.GB_RAN ??= new Set()).add("scripts/bounties-ui.js");
