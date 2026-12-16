/**
 * grand-bazaar | keeper-memory.js
 *
 * The greeting remembers (idea 8, the owner's look A, 0.180.0). The line on a shop's sign picks its words from what the
 * keeper remembers of the character at the window first, and the time of day after: a debt on the slate, a theft
 * caught here, a long absence, a regular. Small tags under it say the facts ("Owes 40 gp, 12 days", "Prices 8%
 * better"), the debt's with a Pay button. One line and its tags, no new strip.
 *
 * Remembered on the shop (flags.grand-bazaar.shop): visits [{actorUuid, n, last, prev}] (a visit is the window opened
 * as them, once a day), caught [{actorUuid, at}] (a theft caught here), debts [{actorUuid, gp, at, why, paidAt}] (the
 * GM writes the slate from the shop's menu; paying clears it and warms the keeper by one).
 *
 * The choice and the tags are pure (gbKeeperMemory); the rest reads and writes the world.
 */

/** How long an absence must be before the keeper remarks on it, in days; how many visits make a regular, and how warm. */
const GB_MEMORY = Object.freeze({ awayDays: 90, regularVisits: 5, regularWarm: 2, theftDays: 180, paidDays: 1 });

/** The memory lines, by kind, in the ten manners (written out, so every key is found where it is used). */
const GB_MEMORY_LINES = Object.freeze({
  Debt: Object.freeze({ genial: "Memory.Debt.Genial", brisk: "Memory.Debt.Brisk", suspicious: "Memory.Debt.Suspicious", weary: "Memory.Debt.Weary", proud: "Memory.Debt.Proud", shrewd: "Memory.Debt.Shrewd", nervous: "Memory.Debt.Nervous", devout: "Memory.Debt.Devout", grasping: "Memory.Debt.Grasping", kindly: "Memory.Debt.Kindly", any: "Memory.Debt.Any" }),
  Theft: Object.freeze({ genial: "Memory.Theft.Genial", brisk: "Memory.Theft.Brisk", suspicious: "Memory.Theft.Suspicious", weary: "Memory.Theft.Weary", proud: "Memory.Theft.Proud", shrewd: "Memory.Theft.Shrewd", nervous: "Memory.Theft.Nervous", devout: "Memory.Theft.Devout", grasping: "Memory.Theft.Grasping", kindly: "Memory.Theft.Kindly", any: "Memory.Theft.Any" }),
  Away: Object.freeze({ genial: "Memory.Away.Genial", brisk: "Memory.Away.Brisk", suspicious: "Memory.Away.Suspicious", weary: "Memory.Away.Weary", proud: "Memory.Away.Proud", shrewd: "Memory.Away.Shrewd", nervous: "Memory.Away.Nervous", devout: "Memory.Away.Devout", grasping: "Memory.Away.Grasping", kindly: "Memory.Away.Kindly", any: "Memory.Away.Any" }),
  Regular: Object.freeze({ genial: "Memory.Regular.Genial", brisk: "Memory.Regular.Brisk", suspicious: "Memory.Regular.Suspicious", weary: "Memory.Regular.Weary", proud: "Memory.Regular.Proud", shrewd: "Memory.Regular.Shrewd", nervous: "Memory.Regular.Nervous", devout: "Memory.Regular.Devout", grasping: "Memory.Regular.Grasping", kindly: "Memory.Regular.Kindly", any: "Memory.Regular.Any" }),
  Paid: Object.freeze({ genial: "Memory.Paid.Genial", brisk: "Memory.Paid.Brisk", suspicious: "Memory.Paid.Suspicious", weary: "Memory.Paid.Weary", proud: "Memory.Paid.Proud", shrewd: "Memory.Paid.Shrewd", nervous: "Memory.Paid.Nervous", devout: "Memory.Paid.Devout", grasping: "Memory.Paid.Grasping", kindly: "Memory.Paid.Kindly", any: "Memory.Paid.Any" })
});

/**
 * How long ago, as a lang key and a count: today, yesterday, days, weeks, months, years. Pure.
 * @param {number} seconds  how long ago, in world seconds
 * @param {number} dayLen   seconds in a day
 * @returns {{key: string, count: number}}
 */
function gbAgo(seconds, dayLen = 86400) {
  const days = Math.max(0, Math.floor((Number(seconds) || 0) / (Number(dayLen) || 86400)));
  if (days < 1) return { key: "Memory.Ago.Today", count: 0 };
  if (days < 2) return { key: "Memory.Ago.Yesterday", count: 1 };
  if (days < 14) return { key: "Memory.Ago.Days", count: days };
  if (days < 60) return { key: "Memory.Ago.Weeks", count: Math.round(days / 7) };
  if (days < 365) return { key: "Memory.Ago.Months", count: Math.round(days / 30) };
  return { key: "Memory.Ago.Years", count: Math.round(days / 365) };
}

/**
 * What the keeper remembers of one character, and so which line and which tags. Pure.
 *
 * @param {object} f
 * @param {{n: number, last: number, prev?: number}|null} f.visit
 * @param {{gp: number, at: number, why?: string, paidAt?: number}|null} f.debt
 * @param {{at: number}|null} f.caught
 * @param {number} f.standing  -5 to +5
 * @param {number} f.now       world seconds
 * @param {number} f.dayLen
 * @param {string} [f.manner]  the keeper's manner id
 * @returns {{kind: string|null, key: string|null, tags: Array<{tone: string, key: string, count?: number, data?: object, pay?: boolean}>}}
 */
function gbKeeperMemory({ visit = null, debt = null, caught = null, standing = 0, now = 0, dayLen = 86400, manner = null } = {}) {
  const day = (t) => Math.floor((Number(t) || 0) / dayLen);
  // The visit before this one: today's is the one being made.
  const before = visit ? (day(visit.last) >= day(now) ? (visit.prev ?? null) : visit.last) : null;
  const sinceDays = before == null ? null : day(now) - day(before);
  const ago = (t) => gbAgo(now - t, dayLen);
  const v = Math.round(Number(standing) || 0);
  const pct = Math.round(Math.abs(v) * 2);
  const tags = [];
  const priceTag = () => { if (v) tags.push({ tone: v > 0 ? "ok" : "bad", key: v > 0 ? "Memory.Tag.Better" : "Memory.Tag.Worse", data: { pct } }); };
  const lastTag = () => { if (before != null && sinceDays >= 1) { const a = ago(before); tags.push({ tone: "", key: "Memory.Tag.LastIn", data: { when: a } }); } };
  const pick = (kind) => GB_MEMORY_LINES[kind][manner] ?? GB_MEMORY_LINES[kind].any;
  let kind = null;
  const owes = debt && !debt.paidAt && Number(debt.gp) > 0;
  const justPaid = debt && debt.paidAt != null && day(now) - day(debt.paidAt) < GB_MEMORY.paidDays;
  if (owes) {
    kind = "Debt";
    tags.push({ tone: "bad", key: "Memory.Tag.Owes", data: { gp: Number(debt.gp), when: ago(debt.at) }, pay: true });
    priceTag();
  } else if (justPaid) {
    kind = "Paid";
    tags.push({ tone: "ok", key: "Memory.Tag.SlateClear" });
    priceTag();
  } else if (caught && day(now) - day(caught.at) <= GB_MEMORY.theftDays) {
    kind = "Theft";
    tags.push({ tone: "bad", key: "Memory.Tag.Caught", data: { when: ago(caught.at) } });
    priceTag();
  } else if (sinceDays != null && sinceDays >= GB_MEMORY.awayDays) {
    kind = "Away";
    lastTag();
    if (v) tags.push({ tone: v > 0 ? "ok" : "warn", key: "Memory.Tag.Kept", data: { v: v > 0 ? `+${v}` : String(v) } });
  } else if ((Number(visit?.n) || 0) >= GB_MEMORY.regularVisits && v >= GB_MEMORY.regularWarm) {
    kind = "Regular";
    tags.push({ tone: "ok", key: "Memory.Tag.Regular", count: Number(visit.n) });
    lastTag();
    priceTag();
  } else {
    lastTag();
    priceTag();
  }
  return { kind, key: kind ? pick(kind) : null, tags };
}

/* ---------- reading the shop ---------- */

/** One character's row in a shop's list (visits, caught, debts), or null. */
function gbMemoryRow(merchant, key, actor) {
  const list = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.${key}`);
  return Array.isArray(list) && actor?.uuid ? (list.find(r => r?.actorUuid === actor.uuid) ?? null) : null;
}

/** What this keeper remembers of the character at the window, or null for nobody known. */
function gbShopMemory(merchant, app) {
  const actor = gbGreetedActor(merchant, app);
  if (!actor || !gbShopData(merchant)) return null;
  const keeper = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.keeper`);
  const mem = gbKeeperMemory({
    visit: gbMemoryRow(merchant, "visits", actor), debt: gbMemoryRow(merchant, "debts", actor), caught: gbMemoryRow(merchant, "caught", actor),
    standing: gbStandingAt(merchant, actor), now: game.time?.worldTime ?? 0, dayLen: gbSecondsPerDay(), manner: keeper?.manner?.id ?? null
  });
  return { actor, keeper, ...mem };
}

/** The ago words: "today", "4 days ago". */
function gbAgoText(a) {
  return a?.key === "Memory.Ago.Today" || a?.key === "Memory.Ago.Yesterday" ? gbT(a.key) : gbCount(a.key, a.count);
}

/** The keeper's remembering line for the sign, or "" to greet by the time of day. */
function gbShopMemoryLine(merchant, app) {
  const mem = gbShopMemory(merchant, app);
  if (!mem?.key || !mem.keeper?.name) return "";
  const debt = mem.kind === "Debt" ? gbMemoryRow(merchant, "debts", mem.actor) : null;
  const owed = debt ? (debt.why ? gbT("Memory.OwedFor", { gp: Number(debt.gp), why: debt.why }) : gbT("Memory.Owed", { gp: Number(debt.gp) })) : "";
  return gbT(mem.key, { who: mem.actor.name, owed });
}

/** A tag's words. */
function gbMemoryTagText(tag) {
  const data = { ...(tag.data ?? {}) };
  if (data.when) data.when = gbAgoText(data.when);
  return tag.count != null ? gbCount(tag.key, tag.count, data) : gbT(tag.key, data);
}

/**
 * The tags under the sign's line, and the visit noted once a day. Called with every dressing of the window.
 * @param {HTMLElement} root
 * @param {Actor} merchant
 * @param {object} app
 * @param {HTMLElement} sign
 */
function gbDressShopMemory(root, merchant, app, sign) {
  const words = sign?.querySelector?.(".gb-sign-words");
  if (!words) return;
  const mem = gbShopMemory(merchant, app);
  gbNoteVisit(merchant, mem?.actor ?? null);
  let box = words.querySelector(":scope > .gb-sign-tags");
  const shut = root.classList.contains("gb-sign-shut");
  if (!mem || shut || !mem.tags.length) { box?.remove(); return; }
  if (!box) {
    box = document.createElement("p");
    box.className = "gb-sign-tags";
    words.append(box);
  }
  box.replaceChildren(...mem.tags.map(tag => {
    const pill = document.createElement("span");
    pill.className = `gb-pill gb-sign-tag${tag.tone ? ` gb-pill-${tag.tone}` : ""}`;
    pill.textContent = gbMemoryTagText(tag);
    // Pay, for whoever owns the character who owes.
    if (tag.pay && mem.actor.isOwner) {
      const pay = document.createElement("button");
      pay.type = "button";
      pay.className = "gb-sign-pay";
      pay.textContent = gbT("Memory.Pay");
      pay.addEventListener("click", (event) => { event.preventDefault(); gbAskPayDebt(merchant, mem.actor); });
      pill.append(" ", pay);
    }
    return pill;
  }));
}

/* ---------- visits ---------- */

/** What this client has noted today, so a redraw does not ask again. */
const GB_VISITS_NOTED = new Set();

/** The window opened as a character: a visit, once a day, written by the GM. */
function gbNoteVisit(merchant, actor) {
  if (!merchant || !actor?.isOwner || gbShopRefusal(merchant)) return;
  const day = Math.floor((game.time?.worldTime ?? 0) / gbSecondsPerDay());
  const key = `${merchant.uuid}:${actor.uuid}:${day}`;
  if (GB_VISITS_NOTED.has(key)) return;
  GB_VISITS_NOTED.add(key);
  if (gbResponsibleGM()) { gbRecordVisit(merchant, actor).catch(err => console.warn("Angel's Emporium | a visit:", err)); return; }
  if (game.users?.activeGM) game.socket.emit(GB_SOCKET, { kind: GB_MSG.VISIT_RECORD, merchantUuid: merchant.uuid, actorUuid: actor.uuid, userId: game.user.id });
}

/**
 * A visit, on the GM's side: the count up by one and the last visit kept as the one before, once a world day. Pure step
 * in gbVisitStep.
 */
async function gbRecordVisit(merchant, actor) {
  const list = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.visits`);
  const next = gbVisitStep(Array.isArray(list) ? list : [], actor.uuid, game.time?.worldTime ?? 0, gbSecondsPerDay());
  if (next) await merchant.update({ [`flags.${GB_ID}.shop.visits`]: next });
}

/** The visits list after one more, or null when today's is already counted. Pure. */
function gbVisitStep(list, actorUuid, now, dayLen = 86400) {
  const day = (t) => Math.floor((Number(t) || 0) / dayLen);
  const row = list.find(r => r?.actorUuid === actorUuid);
  if (row && day(row.last) >= day(now)) return null;
  const rest = list.filter(r => r?.actorUuid !== actorUuid);
  return [...rest, { actorUuid, n: (Number(row?.n) || 0) + 1, last: now, prev: row ? row.last : null }].slice(-200);
}

/** A theft caught here, remembered (gbRecordOutcome). */
async function gbRememberCaught(merchant, actor) {
  if (!merchant || !actor?.uuid || !gbShopData(merchant)) return;
  const list = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.caught`);
  const rest = (Array.isArray(list) ? list : []).filter(r => r?.actorUuid !== actor.uuid);
  await merchant.update({ [`flags.${GB_ID}.shop.caught`]: [...rest, { actorUuid: actor.uuid, at: game.time?.worldTime ?? 0 }].slice(-200) });
}

/* ---------- the slate ---------- */

/** The characters a slate can name: the party's heroes, else every player's character. */
function gbSlateCandidates() {
  const heroes = typeof gbStashHeroes === "function" ? gbStashHeroes() : [];
  const all = heroes.length ? heroes : (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => a.type === "character" && a.hasPlayerOwner);
  return [...new Map(all.map(a => [a.uuid, a])).values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The GM writes on the shop's slate: who owes, how much, and for what. 0 wipes it. */
async function gbDebtSlateDialog(merchant) {
  if (!game.user?.isGM || !merchant) return null;
  const people = gbSlateCandidates();
  if (!people.length) { gbWarn("Memory.Slate.Nobody"); return null; }
  const esc = gbEscapeHtml;
  const debts = (foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.debts`) ?? []).filter(d => !d.paidAt && Number(d.gp) > 0);
  const now = debts.map(d => `<li>${esc(people.find(p => p.uuid === d.actorUuid)?.name ?? d.actorUuid)}: ${esc(gbMoneyText(Number(d.gp)))}${d.why ? `, ${esc(d.why)}` : ""}</li>`).join("");
  const got = await gbDialog.prompt({
    window: { title: gbT("Memory.Slate.Title", { shop: merchant.name }), icon: "fas fa-chalkboard" },
    content: `<div class="grand-bazaar gb-slate-form"><p class="hint">${esc(gbT("Memory.Slate.Intro"))}</p>${now ? `<ul class="gb-slate-now">${now}</ul>` : ""}`
      + `<div class="form-group"><label for="gb-slate-who">${esc(gbT("Memory.Slate.Who"))}</label><select id="gb-slate-who" name="who">${people.map(p => `<option value="${esc(p.uuid)}">${esc(p.name)}</option>`).join("")}</select></div>`
      + `<div class="form-group"><label for="gb-slate-gp">${esc(gbT("Memory.Slate.Gp"))}</label><input id="gb-slate-gp" type="number" name="gp" min="0" step="1" value="10"></div>`
      + `<div class="form-group"><label for="gb-slate-why">${esc(gbT("Memory.Slate.Why"))}</label><input id="gb-slate-why" type="text" name="why" maxlength="60" placeholder="${esc(gbT("Memory.Slate.WhyHint"))}"></div></div>`,
    ok: { label: gbT("Memory.Slate.Write"), callback: (event, button) => ({ who: button.form.elements.who.value, gp: Number(button.form.elements.gp.value) || 0, why: button.form.elements.why.value }) },
    rejectClose: false
  });
  if (!got?.who) return null;
  await gbWriteDebt(merchant, got.who, got.gp, got.why);
  gbInfo(got.gp > 0 ? "Memory.Slate.Written" : "Memory.Slate.Wiped", { shop: merchant.name, gp: got.gp, who: people.find(p => p.uuid === got.who)?.name ?? "" });
  return got;
}

/** The slate after a write: one line per character, 0 gold wipes theirs. Pure. */
function gbDebtStep(list, actorUuid, gp, why, now) {
  const rest = (Array.isArray(list) ? list : []).filter(r => r?.actorUuid !== actorUuid);
  const owed = Math.max(0, Math.round((Number(gp) || 0) * 100) / 100);
  return owed > 0 ? [...rest, { actorUuid, gp: owed, at: now, why: String(why ?? "").replace(/\s+/g, " ").trim().slice(0, 60) }] : rest;
}

async function gbWriteDebt(merchant, actorUuid, gp, why) {
  const list = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.debts`);
  await merchant.update({ [`flags.${GB_ID}.shop.debts`]: gbDebtStep(list, actorUuid, gp, why, game.time?.worldTime ?? 0) });
}

/** Pay, pressed on the sign: the GM's screen takes the coin. */
function gbAskPayDebt(merchant, actor) {
  if (gbResponsibleGM()) return gbPayDebtNow(merchant, actor, game.user);
  return gbAskGM(GB_MSG.DEBT_PAY, { merchantUuid: merchant.uuid, actorUuid: actor.uuid }, { asked: "Memory.PayAsked" });
}

/**
 * A debt paid, on the GM's side: the character's coin to the shop's till, the slate cleared (kept as paid today, so the
 * keeper says so), and the keeper one warmer. One at a time per shop.
 */
function gbPayDebtNow(merchant, actor, user) {
  return gbOneAtATime(`debt:${merchant?.uuid}`, async () => {
    const tell = (level, key, data) => gbTellUser(user?.id ?? game.user.id, level, key, data);
    const list = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.debts`) ?? [];
    const debt = list.find(r => r?.actorUuid === actor?.uuid && !r.paidAt && Number(r.gp) > 0);
    if (!debt) { tell("warn", "Memory.NoDebt", { shop: merchant?.name ?? "" }); return null; }
    const after = gbTakeCoins(gbPurseOf(actor), debt.gp);
    if (!after) { tell("warn", "Memory.CantPay", { gp: debt.gp, shop: merchant.name }); return null; }
    await actor.update(gbPurseWrite(after));
    try { await gbAddCoins(merchant, gbNormaliseCoins({ gp: debt.gp })); } catch (err) { console.warn("Angel's Emporium | the till:", err); }
    await merchant.update({ [`flags.${GB_ID}.shop.debts`]: list.map(r => (r === debt ? { ...r, paidAt: game.time?.worldTime ?? 0 } : r)) });
    try { await gbAdjustReputation(merchant, actor, 1); } catch (err) { console.warn("Angel's Emporium | the keeper's warmth:", err); }
    tell("info", "Memory.PaidTell", { gp: debt.gp, shop: merchant.name });
    return { gp: debt.gp };
  });
}

Object.assign(globalThis, { GB_MEMORY, GB_MEMORY_LINES, gbDressShopMemory });

(globalThis.GB_RAN ??= new Set()).add("scripts/keeper-memory.js");
