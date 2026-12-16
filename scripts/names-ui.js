/**
 * grand-bazaar | names-ui.js
 *
 * Somewhere to paste your own names, and a button to try again.
 *
 * The first version listed seven abstract slots and asked you to fill them in.
 * That is the wrong way round: nobody sits down wanting to edit "signage". They
 * want their taverns to sound like their campaign, and "signage" is an
 * implementation detail of that. So the screen starts from a theme, shows the
 * patterns that theme actually names shops with, and offers the slots those
 * patterns read -- with the rest still reachable, but out of the way.
 *
 * Everything visible here answers one of two questions a GM has in front of a
 * settings screen: what does this change, and did it work. The annotated
 * patterns answer the first, the samples answer the second.
 */

const { ApplicationV2: GBNamesAppV2, HandlebarsApplicationMixin: GBNamesHbs } = foundry.applications.api;

class GBNameLists extends GBNamesHbs(GBNamesAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-name-lists",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.ShopNames", icon: "fas fa-signature", resizable: true },
    position: { width: 700, height: 760 },
    form: { handler: GBNameLists.#onSubmit, closeOnSubmit: false },
    classes: ["grand-bazaar", "gb-dialog", "gb-names"],
    actions: {
      slot: GBNameLists.#onSlot,
      showAll: GBNameLists.#onShowAll,
      editTheme: GBNameLists.#onEditTheme,
      save: GBNameLists.#onSave,
      append: GBNameLists.#onAppend,
      clear: GBNameLists.#onClear,
      sample: GBNameLists.#onSample
    }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/name-lists.hbs" } };

  constructor(options = {}) {
    super(options);
    this.themeId = options.themeId ?? (gbIsSw5e() ? "cantina" : "tavern");
    this.slot = options.slot ?? null;   // null means "whichever this theme uses first"
    this.showAll = false;
    this.samples = [];
  }

  /** The theme being previewed, with the active pack's overlay applied. */
  get theme() {
    const pack = gbActivePack();
    return gbApplyPack(gbResolveTheme(this.themeId, gbSetting("themeOverrides", {})), pack);
  }

  async _prepareContext() {
    const lists = gbSetting("nameLists", {}) ?? {};
    const packVocab = gbPackVocab(gbActivePack());
    const themes = gbAllThemes(gbSetting("themeOverrides", {}));
    const theme = this.theme;

    const usage = gbThemeSlotUsage(theme);
    const usedIds = usage.map(u => u.slot);

    // Default to the first slot this theme actually reads, so opening the
    // screen on a tavern lands you on the word that goes on a tavern's sign.
    if (!this.slot || (!this.showAll && !usedIds.includes(this.slot))) {
      this.slot = usedIds[0] ?? GB_SLOTS[0].id;
    }

    const describe = (id) => {
      const meta = GB_SLOTS.find(s => s.id === id) ?? { id, label: id, hint: "", example: "" };
      const said = { label: gbLabel("Slot", id, meta.label), hint: gbLabel("SlotHint", id, meta.hint) };
      return { ...meta, ...said, ...gbNameSlotStatus(id, packVocab, lists),
               used: usedIds.includes(id), selected: id === this.slot };
    };

    const shown = this.showAll ? GB_SLOTS.map(s => s.id) : usedIds;
    const current = describe(this.slot);

    return {
      themes: themes.map(t => ({
        id: t.id,
        label: t.custom ? gbT("Label.Custom", { label: t.label }) : gbLabel("Theme", t.id, t.label),
        selected: t.id === this.themeId
      })),
      themeLabel: gbLabel("Theme", this.themeId, theme?.label ?? this.themeId),

      // The patterns, written so they can be read without knowing the syntax.
      patterns: (theme?.naming?.patterns ?? []).map(p => ({
        raw: p, annotated: gbAnnotatePattern(p, GB_SLOTS)
      })),

      slots: shown.map(describe),
      showAll: this.showAll,
      unusedCount: GB_SLOTS.length - usedIds.length,

      slot: current,
      // Who else reads this slot, so a change is not made blind. Capped: the
      // common words are used by nearly every theme, and a fifteen-item list
      // pushes the box the GM came here to type in below the fold.
      ...gbSummariseUsers(gbThemesUsingSlot(this.slot, themes).filter(l => l !== theme?.label)),
      packLabel: gbActivePack()?.label ?? "the built-in pack",
      text: (lists[this.slot] ?? []).join("\n"),
      packText: (packVocab[this.slot] ?? []).slice(0, 14).join(", "),
      samples: this.samples
    };
  }

  /**
   * ApplicationV2 delivers data-action on click, not on change. A mouse user
   * gets away with that on a select; a keyboard user arrowing through the
   * options never fires it, so the screen keeps showing the previous theme's
   * patterns while claiming to show another's.
   */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector("[name=themeId]")
      ?.addEventListener("change", (event) => {
        this.#chooseTheme(event.currentTarget.value).catch(err =>
          console.error("Angel's Emporium | switching theme failed:", err));
      });
  }

  /** @param {string} id */
  async #chooseTheme(id) {
    if (!id || id === this.themeId) return;
    // Keep whatever is in the box before moving on, as switching slots does.
    await this.#store(this.#currentNames());
    this.themeId = id;
    this.slot = null;
    this.samples = [];
    this.render();
  }

  static async #onSlot(event, target) {
    // Keep whatever is in the box before moving on: switching slots to look at
    // another one and losing a pasted list would be an unpleasant surprise.
    await this.#store(this.#currentNames());
    this.slot = target.dataset.slotId ?? this.slot;
    this.render();
  }

  static async #onShowAll(event, target) {
    await this.#store(this.#currentNames());
    this.showAll = !this.showAll;
    this.render();
  }

  /** Straight through to the theme's own patterns, which is the next question. */
  static #onEditTheme(event, target) {
    new GBThemeEditor({ themeId: this.themeId }).render(true);
  }

  static async #onSave(event, target) {
    await this.#store(this.#currentNames());
    gbInfo("Names.Saved");
    this.render();
  }

  static async #onAppend(event, target) {
    const lists = gbSetting("nameLists", {}) ?? {};
    const existing = lists[this.slot] ?? [];
    // Deduped through the same parser, so pressing this twice is harmless.
    await this.#store(gbParseNameList([...existing, ...this.#currentNames()].join("\n")));
    this.render();
  }

  static async #onClear(event, target) {
    await this.#store([]);
    gbInfo("Names.RevertedToPack", { pack: gbActivePack()?.label ?? "the pack" });
    this.render();
  }

  /**
   * Roll names for the theme on screen, so the effect of a list is visible
   * rather than inferred. Same theme every time, deliberately: comparing six
   * taverns tells you something, six different trades does not.
   */
  static async #onSample(event, target) {
    await this.#store(this.#currentNames());

    const vocab = gbActiveVocab();
    const theme = this.theme;
    this.samples = [];

    for (let i = 0; i < 6; i++) {
      const rng = gbMakeRng(`sample:${Date.now()}:${i}:${Math.random()}`);
      const keeper = gbGenerateKeeper({ theme, vocab, rng, entries: [] });
      this.samples.push({ name: gbGenerateName(theme, vocab, rng), keeper: keeper.name });
    }
    this.render();
  }

  #currentNames() {
    return gbParseNameList(this.element.querySelector("[name=names]")?.value ?? "");
  }

  async #store(names) {
    const lists = foundry.utils.deepClone(gbSetting("nameLists", {}) ?? {});
    if (names.length) lists[this.slot] = names;
    else delete lists[this.slot];
    await game.settings.set(GB_ID, "nameLists", lists);
  }

  static async #onSubmit() { /* everything happens through the explicit actions */ }
}

/**
 * Name a few of the themes that share a word, and count the rest.
 *
 * @param {string[]} labels
 * @param {number} [limit]
 * @returns {{alsoUsedBy: string[], alsoUsedByMore: number, alsoUsedByAll: string}}
 */
function gbSummariseUsers(labels, limit = 5) {
  const list = labels ?? [];
  return {
    alsoUsedBy: list.slice(0, limit),
    alsoUsedByMore: Math.max(0, list.length - limit),
    // The full list still exists, as a tooltip, for the GM who wants it.
    alsoUsedByAll: list.join(", ")
  };
}

/**
 * Roll a fresh shop name for a theme, for the dice button beside a name field.
 *
 * @param {string} themeId
 * @returns {string}
 */
function gbRollShopName(themeId) {
  const pack = gbActivePack();
  const theme = gbApplyPack(gbResolveTheme(themeId, gbSetting("themeOverrides", {})), pack);
  if (!theme) return "";
  return gbGenerateName(theme, gbActiveVocab(pack), gbMakeRng(`name:${Date.now()}:${Math.random()}`));
}

Object.assign(globalThis, { GBNameLists });

(globalThis.GB_RAN ??= new Set()).add("scripts/names-ui.js");
