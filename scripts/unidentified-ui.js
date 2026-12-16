/**
 * grand-bazaar | unidentified-ui.js
 *
 * Making a loot pile's magic unidentified in a running world: after the Bazaar
 * fills a loot pile, a vault or a container, adds to one, or turns a body into
 * one, and from a pile's sheet. What is hidden, and the words it gets, are
 * decided in unidentified.js.
 *
 * Identifying is left alone: the Identify spell, the GM and dnd5e's own
 * Identify do it as they always did, and the Appraiser prices an item then.
 */

/** Whether an Item Piles pile is a shop. A shopkeeper knows what they sell. */
function gbIsMerchantPile(actor) {
  return foundry.utils.getProperty(actor ?? {}, "flags.item-piles.data.type") === "merchant";
}

/** The ids of an actor's items not among those it had before (a Set taken just before adding). */
function gbArrivedSince(actor, before) {
  return new Set([...(actor?.items ?? [])].map(i => i.id).filter(id => !before?.has?.(id)));
}

/**
 * Make a pile's magic unidentified, in one batch: every item gbVeilUpdate
 * would hide, or only those just arrived (only), so what the party stored or
 * already learned is never hidden again. Automatically only with the setting
 * on, never on an actor a player owns (a companion's body, a party's own
 * pile), and on the GM's client that writes for the world, or on any GM's for
 * loot that GM is making (anyGM). A GM's own press (deliberate) whatever the
 * setting. Never a shop.
 *
 * @param {Actor} actor
 * @param {{deliberate?: boolean, anyGM?: boolean, only?: Set<string>|null}} [opts]
 * @returns {Promise<number>} how many items were made unidentified
 */
async function gbVeilPile(actor, { deliberate = false, anyGM = false, only = null } = {}) {
  if (!actor || gbIsMerchantPile(actor)) return 0;
  if (deliberate) {
    if (!game.user?.isGM) return 0;
  } else if (actor.hasPlayerOwner || !gbSetting("lootUnidentified", false) || !(anyGM ? !!game.user?.isGM : gbResponsibleGM())) {
    return 0;
  }
  const norse = gbActivePack()?.id === "norse";
  const updates = [];
  for (const item of actor.items ?? []) {
    if (only && !only.has(item.id)) continue;
    const update = gbVeilUpdate(item, { norse });
    if (update) updates.push({ _id: item.id, ...update });
  }
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
  return updates.length;
}

/**
 * On a pile's sheet (never a shop's), for a GM: Make its magic unidentified,
 * for a pile made by hand. Works whether the setting is on or not.
 */
function gbRegisterUnidentifiedLoot() {
  gbAddSheetActions(({ kind, doc }) => {
    if (!["pile", "actor"].includes(kind) || !doc || !game.user?.isGM) return [];
    if (!game.itempiles?.API?.isValidItemPile?.(doc) || gbIsMerchantPile(doc)) return [];
    return [{ key: "unidentify", label: "GRAND-BAZAAR.Unid.Action", icon: "fas fa-eye-slash", group: "fill",
      hint: "GRAND-BAZAAR.Unid.Hint",
      onClick: async () => {
        const count = await gbVeilPile(doc, { deliberate: true });
        if (count) gbInfoCount("Unid.Done", count);
        else gbInfo("Unid.None");
      } }];
  });
}

(globalThis.GB_RAN ??= new Set()).add("scripts/unidentified-ui.js");
