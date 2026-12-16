/**
 * grand-bazaar | upgrade-ui.js
 *
 * Asking a shop to improve something you own.
 *
 * The player's half runs on their client and writes nothing: it emits a request
 * and stops. The GM's half is a panel where every number the module worked out
 * can be changed, and where nothing is written, no gold moves and no flag is
 * set until they commit. That is the contract the import screen and the coins
 * panel already keep.
 */

/** Socket message kind, on the channel haggling and stealing already share. */
GB_MSG.COMMISSION_REQUEST = "commissionRequest";

/**
 * A player asking for work. Runs on their client and writes nothing.
 *
 * @param {Actor} merchant
 * @param {Item} item
 * @param {Actor} actor
 */
function gbRequestCommission(merchant, item, actor) {
  if (!merchant || !item || !actor) return;

  if (foundry.utils.getProperty(item, `flags.${GB_ID}.commission`)) {
    gbWarn("Commission.AlreadyAtTheForge", { item: item.name });
    return;
  }
  gbAskGM(GB_MSG.COMMISSION_REQUEST, { merchantUuid: merchant.uuid, itemId: item.id, actorUuid: actor.uuid },
    { asked: "Commission.Requested", askedData: { item: item.name }, noGm: "Commission.NoGm" });
}

/**
 * Handle an incoming request. Only the responsible GM acts, or a table with two
 * GMs connected opens two panels and charges the fee twice.
 *
 * @param {object} data
 */
async function gbOnCommissionRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.COMMISSION_REQUEST) return;
  const asked = await gbFromRequest(data, senderId);
  const item = asked?.actor?.items?.get(data.itemId);
  if (!asked?.merchant || !item) return;
  new GBCommissionPanel({ merchant: asked.merchant, actor: asked.actor, item, requestedBy: asked.user.id }).render(true);
}

/** Every base item this system defines, which is what makes a thing eligible. */
function gbKnownBaseItems() {
  const dnd = globalThis.CONFIG?.DND5E ?? {};
  return [
    ...Object.keys(dnd.weaponIds ?? {}),
    ...Object.keys(dnd.armorIds ?? {}),
    ...Object.keys(dnd.shieldIds ?? {})
  ];
}

const { ApplicationV2: GBUpAppV2, HandlebarsApplicationMixin: GBUpHbs } = foundry.applications.api;

class GBCommissionPanel extends GBUpHbs(GBUpAppV2) {
  static DEFAULT_OPTIONS = {
    // 0.169.2: one window per request, as the Order window.
    id: "grand-bazaar-commission-{id}",
    tag: "form",
    window: { title: "GRAND-BAZAAR.Window.Commission", icon: "fas fa-hammer", resizable: true },
    position: { width: 680, height: 720 },
    form: { handler: GBCommissionPanel.#onSubmit, closeOnSubmit: false },
    classes: ["grand-bazaar", "gb-dialog", "gb-commission"],
    actions: { commit: GBCommissionPanel.#onCommit }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/commission.hbs" } };

  constructor(options = {}) {
    super(options);
    this.merchant = options.merchant;
    this.actor = options.actor;
    this.item = options.item;
    this.requestedBy = options.requestedBy ?? null;
    // Set once the roll has been called and its card posted; closing the panel
    // before that is the GM saying no, and the player hears it (0.135.0).
    this.decided = false;
    this.targetKey = options.targetKey ?? "enhance";
    // Lifting the shop's ceiling is a deliberate act, so it starts down and is
    // never remembered between openings.
    this.beyond = false;
    this.materials = null;
    this.offer = null;
  }

  /** Who is asking, and where (0.150.0): it said only "Commission". */
  get title() {
    if (!this.actor || !this.merchant) return super.title;
    return gbT("Commission.Title", { actor: this.actor.name, shop: this.merchant.name });
  }

  async _prepareContext() {
    // Openable from a macro or the console as well as from the socket, so the
    // arguments are checked rather than assumed.
    if (!this.item || !this.actor || !this.merchant) {
      return { impossible: true, itemName: this.item?.name ?? "that", merchantName: this.merchant?.name ?? "the shop" };
    }

    const config = gbUpgradeRules();
    const shop = gbShopData(this.merchant) ?? {};
    const rules = gbCurrentRuleset();

    const { entries: catalog } = await gbBuildCatalog({ rulesVersion: rules, includeSpells: false });

    const enhancement = gbEnhancementTarget(this.item, config);
    const modifications = gbModificationTargets(this.item, catalog);

    // Every option the shop could offer, in one list, so the chooser and the
    // costing read from the same place.
    const options = [];
    if (enhancement) {
      const key = gbLadderName(this.item, enhancement.bonus);
      options.push({
        key: "enhance",
        label: `${this.item.name}, +${enhancement.bonus}`,
        kind: "enhance",
        rarity: enhancement.rarity,
        bonus: enhancement.bonus,
        priceGp: gbCuratedPrice(gbNormalizeName(key), rules, key) ?? 0
      });
    }
    for (const entry of modifications) {
      if (enhancement && gbIsLadderTwin(entry.name, this.item.name, enhancement.bonus)) continue;
      options.push({
        key: entry.uuid,
        label: entry.name,
        kind: "modify",
        rarity: entry.rarity,
        uuid: entry.uuid,
        attunement: entry.attunement ?? "",
        priceGp: Number(entry.priceGp) || 0
      });
    }

    // What this shop will actually undertake. A hamlet smith manages a +1 and
    // no further, which is the same ceiling its own shelves obey, and the tick
    // lifts it for a GM who has a reason.
    const ceiling = gbCommissionCeiling(shop, gbWealthTable());
    const offered = this.beyond ? options : gbOffersWithinCeiling(options, ceiling);
    const withheld = options.length - offered.length;

    if (!offered.length) {
      return {
        impossible: true, itemName: this.item.name, merchantName: this.merchant.name,
        // Said plainly, because "nothing can be done" and "not here" are very
        // different things to hear at a table.
        beyondShop: options.length > 0,
        ceilingLabel: gbRarityLabel(ceiling)
      };
    }

    // Gated once, here, so the chooser and the commit path agree on what is
    // locked. gbChooseTarget resolves `chosen` off this gated list rather
    // than off `offered`, so a locked option cannot become the default
    // merely by being first or by a stale targetKey surviving a re-render.
    const gated = gbGateOptions(offered, gbHarvestedComponents(this.actor));
    const chosen = gbChooseTarget(gated, this.targetKey);
    this.targetKey = chosen.key;

    // A modification keeps whatever rung the item is already on, so its value
    // is the magic item plus that rung.
    const carried = gbCurrentBonus(this.item);
    const carriedName = carried > 0 ? gbLadderName(this.item, carried) : null;
    const carriedGp = carriedName
      ? (gbCuratedPrice(gbNormalizeName(carriedName), rules, carriedName) ?? 0)
      : 0;

    const targetValue = chosen.kind === "modify" ? chosen.priceGp + carriedGp : chosen.priceGp;
    const currentValue = gbItemValueGp(this.item, rules, GB_RARITY_FALLBACK_GP);
    const markup = Number(foundry.utils.getProperty(
      this.merchant, `flags.${GB_IP}.data.buyPriceModifier`)) || 1;

    const feeGp = gbUpgradeCost({ targetValue, currentValue, markup, rarity: chosen.rarity }, config);
    const baseDays = gbUpgradeDays(chosen.rarity, config);
    const dc = gbUpgradeDC(chosen.rarity, gbKeeperHaggleAdjustment(shop.keeper), config);

    // Seeded on the item and the target, so re-rendering the panel does not
    // quietly change what the smith is asking for.
    this.materials ??= gbUpgradeMaterials({
      rarity: chosen.rarity, catalog, wants: shop.wants ?? [],
      carried: gbHarvestedComponents(this.actor),
      rng: gbMakeRng(`commission:${this.item.id}:${chosen.key}`),
      // A component should be worth something against the job. One per cent of
      // it keeps bedrolls and torches out of an enchantment.
      minValueGp: Math.max(1, targetValue * 0.01),
      // So a sword is worked in metal rather than in spices.
      category: gbUpgradeCategory(this.item.system?.type?.value, this.item.type)
    }, config);

    // Remembered so the commit path does not recompute and risk disagreeing
    // with what the GM just approved.
    this.offer = { chosen, targetValue, currentValue, feeGp, baseDays, dc, config, carried };

    return {
      itemName: this.item.name,
      actorName: this.actor.name,
      merchantName: this.merchant.name,
      keeperName: shop.keeper?.name ?? null,
      options: gated.map(o => ({ ...o, selected: o.key === chosen.key, lockReason: o.lockReason ? gbT(o.lockReason) : "" })),
      // The tick and what it would let through, so a GM lifting the ceiling
      // knows what they are lifting it for.
      beyond: !!this.beyond,
      // Only when it would show something, or is already showing it (0.150.0).
      beyondToggle: !!this.beyond || withheld > 0,
      ceilingLabel: gbRarityLabel(ceiling),
      withheld,
      fee: feeGp,
      days: baseDays,
      baseDays,
      floorDays: gbRushFloor(baseDays, config),
      dc,
      skills: ["arc", "per", "his", "inv", "itm"].map(k => ({
        key: k,
        label: CONFIG.DND5E.skills[k]?.label ?? k,
        selected: k === (chosen.kind === "modify" ? "arc" : "per")
      })),
      materials: this.materials.map(m => ({
        ...m,
        has: gbActorHasMaterial(this.actor, m),
        // What the shop in front of them happens to have on the shelf. The
        // want list, the stock and the job were three separate lists until
        // this line, and a player could be sent hunting for a component the
        // smith was selling.
        onSale: gbMerchantStocks(this.merchant, m)
      })),
      // Gold is not the only price: dnd5e gates a magic item's whole effect
      // behind attunement.
      attunement: gbAttunementNeed(chosen.attunement, this.actor.system?.attributes?.attunement),
      purseGp: gbCoinsToGp(gbPurseOf(this.actor))
    };
  }

  /**
   * ApplicationV2 delivers data-action on click, not on change. A mouse user
   * gets away with that on a select; a keyboard user arrowing through the
   * options never fires it, and then commits a job they did not choose. So the
   * chooser is bound properly on render instead.
   */
  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    root.querySelector("[name=target]")
      ?.addEventListener("change", (event) => this.#chooseTarget(event.currentTarget.value));

    // The fee field is what the work costs unrushed. Cutting the days adds a
    // surcharge on top of it at commit, so the panel has to say so first: a
    // live run set the days to 1 and the panel went on reading 285 gp while
    // the commit would have charged more, below a floor it had just quoted.
    const recost = () => this.#showRush();
    root.querySelector("[name=days]")?.addEventListener("change", recost);
    root.querySelector("[name=fee]")?.addEventListener("change", recost);

    // Bound outside the guard above, because the tick is the one control that
    // also appears when the shop is refusing the work.
    root.querySelector("[name=beyond]")?.addEventListener("change", (event) => {
      this.beyond = event.currentTarget.checked;
      // The offers change under it, so the chosen one may no longer be there.
      this.targetKey = "enhance";
      this.materials = null;
      this.render();
    });

    this.#showRush();
  }

  /** Hold the days at the floor and show what rushing actually adds. */
  #showRush() {
    const root = this.element;
    const note = root.querySelector("[data-rush]");
    const daysField = root.querySelector("[name=days]");
    const feeField = root.querySelector("[name=fee]");
    if (!note || !daysField || !feeField || !this.offer) return;

    const config = this.offer.config;
    const days = gbChosenDays(daysField.value, this.offer.baseDays, config);
    // Written back, because the floor is the floor however the number arrived.
    daysField.value = String(days);

    const feeGp = Number(feeField.value) || 0;
    const surcharge = gbRushSurcharge({ feeGp, baseDays: this.offer.baseDays, days }, config);
    note.hidden = surcharge <= 0;
    note.textContent = surcharge > 0
      ? `Rushing to ${days} day${days === 1 ? "" : "s"} adds ${surcharge} gp, `
        + `for ${Math.round((feeGp + surcharge) * 100) / 100} gp in all.`
      : "";
  }

  /** Switching what is being asked for re-costs the job. */
  #chooseTarget(key) {
    if (!key || key === this.targetKey) return;
    this.targetKey = key;
    // Materials belong to the chosen target, so they are re-rolled with it.
    this.materials = null;
    this.render();
  }

  static async #onCommit(event, target) {
    const form = this.element;
    const config = this.offer.config;

    // The `disabled` option in the chooser stops a mouse from picking this,
    // not a stale targetKey carried across a re-render. Checked first, before
    // any of the other refusal paths below, because this one is not about
    // money or materials: the party does not hold the part, so there is
    // nothing here to charge for at all.
    if (this.offer.chosen.locked) {
      gbWarn(this.offer.chosen.lockReason);
      return;
    }

    const skill = form.querySelector("[name=skill]")?.value ?? "per";
    const dc = Number(form.querySelector("[name=dc]")?.value) || this.offer.dc;
    const chosenDays = gbChosenDays(form.querySelector("[name=days]")?.value, this.offer.baseDays, config);
    const wantsHelp = !!form.querySelector("[name=help]")?.checked;
    let feeGp = Number(form.querySelector("[name=fee]")?.value) || 0;

    // Rushing is charged on whatever the GM left in the days field.
    feeGp += gbRushSurcharge({ feeGp, baseDays: this.offer.baseDays, days: chosenDays }, config);

    // Checked before the dice, not after. Rolling well and then discovering you
    // cannot pay is the worst possible order for this.
    if (gbCoinsToGp(gbPurseOf(this.actor)) < feeGp) {
      gbWarn("Commission.CannotAfford", { actor: this.actor.name, feeGp: feeGp });
      return;
    }

    // Read back off the form: the GM may have renamed a component, changed a
    // quantity, or emptied a row to drop it.
    this.materials = gbMaterialsFromForm(form);

    const missing = this.materials.filter(m => !gbActorHasMaterial(this.actor, m));
    if (missing.length && !form.querySelector("[name=waive]")?.checked) {
      gbWarn("Commission.MissingComponents", { actor: this.actor.name, missing: missing.map(m => m.name).join(", ") });
      return;
    }

    target.disabled = true;
    // The roll is out: closing the panel now is not a no (review, 0.135.0).
    this.decided = true;

    const total = await gbRollSkillCheck({
      actor: this.actor, skill, dc, requestedBy: this.requestedBy,
      label: `${CONFIG.DND5E.skills[skill]?.label ?? skill} check`
    });
    if (total === null) { this.decided = false; target.disabled = false; return; }

    let helpDaysSaved = 0;
    if (wantsHelp) {
      const helpTotal = await gbRollSkillCheck({
        actor: this.actor, skill, dc, requestedBy: this.requestedBy,
        label: "Lending a hand"
      });
      if (helpTotal !== null) {
        const help = gbHelpOutcome({ total: helpTotal, dc, baseDays: this.offer.baseDays, feeGp }, config);
        helpDaysSaved = help.daysSaved;
        feeGp = help.feeGp;
      }
    }

    const outcome = gbCommissionOutcome({ total, dc }, config);

    // Money and materials change hands now, because this is when the player
    // hands them over. A failed roll refunds part of the fee below.
    //
    // The return value is honoured. It was discarded, so a purse that could
    // not cover the fee between the check above and this line took the
    // materials anyway and started a job nobody had paid for. The craft path
    // has always checked it; this is the older one catching up.
    if (!(await gbChargeCommission(this.actor, feeGp, this.merchant))) {
      gbWarn("Commission.CannotAfford", { actor: this.actor.name, feeGp });
      return;
    }
    // A failed job takes no magic item: magic is never lost (gbIsMagicThing).
    // What it keeps, named on the card.
    const kept = outcome.outcome === "failed" ? gbMaterialsTaking(this.actor, this.materials).filter(t => gbIsMagicThing(t.item)) : [];
    const taking = gbMaterialsTaking(this.actor, this.materials, { spareMagic: outcome.outcome === "failed" });
    await gbConsumeMaterials(this.actor, this.materials, { spareMagic: outcome.outcome === "failed" });

    if (outcome.outcome === "failed") {
      // Back out of the till it was just paid into, so a botched job leaves the
      // shop holding only the part it keeps.
      const refund = Math.round(feeGp * outcome.refundShare * 100) / 100;
      await gbRefundCommission(this.actor, refund, this.merchant);

      await ChatMessage.create({
        speaker: { alias: this.merchant.name },
        content: `
          <div class="grand-bazaar-report">
            ${gbT("Card.Commission.Failed", { item: gbEscapeHtml(this.item.name) })}
            <div class="gb-report-meta">
              ${gbT("Card.Check", { skill: CONFIG.DND5E.skills[skill]?.label ?? skill, total, dc })}
            </div>
            <div class="gb-no">${gbT("Card.Commission.Ruined", { refund })}</div>
            ${kept.length ? `<div class="gb-report-meta">${gbT("Card.Commission.MagicKept", { names: kept
              .map(t => foundry.utils.escapeHTML?.(String(t.item.name)) ?? String(t.item.name)).join(", ") })}</div>` : ""}
          </div>`
      });
      this.decided = true;
      this.close();
      return;
    }

    const days = gbFinalDays({
      baseDays: this.offer.baseDays, chosenDays,
      helpDaysSaved, dayFactor: outcome.dayFactor
    }, config);

    const record = gbCommissionRecord({
      id: foundry.utils.randomID(),
      actorUuid: this.actor.uuid,
      itemId: this.item.id,
      itemName: this.item.name,
      merchantUuid: this.merchant.uuid,
      merchantName: this.merchant.name,
      kind: this.offer.chosen.kind,
      target: this.offer.chosen.kind === "modify"
        ? { uuid: this.offer.chosen.uuid, name: this.offer.chosen.label,
            rarity: this.offer.chosen.rarity, priceGp: this.offer.targetValue }
        : { bonus: this.offer.chosen.bonus, rarity: this.offer.chosen.rarity,
            priceGp: this.offer.chosen.priceGp },
      feeGp,
      materials: this.materials,
      // Handed back if the GM cancels the job.
      returnOnCancel: gbMagicReturnable(taking),
      baseDays: this.offer.baseDays,
      days,
      dueWorldTime: (game.time?.worldTime ?? 0) + days * 86400,
      dc, skill, rollTotal: total, helped: wantsHelp,
      snapshot: null
    });

    await gbAddCommission(record);
    await gbMarkItemCommissioned(this.item, record);
    await gbRecordEvent({
      kind: "commission", actorName: this.actor?.name, actorUuid: this.actor?.uuid,
      shopName: this.merchant?.name, shopUuid: this.merchant?.uuid,
      itemName: record.itemName, gp: -Math.abs(Number(feeGp) || 0),
      detail: gbCount("Journal.Detail.Commission", days, { target: gbLedgerTargetName(record) })
    });

    // The record's name, not the item's. Marking the item has already renamed
    // it, so reading the item here announced that the shop "takes Spear (at the
    // forge)" -- the marker read back to the table as though it were the name
    // of the thing being worked on.
    await ChatMessage.create({
      speaker: { alias: this.merchant.name },
      content: `
        <div class="grand-bazaar-report">
          ${gbCount("Card.Commission.Taken", days, { shop: this.merchant.name, item: record.itemName })}
          <div class="gb-report-meta">
            ${gbT("Card.Check", { skill: CONFIG.DND5E.skills[skill]?.label ?? skill, total, dc })},
            ${gbT("Card.Fee", { fee: gbGpText(feeGp) })}${outcome.outcome === "slow" ? gbT("Card.Commission.Slow") : ""}
          </div>
        </div>`
    });

    this.decided = true;
    this.close();
  }

  _onClose(options) {
    super._onClose?.(options);
    if (!this.decided) gbTellDeclined(this.requestedBy, "Commission.Declined", { item: this.item?.name ?? "" });
  }

  static async #onSubmit() { /* everything happens through the explicit actions */ }
}

/**
 * A rarity as a GM would say it.
 *
 * dnd5e's own labels, which are lower case ("very rare") and localised, so the
 * panel reads as a sentence rather than as a key.
 *
 * @param {string} rarity
 * @returns {string}
 */
function gbRarityLabel(rarity) {
  if (!rarity) return "";
  return CONFIG.DND5E?.itemRarity?.[rarity] ?? String(rarity);
}

/**
 * Read the material rows back off the panel.
 *
 * Editable because the module is guessing at them. An emptied name drops the
 * row, which is how a GM removes a requirement without a delete button.
 *
 * @param {HTMLElement} root
 * @returns {Array<{name: string, qty: number}>}
 */
function gbMaterialsFromForm(root) {
  const out = [];
  for (const row of root.querySelectorAll("[data-gb-material]")) {
    const name = row.querySelector("[name$='.name']")?.value?.trim();
    if (!name) continue;
    const qty = Math.max(1, Math.floor(Number(row.querySelector("[name$='.qty']")?.value) || 1));
    out.push({ name, qty });
  }
  return out;
}

/**
 * Does this character have the component in hand?
 *
 * Matched on normalised name, the same matcher the importer uses, because the
 * scale they looted is a different document from the catalogue entry the
 * requirement was drawn from.
 *
 * @param {Actor} actor
 * @param {{name: string, qty: number}} material
 * @returns {boolean}
 */
function gbActorHasMaterial(actor, material) {
  const wanted = gbNormalizeName(material?.name ?? "");
  if (!wanted) return false;

  const held = actor.items
    .filter(i => gbNormalizeName(i.name) === wanted)
    .reduce((sum, i) => sum + (Number(i.system?.quantity) || 1), 0);

  return held >= (Number(material?.qty) || 1);
}

/**
 * Write a purse worked out coin by coin.
 *
 * Deliberately not gbSetPurse, which re-derives a purse from a gp total: that
 * turned a 5,000 gp till into 148 pp the one time money was moved that way.
 *
 * @param {Actor} actor
 * @param {object} purse
 * @returns {Promise<void>}
 */
async function gbWriteCoins(actor, purse) {
  await actor.update(gbPurseWrite(purse));
}

/**
 * Take the fee out of the character's purse and put it in the shop's till.
 *
 * Both halves in one act. Until this paid the shop, a commission simply
 * destroyed the money: the fee left the character and reached nobody, while
 * the smith who had done the work was no richer and still could not afford to
 * buy anything off the party. Shop purses are finite on purpose here
 * (infiniteCurrencies is cleared in pile-adapter.js), so the till is real and
 * a missing credit is a hole in the economy rather than a cosmetic one.
 *
 * Change is made rather than the purse rebuilt from a total. See gbTakeCoins.
 *
 * @param {Actor} actor
 * @param {number} feeGp
 * @param {Actor} [merchant]  paid what the character parts with
 * @returns {Promise<boolean>}
 */
async function gbChargeCommission(actor, feeGp, merchant = null) {
  // Whole credits in an SW5E world, rounded once so both sides agree (0.137.1).
  const fee = gbWholeMoney(feeGp);
  const after = gbTakeCoins(gbPurseOf(actor), fee);
  if (!after) return false;

  await gbWriteCoins(actor, after);
  // Added rather than written whole, so anything the shop earned in between is
  // still there.
  if (merchant) await gbAddCoins(merchant, gbNormaliseCoins({ gp: fee }));
  return true;
}

/**
 * Hand gold back to a character, out of the shop's till where there is one.
 *
 * The character always receives what was approved. A shop that cannot cover it
 * pays what it has and the caller says so: a player should not lose gold
 * because the shop spent the money, or because a GM deleted the shop between
 * the job being taken and given up.
 *
 * @param {Actor} actor
 * @param {number} gp
 * @param {Actor} [merchant]
 * @returns {Promise<{paidGp: number, shortGp: number}>} what the player got,
 *   and how much of it the shop could not cover
 */
async function gbRefundCommission(actor, gp, merchant = null) {
  const owed = Math.max(0, gbWholeMoney(Math.round((Number(gp) || 0) * 100) / 100));
  if (!owed || !actor) return { paidGp: 0, shortGp: 0 };

  let fromShop = 0;
  if (merchant) {
    const { purse, paidGp } = gbPayFromPurse(gbPurseOf(merchant), owed);
    fromShop = paidGp;
    if (paidGp > 0) await gbWriteCoins(merchant, purse);
  }

  await gbAddCoins(actor, gbNormaliseCoins({ gp: owed }));
  return { paidGp: owed, shortGp: Math.round((owed - fromShop) * 100) / 100 };
}

/**
 * The harvested parts an actor is carrying, in the shape gbUpgradeMaterials
 * reads. Quantities are summed across stacks, because four hides held as two
 * stacks of two is four hides.
 *
 * Summed per NAME AND SIGNATURE, not per name. Keyed on the name alone this
 * kept the first entry's harvest flag while adding up everybody's quantities,
 * so a Hill Giant's hide and a Storm Giant's, which are both called "Giant
 * Hide", became one stack that was mundane or elemental depending on bag
 * order. gbSignatureHeld read the surviving flag and answered for the wrong
 * creature; the workbench offered a craft the parts could not make.
 *
 * @param {Actor} actor
 * @returns {Array<{uuid: string, name: string, qty: number, priceGp: number, harvest: object}>}
 */
function gbHarvestedComponents(actor) {
  const out = new Map();
  for (const item of actor?.items ?? []) {
    const harvest = item.getFlag?.(GB_ID, "harvest");
    if (!harvest) continue;
    const key = gbPartStackKey({ name: item.name, harvest });
    const qty = Number(item.system?.quantity) || 1;
    const unit = GB_DENOMINATION_IN_GP[item.system?.price?.denomination ?? "gp"] ?? 1;
    // Whose parts are in the stack, so a recipe held to one creature counts
    // only that creature's share. A White and a Silver dragon both yield
    // "Cold Dragon Scale" with the same signature, and one stack of them is
    // right everywhere except there.
    const creature = String(harvest.creature ?? "");
    const existing = out.get(key);
    if (existing) {
      existing.qty += qty;
      existing.creatures[creature] = (existing.creatures[creature] ?? 0) + qty;
      continue;
    }
    out.set(key, {
      uuid: item.uuid, name: item.name, qty,
      priceGp: Math.round((Number(item.system?.price?.value) || 0) * unit * 100) / 100,
      harvest,
      creatures: { [creature]: qty }
    });
  }
  return [...out.values()];
}

/**
 * What this shop is selling of a component, if anything.
 *
 * Read off the merchant's own items rather than the catalogue: the question is
 * what is on that shelf today, not what exists in the world.
 *
 * @param {Actor} merchant
 * @param {{name: string}} material
 * @returns {{qty: number, priceGp: number}|null}
 */
function gbMerchantStocks(merchant, material) {
  const wanted = gbNormalizeName(material?.name ?? "");
  if (!wanted || !merchant) return null;

  const held = merchant.items.filter(i => gbNormalizeName(i.name) === wanted);
  if (!held.length) return null;

  const qty = held.reduce((sum, i) => sum + (Number(i.system?.quantity) || 1), 0);
  const first = held[0];
  const unit = GB_DENOMINATION_IN_GP[first.system?.price?.denomination ?? "gp"] ?? 1;
  const priceGp = Math.round((Number(first.system?.price?.value) || 0) * unit * 100) / 100;

  return { qty, priceGp };
}

/**
 * Which stacks a job's materials come from, and how many of each: a stack of
 * eight rubies gives one, and two lines naming the same thing never take one
 * unit twice. A plain stack before a magic one of the same name; with
 * spareMagic, never a magic one.
 *
 * Matched by name, and by signature as well when the material carries one. A
 * craft's plan does: two stacks can share a name with different signatures,
 * and taking whichever came first in the bag is how a job planned against a
 * storm giant's hide got paid for with a hill giant's. An upgrade's components
 * carry no signature (a ruby has no tier and no elements), and for them
 * gbSignatureMatches answers true, so that path is unchanged.
 *
 * @param {Actor} actor
 * @param {Array} materials  each {name, qty}, optionally {harvest: {tier, elements}}
 * @param {{spareMagic?: boolean}} [options]
 * @returns {Array<{item: Item, take: number, held: number}>}
 */
function gbMaterialsTaking(actor, materials, { spareMagic = false } = {}) {
  const out = [];
  // What each stack has left once an earlier line took from it: two lines
  // naming the same thing never take one unit twice.
  const left = new Map();
  for (const material of materials ?? []) {
    let owed = Number(material?.qty) || 1;
    const wanted = gbNormalizeName(material?.name ?? "");

    // A material held to one creature (a recipe's `from`) takes only that
    // creature's parts, never a same-named stack from another. A plain stack
    // before a magic one of the same name.
    const stacks = [...actor.items].filter(i => gbNormalizeName(i.name) === wanted
        && gbSignatureMatches(material?.harvest, i.getFlag?.(GB_ID, "harvest"))
        && (!material?.creature || gbCreatureMatches(i.getFlag?.(GB_ID, "harvest")?.creature, material.creature)))
      .sort((a, b) => Number(gbIsMagicThing(a)) - Number(gbIsMagicThing(b)));
    for (const item of stacks) {
      if (owed <= 0) break;
      if (spareMagic && gbIsMagicThing(item)) continue;
      const held = Number(item.system?.quantity) || 1;
      const remaining = left.has(item) ? left.get(item) : held;
      if (remaining <= 0) continue;
      const take = Math.min(remaining, owed);
      left.set(item, remaining - take);
      const already = out.find(t => t.item === item);
      if (already) already.take += take;
      else out.push({ item, take, held });
      owed -= take;
    }
  }
  return out;
}

/**
 * The magic among what a job takes, as data to hand back if it is cancelled
 * (gbIsMagicThing): magic is never lost.
 *
 * @param {Array<{item: Item, take: number}>} taking  gbMaterialsTaking's
 * @returns {object[]} item data, without ids, at the quantity taken
 */
function gbMagicReturnable(taking) {
  return (taking ?? []).filter(t => gbIsMagicThing(t.item)).map(t => {
    const data = typeof t.item.toObject === "function" ? t.item.toObject() : { ...t.item };
    delete data._id;
    data.system = { ...(data.system ?? {}), quantity: t.take };
    return data;
  });
}

/**
 * Take a job's materials from a bag (gbMaterialsTaking says which).
 * Quantities are decremented rather than the item deleted.
 *
 * @param {Actor} actor
 * @param {Array} materials
 * @param {{spareMagic?: boolean}} [options]  a failed job keeps the magic
 * @returns {Promise<Array>} what was taken
 */
async function gbConsumeMaterials(actor, materials, options = {}) {
  const taking = gbMaterialsTaking(actor, materials, options);
  for (const { item, take, held } of taking) {
    if (held > take) await item.update({ "system.quantity": held - take });
    else await item.delete();
  }
  return taking;
}

/**
 * Mark an item as being worked on.
 *
 * The marked name is stored alongside the flag so the sweep in commissions.js
 * only strips a marker this module added, and leaves alone a name the player
 * changed in the meantime.
 *
 * @param {Item} item
 * @param {object} record
 * @returns {Promise<void>}
 */
async function gbMarkItemCommissioned(item, record) {
  const update = {
    "system.equipped": false,
    [`flags.${GB_ID}.commission`]: { id: record.id, dueWorldTime: record.dueWorldTime }
  };

  if (gbSetting("commissionNameMarker", true)) {
    const marked = `${item.name} (at the forge)`;
    update.name = marked;
    update[`flags.${GB_ID}.commission.markedName`] = marked;
  }

  await item.update(update);
}

Object.assign(globalThis, { GBCommissionPanel });

(globalThis.GB_RAN ??= new Set()).add("scripts/upgrade-ui.js");
