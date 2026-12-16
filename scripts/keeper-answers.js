/**
 * grand-bazaar | keeper-answers.js
 *
 * Let the keeper answer (0.180.0, audit 2026-12-11). A player's haggle, or their haggle over a sale, for something
 * worth less than the world's keeperAnswers gold rolls at the suggested DC and skill without the GM's pop-up. The GM
 * still gets a card saying what is being rolled and at what odds, with Step in: pressed within a few seconds, the
 * usual counter opens instead and nothing has been rolled.
 *
 * Off by default (0 gold). Runs on the responsible GM's client only, where the request was judged.
 */

/** How long the card waits for Step in before the keeper answers. */
const GB_KEEPER_WAIT_MS = 6000;

/** Answers waiting on the GM's Step in, by key: the resolver of each one's wait. */
const GB_KEEPER_WAITING = new Map();

/**
 * Whether the keeper answers for something of this price. Pure but for the setting.
 * @param {number} priceGp  the list price, in gold
 */
function gbKeeperAnswers(priceGp) {
  const limit = Number(gbSetting("keeperAnswers", 0)) || 0;
  return gbKeeperAnswersUnder(priceGp, limit);
}

/** Pure: under the limit, and the limit on. A free thing is no haggle at all. */
function gbKeeperAnswersUnder(priceGp, limit) {
  const gp = Number(priceGp);
  return limit > 0 && Number.isFinite(gp) && gp > 0 && gp < limit;
}

/**
 * Tell the GM, wait a moment for Step in, and say whether the keeper answers.
 * @param {{merchant: Actor, actor: Actor, item: Item, dc: number, skill: string, kind: "haggle"|"sell", priceGp: number}} a
 * @returns {Promise<boolean>} true to roll at the suggestion, false when the GM stepped in
 */
async function gbKeeperAnswer({ merchant, actor, item, dc, skill, kind, priceGp, wait = GB_KEEPER_WAIT_MS }) {
  const key = `${kind}:${actor?.uuid}:${item?.id}:${Date.now()}`;
  const odds = gbCounterOddsText(actor, skill, dc);
  const line = gbT(kind === "sell" ? "Keeper.Answers.Sell" : "Keeper.Answers.Haggle",
    { keeper: gbShopData(merchant)?.keeper?.name || merchant.name, actor: actor.name, item: item.name, price: gbMoneyText(priceGp) });
  const stepped = new Promise((resolve) => {
    GB_KEEPER_WAITING.set(key, resolve);
    setTimeout(() => resolve(false), wait);
  });
  try {
    await ChatMessage.create({
      speaker: { alias: merchant.name },
      whisper: ChatMessage.getWhisperRecipients?.("GM")?.map((u) => u.id) ?? [],
      content: `<div class="grand-bazaar-report" data-gb-check="keeper-answers"><div class="gb-keeper-answers"><p>${gbEscapeHtml(line)}</p>`
        + `<p class="hint">${gbEscapeHtml(odds)}</p>`
        + `<button type="button" class="gb-keeper-step-in" data-gb-step-in="${gbEscapeHtml(key)}"><i class="fas fa-hand"></i> ${gbEscapeHtml(gbT("Keeper.Answers.StepIn"))}</button></div></div>`
    });
  } catch (err) {
    console.warn("Angel's Emporium | the keeper's card:", err);
  }
  const steppedIn = await stepped;
  GB_KEEPER_WAITING.delete(key);
  return !steppedIn;
}

/** The GM pressed Step in: that wait ends now, and the counter opens. */
function gbKeeperStepIn(key) {
  const resolve = GB_KEEPER_WAITING.get(key);
  if (!resolve) return false;
  GB_KEEPER_WAITING.delete(key);
  resolve(true);
  return true;
}

/** Step in works on the GM's card while the wait lasts; after it, the button says the keeper answered. */
function gbWireKeeperStepIn(message, html) {
  const button = html?.querySelector?.("[data-gb-step-in]");
  if (!button) return;
  const key = button.dataset.gbStepIn;
  if (!game.user?.isGM || !GB_KEEPER_WAITING.has(key)) {
    button.disabled = true;
    button.textContent = gbT("Keeper.Answers.Answered");
    return;
  }
  button.addEventListener("click", (event) => {
    event.preventDefault();
    if (gbKeeperStepIn(key)) {
      button.disabled = true;
      button.textContent = gbT("Keeper.Answers.SteppedIn");
    }
  });
}

globalThis.Hooks?.on?.("renderChatMessageHTML", (message, html) => {
  try { gbWireKeeperStepIn(message, html); } catch (err) { console.warn("Angel's Emporium | the keeper's card:", err); }
});

Object.assign(globalThis, { GB_KEEPER_WAITING });

(globalThis.GB_RAN ??= new Set()).add("scripts/keeper-answers.js");
