/**
 * grand-bazaar | saga-records.js
 *
 * The session saga moved to The Lorekeeper (0.140.0, the owner: "I think we
 * should throw saga into lorekeeper"). What stays here is what only this
 * module can know, kept for it to read: the moments a session's market,
 * harvest and workshop leave (harvests, studies, crafts begun and finished),
 * and one call that hands a session's records over, kills from the tally and
 * deals from the market ledger with them. Without The Lorekeeper nothing reads
 * them, and nothing is told.
 */

/** How many of the saga's own records the world keeps, newest last. */
const GB_SAGA_KEEP = 500;

/** The saga's own records, oldest first. */
function gbSagaEvents() {
  const list = gbSetting("sagaEvents", []);
  return Array.isArray(list) ? list : [];
}

/** The socket kind a moment from another client travels as (a player's study, a second GM's harvest). */
const GB_SAGA_RECORD = "sagaRecord";

/** What a moment may carry across the socket: these and nothing else. */
const GB_SAGA_FIELDS = Object.freeze(["type", "by", "byName", "creature", "named", "scene", "parts", "spoiled", "part", "recipes", "item", "shop", "days", "instant"]);

/**
 * Keep one of a session's moments for its saga, never a rehearsal's (doc,
 * the creature or character it is about). Written on the GM's client that
 * writes for the world, one write at a time, the newest 500 kept; from any
 * other client (a player's study, a second GM's harvest) sent there, where it
 * is stamped with the time it arrives.
 *
 * @param {object} event  {type: "harvest"|"lore"|"lore-ruined"|"craft-begun"|"craft-done", ...}
 * @param {object|null} [doc]
 * @returns {Promise<boolean>} whether it was kept, or sent to be
 */
async function gbSagaRecord(event, doc = null) {
  if (!event) return false;
  if (doc && typeof gbRehearsalRun === "function" && gbRehearsalRun(doc)) return false;
  if (!gbResponsibleGM()) {
    if (!game.users?.activeGM) return false;
    game.socket.emit(GB_SOCKET, { kind: GB_SAGA_RECORD, userId: game.user?.id, event: gbSagaClean(event) });
    return true;
  }
  const kept = { ...event, at: event.at ?? Date.now() };
  await gbOneAtATime("saga-events", () => game.settings.set(GB_ID, "sagaEvents", [...gbSagaEvents(), kept].slice(-GB_SAGA_KEEP)));
  return true;
}

/** A moment as it may travel: its known fields only, and no time of its own. */
function gbSagaClean(event) {
  return Object.fromEntries(GB_SAGA_FIELDS.filter(k => k in (event ?? {})).map(k => [k, event[k]]));
}

/**
 * A moment from another client, on the GM's client that writes: kept when
 * the one who sent it may speak for its character (a GM, or the character's
 * owner), stamped now.
 *
 * @param {object} data
 * @returns {Promise<boolean>}
 */
async function gbOnSagaRecord(data, senderId = null) {
  if (data?.kind !== GB_SAGA_RECORD || !gbResponsibleGM()) return false;
  // Whoever really sent it: the user Foundry names, not the message's own word.
  const from = senderId;
  const user = from ? game.users?.get?.(from) : null;
  if (!user) return false;
  const event = gbSagaClean(data.event);
  if (!user.isGM) {
    let actor = null;
    try { actor = event.by ? await fromUuid(event.by) : null; } catch { actor = null; }
    if (!actor?.testUserPermission?.(user, "OWNER")) return false;
  }
  return gbSagaRecord(event);
}

/** A moment kept, or a warning: a failure costs the record, never the moment. */
function gbSagaRecordQuietly(event, doc = null) {
  return gbSagaRecord(event, doc).catch(err => { console.warn("Angel's Emporium | could not keep a moment for the saga:", err); return false; });
}

/**
 * A harvest's parts for its record: by kind of part, counts summed, a rare
 * one marked.
 *
 * @param {Array<{part: string, qty?: number, rare?: object}>} kept  the parts a cut took
 * @returns {Array<{part: string, count: number, rare: boolean}>}
 */
function gbSagaParts(kept) {
  const parts = new Map();
  for (const p of kept ?? []) {
    if (!p?.part) continue;
    const was = parts.get(p.part) ?? { part: p.part, count: 0, rare: false };
    parts.set(p.part, { part: p.part, count: was.count + (Number(p.qty) || 1), rare: was.rare || gbIsRarePart(p) });
  }
  return [...parts.values()];
}

/**
 * Each record under its hero's name now, not the name it was kept under: a
 * character renamed mid-campaign is one hero in the saga (0.134.0).
 *
 * @param {{kills: object[], events: object[], market: object[]}} records
 * @param {(id: string) => string|null} nameOf  an actor's name now, by uuid or id
 * @returns {{kills: object[], events: object[], market: object[]}}
 */
function gbSagaCurrentNames({ kills = [], events = [], market = [] } = {}, nameOf = () => null) {
  const now = (id, was) => (id ? nameOf(id) ?? was : was);
  return {
    kills: kills.map(k => ({ ...k, byName: now(k.by, k.byName) })),
    events: events.map(e => ({ ...e, byName: now(e.by, e.byName) })),
    market: market.map(m => ({ ...m, actorName: now(m.actorUuid, m.actorName) }))
  };
}

/** An actor's name now, by uuid or id; null when it is gone. */
function gbSagaActorName(id) {
  const key = String(id ?? "");
  if (!key) return null;
  const actor = key.includes(".") ? (typeof fromUuidSync === "function" ? fromUuidSync(key) : null) : game.actors?.get?.(key);
  return actor?.name ?? null;
}

/**
 * A theft kept before the ledger kept how it went: read from the line it
 * wrote ("... left in a sleeve", "... caught"), so a saga does not call every
 * old theft a failure. One it cannot read stays untold.
 */
function gbSagaStealOutcome(entry) {
  if (entry?.kind !== "steal" || entry.outcome) return entry;
  const item = entry.itemName;
  if (entry.detail === gbT(gbStealSummary({ outcome: "success" }, item))) return { ...entry, outcome: "success" };
  if (entry.detail === gbT(gbStealSummary({ outcome: "caught" }, item))) return { ...entry, outcome: "caught" };
  return entry;
}

/**
 * A session's records, for The Lorekeeper's saga: every kill on the tally,
 * every moment kept here and every deal on the market ledger from just after
 * `since` to `until` (ms), oldest first, each under its hero's name now.
 *
 * @param {{since?: number, until?: number}} [window]
 * @returns {{kills: object[], events: object[], market: object[]}}
 */
function gbSagaRecordsFor({ since = 0, until = Date.now() } = {}) {
  const after = (r) => (Number(r?.at) || 0) > since && (Number(r?.at) || 0) <= until;
  const byTime = (a, b) => (Number(a?.at) || 0) - (Number(b?.at) || 0);
  return gbSagaCurrentNames({
    kills: gbTallyLog().filter(after).sort(byTime),
    events: gbSagaEvents().filter(after).sort(byTime),
    // The ledger keeps the newest first; a tale runs the other way. A trade undone from the ledger never happened (0.180.0).
    market: [...(gbAllJournal() ?? [])].filter(e => !e?.undone).filter(after).sort(byTime).map(gbSagaStealOutcome)
  }, gbSagaActorName);
}

/**
 * Where this world's sessions stood when the saga was still told here: when
 * the last one ended (ms and world seconds), how many there have been, and the
 * hit points lost since. The Lorekeeper reads it once, so its first saga
 * carries on the count and tells only what is new.
 * @returns {{since: number, count: number, worldSince: number, rollsTaken: object[]}}
 */
function gbSagaMarks() {
  const taken = gbSetting("rollsTaken", []);
  return {
    since: Number(gbSetting("sagaSince", 0)) || 0,
    count: Number(gbSetting("sagaCount", 0)) || 0,
    worldSince: Number(gbSetting("sagaWorldSince", -1)),
    rollsTaken: Array.isArray(taken) ? taken : []
  };
}

/** What The Lorekeeper calls, on this module's own api. */
/**
 * Correct a kill, for The Lorekeeper's Deeds (0.142.0, its session's ask: the
 * tally window that did this left Grand Bazaar). By the kill's id, as
 * sagaRecords hands it; written only on the GM's client that writes, one
 * change at a time. True when the kill was changed.
 *
 * @param {string} id
 * @returns {Promise<boolean>}
 */
async function gbTallyStrikeApi(id) {
  return gbTallyChange(id, (log) => gbTallyStrike(log, id));
}

/**
 * Count a kill for another character, as its token is named.
 *
 * @param {string} id
 * @param {string} actorUuid
 * @returns {Promise<boolean>}
 */
async function gbTallyMoveApi(id, actorUuid) {
  if (!actorUuid) return false;
  const to = game.actors?.find?.(a => a.uuid === actorUuid) ?? (typeof fromUuidSync === "function" ? fromUuidSync(actorUuid) : null);
  if (!to) return false;
  return gbTallyChange(id, (log) => gbTallyMove(log, id, { uuid: actorUuid, name: to.prototypeToken?.name || to.name }));
}

/** One change to the kill log on the GM's client that writes; false when there is no such kill, or this is not that client. */
async function gbTallyChange(id, change) {
  if (!id || !game.user?.isGM || !gbResponsibleGM()) return false;
  try {
    return await gbOneAtATime("kill-tally", async () => {
      const log = gbTallyLog();
      if (!log.some(k => k?.id === id)) return false;
      await game.settings.set(GB_ID, "killTallyLog", change(log));
      return true;
    });
  } catch (err) {
    console.warn("Angel's Emporium | correcting a kill failed:", err);
    return false;
  }
}

/** What The Lorekeeper is handed. sagaApi 2 (0.142.0): tallyStrike and tallyMove. */
const GB_SAGA_API = Object.freeze({ sagaRecords: gbSagaRecordsFor, sagaMarks: gbSagaMarks,
  tallyStrike: gbTallyStrikeApi, tallyMove: gbTallyMoveApi, sagaApi: 2 });

Hooks.once("init", () => {
  const mod = game.modules?.get?.(GB_ID);
  // Kept open: another module may add to it later.
  if (mod) mod.api = { ...(mod.api ?? {}), ...GB_SAGA_API };
});

Object.assign(globalThis, { GB_SAGA_KEEP, GB_SAGA_RECORD, GB_SAGA_API });

(globalThis.GB_RAN ??= new Set()).add("scripts/saga-records.js");
