/**
 * grand-bazaar | table-colour.js
 *
 * The table colour (the shared window look, "Paper under the plate"): one
 * choice a GM makes once, which sets the four colours every window's plate,
 * tab strip, trim and headings are drawn in. It is a choice about the table,
 * not a rule about which campaign is loaded: it replaces the stylesheet's old
 * switch on Lorekeeper's body class.
 *
 * Two world settings. `tableColour` is "" (not chosen), one of the four
 * tables, or "own"; `tableColourOwn` holds the GM's own four colours. While
 * this module's is not chosen it follows a sibling module's, if one is on and
 * has one (the spec's stopgap until the owner rules on how the three share).
 *
 * The first half is pure. The window and the hooks are at the foot.
 */

/** The four tables, in the order the window lists them. Sea is the default. */
const GB_TABLES = Object.freeze({
  sea: Object.freeze({ cover: "#121b2c", plate: "#1c2a45", trim: "#d3ae5e", rubric: "#8f2f24" }),
  blood: Object.freeze({ cover: "#1c0e15", plate: "#4a0f13", trim: "#d8d2c8", rubric: "#8f1a1f" }),
  forest: Object.freeze({ cover: "#101a14", plate: "#1d3326", trim: "#c9b56a", rubric: "#7a3b1a" }),
  slate: Object.freeze({ cover: "#17191d", plate: "#2a2e36", trim: "#c3c9d3", rubric: "#434d5e" })
});

/** The four colours a table sets, in the order they are asked for. */
const GB_TABLE_PARTS = Object.freeze(["cover", "plate", "trim", "rubric"]);

/** What the window calls each table and each of the four colours: a name, and a line under it. */
const GB_TABLE_WORDS = Object.freeze({
  sea: ["Table.Sea.Name", "Table.Sea.Line"],
  blood: ["Table.Blood.Name", "Table.Blood.Line"],
  forest: ["Table.Forest.Name", "Table.Forest.Line"],
  slate: ["Table.Slate.Name", "Table.Slate.Line"],
  cover: ["Table.Part.Cover.Name", "Table.Part.Cover.Hint"],
  plate: ["Table.Part.Plate.Name", "Table.Part.Plate.Hint"],
  trim: ["Table.Part.Trim.Name", "Table.Part.Trim.Hint"],
  rubric: ["Table.Part.Rubric.Name", "Table.Part.Rubric.Hint"]
});

/** The modules that share the look, in the order this one follows them. */
const GB_TABLE_SIBLINGS = Object.freeze(["the-lorekeeper", "the-bestiary"]);

/** The paper and the ink on it, the same at every table: what the own colours are checked against. */
const GB_TABLE_PAPER = "#efe5cf";
const GB_TABLE_ON_PLATE = "#f3ecd8";

/** @param {*} value @returns {string|null} a lower-case #rrggbb, or null for anything else */
function gbTableHex(value) {
  const text = String(value?.css ?? value ?? "").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  if (/^#[0-9a-f]{3}$/.test(text)) return `#${[...text.slice(1)].map(c => c + c).join("")}`;
  return null;
}

/**
 * The four colours of a choice. A table's own; for "own", the GM's four, each
 * falling back to Sea's when it is missing or is not a colour.
 * @param {string} choice
 * @param {object} [own]
 * @returns {{cover: string, plate: string, trim: string, rubric: string}}
 */
function gbTableColours(choice, own = {}) {
  if (choice === "own") {
    return Object.fromEntries(GB_TABLE_PARTS.map(part => [part, gbTableHex(own?.[part]) ?? GB_TABLES.sea[part]]));
  }
  return { ...(GB_TABLES[choice] ?? GB_TABLES.sea) };
}

/**
 * Whose choice counts: this module's, else the first sibling's that has one,
 * else Sea.
 * @param {{choice: string, own: object}} mine
 * @param {Array<{id: string, choice: string, own: object}>} [siblings] those that are on, in order
 * @returns {{choice: string, own: object, from: string|null}} `from` is the sibling followed, or null
 */
function gbTableResolve(mine, siblings = []) {
  const known = (choice) => choice === "own" || choice in GB_TABLES;
  if (known(mine?.choice)) return { choice: mine.choice, own: mine.own ?? {}, from: null };
  const lead = siblings.find(s => known(s?.choice));
  if (lead) return { choice: lead.choice, own: lead.own ?? {}, from: lead.id };
  return { choice: "sea", own: {}, from: null };
}

/** Relative luminance of a #rrggbb colour (WCAG). */
function gbTableLuminance(hex) {
  const n = parseInt(gbTableHex(hex)?.slice(1) ?? "000000", 16);
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** Contrast of two colours, 1 to 21 (WCAG). */
function gbTableContrast(a, b) {
  const [hi, lo] = [gbTableLuminance(a), gbTableLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The pairs a table's colours are read in, and which of them fall short of
 * 4.5 to 1: the title on the plate, the window's word on the plate, a tab on
 * the cover, and a heading on the paper.
 * @returns {string[]} the short pairs, by name: "plate", "trim", "cover", "rubric"
 */
function gbTableShortfalls(colours) {
  const pairs = [
    ["plate", GB_TABLE_ON_PLATE, colours.plate],
    ["trim", colours.trim, colours.plate],
    ["cover", colours.trim, colours.cover],
    ["rubric", colours.rubric, GB_TABLE_PAPER]
  ];
  return pairs.filter(([, ink, ground]) => gbTableContrast(ink, ground) < 4.5).map(([name]) => name);
}

/* ── Foundry from here down ─────────────────────────────────────────────── */

/** A world setting of a module, or the fallback when it is not there to read. */
function gbTableSetting(id, key, fallback) {
  try { return game.settings.get(id, key) ?? fallback; } catch { return fallback; }
}

/** The choice in force now: this world's, a sibling's, or Sea. */
function gbTableNow() {
  const mine = { choice: gbTableSetting(GB_ID, "tableColour", ""), own: gbTableSetting(GB_ID, "tableColourOwn", {}) };
  const siblings = GB_TABLE_SIBLINGS.filter(id => game.modules?.get?.(id)?.active)
    .map(id => ({ id, choice: gbTableSetting(id, "tableColour", ""), own: gbTableSetting(id, "tableColourOwn", {}) }));
  return gbTableResolve(mine, siblings);
}

/** Put the four colours where the stylesheet reads them, and draw an open Table colour window again. */
function gbApplyTableColour() {
  const now = gbTableNow();
  const colours = gbTableColours(now.choice, now.own);
  const root = document.documentElement;
  for (const part of GB_TABLE_PARTS) root.style.setProperty(`--gb-${part}`, colours[part]);
  root.dataset.gbTable = now.choice;
  const open = foundry.applications.instances?.get?.("grand-bazaar-table-colour");
  if (open?.rendered) open.render();
}

/** The two settings, the Settings row that opens the window, and the hooks that keep the colours current. */
function gbRegisterTableColour() {
  game.settings.register(GB_ID, "tableColour", { scope: "world", config: false, type: String, default: "", onChange: () => gbApplyTableColour() });
  game.settings.register(GB_ID, "tableColourOwn", { scope: "world", config: false, type: Object, default: {}, onChange: () => gbApplyTableColour() });
  game.settings.registerMenu(GB_ID, "tableColourMenu", {
    name: "GRAND-BAZAAR.Setting.TableColour.Name",
    label: "GRAND-BAZAAR.Setting.TableColour.Label",
    hint: "GRAND-BAZAAR.Setting.TableColour.Hint",
    icon: "fas fa-palette",
    type: GBTableColour,
    restricted: true
  });
  Hooks.once("setup", () => gbApplyTableColour());
  // A sibling's choice made (its first save creates the setting) or changed, while this one follows it.
  for (const hook of ["createSetting", "updateSetting"]) {
    Hooks.on(hook, (setting) => {
      if (GB_TABLE_SIBLINGS.some(id => String(setting?.key ?? "").startsWith(`${id}.tableColour`))) gbApplyTableColour();
    });
  }
}

const { ApplicationV2: GBTableAppV2, HandlebarsApplicationMixin: GBTableHbs } = foundry.applications.api;

/** Table colour: five choices and, for "own", four colours. Saved the moment one is picked. */
class GBTableColour extends GBTableHbs(GBTableAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-table-colour",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.TableColour", icon: "fas fa-palette", resizable: true },
    position: { width: 520, height: 640 },
    classes: ["grand-bazaar", "gb-dialog", "gb-table-colour"],
    actions: {}
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/table-colour.hbs" } };

  async _prepareContext() {
    const saved = gbTableSetting(GB_ID, "tableColour", "");
    const own = gbTableSetting(GB_ID, "tableColourOwn", {});
    const now = gbTableNow();
    const follows = now.from ? (game.modules.get(now.from)?.title ?? now.from) : null;
    const swatch = (colours) => GB_TABLE_PARTS.map(part => `--gb-sw-${part}: ${colours[part]}`).join("; ");
    const choice = (id, name, line, colours) => ({ id, name, line, checked: saved === id, swatch: swatch(colours) });
    const ownColours = gbTableColours("own", own);
    const short = saved === "own" ? gbTableShortfalls(ownColours) : [];
    return {
      choices: [
        choice("", gbT("Table.Unset.Name"), follows ? gbT("Table.Unset.LineFollows", { module: follows }) : gbT("Table.Unset.Line"),
          gbTableColours(now.from ? now.choice : "sea", now.own)),
        ...Object.keys(GB_TABLES).map(id => choice(id, gbT(GB_TABLE_WORDS[id][0]), gbT(GB_TABLE_WORDS[id][1]), GB_TABLES[id])),
        choice("own", gbT("Table.Own.Name"), gbT("Table.Own.Line"), ownColours)
      ],
      own: saved === "own",
      parts: GB_TABLE_PARTS.map(part => ({ part, name: gbT(GB_TABLE_WORDS[part][0]), hint: gbT(GB_TABLE_WORDS[part][1]),
        value: ownColours[part] })),
      warning: short.length ? gbT("Table.Short") : "",
      looks: gbLookChoices()
    };
  }

  /** Bound on change, so a keyboard's arrow keys pick as a click does. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    gbFitToContent(this);
    for (const input of this.element?.querySelectorAll?.('input[name="gb-table"]') ?? []) {
      input.addEventListener("change", () => { if (input.checked) game.settings.set(GB_ID, "tableColour", input.value); });
    }
    for (const input of this.element?.querySelectorAll?.('input[name="gb-look"]') ?? []) {
      input.addEventListener("change", () => { if (input.checked) game.settings.set(GB_ID, "campaignLook", input.value); });
    }
    for (const input of this.element?.querySelectorAll?.("input[data-part]") ?? []) {
      input.addEventListener("change", () => {
        const hex = gbTableHex(input.value);
        if (!hex) return;
        game.settings.set(GB_ID, "tableColourOwn", { ...gbTableColours("own", gbTableSetting(GB_ID, "tableColourOwn", {})), [input.dataset.part]: hex });
      });
    }
  }
}

/** The campaign theme's choices for the window: plain, follow the campaign (saying what that is now), or one of four. */
function gbLookChoices() {
  let chosen = "";
  try { chosen = String(game.settings.get(GB_ID, "campaignLook") ?? ""); } catch { chosen = ""; }
  const now = gbSuggestedLook({ lorekeeper: (() => { try { const t = game.modules.get("the-lorekeeper")?.api?.theme?.(); return gbIsLook(t) ? t : null; } catch { return null; } })(),
    worldName: game.world?.title ?? "" });
  // Not chosen yet: the shops follow a campaign Lorekeeper or the world's name can name, else they are plain.
  const unset = chosen === "" ? (gbWorldLook() ? "auto" : "none") : chosen;
  return [
    { id: "none", look: "none", name: gbT("Look.Plain.Name"), line: gbT("Look.Plain.Line"), checked: unset === "none" },
    { id: "auto", look: now, name: gbT("Look.Auto.Name"), line: gbT("Look.Auto.Line", { look: gbT(GB_LOOK_WORDS[now][0]) }), checked: unset === "auto" },
    ...GB_LOOKS.map(id => ({ id, look: id, name: gbT(GB_LOOK_WORDS[id][0]), line: gbT(GB_LOOK_WORDS[id][1]), checked: unset === id }))
  ];
}

Object.assign(globalThis, { GB_TABLES, GB_TABLE_PARTS, GB_TABLE_SIBLINGS, GBTableColour, gbTableHex, gbTableColours, gbTableResolve,
  gbTableContrast, gbTableShortfalls, gbApplyTableColour, gbRegisterTableColour });

(globalThis.GB_RAN ??= new Set()).add("scripts/table-colour.js");
