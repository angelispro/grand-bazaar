/**
 * grand-bazaar | harvest-ui.js
 *
 * The button on a dead thing, and the pile it leaves behind.
 *
 * Reads the creature rather than asking the GM to describe it: dnd5e already
 * records what it was carrying, what it is, how big and how dangerous, and all
 * four of those are what decide what can be taken.
 */

const { ApplicationV2: GBHarvestAppV2, HandlebarsApplicationMixin: GBHarvestHbs } = foundry.applications.api;

/**
 * A creature, as the pure side wants it.
 * @param {Actor} actor
 * @returns {object}
 */
function gbCreatureFacts(actor) {
  // As the campaign wrote it: "Monstrosity (Yoten)", "Swarm of Tiny Beasts".
  const read = gbHarvestType(foundry.utils.getProperty(actor, "system.details.type.value"),
    foundry.utils.getProperty(actor, "system.details.type.custom"));
  return {
    name: actor?.name ?? "",
    type: read.type,
    subtype: foundry.utils.getProperty(actor, "system.details.type.subtype") ?? "",
    size: foundry.utils.getProperty(actor, "system.traits.size") ?? "med",
    // dnd5e marks a swarm here rather than in the type, so a Swarm of Rats is
    // a beast until you read this field; a campaign sometimes writes it into
    // the type instead.
    swarm: foundry.utils.getProperty(actor, "system.details.type.swarm") || read.swarm,
    cr: Number(foundry.utils.getProperty(actor, "system.details.cr")) || 0,
    // What the parts carry is read off these, not guessed at from the name.
    di: foundry.utils.getProperty(actor, "system.traits.di.value"),
    dr: foundry.utils.getProperty(actor, "system.traits.dr.value"),
    ci: foundry.utils.getProperty(actor, "system.traits.ci.value"),
    items: [...(actor?.items ?? [])],
    // Its attacks, breath and web, for the parts its statblock names.
    anatomy: gbCreatureAnatomy(actor),
    // What a rare part's item takes from it: its senses, telepathy and Strength.
    senses: Object.fromEntries(["darkvision", "blindsight", "tremorsense", "truesight"].map(k =>
      [k, Number(foundry.utils.getProperty(actor, gbSensePath(k))) || 0])),
    telepathy: Number(foundry.utils.getProperty(actor, "system.traits.languages.communication.telepathy.value")) || 0,
    str: Number(foundry.utils.getProperty(actor, "system.abilities.str.value")) || 0,
    // The damage type of the blow that dropped it (gbKilledByUpdate).
    killedBy: String(foundry.utils.getProperty(actor, "flags.grand-bazaar.killedBy") ?? ""),
    // A trophy's two tests (gbTrophyPart): legendary, or renamed by its GM.
    legendary: (Number(foundry.utils.getProperty(actor, "system.resources.legact.max")) || 0) > 0
      || (Number(foundry.utils.getProperty(actor, "system.resources.legres.max")) || 0) > 0,
    sourceName: gbSourceName(actor),
    // The actor itself (a linked token, or one harvested from the sidebar),
    // not an unlinked copy: only then is a rename a named individual.
    linked: !actor?.isToken,
    // Whether it bites, for what its stomach holds (gbStomachFind).
    bite: [...(actor?.items ?? [])].some(i => gbIsAnatomy(i) && /^bite\b/i.test(String(i?.name ?? ""))),
    // What it can do, by name: Spider Climb, Regeneration (gbFeatureParts).
    features: [...(actor?.items ?? [])].filter(i => i?.type === "feat").map(i => String(i.name))
  };
}

/**
 * Every damage type an item deals: its base damage and every activity's.
 * A Giant Spider's poison is in its bite's attack activity, not its base.
 *
 * A live document's activities are a Collection, which Object.values reads as
 * empty; a stored one is a plain object. Both are read.
 *
 * @param {Item|object} item
 * @returns {string[]}
 */
function gbItemDamageTypes(item) {
  const types = new Set();
  const add = (list) => { for (const t of list ?? []) types.add(String(t)); };
  add(item?.system?.damage?.base?.types);
  const acts = item?.system?.activities;
  const list = !acts ? [] : (typeof acts.values === "function" ? [...acts.values()] : Object.values(acts));
  for (const activity of list) for (const part of activity?.damage?.parts ?? []) add(part?.types);
  return [...types];
}

/**
 * The GM's own harvest table: the journal the "Harvest journal" setting names
 * (Bazaar Harvest by default), read into rows. Missing or unnamed, no rows.
 *
 * @returns {{rows: object[], problems: object[]}}
 */
function gbWorldHarvestTable() {
  const name = String(gbSetting("harvestJournal", "Bazaar Harvest") ?? "").trim();
  const entry = name ? game.journal?.getName?.(name) : null;
  if (!entry) return { rows: [], problems: [] };
  const text = gbJournalText(entry);
  return gbParseHarvestJournal(text, gbHarvestPartNames());
}

/** The numbers a monster's own DCs are worked out from. */
function gbCreatureNumbers(actor) {
  const mods = {};
  for (const [key, ability] of Object.entries(actor?.system?.abilities ?? {})) mods[key] = Number(ability?.mod) || 0;
  return { prof: Number(actor?.system?.attributes?.prof) || 2, conMod: mods.con ?? 0, mods };
}

/**
 * A body's anatomy, as plain data for gbAnatomyParts: its natural weapons with
 * their damage types, its breath weapon's damage type, and whether it has a
 * web to spin.
 *
 * @param {Actor} actor
 * @returns {{naturals: Array<{name: string, types: string[]}>, breath: string|null, hasBreath: boolean, web: boolean}}
 */
function gbCreatureAnatomy(actor) {
  const items = [...(actor?.items ?? [])];
  const breathItem = items.find(i => gbIsBreathWeaponName(i?.name));
  return {
    naturals: items.filter(i => gbIsAnatomy(i)).map(i => ({ name: i.name, types: gbItemDamageTypes(i) })),
    breath: breathItem ? (gbItemDamageTypes(breathItem)[0] ?? null) : null,
    hasBreath: !!breathItem,
    // The statblock's own numbers, so the venom and the gland can be used.
    venom: gbVenomFrom(items, gbCreatureNumbers(actor)),
    breathUse: breathItem ? gbBreathFrom(breathItem, gbCreatureNumbers(actor)) : null,
    web: items.some(i => /\bweb\b/i.test(i?.name ?? ""))
  };
}

/**
 * The system's own physical damage types, so a module that adds one is
 * respected rather than overridden by our copy of it. gbCreatureSignature
 * falls back to the same three when this is absent.
 * @returns {string[]}
 */
function gbPhysicalDamageTypes() {
  return Object.entries(CONFIG.DND5E?.damageTypes ?? {})
    .filter(([, v]) => v?.isPhysical).map(([k]) => k);
}

/**
 * What this body still offers: its own parts, the GM's table over them, less
 * the gear that fell off it and the parts somebody has had their one try at.
 * The window, the buttons and the commit all ask this, so none of them can
 * offer what another has already taken.
 *
 * @param {Actor} creature
 * @param {object} [facts]  its gbCreatureFacts, when the caller already has them
 * @param {{fresh?: boolean}} [opts]  fresh: as it would yield untouched, nothing yet taken or tried
 *   (a book page describes the creature, not one body of it)
 * @returns {{carried: object[], harvest: object[], anatomy: number}}
 */
function gbHarvestOffer(creature, facts = gbCreatureFacts(creature), { fresh = false } = {}) {
  const taken = gbWhatCanBeTaken(facts, {
    // Its page in a harvest book, if it has one, and this body for its loot roll.
    book: gbFindBookEntry(gbHarvestBooks(), facts),
    bodyKey: creature?.uuid ?? "",
    bookLootPlaced: !!foundry.utils.getProperty(creature, `flags.${GB_ID}.bookLootPlaced`),
    physical: gbPhysicalDamageTypes(),
    // Parts per body. A GM's own Bazaar Harvest lines are laid over the
    // yield afterwards, so their counts stay exactly as written.
    yieldScale: Number(gbSetting("harvestYieldScale", 1)),
    rareParts: !!gbSetting("rareParts", true),
    featureParts: !!gbSetting("featureParts", true),
    swarms: !!gbSetting("swarmsTrophies", true),
    trophies: !!gbSetting("swarmsTrophies", true),
    table: gbWorldHarvestTable().rows,
    gearTaken: fresh ? [] : foundry.utils.getProperty(creature, `flags.${GB_ID}.gearTaken`) ?? [],
    partsTried: fresh ? [] : foundry.utils.getProperty(creature, `flags.${GB_ID}.partsTried`) ?? []
  });
  // In credits in an SW5E world (0.151.0): every door reads its prices here.
  return { ...taken, harvest: gbHarvestPriced(taken.harvest, gbHarvestPriceScale()) };
}

/** Whether this actor is something a party could take anything from at all. */
function gbCanBeHarvested(actor) {
  // Nothing is cut up in an SW5E world (0.137.0), nor where this world does not
  // play harvesting (0.140.0): every harvest door asks here.
  if (gbHarvestOff()) return false;
  if (!actor || actor.type !== "npc") return false;
  const taken = gbHarvestOffer(actor);
  return taken.carried.length > 0 || taken.harvest.length > 0;
}

/**
 * The creature behind a pile window: the body itself when its token became
 * the pile, or the creature a separate remains pile was made for.
 *
 * @param {Actor} actor
 * @returns {Actor|null}
 */
function gbHarvestCreatureOf(actor) {
  if (!actor) return null;
  if (actor.type === "npc") return actor;
  const uuid = foundry.utils.getProperty(actor, `flags.${GB_ID}.remainsOf`);
  return uuid ? fromUuidSync(uuid) ?? null : null;
}

/**
 * The tools this character is proficient with, by dnd5e id. Proficient, not
 * merely listed: a sheet can carry a tool at no proficiency.
 *
 * @param {Actor|null} actor
 * @returns {string[]}
 */
function gbProficientTools(actor) {
  return Object.entries(actor?.system?.tools ?? {})
    .filter(([, t]) => Number(t?.value) >= 1)
    .map(([id]) => id);
}

/** A tool's name as the system gives it, or its id when the system cannot. */
function gbToolLabel(id) {
  try {
    const label = dnd5e?.documents?.Trait?.keyLabel?.(id, { trait: "tool" });
    if (label && label !== id) return label;
  } catch { /* fall through to the id */ }
  return CONFIG.DND5E?.tools?.[id]?.label ?? id;
}

/**
 * What to call each character in this world: two of one name told apart by
 * the players who own them (gbDisambiguate). Found live: two characters of one name.
 *
 * @returns {Map<string, string>} actor id to what to call them
 */
function gbPeopleLabels() {
  // A world's collections, or nothing (a stand-in world may have neither).
  const all = (c) => c?.contents ?? (typeof c?.[Symbol.iterator] === "function" ? [...c] : []);
  const players = all(game.users).filter(u => !u.isGM);
  const actors = all(game.actors);
  return gbDisambiguate(actors.filter(a => a.type === "character" || (a.type === "npc" && gbInPartyFolder(a))).map(a => ({
    id: a.id, name: a.name,
    classes: [...(a.items ?? [])].filter(i => i.type === "class").map(i => `${i.name} ${i.system?.levels ?? ""}`.trim()).join(" / "),
    owners: players.filter(u => a.testUserPermission?.(u, "OWNER")).map(u => u.name),
    folder: a.folder?.name ?? ""
  })));
}

/**
 * Every character, and every NPC in the Party folder, as the plain rows
 * gbButcherChoices and gbHelperChoices read.
 *
 * @param {User} [user]
 * @returns {object[]}
 */
function gbCharacterRows(user = game.user) {
  const players = game.users.filter(u => !u.isGM);
  // Two of one name told apart by their players (0.149.0).
  const labels = gbPeopleLabels();
  // A party sidekick built as an NPC counts too (gbInPartyFolder).
  return game.actors.filter(a => a.type === "character" || (a.type === "npc" && gbInPartyFolder(a))).map(a => ({
    id: a.id, name: labels.get(a.id) ?? a.name,
    // Level 0 and no class: listed under Others, last (0.149.0).
    blank: gbIsBlankSheet(a),
    inParty: gbInPartyFolder(a),
    owned: a.testUserPermission(user, "OWNER"),
    isShop: typeof gbShopData === "function" && !!gbShopData(a),
    isPile: !!game.itempiles?.API?.isValidItemPile?.(a),
    playerOwned: players.some(u => a.testUserPermission(u, "OWNER")),
    assigned: players.some(u => u.character?.id === a.id),
    tools: gbProficientTools(a)
  }));
}

/**
 * The facts gbHarvestOpenTo judges a player's press by.
 *
 * A companion is a creature some player owns (a GM owns everything, so that
 * proves nothing) and dnd5e gives death saves: by its NPC sheet's own rule,
 * one with class levels or marked Important. A dominated goblin or a summon a
 * player owns dies at 0 like any NPC, and a player only ever writes the death
 * of a creature they own (0.91.3). A companion is marked dead by the status
 * this world defeats with (dnd5e's Dead) or three failed death saves; dnd5e
 * never marks an NPC dead itself.
 *
 * @param {Actor} creature
 * @param {User} user
 * @returns {{isGM: boolean, hp: number, fighting: boolean, locked: boolean,
 *   body: boolean, companion: boolean, markedDead: boolean}}
 */
function gbHarvestState(creature, user) {
  const token = creature?.token ?? creature?.getActiveTokens?.(false, true)?.[0] ?? null;
  const api = game.itempiles?.API;
  const isLocked = (target) => {
    try { return !!target && !!api?.isValidItemPile?.(target) && !!api?.isItemPileLocked?.(target); }
    catch { return false; }
  };
  // Held by an encounter that is running, or shut by one that has not ended.
  // Not gbFightFor: its fallback is any running fight at all, which would keep
  // a body from last week closed because the party is in a new one.
  // A linked creature is asked of every fight on its own scene (0.153.0): its
  // token was the one on the scene being looked at, so a fight elsewhere
  // read as no fight at all. An unlinked one is its own token.
  const linked = !!creature && !creature.isToken;
  const sceneOf = (c) => c?.scene?.id ?? c?.scene ?? null;
  const holds = (c, x) => (linked && (x.actorId === creature.id || x.actor === creature))
    || (!!token && x.tokenId === token.id && (sceneOf(c) === null || !token.parent?.id || sceneOf(c) === token.parent.id));
  const fighting = !!foundry.utils.getProperty(token, `flags.${GB_ID}.lockedByCombat`) ||
    [...(game.combats ?? [])].some(c => c.started && [...(c.combatants ?? [])].some(x => holds(c, x)));
  const players = (game.users ?? []).filter(u => !u.isGM);
  return {
    isGM: !!user?.isGM,
    // Only an NPC is a body to harvest (0.153.0): a request can name anyone.
    npc: creature?.type === "npc",
    hp: foundry.utils.getProperty(creature, "system.attributes.hp.value"),
    fighting,
    locked: isLocked(token) || isLocked(gbPileFor(creature)),
    body: Number(foundry.utils.getProperty(creature, "system.attributes.hp.max")) > 0 &&
      !(typeof gbShopData === "function" && gbShopData(creature)),
    companion: (Object.keys(creature?.classes ?? {}).length > 0 ||
        !!foundry.utils.getProperty(creature, "system.traits.important")) &&
      players.some(u => creature?.testUserPermission?.(u, "OWNER")),
    markedDead: !!creature?.statuses?.has?.(CONFIG.specialStatusEffects?.DEFEATED ?? "dead") ||
      Number(foundry.utils.getProperty(creature, "system.attributes.death.failure")) >= 3,
    // The GM's word on it, and whether a body with none waits for it (0.145.0).
    gm: gbHarvestDecision(creature),
    asks: !!gbSetting("harvestAsksGM", true)
  };
}

/** What a player is told when a harvest is refused, by gbHarvestOpenTo's answer. */
const GB_HARVEST_REFUSED = Object.freeze({
  nobody: "Harvest.Refused.Nobody",
  alive: "Harvest.Refused.Alive",
  dying: "Harvest.Refused.Dying",
  fighting: "Harvest.Refused.Fighting",
  locked: "Harvest.Refused.Locked",
  // The GM's word (0.145.0): closed, or not yet given.
  closed: "Harvest.Refused.Closed",
  ask: "Harvest.Refused.Ask"
});

/**
 * What the GM said about harvesting this body (0.145.0): "yes", "no", "never"
 * (every creature of its kind), or "" when nothing yet. Kept on the creature:
 * an unlinked token's own creature falls back to the one in the sidebar, which
 * is where "never" is written.
 *
 * @param {Actor|null} creature
 * @returns {""|"yes"|"no"|"never"}
 */
function gbHarvestDecision(creature) {
  let said;
  try { said = creature?.getFlag?.(GB_ID, "harvestGM"); }
  catch { said = foundry.utils.getProperty(creature ?? {}, `flags.${GB_ID}.harvestGM`); }
  return ["yes", "no", "never"].includes(said) ? said : "";
}

/**
 * Whether this body's whole kind is closed (never), whatever its token says:
 * the HUD warns that opening it opens the kind (found live, 0.145.0).
 *
 * @param {Actor|null} creature
 * @returns {boolean}
 */
function gbHarvestKindNever(creature) {
  const kind = creature?.token?.baseActor ?? creature;
  try { return kind?.getFlag?.(GB_ID, "harvestGM") === "never"; }
  catch { return foundry.utils.getProperty(kind ?? {}, `flags.${GB_ID}.harvestGM`) === "never"; }
}

/**
 * Keep the GM's word on a body: yes and no on this body; never on the creature
 * in the sidebar, so every token of it, now and later, is closed, and this one
 * with it.
 *
 * @param {Actor} creature
 * @param {"yes"|"no"|"never"} verdict
 */
async function gbDecideHarvest(creature, verdict) {
  if (!creature) return;
  if (verdict === "never") {
    const kind = creature.token?.baseActor ?? creature;
    await kind.setFlag(GB_ID, "harvestGM", "never");
    if (kind !== creature) await creature.setFlag(GB_ID, "harvestGM", "no");
    return;
  }
  await creature.setFlag(GB_ID, "harvestGM", verdict === "yes" ? "yes" : "no");
}

/**
 * Open the harvest window. A GM's own press on Harvest is also their yes to
 * the party (0.184.1, owner: "when clicking the harvest option it should
 * automatically allow players to harvest"), so no player is held up by a
 * question after it. A body the GM closed stays closed.
 *
 * @param {Actor} creature
 */
function gbOpenHarvest(creature) {
  if (game.user?.isGM && gbHarvestDecision(creature) === "") {
    gbDecideHarvest(creature, "yes")
      .then(() => gbInfo("Harvest.OpenedToAll", { creature: creature.name }))
      .catch(err => console.error("Angel's Emporium | opening the body to the party failed:", err));
  }
  new GBHarvestDialog({ actor: creature }).render(true);
}

/**
 * The GM's HUD switch: an open body is closed; a closed one opened, and when
 * its whole kind was closed, the kind opened again too.
 *
 * @param {Actor} creature
 * @returns {Promise<"yes"|"no">} what the body is now
 */
async function gbToggleHarvestGate(creature) {
  const now = gbHarvestDecision(creature);
  if (now !== "no" && now !== "never") {
    await creature.setFlag(GB_ID, "harvestGM", "no");
    return "no";
  }
  const kind = creature.token?.baseActor ?? creature;
  if (kind.getFlag?.(GB_ID, "harvestGM") === "never") await kind.unsetFlag(GB_ID, "harvestGM");
  await creature.setFlag(GB_ID, "harvestGM", "yes");
  return "yes";
}

/**
 * Take what was picked off a body, on the GM's client: the roll already made
 * is judged against every part, gear is simply picked up, and all of it goes
 * into the pile beside the body. Rebuilt from the body here rather than
 * trusted from the window, so a stale window or a forged request can only
 * ever take something the body really still has.
 *
 * @param {Actor} creature
 * @param {object} args
 * @param {Actor|null} args.butcher   who rolled
 * @param {string} args.skill
 * @param {number|null} args.total    the roll, or null when only gear was picked
 * @param {string[]} args.picked      the window's keys, "carried:<id>" and "harvest:<name>"
 * @returns {Promise<number>} how many things went into the pile
 */
function gbCommitHarvest(creature, args) {
  // One body, one harvest at a time: see gbOneAtATime.
  return gbOneAtATime(`harvest:${creature?.uuid ?? ""}`, () => gbCommitHarvestNow(creature, args));
}

/** The commit itself, once it is this body's turn. */
/**
 * Make items in a pack, and know whether they were made. Another module, or
 * the holder's own data, can throw as the items arrive (found live: one of
 * A character's items held a broken spell link, and midi-qol threw on every item
 * created on him) though the items were made all the same. Every one there:
 * carry on. Any missing: the make failed, and it throws.
 *
 * @param {Actor} pack
 * @param {object[]} items
 * @returns {Promise<Item[]>}
 */
async function gbMakeItemsIn(pack, items) {
  const before = new Set([...(pack?.items ?? [])].map(i => i.id));
  try {
    return await pack.createEmbeddedDocuments("Item", items);
  } catch (err) {
    const fresh = [...(pack?.items ?? [])].filter(i => !before.has(i.id));
    if (!(items ?? []).every(d => fresh.some(i => i.name === d.name))) throw err;
    console.warn("Angel's Emporium | the parts were made, but something threw as they arrived:", err);
    return fresh;
  }
}

async function gbCommitHarvestNow(creature, { butcher = null, skill = "sur", total = null, picked = [], into = "butcher", helper = "", pace = "usual" } = {}) {
  const facts = gbCreatureFacts(creature);
  const taken = gbHarvestOffer(creature);
  const want = new Set(picked);

  const items = [];
  const gearData = [];
  // Gear is not a skill check. Taking a scimitar off a dead bandit is
  // picking it up, and a window that asked for a roll would be wrong about
  // the fiction as well as annoying.
  const gear = taken.carried.filter(i => want.has(`carried:${i.id ?? i.name}`));
  for (const i of gear) {
    // A harvest book's loot is made now: the real item when the packs hold it.
    const data = i.book ? await gbBookLootItemData(i) : (i.toObject ? i.toObject() : foundry.utils.deepClone(i));
    delete data._id;
    gearData.push(data);
  }

  // A helper is named on the card, and no more: the Help action asks dnd5e
  // for advantage, but the roll window lets the roller change it (found live:
  // a card said "rolled with advantage" over a 2d20kl), so the dice in the
  // roll message above it are the record of what was rolled.
  // Judged at the butcher's own numbers: the right tool makes a part easier.
  const attempting = gbEaseByTools(taken.harvest.filter(h => want.has(`harvest:${h.name}`)), gbProficientTools(butcher));
  let card = null;
  let stomach = null;
  if (attempting.length && butcher && Number.isFinite(Number(total))) {
    // One roll: the common parts share the average of their DCs and come away
    // together; a rare part is judged on its own (gbHarvestAttempt).
    const got = gbHarvestAttempt(attempting, Number(total), { degrees: gbSetting("harvestDegrees", true) });
    const spoiled = got.spoiled;
    const kept = [...got.taken, ...(got.damaged ?? [])];
    // A renamed creature's parts record its compendium creature; the
    // description still says where they came from.
    for (const h of kept) items.push(gbHarvestItem({ ...h, creature: h.bookCreature || (gbIsRenamed(facts.name, facts.sourceName) ? facts.sourceName : facts.name),
                                                     takenFrom: facts.name, cr: facts.cr, cutAt: game.time?.worldTime ?? 0,
                                                     spoilLine: gbSpoilLine(h, game.time?.worldTime ?? 0),
                                                     type: facts.type, cut: foundry.utils.randomID(),
                                                     description: h.trophy ? gbTrophyLine(h, game.time?.worldTime ?? 0) : "" }));
    card = { kept, spoiled, got };

    // The stomach: tried once, by the first cut of the common parts. What it
    // held goes with the parts; a thing the packs do not hold is skipped.
    if (Number.isFinite(got.margin) && gbSetting("stomachFinds", true)
        && !foundry.utils.getProperty(creature, `flags.${GB_ID}.stomachTried`)) {
      const find = gbStomachFind({ bite: facts.bite, features: facts.features, cr: facts.cr }, got.margin,
        gbMakeRng(foundry.utils.randomID()));
      const thing = find?.thing ? await gbStomachThingData(find.thing) : null;
      if (thing) items.push(thing);
      stomach = { find, thing: thing?.name ?? null };
    }
  }

  // The things first, then the record, then the card. Found on a live table: the
  // card said a player took the hide and no hide arrived anywhere, because the
  // card was written before the items and said so whatever became of them. If
  // making them fails now, nothing claims otherwise and the part can be tried
  // again. Two presses cannot both get here: see gbOneAtATime.
  // Into the harvester's own pack: a pile beside the body, or a remains
  // actor on no map, is somewhere the player had to go looking and often
  // could not reach. Only a harvest with nobody named uses the pile.
  // The stomach's coins go the same way.
  const coins = Number(stomach?.find?.gp) || 0;
  if (items.length || gearData.length || coins) {
    const pile = into === "butcher" && butcher ? butcher : await gbRemainsPile(creature);
    // Gear into the body's own pile is already there (0.153.0).
    const intoBody = !!pile?.uuid && pile.uuid === creature?.uuid;
    const making = [...(intoBody ? [] : gearData), ...items];
    if (making.length) await gbMakeItemsIn(pile, making);
    if (coins) await gbAddCoins(pile, gbSplitPurse(coins));
    // Gear moves; it is not copied (0.153.0). Left on the body it was still in
    // the body's Item Piles window, and a second pair of hands took it again.
    const originals = intoBody ? [] : gear.filter(i => !i.book && i.id && creature?.items?.get?.(i.id)).map(i => i.id);
    if (originals.length) await creature.deleteEmbeddedDocuments("Item", originals);
  }
  items.unshift(...gearData);
  if (stomach) await creature.setFlag(GB_ID, "stomachTried", true);
  // For the saga: who cut what from which creature, where.
  if (card?.kept?.length && butcher) {
    await gbSagaRecordQuietly({ type: "harvest", by: butcher.uuid, byName: butcher.name, creature: facts.name,
      named: !!facts.linked || (gbIsRenamed(facts.name, facts.sourceName) && !!facts.legendary),
      scene: String(creature.token?.parent?.navName || creature.token?.parent?.name || ""), parts: gbSagaParts(card.kept),
      // What the knife spoiled, for the saga's telling (0.134.0).
      spoiled: gbSagaParts(card.spoiled) }, creature);
  }

  if (card) {
    // One try per part, whatever came of it.
    const tried = foundry.utils.getProperty(creature, `flags.${GB_ID}.partsTried`) ?? [];
    await creature.setFlag(GB_ID, "partsTried", [...new Set([...tried, ...attempting.map(h => h.name)])]);
  }
  if (gear.length) {
    const already = foundry.utils.getProperty(creature, `flags.${GB_ID}.gearTaken`) ?? [];
    await creature.setFlag(GB_ID, "gearTaken", [...new Set([...already, ...gear.map(i => i.id).filter(Boolean)])]);
  }
  // Nothing left: the body is drawn grey on every screen (0.146.0). Said here,
  // on the GM's game, which reads the harvest books the players cannot.
  if (card || gear.length) {
    const clean = !gbCanBeHarvested(creature);
    if (clean !== !!foundry.utils.getProperty(creature, `flags.${GB_ID}.pickedClean`)) await creature.setFlag(GB_ID, "pickedClean", clean);
    // With Monk's Bloodsplats, the splat the players see becomes bones (owner's pick).
    try { await gbSyncSplats(creature); } catch (err) { console.warn("Angel's Emporium | the bones splat failed:", err); }
  }

  if (card) {
    const { kept, spoiled, got } = card;
    await ChatMessage.create(gbRehearsalMessage(creature, {
      speaker: { alias: butcher.name },
      content: gbHarvestCardHtml({
        actor: butcher.name, creature: facts.name,
        // A renamed creature's parts carry its compendium creature's name.
        names: [facts.sourceName, ...kept.map(h => h.bookCreature)],
        kept, spoiled, flawless: got.flawless,
        causeLine: gbCardCauseLine(facts.killedBy, kept, taken.gone),
        stomachLine: stomach?.find ? gbHarvestCardStomach(stomach.find.gp, stomach.thing) : "",
        skillLabel: CONFIG.DND5E.skills[skill]?.label ?? skill, total, helper, pace,
        shared: gbSharedHarvestDC(attempting)
      })
    }));
  }
  return items.length;
}

/**
 * The compendium creature an actor was made from, by name, for telling a
 * renamed creature (gbIsRenamed). A token's own actor reads its base actor's.
 * Empty when it came from no compendium.
 *
 * @param {Actor} actor
 * @returns {string}
 */
function gbSourceName(actor) {
  try {
    const base = actor?.isToken ? (actor.baseActor ?? actor) : actor;
    const uuid = base?._stats?.compendiumSource ?? foundry.utils.getProperty(base ?? {}, "flags.core.sourceId") ?? "";
    return uuid ? String(fromUuidSync(uuid)?.name ?? "") : "";
  } catch {
    return "";
  }
}

/**
 * A trophy's description: "The head of Infernax, an Adult Red Dragon, taken
 * on 16 August.", or with no date where the world has no calendar.
 *
 * @param {object} h    the trophy as cut (gbTrophyPart)
 * @param {number} now  world time
 * @returns {string}
 */
function gbTrophyLine(h, now) {
  const an = (w) => `${/^[aeiou]/i.test(w) ? "an" : "a"} ${w}`;
  const name = String(h?.name ?? "").replace(/\s*\(damaged\)$/, "").replace(/(?:'s)? (Head|Skull|Core)$/, "");
  const who = h?.renamed && h?.sourceName ? `${name}, ${an(h.sourceName)}` : an(name);
  const form = String(h?.form ?? "Head").toLowerCase();
  const date = gbWorldDay(now);
  return date ? gbT("Harvest.TrophyLine", { form, who, date }) : gbT("Harvest.TrophyLineUndated", { form, who });
}

/** The harvest card's trophy line: "A trophy: Infernax's Head." Empty when none was taken. */
function gbHarvestCardTrophy(kept) {
  return (kept ?? []).filter(h => h?.trophy)
    .map(h => `<div class="gb-report-rare">${gbT("Harvest.Card.Trophy", { part: h.name })}</div>`).join("");
}

/** A pace's button label. A switch, so every string is in the source. */
function gbPaceLabelKey(pace) {
  switch (pace) {
    case "hour": return "Harvest.Pace.Hour";
    case "minute": return "Harvest.Pace.Minute";
    default: return "Harvest.Pace.Usual";
  }
}

/** How long it took, as the card's footer says it: "an hour". */
function gbPaceCardLine(pace) {
  switch (pace) {
    case "hour": return gbT("Harvest.Card.Pace.Hour");
    case "minute": return gbT("Harvest.Card.Pace.Minute");
    default: return gbT("Harvest.Card.Pace.Usual");
  }
}

/**
 * A part as the harvest card lists it: its own name, the creature it came
 * from left to the card's first line ("Adult Blue Dragon Fangs (damaged)" is
 * "Fangs"), and "Flawless" and "(damaged)" left to its tag.
 *
 * @param {string} name   the item's name
 * @param {string[]} creatures  names the part might begin with
 * @returns {string}
 */
function gbHarvestPartShortName(name, creatures = []) {
  let n = String(name ?? "").replace(/\s*\(damaged\)$/, "").replace(/^Flawless /, "");
  for (const c of creatures.filter(Boolean).sort((a, b) => b.length - a.length)) {
    // Only at a word: a Wolf's "Wolfsbane Sprig" is not a "Sbane Sprig" (review, 0.133.0).
    const after = n.startsWith(c) ? n.slice(c.length) : "";
    if (!/^(\s|'s\b)/.test(after)) continue;
    const rest = after.replace(/^'s\b/, "").trim();
    if (rest) { n = rest; break; }
  }
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/**
 * The harvest card, as a packing list (option A of three, the owner's pick,
 * 2026-10-17): the creature named once, each part a line with its count and a
 * tag for damaged or flawless, what was lost under its own heading, and the
 * roll in one footer line. It was one paragraph that named the creature in
 * every part and said "(damaged)" four times.
 *
 * @param {object} d
 * @param {string} d.actor     who cut
 * @param {string} d.creature  the body's name
 * @param {string[]} [d.names] other names its parts may begin with
 * @param {object[]} d.kept    parts taken and damaged
 * @param {object[]} d.spoiled parts lost
 * @param {boolean} [d.flawless]
 * @param {string} [d.causeLine]   gbCardCauseLine's
 * @param {string} [d.stomachLine] gbHarvestCardStomach's
 * @param {string} d.skillLabel
 * @param {number} d.total
 * @param {string|null} [d.helper]
 * @param {string} [d.pace]
 * @param {{dc: number, count: number}|null} [d.shared]  the common parts' DC
 * @returns {string} HTML
 */
function gbHarvestCardHtml(d) {
  const kept = d.kept ?? [];
  const spoiled = d.spoiled ?? [];
  // Every name a part might open with: the creature's, a book's, and each as
  // the module names parts (gbCreatureKind: "Blue Dragon Hide" for an Adult
  // Blue Dragon, the rare ones with their age), review 0.133.0.
  const bases = [d.creature, ...(d.names ?? []), ...kept.map(h => h.bookCreature), ...spoiled.map(h => h.bookCreature)].filter(Boolean);
  const names = [...new Set(bases.flatMap(n => [n, gbCreatureKind(n), gbCreatureKind(n, { keepAge: true })]))];
  // The common parts in the list; the rare ones get a line of their own
  // (gbHarvestCardRare), unless they are all there is.
  const listed = kept.some(h => !gbOwnDcPart(h)) ? kept.filter(h => !gbOwnDcPart(h)) : kept;
  const tag = (h) => h.damaged ? `<span class="gb-harvest-tag">${gbT("Harvest.Card.Tag.Damaged")}</span>`
    : h.flawless ? `<span class="gb-harvest-tag gb-harvest-flawless">${gbT("Harvest.Card.Tag.Flawless")}</span>` : "";
  const parts = listed.map(h => `<li><span>${gbEscapeHtml(gbHarvestPartShortName(h.name, names))} ${tag(h)}</span>`
    + `<span class="gb-harvest-qty">${Math.max(1, Number(h.qty) || 1)}</span></li>`).join("");
  // A rare part tried too has a DC of its own, said on its line: the footer's is the common parts'.
  const rareTried = [...kept, ...spoiled].some(h => gbOwnDcPart(h));
  const roll = d.shared ? gbT(rareTried ? "Harvest.Card.RollCommon" : "Harvest.Card.Roll", { skill: d.skillLabel, total: d.total, dc: d.shared.dc })
    : gbT("Harvest.Card.Meta", { skill: d.skillLabel, total: d.total });
  const footer = [roll, gbPaceCardLine(d.pace), d.helper ? gbT("Harvest.Card.Helped", { helper: gbEscapeHtml(d.helper) }) : ""]
    .filter(Boolean).join(" · ");
  return `<div class="grand-bazaar-report"${kept.length ? ` data-gb-moment="yield"` : ""}>
    ${kept.length
      ? `<div>${gbT("Harvest.Card.Lead", { creature: gbEscapeHtml(d.creature) })}</div>
    <div class="gb-harvest-label">${gbT("Harvest.Card.CameAway")}</div>
    <ul class="gb-harvest-parts">${parts}</ul>`
      : `<div>${gbT("Harvest.Card.Ruined", { actor: gbEscapeHtml(d.actor), creature: gbEscapeHtml(d.creature) })}</div>`}
    ${d.causeLine ? `<div class="gb-report-warn">${d.causeLine}</div>` : ""}
    ${d.flawless ? `<div class="gb-report-rare">${gbT("Harvest.Card.Flawless")}</div>` : ""}
    ${d.stomachLine ? `<div class="gb-report-rare">${d.stomachLine}</div>` : ""}
    ${gbHarvestCardRare(kept)}
    ${gbHarvestCardTrophy(kept)}
    ${spoiled.length ? `<div class="gb-harvest-label">${gbT("Harvest.Card.Lost")}</div>
    <div class="gb-report-warn">${gbCount("Harvest.Card.Spoiled", spoiled.length,
      { parts: spoiled.map(h => gbEscapeHtml(gbHarvestPartShortName(h.name, names))).join(", ") })}</div>` : ""}
    <div class="gb-report-meta">${footer}</div>
  </div>`;
}

/** A damage type as dnd5e names it, lowercased: "fire". */
function gbDamageWord(type) {
  const label = CONFIG.DND5E?.damageTypes?.[type]?.label;
  return String(label ? game.i18n.localize(label) : type ?? "").toLowerCase();
}

/** Parts' kinds as a list a sentence can hold: "hide", "pelt and hide", "bone, tooth and claw". */
function gbPartList(parts) {
  const words = [...new Set((parts ?? []).map(p => String(p?.part ?? "").toLowerCase()).filter(Boolean))];
  return gbListWords(words);
}

/**
 * The harvest window's line on how it died: "Killed by fire: its pelt and
 * hide come away scorched, half as many." Empty for a clean kill, or when the
 * blow touched nothing this creature yields.
 *
 * @param {string} killedBy
 * @param {object[]} parts  the harvest offer, as gbApplyCause left it
 * @returns {string}
 */
function gbCauseLine(killedBy, parts, gone = []) {
  const lines = [];
  // One sentence for each rule the blow carried that touched something: fire
  // can scorch the hide and burn the withies to ash in one blow.
  for (const row of gbCausesOf(killedBy)) {
    const hit = ((row.effect === "none" ? gone : parts) ?? []).filter(p => p?.cause === row.word && row.parts.includes(p.part));
    if (!hit.length) continue;
    const n = new Set(hit.map(p => p.part)).size;
    const data = { type: gbDamageWord(killedBy), parts: gbPartList(hit), word: row.word };
    if (row.effect === "halve") lines.push(gbCount("Harvest.Cause.Halve", n, data));
    else if (row.effect === "frozen") lines.push(gbCount("Harvest.Cause.Frozen", n, data));
    else if (row.effect === "none") lines.push(gbCount("Harvest.Cause.None", n, data));
    else lines.push(gbCount("Harvest.Cause.Damaged", n, data));
  }
  return lines.join(" ");
}

/**
 * The card's line: "Killed by fire: the hide came away scorched." Only parts
 * taken, and what the blow left nothing of, so the card says why it is missing.
 */
function gbCardCauseLine(killedBy, kept, gone = []) {
  const lines = [];
  for (const row of gbCausesOf(killedBy)) {
    const hit = ((row.effect === "none" ? gone : kept) ?? []).filter(p => p?.cause === row.word && row.parts.includes(p.part));
    if (!hit.length) continue;
    const data = { type: gbDamageWord(killedBy), parts: gbPartList(hit), word: row.word };
    lines.push(row.effect === "none" ? gbCount("Harvest.Cause.None", new Set(hit.map(p => p.part)).size, data)
      : gbT("Harvest.Card.Cause", data));
  }
  return lines.join(" ");
}

/**
 * The harvest card's stomach line: "In its stomach: 31 gp and a Signet Ring."
 *
 * @param {number} gp
 * @param {string|null} thing  the small thing's name, when the packs held it
 * @returns {string}
 */
function gbHarvestCardStomach(gp, thing) {
  const coins = gbT("Harvest.Card.StomachCoins", { gp });
  const found = thing ? gbT("Harvest.Card.StomachAnd", { coins, thing: `${/^[aeiou]/i.test(thing) ? "an" : "a"} ${thing}` }) : coins;
  return gbT("Harvest.Card.Stomach", { found });
}

/**
 * A small thing from a stomach, by name: the mundane pack first, then the
 * magic one. Null when neither holds it.
 *
 * @param {string} name
 * @returns {Promise<object|null>} item data
 */
async function gbStomachThingData(name) {
  for (const pack of [GB_PACK_MUNDANE, GB_PACK_MAGIC]) {
    try {
      const hit = await gbCraftIndexHit({ name, pack });
      const doc = hit ? await game.packs.get(pack)?.getDocument(hit._id) : null;
      if (!doc) continue;
      const data = doc.toObject();
      delete data._id;
      foundry.utils.setProperty(data, "system.quantity", 1);
      return data;
    } catch (err) {
      console.warn(`Angel's Emporium | could not read ${pack} for ${name}:`, err);
    }
  }
  return null;
}

/**
 * Spoil what is due: every soft rare organ past its days, on characters and
 * piles, unlinked tokens on any scene, and the Items tab. Renamed "(spoiled)"
 * at a tenth of its value (gbSpoiledUpdate), one write per owner. Only the
 * client that does the writing, and only when spoiling is on.
 *
 * A rehearsal names its own character as the only owner, and the days to
 * spoil after, so it never reaches the campaign's parts nor needs the world
 * to spoil anything.
 *
 * @param {number} now  world time
 * @param {{days?: number, owners?: Actor[]}} [opts]
 * @returns {Promise<number>} how many parts spoiled
 */
function gbSpoilSweep(now, opts = {}) {
  // One at a time: the clock can tick again while a sweep waits on the
  // server, and two sweeps that both read "not warned yet" whisper twice.
  return gbOneAtATime("spoil-sweep", () => gbSpoilSweepNow(now, opts));
}

/** The in-game day the clock last swept for spoiling parts, on this client. */
let gbSpoilSweptDay = null;

/**
 * The clock's sweep (0.153.0): only when the in-game day has changed. It
 * reads every item of every actor and token in the world, and ran on every
 * tick of the clock, which some tables move every few seconds. Parts spoil
 * by the day, so a day late is never more than a day.
 *
 * @param {number} worldTime
 * @returns {Promise<number>} how many parts spoiled
 */
function gbSpoilSweepOnClock(worldTime) {
  if (!gbResponsibleGM()) return Promise.resolve(0);
  const day = Math.floor((Number(worldTime) || 0) / 86400);
  if (day === gbSpoilSweptDay) return Promise.resolve(0);
  gbSpoilSweptDay = day;
  return gbSpoilSweep(worldTime);
}

/**
 * Whether an unlinked token could hold a harvested part, told from stored data (0.162.4). Asking a token for its actor
 * makes Foundry build one; a sweep that asked every token of every scene froze a big world for seconds, so only a
 * token whose stored items carry a harvest flag is asked.
 * @param {TokenDocument} token
 * @returns {boolean}
 */
function gbTokenHoldsParts(token) {
  const src = token?._source;
  if (!src || src.actorLink || !src.actorId) return false;
  const part = (item) => !item?._tombstone && !!item?.flags?.[GB_ID]?.harvest;
  if ((src.delta?.items ?? []).some(part)) return true;
  return (game.actors?.get?.(src.actorId)?._source?.items ?? []).some(part);
}

async function gbSpoilSweepNow(now, { days: told = null, owners: only = null } = {}) {
  if (!gbResponsibleGM()) return 0;
  const days = Number(told ?? gbSetting("rareSpoilDays", 0)) || 0;
  if (!(days > 0)) return 0;
  const due = (item) => {
    const at = gbSpoilsAt(item?.flags?.[GB_ID]?.harvest, days);
    return at !== null && at <= (Number(now) || 0);
  };
  const warn = (item) => !due(item) && gbSpoilWarnDue(item?.flags?.[GB_ID]?.harvest, days, now);
  const warned = { "flags.grand-bazaar.harvest.warned": true };
  let count = 0;
  const owners = only ? [...only] : [...(game.actors ?? [])];
  if (!only) {
    for (const scene of game.scenes ?? []) {
      for (const token of scene.tokens ?? []) if (gbTokenHoldsParts(token) && token.actor) owners.push(token.actor);
    }
  }
  // Marked, then told: a whisper that fails is lost once, never retried every
  // tick, and never stops a part spoiling. One owner that cannot be written
  // to does not stop the rest.
  for (const owner of owners) {
    try {
      const items = [...(owner.items ?? [])];
      const spoils = items.filter(due);
      // A GM is told only of a player's parts, or the owners a caller names (a
      // rehearsal's own crafter): a shop's or a pile's spoil quietly.
      const warns = only || owner?.hasPlayerOwner ? items.filter(warn) : [];
      const updates = [...spoils.map(i => ({ _id: i.id, ...gbSpoiledUpdate(i, gbT("Spoil.Spoiled")) })),
                       ...warns.map(i => ({ _id: i.id, ...warned }))];
      if (updates.length) await owner.updateEmbeddedDocuments("Item", updates);
      count += spoils.length;
      for (const item of warns) await gbWarnSpoiling(item, owner);
    } catch (err) {
      console.warn(`Angel's Emporium | could not spoil ${owner?.name ?? "an owner"}'s parts:`, err);
    }
  }
  for (const item of only ? [] : [...(game.items ?? [])]) {
    try {
      if (due(item)) {
        await item.update(gbSpoiledUpdate(item, gbT("Spoil.Spoiled")));
        count++;
      } else if (warn(item)) {
        await item.update(warned);
        await gbWarnSpoiling(item, null);
      }
    } catch (err) {
      console.warn(`Angel's Emporium | could not spoil ${item?.name ?? "a part"}:`, err);
    }
  }
  return count;
}

/** The monster pack a shelf's rare part is cut from: the rules the world plays by. */
function gbMonsterPacks() {
  const ids = gbCurrentRuleset() === "legacy" ? ["dnd5e.monsters"] : ["dnd5e.actors24", "dnd5e.monsters"];
  return ids.map(id => game.packs?.get?.(id)).filter(Boolean).slice(0, 1);
}

/**
 * Maybe a preserved rare part for the shelf of a magic shop or an alchemist
 * (gbShelfRareDraw): cut from a real creature of the monster pack, read as a
 * harvest reads it, so it carries what its item needs, and listed at its
 * harvest value for the shop's own markup to work on. Added to the plan as an
 * entry carrying its own item.
 *
 * @param {object} plan   as gbGenerateStock returns it
 * @param {object} theme
 * @param {object} dials  the wealth and seed the stock was drawn with
 * @returns {Promise<object|null>} the entry added, or null when there is none
 */
async function gbShelfRarePart(plan, theme, dials) {
  if (!gbSetting("rareParts", true)) return null;
  const draw = gbShelfRareDraw({ themeId: theme?.id, wealth: dials?.wealth, seed: dials?.seed ?? plan?.seed });
  if (!draw) return null;
  try {
    const pack = gbMonsterPacks()[0];
    if (!pack) return null;
    const index = await pack.getIndex({ fields: ["type", "system.details.type.value", "system.details.cr"] });
    // Sorted, so the same seed picks the same creature whatever order the pack answers in.
    const candidates = gbShelfRareCandidates(index, draw).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const rng = gbMakeRng(`${draw.seed}:rarepart:pick`);
    const pick = rng.pick(candidates);
    const actor = pick ? await pack.getDocument(pick._id) : null;
    if (!actor) return null;
    const offer = gbHarvestOffer(actor).harvest;
    const part = rng.pick(offer.filter(h => h.rare && draw.parts.includes(h.part)));
    if (!part) return null;
    const facts = gbCreatureFacts(actor);
    const data = gbHarvestItem({ ...part, qty: 1, type: facts.type, creature: facts.name, cr: facts.cr, cutAt: game.time?.worldTime ?? 0,
                                 spoilLine: gbT("Spoil.Preserved") });
    data.flags[GB_ID].harvest.preserved = true;
    const entry = { data, qty: 1, priceGp: Number(data.system.price.value) || 0 };
    plan.entries.push(entry);
    // Beside it, as many of the same creature's ordinary parts as its craft
    // takes (gbRareRows): a heart alone could never be made into anything.
    const special = new Set(GB_HARVEST_FEATURES.map(f => f.part));
    const common = offer.find(h => !h.rare && !GB_HARVEST_RARE_PARTS.has(h.part) && !h.trophy && !h.feature && !h.single && !special.has(h.part));
    if (common) {
      // Enough for its every craft: a giant's blood also makes its potion, at the potion's own rarity.
      const scale = gbCraftRules().recipePartsScale;
      const potion = part.part === "Blood" ? GB_GIANT_POTIONS[gbCreatureKind(facts.name) || facts.name] : null;
      const need = Math.max(gbRareCommonNeed(gbRareRarity(facts.cr), scale), potion ? gbRareCommonNeed(potion.rarity, scale) : 0);
      const commons = gbHarvestItem({ ...common, qty: need, type: facts.type, creature: facts.name, cr: facts.cr });
      plan.entries.push({ data: commons, qty: need, priceGp: Number(commons.system.price.value) || 0 });
    }
    return entry;
  } catch (err) {
    console.warn("Angel's Emporium | no rare part for the shelf:", err);
    return null;
  }
}

/**
 * The day before a part spoils: whisper its owners and the GM, with what a
 * shop would charge to preserve it. A part in the Items tab is the GM's alone.
 *
 * @param {Item} item
 * @param {Actor|null} owner
 */
async function gbWarnSpoiling(item, owner) {
  try {
    const fee = gbPreserveFeeGp(item);
    const line = owner ? gbT("Spoil.Warn", { owner: owner.name, part: item.name, fee: gbGpText(fee) })
                       : gbT("Spoil.WarnLoose", { part: item.name, fee: gbGpText(fee) });
    await ChatMessage.create(gbRehearsalMessage(owner, {
      whisper: owner ? gbSellWitnesses(owner) : ChatMessage.getWhisperRecipients("GM").map(u => u.id),
      content: `<div class="grand-bazaar-report">${line}</div>`,
      // Which part it is about, so a rehearsal counts one part's warnings.
      flags: { [GB_ID]: { spoilWarning: item.uuid ?? "" } }
    }));
  } catch (err) {
    console.warn(`Angel's Emporium | could not warn that ${item?.name ?? "a part"} spoils tomorrow:`, err);
  }
}

/**
 * A part's spoil line brought up to the world's days, as an update, or null
 * when it already reads right: rewritten when the GM changes the days, gone
 * when spoiling is off. A preserved, spoiled or damaged part keeps its own.
 *
 * @param {Item} item
 * @returns {object|null}
 */
function gbSpoilLineUpdate(item) {
  const h = item?.flags?.[GB_ID]?.harvest;
  if (!h || h.preserved || h.spoiled || h.damaged || h.cutAt === undefined || h.cutAt === null) return null;
  const html = String(item?.system?.description?.value ?? "");
  const marked = /<p class="gb-spoil">([\s\S]*?)<\/p>/;
  const had = html.match(marked);
  const line = gbSpoilLine(h, Number(h.cutAt));
  if ((had ? had[1] : "") === line) return null;
  const next = line ? gbWithSpoilLine(html, line) : html.replace(marked, "");
  return next === html ? null : { "system.description.value": next };
}

/**
 * Every part's spoil line brought up to the world's days, when the GM changes
 * them: characters, piles, unlinked tokens and the Items tab. The writing GM
 * only; one write per owner.
 *
 * @returns {Promise<number>} the parts rewritten
 */
function gbRefreshSpoilLines() {
  // The sweep's own turn: one never writes a part the other has just written.
  return gbOneAtATime("spoil-sweep", async () => {
    if (!gbResponsibleGM()) return 0;
    const owners = [...(game.actors ?? [])];
    for (const scene of game.scenes ?? []) {
      for (const token of scene.tokens ?? []) if (gbTokenHoldsParts(token) && token.actor) owners.push(token.actor);
    }
    let count = 0;
    for (const owner of owners) {
      try {
        const updates = [...(owner.items ?? [])].map(i => [i, gbSpoilLineUpdate(i)]).filter(([, u]) => u).map(([i, u]) => ({ _id: i.id, ...u }));
        if (updates.length) await owner.updateEmbeddedDocuments("Item", updates);
        count += updates.length;
      } catch (err) {
        console.warn(`Angel's Emporium | could not bring ${owner?.name ?? "an owner"}'s spoil lines up to date:`, err);
      }
    }
    for (const item of [...(game.items ?? [])]) {
      const update = gbSpoilLineUpdate(item);
      if (!update) continue;
      try { await item.update(update); count++; } catch (err) { console.warn("Angel's Emporium | could not bring a spoil line up to date:", err); }
    }
    return count;
  });
}

/**
 * The line a fresh soft organ's description carries when it is cut: the day
 * it spoils on the world's calendar, or how many days after the cut. Empty
 * when it never will.
 *
 * @param {object} h    the part as cut, with its rare snapshot
 * @param {number} now  world time
 * @returns {string}
 */
function gbSpoilLine(h, now) {
  const days = Number(gbSetting("rareSpoilDays", 0)) || 0;
  const at = gbSpoilsAt({ part: h?.part, rare: h?.rare, damaged: h?.damaged, frozen: h?.frozen, cutAt: Number(now) || 0 }, days);
  if (at === null) return "";
  const date = gbWorldDay(at);
  // A material's part keeps its own days; a frozen one (killed by cold) twice
  // as long (gbSpoilsAt).
  const own = GB_BODY_MATERIAL_SPOIL_DAYS[h?.part] ?? 0;
  return date ? gbT("Spoil.On", { date }) : gbCount("Spoil.After", (own || days) * (h?.frozen ? 2 : 1));
}

/**
 * The harvest card's line for rare parts: each one taken and what it could
 * make, and any that came away damaged, which make nothing. Empty when no
 * rare part was cut.
 *
 * @param {Array} kept  the parts taken and damaged
 * @returns {string} HTML
 */
function gbHarvestCardRare(kept) {
  const rare = (kept ?? []).filter(h => gbIsRarePart(h));
  if (!rare.length) return "";
  const bits = rare.map(h => {
    const name = String(h.name ?? "").replace(/\s*\(damaged\)$/, "");
    if (h.damaged) return gbT("Harvest.Card.RareDamaged", { part: name });
    const form = Object.values(GB_RARE_FORMS).find(f => f.part === h.part);
    const rarity = gbLabel("Rarity", gbRareRarity(h.rare?.cr), "").toLowerCase();
    if (!form || !rarity) return name;
    return gbT("Harvest.Card.RareTaken", { part: name, an: /^[aeiou]/i.test(rarity) ? "an" : "a", rarity, item: form.label });
  });
  return `<div class="gb-report-rare"><strong>${gbT("Harvest.Card.Rare")}</strong> ${bits.join("; ")}.</div>`;
}

/**
 * A card about something the rehearsal made goes to the GM alone, and carries
 * the run's tag so the clean-up finds it. Anything else is left as it was.
 * See gbRunRehearsal.
 *
 * @param {Document|null} doc   what the card is about: the body, or the fight
 * @param {object} data         the message data
 * @returns {object}
 */
function gbRehearsalMessage(doc, data) {
  const run = foundry.utils.getProperty(doc ?? {}, `flags.${GB_ID}.rehearsal`);
  if (!run) return data;
  return foundry.utils.mergeObject(data, {
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    flags: { [GB_ID]: { rehearsal: run } }
  }, { inplace: false });
}

/** The socket kind a player's harvest travels as. */
const GB_HARVEST_REQUEST = "harvestRequest";

/**
 * A player asking to harvest. Since v0.123.0 the roll is not made on their
 * screen: the GM's client hosts it (an Epic Roll when the table uses them,
 * which only a GM can conclude, with the player's own dice in it) and writes
 * the cut, because the body and its pile belong to the GM. Ids and keys only,
 * never the parts themselves, and never a total: see gbCommitHarvest.
 */
function gbRequestHarvest(creature, butcher, skill, picked, { helperId = "", pace = "usual" } = {}) {
  if (!creature || !butcher) return;
  // A harvest window left open after this world stopped playing it (0.143.0).
  if (gbHarvestOff()) { gbWarn("Plays.Off.Harvest"); return; }
  gbAskGM(GB_HARVEST_REQUEST, { creatureUuid: creature.uuid, actorUuid: butcher.uuid, skill, picked: [...picked], helperId, pace },
    { asked: "Harvest.Asked", askedData: { creature: creature.name } });
}

/**
 * A harvest's check: the butcher's skill against the easiest part ticked, the
 * Help action and how long they take as advantage or disadvantage
 * (gbPaceRoll). The same on a GM's own press and a player's request.
 *
 * @param {Actor} who
 * @param {string} skill
 * @param {object[]} attempting  the parts tried (gbEaseByTools)
 * @param {string} name          the creature's name, for the label
 * @param {string} pace
 * @param {boolean} helped
 * @returns {object} gbRollSkillCheck's arguments
 */
function gbHarvestCheck(who, skill, attempting, name, pace, helped) {
  // Escaped as a study's label is: chat and the Epic Roll show it as markup,
  // and a creature's name (a player's own companion's) is never that.
  return { actor: who, skill, dc: Math.min(...attempting.map(h => h.dc)),
    label: gbEscapeHtml(gbT("Harvest.RollLabel", { creature: name })), ...gbPaceRoll(pace, helped) };
}

/** The GM's side of that: the same ownership check a craft gets, and the body asked again. */
async function gbOnHarvestRequest(data, senderId = null) {
  if (data?.kind !== GB_HARVEST_REQUEST) return;
  const asked = await gbFromRequest(data, senderId);
  if (!asked) return;
  const { actor: butcher, user } = asked;
  // Every request is answered (v0.124.0), so the player's window for the
  // fallen can settle the row: done, it was cut (or nothing was left); not
  // done, the row looks again and may be rolled again.
  const answer = (done) => gbAnswerHarvest(user.id, data.creatureUuid, done);
  // A window left open after this world stopped playing harvesting (0.140.0):
  // its row settles, and the player is told why (0.143.0).
  if (gbHarvestOff()) { gbTellUser(user.id, "warn", "Plays.Off.Harvest"); answer(false); return; }
  const creature = await fromUuid(data.creatureUuid);
  // An NPC only (0.153.0): a socket can name a player's own character.
  if (creature?.type !== "npc") { answer(false); return; }
  const open = gbHarvestOpenTo(gbHarvestState(creature, user));
  if (open !== "ok") {
    gbTellUser(user.id, "warn", GB_HARVEST_REFUSED[open], { creature: creature.name });
    answer(false);
    return;
  }
  const skill = gbHarvestSkillKeys({ sw5e: gbIsSw5e(), all: true }).includes(data.skill) ? data.skill : "sur";
  // Always into the player's own pack. A pile by the body was somewhere they
  // had to go looking, and a remains actor on no map was nowhere at all.
  const into = "butcher";
  // Only named on the card, but still a character that exists: a socket can
  // carry anything.
  const helper = data.helperId ? game.actors.get(String(data.helperId)) : null;
  const helping = helper?.type === "character" && helper.id !== butcher.id ? helper : null;
  const picked = Array.isArray(data.picked) ? data.picked.map(String) : [];
  // The roll, hosted here for the player who asked (v0.123.0): an Epic Roll
  // when the table uses them, their own dice in it. Never a total the request
  // carries. One request a body at a time, so a second waits and finds what
  // the first left.
  return gbOneAtATime(`harvest-roll:${creature.uuid}`, async () => {
    // Asked again once it is this request's turn: a body locked, or a fight
    // begun, while it waited behind another is refused before anyone rolls.
    const now = gbHarvestOpenTo(gbHarvestState(creature, user));
    if (now !== "ok") { gbTellUser(user.id, "warn", GB_HARVEST_REFUSED[now], { creature: creature.name }); answer(false); return; }
    let body = creature;
    // Gear alone is picking it up, not a roll: the body's parts read only when one is ticked.
    const want = new Set(picked);
    const attempting = picked.some(k => k.startsWith("harvest:"))
      ? gbEaseByTools(gbHarvestOffer(creature).harvest.filter(h => want.has(`harvest:${h.name}`)), gbProficientTools(butcher)) : [];
    let total = null;
    if (attempting.length) {
      total = await gbRollSkillCheck({ ...gbHarvestCheck(butcher, skill, attempting, gbCreatureFacts(creature).name, data.pace, !!helping), requestedBy: user.id });
      if (total === null) { gbTellUser(user.id, "warn", "Roll.Empty"); answer(false); return; }
      // Asked again, fresh: the body may be gone, or taken, after a whole Epic Roll.
      body = await fromUuid(data.creatureUuid);
      if (!body) { gbTellUser(user.id, "warn", "Harvest.Call.Gone"); answer(false); return; }
      const still = gbHarvestOpenTo(gbHarvestState(body, user));
      if (still !== "ok") { gbTellUser(user.id, "warn", GB_HARVEST_REFUSED[still], { creature: body.name }); answer(false); return; }
    }
    const offered = total !== null && gbHarvestOffer(body).harvest.some(h => want.has(`harvest:${h.name}`));
    const made = await gbCommitHarvest(body, {
      butcher, skill, total, picked, into,
      helper: helping?.name ?? "",
      // How long they took, as the player chose it (only the card reads it).
      pace: data.pace
    });
    // Nothing left by the time it was cut (another's harvest took it): said, not silent.
    if (made) gbTellUser(user.id, "info", "Harvest.DeliveredPack", { creature: body.name, actor: butcher.name });
    // Cut and all of it spoiled is not the same: the card's own words, where this said nothing had been left to take.
    else if (offered) gbTellUser(user.id, "info", "Harvest.Card.Ruined", { creature: body.name, actor: butcher.name });
    else gbTellUser(user.id, "info", "Harvest.NothingLeft", { creature: body.name, actor: butcher.name });
    answer(true);
  });
}

/** The socket kind the GM's answer to a player's harvest travels as (v0.124.0). */
const GB_HARVEST_RESULT = "harvestResult";

/**
 * The GM's answer to a player's harvest request, to that player's client
 * (sockets never echo to the sender, and a GM asks nobody).
 *
 * @param {string} userId
 * @param {string} creatureUuid
 * @param {boolean} done  cut, or nothing left; else the row may be rolled again
 */
function gbAnswerHarvest(userId, creatureUuid, done) {
  if (!userId || userId === game.user?.id) return;
  game.socket.emit(GB_SOCKET, { kind: GB_HARVEST_RESULT, toUserId: userId, creatureUuid: String(creatureUuid ?? ""), done: !!done });
}

/** A player's client hearing that answer: only a GM's, only its own; every window for the fallen settles the row. */
function gbOnHarvestResult(data, senderId = null) {
  if (data?.kind !== GB_HARVEST_RESULT || data.toUserId !== game.user?.id) return;
  if (!game.users?.get?.(String(senderId ?? ""))?.isGM) return;
  for (const app of foundry.applications?.instances?.values?.() ?? []) {
    if (app instanceof GBHarvestFallen) app.settle(String(data.creatureUuid ?? ""), !!data.done);
  }
}

/**
 * The token this creature is standing on, when there is exactly one to use.
 *
 * A LINKED token is refused on purpose. Its actor is the sidebar actor, shared
 * by every token of that creature, so turning it into a pile would turn the
 * GM's named NPC into a pile everywhere it appears. An unlinked token carries
 * its own synthetic actor and is safe; that is the normal case for anything a
 * party kills.
 *
 * @param {Actor} creature
 * @returns {TokenDocument|null}
 */
function gbBodyToken(creature) {
  const token = creature?.token ?? creature?.getActiveTokens?.(false, true)?.[0] ?? null;
  if (!token) return null;
  return token.actorLink ? null : token;
}

/**
 * The pile already standing beside this creature, if one is.
 *
 * Two shapes, and the body itself is the one to prefer. A token that has been
 * turned into a pile IS the pile: the loot is on the map where the party is
 * looking, and no actor is created. The separate actor is what happens when
 * there is no token to use, and what every pile was before.
 *
 * @param {Actor} creature
 * @returns {Actor|null}
 */
function gbPileFor(creature) {
  const token = gbBodyToken(creature);
  if (token && game.itempiles?.API?.isValidItemPile?.(token)) return token.actor ?? null;

  const id = foundry.utils.getProperty(creature, `flags.${GB_ID}.remainsId`);
  return id ? game.actors.get(id) ?? null : null;
}

/**
 * The fight this body is in, if it is in one.
 *
 * Asked as "which encounter holds this token", not as `game.combats.active`.
 * That getter answers null until the tracker has marked an encounter active,
 * so a fight can be running, started and on round three and still read as no
 * fight at all -- which is exactly what happened the first time this was
 * driven, and the body opened itself mid-round.
 *
 * Its own encounter first, so a GM running two fights on two scenes opens
 * each field when that field's fight ends. The tracker's current encounter is
 * the fallback, for something killed during a fight it was never added to.
 *
 * @param {TokenDocument} token
 * @returns {Combat|null}
 */
function gbFightFor(token) {
  for (const combat of game.combats ?? []) {
    if (!combat.started) continue;
    if (combat.combatants.some(c => c.tokenId === token?.id)) return combat;
  }
  return game.combat?.started ? game.combat : null;
}

/**
 * Turn the body itself into something the party can go through.
 *
 * Nothing is copied and nothing is deleted: the pile's contents are the
 * creature's own inventory, with GB_BODY_FILTERS hiding the parts of a
 * statblock that are not loot. Reverting the token hands the creature back
 * whole, which is why this is preferred over building a second actor.
 *
 * @param {Actor} creature
 * @param {TokenDocument} token
 * @returns {Promise<boolean>} whether the body became a pile
 */
async function gbMakeBodyAPile(creature, token) {
  const api = game.itempiles?.API;
  if (!api?.turnTokensIntoItemPiles) return false;

  const combat = gbFightFor(token);
  const locked = gbBodyStartsLocked(!!combat);

  try {
    await api.turnTokensIntoItemPiles(token, {
      pileSettings: {
        // A CONTAINER, not a pile, and the difference is the whole of whether
        // locking works. Measured in a running world: with type "pile" the
        // locked and closed flags are written and then ignored -- Item Piles'
        // own isItemPileLocked answers false, the window opens, and a player
        // took a scimitar off a body mid-fight. With "container" both flags
        // are honoured. It costs nothing visually: the open/closed image
        // fields stay empty, so the token keeps the creature's own artwork
        // rather than turning into a chest.
        type: "container",
        locked,
        // A locked body is a shut one. Leaving it open-but-locked is a state
        // nothing in the fiction describes.
        closed: locked,
        // The body stays on the map after the last thing is taken. An empty
        // corpse vanishing the moment a party picks up a dagger is a worse
        // read of the room than one that stays where it fell.
        deleteWhenEmpty: false,
        overrideItemFilters: GB_BODY_FILTERS.map(f => ({ ...f })
        )
      }
    });
  } catch (err) {
    console.error("Angel's Emporium | turning the body into a pile failed:", err);
    return false;
  }

  // Which fight it belongs to, so the whole field opens at once when that
  // fight ends rather than one body at a time.
  if (locked && combat?.id) await token.setFlag(GB_ID, "lockedByCombat", combat.id);
  // Its magic, unidentified when the GM wants it so (unidentified-ui.js),
  // before the Appraiser looks, so it leaves those waiting.
  try { await gbVeilPile(token.actor); } catch (err) { console.warn("Angel's Emporium | could not make the body's magic unidentified:", err); }
  // Its gear, priced as it becomes a pile (the Appraiser, appraise-ui.js). A
  // failure costs the prices, never the pile.
  if (gbSetting("appraiseOnArrival", true)) {
    try { await gbAppraiseHolder(token.actor); } catch (err) { console.warn("Angel's Emporium | could not appraise the body:", err); }
  }
  return true;
}

/**
 * Fights whose bodies are being opened right now.
 *
 * Deleting an encounter fires `deleteCombat` AND `combatEnd`, and neither
 * handler awaits the other, so both swept the same tokens and the GM got the
 * same whisper twice. Clearing the flag as it goes is not enough: both runs
 * read it before either had written.
 */
const GB_OPENING = new Set();

/**
 * Open every body that fight left behind.
 *
 * @param {Combat} combat
 * @returns {Promise<number>}
 */
async function gbOpenBodiesOf(combat) {
  if (!gbResponsibleGM() || !combat?.id) return 0;
  if (GB_OPENING.has(combat.id)) return 0;
  GB_OPENING.add(combat.id);

  try {
    return await gbOpenBodies(combat);
  } finally {
    GB_OPENING.delete(combat.id);
  }
}

/**
 * The sweep itself, once it is known to be the only one running.
 *
 * @param {Combat} combat
 * @returns {Promise<number>}
 */
async function gbOpenBodies(combat) {
  const opened = [];
  for (const scene of game.scenes) {
    for (const token of scene.tokens) {
      if (foundry.utils.getProperty(token, `flags.${GB_ID}.lockedByCombat`) !== combat.id) continue;
      try {
        await token.update({
          [`flags.${GB_IP}.data.locked`]: false,
          [`flags.${GB_IP}.data.closed`]: false,
          // -= removes the key rather than leaving a null behind. A null is
          // harmless to read and still shows in the flag block forever.
          [`flags.${GB_ID}.-=lockedByCombat`]: null
        });
        opened.push(token.name);
      } catch (err) {
        console.error(`Angel's Emporium | could not open ${token.name}:`, err);
      }
    }
  }

  if (opened.length) {
    await ChatMessage.create({
      whisper: ChatMessage.getWhisperRecipients("GM"),
      content: `<div class="grand-bazaar-report">${gbCount("Harvest.Card.Opened", opened.length,
        { names: opened.join(", ") })}</div>`
    });
  }
  return opened.length;
}

/**
 * Make, or find, the pile that stands for this creature's remains.
 *
 * One pile per creature. A body dropped on defeat and then harvested should
 * end up with the gear and the materials in the same place, not in two piles a
 * step apart.
 *
 * @param {Actor} creature
 * @returns {Promise<Actor>}
 */
async function gbRemainsPile(creature) {
  const existing = gbPileFor(creature);
  if (existing) return existing;

  const pile = await Actor.create({
    name: gbT("Harvest.PileName", { creature: creature?.name ?? "" }),
    type: gbMerchantActorType(),
    img: creature?.img ?? "icons/environment/settlement/pile-bones.webp",
    flags: {
      [GB_IP]: { data: gbPileFlags({ entries: [] }, "loot", { locked: false }) },
      // The way back, so the pile's own window can offer the harvest.
      [GB_ID]: { remainsOf: creature?.uuid ?? "" }
    }
  });
  await creature.setFlag(GB_ID, "remainsId", pile.id);
  return pile;
}

/** Fights whose harvest call has been posted. Never cleared: see gbHarvestCallFor. */
const GB_CALLED = new Set();

/**
 * Call the party over to what a fight left: one public card, a Harvest button
 * per body that still has something to take.
 *
 * Players had only one way to a body, its Item Piles window, and that exists
 * only when Drop on defeat turned the body into a pile, which is off by
 * default. The card is a door that does not depend on it. Posted by one GM,
 * once: deleteCombat and combatEnd both fire for the same fight, and the ids
 * are kept, not cleared, because the second can arrive after the first has
 * finished posting.
 *
 * @param {Combat} combat
 * @returns {Promise<number>} how many bodies the card names
 */
/** A fight's bodies for the harvest call, each with who felled it and the GM's word so far. */
function gbFightBodiesToCall(combat) {
  const rows = [];
  for (const c of combat?.combatants ?? []) rows.push(gbHarvestCallRow(c));
  // And those that fell in it off its tracker (gbHoldForFight).
  for (const uuid of foundry.utils.getProperty(combat ?? {}, `flags.${GB_ID}.alsoFell`) ?? []) {
    const actor = gbFallenCreature(uuid);
    if (actor) rows.push(gbHarvestCallRow({ actor, token: fromUuidSync(uuid) }));
  }
  const felled = new Map(rows.map(r => [r.uuid, r.felledBy ?? ""]));
  const said = new Map(rows.map(r => [r.uuid, r.gm ?? ""]));
  return gbBodiesToCall(rows).map(b => ({ ...b, felledBy: felled.get(b.uuid) ?? "", gm: said.get(b.uuid) ?? "" }));
}

/**
 * Keep on an encounter a body its end would miss: one that fell while it ran
 * and is not on its tracker, never added to it or taken off it once dead. Its
 * end then calls the party to it with the rest (gbFightBodiesToCall), as a
 * death a fight holds is promised (gbFallenHeld).
 *
 * @param {Combat|null} combat
 * @param {TokenDocument|null} token
 */
async function gbHoldForFight(combat, token) {
  const scene = token?.parent;
  // Never a hidden one, or the GM setting out corpses where nobody is looking, as gbFallenHeld asks.
  if (!combat?.setFlag || !scene || token.hidden) return;
  if (![...(game.users ?? [])].some(u => !u.isGM && (scene.active || u.viewedScene === scene.id))) return;
  await gbOneAtATime(`also-fell:${combat.id}`, async () => {
    const kept = combat.getFlag(GB_ID, "alsoFell") ?? [];
    if (!kept.includes(token.uuid) && game.combats?.get?.(combat.id)) await combat.setFlag(GB_ID, "alsoFell", [...kept, token.uuid]);
  });
}

/** The running fight that holds this death though no tracker lists the creature, or null: see gbHoldForFight. */
function gbFightUnlisted(actor, token) {
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  const sceneOf = (c) => c?.scene?.id ?? c?.scene ?? null;
  const fights = all(game.combats);
  if (!actor || !token || fights.some(c => all(c?.combatants).some(cb => cb?.actor === actor || cb?.tokenId === token.id))) return null;
  return fights.find(c => c?.started && (sceneOf(c) === null || sceneOf(c) === token.parent?.id)) ?? null;
}

/** A combatant taken off a tracker: dead already, the fight keeps it (gbHoldForFight). */
function gbOnCombatantRemoved(combatant) {
  if (!gbResponsibleGM() || !gbSetting("harvestCall", true) || !combatant?.token) return null;
  const row = gbHarvestCallRow(combatant);
  return row.isNpc && row.dead ? gbHoldForFight(combatant.parent, combatant.token) : null;
}

/** Posts the harvest call for these bodies. `combat` may be a stand-in { flags } once the fight is gone (its rehearsal mark). */
function gbHarvestPoster(combat) {
  const rehearsal = !!foundry.utils.getProperty(combat ?? {}, `flags.${GB_ID}.rehearsal`);
  return async (list) => {
    // The world's first call links the players' guide (0.135.0); a rehearsal's never does.
    const link = rehearsal || typeof gbPlayersGuideLinkOnce !== "function" ? "" : await gbPlayersGuideLinkOnce("call");
    await ChatMessage.create(gbRehearsalMessage(combat, {
      speaker: { alias: GB_TITLE },
      ...gbHarvestCallCard(gbCount("Harvest.Call.Title", list.length), list, link)
    }));
  };
}

/** Marshal 0.15.0 puts this fight's questions on its own card (the owner's pick A): then the bodies are a row there, not a window. */
function gbMarshalHosts(combat) {
  try {
    const mod = game.modules?.get?.("the-marshal");
    return !!(mod?.active && typeof mod.api?.hostsAfterFight === "function" && mod.api.hostsAfterFight(combat));
  } catch { return false; }
}

async function gbHarvestCallFor(combat) {
  if (!gbResponsibleGM() || !combat?.id || !gbSetting("harvestCall", true)) return 0;
  if (GB_CALLED.has(combat.id)) return 0;
  GB_CALLED.add(combat.id);

  const bodies = gbFightBodiesToCall(combat);
  if (!bodies.length) return 0;

  const rehearsal = !!foundry.utils.getProperty(combat ?? {}, `flags.${GB_ID}.rehearsal`);
  const post = gbHarvestPoster(combat);
  // The GM says which first, when asked to and a body has no yes yet (0.145.0).
  if (gbHarvestCallPlan(bodies, { asks: !!gbSetting("harvestAsksGM", true), rehearsal }) === "ask") {
    // 0.176.0: Marshal's card asks instead (gbHarvestPart), with Let them harvest and Choose.
    if (gbMarshalHosts(combat)) return bodies.length;
    gbOpenHarvestGate({ from: "fight", key: combat.id, bodies, onCall: post });
    return bodies.length;
  }
  await post(bodies);
  return bodies.length;
}

/**
 * A harvest call's content and flags: a Harvest button per body that anyone
 * may press, each followed by who felled it when that is known. The flags
 * carry the bodies (harvestBodies) for the question every player is asked
 * (GBHarvestAsk), and their uuids as before (harvestCall).
 *
 * @param {string} title
 * @param {Array<{uuid: string, name: string, felledBy?: string}>} bodies
 * @returns {{content: string, flags: object}}
 */
function gbHarvestCallCard(title, bodies, guideLink = "") {
  const esc = (s) => foundry.utils.escapeHTML?.(s) ?? String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
  const list = (bodies ?? []).map(b => ({ uuid: String(b.uuid ?? ""), name: String(b.name ?? ""), felledBy: String(b.felledBy ?? "") }));
  return {
    content: `<div class="grand-bazaar-report gb-harvest-call">
      <div>${title}</div>
      <div class="gb-call-bodies">${list.map(b =>
        `<button type="button" class="gb-harvest-call-body" data-gb-body="${esc(b.uuid)}"><i class="fas fa-box-open"></i> ${esc(b.name)}</button>` +
        (b.felledBy ? `<span class="gb-call-felled">${esc(gbT("Harvest.Call.FelledBy", { name: b.felledBy }))}</span>` : "")
      ).join("")}</div>${guideLink}
    </div>`,
    flags: { [GB_ID]: { harvestCall: list.map(b => b.uuid), harvestBodies: list } }
  };
}

/** The bodies a harvest call names, as its flags carry them. */
function gbHarvestCallBodies(message) {
  const bodies = message?.getFlag?.(GB_ID, "harvestBodies");
  return Array.isArray(bodies) ? bodies.filter(b => b?.uuid) : [];
}

/** How long deaths outside a fight wait for others on the same scene, so a fireball makes one card. */
const GB_FALLEN_GATHER_MS = 1500;

/** Deaths outside a fight waiting to be called, by scene: { bodies, timer }. */
const GB_FALLEN = new Map();

/**
 * A creature that died with no fight on its scene, called as a fight's end
 * calls its bodies: a public card with a Harvest button anyone may press
 * (gbHarvestCallCard), and every player asked whether to harvest them
 * (gbOnHarvestCallPosted). The deaths on one scene a moment apart make one
 * card (GB_FALLEN_GATHER_MS). A fight running on the scene, or an encounter
 * the creature was set up in, holds it: that fight's end calls it
 * (gbHarvestCallFor). Never a hidden body, or a scene that is not active and
 * no player is viewing (the GM setting out corpses). The responsible GM's
 * client. Off with the Harvest calls setting.
 *
 * A death is asked once. A creature that is no companion is asked as it
 * falls, which happens once a death. A dead companion is asked again on every
 * effect that changes on it (gbOnMarkedDead), so that path passes `once`, and
 * the body remembers it was asked until it is healed (gbOnUpdatedActor).
 *
 * @param {Actor} actor
 * @param {{once?: boolean}} [options]
 * @returns {Promise<number>} 1 when the body was put on a card to come
 */
async function gbFallenCall(actor, { once = false } = {}) {
  if (!gbResponsibleGM() || !gbSetting("harvestCall", true) || actor?.type !== "npc") return 0;
  if (once && actor.getFlag?.(GB_ID, "standsOver")) return 0;
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  // A linked creature's token: the one on the scene the players are on.
  const tokens = actor.token ? [actor.token]
    : actor.getDependentTokens?.({ linked: true }) ?? (actor.getActiveTokens?.() ?? []).map(t => t.document);
  const token = tokens.find(t => t?.parent?.active) ?? tokens[0] ?? null;
  const scene = token?.parent ?? null;
  if (!token || !scene) return 0;
  if (once) await actor.setFlag?.(GB_ID, "standsOver", true);
  if (gbFallenHeld(actor, token)) {
    await gbHoldForFight(gbFightUnlisted(actor, token), token);
    return 0;
  }
  const entry = GB_FALLEN.get(scene.id) ?? { bodies: [], timer: null };
  if (!entry.bodies.some(b => b.uuid === token.uuid)) {
    entry.bodies.push({ uuid: token.uuid, name: String(token.name ?? actor.name ?? ""), token,
      felledBy: String(foundry.utils.getProperty(actor, `flags.${GB_ID}.felledByName`) ?? "") });
  }
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => gbFlushFallen(scene.id).catch(err =>
    console.error("Angel's Emporium | calling the fallen failed:", err)), GB_FALLEN_GATHER_MS);
  GB_FALLEN.set(scene.id, entry);
  return 1;
}

/**
 * Why a death outside a fight is not called now, or "" when it is: its token
 * gone or hidden, a fight holding it (one running on its scene or on none, or
 * an encounter it was set up in), nothing to take, or no player on its scene.
 * Asked as it falls and again when the card goes out (gbFlushFallen), since a
 * fight can begin, or the token go, in between.
 *
 * @param {Actor} actor
 * @param {TokenDocument} token
 * @returns {string}
 */
function gbFallenHeld(actor, token) {
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  const scene = token?.parent ?? null;
  const tokens = scene?.tokens;
  const live = tokens?.get ? tokens.get(token.id) : all(tokens).find(t => t?.id === token?.id);
  if (!actor || !scene || !live) return "gone";
  if (token.hidden) return "hidden";
  const sceneOf = (c) => c?.scene?.id ?? c?.scene ?? null;
  const held = (c) => all(c?.combatants).some(cb => cb?.actor === actor || cb?.tokenId === token.id)
    || (c?.started && (sceneOf(c) === null || sceneOf(c) === scene.id));
  if (all(game.combats).some(held)) return "fighting";
  try {
    // A body waiting for the GM's word is still called: the GM is asked as it goes out (0.145.0).
    if (!gbHarvestDoorOpen(gbHarvestOpenTo(gbHarvestState(actor, null))) || !gbCanBeHarvested(actor)) return "nothing";
  } catch { return "nothing"; }
  if (!all(game.users).some(u => !u.isGM && (scene.active || u.viewedScene === scene.id))) return "unseen";
  return "";
}

/**
 * Post the cards for the deaths waiting (gbFallenCall), now: one scene's, or
 * every scene's. Each body is asked again (gbFallenHeld).
 *
 * @param {string|null} [sceneId]
 * @returns {Promise<number>} the cards posted
 */
async function gbFlushFallen(sceneId = null) {
  let posted = 0;
  for (const [id, entry] of [...GB_FALLEN]) {
    if (sceneId && id !== sceneId) continue;
    clearTimeout(entry.timer);
    GB_FALLEN.delete(id);
    // A fight begun since holds them now: its end calls them.
    for (const b of entry.bodies) await gbHoldForFight(gbFightUnlisted(b.token?.actor, b.token), b.token);
    const bodies = entry.bodies.filter(b => !gbFallenHeld(b.token?.actor, b.token))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(b => ({ ...b, gm: gbHarvestDecision(b.token?.actor) }));
    if (!bodies.length) continue;
    // The GM says which first, when asked to and a body has no yes yet (0.145.0).
    if (gbHarvestCallPlan(bodies, { asks: !!gbSetting("harvestAsksGM", true) }) === "ask") {
      gbOpenHarvestGate({ from: "fallen", key: `${id}-${Date.now()}`, bodies, onCall: gbPostFallenCard });
      continue;
    }
    await gbPostFallenCard(bodies);
    posted++;
  }
  return posted;
}

/**
 * Whether a body on a harvest call's list is hidden from the players: its
 * token, as the list carries it or as its uuid finds it.
 *
 * @param {{uuid?: string, hidden?: boolean, token?: object}} body
 * @returns {boolean}
 */
function gbBodyHidden(body) {
  if (body?.hidden || body?.token?.hidden) return true;
  let doc = null;
  try { doc = body?.uuid ? fromUuidSync(body.uuid) : null; } catch { doc = null; }
  return !!(doc?.hidden || doc?.token?.hidden);
}

/** The card a death outside a fight posts, for these bodies (and from the Bodies window, 0.147.0). */
async function gbPostFallenCard(list) {
  // Hidden bodies are never named on the public card (0.153.0).
  list = (list ?? []).filter(b => !gbBodyHidden(b));
  if (!list.length) return null;
  const link = typeof gbPlayersGuideLinkOnce === "function" ? await gbPlayersGuideLinkOnce("call") : "";
  await ChatMessage.create({ speaker: { alias: GB_TITLE }, ...gbHarvestCallCard(gbCount("Harvest.Call.Fallen", list.length), list, link) });
}

/**
 * The bodies within two squares of a player's own character tokens on the
 * scene they are looking at (GB_HARVEST_NEAR_REACH), nearest first: what their
 * Harvest button offers when nothing is targeted. Only a body within reach is
 * asked whether it is one; a hidden one never is, and a linked creature on two
 * tokens is one body.
 *
 * @param {User} user
 * @returns {Array<{uuid: string, name: string, squares: number}>}
 */
function gbNearBodiesOf(user = game.user) {
  const size = globalThis.canvas?.grid?.size ?? 100;
  const tokens = [...(globalThis.canvas?.tokens?.placeables ?? [])];
  const at = (d) => ({ x: d?.x, y: d?.y, width: d?.width, height: d?.height });
  const party = tokens.filter(t => t?.actor?.type === "character" && t.actor.testUserPermission?.(user, "OWNER")).map(t => at(t.document));
  if (!party.length) return [];
  const bodies = [];
  for (const t of tokens) {
    const actor = t?.actor;
    if (actor?.type !== "npc" || t.document?.hidden) continue;
    const uuid = actor.token?.uuid ?? actor.uuid;
    if (bodies.some(b => b.uuid === uuid)) continue;
    if (!party.some(p => gbSquaresApart(p, at(t.document), size) <= GB_HARVEST_NEAR_REACH)) continue;
    try {
      // A body waiting for the GM's word is offered: pressing it asks (0.145.0).
      if (!gbHarvestDoorOpen(gbHarvestOpenTo(gbHarvestState(actor, user))) || !gbCanBeHarvested(actor)) continue;
    } catch { continue; }
    bodies.push({ uuid, name: t.name ?? actor.name, ...at(t.document) });
  }
  return gbNearBodies(party, bodies, GB_HARVEST_NEAR_REACH, size);
}

/** Where the Harvest button's presses are among the bodies near: the next press, the next body. */
let gbNearCycle = { key: "", at: -1 };

/** The next body near a player, nearest first, then round again. */
function gbNextNearBody(user = game.user) {
  const near = gbNearBodiesOf(user);
  if (!near.length) return null;
  const key = near.map(b => b.uuid).join("|");
  gbNearCycle = { key, at: gbNearCycle.key === key ? (gbNearCycle.at + 1) % near.length : 0 };
  return near[gbNearCycle.at];
}

/**
 * One combatant, as gbBodiesToCall reads it. Dead means at 0 HP or marked
 * defeated, and a body at all: no prop, no shop, and no player's companion
 * still making death saves (see gbHarvestState), or the card would put a
 * Harvest button under a sidekick the party is about to heal.
 *
 * @param {Combatant} c
 * @returns {{uuid: string, name: string, isNpc: boolean, dead: boolean, harvestable: boolean}}
 */
function gbHarvestCallRow(c) {
  const actor = c?.actor ?? null;
  let harvestable = false;
  let facts = null;
  try {
    harvestable = !!actor && gbCanBeHarvested(actor);
    facts = actor ? gbHarvestState(actor, null) : null;
  } catch (err) { console.warn(`Angel's Emporium | could not read ${actor?.name} for the harvest call:`, err); }
  const hp = Number(foundry.utils.getProperty(actor, "system.attributes.hp.value"));
  const down = !!c?.defeated || (Number.isFinite(hp) && hp <= 0);
  // A body the GM closed is never called (0.145.0).
  const gm = actor ? gbHarvestDecision(actor) : "";
  if (gm === "no" || gm === "never") harvestable = false;
  // A body the GM hid is never named on the public card (0.153.0), as a death
  // outside a fight already is not (gbFallenHeld).
  if (c?.hidden || c?.token?.hidden) harvestable = false;
  return {
    uuid: c?.token?.uuid ?? actor?.uuid ?? "", name: c?.token?.name ?? actor?.name ?? "",
    isNpc: actor?.type === "npc",
    felledBy: String(foundry.utils.getProperty(actor, `flags.${GB_ID}.felledByName`) ?? ""),
    // As every door asks it (gbHarvestOpenTo), so the card never offers a
    // button that answers no.
    dead: down && !!facts?.body && !(facts.companion && !facts.markedDead),
    harvestable,
    gm
  };
}

/**
 * A button on the harvest call, pressed on whoever's screen it was pressed on.
 * The same three questions the body's own window asks: dead, out of the
 * fight, unlocked. The GM's client asks them again when the harvest arrives.
 *
 * @param {string} uuid  the body's token, or its actor when it had none
 */
function gbAnswerHarvestCall(uuid) {
  const creature = gbFallenCreature(uuid);
  if (!creature) { gbWarn("Harvest.Call.Gone"); return; }
  const open = gbHarvestOpenTo(gbHarvestState(creature, game.user));
  if (!gbHarvestDoorOpen(open)) { gbWarn(GB_HARVEST_REFUSED[open], { creature: creature.name }); return; }
  if (!gbCanBeHarvested(creature)) {
    // A body the killing blow left nothing on says why; one somebody already
    // took from was picked clean, whatever the blow did to the rest.
    const tried = [...(foundry.utils.getProperty(creature, `flags.${GB_ID}.partsTried`) ?? []),
      ...(foundry.utils.getProperty(creature, `flags.${GB_ID}.gearTaken`) ?? [])];
    const why = tried.length ? "" : gbCauseLine(gbCreatureFacts(creature).killedBy, [], gbHarvestOffer(creature).gone);
    if (why) gbInfo("Harvest.BurnedAway", { creature: creature.name, why });
    else gbInfo("Harvest.PickedClean", { creature: creature.name });
    return;
  }
  // The GM has not said yet: asked now, and the window opens on a yes (0.145.0).
  if (open === "ask") { gbAskHarvestPermit(uuid, creature); return; }
  gbOpenHarvest(creature);
}

/** The socket kinds of a player's ask to harvest a body, and the GM's answer (0.145.0). */
const GB_HARVEST_PERMIT = "harvestPermit";
const GB_HARVEST_PERMIT_ANSWER = "harvestPermitAnswer";

/** Bodies this client has asked about, by uuid, and when: one ask at a time. */
const GB_PERMIT_ASKED = new Map();

/**
 * A player's Harvest on a body the GM has not said yes or no to: the GM is
 * asked, once until answered or GB_CLAIM_WAIT_MS has passed, and the player
 * told so.
 *
 * @param {string} uuid  the body's token, or its actor
 * @param {Actor} creature
 * @returns {boolean} whether the GM was asked
 */
function gbAskHarvestPermit(uuid, creature) {
  const data = { creature: creature?.name ?? "" };
  if (Date.now() - (GB_PERMIT_ASKED.get(uuid) ?? 0) < GB_CLAIM_WAIT_MS) { gbInfo("Harvest.Permit.Asked", data); return false; }
  if (!gbAskGM(GB_HARVEST_PERMIT, { creatureUuid: uuid }, { asked: "Harvest.Permit.Asked", askedData: data })) return false;
  GB_PERMIT_ASKED.set(uuid, Date.now());
  return true;
}

/**
 * The GM's client hearing a player's ask: a yes or no already given answers
 * at once; otherwise the GM's window opens for that body.
 *
 * @param {{kind: string, creatureUuid: string, userId: string}} data
 * @param {string|null} senderId
 */
async function gbOnHarvestPermit(data, senderId = null) {
  if (data?.kind !== GB_HARVEST_PERMIT || !gbResponsibleGM()) return;
  const user = game.users?.get?.(senderId) ?? null;
  if (!user || user.isGM) return;
  const uuid = String(data.creatureUuid ?? "");
  const creature = gbFallenCreature(uuid);
  if (creature?.type !== "npc") return;
  const gm = gbHarvestDecision(creature);
  if (gm === "yes") return gbAnswerHarvestPermit(user.id, uuid, "yes");
  if (gm === "no" || gm === "never") return gbAnswerHarvestPermit(user.id, uuid, "no");
  gbOpenHarvestGate({ from: "player", key: `${user.id}-${uuid}`, askedBy: user.id,
    // The token's name, which is what the table sees (found live, 0.145.0).
    bodies: [{ uuid, name: creature.token?.name ?? creature.name, felledBy: String(foundry.utils.getProperty(creature, `flags.${GB_ID}.felledByName`) ?? "") }] });
}

/**
 * The GM's answer to a player's ask, to that player's client.
 *
 * @param {string} userId
 * @param {string} uuid
 * @param {"yes"|"no"|"later"} verdict
 */
function gbAnswerHarvestPermit(userId, uuid, verdict) {
  if (!userId || userId === game.user?.id) return;
  game.socket.emit(GB_SOCKET, { kind: GB_HARVEST_PERMIT_ANSWER, toUserId: userId, creatureUuid: String(uuid ?? ""), verdict });
}

/** A player's client hearing it: only a GM's, only its own. A yes opens the harvest window. */
function gbOnHarvestPermitAnswer(data, senderId = null) {
  if (data?.kind !== GB_HARVEST_PERMIT_ANSWER || data.toUserId !== game.user?.id) return;
  if (!game.users?.get?.(senderId)?.isGM) return;
  const uuid = String(data.creatureUuid ?? "");
  GB_PERMIT_ASKED.delete(uuid);
  if (data.verdict === "yes") { gbAnswerHarvestCall(uuid); return; }
  const name = gbFallenCreature(uuid)?.name ?? "";
  if (data.verdict === "later") gbInfo("Harvest.Gate.LaterTold", { creature: name });
  else gbWarn(GB_HARVEST_REFUSED.closed, { creature: name });
}

/**
 * The body a player's Harvest button offers: the first creature they have
 * targeted that is dead, out of its fight, unlocked and still has something
 * on it. A player's own door to a body, for any kill, in a fight or out of
 * one, with a pile or without: the call card scrolls away, the HUD and the
 * sheet are the GM's, and the pile's window exists only with Drop on defeat.
 *
 * @param {User} [user]
 * @returns {Actor|null}
 */
function gbTargetedBody(user = game.user) {
  return gbBodyAmong(user?.targets ?? [], user);
}

/**
 * The first of these tokens that is a body worth cutting for this user: the
 * targeted ones (gbTargetedBody), or the one under the mouse (gbHarvestKey).
 *
 * @param {Iterable<Token>} tokens
 * @param {User} user
 * @returns {Actor|null}
 */
function gbBodyAmong(tokens, user = game.user) {
  for (const token of tokens ?? []) {
    const actor = token?.actor ?? null;
    if (actor?.type !== "npc") continue;
    try {
      // Whether it is a body at all (no prop, no shop, no companion still
      // dying) is gbHarvestState's to say, so every door says the same.
      if (!gbHarvestDoorOpen(gbHarvestOpenTo(gbHarvestState(actor, user)))) continue;
      if (gbCanBeHarvested(actor)) return actor;
    } catch (err) {
      // One body a sheet cannot be read from never hides the next one.
      console.error("Angel's Emporium | reading a targeted body failed:", err);
    }
  }
  return null;
}

/**
 * Leave what a creature was carrying, the moment it goes down.
 *
 * Gear only, and deliberately. What a body is carrying is lying there for
 * anyone to pick up; what it is made of has to be cut out, which is the harvest
 * roll. A humanoid therefore drops its whole statblock and a dragon drops
 * nothing until somebody takes a knife to it.
 *
 * @param {Actor} creature
 * @returns {Promise<number>} how many things were left
 */
async function gbDropOnDefeat(creature) {
  await gbTryPlaceBookLoot(creature);
  // Read after its book loot is on it, so that lies in the pile with the rest.
  const facts = gbCreatureFacts(creature);
  const gear = gbCarriedLoot(facts.items);
  if (!gear.length) return 0;

  // Battered first, so the pile shows it: gear taken off a body is worth half
  // until somebody mends it. The GM can turn this off on its own. A harvest
  // book's find was never in the fight, and is left as it was found.
  if (gbSetting("batteredGear", true)) await gbBatterGear(creature, gear.filter(i => !i.getFlag?.(GB_ID, "bookLoot")));

  // The body itself, when there is a token to use. Nothing is copied: the
  // pile's contents are already the creature's own inventory, and the filters
  // keep its claws and its spell list out of the window. That leaves the loot
  // on the map where the party is looking, and leaves the actor directory
  // alone -- a campaign that kills two hundred things used to get two hundred
  // actors named after them, which is how a GM comes to turn this off.
  const token = gbBodyToken(creature);
  if (token && await gbMakeBodyAPile(creature, token)) {
    await creature.setFlag(GB_ID, "gearTaken", gear.map(i => i.id).filter(Boolean));
    await ChatMessage.create({
      speaker: { alias: creature.name },
      whisper: ChatMessage.getWhisperRecipients("GM"),
      content: `<div class="grand-bazaar-report">${gbCount("Harvest.Card.Dropped", gear.length,
        { creature: creature.name })}</div>`
    });
    return gear.length;
  }

  // No token, or a linked one. Fall back to a pile of its own and copy the
  // gear across, which is what every body did before tokens were used.
  const pile = await gbRemainsPile(creature);
  await pile.createEmbeddedDocuments("Item", gear.map(i => {
    // Read after battering, so the copies carry it too.
    const live = creature.items?.get?.(i.id) ?? i;
    const data = live.toObject ? live.toObject() : foundry.utils.deepClone(live);
    delete data._id;
    return data;
  }));
  // A named creature's magic, unidentified when the GM wants it so; never a
  // player's own creature's. A failure costs the veil, never the pile.
  try { if (!creature.hasPlayerOwner) await gbVeilPile(pile); } catch (err) { console.warn("Angel's Emporium | could not make the body's magic unidentified:", err); }
  // Written down, because the harvest window offers the same list and would
  // otherwise hand the party a second scimitar. Ids rather than a boolean, so
  // gear added to the body afterwards is still offered.
  await creature.setFlag(GB_ID, "gearTaken", gear.map(i => i.id).filter(Boolean));

  await ChatMessage.create({
    speaker: { alias: creature.name },
    whisper: ChatMessage.getWhisperRecipients("GM"),
    content: `<div class="grand-bazaar-report">${gbCount("Harvest.Card.Dropped", gear.length,
      { creature: creature.name })}</div>`
  });
  return gear.length;
}

/**
 * Mark an update that drops an NPC to nothing, on whichever client writes it.
 *
 * @param {Actor} actor
 * @param {object} changes
 * @param {object} options  the update's own, which every client receives
 */
function gbMarkDown(actor, changes, options) {
  if (actor?.type !== "npc" || !options) return;
  const after = foundry.utils.getProperty(changes, "system.attributes.hp.value");
  if (after === undefined) return;
  const before = foundry.utils.getProperty(actor, "system.attributes.hp.value");
  if (gbCrossedToZero(before, after)) options.grandBazaarDown = true;
  // Healed: a body's next death is a new one (gbFallenCall's `once`).
  else if (Number(before) <= 0 && Number(after) > 0) options.grandBazaarUp = true;
}

/**
 * An update has arrived: when it was a death, the responsible GM's client
 * places the body's book loot and, if asked, leaves its pile. Not awaited by
 * the hook, which has nothing to hold up.
 *
 * @param {Actor} actor
 * @param {object} changes
 * @param {object} options
 */
function gbOnUpdatedActor(actor, changes, options) {
  // A third failed death save is a companion dying (gbOnMarkedDead).
  if (foundry.utils.getProperty(changes, "system.attributes.death.failure") !== undefined) gbOnMarkedDead(actor);
  // Healed, from its sheet as much as by a spell: the next death is a new one,
  // with its own killer and cause (a sheet's hit points never pass through
  // dnd5e.preApplyDamage, where gbKilledByUpdate clears them).
  if (options?.grandBazaarUp && gbResponsibleGM()) {
    (async () => {
      GB_TALLIED.delete(String(actor?.uuid ?? actor?.id ?? ""));
      for (const key of ["standsOver", "tallied", "felledBy", "felledByName", "killedBy"]) {
        if (actor?.getFlag?.(GB_ID, key)) await actor.unsetFlag(GB_ID, key);
      }
    })().catch(err => console.warn("Angel's Emporium | forgetting a body's death failed:", err));
  }
  if (!options?.grandBazaarDown || !gbResponsibleGM()) return;
  gbOnCreatureDown(actor).catch(err =>
    console.error("Angel's Emporium | a creature going down failed:", err));
}

/**
 * A companion that fell dying has died: marked dead, or its third death save
 * failed. On the responsible GM, what any body gets when it falls, now: its
 * book loot and, if asked, its pile. Both are done at most once a body, so a
 * second mark changes nothing. A creature that is no companion was dealt with
 * when it fell.
 *
 * @param {Actor|Item|null} actor  an effect's parent, which may be an item
 */
function gbOnMarkedDead(actor) {
  if (actor?.type !== "npc" || !gbResponsibleGM()) return;
  const hp = Number(foundry.utils.getProperty(actor, "system.attributes.hp.value"));
  if (!Number.isFinite(hp) || hp > 0) return;
  let facts = null;
  try { facts = gbHarvestState(actor, null); } catch { return; }
  if (!facts.companion || !facts.markedDead) return;
  gbOnCreatureDown(actor, { marked: true }).catch(err =>
    console.error("Angel's Emporium | a companion's death failed:", err));
}

/**
 * A body's book loot (gbPlaceBookLoot), never at the cost of what comes after
 * it: a failure, or a world whose Foundry has not yet loaded harvest-book-ui.js,
 * is said in the console and Drop on defeat goes ahead.
 *
 * @param {Actor} creature
 */
async function gbTryPlaceBookLoot(creature) {
  try {
    if (typeof gbPlaceBookLoot === "function") await gbPlaceBookLoot(creature);
  } catch (err) {
    console.warn("Angel's Emporium | placing a body's book loot failed:", err);
  }
}

/**
 * A creature has gone down: its harvest book's loot onto the body, so any way
 * of looting it (Item Piles' own window, a pile, the harvest window) finds it;
 * then, when the GM asked for it, the body made a pile of what it carries.
 *
 * Not a player's companion as it falls (gbHarvestState): it is making death
 * saves, and its gear was battered and piled before anyone could heal it. Not
 * even one wearing Dead as it falls, which is stale (it was alive a moment
 * ago, and Foundry never takes Dead off a creature that is healed). Its turn
 * comes when it is marked dead (gbOnMarkedDead). A sheet that cannot be read
 * is read as no companion, as before the question.
 *
 * @param {Actor} actor
 * @param {{marked?: boolean}} [options]  marked: called by gbOnMarkedDead
 */
async function gbOnCreatureDown(actor, { marked = false } = {}) {
  let companion = false;
  try { companion = !!gbHarvestState(actor, null).companion; }
  catch (err) { console.warn("Angel's Emporium | reading a fallen creature failed:", err); }
  if (companion && !marked) return;
  // Book loot is for the harvest window and the pile: neither, no items (0.140.0).
  if (!gbHarvestOff() || gbSetting("dropOnDefeat", false)) await gbTryPlaceBookLoot(actor);
  // Counted for the character who felled it (gbTallyKill).
  try { await gbTallyKill(actor, { once: marked }); } catch (err) { console.warn("Angel's Emporium | counting a kill failed:", err); }
  // Outside a fight, called at once (gbFallenCall); in one, when it ends (gbHarvestCallFor).
  try { await gbFallenCall(actor, { once: marked }); } catch (err) { console.warn("Angel's Emporium | calling the party to a body failed:", err); }
  if (!gbSetting("dropOnDefeat", false) || gbPileFor(actor)) return;
  await gbDropOnDefeat(actor);
}

/**
 * Batter a body's ordinary gear: half its price and a word on its name, the
 * original of both kept on the item for a mend. See gbBatteredUpdate.
 *
 * @param {Actor} creature
 * @param {Item[]} gear
 */
async function gbBatterGear(creature, gear) {
  const updates = [];
  for (const item of gear) {
    const u = gbBatteredUpdate({ ...gbSalvageFacts(item), battered: item.getFlag?.(GB_ID, "battered") ?? null });
    if (u && item.id) updates.push({ _id: item.id, ...u });
  }
  if (updates.length) await creature.updateEmbeddedDocuments("Item", updates);
}

/**
 * Mark a hit's options with its largest damage type. dnd5e works out the
 * damage (dnd5e.calculateDamage) and then writes the hit points
 * (dnd5e.preApplyDamage) with the same options object, and midi-qol keeps
 * that object for its own preApplyDamage, even across the socket to the GM,
 * so the mark travels with the hit itself, never by which creature was last
 * hit. Never answers false: dnd5e would cancel the hit.
 *
 * @param {Actor} actor
 * @param {Array<{value: number, type?: string}>} damages
 * @param {object} options  the hit's own options, marked in place
 */
function gbRememberHit(actor, damages, options) {
  const type = gbLargestDamageType(damages);
  if (type && options && typeof options === "object") options.grandBazaarKilledBy = type;
}

/**
 * Write the killing blow into the same update as the hit points: when this
 * update drops a creature to 0, its cause is the mark on this hit's options; when it
 * brings one back above 0, a recorded cause goes. A blow with no damage type
 * that drops it clears the cause of an earlier death. A creature hit again
 * while down keeps the cause of the blow that dropped it. Never answers false.
 *
 * @param {Actor} actor
 * @param {object} updates  dnd5e's own update, which this adds to
 * @param {object} [options]  the hit's options, as gbRememberHit marked them
 */
function gbKilledByUpdate(actor, updates, options) {
  const type = String(options?.grandBazaarKilledBy ?? "");
  if (actor?.type !== "npc" || !updates) return;
  const after = updates["system.attributes.hp.value"] ?? foundry.utils.getProperty(updates, "system.attributes.hp.value");
  if (after === undefined) return;
  const before = foundry.utils.getProperty(actor, "system.attributes.hp.value");
  const had = (key) => foundry.utils.getProperty(actor, `flags.${GB_ID}.${key}`);
  if (gbCrossedToZero(before, after)) {
    if (type) updates[`flags.${GB_ID}.killedBy`] = type;
    // An untyped blow: a cause from an earlier death would be a lie.
    else if (had("killedBy")) updates[`flags.${GB_ID}.-=killedBy`] = null;
    // Who dealt it (gbFelledBy), or nobody: never the name from an earlier death.
    const by = gbFelledBy(actor, options);
    if (by) {
      updates[`flags.${GB_ID}.felledBy`] = by.uuid;
      updates[`flags.${GB_ID}.felledByName`] = by.name;
    } else if (had("felledBy")) {
      updates[`flags.${GB_ID}.-=felledBy`] = null;
      updates[`flags.${GB_ID}.-=felledByName`] = null;
    }
  } else if (Number(after) > 0) {
    if (had("killedBy")) updates[`flags.${GB_ID}.-=killedBy`] = null;
    if (had("felledBy")) {
      updates[`flags.${GB_ID}.-=felledBy`] = null;
      updates[`flags.${GB_ID}.-=felledByName`] = null;
    }
  }
}

/**
 * Who dealt a killing blow, when it was a player's character. midi-qol names
 * the attacker on the hit's own options (midi.sourceActorUuid), which reach
 * dnd5e.preApplyDamage with the damage; but it names the creature itself for
 * an over-time effect and for MidiQOL.applyTokenDamage, and that is nobody.
 * Without midi, or when it named the creature: whoever's turn it is in the
 * fight the creature is in, else in a running fight on its scene or on none
 * (v13 makes an encounter with no scene unless the GM links one); never the
 * creature itself, which can fall on its own turn.
 *
 * Only a player's character is named, as its token shows it and never when
 * hidden: the card is public, and a GM's "Hooded Stranger" is the villain on his
 * sheet.
 *
 * @param {Actor} actor  the creature dropping to 0
 * @param {object} [options]  the hit's options
 * @returns {{uuid: string, name: string}|null}
 */
function gbFelledBy(actor, options) {
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  const token = actor?.token ?? actor?.getActiveTokens?.()?.[0]?.document ?? null;
  const self = (who) => !who || who === actor || (!!actor?.uuid && who.uuid === actor.uuid);
  const named = (who, shown = null) => {
    if (!who?.hasPlayerOwner) return null;
    const tok = shown ?? who.token ?? who.getActiveTokens?.()?.[0]?.document ?? null;
    if (tok?.hidden) return null;
    return { uuid: String(who.uuid ?? ""), name: String(tok?.name ?? who.name ?? "") };
  };
  const uuid = String(options?.midi?.sourceActorUuid ?? "");
  if (uuid && uuid !== actor?.uuid) {
    let who = null;
    try { who = fromUuidSync(uuid); } catch { who = null; }
    if (who && !self(who)) return named(who);
  }
  const sceneId = token?.parent?.id ?? null;
  const sceneOf = (c) => c?.scene?.id ?? c?.scene ?? null;
  const fights = all(game.combats).filter(c => c?.started);
  const inIt = (c) => all(c?.combatants).some(cb => (token && cb?.tokenId === token.id) || cb?.actor === actor);
  const fight = fights.find(inIt) ?? fights.find(c => sceneOf(c) === null || sceneOf(c) === sceneId) ?? null;
  const turn = fight?.combatant ?? null;
  if (!turn || (token && turn.tokenId === token.id) || self(turn.actor)) return null;
  return named(turn.actor, turn.token ?? (turn.name ? { name: turn.name, hidden: !!turn.hidden } : null));
}

/**
 * Watch for things falling over, when the GM has asked us to.
 *
 * Off by default. A module that started leaving piles around somebody's
 * campaign uninvited would be a module they turned off.
 */
function gbRegisterHarvestHooks() {
  // How it died: the hit's types, then the update that drops it. Neither
  // handler returns anything, so neither can cancel the hit.
  Hooks.on("dnd5e.calculateDamage", (actor, damages, options) => { gbRememberHit(actor, damages, options); });
  Hooks.on("dnd5e.preApplyDamage", (actor, amount, updates, options) => { gbKilledByUpdate(actor, updates, options); });

  // A death is seen in preUpdateActor, the only moment the old hit points and
  // the new are both there to compare (by updateActor the document holds the
  // new ones: the first version compared zero with zero and never fired). But
  // that hook fires only on the client writing the update, which may be a
  // second GM's or a player's, so it marks the update and the responsible GM
  // acts when the update reaches it, as dnd5e's own damage numbers travel.
  Hooks.on("preUpdateActor", (actor, changes, options) => { gbMarkDown(actor, changes, options); });
  gbOnGMHook("updateActor", (actor, changes, options) => { gbOnUpdatedActor(actor, changes, options); });
  // The Dead status, put on or turned on: a companion dying (gbOnMarkedDead).
  Hooks.on("createActiveEffect", (effect) => { gbOnMarkedDead(effect?.parent); });
  Hooks.on("updateActiveEffect", (effect) => { gbOnMarkedDead(effect?.parent); });

  // A locked body says nothing on its own. Item Piles enforces the lock and
  // enforces it silently: clicking a body mid-fight opened no window, showed
  // no message and made no sound, which reads as the module being broken
  // rather than as the body being off limits. "Rattle" is its own word for
  // someone trying a locked container, and it carries the pile and the
  // character who tried it.
  Hooks.on("item-piles-rattleItemPile", (target, _flags, character) => {
    // The hook hands the ACTOR, and the flag is on the token document, which
    // is where the pile itself lives. Reading it off the actor answered
    // undefined every time and the message never fired.
    const doc = target?.token ?? target;
    const fight = foundry.utils.getProperty(doc, `flags.${GB_ID}.lockedByCombat`);
    if (!fight) return;   // locked by the GM for their own reasons; not ours to narrate
    gbInfo("Harvest.StillFighting", { creature: target?.name ?? "", actor: character?.name ?? "" });
  });

  // The fight is over, so the field is open. Both hooks, because a GM can end
  // an encounter by deleting it or by pressing the end button, and the two do
  // not fire the same thing.
  const opened = (combat) => gbOpenBodiesOf(combat).catch(err =>
    console.error("Angel's Emporium | opening the bodies failed:", err));
  Hooks.on("deleteCombat", opened);
  Hooks.on("combatEnd", opened);

  // The harvest call, after the bodies are opened. See gbHarvestCallFor.
  const call = (combat) => gbHarvestCallFor(combat).catch(err =>
    console.error("Angel's Emporium | the harvest call failed:", err));
  Hooks.on("deleteCombat", call);
  Hooks.on("combatEnd", call);
  gbOnGMHook("deleteCombatant", (combatant) => { Promise.resolve(gbOnCombatantRemoved(combatant)).catch(err => console.error("Angel's Emporium | keeping a body taken off the tracker failed:", err)); });
  // 0.176.0: with Marshal's one card on, the bodies are a row on it (gbHarvestPart) and its buttons come back here.
  Hooks.on("marshal.afterFight", (ask) => { try { gbHarvestPart(ask); } catch (err) { console.error("Angel's Emporium | the bodies' row on Marshal's card failed:", err); } });
  Hooks.on("marshal.afterFightPress", (press) => { try { gbHarvestPress(press); } catch (err) { console.error("Angel's Emporium | the bodies' row failed:", err); } });
  document.addEventListener("click", (event) => {
    const button = event.target?.closest?.(".gb-harvest-call-body");
    if (!button) return;
    event.preventDefault();
    gbAnswerHarvestCall(button.dataset.gbBody);
  });

  // Harvest the fallen: every player asked when a call arrives, the first to
  // say yes takes it (gbOnHarvestClaim), and every seat follows the card.
  Hooks.on("createChatMessage", (message) => {
    const failed = (err) => console.error("Angel's Emporium | asking about the fallen failed:", err);
    try { Promise.resolve(gbOnHarvestCallPosted(message)).catch(failed); } catch (err) { failed(err); }
  });
  Hooks.on("updateChatMessage", (message, changes) => {
    if (!foundry.utils.getProperty(changes ?? {}, `flags.${GB_ID}.claimedBy`)) return;
    try { gbOnHarvestCallUpdated(message); } catch (err) { console.error("Angel's Emporium | following the harvest call failed:", err); }
  });
  // A body changes under the window for the fallen: cut, unlocked, hidden, gone.
  Hooks.on("updateActor", (actor) => gbRedrawFallen(actor));
  Hooks.on("updateToken", (token) => gbRedrawFallen(token?.actor));
  // A body picked clean, drawn grey (0.146.0): after every redraw of a token,
  // and when the body's record or hit points change.
  Hooks.on("refreshToken", (token) => gbPaintSpent(token));
  // The Bodies window follows the scene's bodies (0.147.0).
  for (const hook of ["updateActor", "updateToken", "createToken", "deleteToken", "canvasReady"]) Hooks.on(hook, () => gbRedrawBodies());
  Hooks.on("updateActor", (actor) => gbRepaintSpentOf(actor));
  // Its Bloodsplats splat: bones while spent, back to what it was when healed.
  gbOnGMHook("updateActor", (actor) => { gbSyncSplats(actor).catch(err => console.warn("Angel's Emporium | the bones splat failed:", err)); });
  // And when it is marked dead or the mark taken off, which is an effect, not an actor update.
  for (const hook of ["createActiveEffect", "deleteActiveEffect"]) {
    Hooks.on(hook, (effect) => {
      if (effect?.parent?.documentName !== "Actor") return;
      gbSyncSplats(effect.parent).catch(err => console.warn("Angel's Emporium | the bones splat failed:", err));
    });
  }
  Hooks.on("updateToken", (token) => { if (token?.object) gbPaintSpent(token.object); });
  Hooks.on("deleteToken", (token) => gbRedrawFallen(token?.actor));

  // The body's own loot window, which is where a player already is when they
  // go through what something dropped. Their HUD will not open on a token they
  // do not own and its sheet is not theirs, so this is the one door they have.
  Hooks.on("getItemPileInventoryAppHeaderButtons", (app, buttons) => {
    try {
      const creature = gbHarvestCreatureOf(app?.actor);
      if (!creature || !gbCanBeHarvested(creature)) return;
      if (!gbHarvestDoorOpen(gbHarvestOpenTo(gbHarvestState(creature, game.user)))) return;
      // "Harvest", not the sheet's "Harvest and loot": this is the loot
      // window already, and the longer label ran off a GM's narrow title bar.
      buttons.unshift({
        label: "GRAND-BAZAAR.Harvest.PileButton", class: "gb-harvest-open", icon: "fas fa-box-open",
        // As every door goes: a body waiting for the GM's word asks (0.145.0).
        onclick: () => gbAnswerHarvestCall(creature.token?.uuid ?? creature.uuid)
      });
    } catch (err) {
      console.error("Angel's Emporium | the pile's harvest button failed:", err);
    }
  });
}

class GBHarvestDialog extends GBHarvestHbs(GBHarvestAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-harvest",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Harvest.Window", icon: "fas fa-knife-kitchen", resizable: true },
    position: { width: 560, height: 560 },
    classes: ["grand-bazaar", "gb-dialog", "gb-harvest"],
    actions: { make: GBHarvestDialog.#onMake, pick: GBHarvestDialog.#onPick, reach: GBHarvestDialog.#onReach, pace: GBHarvestDialog.#onPace }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/harvest.hbs" } };

  constructor(options = {}) {
    // A window per body: Pick parts on a second body opens beside the first,
    // where one id had the second take the first's place.
    const of = String(options.actor?.uuid ?? options.actor?.id ?? "").replace(/[^A-Za-z0-9_-]/g, "-");
    super(of ? { id: `grand-bazaar-harvest-${of}`, ...options } : options);
    this.creature = options.actor ?? null;
    /** Ticked by default: a GM opening this wants the obvious answer, not a form. */
    this.dropped = null;
    this.butcherId = null;
    /** Nobody by default: help is something a table decides to give. */
    this.helperId = "";
    /** Ten minutes, unless the table takes an hour or rushes it (GB_HARVEST_PACES). */
    this.pace = "usual";
    this.skill = "sur";
    /** Picked by hand: the butcher's best skill stops being chosen for them. */
    this.skillPicked = false;
    /** Told when this window sends a roll: the window for the fallen marks the row. */
    this.onSent = options.onSent ?? null;
    /** How the roll works, folded until opened, and kept open through a redraw. */
    this.howOpen = false;
  }

  /**
   * As tall as this body's parts (0.148.0): a creature's parts vary, and at a
   * fixed 560 the last line of a Valkyrie's sat under the button.
   */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFitToContent(this);
  }

  /** The chosen character's bonus in the chosen skill, for colouring the DCs. */
  get bonus() {
    const who = game.actors.get(this.butcherId);
    return Number(foundry.utils.getProperty(who, `system.skills.${this.skill}.total`)) || 0;
  }

  async _prepareContext() {
    const facts = gbCreatureFacts(this.creature);
    // Less what fell off it and what somebody has already tried to cut.
    const taken = gbHarvestOffer(this.creature, facts);
    // Player characters only, the one on the selected token first, then the
    // one this user plays: not the first of thirty-six shops the directory
    // happens to list. See gbButcherChoices.
    const people = gbCharacterRows(game.user);
    const chosen = canvas?.tokens?.controlled?.[0]?.actor?.id ?? game.user.character?.id ?? null;
    const butchers = gbButcherChoices(people, { firstId: chosen });
    this.butcherId ??= butchers[0]?.id ?? null;
    // A droid or construct in an SW5E world is salvaged, with Technology
    // (0.151.0); its type from its book page when its sheet names none.
    const sw5e = gbIsSw5e();
    const kind = gbHarvestFactsType(facts, gbFindBookEntry(gbHarvestBooks(), facts));
    const salvage = gbIsSalvage({ type: kind, sw5e });
    const skillKeys = gbHarvestSkillKeys({ type: kind, sw5e });
    if (!skillKeys.includes(this.skill)) this.skillPicked = false;
    if (!this.skillPicked) this.skill = gbBestHarvestSkill(game.actors.get(this.butcherId), skillKeys);
    const helpers = gbHelperChoices(people, this.butcherId);
    if (this.helperId && !helpers.some(h => h.id === this.helperId)) this.helperId = "";

    this.dropped ??= new Set([
      ...taken.carried.map(i => `carried:${i.id ?? i.name}`),
      ...taken.harvest.map(h => `harvest:${h.name}`)
    ]);

    return {
      creature: facts.name,
      howOpen: this.howOpen,
      // How it died, when that changed what it yields (gbApplyCause).
      cause: gbCauseLine(facts.killedBy, taken.harvest, taken.gone),
      // Both come off the sheet as keys, not words: dnd5e stores "med" and
      // "beast", and the window read "a med beast" at the top of it. The
      // system's own labels are the right source, and the key is kept as the
      // fallback so a homebrew type nobody registered still says something.
      kind: CONFIG.DND5E?.creatureTypes?.[facts.type]?.label
            ?? (facts.type || gbT("Harvest.Unknown")),
      size: CONFIG.DND5E?.actorSizes?.[facts.size]?.label ?? facts.size,
      cr: gbCrText(facts.cr),
      carried: taken.carried.map(i => ({
        key: `carried:${i.id ?? i.name}`, name: i.name,
        detail: gbMoneyText(i.system?.price?.value ?? 0),
        picked: this.dropped.has(`carried:${i.id ?? i.name}`)
      })),
      ...this.#harvestGroups(gbEaseByTools(taken.harvest, gbProficientTools(game.actors.get(this.butcherId))).map(h => ({
        key: `harvest:${h.name}`, name: h.name, dc: h.dc, rare: gbOwnDcPart(h), part: h.part, lore: h.lore || "",
        chance: gbHarvestChance(h.dc, this.bonus, this.#roll.advantage, this.#roll.disadvantage),
        chanceTone: gbChanceTone(gbHarvestChance(h.dc, this.bonus, this.#roll.advantage, this.#roll.disadvantage)),
        // The colour says how far out of reach it is for this character, which
        // is the number a player is actually weighing before they tick it.
        tone: h.dc <= this.bonus + 8 ? "ok" : h.dc <= this.bonus + 15 ? "warn" : "bad",
        detail: gbCount("Harvest.Each", h.qty, { price: gbGpText(h.priceGp) }),
        picked: this.dropped.has(`harvest:${h.name}`),
        // What a GM reads before pressing: a plain hide says nothing special,
        // but a fire hide is worth knowing about before it goes in the pile.
        carries: h.signature?.tier === "signature"
          ? gbT("Harvest.Carries", { elements: h.signature.elements.join(", ") })
          : "",
        // Said before the roll, so the player knows the tool counted.
        eased: h.eased ? gbT("Harvest.Eased", { by: h.eased.by, tool: gbToolLabel(h.eased.tool) }) : ""
      })), facts),
      butchers: butchers.map(b => ({ ...b, selected: b.id === this.butcherId })),
      helpers: helpers.map(h => ({ ...h, selected: h.id === this.helperId })),
      salvage,
      skills: skillKeys.map(k => ({
        key: k, label: CONFIG.DND5E.skills[k]?.label ?? k, selected: k === this.skill
      })),
      // How many parts the button is about to gamble on, which is not the same
      // as how many things are ticked: gear is never rolled for. A button that
      // said "Leave a pile of 4" and then rolled dice and produced two would be
      // lying about what pressing it does.
      rolling: taken.harvest.filter(h => this.dropped.has(`harvest:${h.name}`)).length,
      anatomy: taken.anatomy,
      nothing: !taken.carried.length && !taken.harvest.length,
      // Nothing because the blow left nothing: the cause line says so.
      burnedAway: !taken.carried.length && !taken.harvest.length && taken.gone.length > 0
        && !(foundry.utils.getProperty(this.creature, `flags.${GB_ID}.partsTried`) ?? []).length
        && !(foundry.utils.getProperty(this.creature, `flags.${GB_ID}.gearTaken`) ?? []).length,
      // Nothing left because it has all been taken, which is not the same
      // thing as a body that never had anything.
      pickedClean: !!(foundry.utils.getProperty(this.creature, `flags.${GB_ID}.partsTried`) ?? []).length ||
        !!(foundry.utils.getProperty(this.creature, `flags.${GB_ID}.gearTaken`) ?? []).length,
      chosen: this.dropped.size
    };
  }

  /**
   * The rows in the two groups the window shows: the common parts, under the
   * one DC the ticked ones share (gbSharedHarvestDC), and the rare parts, each
   * under its own. The facts are the creature's, read once for the render.
   */
  #harvestGroups(rows, facts) {
    const shared = gbSharedHarvestDC(rows.filter(r => r.picked));
    const tone = (dc) => (dc <= this.bonus + 8 ? "ok" : dc <= this.bonus + 15 ? "warn" : "bad");
    // The chance of meeting a DC with this butcher, at this pace and with a helper.
    const odds = (dc, roll = this.#roll) => {
      const chance = gbHarvestChance(dc, this.bonus, roll.advantage, roll.disadvantage);
      return { chance, chanceTone: gbChanceTone(chance) };
    };
    const common = rows.filter(r => !r.rare);
    // "Reach up to": one step per common part, easiest first. A step is lit
    // when exactly its parts are ticked.
    const ticked = new Set(common.filter(r => r.picked).map(r => r.key));
    const ladder = gbHarvestLadder(common, gbLadderPrefixes(facts));
    this.ladderKeys = ladder.at(-1)?.keys ?? [];
    // Each pace's odds against what is ticked: the shared DC, or the easiest
    // part when only rare ones are.
    const picked = rows.filter(r => r.picked);
    const target = shared?.dc ?? Math.min(...(picked.length ? picked : rows).map(r => Number(r.dc) || 0));
    const paces = GB_HARVEST_PACES.map(key => ({
      key, label: gbT(gbPaceLabelKey(key)), on: key === this.pace,
      ...odds(target, gbPaceRoll(key, !!this.helperId))
    }));
    return {
      harvest: rows,
      paces,
      common,
      rare: rows.filter(r => r.rare),
      shared: shared ? { ...shared, tone: tone(shared.dc), ...odds(shared.dc) } : null,
      ladder: ladder.length > 1
        ? ladder.map(s => ({ count: s.count, label: s.label, dc: s.dc, ...odds(s.dc),
            on: s.keys.length === ticked.size && s.keys.every(k => ticked.has(k)) }))
        : []
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const [name, field] of [["butcher", "butcherId"], ["skill", "skill"]]) {
      this.element.querySelector(`[name="${name}"]`)?.addEventListener("change", (event) => {
        const value = event.target.value;
        if (!value || value === this[field]) return;
        this[field] = value;
        if (field === "skill") this.skillPicked = true;
        this.render();
      });
    }
    // Its own listener: "Nobody" is an empty value, which the loop above skips.
    this.element.querySelector('[name="helper"]')?.addEventListener("change", (event) => {
      this.helperId = event.target.value ?? "";
      this.render();
    });
    // Every tick redraws the window, which would fold the note again.
    const how = this.element.querySelector(".gb-harvest-how");
    how?.addEventListener("toggle", () => { this.howOpen = how.open; });
  }

  /** What this pace and this helper ask of the roll (gbPaceRoll). */
  get #roll() {
    return gbPaceRoll(this.pace, !!this.helperId);
  }

  static #onPace(event, target) {
    const pace = target?.dataset?.pace;
    if (!GB_HARVEST_PACES.includes(pace)) return;
    this.pace = pace;
    this.render();
  }

  /** A reach step: tick the common parts up to it, untick the rest of them. */
  static #onReach(event, target) {
    const count = Number(target?.dataset?.count) || 0;
    (this.ladderKeys ?? []).forEach((key, i) => (i < count ? this.dropped.add(key) : this.dropped.delete(key)));
    this.render();
  }

  static #onPick(event, target) {
    const key = target?.dataset?.key;
    if (!key) return;
    if (target.checked) this.dropped.add(key); else this.dropped.delete(key);
    this.render();
  }

  static async #onMake() {
    // The window stays open while the roll is out, and with Dice So Nice that
    // is seconds: found live, a second press sent a second roll and a second
    // request. The GM's side refuses a double cut on its own; this stops the
    // second roll being made at all.
    if (this.busy) return;
    this.busy = true;
    const button = this.element?.querySelector('[data-action="make"]');
    if (button) button.disabled = true;
    try {
      await this.#make();
    } finally {
      this.busy = false;
      if (button?.isConnected) button.disabled = false;
    }
  }

  async #make() {
    const sent = await gbRollHarvest(this.creature, {
      butcherId: this.butcherId, skill: this.skill, helperId: this.helperId, pace: this.pace, picked: [...this.dropped]
    });
    if (sent) {
      this.onSent?.(sent);
      await this.close();
    }
  }
}

/**
 * The butcher's best of the harvest skills, Survival on a tie (playtest,
 * 0.130.0: a character with Nature +4 was set to Survival +1).
 *
 * @param {Actor|null} actor
 * @returns {string}
 */
function gbBestHarvestSkill(actor, keys = ["sur", "nat", "med"]) {
  let best = keys[0] ?? "sur";
  let top = -Infinity;
  for (const key of keys) {
    const total = Number(foundry.utils.getProperty(actor ?? {}, `system.skills.${key}.total`));
    if (Number.isFinite(total) && total > top) { best = key; top = total; }
  }
  return best;
}

/** Everything on a body, ticked: what its own window ticks when it opens. */
function gbAllHarvestPicks(taken) {
  return [...(taken?.carried ?? []).map(i => `carried:${i.id ?? i.name}`), ...(taken?.harvest ?? []).map(h => `harvest:${h.name}`)];
}

/**
 * One harvest of one body: the roll, then the commit (a GM's) or the request
 * (a player's), exactly as the body's own window makes it. Shared by that
 * window (GBHarvestDialog) and the window for the fallen (GBHarvestFallen).
 *
 * @param {Actor} creature
 * @param {{butcherId: string|null, skill?: string, helperId?: string, pace?: string, picked?: string[]|null}} choice
 *   picked: the window's keys; null ticks everything on the body (gbAllHarvestPicks)
 * @returns {Promise<{total: number|null}|null>} null when nothing was sent
 */
async function gbRollHarvest(creature, { butcherId = null, skill = "sur", helperId = "", pace = "usual", picked = null } = {}) {
  const facts = gbCreatureFacts(creature);
  const taken = gbHarvestOffer(creature);
  const want = new Set(picked ?? gbAllHarvestPicks(taken));
  const who = game.actors.get(butcherId) ?? null;
  const helper = helperId ? game.actors.get(helperId) ?? null : null;
  const attempting = gbEaseByTools(taken.harvest.filter(h => want.has(`harvest:${h.name}`)), gbProficientTools(who));
  const gear = taken.carried.filter(i => want.has(`carried:${i.id ?? i.name}`));
  if (!attempting.length && !gear.length) return null;

  // A GM who is not the one whose client writes sends it as a player does
  // (0.153.0): cut on two GMs' clients at once, one body's lock held on each
  // and so on neither, and the same parts could be cut twice.
  const sends = !game.user.isGM || !gbResponsibleGM();
  // A player always needs a character: it is who the GM checks they own.
  if (!who && (attempting.length || sends)) { gbWarn("Harvest.NoButcher"); return null; }
  // And a GM to send it to, or the roll is spent for nothing.
  if (sends && !game.users?.activeGM) { gbWarn("Haggle.NoGm"); return null; }

  const keys = [...want];
  // A player's harvest goes to the GM unrolled (v0.123.0): the GM's client
  // hosts the roll, an Epic Roll when the table uses them (only a GM can
  // conclude one), with the player's own dice in it, and then cuts.
  if (sends) {
    gbRequestHarvest(creature, who, skill, keys, { helperId: helper?.id ?? "", pace });
    return { total: null, asked: true };
  }

  let total = null;
  if (attempting.length) {
    // A GM's roll goes to whoever owns the character, as every other check
    // here does: the Help action, and how long they take, as advantage or
    // disadvantage (gbHarvestCheck).
    total = await gbRollSkillCheck(gbHarvestCheck(who, skill, attempting, facts.name, pace, !!helper));
    if (total === null) { gbWarn("Haggle.RollEmpty"); return null; }
  }

  if (game.user.isGM) {
    const made = await gbCommitHarvest(creature, { butcher: who, skill, total, picked: keys, helper: helper?.name ?? "", pace });
    if (made) gbInfoCount("Harvest.Made", made, { creature: facts.name });
  }
  return { total };
}

/** The socket kind a player's "Harvest them" travels as. */
const GB_HARVEST_CLAIM = "harvestClaim";

/** How long the question lingers once someone else has taken the job, in ms. */
const GB_ASK_LINGER_MS = 4000;

/** Redraw any window for the fallen that lists this body, or one now gone. */
function gbRedrawFallen(actor) {
  for (const app of foundry.applications?.instances?.values?.() ?? []) {
    if (!(app instanceof GBHarvestFallen) || !app.rendered) continue;
    if (app.bodies.some(b => { const c = gbFallenCreature(b.uuid); return !c || c === actor; })) app.render();
  }
}

/** Companions counted on this client, by uuid, until healed: see gbTallyKill. */
const GB_TALLIED = new Set();

/**
 * The kills as the world keeps them (killTallyLog), for The Lorekeeper: its
 * saga and Deeds tell them (api.sagaRecords). Grand Bazaar shows none of it
 * since 0.142.0 (the owner: the tally is a Lorekeeper feature).
 */
function gbTallyLog() {
  const log = gbSetting("killTallyLog", []);
  return Array.isArray(log) ? log : [];
}

/**
 * Count a kill for the player's character who felled it (felledBy, see
 * gbFelledBy): who, the creature as its token is named, the scene, when. On
 * the responsible GM's client, one write at a time, so two deaths at once are
 * both kept. A dead companion is asked again on every effect that changes on
 * it, so that path passes `once` and the body remembers it was counted until
 * it is healed (gbOnUpdatedActor). Off with "Record kills for The Lorekeeper".
 *
 * @param {Actor} actor
 * @param {{once?: boolean}} [options]
 * @returns {Promise<object|null>} the kill counted
 */
async function gbTallyKill(actor, { once = false } = {}) {
  if (!gbResponsibleGM() || !gbSetting("killTally", true) || actor?.type !== "npc") return null;
  const by = String(foundry.utils.getProperty(actor, `flags.${GB_ID}.felledBy`) ?? "");
  if (!by) return null;
  if (once) {
    // Marked before the first await: two effects from one update (Dead and
    // Unconscious) arrive before the flag has made its round trip.
    const key = String(actor.uuid ?? actor.id ?? "");
    if (actor.getFlag?.(GB_ID, "tallied") || GB_TALLIED.has(key)) return null;
    GB_TALLIED.add(key);
    await actor.setFlag?.(GB_ID, "tallied", true);
  }
  // A linked creature's token: the one on the scene the players are on.
  const tokens = actor.token ? [actor.token]
    : actor.getDependentTokens?.({ linked: true }) ?? (actor.getActiveTokens?.() ?? []).map(t => t.document);
  const token = tokens.find(t => t?.parent?.active) ?? tokens[0] ?? null;
  const entry = {
    id: foundry.utils.randomID(), by,
    byName: String(foundry.utils.getProperty(actor, `flags.${GB_ID}.felledByName`) || by),
    // A creature the GM kept hidden is not named to the players who read this.
    creature: token?.hidden ? gbT("Tally.Unseen") : String(token?.name ?? actor.name ?? ""),
    scene: String(token?.parent?.navName || token?.parent?.name || ""),
    at: Date.now(),
    // For the saga: the killing blow's element, the creature's kind, and
    // whether it was a great foe (legendary, or a named individual).
    cause: String(foundry.utils.getProperty(actor, `flags.${GB_ID}.killedBy`) ?? ""),
    kind: String(gbHarvestType(actor.system?.details?.type?.value, actor.system?.details?.type?.custom)?.type ?? ""),
    ...(() => {
      // A named individual: a linked creature (the world's own, as a harvest's
      // trophy reads it), or a legendary one its GM renamed. A great one:
      // legendary. A token-name randomiser never makes a wolf a hero.
      const linked = !actor.isToken;
      const legendary = Number(actor.system?.resources?.legact?.max) > 0;
      const renamed = gbIsRenamed(token?.name ?? actor.name, actor.prototypeToken?.name ?? actor.name);
      return { great: linked || (renamed && legendary) ? "named" : legendary ? "legendary" : false };
    })()
  };
  await gbOneAtATime("kill-tally", () => game.settings.set(GB_ID, "killTallyLog", [...gbTallyLog(), entry]));
  // A great foe felled is sung of town to town (word travels).
  try { await gbWordFromKill(entry, token); } catch (err) { console.warn("Angel's Emporium | word of the kill:", err); }
  return entry;
}

/** A body's actor from the uuid a harvest call carries: its token's, or itself. */
function gbFallenCreature(uuid) {
  let doc = null;
  try { doc = uuid ? fromUuidSync(uuid) : null; } catch { doc = null; }
  if (!doc) return null;
  return doc.actor ?? (doc.documentName === "Actor" || (typeof Actor === "function" && doc instanceof Actor) ? doc : null);
}

/** An open window by its id, when Foundry has it. */
function gbOpenWindow(id) {
  return foundry.applications?.instances?.get?.(id) ?? null;
}

/**
 * A harvest call has arrived: a player who has a character to send is asked
 * whether to harvest the bodies (GBHarvestAsk). Never a GM, whose card it is,
 * and never a rehearsal's card.
 *
 * @param {ChatMessage} message
 * @returns {GBHarvestAsk|null}
 */
function gbOnHarvestCallPosted(message) {
  if (!game.user || game.user.isGM) return null;
  if (message?.getFlag?.(GB_ID, "rehearsal") || message?.getFlag?.(GB_ID, "claimedBy")) return null;
  if (!gbHarvestCallBodies(message).length) return null;
  if (!gbCharacterRows(game.user).some(r => r.owned && !r.isShop && !r.isPile)) return null;
  return new GBHarvestAsk({ messageId: message.id }).render(true);
}

/**
 * "Harvest them": asked of the GM, who decides who was first (gbOnHarvestClaim).
 *
 * @returns {boolean} whether it was asked
 */
function gbClaimHarvest(messageId) {
  if (!messageId) return false;
  return gbAskGM(GB_HARVEST_CLAIM, { messageId });
}

/** How long a pressed Harvest them waits for the GM before it can be pressed again, in ms. */
const GB_CLAIM_WAIT_MS = 8000;

/**
 * The GM's side: the first claim on a harvest call is written on the card
 * (claimedBy), and every seat follows the card (gbOnHarvestCallUpdated). One
 * claim at a time, so two players pressing together cannot both win; a
 * player with no character to send never does.
 *
 * @param {{kind: string, messageId: string, userId: string}} data
 */
async function gbOnHarvestClaim(data, senderId = null) {
  if (data?.kind !== GB_HARVEST_CLAIM || !gbResponsibleGM()) return;
  const id = String(data.messageId ?? "");
  await gbOneAtATime(`harvest-claim:${id}`, async () => {
    const message = game.messages?.get(id);
    if (!message || message.getFlag?.(GB_ID, "claimedBy") || !gbHarvestCallBodies(message).length) return;
    // Whoever really pressed it: the user Foundry names, not the message's own word.
    const user = game.users?.get?.(String(senderId ?? ""));
    if (!user || user.isGM) return;
    const rows = gbCharacterRows(user).filter(r => r.owned && !r.isShop && !r.isPile);
    if (!rows.length) return;
    await message.setFlag(GB_ID, "claimedBy", { userId: user.id, name: String(user.character?.name ?? rows[0].name ?? user.name ?? "") });
  });
}

/**
 * A harvest call was claimed: the one who claimed it gets the window for the
 * fallen; everyone else's question says who did, then closes itself.
 *
 * @param {ChatMessage} message
 * @returns {"harvest"|"told"|null}
 */
function gbOnHarvestCallUpdated(message) {
  const claim = message?.getFlag?.(GB_ID, "claimedBy");
  if (!claim || !game.user || game.user.isGM) return null;
  const ask = gbOpenWindow(`grand-bazaar-harvest-ask-${message.id}`);
  if (claim.userId === game.user.id) {
    ask?.close?.();
    if (!gbOpenWindow(`grand-bazaar-harvest-fallen-${message.id}`)) {
      new GBHarvestFallen({ messageId: message.id, bodies: gbHarvestCallBodies(message) }).render(true);
    }
    return "harvest";
  }
  if (ask) {
    ask.render();
    setTimeout(() => ask.close?.(), GB_ASK_LINGER_MS);
  }
  return "told";
}

/** How see-through a picked-clean body is drawn: a bit faded, never hidden (0.146.0). */
const GB_SPENT_ALPHA = 0.75;

/** The filter that drains a picked-clean body's colour; one on each client, shared by every body. */
let gbSpentFilter = null;

/**
 * A body with nothing left to harvest (0.146.0, the owner's look C of three):
 * dead, and marked picked clean by the harvest that took its last part. A body
 * the GM closed keeps its look (the owner's call): its HUD switch says so.
 *
 * @param {Token} token
 * @returns {boolean}
 */
function gbBodySpent(token) {
  const actor = token?.actor;
  if (actor?.type !== "npc" || gbHarvestOff()) return false;
  if (!foundry.utils.getProperty(actor, `flags.${GB_ID}.pickedClean`)) return false;
  const hp = Number(foundry.utils.getProperty(actor, "system.attributes.hp.value"));
  return (Number.isFinite(hp) && hp <= 0) || !!actor.statuses?.has?.(CONFIG.specialStatusEffects?.DEFEATED ?? "dead");
}

/**
 * Draw a token grey and a little faded while its body is spent, and as itself
 * again when not. Only how it is drawn on this screen: the token's own data is
 * never touched, and Foundry's alpha (a hidden token's half) is kept under ours.
 *
 * @param {Token} token
 */
function gbPaintSpent(token) {
  const mesh = token?.mesh;
  if (!mesh || mesh.destroyed) return;
  let spent = false;
  try { spent = gbBodySpent(token); } catch { spent = false; }
  const filters = mesh.filters ?? [];
  const others = filters.filter(f => !f?.gbSpent);
  const drawn = (Number(token.alpha) || 0) * (Number(token.document?.alpha ?? 1));
  if (spent) {
    if (!gbSpentFilter) {
      gbSpentFilter = new PIXI.ColorMatrixFilter();
      gbSpentFilter.desaturate();
      gbSpentFilter.gbSpent = true;
    }
    mesh.filters = [...others, gbSpentFilter];
    mesh.alpha = drawn * GB_SPENT_ALPHA;
  } else if (others.length !== filters.length) {
    mesh.filters = others.length ? others : null;
    mesh.alpha = drawn;
  }
}

/** Bone white, for the bones a picked-clean body's splat becomes. */
const GB_BONES_COLOUR = "#e8e0d0";

/**
 * A token's change for Monk's Bloodsplats (0.146.0, owner's pick "Bones"):
 * at this table players see a dead creature's splat, never its token, so a
 * spent body's splat becomes Bloodsplats' own bones picture, what it was kept
 * beside it; not spent (healed), it goes back. Null when nothing changes.
 *
 * @param {TokenDocument} token
 * @param {boolean} spent
 * @returns {object|null} the update
 */
function gbSplatUpdate(token, spent) {
  const before = token?.getFlag?.(GB_ID, "splatBefore") ?? null;
  if (spent) {
    if (before) return null;
    const was = (key) => foundry.utils.getProperty(token, `flags.monks-bloodsplats.${key}`) ?? null;
    return {
      "flags.monks-bloodsplats.bloodsplat-type": "bones",
      "flags.monks-bloodsplats.bloodsplat-colour": GB_BONES_COLOUR,
      [`flags.${GB_ID}.splatBefore`]: { type: was("bloodsplat-type"), colour: was("bloodsplat-colour") }
    };
  }
  if (!before) return null;
  const update = { [`flags.${GB_ID}.-=splatBefore`]: null };
  for (const [key, was] of [["bloodsplat-type", before.type], ["bloodsplat-colour", before.colour]]) {
    if (was) update[`flags.monks-bloodsplats.${key}`] = was;
    else update[`flags.monks-bloodsplats.-=${key}`] = null;
  }
  return update;
}

/**
 * Bring a body's splats into line with whether it is spent: only with Monk's
 * Bloodsplats on, and only on the GM's game that writes.
 *
 * @param {Actor} creature
 */
async function gbSyncSplats(creature) {
  if (!game.modules?.get?.("monks-bloodsplats")?.active || !gbResponsibleGM()) return;
  if (creature?.type !== "npc") return;
  const spent = gbBodySpent({ actor: creature });
  const tokens = creature.token ? [creature.token] : (creature.getDependentTokens?.() ?? []);
  for (const token of tokens) {
    const update = gbSplatUpdate(token, spent);
    if (update) await token.update(update);
  }
}

/** Every token of this body on the scene, painted again. */
function gbRepaintSpentOf(actor) {
  for (const token of actor?.getActiveTokens?.() ?? []) gbPaintSpent(token);
}

/**
 * Every creature's token on this scene, read for the Bodies window (0.147.0)
 * and sorted by gbSortBodies. The GM's window, so hidden ones count too.
 *
 * @param {Scene} [scene]
 * @returns {{waiting: object[], done: object[], clean: number, closed: number}}
 */
function gbBodiesOnScene(scene = globalThis.canvas?.scene) {
  const rows = [];
  const api = game.itempiles?.API;
  for (const token of scene?.tokens ?? []) {
    const actor = token?.actor;
    if (actor?.type !== "npc") continue;
    try {
      const state = gbHarvestState(actor, null);
      const hp = Number(state.hp);
      const pile = !!api?.isValidItemPile?.(token);
      rows.push({
        tokenId: token.id, uuid: token.uuid, name: String(token.name ?? actor.name ?? ""), hidden: !!token.hidden,
        felledBy: String(foundry.utils.getProperty(actor, `flags.${GB_ID}.felledByName`) ?? ""),
        dead: (Number.isFinite(hp) && hp <= 0) || !!state.markedDead,
        body: state.body, dying: !!(state.companion && !state.markedDead), gm: state.gm,
        offered: gbCanBeHarvested(actor), spent: !!foundry.utils.getProperty(actor, `flags.${GB_ID}.pickedClean`),
        pile, pileEmpty: pile ? !!api?.isItemPileEmpty?.(token) : true
      });
    } catch (err) {
      console.warn(`Angel's Emporium | could not read ${token?.name} for the Bodies window:`, err);
    }
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return gbSortBodies(rows, { asks: !!gbSetting("harvestAsksGM", true) });
}

/** The creatures in the sidebar the GM closed with Never this kind (0.147.0). */
function gbClosedKinds() {
  return [...(game.actors ?? [])].filter(a => a?.type === "npc" && gbHarvestDecision(a) === "never")
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/**
 * The Bodies window (0.147.0, the owner's look C of three: one compact row
 * each): how many bodies on this scene wait for the GM's word, with Decide;
 * how many are done, with Clear (asked first); how many kinds are closed,
 * named only when asked for, each with Open again.
 */
class GBBodiesWindow extends GBHarvestHbs(GBHarvestAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-bodies",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Bodies.Window", icon: "fas fa-skull", resizable: true },
    // Bounded, so a long list of closed kinds scrolls.
    position: { width: 360, height: 300 },
    classes: ["grand-bazaar", "gb-dialog", "gb-bodies"],
    actions: { decide: GBBodiesWindow.#onDecide, clear: GBBodiesWindow.#onClear, kinds: GBBodiesWindow.#onKinds, openKind: GBBodiesWindow.#onOpenKind }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/bodies.hbs" } };

  /** Whether the closed kinds are named (look C: only when asked for). */
  showKinds = false;

  async _prepareContext() {
    const scene = globalThis.canvas?.scene ?? null;
    const sorted = scene ? gbBodiesOnScene(scene) : { waiting: [], done: [], clean: 0, closed: 0 };
    const kinds = gbClosedKinds();
    return {
      noScene: scene ? "" : gbT("Bodies.NoScene"),
      // Nothing at all (0.155.0): one plain sentence, not three lines of none.
      empty: scene && !sorted.waiting.length && !sorted.done.length && !kinds.length ? gbT("Bodies.Empty") : "",
      // Nothing said plainly, not as a row of zeros (found live).
      waiting: { line: sorted.waiting.length ? gbCount("Bodies.Waiting", sorted.waiting.length) : gbT("Bodies.WaitingNone"),
        can: sorted.waiting.length > 0, label: gbT("Bodies.Decide") },
      done: { line: sorted.done.length ? gbCount("Bodies.Done", sorted.done.length, { clean: sorted.clean, closed: sorted.closed }) : gbT("Bodies.DoneNone"),
        can: sorted.done.length > 0, label: gbT("Bodies.Clear") },
      kinds: { line: kinds.length ? gbCount("Bodies.Kinds", kinds.length) : gbT("Bodies.KindsNone"), can: kinds.length > 0,
        label: gbT(this.showKinds ? "Bodies.HideKinds" : "Bodies.SeeKinds"), open: gbT("Bodies.OpenKind"),
        list: this.showKinds ? kinds.map(k => ({ id: k.id, name: k.name })) : [] }
    };
  }

  /** The GM's window (0.145.0) for the bodies that wait; its Call the party posts the card. */
  async decide() {
    const scene = globalThis.canvas?.scene ?? null;
    // A hidden body is never named on the public card (0.153.0).
    const waiting = gbBodiesOnScene(scene).waiting.filter(b => !b.hidden);
    if (!waiting.length) return null;
    return gbOpenHarvestGate({ from: "fallen", key: `scene-${scene?.id ?? ""}`, onCall: gbPostFallenCard,
      bodies: waiting.map(b => ({ uuid: b.uuid, name: b.name, felledBy: b.felledBy })) });
  }

  /** The done bodies' tokens off this scene, once the GM says so. Their creatures stay in the sidebar. */
  async clear() {
    const scene = globalThis.canvas?.scene ?? null;
    if (!scene) return 0;
    const { done, clean, closed } = gbBodiesOnScene(scene);
    if (!done.length) return 0;
    const yes = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.Bodies.Window", icon: "fas fa-skull" },
      content: `<p>${gbCount("Bodies.ClearConfirm", done.length, { clean, closed, scene: foundry.utils.escapeHTML?.(scene.name) ?? scene.name })}</p>`,
      rejectClose: false
    });
    if (!yes) return 0;
    await scene.deleteEmbeddedDocuments("Token", done.map(b => b.tokenId));
    gbInfoCount("Bodies.Cleared", done.length);
    if (this.rendered) this.render();
    return done.length;
  }

  /** A kind the GM closed, open again. */
  async openKind(id) {
    const kind = gbClosedKinds().find(k => k.id === id);
    if (!kind) return;
    await kind.unsetFlag(GB_ID, "harvestGM");
    if (this.rendered) this.render();
  }

  static #onDecide() {
    this.decide().catch(err => console.error("Angel's Emporium | opening the bodies to decide failed:", err));
  }

  static #onClear() {
    this.clear().catch(err => console.error("Angel's Emporium | clearing the bodies failed:", err));
  }

  static #onKinds() {
    this.showKinds = !this.showKinds;
    this.render();
  }

  static #onOpenKind(event, target) {
    this.openKind(target?.dataset?.id).catch(err => console.error("Angel's Emporium | opening a kind again failed:", err));
  }
}

/** The Bodies window, brought forward if it is open. Not gbOpenBodies, which opens a fight's bodies as piles. */
function gbOpenBodiesWindow() {
  return (gbOpenWindow("grand-bazaar-bodies") ?? new GBBodiesWindow()).render(true);
}

/** The Bodies window, drawn again when a body on the scene changes. */
let gbBodiesRedraw = null;
function gbRedrawBodies() {
  const win = gbOpenWindow("grand-bazaar-bodies");
  if (!win?.rendered) return;
  clearTimeout(gbBodiesRedraw);
  gbBodiesRedraw = setTimeout(() => { if (win.rendered) win.render(); }, 250);
}

/**
 * The GM's say on which bodies the party may harvest (0.145.0, the owner's
 * look B of three): after a fight, after a death outside one, or when a player
 * pressed Harvest on a body nobody has decided about. A row per body, ticked
 * to let the party harvest it, with Never this kind; then the card goes out
 * with the ticked bodies (or the player is answered). Not now decides nothing.
 */
class GBHarvestGate extends GBHarvestHbs(GBHarvestAppV2) {
  static DEFAULT_OPTIONS = {
    tag: "div",
    window: { title: "GRAND-BAZAAR.Harvest.Gate.Window", icon: "fas fa-box-open", resizable: true },
    // Bounded, so a long fight's bodies scroll and the buttons stay in view.
    position: { width: 400, height: 340 },
    classes: ["grand-bazaar", "gb-dialog", "gb-harvest-gate"],
    actions: { decide: GBHarvestGate.#onDecide, later: GBHarvestGate.#onLater, take: GBHarvestGate.#onTake, never: GBHarvestGate.#onNever }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/harvest-gate.hbs" } };

  constructor(options = {}) {
    const key = String(options.key ?? foundry.utils.randomID()).replace(/[^\w-]/g, "-");
    super({ id: `grand-bazaar-harvest-gate-${key}`, ...options });
    this.from = options.from ?? "fight";
    this.askedBy = options.askedBy ?? null;
    this.onCall = options.onCall ?? null;
    this.onClosed = options.onClosed ?? null;
    this.bodies = (options.bodies ?? []).filter(b => b?.uuid);
    this.choices = new Map(this.bodies.map(b => [b.uuid, { take: true, never: false }]));
    this.decided = false;
  }

  /** Tick or untick a body, or its whole kind: never unticks it, a tick takes never off. */
  setChoice(uuid, change = {}) {
    const choice = this.choices.get(uuid);
    if (!choice) return;
    Object.assign(choice, change);
    if (change.never) choice.take = false;
    if (change.take) choice.never = false;
  }

  async _prepareContext() {
    const taking = this.bodies.filter(b => this.choices.get(b.uuid)?.take).length;
    const asker = this.askedBy ? game.users?.get?.(this.askedBy) : null;
    const question = this.from === "player"
      // The player's character, as the table knows them (found live, 0.145.0).
      ? gbT("Harvest.Gate.Asked", { player: asker?.character?.name || asker?.name || "", creature: this.bodies[0]?.name ?? "" })
      : this.from === "fallen" ? gbCount("Harvest.Gate.Fallen", this.bodies.length)
        : this.bodies.length ? gbCount("Harvest.Gate.Question", this.bodies.length) : gbT("Harvest.Gate.Nobody");
    const confirm = this.from === "player"
      ? gbT(taking ? "Harvest.Gate.Let" : "Harvest.Gate.No")
      : taking ? gbT("Harvest.Gate.Call", { count: taking }) : gbT("Harvest.Gate.CloseAll");
    return {
      question,
      // Nobody to decide on (0.155.0): a sentence, and no Close them all for nothing.
      empty: !this.bodies.length,
      rows: this.bodies.map(b => ({
        uuid: b.uuid, name: b.name,
        felled: b.felledBy ? gbT("Harvest.Call.FelledBy", { name: b.felledBy }) : "",
        take: !!this.choices.get(b.uuid)?.take, never: !!this.choices.get(b.uuid)?.never
      })),
      neverLabel: gbT("Harvest.Gate.Never"),
      later: gbT("Harvest.Gate.Later"),
      confirm
    };
  }

  /** Keep what was chosen, then call the party to the ticked bodies, or answer the player. */
  async decide() {
    if (this.decided) return;
    this.decided = true;
    const calling = [];
    for (const b of this.bodies) {
      const choice = this.choices.get(b.uuid) ?? { take: true, never: false };
      const verdict = choice.never ? "never" : choice.take ? "yes" : "no";
      const creature = gbFallenCreature(b.uuid);
      if (!creature) continue;
      try { await gbDecideHarvest(creature, verdict); }
      catch (err) { console.error(`Angel's Emporium | keeping the GM's word on ${b.name} failed:`, err); }
      if (verdict === "yes") calling.push(b);
    }
    if (this.from === "player") {
      if (this.bodies[0]) gbAnswerHarvestPermit(this.askedBy, this.bodies[0].uuid, calling.length ? "yes" : "no");
    } else if (calling.length && this.onCall) {
      await this.onCall(calling);
    }
    if (this.rendered) await this.close();
  }

  /** Closed without a decision: a player who asked hears the GM will decide later. */
  _onClose(options) {
    super._onClose?.(options);
    try { this.onClosed?.(this.decided); } catch (err) { console.warn("Angel's Emporium | onClosed:", err); }
    if (this.decided || this.from !== "player" || !this.bodies[0]) return;
    this.decided = true;
    gbAnswerHarvestPermit(this.askedBy, this.bodies[0].uuid, "later");
  }

  static #onDecide() {
    this.decide().catch(err => console.error("Angel's Emporium | the harvest decision failed:", err));
  }

  static #onLater() {
    this.close();
  }

  static #onTake(event, target) {
    this.setChoice(target?.dataset?.uuid, { take: !!target?.checked });
    this.render();
  }

  static #onNever(event, target) {
    this.setChoice(target?.dataset?.uuid, { never: !!target?.checked, ...(target?.checked ? {} : { take: true }) });
    this.render();
  }
}

/** The GM's window for these bodies: one per fight, scene or player's ask; brought forward if open. */
function gbOpenHarvestGate(options = {}) {
  const win = new GBHarvestGate(options);
  const open = gbOpenWindow(win.id);
  if (open) { open.bringToFront?.(); return open; }
  return win.render(true);
}

/**
 * 0.176.0 (the owner's pick A): the bodies as a row on Marshal's card when a fight ends, in place of the window: Let them
 * harvest calls the party for all of them, Choose opens the window as before. Only when the GM would have been asked.
 */
function gbHarvestPart(ask) {
  const combat = ask?.combat;
  if (!gbResponsibleGM() || !combat?.id || !gbSetting("harvestCall", true) || !gbMarshalHosts(combat)) return;
  const rehearsal = foundry.utils.getProperty(combat ?? {}, `flags.${GB_ID}.rehearsal`) ?? null;
  const bodies = gbFightBodiesToCall(combat);
  if (!bodies.length || gbHarvestCallPlan(bodies, { asks: !!gbSetting("harvestAsksGM", true), rehearsal: !!rehearsal }) !== "ask") return;
  ask.parts.push({
    id: "harvest", module: GB_TITLE, title: gbT("Harvest.Part.Title"), line: gbCount("Harvest.Part.Line", bodies.length),
    buttons: [{ key: "all", label: gbCount("Harvest.Part.All", bodies.length), main: true }, { key: "choose", label: gbT("Harvest.Part.Choose") }],
    data: { key: combat.id, rehearsal, bodies: bodies.map(b => ({ uuid: b.uuid, name: b.name, felledBy: b.felledBy ?? "", hidden: !!b.hidden })) }
  });
}

/** A press on that row: the party is called (the GM's yes on every body), or the window opens and the row waits for its answer. */
function gbHarvestPress(press) {
  if (press?.part !== "harvest" || !press.data?.bodies?.length) return;
  const { key, bodies, rehearsal } = press.data;
  const post = gbHarvestPoster({ flags: { [GB_ID]: { rehearsal } } });
  press.result = new Promise(resolve => {
    const onCall = async (list) => { await post(list); resolve(gbCount("Harvest.Part.Called", list.length)); };
    const gate = new GBHarvestGate({ from: "fight", key, bodies, onCall, onClosed: (decided) => { if (!decided) resolve(null); } });
    if (press.key === "all") gate.decide().then(() => resolve(null), err => { console.error("Angel's Emporium | the harvest call failed:", err); resolve(null); });
    else gbOpenHarvestGate({ from: "fight", key, bodies, onCall, onClosed: (decided) => { if (!decided) resolve(null); } });
  });
}

/**
 * Every player's question when a harvest call arrives: "Do you want to
 * harvest 3 creatures?", each body with who felled it. The first to say yes
 * takes the job (gbClaimHarvest); after that it says who did.
 */
class GBHarvestAsk extends GBHarvestHbs(GBHarvestAppV2) {
  static DEFAULT_OPTIONS = {
    tag: "div",
    window: { title: "GRAND-BAZAAR.Harvest.Ask.Window", icon: "fas fa-box-open", resizable: true },
    position: { width: 380, height: 300 },
    classes: ["grand-bazaar", "gb-dialog", "gb-harvest-ask"],
    actions: { take: GBHarvestAsk.#onTake, leave: GBHarvestAsk.#onLeave }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/harvest-ask.hbs" } };

  constructor(options = {}) {
    super({ id: `grand-bazaar-harvest-ask-${options.messageId ?? ""}`, ...options });
    this.messageId = options.messageId ?? "";
  }

  async _prepareContext() {
    const message = game.messages?.get(this.messageId) ?? null;
    const bodies = gbHarvestCallBodies(message);
    const claim = message?.getFlag?.(GB_ID, "claimedBy") ?? null;
    const n = bodies.length;
    return {
      question: gbCount("Harvest.Ask.Question", n),
      bodies: bodies.map(b => ({ label: b.felledBy ? gbT("Harvest.Ask.Body", { name: b.name, by: b.felledBy }) : b.name })),
      take: gbCount("Harvest.Ask.Take", n),
      leave: gbCount("Harvest.Ask.Leave", n),
      claimed: claim ? gbCount("Harvest.Ask.Claimed", n, { name: claim.name }) : "",
      asked: !!this.asked
    };
  }

  static #onTake() {
    if (this.asked) return;
    if (!gbClaimHarvest(this.messageId)) return;
    this.asked = true;
    this.render();
    // No answer (the GM reloaded, the card went): pressable again.
    setTimeout(() => {
      if (!this.asked || game.messages?.get(this.messageId)?.getFlag?.(GB_ID, "claimedBy")) return;
      this.asked = false;
      if (this.rendered) this.render();
    }, GB_CLAIM_WAIT_MS);
  }

  static #onLeave() {
    this.close();
  }
}

/**
 * The window for the one who took the job: a row per body, with who felled
 * it. Roll: one roll for that body with everything on it ticked, at the usual
 * pace (gbRollHarvest). Pick parts: the body's own window, with the choices
 * made here carried into it. A body is rolled for once.
 */
class GBHarvestFallen extends GBHarvestHbs(GBHarvestAppV2) {
  static DEFAULT_OPTIONS = {
    tag: "div",
    window: { title: "GRAND-BAZAAR.Harvest.Fallen.Window", icon: "fas fa-box-open", resizable: true },
    position: { width: 480, height: 460 },
    classes: ["grand-bazaar", "gb-dialog", "gb-harvest-fallen"],
    actions: { roll: GBHarvestFallen.#onRoll, pick: GBHarvestFallen.#onPick }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/harvest-fallen.hbs" } };

  constructor(options = {}) {
    super({ id: `grand-bazaar-harvest-fallen-${options.messageId ?? foundry.utils.randomID()}`, ...options });
    this.bodies = (options.bodies ?? []).filter(b => b?.uuid);
    this.butcherId = null;
    this.helperId = "";
    this.skill = "sur";
    this.skillPicked = false;
    /** Rolled for, by uuid: the total, or null when only gear was taken. */
    this.rolled = new Map();
    this.busy = new Set();
  }

  async _prepareContext() {
    const people = gbCharacterRows(game.user);
    const chosen = globalThis.canvas?.tokens?.controlled?.[0]?.actor?.id ?? game.user?.character?.id ?? null;
    const butchers = gbButcherChoices(people, { firstId: chosen });
    this.butcherId ??= butchers[0]?.id ?? null;
    if (!this.skillPicked) this.skill = gbBestHarvestSkill(game.actors.get(this.butcherId));
    const helpers = gbHelperChoices(people, this.butcherId);
    if (this.helperId && !helpers.some(h => h.id === this.helperId)) this.helperId = "";
    return {
      butchers: butchers.map(b => ({ ...b, selected: b.id === this.butcherId })),
      helpers: helpers.map(h => ({ ...h, selected: h.id === this.helperId })),
      skills: gbHarvestSkillKeys({ sw5e: gbIsSw5e(), all: true }).map(k => ({ key: k, label: CONFIG.DND5E?.skills?.[k]?.label ?? k, selected: k === this.skill })),
      rows: this.bodies.map(b => this.#row(b))
    };
  }

  /** One body's row: who felled it, and whether it can be rolled for now. */
  #row(b) {
    const base = { uuid: b.uuid, name: b.name, felled: b.felledBy ? gbT("Harvest.Call.FelledBy", { name: b.felledBy }) : "" };
    if (this.rolled.has(b.uuid)) {
      const total = this.rolled.get(b.uuid);
      return { ...base, canRoll: false, done: true,
        status: total === "asked" ? gbT("Harvest.Fallen.Asked")
          : total === null ? gbT("Harvest.Fallen.Taken") : gbT("Harvest.Fallen.Rolled", { total }) };
    }
    const creature = gbFallenCreature(b.uuid);
    if (!creature) return { ...base, canRoll: false, status: gbT("Harvest.Call.Gone") };
    let open = "nobody";
    try { open = gbHarvestOpenTo(gbHarvestState(creature, game.user)); } catch { open = "nobody"; }
    if (open !== "ok") return { ...base, canRoll: false, status: gbT(GB_HARVEST_REFUSED[open] ?? "Harvest.Call.Gone", { creature: b.name }) };
    if (!gbCanBeHarvested(creature)) return { ...base, canRoll: false, status: gbT("Harvest.Fallen.Nothing") };
    const taken = gbHarvestOffer(creature);
    return { ...base, canRoll: true, status: gbT("Harvest.Fallen.Offers", { parts: taken.harvest.length, carried: taken.carried.length }) };
  }

  /**
   * The GM's answer to a row sent to be rolled (v0.124.0): done, it reads
   * Taken; not done (cancelled, set aside, refused, gone), the row looks again
   * and may be rolled again.
   *
   * @param {string} creatureUuid
   * @param {boolean} done
   */
  settle(creatureUuid, done) {
    const body = this.bodies.find(b => this.rolled.get(b.uuid) === "asked" && gbFallenCreature(b.uuid)?.uuid === creatureUuid)
      ?? this.bodies.find(b => this.rolled.get(b.uuid) === "asked" && creatureUuid.startsWith(`${b.uuid}.`));
    if (!body) return;
    if (done) this.rolled.set(body.uuid, null);
    else this.rolled.delete(body.uuid);
    if (this.rendered) this.render();
  }

  /** Roll for one body, once. */
  async rollFor(uuid) {
    if (!uuid || this.rolled.has(uuid) || this.busy.has(uuid)) return null;
    // Asked again: the row was drawn before a fight began on it, or a lock.
    const body = this.bodies.find(b => b.uuid === uuid);
    if (!body || !this.#row(body).canRoll) { this.render(); return null; }
    const creature = gbFallenCreature(uuid);
    if (!creature) return null;
    this.busy.add(uuid);
    let sent = null;
    try {
      sent = await gbRollHarvest(creature, { butcherId: this.butcherId, skill: this.skill, helperId: this.helperId, pace: "usual" });
      // A player's goes to the GM to roll (v0.123.0): no total here to show.
      if (sent) this.rolled.set(uuid, sent.asked ? "asked" : sent.total ?? null);
    } finally {
      this.busy.delete(uuid);
    }
    this.render();
    return sent;
  }

  /** The body's own window, with the choices made here. */
  pickFor(uuid) {
    const creature = gbFallenCreature(uuid);
    if (!creature) { gbWarn("Harvest.Call.Gone"); return null; }
    // A roll sent from the body's own window marks this row as sent too
    // (playtest, 0.130.0: the row still offered Roll while it was in flight).
    const win = new GBHarvestDialog({ actor: creature, onSent: (sent) => {
      this.rolled.set(uuid, sent?.asked ? "asked" : sent?.total ?? null);
      if (this.rendered) this.render();
    } });
    win.butcherId = this.butcherId;
    win.skill = this.skill;
    win.skillPicked = this.skillPicked;
    win.helperId = this.helperId;
    return win.render(true);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const [name, field] of [["butcher", "butcherId"], ["skill", "skill"], ["helper", "helperId"]]) {
      this.element?.querySelector(`[name="${name}"]`)?.addEventListener("change", (event) => {
        this[field] = event.target.value ?? "";
        if (field === "skill") this.skillPicked = true;
        this.render();
      });
    }
  }

  static #onRoll(event, target) {
    this.rollFor(target?.dataset?.uuid).catch(err => console.error("Angel's Emporium | rolling for a body failed:", err));
  }

  static #onPick(event, target) {
    this.pickFor(target?.dataset?.uuid);
  }
}

Object.assign(globalThis, {
  GB_FALLEN_GATHER_MS, GB_HARVEST_CLAIM, GBHarvestAsk, GBHarvestFallen, GBHarvestDialog,
  GBHarvestGate, GB_HARVEST_PERMIT, GB_HARVEST_PERMIT_ANSWER, GB_PERMIT_ASKED, GB_SPENT_ALPHA, GB_BONES_COLOUR, GBBodiesWindow,
  GB_HARVEST_REFUSED, GB_HARVEST_REQUEST, GB_CALLED, GB_OPENING
});

(globalThis.GB_RAN ??= new Set()).add("scripts/harvest-ui.js");
