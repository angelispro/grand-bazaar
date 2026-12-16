/**
 * The trade as a process (owner's picks, all A, 2026-11-26): the pure half.
 *
 * Every window of a trade says where that trade stands and what comes next,
 * the way a Bestiary page says what the party knows. Nothing here touches
 * Foundry; trade-ui.js reads the world and hands these the facts.
 */

/* ---------- I. The keeper's page: a shop's state, then its next steps ---------- */

/** How old a shelf has to be before the page suggests a restock. */
const GB_STALE_SHELF_DAYS = 7;

/**
 * Whole days between two world times, or null when the earlier one is unknown.
 * @param {number} since
 * @param {number} now
 * @param {number} [perDay]
 */
function gbDaysSince(since, now, perDay = 86400) {
  const a = Number(since), b = Number(now);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b < a) return null;
  return Math.floor((b - a) / perDay);
}

/**
 * What a shop's page writes in at the top. Pure: the caller reads the actor.
 * @param {object} f
 * @param {boolean} f.shut          shows Closed now
 * @param {string|null} f.held      "open" | "closed" | null, the GM's hold
 * @param {{enabled: boolean, open: {hour:number,minute:number}, close: {hour:number,minute:number}}} [f.hours]
 * @param {string} [f.keeper]
 * @param {number} [f.tillGp]
 * @param {number} [f.lines]       shelf lines
 * @param {number} [f.lastRestock] world time of the last restock, 0 when never
 * @param {number} f.worldTime
 * @param {boolean} [f.locked]     done haggling today
 * @param {object[]} [f.bounties]  the shop's bounties
 * @returns {{open: boolean, held: string|null, keeper: string, hours: string|null, tillGp: number|null,
 *            lines: number, shelfDays: number|null, locked: boolean, owedGp: number, owedKills: number, live: number}}
 */
function gbShopFacts(f) {
  const pad = (n) => String(Math.max(0, Number(n) || 0)).padStart(2, "0");
  const at = (t) => (t ? `${pad(t.hour)}:${pad(t.minute)}` : "");
  const hours = f?.hours?.enabled ? `${at(f.hours.open)}–${at(f.hours.close)}` : null;
  let owedGp = 0, owedKills = 0, live = 0;
  for (const b of Array.isArray(f?.bounties) ? f.bounties : []) {
    if (!b || b.closed && !(Number(b.slain) > Number(b.paid))) continue;
    if (!b.closed) live += 1;
    if (b.proof === "part") continue;
    const waiting = Math.max(0, (Number(b.slain) || 0) - (Number(b.paid) || 0));
    owedKills += waiting;
    owedGp += waiting * (Number(b.perGp) || 0);
  }
  const till = Number(f?.tillGp);
  return {
    open: !f?.shut,
    held: f?.held === "open" || f?.held === "closed" ? f.held : null,
    keeper: String(f?.keeper ?? ""),
    hours,
    tillGp: Number.isFinite(till) ? Math.round(till * 100) / 100 : null,
    lines: Math.max(0, Number(f?.lines) || 0),
    shelfDays: gbDaysSince(f?.lastRestock, f?.worldTime),
    locked: !!f?.locked,
    owedGp: Math.round(owedGp * 100) / 100,
    owedKills,
    live
  };
}

/**
 * The next few things a GM is likely to press on this shop, each with why.
 * Reasons first (money owed, a held door, a lock, an old shelf); when fewer
 * than two, the everyday ones fill in. Only keys the card actually offers.
 * @param {ReturnType<typeof gbShopFacts>} facts
 * @param {string[]} offered  the keys the card has rows for
 * @returns {Array<{key: string, why: string|null, data?: object}>}
 */
function gbShopNextSteps(facts, offered) {
  const has = new Set(offered ?? []);
  const out = [];
  const add = (key, why = null, data = {}) => {
    if (has.has(key) && !out.some(s => s.key === key) && out.length < 3) out.push({ key, why, data });
  };
  if (facts?.owedKills > 0) add("bounties", "Page.Why.Owed", { gp: facts.owedGp, count: facts.owedKills });
  if (facts?.held === "closed") add("openclose", "Page.Why.HeldClosed");
  if (facts?.locked) add("lethaggle", "Page.Why.Locked");
  if (facts?.shelfDays != null && facts.shelfDays >= GB_STALE_SHELF_DAYS) add("restocknow", "Page.Why.Stale", { days: facts.shelfDays });
  if (out.length < 2) add("revisit");
  if (out.length < 2) add("restocknow");
  if (out.length < 2) add("bookrestock");
  return out;
}


/* ---------- II. Across the counter: the keeper's mood and the odds, said plainly ---------- */

/**
 * What a d20 check needs, and the chance of making it. No natural 1 or 20 on
 * a skill check in 5e, so a sure thing is sure and a hopeless one hopeless.
 * @param {number} dc
 * @param {number} mod
 * @returns {{needs: number, pct: number, sure: boolean, never: boolean}}
 */
function gbOdds(dc, mod) {
  const needs = Math.round((Number(dc) || 0) - (Number(mod) || 0));
  const made = Math.max(0, Math.min(20, 21 - needs));
  return { needs, pct: made * 5, sure: needs <= 1, never: needs > 20 };
}

/**
 * The mood strip: eleven cells from Hostile (-5) to Trusted (+5), filled from
 * the middle out to where this character stands.
 * @param {number} value
 * @returns {Array<{on: boolean, here: boolean, mid: boolean}>}
 */
function gbMoodCells(value) {
  const v = Math.max(-5, Math.min(5, Math.round(Number(value) || 0)));
  return Array.from({ length: 11 }, (_, i) => {
    const at = i - 5;
    return { on: v > 0 ? at > 0 && at <= v : v < 0 ? at < 0 && at >= v : false, here: at === v, mid: at === 0, bad: at < 0 };
  });
}

/* ---------- IV. A bounty, start to finish ---------- */

/**
 * Where a bounty stands, as five steps: posted, wanted, slain, turned in, paid. Only the kill proves itself; a part's
 * bounty has no pool, so its Slain step is the parts brought in.
 * @param {{slain?: number, paid?: number, limit?: number, closed?: boolean, proof?: string}} b
 * @returns {{steps: Array<{key: string, state: "done"|"now"|"todo", count?: number, limit?: number}>, now: string}}
 */
function gbBountySteps(b) {
  const slain = Math.max(0, Number(b?.slain) || 0);
  const paid = Math.max(0, Number(b?.paid) || 0);
  const limit = Math.max(0, Number(b?.limit) || 0);
  const waiting = Math.max(0, slain - paid);
  const done = !!b?.closed && !waiting;
  const now = done ? "paid" : waiting ? "turnin" : slain ? "wanted" : "wanted";
  const order = ["posted", "wanted", "slain", "turnin", "paid"];
  const at = order.indexOf(now);
  const steps = order.map((key, i) => ({
    key,
    state: done || i < at ? "done" : i === at ? "now" : "todo",
    ...(key === "slain" ? { count: slain, limit } : {}),
    ...(key === "paid" ? { count: paid } : {})
  }));
  // Some slain and all paid, still open: the slain and paid steps are history, the hunt goes on.
  if (!done && !waiting && slain) for (const st of steps) if (st.key === "slain" || st.key === "paid") st.state = "done";
  if (waiting) steps.find(st => st.key === "slain").state = "done";
  return { steps, now };
}

/* ---------- VII. One job ticket: the steps from a fallen creature to a finished piece ---------- */

/** The trail every crafting and harvest window shows, in order. */
const GB_JOB_STEPS = Object.freeze(["fallen", "cut", "carried", "quoted", "atwork", "ready"]);

/**
 * The trail with one step lit: those before it done, those after it to come.
 * @param {string} now  one of GB_JOB_STEPS
 * @returns {Array<{key: string, state: "done"|"now"|"todo"}>}
 */
function gbJobTrail(now) {
  const at = GB_JOB_STEPS.indexOf(now);
  return GB_JOB_STEPS.map((key, i) => ({ key, state: at < 0 ? "todo" : i < at ? "done" : i === at ? "now" : "todo" }));
}

/**
 * Where a commission in the workshop ledger stands on the trail.
 * @param {string} status  "waiting" | "overdue" | "finished" | "orphaned"
 */
function gbJobStepOfStatus(status) {
  return status === "finished" ? "ready" : status === "orphaned" ? null : "atwork";
}

/* ---------- VIII. A shop theme as a form ---------- */

/** The item types a theme can sell, in the order the form offers them. */
const GB_THEME_ITEM_TYPES = Object.freeze(["weapon", "equipment", "consumable", "tool", "loot", "container"]);

/** Words from a comma or line list, trimmed, blanks and repeats dropped. */
function gbThemeWords(text) {
  return [...new Set(String(text ?? "").split(/[\n,]/).map(w => w.trim()).filter(Boolean))];
}

/**
 * The form's view of a theme: only the parts a GM reads in words. The rest of the theme stays as it is.
 * @param {object} theme
 */
function gbThemeFields(theme) {
  const t = theme ?? {};
  return {
    label: String(t.label ?? ""),
    img: String(t.img ?? ""),
    itemTypes: Array.isArray(t.itemTypes) ? [...t.itemTypes] : [],
    boost: Object.keys(t.keywords?.boost ?? {}).join(", "),
    block: (t.keywords?.block ?? []).join(", "),
    works: (t.works ?? []).join(", "),
    commissions: !!t.commissions,
    scrolls: !!t.scrolls,
    signature: (t.signature ?? []).map(s => `${s.name}${Number(s.qty) > 1 ? ` x${s.qty}` : ""}${s.optional ? " ?" : ""}`).join("\n"),
    buyMod: Number(t.buyMod ?? 1),
    sellMod: Number(t.sellMod ?? 0.5),
    patterns: (t.naming?.patterns ?? []).join("\n"),
    descriptions: (t.naming?.descriptions ?? []).join("\n")
  };
}

/**
 * A theme with the form's fields written over it. Keywords keep their weights where the word was already there; a
 * new word gets a weight of 2. A signature line reads "Longsword x2", with a trailing "?" for one that may be missing.
 * @param {object} theme
 * @param {object} f  as gbThemeFields gives, edited
 * @returns {object}
 */
function gbThemeWithFields(theme, f) {
  const t = JSON.parse(JSON.stringify(theme ?? {}));
  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
  t.label = String(f.label ?? t.label ?? "").trim() || t.label;
  t.img = String(f.img ?? "").trim();
  t.itemTypes = GB_THEME_ITEM_TYPES.filter(k => (f.itemTypes ?? []).includes(k))
    .concat((t.itemTypes ?? []).filter(k => !GB_THEME_ITEM_TYPES.includes(k)));
  const oldBoost = t.keywords?.boost ?? {};
  t.keywords = { ...(t.keywords ?? {}),
    boost: Object.fromEntries(gbThemeWords(f.boost).map(w => [w.toLowerCase(), Number(oldBoost[w.toLowerCase()]) || 2])),
    block: gbThemeWords(f.block).map(w => w.toLowerCase()) };
  t.works = gbThemeWords(f.works).map(w => w.toLowerCase());
  t.commissions = !!f.commissions;
  t.scrolls = !!f.scrolls;
  t.signature = String(f.signature ?? "").split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const optional = /\?\s*$/.test(line);
    const bare = line.replace(/\?\s*$/, "").trim();
    const m = bare.match(/^(.*?)\s*[x×]\s*(\d+)$/i);
    return { name: (m ? m[1] : bare).trim(), qty: m ? Math.max(1, Number(m[2])) : 1, ...(optional ? { optional: true } : {}) };
  }).filter(s => s.name);
  t.buyMod = num(f.buyMod, 1);
  t.sellMod = num(f.sellMod, 0.5);
  t.naming = { ...(t.naming ?? {}),
    patterns: String(f.patterns ?? "").split("\n").map(l => l.trim()).filter(Boolean),
    descriptions: String(f.descriptions ?? "").split("\n").map(l => l.trim()).filter(Boolean) };
  return t;
}

(globalThis.GB_RAN ??= new Set()).add("scripts/trade.js");
