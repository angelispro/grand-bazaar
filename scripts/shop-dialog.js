/**
 * grand-bazaar | shop-dialog.js
 *
 * The generate dialog: theme, level, wealth, price and schedule, then a preview
 * before anything is written.
 *
 * The preview is not decoration. A theme crossed with a low tier and a poor
 * settlement can legitimately yield nothing, and finding that out as an empty
 * shop on the canvas is a bad way to learn it. So the pool size is computed and
 * shown, and a zero pool is reported here rather than created and discovered.
 */

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Coerce raw form values into a dials object.
 * Pure and exported, because the clamping rules are worth testing without a UI.
 * @param {object} form
 * @returns {object}
 */
function gbDialsFromForm(form) {
  const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const count = String(form.count ?? "").trim();

  return {
    level: Math.max(1, Math.min(20, Math.floor(num(form.level, 1)))),
    wealth: gbWealthTable()[form.wealth] ? form.wealth : "town",
    count: count === "" ? null : Math.max(1, Math.floor(num(count, 1))),
    buyMod: Math.max(0.01, num(form.buyMod, 1)),
    sellMod: Math.max(0.01, num(form.sellMod, 0.5)),
    // A blank seed means "surprise me", not "use the empty string as a seed",
    // which would make every unseeded shop identical.
    seed: String(form.seed ?? "").trim() || foundry.utils.randomID()
  };
}

/**
 * Read the schedule half of the form.
 * @param {object} form
 * @returns {{hours: object, restock: object}}
 */
function gbScheduleFromForm(form) {
  // A blank or unreadable hour takes the default (9 or 18). Number() never gives null, so the old "?? d" never did,
  // and a blank opening hour became midnight.
  const hour = (v, d) => {
    const n = v === null || v === undefined || v === "" ? NaN : Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(23, Math.floor(n))) : d;
  };
  const minute = (v) => Math.max(0, Math.min(59, Math.floor(Number(v) || 0)));

  // Foundry's form gives each box's value when ticked and null when not, and
  // Number(null) is 0: every ticked day used to shut the first day too (0.156.0).
  const closedWeekdays = [...new Set([]
    .concat(form.closedWeekdays ?? [])
    .filter(v => v !== null && v !== undefined && v !== "" && v !== false)
    .map(Number).filter(Number.isFinite))];

  return {
    hours: {
      enabled: !!form.hoursEnabled,
      open: { hour: hour(form.openHour, 9), minute: minute(form.openMinute) },
      close: { hour: hour(form.closeHour, 18), minute: minute(form.closeMinute) },
      closedWeekdays,
      // Shut on the world's holidays unless the box was cleared (shops with a daily life, 2026-11-27).
      keepsHolidays: form.keepsHolidays === undefined || form.keepsHolidays === null ? true : !!form.keepsHolidays
    },
    restock: {
      mode: form.restockMode === "interval" ? "interval" : "manual",
      intervalDays: Math.max(0, Math.floor(Number(form.restockDays) || 0)),
      lastRestockWorldTime: null
    }
  };
}

class GBShopDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-shop-dialog",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Tool.GenerateShop", icon: "fas fa-store", resizable: true },
    // A bounded height rather than "auto". Six fieldsets grow past the viewport,
    // and with height:auto the submit button ends up below the fold with no way
    // to scroll to it. Bounded height plus a scrolling body keeps the action
    // reachable at any window size.
    position: { width: 660, height: 720 },
    // 0.169.2: closed by the handler once the shop is made, so No on the Stock question leaves the dialog as it was.
    form: { handler: GBShopDialog.#onSubmit, closeOnSubmit: false },
    classes: ["grand-bazaar", "gb-dialog"],
    actions: {
      rollName: GBShopDialog.#onRollName,
      pickImage: GBShopDialog.#onPickImage,
      pickTile: GBShopDialog.#onPickTile,
      advanced: GBShopDialog.#onAdvanced,
      rescanArt: GBShopDialog.#onRescanArt,
      describe: GBShopDialog.#onDescribe,
      kind: GBShopDialog.#onKind,
      changeFolder: GBShopDialog.#onChangeFolder,
      // A sample beside the form (VI, owner's pick A, 2026-11-26).
      sample: function () { return gbDrawShopSample(this); }
    }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/shop-dialog.hbs" } };

  /** It said "Generate a shop" while rebuilding one the party knows by name. */
  get title() {
    const actor = this.targetActor;
    if (!actor) return super.title;
    return gbT(gbShopData(actor) ? "Shop.RebuildTitle" : "Shop.StockTitle", { name: actor.name });
  }

  /**
   * @param {object} options
   * @param {Actor|null} options.actor  when restocking an existing actor
   */
  constructor(options = {}) {
    super(options);
    this.targetActor = options.actor ?? null;
    this.pileKind = options.pileKind ?? "merchant";
    this.img = options.img ?? "";
    // Remembered across dialogs, because a GM who opens the extra options once
    // usually wants them next time too.
    this.showAdvanced = !!gbSetting("showAdvanced", false);
  }

  async _prepareContext() {
    const existing = this.targetActor ? gbShopData(this.targetActor) : null;
    const dials = existing?.dials ?? {};

    // An existing thing is whatever it already is; a new one is whatever the
    // GM has picked. Offering to turn a stocked merchant into a chest would be
    // a destructive surprise dressed as a radio button.
    const pileKind = existing?.pileKind ?? this.pileKind;
    const isLoot = pileKind !== "merchant";

    // The checkbox opens on whatever the shop already does, and for a new shop
    // on whatever its theme implies, so the common case is one click of nothing.
    // A new one opens on the trade this GM picked last time (D-AE1), if it is still offered.
    const offered = (id) => gbThemesOfKind(gbAllThemes(gbSetting("themeOverrides", {})), isLoot ? "loot" : "shop").some(t => t.id === id);
    const lastTheme = gbLastChoice(isLoot ? "lootTheme" : "shopTheme", null);
    const themeId = existing?.themeId ?? (isLoot
      ? this.lootThemeId ?? (offered(lastTheme) ? lastTheme : "bandit-camp")
      : this.shopThemeId ?? (offered(lastTheme) ? lastTheme : gbDefaultShopTheme()));
    const wealthId = dials.wealth ?? gbLastChoice(isLoot ? "lootWealth" : "shopWealth", "town");
    const launders = typeof existing?.launders === "boolean"
      ? existing.launders
      : !!gbResolveTheme(themeId, gbSetting("themeOverrides", {}))?.launders;

    return {
      isExisting: !!this.targetActor,
      // One of ours is rebuilt (new keeper, new till); anything else is filled.
      isRebuild: !!existing,
      actorName: this.targetActor?.name ?? "",
      // Only the themes that suit what this is. A Blacksmith-flavoured hoard is
      // a coherent thing to want and a strange thing to be offered first.
      themes: gbThemesOfKind(gbAllThemes(gbSetting("themeOverrides", {})), isLoot ? "loot" : "shop").map(t => ({
        id: t.id,
        label: t.custom ? gbT("Label.Custom", { label: t.label }) : gbLabel("Theme", t.id, t.label),
        selected: t.id === themeId
      })),
      kinds: [
        { id: "merchant", label: gbT("Kind.merchant.Label"), hint: gbT("Kind.merchant.Hint"),
          selected: pileKind === "merchant" },
        ...Object.entries(GB_PILE_KINDS).map(([id, k]) => ({
          id, label: gbLabel("Kind", id, k.label), hint: gbLabel("KindHint", id, k.hint), selected: pileKind === id
        }))
      ],
      isLoot,
      isContainer: pileKind === "container",
      locked: this.locked ?? false,
      wealths: gbTierChoices(gbWealthTable(), isLoot ? "loot" : "shop").map(w => ({
        ...w,
        label: isLoot ? gbLabel("LootTier", w.id, w.label) : gbTierLabel(w.id),
        selected: w.id === wealthId
      })),
      packs: gbPickablePacks().map(p => ({
        id: p.id, label: gbLabel("Pack", p.id, p.label), selected: p.id === gbRememberedPackId()
      })),
      level: dials.level ?? gbDefaultLevel(),
      count: dials.count ?? "",
      buyMod: dials.buyMod ?? 1,
      sellMod: dials.sellMod ?? 0.5,
      pricePresets: GB_PRICE_PRESETS.map(p => ({ buy: p.buy, label: gbT(p.label), on: p.buy === Number(dials.buyMod ?? 1) })),
      buyPct: gbDialPercent(dials.buyMod ?? 1),
      sellPct: gbDialPercent(dials.sellMod ?? 0.5),
      example: gbDialExample(dials.buyMod ?? 1, dials.sellMod ?? 0.5),
      seed: this.sample?.seed ?? "",
      hours: existing?.hours ?? { enabled: false, open: { hour: 9, minute: 0 }, close: { hour: 18, minute: 0 }, closedWeekdays: [] },
      restock: existing?.restock ?? { mode: "manual", intervalDays: 7 },
      restockDays: Number(existing?.restock?.intervalDays) || 7,
      weekdays: gbWeekdayChoices(existing?.hours?.closedWeekdays ?? []),
      shopName: this.rolledName ?? "",
      img: this.img ?? "",
      showAdvanced: this.showAdvanced,
      // A live thumbnail, so a GM can see they picked the right file before
      // building anything. Falls back to the theme icon while it is empty.
      // The GM's own art for whichever trade is selected right now, so
      // switching to Tavern shows tavern pictures rather than the ones the
      // dialog opened with.
      pictures: gbPictureChoices({
        // themeId, not this.themeId: the dialog already resolved which trade is
        // selected a few lines above, and this.themeId has never existed. The
        // first draft used it and every trade showed the same four generic
        // icons, which looked plausible because there are four of those too.
        theme: gbResolveTheme(themeId, gbSetting("themeOverrides", {})),
        folder: await gbArtPool(themeId),
        chosen: this.img
      }),
      artFolder: `${gbArtFolder(themeId, gbWorldId())}/`,
      launders,
      placeToken: !this.targetActor,
      // Where a new one is filed (0.164.0). Restocking leaves a thing where it is.
      filing: this.targetActor ? null : gbFilingChoices({ loot: isLoot, choice: this.folderChoice ?? "auto", open: !!this.filingOpen })
    };
  }

  /**
   * Roll another name for the theme currently selected.
   *
   * Written into the field rather than applied silently, so it is a suggestion
   * the GM can edit or keep rolling past, and an emptied field still means
   * "invent one".
   */
  _onRender(context, options) {
    super._onRender?.(context, options);
    gbWireSample(this);
    gbWireDials(this.element);

    // Changing the trade changes which pictures are on offer. A select never
    // fires a click, which this module has been caught by before.
    this.element.querySelector("[name=theme]")?.addEventListener("change", (event) => {
      const chosen = event.currentTarget.value;
      if (this.pileKind === "merchant") this.shopThemeId = chosen;
      else this.lootThemeId = chosen;
      this.rememberFolderChoice();
      this.render();
    });

    // The line says where it will go, so it follows the list (0.164.0).
    this.element.querySelector("[name=folderChoice]")?.addEventListener("change", (event) => {
      this.folderChoice = event.currentTarget.value;
      const shown = this.element.querySelector(".gb-files-path");
      if (shown) shown.textContent = event.currentTarget.selectedOptions?.[0]?.textContent ?? "";
    });
  }

  /** Kept across a re-render, which a change of trade or kind causes. */
  rememberFolderChoice() {
    const picked = this.element?.querySelector("[name=folderChoice]")?.value;
    if (picked) this.folderChoice = picked;
  }

  /** Change: show the list of folders instead of the one line. */
  static #onChangeFolder(event, target) {
    this.filingOpen = true;
    const list = this.element.querySelector("[name=folderChoice]");
    if (!list) return;
    list.hidden = false;
    target.hidden = true;
    list.focus();
  }

  static #onRollName(event, target) {
    const themeId = this.element.querySelector("[name=theme]")?.value;
    const field = this.element.querySelector("[name=shopName]");
    if (!field) return;
    const rolled = gbRollShopName(themeId);
    if (!rolled) return;
    field.value = rolled;
    this.rolledName = rolled;
  }

  /**
   * Choose a picture for the shop about to be built.
   *
   * Opens in the art folder for whichever theme is currently selected, not the
   * one the dialog opened with, so switching to Tavern and then browsing lands
   * among the taverns. The same dialog uploads, which is how a batch of art
   * gets into the world in the first place.
   */
  /** One click on a tile picks it, without a re-render losing the other dials. */
  static #onPickTile(event, target) {
    const path = target?.dataset?.path ?? "";
    this.img = path;

    const field = this.element.querySelector("[name=img]");
    if (field) field.value = path;

    for (const tile of this.element.querySelectorAll(".gb-picture")) {
      tile.classList.toggle("gb-picture-on", tile.dataset.path === path);
    }
  }

  /** Show or hide the dials most shops never change. */
  static async #onAdvanced() {
    this.showAdvanced = !this.showAdvanced;
    await game.settings.set(GB_ID, "showAdvanced", this.showAdvanced);
    this.render();
  }

  static #onPickImage() {
    const themeId = this.element.querySelector("[name=theme]")?.value ?? "";
    const field = this.element.querySelector("[name=img]");
    const preview = this.element.querySelector(".gb-art-preview");
    const folder = gbArtFolder(themeId, gbWorldId());
    const picker = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;

    new picker({
      type: "image",
      current: field?.value || (folder ? `${folder}/` : ""),
      displayMode: "tiles",
      callback: (path) => {
        this.img = path;
        if (field) field.value = path;
        // Updated in place rather than by re-rendering, because a render would
        // throw away every other dial the GM has already set.
        if (preview) preview.src = path;
      }
    }).render(true);
  }

  /** Look at the art folders again, for a GM who just added files. */
  static #onRescanArt() {
    gbInfoCount("Art.Rescanned", gbRescanArt());
  }

  /**
   * Switching between a shop and a pile.
   *
   * A re-render rather than a CSS toggle, because the theme list and the tier
   * labels both change: a chest offering "Metropolis" and "Blacksmith" would be
   * the form lying about what it is going to make.
   */
  static #onKind(event, target) {
    // Remember each side's theme separately, so flipping across and back does
    // not silently reset a choice already made.
    const current = this.element.querySelector("[name=theme]")?.value;
    if (current) {
      if (this.pileKind === "merchant") this.shopThemeId = current;
      else this.lootThemeId = current;
    }
    this.locked = !!this.element.querySelector("[name=locked]")?.checked;
    this.rememberFolderChoice();
    this.pileKind = target.value;
    this.render();
  }

  /** The same job, said in a sentence instead of set with dials. */
  static #onDescribe(event, target) {
    new GBImportReview({ mode: "describe" }).render(true);
    this.close();
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    if (!await gbStockMayEmpty(this.targetActor)) return;
    const dials = gbDialsFromForm(data);
    const { hours, restock } = gbScheduleFromForm(data);
    const themeId = data.theme;
    const packId = data.settingPack;
    const loot = (data.pileKind ?? this.pileKind) !== "merchant";
    await gbRememberChoices(loot
      ? { lootTheme: themeId, lootWealth: dials.wealth, pack: packId }
      : { shopTheme: themeId, shopWealth: dials.wealth, pack: packId });

    await gbGenerateShop({
      themeId, dials, hours, restock, packId,
      name: String(data.shopName ?? "").trim() || null,
      img: String(data.img ?? "").trim() || null,
      launders: !!data.launders,
      pileKind: data.pileKind ?? this.pileKind,
      locked: !!data.locked,
      actor: this.targetActor,
      placeToken: !!data.placeToken,
      folderChoice: String(data.folderChoice ?? "auto") || "auto"
    });
    await this.close();
  }
}

/**
 * The dialog's "Files into" line and its Change list (0.164.0, the owner's pick B).
 * The first choice is the rule (this scene's chapter, else the catch-all folder);
 * then the catch-all, the top of the tab, and every Actors folder by its path.
 * @param {object} args
 * @param {boolean} args.loot
 * @param {string} [args.choice]  "auto", "catchall", "none" or a folder id
 * @param {boolean} [args.open]   the list already shown
 */
function gbFilingChoices({ loot, choice = "auto", open = false }) {
  const labels = gbPileFolderLabels();
  const path = gbPileFolderPath({ sceneFolders: gbSceneFolderNames(gbFilingScene()), loot, labels });
  const catchall = loot ? labels.lootFolder : labels.shopFolder;
  const chapter = path.length > 1;
  const folders = (game.folders?.contents ?? [])
    .filter(f => f.type === "Actor")
    .map(f => ({ id: f.id, label: gbFolderPathText(gbActorFolderNames(f)) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const options = [
    { id: "auto", label: gbT(chapter ? "Files.AutoChapter" : "Files.AutoNone", { path: gbFolderPathText(path) }) },
    ...(chapter ? [{ id: "catchall", label: catchall }] : []),
    { id: "none", label: gbT("Files.None") },
    ...folders
  ];
  const picked = options.some(o => o.id === choice) ? choice : "auto";
  return {
    shown: picked === "auto" ? gbFolderPathText(path) : options.find(o => o.id === picked).label,
    options: options.map(o => ({ ...o, selected: o.id === picked })),
    open: open || picked !== "auto",
    hint: gbT(chapter ? "Files.HintChapter" : "Files.HintNone", { folder: catchall })
  };
}

/**
 * What stocking this actor would empty: its name and how many things it holds,
 * or null when there is nothing to ask about (nothing held, or one of our own
 * shops, whose dialog says Rebuild from scratch and lists what goes).
 * @param {Actor|null} actor
 * @returns {{name: string, count: number}|null}
 */
function gbStockEmpties(actor) {
  if (!actor || gbShopData(actor)) return null;
  const count = actor.items?.size ?? actor.items?.length ?? 0;
  return count ? { name: actor.name, count } : null;
}

/**
 * Asked before stocking replaces what an actor holds. It used to empty a whole
 * inventory with no question (0.135.0).
 * @param {Actor|null} actor
 * @returns {Promise<boolean>} true to go ahead
 */
async function gbStockMayEmpty(actor) {
  const empties = gbStockEmpties(actor);
  if (!empties) return true;
  return !!await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.Actor.Stock" },
    content: `<p>${gbEscapeHtml(gbCount("Shop.EmptyAsk", empties.count, { name: empties.name }))}</p>`
  });
}

/**
 * The price presets on the dials (0.156.0, the owner's look A): what a shop
 * charges, as a share of list. What it pays is its own slider.
 */
const GB_PRICE_PRESETS = Object.freeze([
  Object.freeze({ label: "Dials.Bargain", buy: 0.9 }), Object.freeze({ label: "Dials.Fair", buy: 1 }),
  Object.freeze({ label: "Dials.Steep", buy: 1.25 }), Object.freeze({ label: "Dials.Gouging", buy: 1.5 })
]);

/** "110% of list". */
function gbDialPercent(mod) {
  return gbT("Dials.Percent", { pct: Math.round((Number(mod) || 0) * 100) });
}

/** What a 15 gp thing costs here and fetches here, in coins. */
function gbDialExample(buyMod, sellMod) {
  const list = 15;
  return gbT("Dials.Example", { list: gbMoneyText(list), buy: gbMoneyText(list * (Number(buyMod) || 0)),
    sell: gbMoneyText(list * (Number(sellMod) || 0)) });
}

/**
 * Weekday choices, read from the world's own calendar so a custom calendar with
 * ten-day weeks still produces a sensible list.
 * @param {number[]} selected
 * @returns {Array<{index: number, label: string, selected: boolean}>}
 */
function gbWeekdayChoices(selected = []) {
  let days = [];
  try {
    // Calendar day names are localisation KEYS, not display strings: the core
    // Gregorian calendar stores "CALENDAR.GREGORIAN.Monday". Rendering them raw
    // put that string on the checkbox labels.
    const word = (n) => String(n && game.i18n.has?.(n) !== false ? game.i18n.localize(n) : n ?? "").trim();
    days = (game.time.calendar?.days?.values ?? [])
      .map(d => ({ label: word(d.name ?? d.abbreviation ?? ""), short: word(d.abbreviation ?? "") }))
      .filter(d => d.label);
  } catch { /* fall through to the generic week below */ }

  if (!days.length) days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(label => ({ label }));

  // A short name for its pill on the dials (0.156.0): the calendar's own, else the first three letters.
  return days.map(({ label, short }, index) => ({ index, label, short: short || label.slice(0, 3), selected: selected.includes(index) }));
}

/**
 * The whole generate path, shared by the dialog, the sheet button and the API.
 *
 * @param {object} args
 * @returns {Promise<Actor|null>}
 */
async function gbGenerateShop({ themeId, dials, hours, restock, packId, actor = null, placeToken = false, launders = null, name = null, pileKind = "merchant", locked = false, img = null, takenArt = null, folderChoice = "auto" }) {
  const pack = gbAllPacks().find(p => p.id === packId) ?? gbActivePack();
  const theme = gbApplyPack(gbResolveTheme(themeId, gbSetting("themeOverrides", {})), pack);

  if (!theme) {
    gbError("Shop.NoSuchTheme", { theme: themeId });
    return null;
  }

  const { entries, skippedPacks } = await gbBuildCatalog({ includeSpells: !!theme.scrolls, settingPack: pack });

  // Restocking never changes what a thing is. Turning a stocked merchant into a
  // chest because a default said so would be a destructive surprise.
  const kind = actor ? (gbShopData(actor)?.pileKind ?? pileKind) : pileKind;

  const plan = gbGenerateStock({ theme, dials, catalog: entries, vocab: gbActiveVocab(pack), skippedPacks });

  // A pile has no keeper. Nobody is standing behind a hole in the ground, and
  // an unsellable item on something with no prices is meaningless.
  if (kind !== "merchant") { plan.keeper = null; plan.wants = []; }

  // A name the GM typed or rolled wins over the invented one. An existing shop
  // keeps its own name unless they deliberately typed a new one: restocking a
  // shop the party knows by name should not rename it.
  if (name) plan.name = name;
  else if (actor) plan.name = actor.name;

  // Report an impossible combination before writing anything, rather than
  // creating an empty shop and letting the GM work out why.
  if (!plan.entries.length) {
    const tier = gbTierChoices(gbWealthTable(), kind === "merchant" ? "shop" : "loot")
      .find(t => t.id === dials.wealth)?.label.toLowerCase();
    gbWarn("Shop.NothingMatches", { theme: theme.label, level: dials.level, tier });
    return null;
  }

  // Now and then a magic shop or an alchemist has a preserved rare part too.
  if (kind === "merchant") await gbShelfRarePart(plan, theme, dials);

  try {
    let result;
    if (actor) {
      const report = await gbApplyPlanToActor(actor, plan, {
        dials, hours, restock, settingPackId: pack.id, replace: true, theme, launders,
        pileKind: kind, locked
      });
      // A field called Name that does not rename anything is a lie. Only when
      // the GM actually typed one: an untouched field leaves the shop alone.
      if (name && name !== actor.name) await actor.update({ name });
      result = { actor, report };
    } else {
      // Filed in the scene's chapter, or wherever the dialog's Change said (0.164.0).
      const folder = await gbPileFolderFor(folderChoice, { loot: kind !== "merchant" });
      result = await gbCreateShopActor(plan, {
        dials, hours, restock, settingPackId: pack.id, theme, launders, pileKind: kind, locked,
        // A caller building several shops in a row passes one set, so a town's
        // shops do not share a signboard while unused art sits in the folder.
        img, takenArt, folder
      });
      if (folder) gbInfo("Files.Filed", { name: result.actor.name, path: gbFolderPathText(gbActorFolderNames(folder)) });
      if (placeToken) await gbPlaceToken(result.actor);
    }

    gbReportToChat(result.actor, plan, result.report);
    return result.actor;
  } catch (err) {
    console.error("Angel's Emporium | generation failed:", err);
    gbError("Shop.GenerationFailed");
    return null;
  }
}

/**
 * Drop a token for a new shop, letting the GM choose where.
 *
 * Placement is deferred to the next frame because this runs from a dialog that
 * closes on submit: binding canvas listeners while that close is still in
 * flight means the click that dismissed the dialog can arrive at the canvas and
 * place the token instantly, under the cursor, wherever the button happened to be.
 *
 * @param {Actor} actor
 * @param {object} [options]  passed to gbPlaceTokenByHand: snap, hidden
 * @returns {Promise<TokenDocument|null>}
 */
async function gbPlaceToken(actor, options = {}) {
  await new Promise(resolve => requestAnimationFrame(() => resolve()));
  return gbPlaceTokenByHand(actor, options);
}

/**
 * The magic items on a shelf that do nothing when equipped or used.
 *
 * Mundane gear is excluded: a torch has no activities because it is a torch,
 * and listing those would bury the real findings under rope and rations.
 *
 * @param {Actor} actor
 * @returns {string[]} item names
 */
function gbInertItems(actor) {
  const materials = typeof gbAllMaterials === "function" ? gbAllMaterials() : GB_MATERIALS;

  return (actor?.items?.contents ?? []).filter(item => gbIsInert({
    name: item.name,
    rarity: item.system?.rarity ?? "",
    // A Set on a document, an array in a test. Spread handles both, and the
    // pure side must never have to know which it was handed.
    properties: [...(item.system?.properties ?? [])],
    activities: item.system?.activities?.size ?? 0,
    effects: item.effects?.size ?? 0,
    bonus: Number(item.system?.magicalBonus ?? item.system?.armor?.magicalBonus ?? 0)
  }, materials)).map(item => item.name);
}

/**
 * Tell the GM what happened, including everything that did not.
 * The report is surfaced rather than swallowed: a missing signature item or a
 * skipped pack explains a thin shop, and silence would not.
 * @param {Actor} actor
 * @param {object} plan
 * @param {object} report
 */
function gbReportToChat(actor, plan, report) {
  const lines = [
    gbCount("Report.Stocked", plan.entries.length, { actor: actor.name }),
    `<div class="gb-report-meta">${gbCount("Report.Meta", report.poolSize, {
      seed: plan.seed, purse: plan.currencyGp
    })}</div>`
  ];

  if (report.unresolvedSignatures?.length) {
    lines.push(`<div class="gb-report-warn">${gbT("Report.Unresolved", { names: report.unresolvedSignatures.join(", ") })}</div>`);
  }
  if (report.skippedPacks?.length) {
    lines.push(`<div class="gb-report-warn">${gbT("Report.SkippedPacks", { packs: report.skippedPacks.join(", ") })}</div>`);
  }
  if (report.scrollFailures?.length) {
    lines.push(`<div class="gb-report-warn">${gbCount("Report.Unbuilt", report.scrollFailures.length)}</div>`);
  }

  // Which magic items on this shelf do nothing at all. 79 of the 691 magic
  // items in a measured catalogue have no activity, no effect and no bonus,
  // and nothing installed automates them. Better to know at the counter than
  // when a player equips a Cloak of Displacement mid-fight.
  const inert = gbInertItems(actor);
  if (inert.length) {
    lines.push(`<div class="gb-report-warn">${gbCount("Report.Inert", inert.length, { names: inert.slice(0, 6).join(", ") })}</div>`);
  }

  ChatMessage.create({
    content: `<div class="grand-bazaar-report">${lines.join("")}</div>`,
    whisper: ChatMessage.getWhisperRecipients("GM")
  });
}

Object.assign(globalThis, { GBShopDialog, GB_PRICE_PRESETS });

(globalThis.GB_RAN ??= new Set()).add("scripts/shop-dialog.js");
