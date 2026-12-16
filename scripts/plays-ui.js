/**
 * grand-bazaar | plays-ui.js
 *
 * What this world plays (0.140.0, the owner's look C): the window behind the
 * Settings button of that name. Six cards, four with a switch; a quick set
 * that does what the first-run choice does; and each part's finer rules and
 * windows under its card, saved the moment they change. The parts are
 * plays.js.
 */

/**
 * The windows that were Settings buttons before 0.140.0, by the key they were
 * registered under: their names and hints are the ones they always had.
 */
const GB_PLAYS_MENUS = Object.freeze({
  themeEditor: { name: "Setting.Themes.Name", hint: "Setting.Themes.Hint", icon: "fas fa-store", open: () => new GBThemeEditor().render(true) },
  nameLists: { name: "Setting.NameLists.Name", hint: "Setting.NameLists.Hint", icon: "fas fa-signature", open: () => new GBNameLists().render(true) },
  haggleRules: { name: "Setting.HaggleRules.Name", hint: "Setting.HaggleRules.Hint", icon: "fas fa-comments-dollar", open: () => new GBHaggleConfig().render(true) },
  extraCompendiums: { name: "Setting.ExtraPacks.Name", hint: "Setting.ExtraPacks.Hint", icon: "fas fa-book-atlas", open: () => new GBPackConfig().render(true) },
  materials: { name: "Setting.Materials.Name", hint: "Setting.Materials.Hint", icon: "fas fa-gem", open: () => new GBMaterialMenu().render(true) },
  merchantArt: { name: "Setting.Art.Name", hint: "Setting.Art.Hint", icon: "fas fa-images", open: () => new GBArtMenu().render(true) },
  bestiaryPacksMenu: { name: "Setting.BestiaryPacks.Name", hint: "Setting.BestiaryPacks.Hint", icon: "fas fa-paw", open: () => new GBBestiaryPacks().render(true) },
  discoveryWording: { name: "Setting.DiscoveryWording.Name", hint: "Setting.DiscoveryWording.Hint", icon: "fas fa-feather", open: () => new GBDiscoveryWording().render(true) },
  shopHolidays: { name: "Daily.Holidays.Menu.Name", hint: "Daily.Holidays.Menu.Hint", icon: "fas fa-holly-berry", open: () => gbOpenHolidays() },
  makeYourOwn: { name: "Setting.MakeYourOwn.Name", hint: "Setting.MakeYourOwn.Hint", icon: "fas fa-wand-magic-sparkles", open: () => new GBWorkshop().render(true) }
});

/** The quick set: the first-run choices, by their own names. */
const GB_PLAYS_QUICK = Object.freeze(["shops", "crafting", "everything"]);

const { ApplicationV2: GBPlaysAppV2, HandlebarsApplicationMixin: GBPlaysHbs } = foundry.applications.api;

/** What this world plays. GM only, as Settings' own button is. */
class GBPlaysWindow extends GBPlaysHbs(GBPlaysAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-plays",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Plays.Title", icon: "fas fa-toggle-on", resizable: true },
    position: { width: 720, height: 640 },
    classes: ["grand-bazaar", "gb-dialog", "gb-plays"],
    actions: {
      toggle: GBPlaysWindow.#onToggle,
      quick: GBPlaysWindow.#onQuick,
      rules: GBPlaysWindow.#onRules,
      menu: GBPlaysWindow.#onMenu,
      ruleHelp: GBPlaysWindow.#onRuleHelp
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/plays.hbs" } };

  /** The part whose finer rules are open, kept through a redraw. */
  openPart = null;

  async _prepareContext() {
    const sw5e = gbIsSw5e();
    const parts = GB_PLAYS.map(part => {
      const locked = sw5e && GB_PLAYS_SW5E_OFF.includes(part.id);
      const on = gbPlaysOn(part.id);
      return {
        // Piles never drop in SW5E (GB_SW5E_OFF): its Loot card speaks only of hidden loot.
        id: part.id, name: gbT(part.name), line: sw5e && part.id === "loot" ? gbT("Plays.Loot.LineSw5e") : gbT(part.line),
        switchable: !!part.setting && !locked, locked, on,
        rulesLabel: gbCount("Plays.Rules", gbPlaysShownKeys(part).length + part.menus.length),
        open: this.openPart === part.id
      };
    });
    const part = gbPlaysPart(this.openPart);
    // 0.174.0 (the owner's pick A): one short line a rule, the whole explanation behind its ?.
    const rule = (key) => {
      const row = gbPlaysRule(key, game.settings.settings.get(`${GB_ID}.${key}`) ?? {}, gbPlaysSaved(key), (k) => game.i18n.localize(k));
      const line = gbLabel("Short", key, "") || null;
      return line && row.hint ? { ...row, hint: line, full: row.hint, helpLabel: gbT("Plays.MoreHelp") } : row;
    };
    // A rule that hangs on another (asking first, the night hours) shows only while that one is on.
    const shown = part ? gbPlaysShownKeys(part).filter((key) => gbPlaysRuleShown(key, gbPlaysSaved)) : [];
    return {
      quick: GB_PLAYS_QUICK.map(id => ({ id, label: gbT(GB_FIRST_RUN_CARDS.find(card => card.id === id)?.name ?? id) }))
        .filter(q => !sw5e || q.id === "shops"),
      parts,
      open: part ? {
        name: gbT(part.name),
        rules: shown.filter(key => !GB_PLAYS_FINER.includes(key)).map(rule),
        // The journal names and multipliers, folded away (0.154.0): most tables never change them.
        finer: shown.filter(key => GB_PLAYS_FINER.includes(key)).map(rule),
        menus: part.menus.filter(key => GB_PLAYS_MENUS[key]).map(key => ({
          key, icon: GB_PLAYS_MENUS[key].icon,
          name: gbT(GB_PLAYS_MENUS[key].name), hint: gbT(GB_PLAYS_MENUS[key].hint)
        }))
      } : null
    };
  }

  /**
   * A rule saved the moment it changes; a slider's number shown as it moves.
   * The window as tall as what is open in it (0.148.0): at 640 the six parts
   * sat in the top half.
   */
  _onRender(context, options) {
    super._onRender?.(context, options);
    gbFitToContent(this);
    for (const input of this.element?.querySelectorAll?.("[data-rule]") ?? []) {
      input.addEventListener("change", () => this.#saveRule(input));
      if (input.type === "range") input.addEventListener("input", () => {
        const shown = input.closest(".gb-plays-rule")?.querySelector(".gb-plays-range-value");
        if (shown) shown.textContent = input.value;
      });
    }
  }

  async #saveRule(input) {
    const key = input.dataset.rule;
    const meta = game.settings.settings.get(`${GB_ID}.${key}`);
    if (!meta) return;
    await game.settings.set(GB_ID, key, gbPlaysRuleValue(input.dataset.kind, input));
    if (meta.requiresReload) foundry.applications.settings.SettingsConfig.reloadConfirm?.({ world: true });
    // A rule others hang on draws the list again, so they come and go with it (0.174.0).
    if (Object.values(GB_PLAYS_WHEN).some(([on]) => on === key)) this.render();
  }

  static async #onToggle(event, target) {
    const part = gbPlaysPart(target?.dataset?.part);
    if (!part?.setting || (gbIsSw5e() && GB_PLAYS_SW5E_OFF.includes(part.id))) return;
    await game.settings.set(GB_ID, part.setting, !gbPlaysOn(part.id));
    this.render();
  }

  static async #onQuick(event, target) {
    const choice = target?.dataset?.choice;
    if (!GB_PLAYS_QUICK.includes(choice)) return;
    await gbApplyFirstRun(choice);
    gbInfo("Plays.QuickDone", { choice: gbT(GB_FIRST_RUN_CARDS.find(card => card.id === choice)?.name ?? "") });
    this.render();
  }

  static #onRules(event, target) {
    const id = target?.dataset?.part;
    this.openPart = this.openPart === id ? null : id;
    this.render();
  }

  /** A rule's ?: its whole explanation opens under its short line, and shuts again (0.174.0). Nothing is saved. */
  static #onRuleHelp(event, target) {
    const full = target?.closest?.(".gb-plays-rule-words")?.querySelector?.(".gb-plays-full");
    if (!full) return;
    full.hidden = !full.hidden;
    target.setAttribute("aria-expanded", String(!full.hidden));
  }

  static #onMenu(event, target) {
    GB_PLAYS_MENUS[target?.dataset?.menu]?.open();
  }
}

/** What the world saved for a rule: straight from it, never through gbSetting's off answers. */
function gbPlaysSaved(key) {
  try { return game.settings.get(GB_ID, key); } catch { return null; }
}

/** Open What this world plays, for a GM. */
function gbOpenPlays() {
  if (!game.user?.isGM) return null;
  const open = gbOpenWindow("grand-bazaar-plays");
  if (open) { open.render({ force: true }); open.bringToFront?.(); return open; }
  return new GBPlaysWindow().render(true);
}

/**
 * Foundry's own Settings list (0.178.0): the rows still there (Read me first, What this world plays, Table colour, Sound,
 * Motion) take the same short line as a rule in What this world plays, GRAND-BAZAAR.Short.<key>, with the whole hint behind
 * a small ? that opens under it. A setting row is found by its input's name, a menu row by Foundry 13's
 * button[data-key="grand-bazaar.<key>"]; the key is the part after the dot. A row with no short line is left as it is,
 * and a second render changes nothing.
 * @param {HTMLElement} root  the Settings window
 */
function gbShortenSettingsHints(root) {
  if (!root?.querySelector) return;
  const esc = (s) => foundry.utils.escapeHTML?.(String(s)) ?? String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
  const rows = [
    ...[...(game.settings?.settings ?? [])].filter(([, cfg]) => cfg?.config).map(([id, cfg]) => [id, `[name="${id}"]`, cfg]),
    ...[...(game.settings?.menus ?? [])].map(([id, cfg]) => [id, `button[data-key="${id}"]`, cfg])
  ];
  for (const [id, selector, cfg] of rows) {
    if (cfg?.namespace !== GB_ID || typeof cfg.hint !== "string" || !id.startsWith(`${GB_ID}.`)) continue;
    const line = gbLabel("Short", id.slice(GB_ID.length + 1), "");
    if (!line) continue;
    const hint = root.querySelector(selector)?.closest?.(".form-group")?.querySelector?.(".hint");
    if (!hint || hint.dataset.gbShort) continue;
    hint.dataset.gbShort = "1";
    const help = esc(gbT("Plays.MoreHelp"));
    hint.innerHTML = `${esc(line)} <details class="gb-set-help"><summary title="${help}" aria-label="${help}">?</summary><span class="gb-set-help-full">${esc(game.i18n.localize(cfg.hint))}</span></details>`;
  }
}

globalThis.Hooks?.on?.("renderSettingsConfig", (app, html) => {
  try { gbShortenSettingsHints(typeof html?.querySelector === "function" ? html : (html?.[0] ?? app?.element)); }
  catch (err) { console.warn("Angel's Emporium | the Settings list's short lines failed:", err); }
});

Object.assign(globalThis, { GBPlaysWindow, GB_PLAYS_MENUS, GB_PLAYS_QUICK });

(globalThis.GB_RAN ??= new Set()).add("scripts/plays-ui.js");
