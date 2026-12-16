/**
 * grand-bazaar | scribe-ui.js
 *
 * Scribing a scroll in a running world: the GM's client begins it (charges
 * the gold, has dnd5e build the scroll now, puts the job on the commission
 * clock as a craft by hand, uses the ink) and finishes it (the stored scroll,
 * into the caster's bag). The rules are scribe.js's.
 * docs/superpowers/specs/2026-10-04-scroll-scribing-design.md
 */

/** An actor's item by id, from a live collection or a plain list. */
function gbScribeItem(actor, id) {
  if (!actor || !id) return null;
  return actor.items?.get?.(id) ?? [...(actor.items ?? [])].find(i => String(i?.id) === String(id)) ?? null;
}

/** What spoiling needs to judge an ink: the time now, and the setting's days. */
function gbScribeInkOpts() {
  return { now: Number(game.time?.worldTime) || 0, spoilDays: Number(gbSetting("rareSpoilDays", 0)) || 0 };
}

/**
 * Begin a scroll. On the GM's client: a GM's own press, or a player's request
 * (requestedBy, who hears any refusal). Nothing is taken until every check
 * passes: the setting, the spell still the caster's own, the ink still there
 * and strong enough (and there at all for a great scroll), the purse, and
 * dnd5e building the scroll. Then the gold, the job (recorded before the ink
 * is used, as a craft's record comes before its parts), the saga, the ink.
 *
 * The scroll is built now, not when the days are done: in a modern world
 * dnd5e gives a scroll made from a character's own spell that caster's save
 * DC and attack bonus, and those are the caster's on the day it was written.
 *
 * @param {Actor} actor
 * @param {{spellId: string, inkId?: string}} press
 * @param {string|null} [requestedBy]
 * @returns {Promise<object|null>} the job, or null when refused
 */
function gbStartScribe(actor, press = {}, requestedBy = null) {
  // One at a time for a caster: two presses at once on one ink would both
  // pass the checks before either had used it (v0.113.6).
  return gbOneAtATime(`scribe:${actor?.uuid ?? ""}`, () => gbStartScribeNow(actor, press, requestedBy));
}

/** The start itself, one press at a time per caster. */
async function gbStartScribeNow(actor, { spellId, inkId = "" } = {}, requestedBy = null) {
  const refuse = (key, data = null) => {
    if (requestedBy) gbTellUser(requestedBy, "warn", key, data);
    else gbWarn(key, data);
    return null;
  };
  if (!actor) return null;
  if (!gbSetting("scribeScrolls", true)) return refuse("Scribe.Off");

  const spell = gbScribeItem(actor, spellId);
  if (!spell || !gbIsOwnSpell(spell)) return refuse("Scribe.SpellGone", { actor: actor.name });
  const level = gbSpellLevel(spell);

  const ink = inkId ? gbScribeItem(actor, inkId) : null;
  if (inkId && (!ink || !(Number(ink.system?.quantity ?? 1) >= 1) || !gbInkFits(gbScribeHarvestOf(ink), level, gbScribeInkOpts()))) {
    return refuse("Scribe.InkGone");
  }
  const cost = gbScribeCost(level, gbCurrentRuleset(), { ink: !!ink });
  if (cost.needsInk && !ink) return refuse("Scribe.NeedsInk", { level });
  if (gbCoinsToGp(gbPurseOf(actor)) < cost.gp) return refuse("Scribe.CannotAfford", { actor: actor.name, gp: gbGpText(cost.gp) });

  let scroll = null;
  try {
    // A world the Bazaar runs by the 2014 rules gets the 2014 scroll (the
    // scroll table's DC), whatever dnd5e itself is set to (v0.113.6).
    const table = gbCurrentRuleset() === "legacy" ? gbScrollTableValues(level) : null;
    const made = await Item.implementation.createScrollFromSpell(spell, {}, { dialog: false, ...(table ? { values: table } : {}) });
    scroll = made ? (typeof made.toObject === "function" ? made.toObject() : structuredClone(made)) : null;
  } catch (err) {
    console.warn(`Angel's Emporium | dnd5e could not make a scroll of ${spell.name}:`, err);
    scroll = null;
  }
  if (!scroll?.name) return refuse("Scribe.CannotBuild", { spell: spell.name });
  delete scroll._id;

  const esc = (s) => foundry.utils.escapeHTML?.(String(s)) ?? String(s);
  const say = (content) => ChatMessage.create(gbRehearsalMessage(actor, { speaker: { alias: actor.name }, content: `<div class="grand-bazaar-report">${content}</div>` }));
  // Crafting time off (v0.118.0): the scroll is an Arcana check, written the
  // moment it is met. Before the gold: a miss spends nothing and keeps the
  // ink; a natural 1 spoils the ink, if one was used, and spends nothing else.
  const clock = gbCraftClock();
  const dc = clock ? 0 : gbScribeArcanaDc(level);
  let rollTotal = 0;
  if (!clock) {
    const rolled = await gbRollSkillCheck({ actor, skill: "arc", dc, requestedBy, wantNatural: true,
      label: gbT("Scribe.WorkLabel", { scroll: scroll.name }) });
    if (!rolled || !Number.isFinite(Number(rolled.total))) return refuse("Roll.Empty");
    rollTotal = Number(rolled.total);
    const check = `<div class="gb-report-meta">${gbT("Card.Check", { skill: esc(CONFIG.DND5E?.skills?.arc?.label ?? "Arcana"), total: rollTotal, dc })}</div>`;
    if (rolled.fumble) {
      // The ink, as the bag holds it now: the roll can stay open a while, and
      // an ink gone meanwhile is simply not spoiled twice.
      if (ink) {
        try {
          const now = actor.items?.get?.(ink.id) ?? ink;
          const held = Number(now.system?.quantity) || 1;
          if (held > 1) await now.update({ "system.quantity": held - 1 });
          else await now.delete();
        } catch (err) { console.warn("Angel's Emporium | the spoiled ink was already gone:", err); }
      }
      await say(`<div class="gb-no">${ink ? gbT("Scribe.Spoiled", { actor: esc(actor.name), ink: esc(ink.name) }) : gbT("Scribe.Slipped", { actor: esc(actor.name) })}</div>${check}`);
      return null;
    }
    if (rollTotal < dc) {
      await say(`<div class="gb-no">${gbT("Scribe.Missed", { actor: esc(actor.name), scroll: esc(scroll.name) })}</div>${check}`);
      return null;
    }
  }

  if (cost.gp > 0 && !(await gbChargeCommission(actor, cost.gp, null))) {
    return refuse("Scribe.CannotAfford", { actor: actor.name, gp: gbGpText(cost.gp) });
  }

  const days = cost.days;
  const record = gbCraftRecord({
    id: foundry.utils.randomID(),
    actorUuid: actor.uuid, actorName: actor.name,
    plan: { scroll, spell: spell.name, level, ink: ink?.name ?? "", parts: ink ? [{ name: ink.name, qty: 1 }] : [] },
    feeGp: cost.gp, days, dc, rollTotal,
    // Off the clock it is due now, and written below.
    dueWorldTime: (Number(game.time?.worldTime) || 0) + (clock ? days * 86400 : 0),
    // The ink is a rare part, and magic is never lost: a cancel hands it back.
    returnOnCancel: ink ? gbMagicReturnable([{ item: ink, take: 1 }]) : []
  });
  record.itemName = scroll.name;
  if (!clock) { record.instant = true; record.checkLabel = CONFIG.DND5E?.skills?.arc?.label ?? "Arcana"; }
  await gbAddCommission(record);
  if (clock) await gbSagaRecordQuietly({ type: "craft-begun", by: actor.uuid, byName: actor.name, item: scroll.name, shop: "", days }, actor);

  if (ink) {
    const held = Number(ink.system?.quantity) || 1;
    if (held > 1) await ink.update({ "system.quantity": held - 1 });
    else await ink.delete();
  }

  // Off the clock: written here, by the path the clock would take, so the
  // scroll, the ledger and the saga read as a scroll that waited its days.
  if (!clock) {
    await gbOneAtATime("commissions", () => gbResolveDueNow(Number(game.time?.worldTime) || 0, record.id));
    const after = gbAllCommissions().find(r => r.id === record.id) ?? record;
    // Met, and still nothing written: the player hears it, not silence.
    if (after.state === "orphaned") await say(`<div class="gb-no">${gbT("Craft.CameToNothing", { item: esc(scroll.name) })}</div>`);
    return after;
  }

  await ChatMessage.create(gbRehearsalMessage(actor, {
    speaker: { alias: actor.name },
    content: `
      <div class="grand-bazaar-report">
        ${gbT("Scribe.Started", { actor: esc(actor.name), scroll: esc(scroll.name) })}
        <div class="gb-report-meta">${gbCount("Card.Days", days, { days })}</div>
        ${ink ? `<div class="gb-report-meta">${gbT("Scribe.InInk", { ink: esc(ink.name) })}</div>` : ""}
        ${cost.gp > 0 ? `<div class="gb-report-meta">${esc(gbT("Craft.Paid", { gp: gbGpText(cost.gp) }))}</div>` : ""}
      </div>`
  }));
  return record;
}

/**
 * Finish a scroll: the one built when it was begun, into the caster's bag,
 * saying who wrote it and in what ink. Called by gbApplyCraft for a job that
 * carries a scroll.
 *
 * @param {Actor} actor
 * @param {object} record
 * @returns {Promise<Item|null>}
 */
async function gbApplyScribe(actor, record) {
  const plan = record?.plan;
  if (!actor || !plan?.scroll) return null;
  const data = structuredClone(plan.scroll);
  delete data._id;
  const esc = (s) => foundry.utils.escapeHTML?.(String(s)) ?? String(s);
  const line = plan.ink
    ? gbT("Scribe.ScribedInk", { actor: esc(actor.name), ink: esc(plan.ink) })
    : gbT("Scribe.Scribed", { actor: esc(actor.name) });
  foundry.utils.setProperty(data, "system.quantity", 1);
  foundry.utils.setProperty(data, "system.description.value", `<p><em>${line}</em></p>${data.system?.description?.value ?? ""}`);
  foundry.utils.setProperty(data, `flags.${GB_ID}.supplied`, true);
  foundry.utils.setProperty(data, `flags.${GB_ID}.scribed`, { spell: String(plan.spell ?? ""), ink: String(plan.ink ?? "") });
  try {
    const [item] = await actor.createEmbeddedDocuments("Item", [data]);
    return item ?? null;
  } catch (err) {
    console.error("Angel's Emporium | could not create the scribed scroll:", err);
    return null;
  }
}

// ── the picker and players' presses ─────────────────────────────────────

/** The socket kind a player's Scribe it travels as. */
const GB_SCRIBE_REQUEST = "scribeRequest";

/**
 * Whether the Workbench offers scribing: by hand (never at a shop), with the
 * setting on, to a character with a spell of their own.
 *
 * @param {Actor} actor
 * @param {Actor|null} [merchant]
 * @returns {boolean}
 */
function gbCanScribe(actor, merchant = null) {
  if (!actor || merchant || !gbSetting("scribeScrolls", true)) return false;
  return gbScribeSpells(actor.items ?? []).length > 0;
}

/** A spell's level as the picker says it: "cantrip", "level 3". */
function gbScribeLevelLabel(level) {
  return Number(level) > 0 ? gbT("Scribe.LevelN", { level: Number(level) }) : gbT("Scribe.Cantrip");
}

/**
 * The save DC the scroll will carry, as dnd5e decides it in
 * createScrollFromSpell: in a modern world, a character's own spell takes its
 * class's save DC (else the actor's); otherwise the scroll table, from the
 * spell's level down. Null when neither says.
 *
 * @param {Item} spell
 * @returns {number|null}
 */
function gbScribeDC(spell) {
  let modern = false;
  try { modern = game.settings.get("dnd5e", "rulesVersion") === "modern"; } catch { modern = false; }
  if (modern && gbCurrentRuleset() !== "legacy" && spell?.actor) {
    const cls = spell.actor.spellcastingClasses?.[spell.system?.sourceClass];
    const dc = Number(cls ? cls.spellcasting?.save : spell.actor.system?.attributes?.spell?.dc);
    if (dc > 0) return dc;
  }
  return gbScrollTableValues(gbSpellLevel(spell))?.dc ?? null;
}

/** The scroll table's {bonus, dc} for a spell of this level: its own row, else the nearest below. */
function gbScrollTableValues(level) {
  const values = CONFIG.DND5E?.spellScrollValues ?? {};
  for (let l = Number(level) || 0; l >= 0; l--) {
    const row = values[l];
    if (Number(row?.dc) > 0) return { bonus: Number(row.bonus) || 0, dc: Number(row.dc) };
  }
  return null;
}

/**
 * A player's Scribe it, to the GM's client that writes. With no GM there,
 * nothing is sent and the player is told.
 *
 * @param {Actor} actor
 * @param {{spellId: string, inkId?: string}} press
 */
function gbRequestScribe(actor, { spellId, inkId = "" } = {}) {
  if (!actor || !spellId) return;
  gbAskGM(GB_SCRIBE_REQUEST, { actorUuid: actor.uuid, spellId: String(spellId), inkId: String(inkId ?? "") }, { asked: gbCraftClock() ? "Scribe.AskedLedger" : "Scribe.Asked" });
}

/**
 * The GM's side of that: only for a character the sender owns. The sender is
 * the one Foundry's server names (it relays a module's message with the
 * sending user's id), never the userId the message carries, which a player
 * could write as anyone's.
 */
async function gbOnScribeRequest(data, senderId = null) {
  if (data?.kind !== GB_SCRIBE_REQUEST) return;
  const asked = await gbFromRequest(data, senderId);
  if (asked) await gbStartScribe(asked.actor, { spellId: String(data.spellId ?? ""), inkId: String(data.inkId ?? "") }, asked.user.id);
}

const { ApplicationV2: GBScribeAppV2, HandlebarsApplicationMixin: GBScribeHbs } = foundry.applications.api;

/** The picker: a spell, an ink, what it takes, and Scribe it. */
class GBScribe extends GBScribeHbs(GBScribeAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-scribe",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Scribe.Window", icon: "fas fa-feather", resizable: true },
    position: { width: 420, height: 340 },
    classes: ["grand-bazaar", "gb-dialog", "gb-scribe"],
    actions: { scribe: GBScribe.#onScribe }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/scribe.hbs" } };

  constructor(options = {}) {
    super(options);
    this.actor = options.actor ?? null;
  }

  /** The spell and ink chosen; empty until chosen. */
  spellId = "";
  inkId = "";
  /** Whether the ink was picked by the window for a great scroll, not by the player. */
  inkAuto = false;

  /**
   * A new spell: an ink the window picked for a great scroll goes back to
   * plain ink for a lesser one (a dragon's heart is never spent unasked), and
   * any ink stays only while it can still carry the spell.
   */
  chooseSpell(id) {
    this.spellId = String(id ?? "");
    const spell = gbScribeItem(this.actor, this.spellId);
    const level = spell ? gbSpellLevel(spell) : 0;
    if (this.inkAuto && level < GB_SCRIBE_INK_LEVEL) this.inkId = "";
    if (this.inkId && !(spell && gbInkFits(gbScribeHarvestOf(gbScribeItem(this.actor, this.inkId)), level, gbScribeInkOpts()))) {
      this.inkId = "";
    }
    if (!this.inkId) this.inkAuto = false;
  }

  /** An ink the player chose. */
  chooseInk(id) {
    this.inkId = String(id ?? "");
    this.inkAuto = false;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element?.querySelector?.('select[name="spell"]')?.addEventListener("change", (event) => {
      this.chooseSpell(event.target.value);
      this.render();
    });
    this.element?.querySelector?.('select[name="ink"]')?.addEventListener("change", (event) => {
      this.chooseInk(event.target.value);
      this.render();
    });
  }

  async _prepareContext() {
    const actor = this.actor;
    const spells = gbScribeSpells(actor?.items ?? []);
    if (!spells.length) return { none: gbT("Scribe.NoSpells", { actor: actor?.name ?? "" }), spells: [], inks: [] };
    if (!spells.some(s => s.id === this.spellId)) this.chooseSpell(spells[0].id);
    const chosen = spells.find(s => s.id === this.spellId);
    const level = chosen.level;
    const inks = gbScribeInks(actor.items ?? [], level, gbScribeInkOpts());
    if (this.inkId && !inks.some(i => i.id === this.inkId)) { this.inkId = ""; this.inkAuto = false; }
    // A great scroll has no plain ink: the weakest ink that can carry it.
    const great = level >= GB_SCRIBE_INK_LEVEL;
    if (great && !this.inkId && inks.length) {
      this.inkId = [...inks].sort((a, b) => a.cr - b.cr || a.name.localeCompare(b.name))[0].id;
      this.inkAuto = true;
    }
    const cost = gbScribeCost(level, gbCurrentRuleset(), { ink: !!this.inkId });
    const dc = gbScribeDC(gbScribeItem(actor, chosen.id));
    // Crafting time off (v0.118.0): the days are a suggestion, and the
    // Arcana check, and what a natural 1 costs, are said before the press.
    const clock = gbCraftClock();
    const days = clock ? gbCount("Card.Days", cost.days, { days: cost.days }) : gbCount("Card.DaysUsually", cost.days);
    const inkName = this.inkId ? (inks.find(i => i.id === this.inkId)?.name ?? "") : "";
    const gp = gbGpText(cost.gp);
    const purse = gbCoinsToGp(gbPurseOf(actor));
    const poor = purse + 0.001 < cost.gp;
    // Said as the Workbench says it, with what is held (0.131.0).
    const reason = great && !this.inkId ? gbT("Scribe.NeedsInk", { level })
      : poor ? gbT("Craft.NeedsHas", { fee: gp, have: gbHeldGpText(purse) }) : "";
    return {
      actorName: actor.name,
      spells: spells.map(s => ({ id: s.id, selected: s.id === this.spellId,
        label: gbT("Scribe.SpellLabel", { name: s.name, level: gbScribeLevelLabel(s.level) }) })),
      plainInk: !great,
      inks: inks.map(i => ({ id: i.id, selected: i.id === this.inkId,
        label: great ? i.name : gbT("Scribe.InkHalves", { name: i.name }) })),
      line: dc ? gbT("Scribe.Line", { days, gp, dc }) : gbT("Scribe.LineNoDC", { days, gp }),
      risk: clock ? "" : inkName ? gbT("Scribe.RiskInk", { dc: gbScribeArcanaDc(level), ink: inkName }) : gbT("Scribe.Risk", { dc: gbScribeArcanaDc(level) }),
      canScribe: !reason,
      reason
    };
  }

  static async #onScribe(event, target) {
    if (!this.actor || !this.spellId) return;
    if (target) target.disabled = true;
    const press = { spellId: this.spellId, inkId: this.inkId };
    if (game.user?.isGM) await gbStartScribe(this.actor, press);
    else gbRequestScribe(this.actor, press);
    this.close();
  }
}

/** Open the picker for a character, reusing one already open for them. */
function gbOpenScribe({ actor } = {}) {
  if (!actor) return null;
  const open = gbOpenWindow("grand-bazaar-scribe");
  if (open && open.actor === actor) { open.render({ force: true }); open.bringToFront?.(); return open; }
  open?.close?.();
  return new GBScribe({ actor }).render(true);
}

Object.assign(globalThis, { GB_SCRIBE_REQUEST, GBScribe });

(globalThis.GB_RAN ??= new Set()).add("scripts/scribe-ui.js");
