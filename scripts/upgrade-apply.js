/**
 * grand-bazaar | upgrade-apply.js
 *
 * The only place this module writes to a player's own gear.
 *
 * Two rules govern everything here. A snapshot is taken before anything is
 * written, so every upgrade can be undone by a GM who applied it to the wrong
 * sword. And a modification updates the item in place rather than replacing it,
 * because deleting and recreating would break any effect, macro or module
 * holding a reference to that item.
 *
 * Two non-obvious fields. An enhancement must add the "mgc" property as well as
 * the bonus, because dnd5e gates the bonus behind magicAvailable, which requires
 * it: measured in the rig at 5.2.5, magicalBonus 1 without the property rolls
 * +0 for 1d8; with it, +1 for 1d8 + 1. And the bonus itself lives in a different
 * place on armour than on a weapon, so gbBonusPath decides the key rather than
 * this file assuming one. Measured the same way: system.magicalBonus 2 on a suit
 * of plate left AC at 18, system.armor.magicalBonus 2 moved it to 20.
 */

/**
 * The name to put back, which is not always the name standing here.
 *
 * While a job is in flight the item wears the workshop marker, so at snapshot
 * time it is called "Spear (at the forge)". Restoring that is faithful to the
 * snapshot and wrong for the player: the marker is cleared the moment the
 * upgrade lands, so an undo would hand back an item still wearing it with
 * nothing left to take it off. Found live, undoing a finished commission.
 *
 * @param {object} item
 * @param {object} [record]  the commission, which remembers the real name
 * @returns {string}
 */
function gbSnapshotName(item, record = null) {
  const name = item?.name ?? "";
  const marked = foundry.utils.getProperty(item, `flags.${GB_ID}.commission.markedName`);
  return marked && name === marked && record?.itemName ? record.itemName : name;
}

/**
 * The fields an upgrade is about to change, as they stand now.
 *
 * An enhancement records the handful it touches. A modification records the
 * whole system block, because the item is becoming a different thing and
 * nothing less would put it back.
 *
 * @param {object} item
 * @param {"enhance"|"modify"} kind
 * @param {object} [record]  the commission this snapshot belongs to, if any
 * @returns {object}
 */
function gbUpgradeSnapshot(item, kind, record = null) {
  if (kind === "modify") {
    return {
      name: gbSnapshotName(item, record),
      img: item?.img ?? "",
      // Cloned rather than referenced: this is stored in a flag and must not
      // track later edits to the live item.
      system: foundry.utils.deepClone(item?.system ?? {}),
      // Effects are their own documents. An update never touches them, so
      // without this the undo would leave the graft's effects behind on a
      // sword that is a plain longsword again.
      effects: (item?.effects ?? []).map(e => e.toObject()),
      // Automation lives here under MIDI, DAE and Chris's Premades, and the
      // graft replaces it wholesale. Without this the undo gives back a
      // Greatsword that no longer knows how to be used.
      flags: foundry.utils.deepClone(item?.flags ?? {})
    };
  }

  return {
    // The module renames the item and writes a line into its description, so
    // both have to come back. Without this an undone sword stays called
    // "Longsword +2" while carrying no bonus at all.
    name: gbSnapshotName(item, record),
    "system.description.value": String(item?.system?.description?.value ?? ""),
    // Keyed the way the write is keyed, or the undo puts the old number back
    // somewhere dnd5e never looks.
    [gbBonusPath(item) || "system.magicalBonus"]: gbCurrentBonus(item),
    // Captured because the write adds "mgc". Without this, undoing an upgrade
    // leaves a mundane sword still counting as a magic weapon.
    "system.properties": Array.from(item?.system?.properties ?? []),
    "system.rarity": String(item?.system?.rarity ?? ""),
    "system.price.value": Number(item?.system?.price?.value) || 0,
    "system.price.denomination": String(item?.system?.price?.denomination ?? "gp")
  };
}

/**
 * The update payload for a rung of the ladder.
 *
 * Deliberately narrow. The item's description, its attunement, its own flags
 * and whatever another module has done to it are not ours to rewrite.
 *
 * @param {object} item
 * @param {{bonus: number, rarity: string}} target
 * @param {number} priceGp
 * @returns {object}
 */
function gbEnhancementUpdate(item, target, priceGp, work = null) {
  // "mgc" is not optional. dnd5e gates the bonus behind magicAvailable, which
  // requires the property, so writing magicalBonus alone sets a number that
  // changes no roll while looking right on the sheet.
  const properties = [...new Set([...Array.from(item?.system?.properties ?? []), "mgc"])];
  const bonus = Number(target?.bonus) || 0;

  return {
    // The item says what it is. Before this, a Longsword upgraded twice was
    // still called "Longsword" with a plain longsword's text, and the only
    // sign anything had happened was a rarity field the player had to notice.
    name: gbUpgradedName(item?.name, bonus),
    // Always written, never conditional. The snapshot records it either way, and
    // the two must agree key for key or the undo cannot put it back. With no
    // shop to name, this still strips a stale note rather than leaving one.
    "system.description.value": work
      ? gbUpgradeNote(item?.system?.description?.value, { ...work, bonus })
      : gbStripUpgradeNote(item?.system?.description?.value),
    [gbBonusPath(item) || "system.magicalBonus"]: bonus,
    "system.properties": properties,
    "system.rarity": String(target?.rarity ?? ""),
    "system.price.value": Number(priceGp) || 0,
    "system.price.denomination": "gp"
  };
}

/**
 * An activities payload that replaces what is there rather than merging into it.
 *
 * Activities are keyed by id, so a plain update leaves the old ones in place:
 * the first live graft turned a Longsword into a Flame Tongue that still
 * carried the longsword's own Attack activity beside the new ones.
 *
 * @param {object} item
 * @param {object} [activities]  the incoming collection, keyed by id
 * @returns {object}
 */
function gbActivityReplacement(item, activities) {
  const incoming = activities ?? {};
  const payload = {};
  for (const activity of item?.system?.activities ?? []) {
    if (!(activity.id in incoming)) payload[`-=${activity.id}`] = null;
  }
  return { ...payload, ...incoming };
}

/**
 * Put an item's effects exactly where a snapshot or a source says they are.
 *
 * @param {Item} item
 * @param {object[]} effects  effect source data
 * @returns {Promise<void>}
 */
async function gbSetItemEffects(item, effects) {
  const existing = item.effects.map(e => e.id);
  if (existing.length) await item.deleteEmbeddedDocuments("ActiveEffect", existing);
  if (effects?.length) {
    // keepId so anything pointing at the compendium's effect still resolves.
    await item.createEmbeddedDocuments("ActiveEffect", effects, { keepId: true });
  }
}

/**
 * Replace an item's automation flags with another item's, in two passes.
 *
 * A graft turns one item into another, and in a world running MIDI QOL, DAE or
 * Chris's Premades the automation lives in flags rather than in `system`.
 * Copying name, system and effects alone produced an item that looked right on
 * the sheet and did nothing when used: measured live, a plain Greatsword
 * grafted into CPR's Dancing Greatsword came out with two midi-qol keys
 * instead of thirteen and no `chris-premades` block at all.
 *
 * The other direction was worse. The base item's flags stayed put, so grafting
 * onto an automated item left it pointing at the PREVIOUS item's macro: not
 * missing automation but the wrong automation firing.
 *
 * Two passes, because `update` MERGES a flag object rather than replacing it.
 * Writing a two-key midi-qol block over a thirteen-key one leaves all thirteen,
 * with the new values laid on top. Measured on an undo: the reverted Greatsword
 * kept the Dancing Greatsword's entire MIDI configuration. So every namespace
 * is deleted first and the new ones written second.
 *
 * The module's own flag is never touched: it carries the undo snapshot.
 *
 * @param {Item} item
 * @param {object} [sourceFlags]  the flags of the item it is becoming
 * @returns {Promise<void>}
 */
async function gbReplaceItemFlags(item, sourceFlags) {
  const clear = gbFlagClearPayload(item);
  if (Object.keys(clear).length) await item.update(clear);

  const set = gbFlagSetPayload(sourceFlags);
  if (Object.keys(set).length) await item.update(set);
}

/**
 * Deletions for every automation namespace the item currently carries.
 * @param {object} item
 * @returns {object}
 */
function gbFlagClearPayload(item) {
  const payload = {};
  for (const namespace of Object.keys(item?.flags ?? {})) {
    // Ours holds the undo snapshot. dnd5e's is the system's own bookkeeping,
    // rewritten on every update, and deleting it only starts a fight we lose.
    if (namespace === GB_ID || namespace === "dnd5e") continue;
    payload[`flags.-=${namespace}`] = null;
  }
  return payload;
}

/**
 * Writes for the namespaces the item is taking on.
 * @param {object} [sourceFlags]
 * @returns {object}
 */
function gbFlagSetPayload(sourceFlags) {
  const payload = {};
  for (const [namespace, value] of Object.entries(sourceFlags ?? {})) {
    if (namespace === GB_ID || namespace === "dnd5e") continue;
    payload[`flags.${namespace}`] = value;
  }
  return payload;
}

/**
 * The item a commission is turning something into, as data.
 *
 * Two kinds of target reach this. Most are ordinary compendium items and are
 * loaded. The rest are made of one of the campaign's own materials, and those
 * have a synthetic uuid that fromUuid cannot resolve: measured live, an
 * "Ironwood Longsword" commission was offered, accepted, paid for, waited on,
 * and then failed with "that item is no longer in your compendiums", which it
 * never was.
 *
 * They are offered correctly -- having a sword remade in ironwood is a natural
 * job for a smith -- so this builds them rather than hiding them.
 *
 * @param {string} uuid
 * @returns {Promise<object|null>} item data, or null when it cannot be had
 */
async function gbUpgradeSourceData(uuid) {
  if (typeof gbIsMaterialVariant === "function" && gbIsMaterialVariant(uuid)) {
    return await gbBuildMaterialVariant(uuid);
  }

  const doc = await fromUuid(uuid);
  return doc ? doc.toObject() : null;
}

/**
 * Apply a finished commission to the item.
 *
 * @param {Item} item
 * @param {object} record
 * @returns {Promise<boolean>}
 */
async function gbApplyUpgrade(item, record) {
  if (!item || !record) return false;

  const snapshot = gbUpgradeSnapshot(item, record.kind, record);

  try {
    if (record.kind === "modify") {
      const data = await gbUpgradeSourceData(record.target?.uuid);
      if (!data) {
        gbError("Upgrade.TargetGone", { item: record.itemName, target: record.target?.name ?? "the commissioned item" });
        return false;
      }

      // The bonus carries across: a +2 Longsword becomes a +2 Flame Tongue, not
      // a Flame Tongue with two upgrades thrown away. Read and written through
      // the path the item's own kind uses, so armour keeps its rung too.
      const becoming = { type: data.type ?? item.type, system: data.system };
      const path = gbBonusPath(becoming) || gbBonusPath(item);
      const carried = Math.max(gbCurrentBonus(item), gbCurrentBonus(becoming));

      // The source's system block carries the source's own price, which for a
      // material variant is the price of the plain base it was built from: an
      // Ironwood Spear quoted at 101 gp came back worth the spear's 1 gp.
      const priceGp = gbCommissionedPrice({
        quotedGp: record.target?.priceGp,
        sourceGp: data.system?.price?.value,
        rarity: data.system?.rarity ?? item.system?.rarity
      });

      await item.update({
        // A Flame Tongue grafted onto a +2 Longsword keeps the rung, so the
        // name has to show it: "Flame Tongue +2", not "Flame Tongue".
        name: gbUpgradedName(data.name, carried),
        img: data.img,
        system: {
          ...data.system,
          activities: gbActivityReplacement(item, data.system?.activities),
          price: { value: priceGp, denomination: "gp" }
        },
        ...(path ? { [path]: carried } : {}),
        [`flags.${GB_ID}.preUpgrade`]: snapshot
      });

      // The automation. Without this the item is a convincing prop: right
      // name, right damage, and nothing happens when a player uses it.
      await gbReplaceItemFlags(item, data.flags);

      // The effects are the item. dnd5e's Flame Tongue is two enchant
      // activities and the effects they apply: measured in the rig, grafting
      // one without its effects produced a sword that did nothing at all.
      await gbSetItemEffects(item, data.effects);
    } else {
      await item.update({
        ...gbEnhancementUpdate(item, record.target, record.target?.priceGp ?? 0,
          { shop: record.shopName ?? "", day: record.readyLabel ?? "" }),
        [`flags.${GB_ID}.preUpgrade`]: snapshot
      });
    }
    return true;
  } catch (err) {
    console.error("Angel's Emporium | the upgrade could not be written:", err);
    gbError("Upgrade.WriteFailed", { item: record.itemName });
    return false;
  }
}

/**
 * Put an item back the way it was before its last upgrade.
 * @param {Item} item
 * @returns {Promise<boolean>}
 */
async function gbRevertUpgrade(item) {
  const snapshot = foundry.utils.getProperty(item, `flags.${GB_ID}.preUpgrade`);
  if (!snapshot) {
    gbWarn("Upgrade.NothingToUndo", { item: item?.name });
    return false;
  }

  // Effects travel separately, and the system block has to replace the graft's
  // activities rather than merge with them.
  const { effects, flags, ...fields } = snapshot;
  if (fields.system) {
    fields.system = { ...fields.system,
                      activities: gbActivityReplacement(item, fields.system.activities) };
  }

  await item.update({ ...fields, [`flags.${GB_ID}.-=preUpgrade`]: null });
  await gbReplaceItemFlags(item, flags);
  if (Array.isArray(effects)) await gbSetItemEffects(item, effects);
  gbInfo("Upgrade.Reverted", { item: item.name });
  return true;
}

(globalThis.GB_RAN ??= new Set()).add("scripts/upgrade-apply.js");
