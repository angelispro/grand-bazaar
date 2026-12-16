/**
 * grand-bazaar | workshop-ui.js
 *
 * Make your own (0.138.0, the owner's look C): one window that walks a GM
 * from what they want to a saved shop theme or imported recipes, with any LLM
 * in the middle. Say what you want; copy the prompt it builds; paste the
 * LLM's answer; see it checked (the theme editor's own checks, a test shelf
 * from this world's compendiums, the recipes file's own reader); save.
 * Nothing is written before the Save press, and nothing is sent anywhere.
 */

const { ApplicationV2: GBWorkshopAppV2, HandlebarsApplicationMixin: GBWorkshopHbs } = foundry.applications.api;

/** The rules edition a prompt names: the world's own. */
function gbWorkshopRules() {
  try { return gbCurrentRuleset() === "legacy" ? "2014" : "2024"; } catch { return "2024"; }
}

/**
 * The prompt for what the GM is making, in this world.
 * @param {"theme"|"recipes"} kind
 * @param {string} want
 * @returns {string}
 */
function gbWorkshopPrompt(kind, want) {
  if (kind === "recipes") {
    return gbWorkshopRecipesPrompt({ rules: gbWorkshopRules(), want, parts: gbRecipeFileKnownParts(), tools: [...GB_DND5E_TOOL_IDS] });
  }
  return gbWorkshopThemePrompt({ sw5e: gbIsSw5e(), rules: gbWorkshopRules(), want });
}

/**
 * The shop types this world's game ships, by id: a theme of the GM's under one
 * of them is saved as "<id>-own". The other game's are not in the way: a
 * fantasy GM's "outfitter" stays theirs (review, 0.138.0; gbResolveTheme lets
 * a GM's own type win over the other game's).
 * @returns {string[]}
 */
function gbWorkshopShippedIds() {
  return [...new Set(gbThemeRegistry().map(t => t.id))];
}

/**
 * Read and check a pasted theme: what is wrong with it, what to look at, and
 * a test shelf drawn from this world's compendiums (a town at level 5). Writes
 * nothing.
 *
 * @param {string} text  the LLM's answer
 * @returns {Promise<{ok: boolean, lines: Array<{tone: string, text: string}>, missing: string[], shelf: object|null, id: string, theme: object|null}>}
 */
async function gbWorkshopCheckTheme(text) {
  try {
    return await gbWorkshopCheckThemeNow(text);
  } catch (err) {
    console.warn("Angel's Emporium | the workshop could not check the theme:", err);
    return { ok: false, lines: [{ tone: "bad", text: String(err?.message ?? err) }], missing: [], shelf: null, id: "", theme: null };
  }
}

async function gbWorkshopCheckThemeNow(text) {
  const read = gbReadThemeReply(text);
  if (!read.theme) return { ok: false, lines: [{ tone: "bad", text: read.reason }], missing: [], shelf: null, id: "", theme: null };
  const theme = read.theme;
  let catalog = [];
  try {
    catalog = (await gbBuildCatalog({ includeSpells: false, settingPack: gbActivePack() }))?.entries ?? [];
  } catch (err) {
    console.warn("Angel's Emporium | the workshop could not read the compendiums:", err);
  }
  const shippedIds = gbWorkshopShippedIds();
  // The module's own goods are always there; a shelf is drawn only when some
  // compendium could be read too (review, 0.138.0).
  const readable = catalog.some(e => e.packId !== "grand-bazaar");
  const check = gbCheckWorkshopTheme(theme, { shippedIds, catalogNames: null });
  if (check.problems.length) {
    return { ok: false, lines: [...check.problems.map(p => ({ tone: "bad", text: p })), { tone: "bad", text: gbT("Workshop.Report.Fix") }],
      missing: [], shelf: null, id: check.id, theme };
  }
  const words = Object.keys(theme.keywords?.boost ?? {});
  const lines = [{ tone: "ok", text: gbT("Workshop.Report.ThemeOk", {
    label: String(theme.label ?? check.id), types: (theme.itemTypes ?? []).join(", "), words: words.length ? words.join(", ") : "-" }) }];
  for (const warning of check.warnings) lines.push({ tone: "warn", text: warning });
  let shelf = null;
  let missing = [];
  if (!readable) {
    lines.push({ tone: "warn", text: gbT("Workshop.Report.NoShelf") });
  } else {
    const resolved = gbResolveTheme(check.id, { [check.id]: { ...theme, id: check.id, custom: true } });
    const plan = gbGenerateStock({ theme: resolved, catalog, vocab: gbActiveVocab(),
      dials: { level: 5, wealth: "town", count: null, buyMod: resolved.buyMod ?? 1, sellMod: resolved.sellMod ?? 0.5, seed: `workshop:${check.id}` } });
    const byUuid = new Map(catalog.map(e => [e.uuid, e]));
    const drawn = plan.entries.filter(e => !e.isService).map(e => byUuid.get(e.uuid)?.name).filter(Boolean);
    // What the theme looks for hardest first, so the GM sees their words on the shelf (0.139.0).
    const boost = Object.entries(theme.keywords?.boost ?? {});
    const pull = (name) => Math.max(0, ...boost.filter(([w]) => name.toLowerCase().includes(String(w).toLowerCase())).map(([, n]) => Number(n) || 0));
    const names = drawn.map((name, i) => ({ name, i, n: pull(name) })).sort((a, b) => b.n - a.n || a.i - b.i).map(x => x.name);
    shelf = { count: names.length, names: names.slice(0, 6) };
    // Missing as the shelf itself found them: its own name matching (review, 0.138.0).
    missing = [...(plan.report?.unresolvedSignatures ?? [])];
    lines.push(names.length
      ? { tone: "ok", text: gbCount("Workshop.Report.Shelf", names.length, { names: names.slice(0, 6).join(", ") }) }
      : { tone: "warn", text: gbT("Workshop.Report.EmptyShelf") });
  }
  if (missing.length) lines.push({ tone: "warn", text: gbT("Workshop.Report.Missing", { names: missing.join(", ") }) });
  return { ok: true, lines, missing, shelf, id: check.id, theme };
}

/**
 * Save a checked theme as the GM's own shop type. One of theirs with the same
 * id is replaced only after asking.
 *
 * @param {object} theme
 * @param {string} id  the id the check settled on
 * @returns {Promise<string|null>} the id saved under; null when declined
 */
async function gbWorkshopSaveTheme(theme, id) {
  const key = String(id || theme?.id || "").trim();
  if (!key) return null;
  const overrides = foundry.utils.deepClone(gbSetting("themeOverrides", {}) ?? {});
  // Its own entry, never one the object inherits ("constructor", review 0.139.0).
  if (Object.hasOwn(overrides, key)) {
    const yes = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Workshop.Title", icon: "fas fa-wand-magic-sparkles" },
      content: `<p>${gbEscapeHtml(gbT("Workshop.Replace", { id: key }))}</p>`,
      rejectClose: false
    });
    if (!yes) return null;
  }
  // Its name, shop names and descriptions as plain text: a shop's description
  // is shown as HTML, and an LLM's answer may carry markup (review, 0.138.0).
  // Tags go, then any < or > left of a broken one ("<img src=x", review 0.139.1):
  // "<&>" is an ampersand.
  const plain = (v) => typeof v === "string" ? v.replace(/<\/?[a-z][^>]*>/gi, "").replace(/[<>]/g, "").replace(/\s{2,}/g, " ").trim() : v;
  const clean = structuredClone(theme);
  if (typeof clean.label === "string") clean.label = plain(clean.label);
  for (const list of ["patterns", "descriptions"]) {
    if (Array.isArray(clean.naming?.[list])) clean.naming[list] = clean.naming[list].map(plain);
  }
  overrides[key] = { ...clean, id: key, custom: true, ...(gbIsSw5e() ? { game: "sw5e" } : {}) };
  await game.settings.set(GB_ID, "themeOverrides", overrides);
  return key;
}

/**
 * Check a pasted recipes file line by line. Writes nothing.
 * @param {string} text
 * @returns {{ok: boolean, lines: Array<{tone: string, text: string}>}}
 */
function gbWorkshopCheckRecipes(text) {
  const read = gbParseRecipeFile(gbTrimRecipeReply(text), { knownParts: gbRecipeFileKnownParts(), knownTools: GB_DND5E_TOOL_IDS });
  if (read.problems.length) {
    return { ok: false, lines: [...read.problems.map(p => ({ tone: "bad", text: gbT("RecipeFile.Line", { line: p.line, reason: p.reason }) })),
      { tone: "bad", text: gbT("Workshop.Report.Fix") }] };
  }
  const what = [read.parts.length ? gbCount("RecipeFile.Parts", read.parts.length) : "",
    read.items.length ? gbCount("RecipeFile.Items", read.items.length) : "",
    read.recipes.length ? gbCount("RecipeFile.Recipes", read.recipes.length) : ""].filter(Boolean);
  if (!what.length) return { ok: false, lines: [{ tone: "warn", text: gbT("Workshop.Report.RecipesEmpty") }] };
  return { ok: true, lines: [{ tone: "ok", text: gbT("Workshop.Report.RecipesOk", { what: gbListWords(what) }) }] };
}

/**
 * Import pasted recipes the way Import recipes imports a file, under a name
 * of the day.
 * @param {string} text
 * @returns {Promise<{ok: boolean, lines: string[]}|null>}
 */
async function gbWorkshopImportRecipes(text) {
  const file = gbTrimRecipeReply(text);
  // Named for what it holds: a second set never replaces the first (review).
  const name = gbRecipeImportName("Workshop", file);
  return gbRecipeFileReport(await gbImportRecipeFile(file, name), name);
}

/**
 * The tutorial's five steps (0.139.0, the owner's look C): what each is
 * called, the control its bubble points at, and what the bubble says, for a
 * shop and for recipes. The same words as the guide's Tutorial page.
 */
const GB_WORKSHOP_TOUR = Object.freeze([
  { name: "Workshop.Tour.Name.Idea", target: 'textarea[name="want"]',
    text: { theme: "Workshop.Tour.Step1", recipes: "Workshop.Tour.Step1Recipes" } },
  { name: "Workshop.Tour.Name.Prompt", target: 'textarea[name="prompt"]',
    text: { theme: "Workshop.Tour.Step2", recipes: "Workshop.Tour.Step2" } },
  { name: "Workshop.Tour.Name.Answer", target: '[data-action="check"]',
    text: { theme: "Workshop.Tour.Step3", recipes: "Workshop.Tour.Step3" } },
  { name: "Workshop.Tour.Name.Check", target: ".gb-ws-report",
    text: { theme: "Workshop.Tour.Step4", recipes: "Workshop.Tour.Step4Recipes" } },
  { name: "Workshop.Tour.Name.Save", target: '[data-action="save"]',
    text: { theme: "Workshop.Tour.Step5", recipes: "Workshop.Tour.Step5Recipes" } }
]);

class GBWorkshop extends GBWorkshopHbs(GBWorkshopAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-workshop",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Workshop.Title", icon: "fas fa-wand-magic-sparkles", resizable: true },
    position: { width: 760, height: 700 },
    classes: ["grand-bazaar", "gb-dialog", "gb-workshop"],
    actions: {
      kind: GBWorkshop.#onKind,
      tour: GBWorkshop.#onTour,
      tourNext: GBWorkshop.#onTourNext,
      tourBack: GBWorkshop.#onTourBack,
      tourLeave: GBWorkshop.#onTourLeave,
      copy: GBWorkshop.#onCopy,
      check: GBWorkshop.#onCheck,
      optional: GBWorkshop.#onOptional,
      save: GBWorkshop.#onSave,
      openThemes: GBWorkshop.#onOpenThemes,
      generate: GBWorkshop.#onGenerate
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/workshop.hbs" } };

  /** What is being made, the GM's words, the LLM's answer, and what came of it. */
  kind = "theme";
  want = "";
  reply = "";
  report = null;
  copied = false;
  savedId = null;
  /** The tutorial, while it runs: its step (1 to 5) and whether step 5's save is done. */
  tour = null;
  /** The kind the words were typed for: a shop idea is no recipe (found live, 0.139.0). */
  wantKind = null;
  /** The words typed for each kind, kept when the other is chosen (review, 0.139.0). */
  wants = {};

  /**
   * Make the other kind: its own words back if any were typed for it; in the
   * tutorial, the tutorial again for that kind.
   * @param {"theme"|"recipes"} kind
   */
  switchKind(kind) {
    if (!kind || kind === this.kind) return;
    this.wants[this.kind] = { want: this.want, wantKind: this.wantKind };
    this.kind = kind;
    const kept = this.wants[kind];
    if (kept?.wantKind === kind) { this.want = kept.want; this.wantKind = kind; }
    // Words typed for the other kind are no request for this one; they wait
    // for it to come back (review, 0.139.1).
    else if (this.wantKind && this.wantKind !== kind) { this.want = ""; this.wantKind = null; }
    this.report = null;
    this.savedId = null;
    this.copied = false;
    if (this.tour) { this.startTour(); return; }
    this.render();
  }

  /** The suggestion for the kind on screen: it belongs to that kind, as typed words do (review, 0.139.0). */
  suggest() {
    this.want = gbWorkshopSuggestion(this.kind);
    this.wantKind = this.kind;
  }

  /** The GM typed their words, for the kind on screen. */
  wantTyped(text) {
    this.want = String(text ?? "");
    this.wantKind = this.kind;
  }

  /** The answer was edited: a check of the old one no longer stands (review, 0.138.0). */
  replyEdited(text) {
    this.reply = String(text ?? "");
    this.report = null;
    // In the tutorial an answer changed after its check is checked again (review, 0.139.0).
    if (this.tour && !this.tour.saved && this.tour.step > 4) this.tour.step = 4;
  }

  /**
   * The tutorial: five steps with Next, from the GM's own words (or a
   * suggestion that fits the world) to a saved shop type or imported recipes.
   * Grand Bazaar writes the answer in the LLM's place, so nothing is copied.
   */
  startTour() {
    if (!this.want.trim() || (this.wantKind && this.wantKind !== this.kind)) this.suggest();
    this.reply = "";
    this.report = null;
    this.savedId = null;
    this.copied = false;
    this.tour = { step: 1, saved: false };
    this.render();
  }

  /** Next: each step does what its bubble says, then the next one shows. */
  async tourNext() {
    const tour = this.tour;
    if (!tour) return;
    const theme = this.kind === "theme";
    switch (tour.step) {
      case 1:
        if (!this.want.trim()) this.suggest();
        tour.step = 2;
        break;
      case 2:
        // The LLM's part: an answer written from the GM's words. Written again
        // only for new words or an answer left as written: Back and Next keeps
        // the GM's edits (review, 0.139.0).
        if (!this.reply.trim() || this.reply === tour.practice || this.want !== tour.practiceWant) {
          this.reply = theme ? gbPracticeThemeReply(this.want) : gbPracticeRecipesReply(this.want);
          this.report = null;
          tour.practice = this.reply;
          tour.practiceWant = this.want;
        }
        tour.step = 3;
        break;
      case 3:
        this.report = theme ? await gbWorkshopCheckTheme(this.reply) : gbWorkshopCheckRecipes(this.reply);
        tour.step = 4;
        break;
      case 4:
        // Checked again unless its check stands: edited since, failed, or a
        // save that came back with problems (review, 0.139.1); a failing one stays here.
        if (!this.report?.ok) this.report = theme ? await gbWorkshopCheckTheme(this.reply) : gbWorkshopCheckRecipes(this.reply);
        if (theme && this.report?.ok && this.report.missing?.length) {
          this.reply = JSON.stringify(gbMarkSignaturesOptional(this.report.theme, this.report.missing), null, 2);
          this.report = await gbWorkshopCheckTheme(this.reply);
        }
        if (this.report?.ok) tour.step = 5;
        break;
      case 5:
        if (tour.saved) { this.tour = null; break; }
        // Not checked, or the save came back with problems: back to the check (review, 0.139.0).
        if (!this.report?.ok) { tour.step = 4; return this.tourNext(); }
        const label = String(this.report?.theme?.label ?? "");
        if (await this.saveNow()) { tour.saved = true; tour.savedLabel = label; }
        else if (!this.report?.ok) tour.step = 4;
        break;
      default:
        this.tour = null;
    }
    this.render();
  }

  /** Back one step; never before the first. */
  async tourBack() {
    if (!this.tour) return;
    this.tour.step = Math.max(1, this.tour.step - 1);
    this.render();
  }

  /** Leave the tutorial; what it filled in stays, for a normal run. */
  leaveTour() {
    this.tour = null;
    this.render();
  }

  /** Save the checked theme, or import the checked recipes. True when done. */
  async saveNow() {
    // The check as it stood when Save was pressed: an edit while its question
    // is open clears this.report (review, 0.139.1: it threw after saving).
    const report = this.report;
    if (!report?.ok) { gbWarn("Workshop.CheckFirst"); return false; }
    if (this.kind === "theme") {
      const id = await gbWorkshopSaveTheme(report.theme, report.id);
      if (!id) return false;
      this.savedId = id;
      gbInfo("Workshop.Saved", { label: String(report.theme.label ?? id), id });
      return true;
    }
    const got = await gbWorkshopImportRecipes(this.reply);
    if (!got) return false;
    this.report = { ok: got.ok, lines: got.lines.map(text => ({ tone: got.ok ? "ok" : "bad", text })) };
    if (got.ok) this.savedId = "recipes";
    return got.ok;
  }

  /** What the tutorial's bubble shows at its step. */
  tourContext() {
    const tour = this.tour;
    if (!tour) return null;
    const step = GB_WORKSHOP_TOUR[tour.step - 1];
    const theme = this.kind === "theme";
    const done = tour.step === 5 && tour.saved;
    const missing = theme && tour.step === 4 && (this.report?.missing?.length ?? 0) > 0;
    const failed = tour.step === 4 && this.report && !this.report.ok;
    // Recipes with no creature named make no part: none is promised (review, 0.139.0).
    const doneKey = theme ? "Workshop.Tour.Done" : /^\s*part:/im.test(this.reply) ? "Workshop.Tour.DoneRecipes" : "Workshop.Tour.DoneRecipesNoPart";
    const edited = tour.step === 4 && !this.report;
    const key = done ? doneKey : failed ? "Workshop.Tour.Step4Fix" : edited ? "Workshop.Tour.Edited"
      : missing ? "Workshop.Tour.Step4Missing" : step.text[this.kind] ?? step.text.theme;
    return {
      step: tour.step,
      of: gbT("Workshop.Tour.Of", { n: tour.step, total: GB_WORKSHOP_TOUR.length }),
      target: done && theme ? '[data-action="generate"]' : step.target,
      text: gbT(key, { label: tour.savedLabel ?? String(this.report?.theme?.label ?? "") }),
      canBack: tour.step > 1 && !done,
      next: gbT(done ? "Workshop.Tour.Finish" : tour.step === 5 ? (theme ? "Workshop.Save.Theme" : "Workshop.Save.Recipes")
        : tour.step === 3 ? "Workshop.Check" : "Workshop.Tour.Next")
    };
  }

  async _prepareContext() {
    const sw5e = gbIsSw5e();
    const kinds = [{ id: "theme", label: gbT("Workshop.Kind.Theme") },
      ...(sw5e ? [] : [{ id: "recipes", label: gbT("Workshop.Kind.Recipes") }])];
    if (!kinds.some(k => k.id === this.kind)) this.kind = "theme";
    const theme = this.kind === "theme";
    const checked = !!this.report?.ok;
    return {
      kind: this.kind,
      kinds: kinds.map(k => ({ ...k, on: k.id === this.kind })),
      isTheme: theme,
      want: this.want,
      wantHint: gbT(theme ? "Workshop.Want.Theme" : "Workshop.Want.Recipes"),
      prompt: gbWorkshopPrompt(this.kind, this.want),
      reply: this.reply,
      report: this.report,
      canOptional: theme && checked && (this.report?.missing?.length ?? 0) > 0,
      canSave: checked && !this.savedId,
      saveLabel: gbT(theme ? "Workshop.Save.Theme" : "Workshop.Save.Recipes"),
      saved: !!this.savedId,
      savedTheme: theme && !!this.savedId,
      tour: this.tourContext(),
      // In the tutorial the rail is its five steps, each ticked once passed.
      steps: this.tour
        ? GB_WORKSHOP_TOUR.map((s, i) => ({ n: i + 1, label: gbT(s.name),
          done: i + 1 < this.tour.step || (i === 4 && this.tour.saved), on: i + 1 === this.tour.step }))
        : [
          { n: 1, label: gbT("Workshop.Step.Want"), done: !!this.want.trim() },
          { n: 2, label: gbT("Workshop.Step.Prompt"), done: this.copied },
          { n: 3, label: gbT("Workshop.Step.Reply"), done: checked },
          { n: 4, label: gbT("Workshop.Step.Save"), done: !!this.savedId }
        ]
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    // Kept as typed, so a render keeps the words; the prompt follows them live.
    root?.querySelector?.('textarea[name="want"]')?.addEventListener("input", (event) => {
      this.wantTyped(event.currentTarget.value);
      const prompt = root.querySelector('textarea[name="prompt"]');
      if (prompt) prompt.value = gbWorkshopPrompt(this.kind, this.want);
    });
    root?.querySelector?.('textarea[name="reply"]')?.addEventListener("input", (event) => {
      const checked = !!this.report;
      const step = this.tour?.step;
      this.replyEdited(event.currentTarget.value);
      if (this.tour && (checked || this.tour.step !== step)) this.refreshTourBubble();
      if (!checked) return;
      // Without a redraw (the caret stays): the old check is greyed and Save waits for a new one.
      root.querySelector('[data-action="save"]')?.setAttribute("disabled", "");
      root.querySelector('.gb-ws-report')?.classList.add("gb-ws-stale");
      root.querySelector('[data-action="optional"]')?.setAttribute("disabled", "");
    });
    // The bubble follows its control when the window or a box is resized (review, 0.139.0).
    this.tourResize?.disconnect();
    this.tourResize = null;
    if (this.tour && typeof ResizeObserver === "function" && root?.querySelector) {
      this.tourResize = new ResizeObserver(() => this.placeTourBubble({ scroll: false }));
      for (const box of root.querySelectorAll(".gb-ws-main, textarea")) this.tourResize.observe(box);
    }
    this.placeTourBubble();
  }

  _onClose(options) {
    this.tourResize?.disconnect();
    this.tourResize = null;
    super._onClose?.(options);
  }

  /** The bubble's words for the step as it now stands, without a redraw (the caret stays in the answer). */
  refreshTourBubble() {
    const root = this.element;
    const bubble = root?.querySelector?.(".gb-tour-bubble");
    const c = this.tourContext();
    if (!bubble || !c) return;
    const text = bubble.querySelector("p");
    if (text) text.innerHTML = `<b class="gb-tour-of">${gbEscapeHtml(c.of)}.</b> ${gbEscapeHtml(c.text)}`;
    const next = bubble.querySelector(".gb-tour-next");
    if (next) next.textContent = c.next;
    // The rail, the ring and the bubble's place follow the step too (review, 0.139.1).
    root.querySelectorAll(".gb-ws-steps li").forEach((li, i) => {
      const done = i + 1 < this.tour.step || (i === 4 && this.tour.saved);
      li.classList.toggle("gb-on", i + 1 === this.tour.step);
      li.classList.toggle("gb-done", done);
      const n = li.querySelector(".gb-ws-n");
      if (n) n.innerHTML = done ? '<i class="fas fa-check"></i>' : String(i + 1);
    });
    root.querySelectorAll(".gb-tour-ring").forEach(el => el.classList.remove("gb-tour-ring"));
    this.placeTourBubble({ scroll: false });
  }

  /** The bubble under the control its step points at, that control ringed and, unless only resized, in view. */
  placeTourBubble({ scroll = true } = {}) {
    const root = this.element;
    const bubble = root?.querySelector?.(".gb-tour-bubble");
    const main = root?.querySelector?.(".gb-ws-main");
    if (!bubble || !main) return;
    const target = main.querySelector(this.tourContext()?.target ?? "");
    if (!target) { bubble.style.top = "8px"; bubble.style.left = "8px"; return; }
    target.classList.add("gb-tour-ring");
    if (scroll) target.scrollIntoView?.({ block: "nearest" });
    const box = target.getBoundingClientRect();
    const frame = main.getBoundingClientRect();
    const left = Math.max(8, Math.min(box.left - frame.left, main.clientWidth - bubble.offsetWidth - 8));
    bubble.style.top = `${box.bottom - frame.top + main.scrollTop + 10}px`;
    bubble.style.left = `${left}px`;
    // Pushed in from the edge, the arrow still points at the control.
    const arrow = Math.max(10, Math.min(box.left - frame.left - left + Math.min(box.width / 2, 24) - 6, bubble.offsetWidth - 24));
    bubble.style.setProperty("--gb-tour-arrow", `${arrow}px`);
    if (scroll) bubble.scrollIntoView?.({ block: "nearest" });
  }

  static #onKind(event, target) {
    this.switchKind(target?.dataset?.kind);
  }

  static #onTour() {
    this.startTour();
  }

  static async #onTourNext() {
    await this.tourNext();
  }

  static async #onTourBack() {
    await this.tourBack();
  }

  static #onTourLeave() {
    this.leaveTour();
  }

  static async #onCopy() {
    const text = gbWorkshopPrompt(this.kind, this.want);
    try {
      if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(text);
      else await navigator.clipboard.writeText(text);
      this.copied = true;
      gbInfo("Workshop.Copied");
    } catch (err) {
      // A browser may refuse the clipboard (a page without focus, found live).
      // The prompt is selected instead, so one keypress copies it, and the
      // window is not redrawn over the selection.
      console.warn("Angel's Emporium | could not copy the prompt:", err);
      const box = this.element?.querySelector?.('textarea[name="prompt"]');
      box?.focus();
      box?.select();
      gbWarn("Workshop.CopyFailed");
      return;
    }
    this.render();
  }

  static async #onCheck() {
    await this.pressCheck();
  }

  /**
   * Check pressed. In the tutorial it is step 3's Next; after the tutorial's
   * save it ends the tutorial, whose last bubble no longer stands (review, 0.139.0).
   */
  async pressCheck() {
    if (this.tour?.step === 3) { await this.tourNext(); return; }
    if (this.tour?.saved) this.tour = null;
    this.report = this.kind === "theme" ? await gbWorkshopCheckTheme(this.reply) : gbWorkshopCheckRecipes(this.reply);
    this.savedId = null;
    // A check that fails at step 5 takes the tutorial back to the check (review, 0.139.1).
    if (this.tour?.step === 5 && !this.report?.ok) this.tour.step = 4;
    this.render();
  }

  /** Mark the signature items no compendium has as optional, then check again. */
  static async #onOptional() {
    if (!this.report?.theme || !this.report.missing?.length) return;
    this.reply = JSON.stringify(gbMarkSignaturesOptional(this.report.theme, this.report.missing), null, 2);
    this.report = await gbWorkshopCheckTheme(this.reply);
    this.render();
  }

  static async #onSave() {
    await this.pressSave();
  }

  /**
   * Save or Import pressed. In the tutorial it is step 5 whenever it is
   * pressed, once (review, 0.139.0: pressed at step 4 the tour went on to ask
   * to save it again, and then whether to replace it).
   */
  async pressSave() {
    if (this.tour) {
      if (this.tour.saved) return;
      if (!this.report?.ok) { gbWarn("Workshop.CheckFirst"); return; }
      this.tour.step = 5;
      await this.tourNext();
      return;
    }
    await this.saveNow();
    this.render();
  }

  static #onOpenThemes() {
    new GBThemeEditor({ themeId: this.savedId && this.kind === "theme" ? this.savedId : undefined }).render(true);
  }

  static #onGenerate() {
    if (!this.savedId || this.kind !== "theme") return;
    const dialog = new GBShopDialog();
    dialog.shopThemeId = this.savedId;
    dialog.render(true);
  }
}

Object.assign(globalThis, { GBWorkshop, gbWorkshopShippedIds });

(globalThis.GB_RAN ??= new Set()).add("scripts/workshop-ui.js");
