/**
 * grand-bazaar | theme-editor.js
 *
 * Themes are data, so this edits data. A GM can adjust what a Blacksmith stocks
 * without reading a line of JavaScript, and can export the result to share it.
 *
 * Editing is deliberately JSON rather than a field-per-property form: the theme
 * schema is nested and open-ended, and a form that covered it would be both
 * enormous and immediately out of date. The editor validates on save instead.
 */

const { ApplicationV2: GBEdAppV2, HandlebarsApplicationMixin: GBEdHbs } = foundry.applications.api;

class GBThemeEditor extends GBEdHbs(GBEdAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-theme-editor",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.Themes", icon: "fas fa-store", resizable: true },
    position: { width: 720, height: 640 },
    form: { handler: GBThemeEditor.#onSubmit, closeOnSubmit: false },
    classes: ["grand-bazaar", "gb-theme-editor"],
    actions: {
      save: GBThemeEditor.#onSave,
      reset: GBThemeEditor.#onReset,
      copy: GBThemeEditor.#onCopy,
      create: GBThemeEditor.#onCreate,
      remove: GBThemeEditor.#onRemove,
      import: GBThemeEditor.#onImport,
      export: GBThemeEditor.#onExport
    }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/theme-editor.hbs" } };

  constructor(options = {}) {
    super(options);
    // Opened from the name screen, this arrives already pointed at the theme
    // whose patterns the GM was just reading.
    this.selectedId = options.themeId ?? gbShippedThemes()[0].id;
  }

  async _prepareContext() {
    const overrides = gbSetting("themeOverrides", {}) ?? {};
    const theme = gbResolveTheme(this.selectedId, overrides);
    const shipped = new Set(gbShippedThemes().map(t => t.id));

    return {
      themes: gbAllThemes(overrides).map(t => ({
        id: t.id,
        label: t.custom ? `${t.label} (custom)` : t.label,
        selected: t.id === this.selectedId,
        edited: !!overrides[t.id] && shipped.has(t.id)
      })),
      selectedId: this.selectedId,
      selectedLabel: theme?.label ?? this.selectedId,
      isEdited: !!overrides[this.selectedId] && shipped.has(this.selectedId),
      isCustom: !!theme?.custom,
      json: JSON.stringify(theme, null, 2),
      // The parts a GM reads in words, as a form (VIII, owner's pick A, 2026-11-26).
      fields: gbThemeFields(theme),
      itemTypes: GB_THEME_ITEM_TYPES.map(key => ({ key, on: (theme?.itemTypes ?? []).includes(key),
        label: game.i18n.localize(CONFIG.Item?.typeLabels?.[key] ?? key) }))
    };
  }

  /**
   * Invent a theme. It starts as a copy of whatever is on screen, because a
   * blank schema is a worse starting point than a working shop.
   */
  static async #onCreate() {
    const name = await gbDialog.prompt({
      window: { title: "GRAND-BAZAAR.Window.NewTheme" },
      content: `<div class="grand-bazaar">
          <p>${gbT("Themes.New.Hint")}</p>
          <div class="form-group">
            <label for="gb-new-theme">${gbT("Field.Name")}</label>
            <input id="gb-new-theme" type="text" name="label" autofocus>
          </div>
        </div>`,
      ok: { label: "Create", callback: (event, button) => button.form.elements.label.value?.trim() },
      rejectClose: false
    });
    if (!name) return;

    const id = gbThemeIdFromLabel(name);
    const overrides = foundry.utils.deepClone(gbSetting("themeOverrides", {}) ?? {});
    if (overrides[id] || gbShippedThemes().some(t => t.id === id)) {
      gbWarn("Themes.NameTaken", { name: name });
      return;
    }

    // Seeded from the theme being viewed, so "like a blacksmith but for bows" is
    // a rename and two edits rather than a schema to fill in.
    const seed = gbResolveTheme(this.selectedId, overrides) ?? {};
    overrides[id] = { ...foundry.utils.deepClone(seed), id, label: name, custom: true };

    await game.settings.set(GB_ID, "themeOverrides", overrides);
    this.selectedId = id;
    gbInfo("Themes.Created", { name: name, seed: seed.label ?? "the current theme" });
    this.render();
  }

  /** Delete an invented theme. Shipped ones are reset, never removed. */
  static async #onRemove() {
    const overrides = foundry.utils.deepClone(gbSetting("themeOverrides", {}) ?? {});
    const theme = gbResolveTheme(this.selectedId, overrides);
    if (!theme?.custom) return;

    const confirmed = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Window.DeleteTheme" },
      content: `<p>${gbT("Themes.Delete.Question", { theme: gbEscapeHtml(theme.label) })}</p>`
    });
    if (!confirmed) return;

    delete overrides[this.selectedId];
    await game.settings.set(GB_ID, "themeOverrides", overrides);
    this.selectedId = gbCustomThemeSeed();
    this.render();
  }

  /**
   * ApplicationV2 delivers data-action on click, not on change. A mouse user
   * gets away with that on a select; a keyboard user arrowing through the
   * options never fires it, and the screen goes on showing the theme they
   * moved away from. So the chooser is bound properly on render.
   */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector("#gb-theme-select")
      ?.addEventListener("change", (event) => this.#chooseTheme(event.currentTarget.value));
    // Every change in the form is written into the file at once, so Save, Copy and Export see it.
    const file = this.element.querySelector("[name=themeJson]");
    const base = context?.json ?? file?.value ?? "{}";
    const write = () => {
      let theme;
      try { theme = JSON.parse(file.value); } catch { theme = JSON.parse(base); }
      const read = (k) => this.element.querySelector(`[data-tf="${k}"]`);
      const f = {
        itemTypes: [...this.element.querySelectorAll('[data-tf="itemTypes"]:checked')].map(el => el.value),
        commissions: !!read("commissions")?.checked, scrolls: !!read("scrolls")?.checked
      };
      for (const k of ["label", "img", "boost", "block", "works", "signature", "buyMod", "sellMod", "patterns", "descriptions"]) f[k] = read(k)?.value ?? "";
      file.value = JSON.stringify(gbThemeWithFields(theme, f), null, 2);
    };
    for (const el of this.element.querySelectorAll("[data-tf]")) el.addEventListener("change", write);
  }

  /** @param {string} id */
  #chooseTheme(id) {
    if (!id || id === this.selectedId) return;
    this.selectedId = id;
    this.render();
  }

  static async #onSave(event, target) {
    const raw = this.element.querySelector("[name=themeJson]")?.value ?? "";
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      gbError("Themes.BadJson", { err: err.message });
      return;
    }

    const problems = gbValidateTheme(parsed);
    if (problems.length) {
      gbError("Themes.Invalid", { problems: problems.join(" ") });
      return;
    }

    const overrides = foundry.utils.deepClone(gbSetting("themeOverrides", {}) ?? {});
    overrides[this.selectedId] = parsed;
    await game.settings.set(GB_ID, "themeOverrides", overrides);
    gbInfo("Themes.Saved", { theme: parsed.label ?? this.selectedId });
    this.render();
  }

  static async #onReset(event, target) {
    const confirmed = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Window.ResetTheme" },
      content: `<p>${gbT("Themes.Reset.Question", { theme: this.selectedId })}</p>`
    });
    if (!confirmed) return;

    const overrides = foundry.utils.deepClone(gbSetting("themeOverrides", {}) ?? {});
    delete overrides[this.selectedId];
    await game.settings.set(GB_ID, "themeOverrides", overrides);
    this.render();
  }

  /** A theme from pasted JSON or a .json file, saved as the GM's own (0.138.0). */
  static async #onImport() {
    const got = await gbDialog.prompt({
      window: { title: "GRAND-BAZAAR.Window.ImportTheme", icon: "fas fa-file-import" },
      content: `<div class="grand-bazaar"><p class="hint">${gbT("Themes.Import.Hint")}</p>
          <textarea name="themeJson" rows="12" spellcheck="false"></textarea>
          <div class="form-group"><label for="gb-theme-file">${gbT("Themes.Import.File")}</label>
            <input id="gb-theme-file" type="file" name="themeFile" accept=".json,application/json,text/plain"></div></div>`,
      ok: { label: "GRAND-BAZAAR.Themes.Button.Import", callback: async (event, button) => {
        const file = button.form.elements.themeFile?.files?.[0];
        return file ? await file.text() : button.form.elements.themeJson?.value ?? "";
      } },
      rejectClose: false
    });
    if (!got || !String(got).trim()) return;
    const result = await gbImportThemeText(got);
    if (result.reason) { gbError("Themes.ImportFailed", { reason: result.reason }); return; }
    gbInfo("Themes.Imported", { id: result.id });
    this.selectedId = result.id;
    this.render();
  }

  /** The theme on screen, as the .json file Import reads (0.138.0). */
  static async #onExport() {
    const theme = gbResolveTheme(this.selectedId, gbSetting("themeOverrides", {}) ?? {});
    if (!theme) return;
    const file = gbThemeExportFile(theme);
    foundry.utils.saveDataToFile(file.data, file.type, file.name);
  }

  static async #onCopy(event, target) {
    const raw = this.element.querySelector("[name=themeJson]")?.value ?? "";
    await game.clipboard.copyPlainText(raw);
    gbInfo("Themes.Copied");
  }

  static async #onSubmit() { /* saving happens through the explicit save action */ }
}

/**
 * Validate an edited theme.
 *
 * Checks the things that would otherwise fail late and confusingly: a bad curve
 * name silently scores every item zero, and a signature entry pinned to a uuid
 * works in the world it was authored in and nowhere else.
 *
 * @param {object} theme
 * @returns {string[]} empty when usable
 */
function gbValidateTheme(theme) {
  const problems = [];
  if (!theme || typeof theme !== "object") return ["Not an object."];

  if (!theme.id) problems.push("id is required.");
  if (!theme.label) problems.push("label is required.");

  if (!Array.isArray(theme.itemTypes) || !theme.itemTypes.length) {
    problems.push("itemTypes must be a non-empty array.");
  }
  if (!GB_RARITY_CURVES[theme.rarityCurve]) {
    problems.push(`rarityCurve must be one of ${Object.keys(GB_RARITY_CURVES).join(", ")}.`);
  }
  if (theme.keywords && typeof theme.keywords.boost !== "object") {
    problems.push("keywords.boost must be an object of word to weight.");
  }
  if (theme.keywords && !Array.isArray(theme.keywords.block)) {
    problems.push("keywords.block must be an array.");
  }
  if (!Array.isArray(theme.naming?.patterns) || !theme.naming.patterns.length) {
    problems.push("naming.patterns must be a non-empty array.");
  }

  for (const sig of theme.signature ?? []) {
    if (sig.uuid) problems.push("signature items must use name, not uuid, so the theme works in both a 2014 and a 2024 world.");
    // A name may be a single spelling or a list of alternates tried in order.
    const names = Array.isArray(sig.name) ? sig.name : [sig.name];
    if (!names.length || names.some(n => !n || typeof n !== "string")) {
      problems.push("every signature item needs a name, or a list of alternate names.");
    }
  }

  return problems;
}

/**
 * A theme as the file Export writes: its JSON, named for its id.
 * @param {object} theme
 * @returns {{data: string, type: string, name: string}}
 */
function gbThemeExportFile(theme) {
  return { data: JSON.stringify(theme, null, 2), type: "application/json", name: `${theme?.id || "theme"}.json` };
}

/**
 * Import a theme from text: read as the workshop reads an LLM's answer,
 * checked the same way, saved as the GM's own (a shipped id becomes
 * `<id>-own`, one of theirs is replaced only after asking).
 * @param {string} text
 * @returns {Promise<{id?: string, reason?: string}>}
 */
async function gbImportThemeText(text) {
  const read = gbReadThemeReply(text);
  if (!read.theme) return { reason: read.reason };
  const shippedIds = gbWorkshopShippedIds();
  const check = gbCheckWorkshopTheme(read.theme, { shippedIds });
  if (check.problems.length) return { reason: check.problems.join(" ") };
  const id = await gbWorkshopSaveTheme(read.theme, check.id);
  return id ? { id } : { reason: gbT("Themes.ImportKept") };
}

Object.assign(globalThis, { GBThemeEditor });

(globalThis.GB_RAN ??= new Set()).add("scripts/theme-editor.js");
