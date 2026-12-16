/**
 * grand-bazaar | import-review.js
 *
 * Paste something, see exactly what it resolved to, then commit.
 *
 * The whole point of this screen is that nothing is written until the GM has
 * looked at it. An LLM will confidently produce "Cloak of Elvenkind" when your
 * compendium has "Cloak of Elvenkind" and also "Cloak", and a best-effort
 * matcher would quietly pick one. Here every near miss is a visible choice and
 * every miss is a visible skip.
 *
 * That guarantee is what makes the two additions here safe. Reading a prose
 * brief is guesswork, and creating an actor is destructive-ish; both are
 * acceptable only because the GM sees the guess and approves the creation
 * before either happens.
 *
 * Three things it can now do that it could not:
 *   - fill any Item Pile, not only a shop this module made
 *   - create the shop, rather than only stock one that already exists
 *   - read a description, rather than only a list
 */

const { ApplicationV2: GBAppV2, HandlebarsApplicationMixin: GBHbsMixin } = foundry.applications.api;

class GBImportReview extends GBHbsMixin(GBAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-import-review",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.Import", icon: "fas fa-file-import", resizable: true },
    position: { width: 780, height: 720 },
    form: { handler: GBImportReview.#onSubmit, closeOnSubmit: false },
    classes: ["grand-bazaar", "gb-import"],
    actions: {
      resolve: GBImportReview.#onResolve,
      commit: GBImportReview.#onCommit,
      rollName: GBImportReview.#onRollName
    }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/import-review.hbs" } };

  constructor(options = {}) {
    super(options);
    this.targetActor = options.actor ?? null;
    this.mode = options.mode ?? (this.targetActor ? "list" : "describe");
    this.resolution = null;
    this.brief = null;
    this.rawText = "";
  }

  async _prepareContext() {
    const shop = this.targetActor ? gbShopData(this.targetActor) : null;
    const themeId = this.brief?.themeId ?? shop?.themeId ?? gbDefaultShopTheme();

    return {
      mode: this.mode,
      isList: this.mode === "list",
      isDescribe: this.mode === "describe",

      // What we are filling, and whether it is ours. A pile somebody else set
      // up is filled, never reconfigured.
      hasTarget: !!this.targetActor,
      actorName: this.targetActor?.name ?? "",
      targetKind: gbDescribeTarget(this.targetActor),
      canRestock: !!shop,

      rawText: this.rawText,
      resolved: !!this.resolution,

      brief: this.brief,
      themes: gbAllThemes(gbSetting("themeOverrides", {})).map(t => ({
        id: t.id, label: t.custom ? gbT("Label.Custom", { label: t.label }) : gbLabel("Theme", t.id, t.label),
        selected: t.id === themeId
      })),
      wealths: Object.keys(gbWealthTable()).map(id => ({
        id, label: gbTierLabel(id),
        selected: id === (this.brief?.wealth ?? shop?.dials?.wealth ?? "town")
      })),
      briefLevel: this.brief?.level ?? shop?.dials?.level ?? gbDefaultLevel(),
      briefCount: this.brief?.count ?? "",
      briefName: this.brief?.name ?? "",
      briefLaunders: this.brief?.launders ?? false,

      // Shown as a field, not applied silently: this screen's whole contract is
      // that nothing is written before the GM has looked at it.
      coins: this.coins?.coins ?? {},
      coinsLabel: gbCoinsLabel(this.coins?.coins ?? {}),
      coinsGp: this.coins?.totalGp ?? 0,
      hasCoins: gbHasCoins(this.coins?.coins),
      // Where a number could be read two ways, say which way it went. This is
      // the honest answer to "how do I know it got 1.000 right": you look.
      coinAmbiguities: this.coins?.ambiguities ?? [],
      coinFields: gbImportCoinFields(this.coins?.coins),
      coinsNone: gbIsSw5e() ? "GRAND-BAZAAR.Import.Coins.NoneCredits" : "GRAND-BAZAAR.Import.Coins.None",
      // Credits are said once: "250 cr", not "250 cr (250 cr)" (review, 0.139.1).
      coinsRead: gbIsSw5e() ? "GRAND-BAZAAR.Import.Coins.ReadCredits" : "GRAND-BAZAAR.Import.Coins.Read",

      // Named plainly, because "create the shop" on a brief that reads as a
      // tomb is the module quietly doing something else.
      makesLoot: (gbResolveTheme(themeId, gbSetting("themeOverrides", {}))?.kind ?? "shop") === "loot",

      matched: this.resolution?.matched ?? [],
      fuzzy: (this.resolution?.fuzzy ?? []).map(f => ({
        line: f.line,
        candidates: f.candidates.map((c, i) => ({ uuid: c.uuid, name: c.name, packId: c.packId, selected: i === 0 }))
      })),
      unmatched: this.resolution?.unmatched ?? [],
      counts: {
        matched: this.resolution?.matched.length ?? 0,
        fuzzy: this.resolution?.fuzzy.length ?? 0,
        unmatched: this.resolution?.unmatched.length ?? 0
      }
    };
  }

  /** Parse and resolve, but write nothing. */
  static async #onResolve(event, target) {
    this.rawText = this.element.querySelector("[name=rawText]")?.value ?? "";
    this.mode = this.element.querySelector("[name=mode]:checked")?.value ?? this.mode;

    if (!this.rawText.trim()) {
      gbWarn("Import.NothingToRead");
      return;
    }

    // Read in either mode: a pasted list is as likely to end with "250 gp" as
    // a brief is to mention it.
    this.coins = gbReadCoins(this.rawText);

    let lines;
    if (this.mode === "describe") {
      this.brief = gbReadShopBrief(this.rawText, gbAllThemes(gbSetting("themeOverrides", {})));
      lines = this.brief.itemPhrases.map(p => ({ rawName: p.rawName, qty: p.qty, priceOverrideGp: undefined }));
    } else {
      this.brief = null;
      lines = gbParseItemList(this.rawText);
      if (!lines.length) {
        gbWarn("Import.NothingRecognised");
        return;
      }
    }

    await this.#resolveLines(lines);
  }

  /**
   * Match a set of parsed lines against the compendiums and show the result.
   * Shared by both readers, so an AI brief goes through exactly the same
   * matching and the same review as a typed one.
   */
  async #resolveLines(lines) {
    const { entries, skippedPacks } = await gbBuildCatalog({ includeSpells: false });
    if (skippedPacks.length) gbWarn("Import.PacksUnreadable", { packs: skippedPacks.join(", ") });

    this.resolution = gbResolveLines(lines ?? [], entries);
    this.render();
  }

  /** Read the reviewed decisions off the form and write them. */
  static async #onCommit(event, target) {
    if (!this.resolution) return;

    const form = this.element;
    const named = gbEntriesFromDecisions(gbDecisionsFromForm(form, this.resolution));
    const coins = gbCoinsFromForm(form);
    const wantsShop = this.mode === "describe" && !!form.querySelector("[name=generate]")?.checked;
    const createNew = !this.targetActor || !!form.querySelector("[name=createNew]")?.checked;

    if (!named.length && !wantsShop && !gbHasCoins(coins)) {
      gbWarn("Import.AllSkipped");
      return;
    }

    try {
      const built = wantsShop ? await this.#generateFromBrief(form) : null;
      // Named items win: a GM who wrote "three potions of healing" gets three,
      // whatever the sampler happened to roll for the same uuid.
      const entries = gbMergeEntries(built?.plan.entries ?? [], named);

      const actor = createNew
        ? await this.#createShop(form, built, entries, coins)
        : await this.#fillTarget(built, entries, coins);

      if (actor) this.close();
    } catch (err) {
      console.error("Angel's Emporium | import failed:", err);
      gbError("Import.Failed");
    }
  }

  /**
   * Generate a shop from the brief as the GM has amended it on screen.
   * The form is read rather than the brief, because the fields are prefilled
   * from the brief and the GM's correction has to be the one that counts.
   */
  async #generateFromBrief(form) {
    const dials = {
      level: Number(form.querySelector("[name=briefLevel]")?.value) || 5,
      wealth: form.querySelector("[name=briefWealth]")?.value || "town",
      count: Number(form.querySelector("[name=briefCount]")?.value) || undefined,
      seed: `${Date.now()}`
    };
    const themeId = form.querySelector("[name=briefTheme]")?.value;
    const pack = gbActivePack();

    const base = gbApplyPack(gbResolveTheme(themeId, gbSetting("themeOverrides", {})), pack);
    if (!base) {
      gbError("Import.NoSuchTheme", { theme: themeId });
      return null;
    }
    // The brief's leftover words tilt the sampling. This is where "dwarven"
    // and "cursed" stop being decoration and change what turns up.
    const theme = gbThemeWithBriefBoosts(base, this.brief?.boosts ?? []);

    const { entries, skippedPacks } = await gbBuildCatalog({ includeSpells: !!theme.scrolls });

    const plan = gbGenerateStock({ theme, dials, catalog: entries, vocab: gbActiveVocab(pack), skippedPacks });

    // The theme decides what gets built. Someone who wrote "a bandit camp"
    // matched a loot theme, and should get a pile rather than a shopkeeper
    // standing in a clearing offering to sell them their own rope back.
    // The theme decides, unless the model explicitly asked for loot.
    const fromBrief = this.brief?.pileKind;
    const pileKind = fromBrief && fromBrief !== "merchant"
      ? fromBrief
      : ((base.kind ?? "shop") === "loot" ? "pile" : "merchant");
    if (pileKind !== "merchant") { plan.keeper = null; plan.wants = []; }

    return { plan, theme, dials, pack, pileKind };
  }

  /** Make the shop the brief described. */
  async #createShop(form, built, entries, coins = null) {
    const typedName = form.querySelector("[name=briefName]")?.value?.trim();
    const launders = !!form.querySelector("[name=briefLaunders]")?.checked;
    const placeToken = !!form.querySelector("[name=placeToken]")?.checked;

    // Without a generated plan there is no theme, no keeper and no purse, so a
    // bare list still makes a shop -- just a plain one.
    const plan = built?.plan ?? gbBarePlan(entries);
    plan.entries = entries;
    if (typedName) plan.name = typedName;

    // A figure the GM wrote wins over the one the tier rolled. They were
    // specific; the sampler was guessing.
    if (gbHasCoins(coins)) {
      plan.coins = coins;
      plan.currencyGp = gbCoinsToGp(coins);
    }

    const dials = built?.dials ?? { level: 5, wealth: "town", buyMod: 1, sellMod: 0.5, seed: "imported" };
    const hours = { enabled: false, open: { hour: 9, minute: 0 }, close: { hour: 18, minute: 0 }, closedWeekdays: [] };
    const restock = { mode: "manual", intervalDays: 0, lastRestockWorldTime: null };

    // Filed like the dialog's (0.164.0): the scene's chapter, else the catch-all folder.
    const kind = built?.pileKind ?? "merchant";
    const folder = await gbPileFolderFor("auto", { loot: kind !== "merchant" });
    const { actor, report } = await gbCreateShopActor(plan, {
      dials, hours, restock, launders,
      settingPackId: built?.pack?.id ?? null, theme: built?.theme ?? null,
      pileKind: kind, folder
    });

    gbInfo("Import.CreatedActor", { actor: actor.name, count: entries.length });
    gbReportToChat(actor, plan, report);

    // After the report, and after this window is out of the way: placement is a
    // modal state on the canvas, and starting it behind an open dialog gives
    // the GM a token stuck to a cursor they cannot see.
    if (placeToken) {
      this.close();
      await gbPlaceToken(actor);
    }
    return actor;
  }

  /**
   * Fill something that already exists.
   *
   * A shop this module made is updated in full, so its dials and description
   * stay consistent. Anything else -- a loot pile, a vault, a merchant from
   * another module, a plain NPC -- only receives items. Stamping merchant flags
   * onto a chest because someone imported into it would be indefensible.
   */
  async #fillTarget(built, entries, coins = null) {
    const actor = this.targetActor;
    const shop = gbShopData(actor);

    const plan = built?.plan ?? gbBarePlan(entries);
    plan.entries = entries;
    plan.name = actor.name;

    let report;
    if (shop) {
      // Topped up, not replaced: an import adds, and the till is no different
      // from the shelf in that respect.
      if (gbHasCoins(coins)) await gbAddCoins(actor, coins);
      plan.buyMod = shop.dials?.buyMod ?? plan.buyMod;
      plan.sellMod = shop.dials?.sellMod ?? plan.sellMod;
      plan.themeId = shop.themeId ?? plan.themeId;
      plan.keeper = shop.keeper ?? plan.keeper;
      plan.wants = shop.wants ?? plan.wants;
      plan.description = foundry.utils.getProperty(actor, `flags.${GB_IP}.data.description`) ?? plan.description;

      report = await gbApplyPlanToActor(actor, plan, gbImportFillOptions(actor, shop));
    } else {
      if (gbHasCoins(coins)) plan.coins = coins;
      report = await gbAddItemsToActor(actor, plan);
    }

    gbInfo("Import.AddedToActor", { count: entries.length, actor: actor.name });
    gbReportToChat(actor, plan, report);
    return actor;
  }

  /** Roll another name for the trade currently chosen in the panel. */
  static #onRollName(event, target) {
    const field = this.element.querySelector("[name=briefName]");
    if (!field) return;
    const rolled = gbRollShopName(this.element.querySelector("[name=briefTheme]")?.value);
    if (rolled) field.value = rolled;
  }

  static async #onSubmit() { /* submission happens through the explicit actions */ }
}

/**
 * A plan with no generated stock behind it: the shape gbApplyPlanToActor needs
 * for a plain list of items and nothing else.
 *
 * @param {Array} entries
 * @returns {object}
 */
/**
 * How an import fills a pile the Bazaar made: added to, never replaced (a GM
 * pasting a list is almost always topping up, and silently wiping the stock
 * would be an expensive surprise); the till left alone (coins the GM asked for
 * are added separately); and as what it already is. A chest or a pile stays
 * loot, locked as it was, with the identity it already had: the fill used to
 * write a shop's flags whatever the pile was (v0.113.6).
 *
 * @param {Actor} actor
 * @param {object} shop  its flags.grand-bazaar.shop
 * @returns {object} options for gbApplyPlanToActor
 */
function gbImportFillOptions(actor, shop) {
  return {
    dials: shop.dials ?? {}, hours: shop.hours, restock: shop.restock,
    settingPackId: shop.settingPackId ?? null, replace: false, writePurse: false,
    launders: typeof shop.launders === "boolean" ? shop.launders : null,
    pileKind: shop.pileKind ?? "merchant",
    locked: !!foundry.utils.getProperty(actor, `flags.${GB_IP}.data.locked`),
    seed: shop.seed ?? null
  };
}

function gbBarePlan(entries) {
  return {
    entries: entries ?? [],
    keeper: null,
    currencyGp: 0,
    buyMod: 1,
    sellMod: 0.5,
    name: "Imported Stock",
    description: "",
    themeId: gbDefaultShopTheme(),
    seed: "imported",
    report: { unresolvedSignatures: [], skippedPacks: [], scrollFailures: [], poolSize: (entries ?? []).length }
  };
}

/**
 * Merge generated stock with the items the GM actually named.
 *
 * The named ones win outright. Somebody who writes "three potions of healing"
 * has been specific, and a sampler that happened to roll one of the same thing
 * should not be allowed to argue.
 *
 * @param {Array} generated
 * @param {Array} named
 * @returns {Array}
 */
function gbMergeEntries(generated, named) {
  const out = [];
  const byUuid = new Map();

  for (const entry of [...(generated ?? []), ...(named ?? [])]) {
    if (!entry?.uuid) continue;
    if (byUuid.has(entry.uuid)) {
      // Later wins, and named entries come last.
      Object.assign(byUuid.get(entry.uuid), entry);
      continue;
    }
    const copy = { ...entry };
    byUuid.set(entry.uuid, copy);
    out.push(copy);
  }
  return out;
}

/**
 * What we are about to write into, in words a GM can check.
 * @param {Actor|null} actor
 * @returns {string}
 */
function gbDescribeTarget(actor) {
  if (!actor) return "";
  if (foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`)) return "an Angel's Emporium shop";

  const data = foundry.utils.getProperty(actor, `flags.${GB_IP}.data`);
  if (!data?.enabled) return "an actor (items will be added to its inventory)";

  switch (data.type) {
    case "merchant": return "a merchant (its stock will be added to, its settings left alone)";
    case "vault": return "a vault (its contents will be added to)";
    case "container": return "a container (its contents will be added to)";
    default: return "an item pile (its contents will be added to)";
  }
}

/**
 * Read one decision per resolved line out of the rendered form.
 *
 * Exported and pure-ish (it reads a DOM element, nothing else) so the mapping
 * from form state to decisions can be exercised directly.
 *
 * @param {HTMLElement} root
 * @param {object} resolution
 * @returns {Array}
 */
function gbDecisionsFromForm(root, resolution) {
  const decisions = [];
  const rows = root.querySelectorAll("[data-gb-row]");

  for (const row of rows) {
    const action = row.querySelector("[name$='.action']")?.value ?? "skip";
    const uuid = row.querySelector("[name$='.uuid']")?.value || undefined;
    const qty = Number(row.querySelector("[name$='.qty']")?.value ?? 1);
    const priceRaw = row.querySelector("[name$='.price']")?.value;
    const priceOverrideGp = priceRaw === "" || priceRaw == null ? undefined : Number(priceRaw);

    decisions.push({ action, uuid, qty, priceOverrideGp });
  }
  return decisions;
}

/**
 * Read the coin fields back off the form.
 *
 * Per denomination rather than a single gp total, so a GM can correct "30 sp"
 * to "30 gp" without having to do the arithmetic the module would then undo.
 *
 * @param {HTMLElement} root
 * @returns {object}
 */
function gbCoinsFromForm(root) {
  const coins = {};
  for (const key of gbImportCoinFields({}).map(f => f.id)) {
    coins[key] = Math.max(0, Math.floor(Number(root.querySelector(`[name=coin-${key}]`)?.value) || 0));
  }
  return coins;
}

/**
 * The coin boxes the import window offers: one for credits in an SW5E world,
 * held as gold (1 cr = 1 gp; review, 0.137.0), else the five coins.
 * @param {object} [coins]
 * @returns {Array<{id: string, label: string, value: number}>}
 */
function gbImportCoinFields(coins) {
  const ids = gbIsSw5e() ? ["gp"] : ["pp", "gp", "ep", "sp", "cp"];
  return ids.map(id => ({ id, label: gbIsSw5e() ? "CR" : id.toUpperCase(),
    value: gbIsSw5e() ? Math.round(gbCoinsToGp(coins ?? {})) : Number(coins?.[id]) || 0 }));
}

Object.assign(globalThis, { GBImportReview, gbImportCoinFields });

(globalThis.GB_RAN ??= new Set()).add("scripts/import-review.js");
