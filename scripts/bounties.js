/**
 * grand-bazaar | bounties.js
 *
 * Trader bounties: a bounty a shop posts and pays. It names one creature (by
 * its base stat block, so a renamed token still counts) or a whole kind (every
 * undead), a price for each, how many it wants and what proves one: the kill
 * itself, or a part cut from the body as a notice board's bounty asks.
 *
 * The bounty belongs to the trader. Kills are counted as they happen, once a
 * creature, into one pool for the whole party; any character turns the pool in
 * at that trader and is paid from its till. A kill moved from "waiting" to
 * "paid" can never be paid again, because the pool is two counts on the bounty
 * itself: how many were slain and how many of those were paid for.
 *
 * Pure. No Foundry globals: the world's side is bounties-ui.js.
 */

/** How many creatures a bounty remembers it counted: enough for any hunt, and a flag that never grows without end. */
const GB_BOUNTY_COUNTED_KEEP = 400;

/** What can prove a bounty. */
const GB_BOUNTY_PROOFS = Object.freeze(["kill", "part"]);

/**
 * A trader's bounty, as the form sent it, made safe to keep.
 *
 * @param {object} input
 * @param {string} id
 * @returns {{bounty: object}|{error: string}}  error is a lang key
 */
function gbTraderBounty(input, id) {
  const text = (v, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const kind = input?.target?.kind === "type" ? "type" : "creature";
  const target = kind === "type"
    ? { kind, type: text(input?.target?.type, 40).toLowerCase() }
    : { kind, name: text(input?.target?.name, 80), uuid: text(input?.target?.uuid, 120), source: text(input?.target?.source, 160) };
  if (kind === "type" && !target.type) return { error: "Bounty.Need.Kind" };
  if (kind === "creature" && !target.name) return { error: "Bounty.Need.Creature" };
  const perGp = Math.round((Number(input?.perGp) || 0) * 100) / 100;
  if (!(perGp > 0)) return { error: "Bounty.Need.Price" };
  const proof = input?.proof === "part" ? "part" : "kill";
  const part = proof === "part" ? text(input?.part, 40) : "";
  if (proof === "part" && !part) return { error: "Bounty.Need.Part" };
  // A part says which creature it was cut from, never which kind: a whole kind is proved by the kill.
  if (proof === "part" && kind === "type") return { error: "Bounty.Need.KillForKind" };
  const limit = Math.max(0, Math.floor(Number(input?.limit) || 0));
  const slain = Math.max(0, Math.floor(Number(input?.slain) || 0));
  return {
    bounty: {
      id: String(id), target, perGp, limit, proof, part, note: text(input?.note, 160),
      slain: limit ? Math.min(slain, limit) : slain,
      paid: Math.min(slain, Math.max(0, Math.floor(Number(input?.paid) || 0))),
      counted: Array.isArray(input?.counted) ? input.counted.map(String).slice(-GB_BOUNTY_COUNTED_KEEP) : [],
      at: Number(input?.at) || 0,
      ...(input?.board ? { board: text(input.board, 80), posterId: text(input?.posterId, 40) } : {}),
      // A bounty a shop drafted by itself from Bestiary's news (gbShopBountyFigure): where from, and when it comes down.
      ...gbShopBountyKept(input, text),
      // What a part bounty has paid of each harvest, as a board's bounty keeps it (gbBountyProof).
      ...(input?.paidCuts && typeof input.paidCuts === "object" ? { paidCuts: { ...input.paidCuts } } : {})
    }
  };
}

/**
 * Does this bounty name this creature? Only a creature that is nobody's own:
 * never a player's character or companion, a shop or a pile. One creature is
 * matched by its base stat block: the same sheet, the same compendium entry, or
 * a sheet of the same name (a second import of Dire Wolf is a dire wolf). A
 * kind is matched by creature type, and leaves out anything standing friendly
 * to the party, so "every humanoid" is not every villager.
 *
 * @param {{target: object}} bounty
 * @param {{npc?: boolean, playerOwned?: boolean, shop?: boolean, uuid?: string, source?: string, name?: string,
 *   type?: string, friendly?: boolean}} facts
 * @returns {boolean}
 */
function gbBountyNames(bounty, facts) {
  const t = bounty?.target;
  if (!t || !facts?.npc || facts.playerOwned || facts.shop) return false;
  if (t.kind === "type") return !!t.type && String(facts.type ?? "").toLowerCase() === t.type && !facts.friendly;
  if (t.uuid && facts.uuid && t.uuid === facts.uuid) return true;
  if (t.source && facts.source && t.source === facts.source) return true;
  const want = gbNormalizeName(t.name);
  return !!want && want === gbNormalizeName(facts.name ?? "");
}

/** Whether a bounty still takes kills: not taken down, and not yet as many as it wanted. */
function gbBountyOpen(bounty) {
  if (!bounty || bounty.closed) return false;
  const limit = Number(bounty.limit) || 0;
  return !limit || (Number(bounty.slain) || 0) < limit;
}

/** Kills counted and not yet paid for: what the party can turn in. */
function gbBountyWaiting(bounty) {
  return Math.max(0, (Number(bounty?.slain) || 0) - (Number(bounty?.paid) || 0));
}

/** Whether a bounty is still worth showing: open, or with kills waiting to be paid. */
function gbBountyLive(bounty) {
  return !!bounty && !bounty.closed && (gbBountyOpen(bounty) || (bounty.proof !== "part" && gbBountyWaiting(bounty) > 0));
}

/** What so many kills come to, to the copper. */
function gbBountyGp(bounty, count) {
  return Math.round((Number(bounty?.perGp) || 0) * (Number(count) || 0) * 100) / 100;
}

/**
 * Count a kill against a bounty: once a creature, never one the GM marked "not
 * this one", and never past how many the bounty wanted. The creature's key is
 * its token on its scene, or its own sheet when it is a linked one of a kind.
 *
 * @param {object} bounty
 * @param {{key: string, excluded?: boolean}} kill
 * @returns {{counted: true, bounty: object}|{counted: false, why: "excluded"|"closed"|"already"}}
 */
function gbBountyCountKill(bounty, kill) {
  const key = String(kill?.key ?? "");
  if (!key || kill?.excluded) return { counted: false, why: "excluded" };
  if (!gbBountyOpen(bounty)) return { counted: false, why: "closed" };
  const counted = Array.isArray(bounty.counted) ? bounty.counted : [];
  if (counted.includes(key)) return { counted: false, why: "already" };
  return {
    counted: true,
    bounty: { ...bounty, slain: (Number(bounty.slain) || 0) + 1, counted: [...counted, key].slice(-GB_BOUNTY_COUNTED_KEEP) }
  };
}

/**
 * A creature has died: every bounty in a shop's list that names it counts it.
 *
 * @param {object[]} bounties  a shop's
 * @param {object} facts       the creature, as gbBountyNames reads it
 * @param {{key: string, excluded?: boolean}} kill
 * @returns {{bounties: object[], hits: object[]}}  hits are the bounties as they stand after counting
 */
function gbBountiesCountKill(bounties, facts, kill) {
  const hits = [];
  const next = (bounties ?? []).map(b => {
    if (!gbBountyNames(b, facts)) return b;
    const r = gbBountyCountKill(b, kill);
    if (!r.counted) return b;
    hits.push(r.bounty);
    return r.bounty;
  });
  return { bounties: next, hits };
}

/**
 * Take the party's waiting kills to be paid: all of them, moved to paid before
 * any coin moves, so a second press finds nothing waiting. Null when there is
 * nothing to pay. A bounty that has been paid for all it wanted is closed.
 *
 * @param {object} bounty
 * @returns {{bounty: object, count: number, gp: number}|null}
 */
function gbBountyClaim(bounty) {
  const count = gbBountyWaiting(bounty);
  if (!bounty || bounty.closed || bounty.proof === "part" || !count) return null;
  const paid = (Number(bounty.paid) || 0) + count;
  const limit = Number(bounty.limit) || 0;
  return { bounty: { ...bounty, paid, ...(limit && paid >= limit ? { closed: true } : {}) }, count, gp: gbBountyGp(bounty, count) };
}

/** A claim the till could not cover, put back: the kills wait again. */
function gbBountyUnclaim(bounty, count) {
  const paid = Math.max(0, (Number(bounty?.paid) || 0) - (Number(count) || 0));
  const { closed, ...rest } = bounty ?? {};
  return { ...rest, paid };
}

/**
 * The count set by the GM's hand: never under what was already paid for, never
 * over how many the bounty wanted. A count taken down lets a creature be
 * counted again only if the GM also clears its mark, so the marks stay.
 *
 * @param {object} bounty
 * @param {number} slain
 * @returns {object}
 */
function gbBountyCorrect(bounty, slain) {
  const limit = Number(bounty?.limit) || 0;
  let n = Math.max(Number(bounty?.paid) || 0, Math.floor(Number(slain) || 0));
  if (limit) n = Math.min(n, limit);
  return { ...bounty, slain: n };
}

/**
 * The letter on a trader's wax seal: the first letter of its name, "The" aside.
 * @param {string} name
 * @returns {string}
 */
function gbSealInitial(name) {
  const plain = String(name ?? "").trim().replace(/^the\s+/i, "");
  const m = plain.match(/\p{L}|\p{N}/u);
  return m ? m[0].toUpperCase() : "";
}

/**
 * The coin over a token, from the bounties on it: the best price, and the
 * trader who pays it. Null when no open bounty is on it.
 *
 * @param {Array<{perGp: number, shopName: string, open: boolean}>} rows
 * @returns {{gp: number, initial: string, shopName: string, count: number}|null}
 */
function gbBountyCoin(rows) {
  const open = (rows ?? []).filter(r => r?.open && Number(r.perGp) > 0);
  if (!open.length) return null;
  const best = open.reduce((a, b) => (Number(b.perGp) > Number(a.perGp) ? b : a));
  return { gp: Number(best.perGp), initial: gbSealInitial(best.shopName), shopName: String(best.shopName ?? ""), count: open.length };
}

/** A price as a coin can carry it: "15", "2.5", "1.2k". */
function gbCoinFigure(gp) {
  const n = Number(gp) || 0;
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${Math.round(n / 100) / 10}k`;
  return String(Math.round(n * 10) / 10);
}

/**
 * A bounty's line in a shop's strip, as keys for the shell to say: what it pays
 * for each, and where the party's kills stand.
 *
 * @param {object} bounty
 * @returns {{pays: {key: string, data: object}, stands: {key: string, count?: number, data: object}}}
 */
function gbBountyLine(bounty) {
  const slain = Number(bounty?.slain) || 0;
  const limit = Number(bounty?.limit) || 0;
  const part = bounty?.proof === "part";
  const pays = {
    key: part ? (limit ? "Bounty.Line.PaysPartOf" : "Bounty.Line.PaysPart") : (limit ? "Bounty.Line.PaysOf" : "Bounty.Line.Pays"),
    data: { gp: Number(bounty?.perGp) || 0, part: String(bounty?.part ?? "").toLowerCase(), limit }
  };
  const waiting = gbBountyWaiting(bounty);
  let stands;
  if (!slain) stands = { key: "Bounty.Line.None", data: {} };
  else if (part) stands = { key: "Bounty.Line.SlainPart", count: slain, data: {} };
  else if (waiting) stands = { key: "Bounty.Line.Waiting", count: slain, data: { gp: gbBountyGp(bounty, waiting) } };
  else stands = { key: "Bounty.Line.AllPaid", count: slain, data: {} };
  return { pays, stands };
}

/**
 * A bounty as another module reads it: who pays, how much, what proves it and
 * how many are waiting. Nothing a caller could write back.
 *
 * @param {object} bounty
 * @param {{uuid: string, name: string}} shop
 * @param {{label: string, waiting?: number}} said  the label in this world's words; waiting, for a part bounty
 * @returns {object}
 */
function gbBountyRow(bounty, shop, { label = "", waiting = null } = {}) {
  const wait = waiting ?? gbBountyWaiting(bounty);
  return {
    id: String(bounty?.id ?? ""), source: "trader",
    shop: { uuid: String(shop?.uuid ?? ""), name: String(shop?.name ?? ""), initial: gbSealInitial(shop?.name) },
    kind: bounty?.target?.kind === "type" ? "type" : "creature",
    type: bounty?.target?.kind === "type" ? String(bounty.target.type) : "",
    creature: label, perGp: Number(bounty?.perGp) || 0,
    proof: bounty?.proof === "part" ? "part" : "kill", part: String(bounty?.part ?? ""),
    limit: Number(bounty?.limit) || 0, slain: Number(bounty?.slain) || 0, paid: Number(bounty?.paid) || 0,
    waiting: wait, waitingGp: gbBountyGp(bounty, wait), open: gbBountyOpen(bounty), note: String(bounty?.note ?? "")
  };
}

// ── a shop's own bounty, drafted from Bestiary's news ────────────────────

/** How dangerous a creature reads on its poster. */
const GB_SHOP_BOUNTY_DANGERS = Object.freeze(["nuisance", "danger", "deadly"]);

/** How long "Not this one" holds for a creature in a town: met there again after this long, it is drafted anew. In days. */
const GB_SHOP_BOUNTY_NOT_DAYS = 30;

/** The trades that pay to have the dead and the damned put down. */
const GB_SHOP_BOUNTY_TEMPLE = Object.freeze(["temple", "necromancers-curio"]);
/** The trades that pay to have the roads made safe. */
const GB_SHOP_BOUNTY_SMITH = Object.freeze(["blacksmith", "armorer", "arms-dealer", "blade-smith", "sw-armorer"]);
/** The trades that only post when they are the only shop in town. */
const GB_SHOP_BOUNTY_LAST = Object.freeze(["tavern", "cantina"]);

/**
 * What a shop's own bounty keeps beyond a hand-posted one: where it came from (auto), how dangerous its poster says the
 * creature is (danger) and where it was seen (seen). Nothing for a bounty posted by hand.
 *
 * @param {object} input
 * @param {(v: *, n?: number) => string} text
 * @returns {object}
 */
function gbShopBountyKept(input, text) {
  const out = {};
  const a = input?.auto;
  if (a && typeof a === "object" && a.key) {
    out.auto = {
      from: text(a.from, 20) || "bestiary", key: text(a.key, 160), sceneId: text(a.sceneId, 40), town: text(a.town, 80),
      at: Number(a.at) || 0, lapse: Number(a.lapse) || 0, ...(a.img ? { img: text(a.img, 300) } : {})
    };
  }
  if (GB_SHOP_BOUNTY_DANGERS.includes(input?.danger)) out.danger = input.danger;
  const s = input?.seen;
  if (s && typeof s === "object" && text(s.place, 80)) {
    out.seen = { place: text(s.place, 80), at: Number(s.at) || 0, away: Math.max(0, Math.floor(Number(s.away) || 0)) };
  }
  return out;
}

/**
 * The town a scene is near: the one the GM set on the scene, else the one most of the shops standing on it say they
 * are in (the first of them on a tie). Null when neither says.
 *
 * @param {string} set        the scene's own flag
 * @param {string[]} towns    the town of each shop token on the scene, blanks included
 * @returns {{town: string, how: "set"|"guess"}|null}
 */
function gbShopBountyTown(set, towns) {
  const mine = String(set ?? "").trim();
  if (mine) return { town: mine, how: "set" };
  const counts = new Map();
  for (const t of towns ?? []) { const town = String(t ?? "").trim(); if (town) counts.set(town, (counts.get(town) ?? 0) + 1); }
  let best = null;
  for (const [town, n] of counts) if (!best || n > best.n) best = { town, n };
  return best ? { town: best.town, how: "guess" } : null;
}

/**
 * Which shops in a town would post, best first: one whose want list names a part this creature yields; else a temple
 * for undead and fiends, a smith or armourer for anything else; else the rest by the size of their till. A tavern
 * only when it is the only shop. Within each, the fuller till first.
 *
 * @param {Array<{uuid: string, name: string, theme: string, till: number, wants?: Array}>} shops  the town's
 * @param {{type: string, cr: number, parts: string[]}} creature
 * @returns {Array<{shop: object, why: "wants"|"temple"|"smith"|"rich", part?: string}>}
 */
function gbShopBountyShops(shops, creature) {
  const all = (shops ?? []).filter(s => s?.uuid);
  const list = all.length > 1 ? all.filter(s => !GB_SHOP_BOUNTY_LAST.includes(s.theme)) : all;
  const byTill = (a, b) => (Number(b.shop.till) || 0) - (Number(a.shop.till) || 0);
  const parts = new Set((creature?.parts ?? []).map(p => String(p).toLowerCase()));
  const cr = Number(creature?.cr) || 0;
  const holy = ["undead", "fiend"].includes(String(creature?.type ?? "").toLowerCase());
  const tiers = { wants: [], temple: [], smith: [], rich: [] };
  for (const shop of list) {
    const want = (shop.wants ?? []).find(w => w?.part && !w.met && parts.has(String(w.part).toLowerCase()) && cr >= (Number(w.minCr) || 0));
    if (want) tiers.wants.push({ shop, why: "wants", part: String(want.part) });
    else if (holy && GB_SHOP_BOUNTY_TEMPLE.includes(shop.theme)) tiers.temple.push({ shop, why: "temple" });
    else if (!holy && GB_SHOP_BOUNTY_SMITH.includes(shop.theme)) tiers.smith.push({ shop, why: "smith" });
    else tiers.rich.push({ shop, why: "rich" });
  }
  return [...tiers.wants.sort(byTill), ...tiers.temple.sort(byTill), ...tiers.smith.sort(byTill), ...tiers.rich.sort(byTill)];
}

/**
 * How dangerous a creature reads to the party: deadly when it felled one of them or its challenge is the party's level
 * or more; a nuisance when its challenge is under a quarter of the party's level; else a danger.
 *
 * @param {{cr: number, level: number, fell: number}} args
 * @returns {"nuisance"|"danger"|"deadly"}
 */
function gbShopBountyDanger({ cr = 0, level = 1, fell = 0 } = {}) {
  const c = Number(cr) || 0, lv = Math.max(1, Number(level) || 1);
  if ((Number(fell) || 0) > 0 || c >= lv) return "deadly";
  if (c < lv / 4) return "nuisance";
  return "danger";
}

/**
 * The price on a head and how many are wanted: the price per challenge point (5 gp at least), raised by half when it
 * felled one of the party, else lowered by half when its challenge is under a quarter of the party's level, rounded to
 * 5 gp. As many wanted as got away, at least one; never more than the till can pay for all of them. Null when the till
 * cannot pay for even one.
 *
 * @param {{cr: number, perPoint?: number, fell?: number, level?: number, away?: number, till: number}} args
 * @returns {{base: number, perGp: number, wanted: number, cost: number, raised: boolean, lowered: boolean, capped: boolean}|null}
 */
function gbShopBountyPrice({ cr = 0, perPoint = 10, fell = 0, level = 1, away = 0, till = 0 } = {}) {
  const c = Number(cr) || 0, lv = Math.max(1, Number(level) || 1);
  const per = Number(perPoint) > 0 ? Number(perPoint) : 10;
  const base = Math.max(5, Math.round(c * per));
  const raised = (Number(fell) || 0) > 0;
  const lowered = !raised && c < lv / 4;
  const perGp = Math.max(5, Math.round((raised ? base * 1.5 : lowered ? base * 0.5 : base) / 5) * 5);
  const asked = Math.max(1, Math.floor(Number(away) || 0));
  const affords = Math.floor((Number(till) || 0) / perGp);
  if (affords < 1) return null;
  const wanted = Math.min(asked, affords);
  return { base, perGp, wanted, cost: perGp * wanted, raised, lowered, capped: wanted < asked };
}

/**
 * Whether "Not this one" still holds for a creature in a town. It holds until the creature is met there again
 * GB_SHOP_BOUNTY_NOT_DAYS or more after the GM said it.
 *
 * @param {object} not   the world's list: { town: { pageKey: worldTime } }
 * @param {string} town
 * @param {string} key
 * @param {number} now   world time, seconds
 * @param {number} [day] seconds in a day
 * @returns {boolean}
 */
function gbShopBountyNotHeld(not, town, key, now, day = 86400) {
  const at = not?.[town]?.[key];
  if (at === undefined || at === null) return false;
  return (Number(now) || 0) - (Number(at) || 0) < GB_SHOP_BOUNTY_NOT_DAYS * day;
}

/** The list with a creature added for a town (at), or taken off it (at null). Pure: a new object. */
function gbShopBountyNotSet(not, town, key, at) {
  const out = {};
  for (const [t, keys] of Object.entries(not ?? {})) out[t] = { ...keys };
  if (at === null || at === undefined) { if (out[town]) { delete out[town][key]; if (!Object.keys(out[town]).length) delete out[town]; } }
  else out[town] = { ...(out[town] ?? {}), [key]: Number(at) || 0 };
  return out;
}

/**
 * The draft still waiting on a creature in a town, among the drafts the chat holds: one per kind per town at a time.
 *
 * @param {Array<{town: string, key: string, state: string}>} drafts
 * @returns {object|null}
 */
function gbShopBountyOpenDraft(drafts, town, key) {
  return (drafts ?? []).find(d => d?.state === "open" && d.town === town && d.key === key) ?? null;
}

/** Whether a shop's own bounty has run its time with nobody hunting it. */
function gbShopBountyLapsed(bounty, now) {
  const lapse = Number(bounty?.auto?.lapse) || 0;
  return !!lapse && !bounty.closed && !(Number(bounty.slain) > 0) && (Number(now) || 0) >= lapse;
}

Object.assign(globalThis, { GB_BOUNTY_COUNTED_KEEP, GB_BOUNTY_PROOFS, GB_SHOP_BOUNTY_DANGERS, GB_SHOP_BOUNTY_NOT_DAYS });

(globalThis.GB_RAN ??= new Set()).add("scripts/bounties.js");
