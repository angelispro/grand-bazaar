/**
 * grand-bazaar | journal-ui.js
 *
 * Writing the market ledger, and reading it back.
 *
 * Everything that reaches this file is already happening: a purchase through
 * Item Piles, a haggle, a theft, a refused sale, a commission. All this does is
 * write each one down as well as announcing it, and give the GM a window that
 * adds them up.
 *
 * Recording is GM-only, through gbResponsibleGM. Item Piles routes a merchant
 * trade through the GM's client -- measured, not assumed: both the pre-trade
 * and trade hooks fired on the GM's client for a sale made by a player, and the
 * chat card that came out carried the Gamemaster as its author -- so one GM
 * writes one line and there are no duplicates to deduplicate.
 */

const { ApplicationV2: GBJournalAppV2, HandlebarsApplicationMixin: GBJournalHbs } = foundry.applications.api;

/**
 * @returns {object[]}
 */
function gbAllJournal() {
  const list = gbSetting("journal", []);
  return Array.isArray(list) ? list : [];
}

/**
 * @param {object[]} list
 * @returns {Promise<void>}
 */
async function gbSaveJournal(list) {
  await game.settings.set(GB_ID, "journal", Array.isArray(list) ? list : []);
}

/**
 * Whether a ledger line would be about something a rehearsal made: its
 * character or its shop carries the rehearsal's tag.
 *
 * @param {object} fields
 * @returns {boolean}
 */
function gbIsRehearsalEvent(fields) {
  if (typeof gbRehearsalRun !== "function") return false;
  return [fields?.actorUuid, fields?.shopUuid].some(uuid => {
    if (!uuid) return false;
    try { return !!gbRehearsalRun(fromUuidSync(uuid)); } catch { return false; }
  });
}

/**
 * Write one line, if this client is the one that should.
 *
 * Everything else in this file funnels through here, so the GM check and the
 * pruning live in exactly one place.
 *
 * @param {object} fields  as gbJournalEntry takes them, minus the clocks
 * @returns {Promise<object|null>} the entry, if one was written
 */
async function gbRecordEvent(fields) {
  if (!gbResponsibleGM()) return null;
  if (!gbSetting("keepJournal", true)) return null;
  // A rehearsal's trades are not the campaign's. See gbRunRehearsal.
  if (gbIsRehearsalEvent(fields)) return null;

  // A sale at the counter brings no receipt of its own (sell-ui.js writes the line): it is read off the shop now,
  // with the goods on its shelf and the purse just charged (0.180.0).
  let undo = fields?.undo ?? null;
  if (!undo && fields?.kind === "sell") {
    try { undo = gbCounterReceipt(fields); } catch (err) { console.warn("Angel's Emporium | a sale's receipt could not be read:", err); }
  }
  const entry = gbJournalEntry({
    ...fields,
    undo,
    worldTime: game.time?.worldTime ?? 0,
    at: Date.now()
  });

  // In the ledger's queue, so an undo being written meanwhile is not written over (0.180.0).
  await gbOneAtATime("ledger", () => gbSaveJournal(gbPrunedJournal([entry, ...gbAllJournal()])));

  // The window updates itself if it happens to be open, so a GM can leave it up
  // beside the game rather than reopening it after every purchase.
  for (const app of foundry.applications.instances.values()) {
    if (app instanceof GBMarketLedger) app.render(false);
  }
  return entry;
}

/**
 * A completed Item Piles trade, from either side of the counter.
 *
 * Signature read from a live trade rather than guessed:
 * (sellerActor, buyerActor, results, interactionId, userId), where
 * results.buyerReceive carries the goods and results.totalCurrencyCost the
 * price in the primary currency.
 *
 * @param {Actor} seller
 * @param {Actor} buyer
 * @param {object} results
 */
async function gbJournalTrade(seller, buyer, results) {
  const shop = gbIsOurShop(seller) ? seller : gbIsOurShop(buyer) ? buyer : null;
  if (!shop) return;   // two characters trading with each other is not our business

  // Which way did the goods go? When our shop is the seller the party bought.
  const bought = shop === seller;
  const party = bought ? buyer : seller;
  const cost = Math.abs(Number(results?.totalCurrencyCost) || 0);

  const goods = (results?.buyerReceive ?? []).filter(e => e?.type === "item" && e.item);
  if (!goods.length) return;

  // The money is recorded against the first line rather than split across them,
  // because Item Piles reports one total for the cart and inventing a per-item
  // split would be a number nobody could check.
  // Each line carries where its goods were put, and the first the trade's money, so the GM can undo it (0.180.0).
  const trade = foundry.utils.randomID();
  const dest = bought ? party : shop;
  const tillMoved = bought || !foundry.utils.getProperty(shop, `flags.${GB_IP}.data.infiniteCurrencies`);
  let first = true;
  for (const line of goods) {
    await gbRecordEvent({
      kind: bought ? "buy" : "sell",
      actorName: party?.name, actorUuid: party?.uuid,
      shopName: shop?.name, shopUuid: shop?.uuid,
      itemName: line.item?.name,
      qty: Number(line.quantity) || 1,
      gp: first ? (bought ? -cost : cost) : 0,
      undo: { trade, via: "piles", lead: first, tillMoved, goods: gbTradeGoods(dest, line, { bought, shop }) }
    });
    first = false;
  }

  // One cart worth at least the shop's till before it is word in the town (word travels). The till has already
  // moved: up by the price when the party bought, down when the shop paid.
  try {
    const till = gbWordTill(shop);
    if (till !== null) {
      const names = goods.map(line => line.item?.name).filter(Boolean);
      const deed = await gbWordFromTrade(shop, party, { bought, gp: cost, tillBefore: bought ? till - cost : till + cost,
        what: names.length > 1 ? gbT("Word.What.Goods", { item: names[0] }) : (names[0] ?? "") });
      // Kept with the trade, so its Undo forgets this deed and no other.
      if (deed?.id) await gbPatchTradeLead(trade, { wordId: deed.id });
    }
  } catch (err) { console.warn("Angel's Emporium | word of the trade:", err); }

  // And what the settlement will remember about it.
  //
  // Split across the lines here, unlike the ledger above, and for a different
  // reason than the ledger has for not splitting. The ledger is a record a GM
  // reads back and checks, so an invented per-item figure would be a number
  // nobody could verify. A market remembers a WEIGHT per item type, and
  // lumping a mixed cart onto whichever line happened to come first would say
  // the town is awash with armour because a breastplate led the list. The
  // split is by each line's own list value, which is checkable in the sense
  // that matters: it is proportional to what the goods are worth.
  if (typeof gbRememberTrade === "function") {
    const valued = goods.map(line => {
      const qty = Number(line.quantity) || 1;
      const each = Number(foundry.utils.getProperty(line.item, "system.price.value")) || 0;
      return { type: line.item?.type, weight: Math.max(0, each * qty) };
    });
    const total = valued.reduce((sum, v) => sum + v.weight, 0);

    // Priced at nothing, all of them, so weight by count instead of dividing
    // by zero and remembering NaN for ever.
    const lines = total > 0
      ? valued.map(v => ({ type: v.type, gp: (bought ? -cost : cost) * (v.weight / total) }))
      : valued.map(v => ({ type: v.type, gp: (bought ? -cost : cost) / valued.length }));

    await gbRememberTrade(shop, lines);
  }
}

/* ---------- Undo a trade (0.180.0) ---------- */

/**
 * Where one line's goods were put, for its receipt: the one item of that name on the actor that received them. Two of
 * the same name and it is not ours to guess which, so the receipt says so and Undo will not move either.
 * @param {Actor} dest
 * @param {object} line   a buyerReceive entry
 * @param {{bought: boolean, shop: Actor}} trade
 * @returns {{uuid: string, name: string, qty: number, infinite?: boolean, service?: boolean}}
 */
function gbTradeGoods(dest, line, { bought, shop }) {
  const name = String(line?.item?.name ?? line?.name ?? "");
  const qty = Number(line?.quantity) || 1;
  const ip = (path) => foundry.utils.getProperty(line?.item ?? {}, `flags.${GB_IP}.item.${path}`);
  // A service is never handed over (Item Piles keeps it on the shelf): nothing to put back.
  if (ip("isService")) return { uuid: "", name, qty, service: true };
  // Bought from a shelf that never runs out: the shop lost nothing, so an undo only takes it off the buyer.
  const own = ip("infiniteQuantity") ?? "default";
  const infinite = bought && (own === "yes" || (own === "default" && !!foundry.utils.getProperty(shop, `flags.${GB_IP}.data.infiniteQuantity`)));
  const found = (dest?.items?.filter?.(i => i.name === name) ?? []);
  return { uuid: found.length === 1 ? found[0].uuid : "", name, qty, ...(infinite ? { infinite: true } : {}) };
}

/**
 * A counter sale's receipt, read as the ledger line is written: the goods on the shop's shelf, the purse's day.
 * Only for a counter sale (no receipt handed in), and only when the purse was charged today by at least this much.
 * @param {object} fields  as gbRecordEvent was given them
 * @returns {object|null}
 */
function gbCounterReceipt(fields) {
  const shop = fields?.shopUuid ? fromUuidSync(fields.shopUuid) : null;
  if (!shop || !gbShopData(shop)) return null;
  const purse = gbShopData(shop)?.purse ?? null;
  const gp = Math.abs(Number(fields.gp) || 0);
  const charged = purse && Number.isFinite(Number(purse.day)) && (Number(purse.spent) || 0) + 0.005 >= gp;
  const name = String(fields.itemName ?? "");
  const found = shop.items?.filter?.(i => i.name === name) ?? [];
  return {
    trade: foundry.utils.randomID(), via: "counter", lead: true,
    goods: { uuid: found.length === 1 ? found[0].uuid : "", name, qty: Number(fields.qty) || 1 },
    ...(charged ? { purseDay: Number(purse.day) } : {})
  };
}

/** Write onto a trade's lead line (its word, its undoing). */
async function gbPatchTradeLead(trade, change) {
  return gbOneAtATime("ledger", async () => {
    const list = gbAllJournal();
    let hit = false;
    const next = list.map(e => {
      if (e?.undo?.trade !== trade || !e.undo.lead) return e;
      hit = true;
      return { ...e, undo: { ...e.undo, ...change } };
    });
    if (hit) await gbSaveJournal(next);
    return hit;
  });
}

/**
 * Where an item stands for an undo: still on the actor the trade put it on, in at least the number it put there.
 * present / moved / short / untracked / unknown; never a guess.
 * @param {object} goods  the receipt's goods
 * @param {string} destUuid
 */
async function gbTradeUndoGoods(goods, destUuid) {
  if (goods?.service) return { name: goods.name, qty: goods.qty, state: "present", service: true };
  if (!goods?.uuid) return { name: goods?.name ?? "", qty: goods?.qty ?? 1, state: "untracked" };
  const state = await gbUuidState(goods.uuid);
  if (state !== "present") return { name: goods.name, qty: goods.qty, state: state === "unknown" ? "unknown" : "moved" };
  let item = null;
  try { item = await fromUuid(goods.uuid); } catch { return { name: goods.name, qty: goods.qty, state: "unknown" }; }
  if (!item || item.parent?.uuid !== destUuid) return { name: goods.name, qty: goods.qty, state: "moved" };
  const have = Number(foundry.utils.getProperty(item, "system.quantity") ?? 1);
  if (!(have >= goods.qty)) return { name: goods.name, qty: goods.qty, have: Number.isFinite(have) ? have : 0, state: "short", item };
  return { name: goods.name, qty: goods.qty, have, state: "present", item };
}

/**
 * A ledger line as HTML: the sentence's own markup kept, the names in it escaped. A hero, a shop or an item can be
 * named anything, and the line goes into the ledger window and the Undo question as markup (grade 2026-12-12).
 * @param {object} entry
 * @returns {string}
 */
function gbJournalLineHtml(entry) {
  const { key, data } = gbJournalLine(entry);
  const safe = { ...data };
  for (const k of ["actor", "shop", "item"]) safe[k] = gbEscapeHtml(data[k]);
  return gbT(key, safe);
}

/**
 * Everything an undo would do, looked up now: the lines, the two actors, the goods, who pays back and whether they
 * can, the word, the want it met. Nothing is changed.
 * @param {string} trade
 */
async function gbTradeUndoLook(trade) {
  const lines = gbJournalTradeLines(gbAllJournal(), trade);
  const lead = lines.find(e => e.undo?.lead) ?? lines[0] ?? null;
  if (!lead) return null;
  const bought = lead.kind === "buy";
  const shopState = await gbUuidState(lead.shopUuid);
  const actorState = await gbUuidState(lead.actorUuid);
  const shop = shopState === "present" ? await fromUuid(lead.shopUuid) : null;
  const actor = actorState === "present" ? await fromUuid(lead.actorUuid) : null;
  const dest = bought ? lead.actorUuid : lead.shopUuid;
  const goods = [];
  for (const e of lines) goods.push({ ...(await gbTradeUndoGoods(e.undo.goods, dest)), receipt: e.undo.goods });

  const gp = Math.abs(Number(lead.gp) || 0);
  const via = lead.undo.via;
  // Who gives the money back, and where it goes: a buy's price leaves the till; a sale's comes off the seller, back
  // to the till only if the till paid it (Item Piles' Sell tab, unless the shop's coin never runs out).
  const payer = bought ? "shop" : "party";
  const toTill = !bought && via === "piles" && lead.undo.tillMoved !== false;
  let enough = null;
  try {
    const from = bought ? shop : actor;
    enough = from ? gbTakeCoins(gbPurseOf(from), gp) !== null : null;
  } catch { enough = null; }

  // The daily purse a counter sale charged: given back only on the day it was charged.
  const purse = shop ? gbShopData(shop)?.purse ?? null : null;
  const purseBack = !bought && via === "counter" && Number.isFinite(lead.undo.purseDay) && purse && Number(purse.day) === lead.undo.purseDay
    ? Math.min(gp, Number(purse.spent) || 0) : 0;

  // The word it made: kept with the trade, or the one deed that fits.
  let deedId = null, deedMany = false;
  const deeds = typeof gbAllDeeds === "function" ? gbAllDeeds() : [];
  if (lead.undo.wordId) deedId = deeds.some(d => d?.id === lead.undo.wordId) ? lead.undo.wordId : null;
  else {
    const found = gbTradeUndoDeed(deeds, { actorUuid: lead.actorUuid, shopUuid: lead.shopUuid, bought, gp, worldTime: lead.worldTime });
    deedId = found.id; deedMany = found.many;
  }

  // The want a sale met, and the standing it bought.
  const wants = [];
  let wantsMany = false;
  if (!bought && shop) {
    let list = foundry.utils.getProperty(shop, `flags.${GB_ID}.shop.wants`) ?? [];
    for (const e of lines) {
      const hit = gbTradeUndoWant(list, { actorUuid: lead.actorUuid, itemName: e.itemName, at: e.at });
      if (hit.many) wantsMany = true;
      if (hit.index < 0) continue;
      wants.push({ index: hit.index, want: list[hit.index] });
      list = list.map((w, i) => (i === hit.index ? { ...w, metBy: "" } : w));
    }
  }

  let stash = false;
  try { stash = !!actor && typeof gbIsPartyStash === "function" && gbIsPartyStash(actor); } catch { stash = false; }
  const verdict = gbTradeUndoVerdict({ undone: lines.some(e => e.undone), shop: shopState, actor: actorState, stash, goods,
    money: { gp, payer, enough } });
  return { trade, lines, lead, bought, via, shop, actor, goods, gp, payer, toTill, purseBack, deedId, deedMany, wants, wantsMany, verdict };
}

/** What Undo will do, as list items for the question. */
function gbTradeUndoSteps(look) {
  const e = gbEscapeHtml;
  const shop = look.lead.shopName, actor = look.lead.actorName;
  const steps = [];
  for (const g of look.goods) {
    if (g.service) continue;
    const item = g.qty > 1 ? `${g.qty} × ${g.name}` : g.name;
    steps.push(look.bought
      ? gbT(g.receipt?.infinite ? "Journal.Undo.Step.TakeBack" : "Journal.Undo.Step.GoodsBack", { item, from: actor, to: shop })
      : gbT("Journal.Undo.Step.GoodsBack", { item, from: shop, to: actor }));
  }
  if (look.gp > 0) {
    const gp = gbMoneyText(look.gp);
    steps.push(look.bought ? gbT("Journal.Undo.Step.CoinsFromTill", { gp, shop, actor })
      : look.toTill ? gbT("Journal.Undo.Step.CoinsToTill", { gp, shop, actor })
      : gbT("Journal.Undo.Step.CoinsBack", { gp, actor }));
  }
  if (look.purseBack > 0) steps.push(gbT("Journal.Undo.Step.Purse", { gp: gbMoneyText(look.purseBack), shop }));
  if (look.deedId) steps.push(gbT("Journal.Undo.Step.Word"));
  else if (look.deedMany) steps.push(gbT("Journal.Undo.Step.WordStays"));
  for (const w of look.wants) {
    const by = Number(w.want?.metRep) || 0;
    steps.push(by ? gbT("Journal.Undo.Step.WantStanding", { want: w.want?.name ?? "", shop, by }) : gbT("Journal.Undo.Step.Want", { want: w.want?.name ?? "", shop }));
  }
  if (look.wantsMany) steps.push(gbT("Journal.Undo.Step.WantStays"));
  return `<ul class="gb-undo-steps">${steps.map(s => `<li>${e(s)}</li>`).join("")}</ul>`;
}

/**
 * Undo a trade from the market ledger, GM only, once: the goods back where they came from, the money back to whoever
 * paid it, the daily purse, the word it made and the want it met with the standing that bought. Asked first, and
 * looked up again after the answer, inside the ledger's queue, so nothing has moved meanwhile.
 * @param {string} trade
 * @returns {Promise<boolean>} whether it was undone
 */
async function gbUndoTrade(trade) {
  if (!game.user?.isGM || !trade) return false;
  const first = await gbTradeUndoLook(trade);
  if (!first) { gbWarn("Journal.Undo.No.Gone"); return false; }
  if (!first.verdict.ok) { gbWarn(first.verdict.key, first.verdict.data); return false; }

  const yes = await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.Journal.Undo.Title", icon: "fas fa-rotate-left" },
    content: `<p>${gbT("Journal.Undo.Ask", { line: gbJournalLineHtml(first.lead) })}</p>${gbTradeUndoSteps(first)}<p class="hint">${gbEscapeHtml(gbT("Journal.Undo.Once"))}</p>`,
    rejectClose: false
  });
  if (!yes) return false;

  return gbOneAtATime("ledger", async () => {
    const look = await gbTradeUndoLook(trade);
    if (!look) { gbWarn("Journal.Undo.No.Gone"); return false; }
    if (!look.verdict.ok) { gbWarn(look.verdict.key, look.verdict.data); return false; }
    const { shop, actor } = look;

    // Marked first, so a second press anywhere finds it done.
    const mark = (undone) => gbSaveJournal(gbAllJournal().map(e => {
      if (e?.undo?.trade !== trade) return e;
      const { undone: _was, ...rest } = e;
      return undone ? { ...rest, undone } : rest;
    }));
    await mark({ at: Date.now(), by: game.user.id });

    // The goods, all or nothing (grade 2026-12-12): each line that moves keeps how to put it back, and if any line
    // will not move, the ones that did go back where they were and no coin changes hands. A refund for goods that
    // stayed out was the old bug: the buyer kept the stuck item and all the money.
    const done = [];
    const stuck = [];
    const refused = (r) => r === false || r == null || (Array.isArray(r) && !r.length);
    for (const g of look.goods) {
      if (g.service) continue;
      try {
        if (look.bought && g.receipt?.infinite) {
          // Off the buyer only: the shelf never lost it.
          const was = Number(g.item.system?.quantity) || 0;
          if (was > g.qty) {
            if (refused(await g.item.update({ "system.quantity": was - g.qty }))) { stuck.push(g.name); continue; }
            done.push({ g, back: () => g.item.update({ "system.quantity": was }) });
          } else {
            const data = g.item.toObject?.() ?? null;
            if (refused(await g.item.delete())) { stuck.push(g.name); continue; }
            done.push({ g, back: () => (data ? actor.createEmbeddedDocuments("Item", [data], { keepId: true }) : false) });
          }
        } else {
          const [from, to] = look.bought ? [actor, shop] : [shop, actor];
          const result = await game.itempiles.API.transferItems(from, to, [{ _id: g.item.id, quantity: g.qty }], { interactionId: GB_ID });
          if (refused(result)) { stuck.push(g.name); continue; }
          done.push({ g, back: () => {
            const landed = gbFindTransferred(to, result, g.name);
            return landed ? game.itempiles.API.transferItems(to, from, [{ _id: landed.id, quantity: g.qty }], { interactionId: GB_ID }) : false;
          } });
        }
      } catch (err) {
        console.error(`Angel's Emporium | putting ${g.name} back failed:`, err);
        stuck.push(g.name);
      }
    }
    if (stuck.length) {
      // Put back what already moved, newest first, so the trade stands as it did.
      const lost = [];
      for (const d of done.reverse()) {
        try { if (refused(await d.back())) lost.push(d.g.name); } catch (err) {
          console.error(`Angel's Emporium | returning ${d.g.name} after a stopped undo failed:`, err);
          lost.push(d.g.name);
        }
      }
      await mark(null);
      if (lost.length) gbWarn("Journal.Undo.No.Stranded", { item: stuck.join(", "), moved: lost.join(", ") }, { permanent: true });
      else gbWarn("Journal.Undo.No.NotMoved", { item: stuck.join(", ") });
      return false;
    }

    // The money, then the bookkeeping: no one step failing may stop the rest, and the GM hears which did.
    // Each step carries its plain name for the GM: what failed is said in words, not code names.
    const failed = [];
    const parts = { coins: "Journal.Undo.Part.coins", purse: "Journal.Undo.Part.purse", word: "Journal.Undo.Part.word", want: "Journal.Undo.Part.want" };
    const step = async (what, run, said = gbT(parts[what], { gp: gbMoneyText(look.gp) })) => {
      try { await run(); } catch (err) { console.error(`Angel's Emporium | undoing a trade, ${what} failed:`, err); if (!failed.includes(said)) failed.push(said); }
    };
    if (look.gp > 0) {
      await step("coins", async () => {
        if (look.bought) {
          if (!(await gbPayFromTill(shop, actor, look.gp))) throw new Error("the till could not cover it");
        } else {
          const after = gbTakeCoins(gbPurseOf(actor), look.gp);
          if (!after) throw new Error("the seller could not cover it");
          await actor.update(gbPurseWrite(after));
          if (look.toTill) await gbAddCoins(shop, gbNormaliseCoins({ gp: look.gp }));
        }
      });
    }
    if (look.purseBack > 0) {
      await step("purse", async () => {
        const purse = gbShopData(shop)?.purse ?? {};
        const spent = Math.max(0, Math.round(((Number(purse.spent) || 0) - look.purseBack) * 100) / 100);
        await shop.update({ [`flags.${GB_ID}.shop.purse`]: { day: Number(purse.day), spent } });
      });
    }
    if (look.deedId) {
      await step("word", async () => {
        await gbOneAtATime("word-deeds", () => gbSaveDeeds(gbAllDeeds().filter(d => d?.id !== look.deedId)));
        if (typeof gbWordChanged === "function") gbWordChanged();
      });
    }
    for (const w of look.wants) {
      await step("want", async () => {
        const list = foundry.utils.getProperty(shop, `flags.${GB_ID}.shop.wants`) ?? [];
        const open = list.map((x, i) => (i === w.index ? (({ met: _m, metBy: _b, metItem: _i, metAt: _a, metRep: _r, metCard: _c, ...rest }) => rest)(x) : x));
        await gbSetShopWants(shop, open);
        const by = Number(w.want?.metRep) || 0;
        if (by) await gbAdjustReputation(shop, actor, -by);
        const card = w.want?.metCard ? game.messages?.get?.(w.want.metCard) : null;
        if (card) {
          // A premium already paid comes back to the till with the rest; one not yet paid can no longer be.
          if (card.getFlag(GB_ID, "paid")) {
            const bonus = Number(card.getFlag(GB_ID, "bonus")) || 0;
            if (bonus > 0) {
              const after = gbTakeCoins(gbPurseOf(actor), bonus);
              if (!after) throw new Error("the premium could not be taken back");
              await actor.update(gbPurseWrite(after));
              await gbAddCoins(shop, gbNormaliseCoins({ gp: bonus }));
            }
          }
          await card.setFlag(GB_ID, "undone", true);
        }
      });
    }

    for (const app of foundry.applications.instances.values()) {
      if (app instanceof GBMarketLedger) app.render(false);
    }
    const line = gbPlainText(gbT(gbJournalLine(look.lead)));
    if (failed.length) gbWarn("Journal.Undo.Partly", { line, parts: gbListWords(failed) }, { permanent: true });
    else gbInfo("Journal.Undo.Done", { line });
    return true;
  });
}

/**
 * Whether an actor is a merchant this module made.
 *
 * Deliberately ours rather than any Item Piles merchant: a GM with their own
 * unrelated piles should not find them in this window.
 *
 * @param {Actor} actor
 * @returns {boolean}
 */
function gbIsOurShop(actor) {
  return !!foundry.utils.getProperty(actor, `flags.${GB_ID}.shop`);
}

/** The trade hook, registered once. */
function gbRegisterJournalHooks() {
  Hooks.on(`${GB_IP}-tradeItems`, (seller, buyer, results) => {
    gbJournalTrade(seller, buyer, results)
      .catch(err => console.error("Angel's Emporium | the market ledger could not record a trade:", err));
  });
}

/**
 * The GM's window: totals, then the lines, gathered by shop or in order.
 */
class GBMarketLedger extends GBJournalHbs(GBJournalAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-market-ledger",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.Market", icon: "fas fa-receipt", resizable: true },
    position: { width: 720, height: 620 },
    classes: ["grand-bazaar", "gb-dialog", "gb-ledger"],
    actions: {
      clear: GBMarketLedger.#onClear,
      undo: GBMarketLedger.#onUndo,
      group: GBMarketLedger.#onGroup,
      reveal: GBMarketLedger.#onReveal
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/journal.hbs" } };

  /** As tall as what is in it (0.150.0): it opened far taller. */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFitToContent(this);
  }

  /** "shop" or "time". Not persisted: it is a way of looking, not a setting. */
  grouped = false;

  async _prepareContext() {
    const list = gbAllJournal();
    const totals = gbJournalTotals(list);

    const dress = (e) => ({
      ...e,
      line: gbJournalLineHtml(e),
      // Signed for the template's benefit, so a sale and a purchase can be
      // told apart at a glance without the template doing arithmetic.
      day: typeof gbWorldDay === "function" ? gbWorldDay(e.worldTime) : "",
      paid: e.gp < 0,
      earned: e.gp > 0,
      money: Math.abs(e.gp),
      // 0.180.0: Undo on a trade's lead line, and an undone line struck through.
      canUndo: gbJournalCanUndo(e),
      trade: e.undo?.trade ?? "",
      undone: !!e.undone
    });

    return {
      any: list.length,
      grouped: this.grouped,
      totals,
      kinds: Object.entries(totals.counts)
        .map(([kind, count]) => ({ kind, count, label: gbT(gbJournalKindKey(kind)) }))
        .sort((a, b) => b.count - a.count),
      rows: this.grouped ? [] : gbJournalNewestFirst(list).map(dress),
      shops: this.grouped
        ? gbJournalByShop(list).map(g => ({ ...g, entries: g.entries.map(dress) }))
        : []
    };
  }

  /** Clearing is what starts a new session, so it asks first. */
  static async #onClear() {
    const total = gbAllJournal().length;
    if (!total) return;

    const yes = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Window.Market", icon: "fas fa-receipt" },
      content: `<p>${gbCount("Journal.ClearConfirm", total)}</p>`,
      rejectClose: false
    });
    if (!yes) return;

    await gbSaveJournal([]);
    this.render();
  }

  /** Undo a trade (0.180.0): asked first, once. */
  static async #onUndo(event, target) {
    const trade = target?.dataset?.trade;
    if (!trade) return;
    target.disabled = true;
    try { await gbUndoTrade(trade); }
    catch (err) { console.error("Angel's Emporium | undoing a trade failed:", err); }
    finally { if (target.isConnected) target.disabled = false; }
    this.render();
  }

  static #onGroup() {
    this.grouped = !this.grouped;
    this.render();
  }

  /** Open the shop or the character a line names, if either is still here. */
  static async #onReveal(event, target) {
    const uuid = target?.dataset?.uuid;
    if (!uuid) return;
    const doc = await fromUuid(uuid);
    if (!doc) {
      gbWarn("Journal.Gone");
      return;
    }
    doc.sheet?.render(true);
  }
}

Object.assign(globalThis, { GBMarketLedger });

(globalThis.GB_RAN ??= new Set()).add("scripts/journal-ui.js");
