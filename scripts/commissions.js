/**
 * grand-bazaar | commissions.js
 *
 * Jobs in flight, and the clock that finishes them.
 *
 * The list is world-level rather than a flag on the item, because it has to
 * survive the shop being deleted, the character being rebuilt and a rollback.
 * A flag on the item dies with the item, which is precisely the case this is
 * here to handle.
 */

/**
 * @returns {object[]}
 */
function gbAllCommissions() {
  const list = gbSetting("commissions", []);
  return Array.isArray(list) ? list : [];
}

/**
 * @param {object[]} list
 * @returns {Promise<void>}
 */
async function gbSaveCommissions(list) {
  await game.settings.set(GB_ID, "commissions", Array.isArray(list) ? list : []);
}

/**
 * Change the job list: `edit` is handed the list as it now stands and returns
 * the new one. One change at a time on this client, in the same queue as the
 * clock's sweep, each reading what the last one wrote: a job begun while
 * others are being finished is never written over (v0.113.6).
 *
 * @param {(list: object[]) => object[]|Promise<object[]>} edit
 * @returns {Promise<void>}
 */
function gbEditCommissions(edit) {
  return gbOneAtATime("commissions", async () => gbSaveCommissions(await edit(gbAllCommissions())));
}

/**
 * Whether a job the GM pressed Call it off on can still be called off, read
 * again from the list as it is now (0.153.0): still there, not finished since,
 * and in the state the press saw. Pure.
 *
 * @param {object|null|undefined} live   the job in the list now
 * @param {object} asked                 the job as the press read it
 * @returns {boolean}
 */
function gbCancelStillOpen(live, asked) {
  return !!live && live.state !== "done" && live.state === asked?.state;
}

/**
 * @param {object} record
 * @returns {Promise<void>}
 */
async function gbAddCommission(record) {
  if (!record?.id) return;
  await gbEditCommissions(list => [...list, record]);
}

/**
 * Finish every job the clock has caught up with.
 *
 * `only` narrows it to one job by id, for the rehearsal, which finishes its
 * own job early by back-dating it and must not finish anybody else's with it.
 *
 * @param {number} worldTime
 * @param {{only?: string|null}} [opts]
 * @returns {Promise<number>} how many were resolved
 */
async function gbResolveDueCommissions(worldTime, { only = null, instant = false } = {}) {
  if (!gbResponsibleGM()) return 0;
  // In the job list's own queue (gbEditCommissions): two ticks of the clock at
  // once finish a job once, and a job begun meanwhile waits to be written.
  return gbOneAtATime("commissions", () => gbResolveDueNow(worldTime, only, { instant }));
}

/**
 * The sweep itself, holding the job list's queue. A job made at once
 * (crafting time off) is finished by the GM making it, by name: the clock's
 * sweep on another GM's client leaves it alone, or the two would make it
 * twice. A GM's own Finish in the ledger may still take one left behind.
 */
async function gbResolveDueNow(worldTime, only, { instant = false } = {}) {
  const list = gbAllCommissions();
  const due = gbCommissionsDue(list, worldTime).filter(r => (!only || r.id === only) && (!r.instant || instant || r.id === only));
  if (!due.length) return 0;

  let resolved = 0;

  for (const record of due) {
    // Before the item lookup, not after. A craft has no input item: its
    // materials were consumed when the player committed. The orphan check
    // below would otherwise fire on every finished craft.
    if (record.kind === "craft") {
      const owner = await fromUuid(record.actorUuid);
      const made = owner ? await gbApplyCraft(owner, record) : null;
      if (!made) {
        record.state = "orphaned";
        await gbReportOrphan(record, gbT("Card.Orphan.CraftFailed"), owner);
        continue;
      }
      // The item it made, which a craft had no id for until now, so the
      // ledger's The item button opens it.
      record.itemId = made.id;
      record.state = "done";
      // A scribed scroll is in the bag now: its record need not carry a copy.
      if (record.plan?.scroll) record.plan = { ...record.plan, scroll: null };
      resolved++;
      // For the saga: the work finished.
      await gbSagaRecordQuietly({ type: "craft-done", by: record.actorUuid, byName: record.actorName, item: made.name,
        // Made at once, it was never told as begun: the done line names the shop.
        ...(record.instant ? { instant: true, shop: record.merchantName || "" } : {}) }, owner);
      // Made at once (crafting time off): the days only as a suggestion, the
      // check that made it, and what it used up, which the clock's own
      // "begun" card would otherwise have said.
      const esc = (s) => foundry.utils.escapeHTML?.(String(s)) ?? String(s);
      await ChatMessage.create(gbRehearsalMessage(owner, {
        speaker: { alias: record.merchantName || gbT("Card.TheWorkshop") },
        content: `
          <div class="grand-bazaar-report" data-gb-moment="made">
            ${gbT("Card.Crafted", { item: esc(made.name) })}
            <div class="gb-report-meta">${record.merchantName ? esc(record.merchantName) : gbT("Card.YourOwnHands")} &middot; ${record.instant ? gbCount("Card.DaysUsually", record.days) : gbCount("Card.Days", record.days)}</div>
            ${record.instant && record.checkLabel && record.rollTotal ? `<div class="gb-report-meta">${gbT("Card.Check", { skill: esc(record.checkLabel), total: record.rollTotal, dc: record.dc })}</div>` : ""}
            ${record.instant ? gbCraftUsedText(record) : ""}
          </div>`
      }));
      if (typeof gbMapMade === "function") gbMapMade(record, made, owner);   // hammer and anvil, on the map
      continue;
    }

    const actor = await fromUuid(record.actorUuid);
    const item = actor?.items?.get(record.itemId);

    if (!item) {
      // Marked rather than dropped: a GM needs to see that something happened
      // to a player's gear while it was in someone else's hands.
      record.state = "orphaned";
      await gbReportOrphan(record, gbT("Card.Orphan.ItemGone"), actor);
      continue;
    }

    const applied = await gbApplyUpgrade(item, record);
    if (!applied) {
      record.state = "orphaned";
      await gbReportOrphan(record, gbT("Card.Orphan.WriteFailed"), actor);
      continue;
    }

    await gbClearCommissionMark(item, record);
    record.state = "done";
    resolved++;
    await gbSagaRecordQuietly({ type: "craft-done", by: record.actorUuid, byName: record.actorName, item: item.name }, actor);

    await ChatMessage.create(gbRehearsalMessage(actor, {
      speaker: { alias: record.merchantName || gbT("Card.TheWorkshop") },
      content: `
        <div class="grand-bazaar-report" data-gb-moment="made">
          ${gbT(gbEscapeLine(gbReadyLine(record, item.name)))}
          <div class="gb-report-meta">${gbEscapeHtml(record.merchantName)} &middot; ${record.days} days</div>
        </div>`
    }));
    if (typeof gbMapMade === "function") gbMapMade(record, item, actor);   // hammer and anvil, on the map
  }

  // Pruned on the way out, because nothing else ever removed a record and a
  // long campaign would otherwise carry every job it had ever finished.
  await gbSaveCommissions(gbPrunedCommissions(list));
  return resolved;
}

/**
 * Take the "at the forge" marker back off an item.
 * @param {Item} item
 * @param {object} record
 * @returns {Promise<void>}
 */
async function gbClearCommissionMark(item, record) {
  const update = { [`flags.${GB_ID}.-=commission`]: null };

  // Only strip a marker this module added, and only if the player has not
  // renamed the item in the meantime.
  const marked = foundry.utils.getProperty(item, `flags.${GB_ID}.commission.markedName`);
  if (marked && item.name === marked) update.name = record.itemName;

  await item.update(update);
}

/**
 * Tell a GM that a job came to nothing.
 *
 * Whispered rather than logged. This was a console.warn, which meant a player's
 * gear could vanish mid-job, a refund could be owed, and nobody would ever find
 * out unless they happened to open the ledger.
 *
 * @param {object} record
 * @param {string} because
 * @param {Actor} [actor]  named if it is still there to name
 * @returns {Promise<void>}
 */
async function gbReportOrphan(record, because, actor = null) {
  console.warn(`Angel's Emporium | commission ${record.id}: ${record.itemName} is gone`);

  const owed = Math.max(0, Number(record.feeGp) || 0);
  await ChatMessage.create(gbRehearsalMessage(actor, {
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    speaker: { alias: record.merchantName || gbT("Card.TheWorkshop") },
    content: `
      <div class="grand-bazaar-report">
        ${gbT("Card.Orphan.Line", { item: record.itemName, shop: record.merchantName, because })}
        <div class="gb-report-meta">
          ${actor?.name ?? gbT("Card.TheCharacter")} &middot; ${record.merchantName}
        </div>
        <div class="gb-no">
          ${owed ? gbT("Card.Orphan.Owed", { owed }) : gbT("Card.Orphan.NothingOwed")}
        </div>
      </div>`
  }));
}

/** The sweep rides the same world-time handler that already restocks shops. */
function gbRegisterCommissionHooks() {
  gbOnGMHook("updateWorldTime", (worldTime) => {
    gbResolveDueCommissions(worldTime).catch(err =>
      console.error("Angel's Emporium | resolving commissions failed:", err));
    // Soft rare organs spoil on the same clock, once a day (gbSpoilSweepOnClock).
    if (typeof gbSpoilSweepOnClock === "function") gbSpoilSweepOnClock(worldTime).catch(err =>
      console.error("Angel's Emporium | spoiling rare parts failed:", err));
  });
}

(globalThis.GB_RAN ??= new Set()).add("scripts/commissions.js");
