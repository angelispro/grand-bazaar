/**
 * grand-bazaar | tavern-ui.js
 *
 * Drinking it, and what the morning looks like.
 *
 * Hangs off dnd5e's own `dnd5e.postUseActivity`, whose signature was read from
 * the system bundle rather than remembered: (activity, usageConfig, results).
 * That hook is why every drink this module supplies carries a utility activity.
 * A consumable with no activity cannot be used at all, so nothing would ever
 * fire, and the module's own inert report would call it dead and be right.
 */

/** The flag a supplied drink carries, if it is one of ours. */
function gbDrinkFlag(item) {
  return foundry.utils.getProperty(item, `flags.${GB_ID}.drink`) ?? null;
}

/**
 * Everything the pure side needs to judge a drink, read off a real item.
 * @param {Item} item
 * @returns {object}
 */
function gbDrinkFacts(item) {
  return {
    name: item?.name ?? "",
    description: item?.system?.description?.value ?? "",
    priceGp: Number(item?.system?.price?.value) || null,
    flag: gbDrinkFlag(item)
  };
}

/**
 * Somebody drank something. Ask Constitution about it.
 *
 * @param {Item} item
 * @param {Actor} actor
 * @returns {Promise<void>}
 */
async function gbDrinkTaken(item, actor) {
  const facts = gbDrinkFacts(item);
  if (!gbIsDrink(facts)) return;

  const strength = gbDrinkStrength(facts);
  // Small beer is safe by design. Asking for a DC 0 save is theatre.
  if (strength.dc <= 0) return;

  const roll = await actor.rollSavingThrow({ ability: "con", target: strength.dc });
  const result = Array.isArray(roll) ? roll[0] : roll;
  const total = Number(result?.total);
  if (!Number.isFinite(total)) return;   // the player closed the dialog

  const effect = gbDrinkEffect(total - strength.dc);
  await gbApplyDrinkEffect(actor, effect);

  await ChatMessage.create({
    speaker: { alias: actor.name },
    content: `
      <div class="grand-bazaar-report">
        ${gbT(effect.key, { actor: actor.name, drink: item.name })}
        <div class="gb-report-meta">${gbT("Drink.Meta", {
          drink: item.name, tier: gbT(GB_DRINK_TIERS[strength.tier]?.label ?? "Drink.Tier.Ordinary"),
          total, dc: strength.dc
        })}</div>
      </div>`
  });
}

/**
 * Put the conditions on.
 *
 * Disadvantage on the next save is not applied, on purpose: dnd5e has no
 * condition for "your next one only", and inventing an effect that quietly
 * expires on a timer nobody can see is worse than a sentence the table reads
 * out. The card says it; the GM holds it.
 *
 * @param {Actor} actor
 * @param {object} effect
 * @returns {Promise<void>}
 */
async function gbApplyDrinkEffect(actor, effect) {
  try {
    if (effect.poisoned) await actor.toggleStatusEffect("poisoned", { active: true });
    if (effect.exhaustion) {
      const now = Number(foundry.utils.getProperty(actor, "system.attributes.exhaustion")) || 0;
      await actor.update({ "system.attributes.exhaustion": Math.min(6, now + 1) });
    }
  } catch (err) {
    console.warn("Angel's Emporium | could not apply what the drink did:", err);
  }
}

/**
 * Listen for anything being used, and notice when it was a drink.
 *
 * Signature read from dnd5e 5.2.5's own bundle:
 * Hooks.call("dnd5e.postUseActivity", activity, usageConfig, results).
 */
function gbRegisterTavernHooks() {
  Hooks.on("dnd5e.postUseActivity", (activity) => {
    const item = activity?.item;
    const actor = activity?.actor ?? item?.parent;
    if (!item || !actor) return;
    if (item.type !== "consumable") return;

    // Measured with a real second client rather than reasoned about: this hook
    // fires only on the client that ran the activity, so a five-player table
    // was never at risk of rolling five saves. The gate still earns its place
    // for the other direction, a client watching someone else's drink go past
    // and rolling for them, and it costs nothing. What it is NOT is a
    // deduplicator: the GM owns every actor, so if this hook ever did reach
    // every client, isOwner would let the GM through alongside the player.
    if (!actor.isOwner) return;

    gbDrinkTaken(item, actor).catch(err =>
      console.error("Angel's Emporium | the drink went wrong:", err));
  });
}

(globalThis.GB_RAN ??= new Set()).add("scripts/tavern-ui.js");
