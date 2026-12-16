/**
 * grand-bazaar | revisit-ui.js
 *
 * "The party is back." A slider, and what it does.
 *
 * Built on the restock path rather than the generate one, deliberately.
 * gbGenerateShop on an existing actor builds a whole fresh plan and writes it,
 * which means a new shopkeeper and a standing reset to nothing -- measured, and
 * the sheet's Stock button has always done it. For a returning party that is
 * exactly wrong: the person behind the counter is the thing they remember.
 */

const { ApplicationV2: GBRevisitAppV2, HandlebarsApplicationMixin: GBRevisitHbs } = foundry.applications.api;

/**
 * Work out what a visit at this level would add, without writing anything.
 *
 * Its own function so the dialog can show the answer before the GM commits,
 * which is the contract every other screen in this module keeps.
 *
 * @param {Actor} actor
 * Seeded on the shop and the level, not on the moment. A shop at level 14 has a
 * definite inventory, so previewing and committing agree without a token being
 * passed between them, and pressing this twice at the same level converges on
 * that inventory instead of inflating the shelf a little every time. Measured
 * live with a per-dialog random seed: a second look at level 14 offered three
 * entirely different items, and a GM could have kept going forever.
 *
 * @param {number} level
 * @returns {Promise<{arrivals: object[], plan: object, theme: object}|null>}
 */
async function gbPlanRevisit(actor, level) {
  const shop = gbShopData(actor);
  if (!shop) return null;

  const theme = gbApplyPack(gbResolveTheme(shop.themeId, gbSetting("themeOverrides", {})), gbActivePack());
  if (!theme) {
    gbWarn("Restock.ThemeMissing", { actor: actor.name });
    return null;
  }

  const { entries, skippedPacks } = await gbBuildCatalog({
    includeSpells: !!theme.scrolls, settingPack: gbAllPacks().find(p => p.id === shop.settingPackId) ?? null
  });

  const dials = { ...shop.dials, level, seed: `${shop.seed}:revisit:${level}` };
  const plan = gbGenerateStock({ theme, dials, catalog: entries, vocab: gbActiveVocab(), skippedPacks });

  // Plan entries are {uuid, qty, priceGp}; the catalogue is where names live.
  // Both the comparison and the preview list need them, so they are put on here
  // once rather than looked up twice.
  const named = new Map(entries.map(row => [row.uuid, row.name]));
  const decorated = plan.entries.map(e => ({ ...e, name: named.get(e.uuid) ?? "" }));

  const stocked = actor.items.contents.map(i => i.name);

  return { arrivals: gbNewArrivals(decorated, stocked), plan, theme };
}

/**
 * Put the new stock on the shelf, keeping everything already there.
 *
 * @param {Actor} actor
 * @param {number} level
 * @param {object[]} arrivals
 * @param {object} plan
 * @returns {Promise<number>} how many entries were added
 */
async function gbTopUpShop(actor, level, arrivals, plan) {
  if (!arrivals?.length) return 0;

  // Word to every screen with this shop open: the arrivals ink in behind a pen (motion.js, 0.163.0).
  if (typeof gbInkRestockSignal === "function") gbInkRestockSignal(actor);

  // Only the new entries. gbAddItemsToActor stacks through Item Piles, so
  // handing it the whole plan would quietly deepen every existing stack too.
  await gbAddItemsToActor(actor, { ...plan, entries: arrivals, coins: null });

  // The shop is at the party's tier now, so its own restocks should be too.
  // Anything else means the next scheduled restock undoes this.
  await actor.update({ [`flags.${GB_ID}.shop.dials.level`]: level });

  // A shop carrying rarer goods has had to pay for them, and a purse that has
  // not moved cannot buy back what it just started selling.
  await gbTopUpPurse(actor, plan.currencyGp);
  return arrivals.length;
}

class GBRevisitDialog extends GBRevisitHbs(GBRevisitAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-revisit",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Revisit.Window", icon: "fas fa-arrow-rotate-left", resizable: true },
    // Bounded, not auto. A preview at twenty levels above the shop can offer
    // twenty arrivals, and height:auto grows the window past the viewport and
    // takes the Top up button with it, sticky footer and all: the footer sticks
    // to the bottom of a window that is itself off-screen.
    position: { width: 520, height: 560 },
    classes: ["grand-bazaar", "gb-dialog"],
    actions: { preview: GBRevisitDialog.#onPreview, commit: GBRevisitDialog.#onCommit }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/revisit.hbs" } };

  constructor(options = {}) {
    super(options);
    this.actor = options.actor ?? null;
    this.level = null;
    this.preview = null;
  }

  async _prepareContext() {
    const shop = this.actor ? gbShopData(this.actor) : null;
    if (!shop) return { impossible: true };

    const range = gbRevisitRange(shop.dials?.level ?? 1);
    this.level ??= range.value;

    return {
      actorName: this.actor.name,
      keeperName: shop.keeper?.name ?? "",
      was: range.value,
      level: this.level,
      min: range.min,
      max: range.max,
      // Only after they have asked. Generating on every render would build a
      // catalogue each time the slider moved.
      preview: this.preview,
      summary: this.preview ? gbArrivalSummary(this.preview.arrivals) : null
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const slider = this.element.querySelector("[name=level]");
    const out = this.element.querySelector("[data-level-out]");
    slider?.addEventListener("input", () => {
      this.level = Number(slider.value);
      if (out) out.textContent = slider.value;
      // The preview belongs to the level it was generated at, and a stale one
      // that says "adds 6 items" under a different number is a lie.
      if (this.preview) { this.preview = null; this.render(); }
    });
  }

  static async #onPreview() {
    const found = await gbPlanRevisit(this.actor, this.level);
    if (!found) return;
    this.preview = found;
    this.render();
  }

  static async #onCommit() {
    const found = this.preview ?? await gbPlanRevisit(this.actor, this.level);
    if (!found) return;

    const added = await gbTopUpShop(this.actor, this.level, found.arrivals, found.plan);
    gbInfoCount("Revisit.Added", added, { actor: this.actor.name });

    // Time has passed for the shop too: what was found drops off its Looking
    // for list and new wants are drawn, monster parts first. Even with nothing
    // new on the shelf. See gbRefreshWants.
    const before = foundry.utils.getProperty(this.actor, `flags.${GB_ID}.shop.wants`) ?? [];
    await gbSetShopWants(this.actor, gbRefreshWants(before, found.plan?.wants ?? []));

    if (added) {
      await gbBoardNews(this.actor, "Board.News.Restocked");
      await ChatMessage.create({
        speaker: { alias: this.actor.name },
        content: `<div class="grand-bazaar-report">${
          gbCount("Card.Revisit", added, { shop: gbEscapeHtml(this.actor.name), level: this.level })
        }</div>`
      });
    }
    this.close();
  }
}

Object.assign(globalThis, { GBRevisitDialog });

(globalThis.GB_RAN ??= new Set()).add("scripts/revisit-ui.js");
