/**
 * The trade as a process (owner's picks, all A, 2026-11-26): the half that
 * reads the world. The pure rules are in trade.js.
 */

/* ---------- I. The keeper's page ---------- */

/**
 * What a shop's card writes at its top, and its next steps, for a GM.
 * @param {Actor} shop
 * @param {{groups: Array<{actions: object[]}>}} menu  the card's rows
 * @returns {object|null}
 */
function gbShopPageContext(shop, menu) {
  const data = gbShopData(shop);
  if (!data) return null;
  const worldTime = game.time?.worldTime ?? 0;
  let locked = false;
  try { locked = gbHaggleIsLocked(shop); } catch { locked = false; }
  let tillGp = null;
  try { tillGp = gbCoinsToGp(shop.system?.currency ?? {}); } catch { tillGp = null; }
  const facts = gbShopFacts({
    shut: gbShopShowsClosed(shop), held: data.held ?? null, hours: data.hours,
    keeper: data.keeper?.name ?? "", tillGp,
    lines: shop.items?.filter?.(i => !["class", "subclass", "feat", "spell", "background", "race", "species"].includes(i.type)).length ?? 0,
    lastRestock: data.restock?.lastRestockWorldTime ?? 0, worldTime, locked,
    bounties: foundry.utils.getProperty(shop, `flags.${GB_ID}.bounties`) ?? []
  });

  const rows = [];
  const add = (label, text) => { if (text) rows.push({ label: gbT(label), text }); };
  // Two ways a shop pays a seller (0.180.0), said where the till is: Item Piles' own Sell tab pays from this till,
  // the sell counter from a daily purse that is not coin on the shop.
  add("Page.Till", facts.tillGp == null ? "" : gbT("Page.TillPays", { gp: gbMoneyText(facts.tillGp) }));
  add("Page.Shelf", facts.shelfDays == null ? gbCount("Page.ShelfLines", facts.lines)
    : facts.shelfDays === 0 ? gbCount("Page.ShelfToday", facts.lines)
    : gbT("Page.ShelfAge", { lines: gbCount("Page.ShelfLines", facts.lines), ago: gbCount("Page.DaysAgo", facts.shelfDays) }));
  add("Page.Haggling", gbT(facts.locked ? "Page.HagglingDone" : "Page.HagglingWilling"));
  if (facts.owedKills) add("Page.Owes", gbCount("Page.OwesLine", facts.owedKills, { gp: gbMoneyText(facts.owedGp) }));
  else if (facts.live) add("Page.Owes", gbCount("Page.BountiesPosted", facts.live));
  let people = [];
  try { people = gbWhoTheyKnow(shop).slice(0, 3); } catch { people = []; }
  for (const p of people) rows.push({ label: p.name, text: [game.i18n.localize(gbStandingBand(p.value)), p.effect].filter(Boolean).join(": ") });

  const actions = (menu?.groups ?? []).flatMap(g => g.actions ?? []);
  const next = gbShopNextSteps(facts, actions.map(a => a.key)).map(step => {
    const a = actions.find(x => x.key === step.key);
    const data = { ...step.data };
    if (data.gp != null) data.gp = gbMoneyText(data.gp);
    if (data.days != null) data.ago = gbCount("Page.DaysAgo", data.days);
    const why = step.why === "Page.Why.Owed" ? gbCount("Page.Why.Owed", data.count, { gp: data.gp })
      : step.why ? gbT(step.why, data) : (a.hint ? game.i18n.localize(a.hint) : "");
    return { key: a.key, label: game.i18n.localize(a.label), why };
  });

  const when = facts.held ? gbT(facts.open ? "Page.HeldOpen" : "Page.HeldClosed")
    : facts.hours ? gbT(facts.open ? "Page.HoursOpen" : "Page.HoursShut", { hours: facts.hours })
    : gbT(facts.open ? "Page.AlwaysOpen" : "Page.Shut");
  return {
    open: facts.open,
    stamp: gbT(facts.open ? "Page.Open" : "Page.Closed"),
    line: [facts.keeper ? gbT("Page.KeptBy", { keeper: facts.keeper }) : "", when].filter(Boolean).join(" · "),
    rows, next,
    restCount: actions.length - next.length
  };
}


/* ---------- II. Across the counter ---------- */

/**
 * The counter both halves of a haggle or a theft are drawn on (II, owner's pick A): who is at it, the thing on the
 * counter, the keeper's mood toward this character, and for the GM the DC, the skill and the odds in plain words.
 * The picker and the GM's prompt are the same counter, so every door to a haggle opens the same moment.
 * @param {object} a
 * @param {Actor} a.merchant
 * @param {Actor} a.actor
 * @param {"haggle"|"steal"} a.mode
 * @param {string} a.thing      the counter's middle: an item's name and price, or the picker's select
 * @param {object} [a.judge]    the GM's half: {dcId, dc, skillId, skillsHtml, manner}
 * @param {string} [a.warn]     a warning line (word has reached this street)
 * @param {string} a.stakes
 */
function gbCounterHtml({ merchant, actor, mode, thing, judge = null, warn = "", stakes = "" }) {
  const shop = gbShopData(merchant) ?? {};
  const value = gbStandingAt(merchant, actor);
  const cells = gbMoodCells(value).map(c => `<i class="${[c.on ? "is-on" : "", c.here ? "is-here" : "", c.mid ? "is-mid" : "", c.bad ? "is-bad" : ""].filter(Boolean).join(" ")}"></i>`).join("");
  const effect = gbStandingEffectShort(value);
  // What the town has heard of them and what it is worth here (word travels): "Word of the Wyvern, +1."
  const word = gbWordTalkLine(merchant, actor);
  const mood = value ? `<b>${gbEscapeHtml(game.i18n.localize(gbStandingBand(value)))}</b>${effect ? `: ${gbEscapeHtml(effect)}` : ""}`
    : gbEscapeHtml(gbT("Counter.NewHere"));
  const keeper = shop.keeper?.name ? gbT("Counter.KeeperAt", { keeper: shop.keeper.name, shop: merchant.name }) : merchant.name;
  const odds = judge ? `
      <div class="gb-counter-judge">
        <label for="${judge.dcId}">${gbT("Counter.Field.DC")}</label>
        <input id="${judge.dcId}" type="number" name="dc" value="${judge.dc}" min="1" max="40">
        <label for="${judge.skillId}">${gbT("Counter.Field.Skill")}</label>
        <select id="${judge.skillId}" name="skill">${judge.skillsHtml}</select>
      </div>
      <div class="gb-counter-line"><span class="gb-counter-k">${gbT("Counter.Odds")}</span><span class="gb-counter-odds" data-gb-odds>${gbEscapeHtml(gbCounterOddsText(actor, judge.skill, judge.dc))}</span></div>
      ${judge.manner ? `<p class="hint">${judge.manner}</p>` : ""}`
    : `<div class="gb-counter-line"><span class="gb-counter-k">${gbT("Counter.Odds")}</span><span class="hint">${gbT(game.user?.isGM ? "Counter.YouSet" : "Counter.GmSets")}</span></div>`;
  return `
    <div class="grand-bazaar gb-haggle-prompt gb-counter gb-counter-${mode === "steal" ? "steal" : "haggle"}">
      <div class="gb-counter-who"><span>${gbEscapeHtml(actor?.name ?? "")}</span><span>${gbEscapeHtml(keeper)}</span></div>
      <div class="gb-counter-top"><div class="gb-counter-tag">${thing}</div></div>
      <div class="gb-counter-line"><span class="gb-counter-k">${gbT("Counter.Mood")}</span><span class="gb-mood" aria-hidden="true">${cells}</span><span class="gb-counter-mood">${mood}</span></div>
      ${word ? `<p class="gb-counter-word">${gbEscapeHtml(word)}</p>` : ""}
      ${odds}
      ${warn ? `<p class="gb-report-warn">${warn}</p>` : ""}
      ${stakes ? `<p class="hint">${stakes}</p>` : ""}
    </div>`;
}

/**
 * "Persuasion +6 against DC 14: needs 8 or better, about 65%."
 * @param {Actor} actor
 * @param {string} skill
 * @param {number} dc
 */
function gbCounterOddsText(actor, skill, dc) {
  const total = Number(foundry.utils.getProperty(actor, `system.skills.${skill}.total`));
  const label = CONFIG.DND5E?.skills?.[skill]?.label ?? skill;
  if (!Number.isFinite(total)) return gbT("Counter.OddsNoMod", { skill: label, dc });
  const o = gbOdds(dc, total);
  const mod = total >= 0 ? `+${total}` : String(total);
  if (o.sure) return gbT("Counter.OddsSure", { skill: label, mod, dc });
  if (o.never) return gbT("Counter.OddsNever", { skill: label, mod, dc });
  return gbT("Counter.OddsLine", { skill: label, mod, dc, needs: o.needs, pct: o.pct });
}

/**
 * Keep the odds line true as the GM changes the DC or the skill. Passed as a DialogV2's render callback.
 * @param {HTMLElement} root
 * @param {Actor} actor
 */
function gbWireCounterOdds(root, actor) {
  const el = root?.querySelector?.("[data-gb-odds]");
  const dc = root?.querySelector?.('input[name="dc"]');
  const skill = root?.querySelector?.('select[name="skill"]');
  if (!el || !dc || !skill) return;
  const redo = () => { el.textContent = gbCounterOddsText(actor, skill.value, Number(dc.value) || 0); };
  dc.addEventListener("input", redo);
  skill.addEventListener("change", redo);
}

/** The DialogV2 options every counter shares: the paper look and the odds kept true. */
function gbCounterDialogOptions(actor) {
  return {
    classes: ["grand-bazaar", "gb-dialog", "gb-counter-window"],
    position: { width: 440 },
    render: (event, dialog) => { try { gbWireCounterOdds(dialog?.element ?? event?.target?.element, actor); } catch { /* the odds stay as drawn */ } }
  };
}

/* ---------- III. One account book: the three ledgers as tabs of one book ---------- */

/** The book's three sections, in order. Each is still its own window; the strip moves between them in place. */
const GB_BOOK_TABS = Object.freeze([
  { key: "market", label: "GRAND-BAZAAR.Book.Tab.Market", is: (app) => typeof GBMarketLedger === "function" && app instanceof GBMarketLedger,
    open: () => new GBMarketLedger().render(true) },
  { key: "treasure", label: "GRAND-BAZAAR.Book.Tab.Treasure", is: (app) => typeof GBTreasureLedger === "function" && app instanceof GBTreasureLedger,
    open: () => new GBTreasureLedger().render(true) },
  { key: "workshop", label: "GRAND-BAZAAR.Book.Tab.Workshop", is: (app) => typeof GBCommissionLedger === "function" && app instanceof GBCommissionLedger,
    open: () => gbOpenLedger() }
]);

/**
 * The tab strip under a ledger's plate (III, owner's pick A): Market, Treasure, Workshop. GM only: a player's
 * workshop ledger is their own work and has no book around it.
 * @param {ApplicationV2} app
 * @param {HTMLElement} element
 */
function gbBookTabs(app, element) {
  if (!game.user?.isGM) return;
  const here = GB_BOOK_TABS.find(t => t.is(app));
  if (!here) return;
  const root = element instanceof HTMLElement ? element : app.element;
  const header = root?.querySelector?.(":scope > .window-header");
  if (!header) return;
  root.classList.add("gb-book");
  let nav = root.querySelector(":scope > .gb-book-tabs");
  if (!nav) {
    nav = document.createElement("nav");
    nav.className = "gb-book-tabs";
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", game.i18n.localize("GRAND-BAZAAR.Book.Name"));
    header.after(nav);
  }
  // The page the tabs show (0.180.0): the window's content, named so a tab can point at it.
  const content = root.querySelector(":scope > .window-content");
  if (content) {
    content.id ||= `${app.id}-book-page`;
    content.setAttribute("role", "tabpanel");
    content.setAttribute("aria-labelledby", `${app.id}-book-tab`);
  }
  nav.replaceChildren(...GB_BOOK_TABS.map(t => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `gb-book-tab${t === here ? " gb-on" : ""}`;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", t === here ? "true" : "false");
    if (t === here) b.id = `${app.id}-book-tab`;
    b.textContent = game.i18n.localize(t.label);
    if (t !== here) b.addEventListener("click", () => gbTurnToBookTab(app, t));
    return b;
  }));
  gbWireTabStrip(nav, { name: "book", panelId: content?.id ?? "" });
}

/** Turn to another section of the book: the same place on screen, the other ledger. */
async function gbTurnToBookTab(app, tab) {
  const { left, top, width } = app.position ?? {};
  await app.close({ animate: false });
  const opened = await tab.open();
  const target = opened?.setPosition ? opened : [...foundry.applications.instances.values()].find(a => tab.is(a));
  target?.setPosition?.({ left, top, width });
  gbRiffle(target);
}

/**
 * A few leaves flick past as the book turns to another section (the owner's pick C, 2026-11-26), with a page's sound.
 * Laid over the content and taken away when done; never with Motion off.
 * @param {ApplicationV2} app
 */
function gbRiffle(app) {
  const content = app?.element?.querySelector?.(":scope > .window-content");
  if (typeof gbSound === "function") gbSound("page");
  if (!content || gbCalm()) return;
  const leaves = document.createElement("div");
  leaves.className = "gb-riffle";
  leaves.setAttribute("aria-hidden", "true");
  leaves.innerHTML = "<i></i><i></i><i></i>";
  content.append(leaves);
  setTimeout(() => leaves.remove(), 700);
}

Hooks.on("renderApplicationV2", (app, element) => {
  try { gbBookTabs(app, element); }
  catch (err) { console.error("Angel's Emporium | the account book's tabs failed:", err); }
});

Object.assign(globalThis, { GB_BOOK_TABS });

/* ---------- IV. The WANTED poster ---------- */

/** The steps' words, as literal keys (the lang check reads them). */
const GB_POSTER_STEP_KEYS = Object.freeze({ posted: "Poster.Step.Posted", wanted: "Poster.Step.Wanted", turnin: "Poster.Step.TurnIn", paid: "Poster.Step.Paid" });

/** A bounty's five steps, in words, for the window's strip. */
function gbBountyStepsView(bounty) {
  return gbBountySteps(bounty).steps.map(st => ({
    state: st.state,
    label: st.key === "slain" ? (st.limit ? gbT("Poster.Step.SlainOf", { slain: st.count, limit: st.limit })
      : gbCount("Poster.Step.Slain", st.count))
      : st.key === "paid" && st.count ? gbCount("Poster.Step.PaidN", st.count)
      : gbT(GB_POSTER_STEP_KEYS[st.key])
  }));
}

/**
 * A bounty card in chat drawn as the poster (IV, owner's pick A): WANTED at the head, what it is for, the line, and
 * PAID stamped across it once the shop has paid.
 * @param {{what: string, lines: string[], paid?: boolean, extra?: string}} a
 */
function gbPosterCardHtml({ what = "", lines = [], paid = false, extra = "" }) {
  return `<div class="grand-bazaar-report gb-bounty-card gb-poster-card${paid ? " is-paid" : ""}">`
    + `<div class="gb-poster-card-w">${gbEscapeHtml(gbT("Poster.Wanted"))}</div>`
    + (what ? `<div class="gb-poster-card-what">${gbEscapeHtml(what)}</div>` : "")
    + lines.map(l => `<div>${gbEscapeHtml(l)}</div>`).join("")
    + extra
    + (paid ? `<span class="gb-poster-card-stamp">${gbEscapeHtml(gbT("Poster.PaidStamp"))}</span>` : "")
    + `</div>`;
}

/* ---------- VI. A sample beside the form ---------- */

/** The fields that change what a sample would be: touching one makes the sample stale. */
const GB_SAMPLE_FIELDS = Object.freeze(["theme", "settingPack", "level", "wealth", "count", "pileKind"]);

/**
 * Draw one sample of what Generate would make with the form as it stands, and write its seed into the form, so the
 * shop then made is the one shown (VI, owner's pick A, 2026-11-26).
 * @param {ApplicationV2} app  the Generate window
 */
async function gbDrawShopSample(app) {
  const form = app.element instanceof HTMLFormElement ? app.element : app.element?.querySelector?.("form");
  if (!form) return;
  const data = new foundry.applications.ux.FormDataExtended(form).object;
  const seed = foundry.utils.randomID();
  const panel = form.querySelector("[data-gb-sample]");
  panel?.classList.add("is-drawing");
  try {
    const pack = gbAllPacks().find(p => p.id === data.settingPack) ?? gbActivePack();
    const theme = gbApplyPack(gbResolveTheme(data.theme, gbSetting("themeOverrides", {})), pack);
    if (!theme) return;
    const dials = gbDialsFromForm({ ...data, seed });
    const { entries } = await gbBuildCatalog({ includeSpells: !!theme.scrolls, settingPack: pack });
    const plan = gbGenerateStock({ theme, dials, catalog: entries, vocab: gbActiveVocab(pack) });
    const loot = (data.pileKind ?? app.pileKind) !== "merchant";
    const nameOf = new Map(entries.map(e => [e?.uuid, e?.name]));
    const names = plan.entries.map(e => nameOf.get(e?.uuid) ?? e?.name).filter(Boolean);
    app.sample = {
      seed, key: gbSampleKey(data),
      name: String(data.shopName ?? "").trim() || plan.name || "",
      keeper: loot ? "" : plan.keeper?.name ?? "",
      lines: names.slice(0, 5), more: Math.max(0, names.length - 5), purseGp: loot ? null : plan.currencyGp ?? null, empty: !names.length
    };
    const seedField = form.querySelector('input[name="seed"]');
    if (seedField) seedField.value = seed;
    gbFillSample(panel, app.sample);
  } catch (err) {
    console.error("Angel's Emporium | the sample could not be drawn:", err);
  } finally {
    panel?.classList.remove("is-drawing");
  }
}

/**
 * The same for a settlement: its name and its trades, which is what the seed decides before any shop is stocked.
 * @param {ApplicationV2} app  the Build a settlement window
 */
async function gbDrawTownSample(app) {
  const form = app.element instanceof HTMLFormElement ? app.element : app.element?.querySelector?.("form");
  if (!form) return;
  const data = new foundry.applications.ux.FormDataExtended(form).object;
  const seed = `${Date.now()}`;
  const pack = gbAllPacks().find(p => p.id === data.settingPack) ?? gbActivePack();
  const rng = gbMakeRng(`settlement:${seed}`);
  const name = String(data.name ?? "").trim() || gbUnusedSettlementName(gbActiveVocab(pack), seed, null);
  const available = gbThemesOfKind(gbAllThemes(gbSetting("themeOverrides", {})), "shop").map(t => t.id);
  const trades = gbSettlementTrades(data.wealth ?? "town", rng, { count: Number(data.count) || null, available, plans: gbSettlementPlans() });
  const label = (id) => { try { return gbResolveTheme(id, gbSetting("themeOverrides", {}))?.label ?? id; } catch { return id; } };
  app.sample = { seed, key: gbSampleKey(data), name, keeper: "", lines: trades.map(label), more: 0, purseGp: null, empty: !trades.length };
  const seedField = form.querySelector('input[name="seed"]');
  if (seedField) seedField.value = seed;
  gbFillSample(form.querySelector("[data-gb-sample]"), app.sample);
}

/** What the sample was drawn from, to tell when the form has moved on. */
function gbSampleKey(data) {
  return GB_SAMPLE_FIELDS.map(k => String(data?.[k] ?? "")).join("|");
}

/** Write a sample into its panel. */
function gbFillSample(panel, sample) {
  const body = panel?.querySelector?.(".gb-sample-body");
  if (!body) return;
  if (!sample) { body.innerHTML = `<p class="hint">${gbEscapeHtml(gbT("Sample.Prompt"))}</p>`; return; }
  if (sample.empty) { body.innerHTML = `<p class="gb-report-warn">${gbEscapeHtml(gbT("Sample.Nothing"))}</p>`; return; }
  const list = sample.lines.join(" · ") + (sample.more ? ` ${gbCount("Sample.More", sample.more)}` : "");
  body.innerHTML = `<b class="gb-sample-name">${gbEscapeHtml(sample.name)}</b>`
    + (sample.keeper ? `<span class="hint">${gbEscapeHtml(gbT("Page.KeptBy", { keeper: sample.keeper }))}</span>` : "")
    + `<span class="gb-sample-lines">${gbEscapeHtml(list)}</span>`
    + (sample.purseGp != null ? `<span class="hint">${gbEscapeHtml(gbT("Sample.Till", { gp: gbMoneyText(sample.purseGp) }))}</span>` : "");
  const button = panel.querySelector("[data-action]");
  if (button) button.textContent = gbT("Sample.Another");
}

/**
 * After a render: show the kept sample, and drop it (and the seed it wrote) once a field that shapes it changes.
 * @param {ApplicationV2} app
 */
function gbWireSample(app) {
  const form = app.element instanceof HTMLFormElement ? app.element : app.element?.querySelector?.("form");
  const panel = form?.querySelector?.("[data-gb-sample]");
  if (!panel) return;
  if (app.sample) gbFillSample(panel, app.sample);
  form.addEventListener("change", (event) => {
    if (!app.sample || !GB_SAMPLE_FIELDS.includes(event.target?.name)) return;
    const seedField = form.querySelector('input[name="seed"]');
    if (seedField?.value === app.sample.seed) seedField.value = "";
    app.sample = null;
    gbFillSample(panel, null);
    const button = panel.querySelector("[data-action]");
    if (button) button.textContent = gbT("Sample.Show");
  });
}

/* ---------- VII. One job ticket ---------- */

/** The trail's words, as literal keys. */
const GB_JOB_STEP_KEYS = Object.freeze({
  fallen: "Job.Step.Fallen", cut: "Job.Step.Cut", carried: "Job.Step.Carried",
  quoted: "Job.Step.Quoted", atwork: "Job.Step.AtWork", ready: "Job.Step.Ready"
});

/** Each crafting window, the step it is, and what comes next there. Looked up by class name, which never minifies here. */
const GB_JOB_WINDOWS = Object.freeze({
  GBBodiesWindow: { step: "fallen", next: "Job.Next.Fallen" },
  GBHarvestGate: { step: "fallen", next: "Job.Next.Fallen" },
  GBHarvestFallen: { step: "fallen", next: "Job.Next.Fallen" },
  GBHarvestAsk: { step: "cut", next: "Job.Next.Cut" },
  GBHarvestDialog: { step: "cut", next: "Job.Next.Cut" },
  GBWorkbench: { step: "carried", next: "Job.Next.Carried" },
  GBCommissionPanel: { step: "quoted", next: "Job.Next.Quoted" }
});

/** The trail as markup: a row of steps, this one lit. */
function gbJobTrailHtml(now) {
  return gbJobTrail(now).map(st => `<span class="gb-bounty-step-${st.state}">${gbEscapeHtml(gbT(GB_JOB_STEP_KEYS[st.key]))}</span>`).join("");
}

/**
 * The job ticket's strip under a crafting window's plate (VII, owner's pick A, 2026-11-26): the whole road from a
 * fallen creature to a finished piece, this window's step lit, and one line on what comes next.
 * @param {ApplicationV2} app
 * @param {HTMLElement} element
 */
function gbJobStrip(app, element) {
  const spot = GB_JOB_WINDOWS[app?.constructor?.name];
  if (!spot) return;
  const root = element instanceof HTMLElement ? element : app.element;
  const header = root?.querySelector?.(":scope > .window-header");
  if (!header) return;
  let strip = root.querySelector(":scope > .gb-job-strip");
  if (!strip) {
    strip = document.createElement("div");
    strip.className = "gb-job-strip";
    strip.setAttribute("aria-label", game.i18n.localize("GRAND-BAZAAR.Job.Name"));
    header.after(strip);
  }
  strip.innerHTML = `<span class="gb-bounty-steps">${gbJobTrailHtml(spot.step)}</span><span class="gb-job-next">${gbEscapeHtml(gbT(spot.next))}</span>`;
}

Hooks.on("renderApplicationV2", (app, element) => {
  try { gbJobStrip(app, element); }
  catch (err) { console.error("Angel's Emporium | the job ticket's strip failed:", err); }
});

Object.assign(globalThis, { GB_JOB_WINDOWS });

(globalThis.GB_RAN ??= new Set()).add("scripts/trade-ui.js");
