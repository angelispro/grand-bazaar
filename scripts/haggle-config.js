/**
 * grand-bazaar | haggle-config.js
 *
 * The settings screen for the haggle formula.
 *
 * Every number the rules turn on is editable here, so a GM tunes their table
 * once rather than overriding the DC on every prompt. The prompt's override
 * stays: this changes what it is pre-filled with.
 *
 * Deliberately absent: party level. A DC describes the task, not the challenger.
 * See the note on GB_HAGGLE_DEFAULTS.
 */

const { ApplicationV2: GBHagAppV2, HandlebarsApplicationMixin: GBHagHbs } = foundry.applications.api;

/**
 * The fields, grouped as a GM thinks about them rather than as the object is
 * shaped. `step` matters: discounts are fractions and DCs are whole numbers.
 */
const GB_HAGGLE_FIELDS = [
  {
    legend: "The baseline",
    hint: "15 is 5e's medium DC. A level-5 face with proficiency clears it about half the time.",
    fields: [
      { key: "baseDC", label: "Base DC", step: 1 },
      { key: "dcMin", label: "Lowest allowed", step: 1 },
      { key: "dcMax", label: "Highest allowed", step: 1 }
    ]
  },
  {
    legend: "Selling to them",
    hint: "Measured by what the shop offers a seller, as a fraction of list. A shop already paying well has little room; one lowballing can be told so.",
    fields: [
      { key: "paysWellAt", label: "Pays well at", step: 0.05 },
      { key: "paysWellAdj", label: "\u2026adjust by", step: 1 },
      { key: "paysPoorlyBelow", label: "Lowballs below", step: 0.05 },
      { key: "paysPoorlyAdj", label: "\u2026adjust by", step: 1 }
    ]
  },
  {
    legend: "Who you are to them",
    hint: "A shop's standing runs from -5 to +5. One point a point means the whole range is worth ten DC, on top of the price change it already makes.",
    fields: [
      { key: "standingAdj", label: "DC per point of standing", step: 1 }
    ]
  },
  {
    legend: "How you ask",
    hint: "Persuasion is the baseline and moves nothing. The other two are easier now and paid for afterwards.",
    fields: [
      { key: "intimidationAdj", label: "Intimidation, DC change", step: 1 },
      { key: "deceptionAdj", label: "Deception, DC change", step: 1 },
      { key: "deceptionBotchFactor", label: "Deception botch multiplier", step: 0.5 }
    ]
  },
  {
    legend: "Greed",
    hint: "Measured by the shop's own price-to-players multiplier.",
    fields: [
      { key: "generousBelow", label: "Generous below", step: 0.05 },
      { key: "generousAdj", label: "…adjust by", step: 1 },
      { key: "steepAt", label: "Steep at", step: 0.05 },
      { key: "steepAdj", label: "…adjust by", step: 1 },
      { key: "gougingAt", label: "Gouging at", step: 0.05 },
      { key: "gougingAdj", label: "…adjust by", step: 1 }
    ]
  },
  {
    legend: "Competition",
    hint: "A hamlet has none and the merchant knows it; a city has a rival two streets away.",
    fields: [
      { key: "smallSettlementAdj", label: "Hamlet or village", step: 1 },
      { key: "largeSettlementAdj", label: "City or metropolis", step: 1 }
    ]
  },
  {
    legend: "Stakes",
    hint: "The higher band replaces the lower; they never stack.",
    fields: [
      { key: "midPriceAt", label: "Dear above (gp)", step: 50 },
      { key: "midPriceAdj", label: "…adjust by", step: 1 },
      { key: "highPriceAt", label: "Very dear above (gp)", step: 500 },
      { key: "highPriceAdj", label: "…adjust by", step: 1 }
    ]
  },
  {
    legend: "Stealing: the baseline",
    hint: "Higher than haggling, deliberately. Talking your way to a discount is ordinary; stealing in front of the owner is not.",
    steal: true,
    fields: [
      { key: "baseDC", label: "Base DC", step: 1 },
      { key: "dcMin", label: "Lowest allowed", step: 1 },
      { key: "dcMax", label: "Highest allowed", step: 1 }
    ]
  },
  {
    legend: "Stealing: concealment",
    hint: "By weight in pounds. A ring is palmed; plate armour is not.",
    steal: true,
    fields: [
      { key: "palmWeight", label: "Palmable up to (lb)", step: 0.5 },
      { key: "palmAdj", label: "\u2026adjust by", step: 1 },
      { key: "pocketWeight", label: "Pocketable up to (lb)", step: 1 },
      { key: "pocketAdj", label: "\u2026adjust by", step: 1 },
      { key: "carryWeight", label: "Carryable up to (lb)", step: 5 },
      { key: "carryAdj", label: "\u2026adjust by", step: 1 },
      { key: "haulAdj", label: "Heavier than that", step: 1 }
    ]
  },
  {
    legend: "Stealing: how closely it is watched",
    hint: "By price. The higher band replaces the lower; they never stack.",
    steal: true,
    fields: [
      { key: "watchedAt", label: "Watched above (gp)", step: 25 },
      { key: "watchedAdj", label: "\u2026adjust by", step: 1 },
      { key: "guardedAt", label: "Guarded above (gp)", step: 100 },
      { key: "guardedAdj", label: "\u2026adjust by", step: 1 },
      { key: "treasuredAt", label: "Treasured above (gp)", step: 1000 },
      { key: "treasuredAdj", label: "\u2026adjust by", step: 1 }
    ]
  },
  {
    legend: "Stealing: attention",
    hint: "The signs are the opposite of haggling's: a hamlet knows your face, a metropolis is full of strangers.",
    steal: true,
    fields: [
      { key: "smallSettlementAdj", label: "Hamlet or village", step: 1 },
      { key: "largeSettlementAdj", label: "City or metropolis", step: 1 },
      { key: "standingAdj", label: "DC per point of standing", step: 1 }
    ]
  },
  {
    legend: "Stealing: word travelling",
    hint: "Being caught puts out word about that character in that settlement. Every other shop there watches them until it lapses. Set the days to 0 and word never gets round at all.",
    steal: true,
    fields: [
      { key: "noticeAdj", label: "While word is out, adjust by", step: 1 },
      { key: "noticeDays", label: "Word lasts (days)", step: 1 }
    ]
  },
  {
    legend: "Upgrades: what they charge",
    hint: "Trade-in is how much credit you get for the item you bring in. 1.0 means you pay only the difference.",
    upgrade: true,
    fields: [
      { key: "tradeInRate", label: "Trade-in credit", step: 0.05 },
      { key: "minimumFeeShare", label: "Smallest fee, as a share", step: 0.05 },
      { key: "failureFeeShare", label: "Kept on a failed job", step: 0.05 }
    ]
  },
  {
    legend: "Upgrades: rushing",
    hint: "A job can never be pulled in below the floor, however much is paid.",
    upgrade: true,
    fields: [
      { key: "rushRate", label: "Cost of cutting time", step: 0.1 },
      { key: "rushFloorShare", label: "Soonest, as a share of the days", step: 0.05 },
      { key: "helpMaxReduction", label: "Most a helping hand saves", step: 0.05 },
      { key: "helpFailureSurcharge", label: "Getting in the way costs", step: 0.05 }
    ]
  },
  {
    legend: "Upgrades: how long the work takes",
    hint: "Days by what is being made. A job can be rushed to half of these, never below.",
    upgrade: true,
    fields: [
      { key: "daysUncommon", label: "Uncommon", step: 1 },
      { key: "daysRare", label: "Rare", step: 1 },
      { key: "daysVeryRare", label: "Very rare", step: 1 },
      { key: "daysLegendary", label: "Legendary", step: 1 }
    ]
  },
  {
    legend: "Upgrades: how hard it is to brief them",
    hint: "The shopkeeper's manner shifts these, as it does a haggle.",
    upgrade: true,
    fields: [
      { key: "dcUncommon", label: "Uncommon", step: 1 },
      { key: "dcRare", label: "Rare", step: 1 },
      { key: "dcVeryRare", label: "Very rare", step: 1 },
      { key: "dcLegendary", label: "Legendary", step: 1 }
    ]
  },
  {
    legend: "What a roll is worth",
    hint: "Discounts are fractions: 0.1 is ten per cent.",
    fields: [
      { key: "rung1", label: "First rung is worth", step: 0.05 },
      { key: "rung2", label: "Second rung", step: 0.05 },
      { key: "rung3", label: "Third rung", step: 0.05 },
      { key: "rungDC", label: "Each rung harder by", step: 1 },
      { key: "botchMargin", label: "Botch when missing by", step: 1 },
      { key: "botchPenalty", label: "Botch raises price by", step: 0.05 }
    ]
  },
  {
    legend: "Selling: what a roll is worth",
    hint: "Points of the list price above the shop's own rate: 0.05 is five points. The purse is what a shop can pay sellers in a day, before its town's size and its trade multiply it.",
    fields: [
      { key: "sellRung1", label: "First rung", step: 0.05 },
      { key: "sellRung2", label: "Second rung", step: 0.05 },
      { key: "sellRung3", label: "Third rung", step: 0.05 },
      { key: "purseFloor", label: "Purse floor (gp)", step: 500 }
    ]
  }
];

class GBHaggleConfig extends GBHagHbs(GBHagAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-haggle-config",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.HaggleRules", icon: "fas fa-comments-dollar", resizable: true },
    position: { width: 620, height: 680 },
    form: { handler: GBHaggleConfig.#onSubmit, closeOnSubmit: true },
    classes: ["grand-bazaar", "gb-haggle-config"],
    actions: { reset: GBHaggleConfig.#onReset }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/haggle-config.hbs" } };

  async _prepareContext() {
    const haggle = gbHaggleRules();
    const steal = gbStealRules();
    const upgrade = gbUpgradeConfigWithDefaults(gbSetting("upgradeConfig", {}));

    return {
      // Steal and haggle share several key names (baseDC, dcMin, the settlement
      // adjustments), so the form prefixes them. Without that the two sections
      // would silently overwrite each other on save.
      // Labels are looked up per field, falling back to the English written
      // beside them, so a screen of seventy-four numbers is translatable
      // without every one of them having to be keyed in the source.
      groups: GB_HAGGLE_FIELDS.map(g => {
        const group = gbHaggleFieldGroup(g.legend);
        return {
          ...g,
          legend: gbLabel("HaggleField", `${group}.Legend`, g.legend),
          hint: gbLabel("HaggleField", `${group}.Hint`, g.hint),
          fields: g.fields.map(f => ({
            ...f,
            label: gbCreditText(gbLabel("HaggleField", f.key, f.label)),
            name: g.upgrade ? `upgrade.${f.key}` : g.steal ? `steal.${f.key}` : `haggle.${f.key}`,
            value: (g.upgrade ? upgrade : g.steal ? steal : haggle)[f.key]
          }))
        };
      }),
      examples: gbHaggleExamples(haggle),
      stealExamples: gbStealExamples(steal)
    };
  }

  static async #onSubmit(event, form, formData) {
    const raw = formData.object;
    const split = (prefix) => Object.fromEntries(
      Object.entries(raw)
        .filter(([k]) => k.startsWith(`${prefix}.`))
        .map(([k, v]) => [k.slice(prefix.length + 1), v])
    );

    // Store only what differs from the defaults, so a later change to a shipped
    // value still reaches worlds that never retuned that particular number.
    const diffOf = (submitted, defaults) => {
      const out = {};
      for (const [k, v] of Object.entries(submitted)) if (v !== defaults[k]) out[k] = v;
      return out;
    };

    // Against this world's own defaults: an SW5E world's price steps are ten
    // times D&D's (0.137.0), and a step left as shipped is not a GM's choice.
    const haggleDiff = diffOf(gbNumericConfig(gbRuleDefaults("haggle"), split("haggle")), gbRuleDefaults("haggle"));
    const stealDiff = diffOf(gbNumericConfig(gbRuleDefaults("steal"), split("steal")), gbRuleDefaults("steal"));
    const upgradeDiff = diffOf(gbUpgradeConfigWithDefaults(split("upgrade")), GB_UPGRADE_DEFAULTS);

    await game.settings.set(GB_ID, "haggleConfig", haggleDiff);
    await game.settings.set(GB_ID, "stealConfig", stealDiff);
    await game.settings.set(GB_ID, "upgradeConfig", upgradeDiff);

    const changed = Object.keys(haggleDiff).length + Object.keys(stealDiff).length
                  + Object.keys(upgradeDiff).length;
    if (changed) gbInfo("HaggleRules.Saved", { count: changed });
    else gbInfo("HaggleRules.Defaults");
  }

  static async #onReset() {
    const confirmed = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Window.ResetHaggleRules" },
      content: `<p>${gbT("HaggleRules.ResetAsk")}</p>`
    });
    if (!confirmed) return;
    // All three sections the window tunes. Upgrades were left as tuned while
    // the question promised the shipped values (0.135.0).
    await game.settings.set(GB_ID, "haggleConfig", {});
    await game.settings.set(GB_ID, "stealConfig", {});
    await game.settings.set(GB_ID, "upgradeConfig", {});
    this.render();
  }
}

/**
 * Worked examples, recomputed live from whatever is in the form's saved state.
 *
 * A table of modifiers is hard to feel. Three familiar shops with their
 * resulting DCs make a retune legible before it reaches play.
 *
 * @param {object} config
 * @returns {Array<{label: string, dc: number}>}
 */
function gbHaggleExamples(config) {
  const cases = [
    { label: "A potion in a town general store", buyMod: 1.0, wealth: "town", priceGp: 50 },
    { label: "A 1,000 gp cloak at a hamlet black market", buyMod: 1.6, wealth: "hamlet", priceGp: 1000 },
    { label: "A 10,000 gp blade in a metropolis", buyMod: 1.2, wealth: "metropolis", priceGp: 10000 },
    { label: "Trinkets from a generous city herbalist", buyMod: 0.95, wealth: "city", priceGp: 20 }
  ];
  return cases.map(c => ({ label: gbCreditText(c.label), dc: gbSuggestedHaggleDC(c, config) }));
}

/**
 * Worked examples for stealing, recomputed from the current tuning.
 * @param {object} config
 * @returns {Array<{label: string, dc: number}>}
 */
function gbStealExamples(config) {
  const cases = [
    { label: "A potion off a town counter (50 gp, 0.5 lb)", priceGp: 50, weightLb: 0.5, wealth: "town" },
    { label: "A magic sword in a city (2,000 gp, 3 lb)", priceGp: 2000, weightLb: 3, wealth: "city" },
    { label: "A ring worth a fortune in a metropolis (0 lb)", priceGp: 40000, weightLb: 0, wealth: "metropolis" },
    { label: "Plate armour from a hamlet (65 lb)", priceGp: 1500, weightLb: 65, wealth: "hamlet" }
  ];
  return cases.map(c => ({ label: gbCreditText(c.label), dc: gbSuggestedStealDC(c, config) }));
}

/**
 * A group's key stem, derived from its English legend.
 *
 * The groups have no ids of their own, and giving them one would mean touching
 * every entry in a table that is otherwise pure data.
 *
 * @param {string} legend
 * @returns {string}
 */
function gbHaggleFieldGroup(legend) {
  return String(legend ?? "").replace(/[^A-Za-z]+/g, " ").trim()
    .split(" ").map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join("");
}

Object.assign(globalThis, { GBHaggleConfig, GB_HAGGLE_FIELDS });

(globalThis.GB_RAN ??= new Set()).add("scripts/haggle-config.js");
