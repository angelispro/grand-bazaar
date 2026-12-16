/**
 * What one ledger row says about itself, beside its name.
 *
 * An upgrade turns an item into another ("Longsword, to +1 Longsword"). A
 * craft makes a new one out of parts, and said "Dragon Scale Mail, to Dragon
 * Scale Mail"; it reads "from 12 Red Dragon Scale" now, with its parts in the
 * heading rather than repeated in the line below. That line names the shop,
 * or for work done by hand says so, and the fee only when there is one, so a
 * craft with no shop no longer printed "Ranveig · · 0 gp".
 *
 * @param {object} row  a ledger row, as gbLedgerRows returns it
 * @returns {{headNote: string, where: string, feeText: string, metaMaterials: string}}
 */
function gbLedgerDisplay(row) {
  const craft = row?.kind === "craft";
  const parts = (row?.materials ?? []).map(m => (Number(m?.qty) > 0 ? `${m.qty} ${m.name}` : String(m?.name ?? ""))).filter(Boolean).join(", ");
  const fee = Number(row?.feeGp) || 0;
  return {
    // A scroll in plain ink is made from nothing the ledger can name.
    headNote: craft ? (parts ? gbT("Ledger.MadeFrom", { parts }) : "") : gbT("Ledger.Becoming", { target: row?.targetName ?? "" }),
    where: String(row?.merchantName ?? "").trim() || (craft ? gbT("Ledger.OwnHands") : ""),
    // By hand, the gold bought materials; at a shop it paid the shop.
    feeText: fee > 0 ? gbT(craft && !String(row?.merchantName ?? "").trim() ? "Craft.MaterialsGp" : "Card.Fee", { fee: gbGpText(fee) }) : "",
    metaMaterials: craft ? "" : (row?.materials ?? []).map(m => m?.name).filter(Boolean).join(", ")
  };
}

/**
 * grand-bazaar | commission-ledger.js
 *
 * Every job the workshops are holding, and the two ways out of one.
 *
 * The commission list was written by the panel and read only by the clock. That
 * left a GM with no way to see what was at the forge, cancel a job they had
 * mis-typed, refund a player, or finish work early because the party came back
 * a week later in the fiction. It also grew without limit, because nothing ever
 * removed a record.
 *
 * Two rules here. Money always moves through gbAddCoins, which makes change,
 * rather than through anything that rebuilds a purse from a total. And every
 * write goes through the same functions the clock sweep uses, so a job finished
 * from this window is finished exactly as a job finished by time.
 */

const { ApplicationV2: GBLedgerAppV2, HandlebarsApplicationMixin: GBLedgerHbs } = foundry.applications.api;

/**
 * The workshop ledger, from any of its doors: the one already open brought
 * forward, never a second (review, 0.131.0: the toolbar and the GM's tools
 * opened another each press).
 *
 * @returns {object} the ledger window
 */
function gbOpenLedger() {
  const open = foundry.applications?.instances?.get?.("grand-bazaar-ledger");
  if (!open) return new GBCommissionLedger().render(true);
  if (open.minimized) open.maximize();
  open.bringToFront();
  return open;
}

class GBCommissionLedger extends GBLedgerHbs(GBLedgerAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-ledger",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.Ledger", icon: "fas fa-clipboard-list", resizable: true },
    position: { width: 760, height: 640 },
    classes: ["grand-bazaar", "gb-dialog", "gb-ledger"],
    actions: {
      finish: GBCommissionLedger.#onFinish,
      cancel: GBCommissionLedger.#onCancel,
      later: GBCommissionLedger.#onLater,
      sooner: GBCommissionLedger.#onSooner,
      undo: GBCommissionLedger.#onUndo,
      reveal: GBCommissionLedger.#onReveal,
      prune: GBCommissionLedger.#onPrune
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/commission-ledger.hbs" } };

  async _prepareContext() {
    // A player sees their own jobs and nothing else. The list is a world
    // setting, which Foundry already ships to every client, so this hides
    // nothing that a determined player could not read anyway; it is here so
    // the window reads as theirs rather than as the GM's.
    const isGM = !!game.user?.isGM;
    const rows = gbLedgerRows(isGM ? gbAllCommissions() : gbOwnCommissions(),
                              game.time?.worldTime ?? 0);

    return {
      isGM,
      rows: rows.map(row => ({
        ...row,
        ...GBCommissionLedger.#stateOf(row.status),
        // Where the job stands on the trail (VII, owner's pick A, 2026-11-26).
        trail: gbJobStepOfStatus(row.status) ? gbJobTrailHtml(gbJobStepOfStatus(row.status)) : "",
        targetName: gbLedgerTargetName(row),
        ...gbLedgerDisplay({ ...row, targetName: gbLedgerTargetName(row) }),
        refundGp: gbCommissionRefund(row),
        // Resolved here so the template can say "the character is gone" rather
        // than printing a uuid nobody can read.
        actorName: fromUuidSync(row.actorUuid)?.name ?? null,
        // Only on work that is done. An item can carry an undo from an earlier
        // commission while a new one is in flight, and offering it there would
        // undo the wrong job.
        canUndo: row.status === "finished" && !!gbLedgerItem(row)?.flags?.[GB_ID]?.preUpgrade
      })),
      any: rows.length,
      working: rows.filter(r => r.status === "waiting" || r.status === "overdue").length,
      settled: rows.filter(r => r.status === "finished" || r.status === "orphaned").length
    };
  }

  /**
   * A job's state as a short tag, and the colour to draw it in.
   *
   * The sentence beside it says what to do about the job; the tag says what the
   * job is, which is the part a GM scanning twelve rows is actually reading.
   *
   * @param {string} status
   * @returns {{tag: string, tone: string}}
   */
  static #stateOf(status) {
    switch (status) {
      case "overdue": return { tag: gbT("Ledger.Tag.Overdue"), tone: "warn" };
      case "orphaned": return { tag: gbT("Ledger.Tag.Orphaned"), tone: "bad" };
      case "finished": return { tag: gbT("Ledger.Tag.Finished"), tone: "ok" };
      default: return { tag: gbT("Ledger.Tag.Waiting"), tone: "ok" };
    }
  }

  /**
   * The record a row's button refers to.
   *
   * Null for anyone but a GM. The template gives a player no buttons, but a
   * button is not the only way to reach an action, and every one of these
   * writes to a world setting or to someone else's gear.
   */
  #recordFor(target) {
    if (!game.user?.isGM) return null;
    const id = target?.closest("[data-id]")?.dataset?.id;
    return gbAllCommissions().find(r => r.id === id) ?? null;
  }

  /** Finish the work now, exactly as the clock would have finished it. */
  static async #onFinish(event, target) {
    const record = this.#recordFor(target);
    if (!record) return;

    // Moving the due date into the past and letting the ordinary sweep run it
    // keeps one path to a finished job rather than two that can drift apart.
    const due = (game.time?.worldTime ?? 0) - 1;
    await gbEditCommissions(list => list.map(r => (r.id === record.id ? { ...r, dueWorldTime: due } : r)));

    await gbResolveDueCommissions(game.time?.worldTime ?? 0, { instant: true });
    this.render();
  }

  /** Cancel a job, hand back what the GM says, and release the item. */
  static async #onCancel(event, target) {
    const asked = this.#recordFor(target);
    if (!asked || target?.disabled) return;
    // Pressed once (0.153.0), and the job claimed before anything is handed
    // back: two presses, or the clock finishing it while the GM was asked how
    // much to return, both refunded it.
    if (target) target.disabled = true;
    try {
      const refund = await gbAskRefund(asked);
      if (refund === null) return;
      let record = null;
      await gbEditCommissions(list => {
        const live = list.find(r => r.id === asked.id);
        if (!gbCancelStillOpen(live, asked)) return list;
        record = live;
        return list.filter(r => r.id !== asked.id);
      });
      if (!record) { gbWarn("Ledger.AlreadySettled", { item: asked.itemName }); return; }
      await GBCommissionLedger.#cancel(record, refund);
    } finally {
      if (target?.isConnected) target.disabled = false;
      this.render();
    }
  }

  /** Hand back what the GM said, and release the item: the job already off the list. */
  static async #cancel(record, refund) {
    const actor = await fromUuid(record.actorUuid);
    const merchant = await fromUuid(record.merchantUuid);
    const paid = await gbRefundCommission(actor, refund, merchant);

    const item = actor?.items?.get(record.itemId);
    if (item) await gbClearCommissionMark(item, record);
    // Magic the job took goes back: magic is never lost (gbMagicReturnable).
    const returned = Array.isArray(record.returnOnCancel) ? record.returnOnCancel : [];
    if (actor && returned.length) await actor.createEmbeddedDocuments("Item", returned);

    await ChatMessage.create({
      speaker: { alias: record.merchantName || gbT("Card.TheWorkshop") },
      content: `
        <div class="grand-bazaar-report">
          ${gbT("Card.Cancelled.Line", { item: gbEscapeHtml(record.itemName) })}
          <div class="gb-report-meta">${gbEscapeHtml(record.merchantName)}</div>
          <div class="gb-no">
            ${refund > 0 ? gbT("Card.Cancelled.Returned", { refund }) : gbT("Card.Cancelled.NothingReturned")}
            ${(record.materials ?? []).length > returned.length ? ` ${gbT("Card.Cancelled.ComponentsGone")}` : ""}
            ${returned.length ? ` ${gbCount("Card.Cancelled.MagicReturned", returned.length, { names: gbEscapeHtml(returned.map(r => r.name).join(", ")) })}` : ""}
            ${paid.shortGp > 0
              ? ` ${gbT("Card.Cancelled.Short", { shop: gbEscapeHtml(record.merchantName), short: paid.shortGp })}`
              : ""}
          </div>
        </div>`
    });
  }

  static async #onLater(event, target) { await this.#shift(target, 1); }
  static async #onSooner(event, target) { await this.#shift(target, -1); }

  /** Move a due date by whole days. */
  async #shift(target, days) {
    const record = this.#recordFor(target);
    if (!record) return;

    const due = (Number(record.dueWorldTime) || 0) + days * GB_SECONDS_PER_DAY;
    await gbEditCommissions(list => list.map(r => (r.id !== record.id ? r : { ...r,
      dueWorldTime: due,
      days: Math.max(0, (Number(r.days) || 0) + days) })));

    const item = (await fromUuid(record.actorUuid))?.items?.get(record.itemId);
    // The marker carries the date too, and a marker disagreeing with the ledger
    // is worse than no marker at all.
    if (item?.flags?.[GB_ID]?.commission) {
      await item.update({ [`flags.${GB_ID}.commission.dueWorldTime`]: due });
    }

    this.render();
  }

  /** Put a finished item back the way it was. */
  static async #onUndo(event, target) {
    const record = this.#recordFor(target);
    const item = gbLedgerItem(record);
    if (!item) {
      gbWarn("Ledger.ItemGone", { item: record?.itemName ?? "that item" });
      return;
    }

    await gbRevertUpgrade(item);
    this.render();
  }

  /** Open whichever sheet the GM is asking about. */
  static async #onReveal(event, target) {
    const record = this.#recordFor(target);
    if (!record) return;

    const what = target?.dataset?.what;
    const actor = await fromUuid(record.actorUuid);
    const doc = what === "shop"
      ? await fromUuid(record.merchantUuid)
      : (what === "item" ? actor?.items?.get(record.itemId) : actor);

    if (!doc) {
      gbWarn("Ledger.DocumentGone");
      return;
    }
    doc.sheet?.render(true);
  }

  /** Drop old finished work. */
  static async #onPrune() {
    if (!game.user?.isGM) return;
    let cleared = 0;
    await gbEditCommissions(list => {
      const after = gbPrunedCommissions(list, 0);
      cleared = list.length - after.length;
      return after;
    });
    if (!cleared) {
      gbInfo("Ledger.NothingSettled");
      return;
    }
    gbInfoCount("Ledger.Cleared", cleared);
    this.render();
  }
}

/**
 * The jobs on characters this user owns.
 *
 * @returns {object[]}
 */
function gbOwnCommissions() {
  return gbAllCommissions().filter(record => {
    const actor = fromUuidSync(record?.actorUuid ?? "");
    return !!actor?.isOwner;
  });
}

/**
 * What a job is making, said the way the panel said it.
 * @param {object} record
 * @returns {string}
 */
function gbLedgerTargetName(record) {
  // A craft names the thing being made. It has no target and no bonus,
  // so without this every craft read "an improvement" in the ledger and
  // in the journal line.
  if (record?.kind === "craft") return record?.itemName || "something new";
  if (record?.kind === "modify") return record?.target?.name ?? "something else";
  const bonus = Number(record?.target?.bonus) || 0;
  return bonus > 0 ? `+${bonus}` : "an improvement";
}

/**
 * The live item a record points at, if it is still there.
 * @param {object} record
 * @returns {Item|null}
 */
function gbLedgerItem(record) {
  if (!record) return null;
  return fromUuidSync(record.actorUuid)?.items?.get(record.itemId) ?? null;
}

/**
 * Ask what to hand back, starting from the whole fee.
 *
 * A number the GM confirms rather than a number the module decides: the reason
 * a job is being cancelled is always outside this module.
 *
 * @param {object} record
 * @returns {Promise<number|null>} gp, or null if the GM backed out
 */
async function gbAskRefund(record) {
  const suggested = gbCommissionRefund(record);
  const components = (record.materials ?? []).map(m => m.name).join(", ");

  const answer = await gbDialog.prompt({
    window: { title: "GRAND-BAZAAR.Window.CallOff" },
    content: `
      <div class="grand-bazaar gb-dialog">
        <p>${gbT("Ledger.Cancel.Question", { item: record.itemName, shop: record.merchantName })}</p>
        <div class="form-group">
          <label for="gb-refund">${gbT("Ledger.Cancel.Field")}</label>
          <input id="gb-refund" type="number" name="refund" min="0" step="0.01" value="${suggested}">
        </div>
        ${components
          ? `<p class="hint">${gbT("Ledger.Cancel.Components", { components })}</p>`
          : ""}
      </div>`,
    ok: {
      label: gbT("Ledger.Button.Cancel"),
      callback: (event, button) => Number(button.form.elements.refund.value) || 0
    },
    rejectClose: false
  });

  return answer === null || answer === undefined ? null : Math.max(0, answer);
}

/**
 * "Undo the upgrade" on any item this module has upgraded, for a GM. Drawn by
 * main.js with the rest of the item's entries; see gbSheetMenu. The item is
 * the one the sheet shows when the entry is pressed, since the list is worked
 * out again at that moment.
 */
function gbRegisterUpgradeUndo() {
  gbAddSheetActions(({ kind, doc }) => {
    if (kind !== "item" || !game.user?.isGM) return [];
    if (!foundry.utils.getProperty(doc, `flags.${GB_ID}.preUpgrade`)) return [];
    return [{ key: "undo", label: "GRAND-BAZAAR.Ledger.Button.Undo", icon: "fas fa-rotate-left",
              group: "item", hint: "GRAND-BAZAAR.Panel.Hint.Undo",
              onClick: () => gbRevertUpgrade(doc) }];
  });
}

Object.assign(globalThis, { GBCommissionLedger });

(globalThis.GB_RAN ??= new Set()).add("scripts/commission-ledger.js");
