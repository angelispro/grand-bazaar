/**
 * grand-bazaar | main.js
 *
 * Wiring: dependency checks, settings registration, and the two entry points.
 *
 * Item Piles is a hard requirement rather than a nice-to-have, because every
 * shop this module makes *is* an Item Piles merchant. If it is missing we stop
 * cleanly and say so once, rather than half-registering UI that will throw the
 * first time it is clicked.
 */

Hooks.once("init", () => {
  gbRegisterCountHelper();
  gbRegisterSettings();
  // The table colour (the shared look): after the menus above, so it is Settings' third row.
  gbRegisterTableColour();
  // Campaign themes (2026-11-26): the campaign dresses the shops, followed by itself since 0.172.1.
  gbRegisterCampaignLook();
  // The guide's @Bazaar buttons, and its cards' Open the guide (0.135.0).
  gbRegisterGuideLinks();
  // Harvest by key, for players and the GM: Configure Controls rebinds it.
  // Shift+H, because a bare H is Multi Token Edit's mirror.
  game.keybindings.register(GB_ID, "harvest", {
    name: "GRAND-BAZAAR.Keys.Harvest",
    hint: "GRAND-BAZAAR.Keys.HarvestHint",
    editable: [{ key: "KeyH", modifiers: ["Shift"] }],
    restricted: false,
    onDown: () => { gbHarvestKey(game.user); return true; }
  });
  // One channel for the module. Every client listens, each handler takes only
  // its own kind, and a request is judged by the user Foundry says sent it.
  for (const on of [gbOnTell, gbOnRollRequest, gbOnRollResult, gbOnHaggleRequest, gbOnHagglePushRequest, gbOnStealRequest, gbOnSellRequest,
    gbOnSaleRequest, gbOnCounterRequest, gbOnCommissionRequest, gbOnOrderRequest, gbOnCraftRequest, gbOnSalvageRequest, gbOnScribeRequest, gbOnStudyRequest, gbOnStudyNext,
    gbOnHarvestRequest, gbOnHarvestResult, gbOnHarvestClaim, gbOnHarvestPermit, gbOnHarvestPermitAnswer, gbOnClaimRequest, gbOnBountyRequest, gbOnTraderBountyRequest, gbOnSagaRecord, gbOnInkRestock]) {
    game.socket.on(GB_SOCKET, on);
  }
  gbRegisterRestockHooks();
  gbRegisterStudyHooks();
  gbRegisterStolenHooks();
  gbRegisterWantHooks();
  gbRegisterCommissionHooks();
  gbRegisterSheetMenu();
  gbRegisterUpgradeUndo();
  gbRegisterWantLookup();
  gbRegisterNoticeBoardHooks();
  gbRegisterArtControl();
  gbRegisterUnidentifiedLoot();
  gbRegisterJournalHooks();
  gbRegisterSchedulePartial();
  gbRegisterPricePartial();
  gbRegisterHagglePushHook();
  gbRegisterMarketHooks();
  gbRegisterJournalLootHooks();
  gbRegisterTavernHooks();
  gbRegisterOrderHooks();
  gbRegisterHarvestHooks();
  gbRegisterWorkbenchHooks();
  gbRegisterBenches();
  gbRegisterLoreHooks();
  // Trader bounties: the coin on a token, the kill counted, the strip in the shop.
  gbRegisterBountyHooks();
});

// An SW5E world's strings say credits (0.137.0), once Foundry has read them.
Hooks.once("i18nInit", () => gbCreditWordsAtInit());

Hooks.once("ready", () => {
  if (!game.modules.get("item-piles")?.active) {
    // One clear message. A GM who sees this needs to enable a module, not read
    // a stack trace, and repeating it per feature would just be noise.
    // Not gbError: this one names the module as the subject of the sentence
    // rather than as a prefix, and it is the one message a GM must not miss.
    ui.notifications.error(gbT("Main.ItemPilesRequired", { module: GB_TITLE }), { permanent: true });
    return;
  }

  // Item Piles on but not set up for dnd5e: said now, not at the first sale.
  // A moment after load, so Item Piles has read its own settings first.
  if (game.user?.isGM && gbResponsibleGM()) setTimeout(() => gbWarnItemPilesUnset(), 4000);

  // One-shot repair for shops written before we knew Item Piles requires a
  // `category` on every price modifier; without one their sheets do not open.
  // In "ready", not "init": at init there is no game.actors to walk and no
  // game.user to check, so the call silently did nothing and looked like the
  // fix not working.
  // 0.179.0: one GM writes, the responsible one, as every other ready-time write does; two GMs no longer both write.
  if (gbResponsibleGM()) {
    gbRepairPriceModifiers().catch(err => console.error("Angel's Emporium | repair failed:", err));
    // And the shopfronts that still introduce a keeper who was renamed after
    // the blurb was written.
    gbRepairShopfronts().catch(err => console.error("Angel's Emporium | shopfront repair failed:", err));
    // The removed AI reader's settings, a key among them, never left for players' clients.
    gbForgetAiSettings().catch(err => console.error("Angel's Emporium | could not forget the AI settings:", err));
    // Extra parts off where all three rules it replaced were off (0.154.0).
    gbCarryExtraParts().catch(err => console.error("Angel's Emporium | could not carry over Extra parts:", err));
  }

  // Said once per world, to one GM. Everything this module does is behind a
  // button that does not announce itself, so a world that has never been told
  // where to look is told once.
  // A new world is asked how much of the Bazaar it wants; one that had it
  // hears what is new (0.135.0). This replaced a one-off "new here?" notice.
  gbWelcome().catch(err => console.error("Angel's Emporium | the welcome failed:", err));

  globalThis.GrandBazaar.api = {
    generate: gbGenerateShop,
    restock: gbRestockShop,
    haggle: gbRequestHaggle,
    steal: gbRequestSteal,
    resetHaggling: gbResetHaggling,
    openDialog: (actor = null) => new GBShopDialog({ actor }).render(true),
    openImport: (actor) => new GBImportReview({ actor }).render(true),
    describeShop: (text) => new GBImportReview({ mode: "describe" }).render(true),
    settlement: gbGenerateSettlement,
    buildCatalog: gbBuildCatalog,
    themes: () => gbAllThemes(gbSetting("themeOverrides", {})),
    packs: gbAllPacks,
    // Another module's bench on a character's menu and at the Workbench (0.184.0): see benches.js.
    benches: GB_BENCHES_VERSION,
    // The ink ledger's beats on demand (0.163.0), GM only, nothing written:
    // motion.demo("buy"), motion.demo("haggle", { outcome, margin }), motion.demo("restock", { shop }).
    motion: { demos: GB_INK_DEMOS, demo: gbInkDemo },
    // Bounties for other modules (0.157.0): The Bestiary posts a creature's bounty from a token. GM only, like a
    // poster written by hand: the parts a creature yields, the boards, who can pay, and putting one up or down.
    // Trader bounties since version 2 (a shop posts and pays one; the kill is the proof): forToken, forCreature and all
    // read them for anyone, as rows of who pays, how much, what proves it and how many are waiting; coinOn and veil let
    // another module leave the coin to this one, or keep a creature's bounty from the players (see gbTraderBountyApi).
    bounties: {
      version: 2,
      ...gbTraderBountyApi(),
      parts: (actor) => { try { return [...new Set(gbHarvestOffer(actor, gbCreatureFacts(actor), { fresh: true }).harvest.map(r => r.part).filter(Boolean))]; } catch { return []; } },
      allParts: () => Object.keys(GB_PART_ICONS).sort(),
      boards: () => gbPostedBoards().map(j => ({ key: gbBoardSpec(j).key, name: j.name })),
      payers: () => gbShopsByTown().map(s => ({ uuid: s.uuid, name: s.name, town: s.town })).sort((a, b) => a.name.localeCompare(b.name)),
      post: async (key, { creature, part, perGp, payer = "", why = "", what = "" } = {}) => {
        if (!game.user?.isGM) return { error: "GM only" };
        const made = await gbAddHandPoster(key, { kind: "bounty", creature, part, perGp, payer, why, what });
        return made?.error ? { error: gbT(made.error) } : { id: made.poster.id, key };
      },
      remove: (key, id) => (game.user?.isGM ? gbRemoveHandPoster(key, id) : false)
    }
  };
  // On the module too (1.0.0), where another module looks for it, beside the
  // saga's hand-over (saga-records.js) that is already there.
  const mod = game.modules.get(GB_ID);
  if (mod) mod.api = { ...(mod.api ?? {}), ...globalThis.GrandBazaar.api };

  console.log(`${GB_TITLE} | ready`);
});

/**
 * A player's buttons, each only while it has something to open, so the
 * toolbar does not grow a button that opens an empty window for most of a
 * campaign.
 *
 * Harvest, while they target a body worth cutting (gbTargetedBody), named as
 * the token is, as the call card names it; or, with nothing targeted, while a
 * body lies within two squares of one of their characters (gbNearBodiesOf),
 * with a count when several do. Pressed, it decides then (gbPressHarvest): the
 * body targeted at that moment, else the next body near, since two wolves
 * read the same and the toolbar redraws only when its buttons would read
 * differently. It asks the body's questions again, as the call card's button
 * does: a fight can start between the toolbar drawing and the press.
 *
 * The forge ledger, while they have work at one: read only and showing only
 * their own jobs, because the alternative is asking the GM every session when
 * their sword is ready.
 *
 * @param {User} user
 * @returns {object[]} scene control tools
 */
function gbPlayerTools(user) {
  const tools = [];
  const body = typeof gbTargetedBody === "function" ? gbTargetedBody(user) : null;
  // Nothing targeted: the bodies within two squares of the player's own
  // characters (gbNearBodiesOf), the nearest first, the next press the next.
  const near = !body && typeof gbNearBodiesOf === "function" ? gbNearBodiesOf(user) : [];
  gbPlayerToolCount = near.length;
  if (body || near.length) {
    const name = body ? body.token?.name ?? body.name : near[0].name;
    tools.push({
      name: "grand-bazaar-harvest",
      title: near.length > 1 ? game.i18n.format("GRAND-BAZAAR.Tool.HarvestNear", { creature: name, count: near.length - 1 })
        : game.i18n.format("GRAND-BAZAAR.Tool.HarvestBody", { creature: name }),
      icon: "fas fa-box-open",
      button: true,
      visible: true,
      onChange: () => gbPressHarvest(user, body ? body.token?.uuid ?? body.uuid : near[0].uuid)
    });
  }
  if (gbOwnCommissions().length) {
    tools.push({
      name: "grand-bazaar-ledger",
      // The window's own name (playtest, 0.130.0): "At the forge" read oddly
      // for a scroll written by the character's own hand.
      title: "GRAND-BAZAAR.Window.Ledger",
      icon: "fas fa-clipboard-list",
      button: true,
      visible: true,
      onChange: () => gbOpenLedger()
    });
  }
  return tools;
}

/**
 * The Harvest button pressed: the body targeted now, else the next body near,
 * decided at the press, never by the button as drawn, which may be a target
 * ago (gbPlayerTools). Neither: the body it was drawn for, whose window says
 * why it is no longer one (cut clean, a fight begun).
 *
 * @param {User} user
 * @param {string} drawnFor  the uuid of the body the button was drawn for
 */
function gbPressHarvest(user, drawnFor) {
  const targeted = typeof gbTargetedBody === "function" ? gbTargetedBody(user) : null;
  if (targeted) return gbAnswerHarvestCall(targeted.token?.uuid ?? targeted.uuid);
  const next = typeof gbNextNearBody === "function" ? gbNextNearBody(user) : null;
  return gbAnswerHarvestCall(next?.uuid ?? drawnFor);
}

/**
 * The Harvest key (Shift+H unless rebound): the body under the mouse, else
 * what the toolbar's Harvest button would cut (gbPressHarvest's order: the
 * body targeted, else the next body near). With none, a word on how to reach
 * one rather than a window.
 *
 * @param {User} user
 */
function gbHarvestKey(user = game.user) {
  // Off in an SW5E world, or one that does not play harvesting, without a word:
  // the key does nothing there (0.137.0, 0.140.0).
  if (gbHarvestOff()) return;
  const hover = globalThis.canvas?.tokens?.hover ?? null;
  const hovered = hover ? gbBodyAmong([hover], user) : null;
  if (hovered) return gbAnswerHarvestCall(hover.document?.uuid ?? hovered.token?.uuid ?? hovered.uuid);
  const targeted = gbTargetedBody(user);
  if (targeted) return gbAnswerHarvestCall(targeted.token?.uuid ?? targeted.uuid);
  const next = gbNextNearBody(user);
  if (next) return gbAnswerHarvestCall(next.uuid);
  gbWarn("Harvest.Key.Nothing");
}

/** How many bodies the Harvest button offers, for the count drawn on it. */
let gbPlayerToolCount = 0;

/** What a player's toolbar last drew, as names and titles: see gbRefreshPlayerTools. */
let gbPlayerToolsDrawn = "";
let gbPlayerToolsTimer = null;

/** Remember what the toolbar drew. */
function gbNotePlayerTools(tools) {
  gbPlayerToolsDrawn = tools.map(t => `${t.name}:${t.title}`).join("|");
}

/**
 * Redraw a player's toolbar when what it would offer has changed: a target
 * taken or dropped, a body killed, cut clean or unlocked, a fight ended. Asked
 * on every hit point lost by anything targeted, so it waits a moment to answer
 * several at once and redraws only when the buttons would differ.
 */
function gbRefreshPlayerTools() {
  if (!game.user || game.user.isGM) return;
  clearTimeout(gbPlayerToolsTimer);
  gbPlayerToolsTimer = setTimeout(() => {
    gbPlayerToolsTimer = null;
    const now = gbPlayerTools(game.user).map(t => `${t.name}:${t.title}`).join("|");
    if (now !== gbPlayerToolsDrawn) ui.controls?.render({ reset: true });
  }, 10);
}

/**
 * Whether a document is, or stands on, a token this player has targeted. A
 * remains pile counts as the body it was made for: a linked body's loot lies
 * in a pile of its own, and unlocking that pile is what opens the body.
 */
function gbIsTargeted(doc) {
  if (!doc) return false;
  for (const token of game.user?.targets ?? []) {
    if (token?.document === doc || token?.actor === doc || token?.document?.actorId === doc?.id) return true;
  }
  const of = foundry.utils.getProperty(doc.actor ?? doc, `flags.${GB_ID}.remainsOf`);
  if (!of) return false;
  let body = null;
  try { body = fromUuidSync(of); } catch { body = null; }
  if (!body || body === doc || body === doc.actor) return false;
  // Asked of the body directly: a body is never itself a remains pile.
  for (const token of game.user?.targets ?? []) {
    if (token?.document === body || token?.actor === body || token?.document?.actorId === body?.id) return true;
  }
  return false;
}

Hooks.on("targetToken", (user) => { if (user === game.user) gbRefreshPlayerTools(); });
// A body near the party (gbNearBodiesOf): a token moved, came or went, a creature fell.
// A creature's token on the scene in view: moved, hidden, or unlocked by a flags-only update (gbOpenBodies).
Hooks.on("updateToken", (token, changes) => { if (token?.parent === canvas?.scene && (gbTouchesPlayerTools(token) || "x" in changes || "y" in changes || "hidden" in changes)) gbRefreshPlayerTools(); });
Hooks.on("createToken", () => gbRefreshPlayerTools());
Hooks.on("deleteToken", () => gbRefreshPlayerTools());
Hooks.on("updateActor", (actor) => { if (actor?.type === "npc") gbRefreshPlayerTools(); });
Hooks.on("canvasReady", () => gbRefreshPlayerTools());
// The count of bodies near, drawn on the Harvest button when there is more than one.
Hooks.on("renderSceneControls", (app, html) => {
  if (game.user?.isGM || gbPlayerToolCount < 2) return;
  const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element;
  const button = root?.querySelector?.('[data-tool="grand-bazaar-harvest"]');
  if (!button || button.querySelector(".gb-tool-count")) return;
  const count = document.createElement("span");
  count.className = "gb-tool-count";
  count.textContent = String(gbPlayerToolCount);
  button.append(count);
});
/** A document a player's Harvest button reads: a targeted body, or any creature, which may lie near. */
function gbTouchesPlayerTools(doc) {
  return gbIsTargeted(doc) || doc?.type === "npc" || doc?.actor?.type === "npc";
}
Hooks.on("updateActor", (actor) => { if (gbIsTargeted(actor)) gbRefreshPlayerTools(); });
Hooks.on("updateToken", (token) => { if (gbIsTargeted(token)) gbRefreshPlayerTools(); });
// Looting a body through Item Piles changes its items, not its flags.
Hooks.on("createItem", (item) => { if (gbTouchesPlayerTools(item?.parent)) gbRefreshPlayerTools(); });
Hooks.on("updateItem", (item) => { if (gbTouchesPlayerTools(item?.parent)) gbRefreshPlayerTools(); });
Hooks.on("deleteItem", (item) => { if (gbTouchesPlayerTools(item?.parent)) gbRefreshPlayerTools(); });
// The Dead status, which makes a companion a body, is an effect on the actor.
Hooks.on("createActiveEffect", (effect) => { if (gbTouchesPlayerTools(effect?.parent)) gbRefreshPlayerTools(); });
Hooks.on("updateActiveEffect", (effect) => { if (gbTouchesPlayerTools(effect?.parent)) gbRefreshPlayerTools(); });
Hooks.on("deleteActiveEffect", (effect) => { if (gbTouchesPlayerTools(effect?.parent)) gbRefreshPlayerTools(); });
// A fight ending lets the bodies near go; one starting holds them.
Hooks.on("updateCombat", () => gbRefreshPlayerTools());
Hooks.on("deleteCombat", () => gbRefreshPlayerTools());
// A body added to a fight already running is held by it from then on.
Hooks.on("createCombatant", () => gbRefreshPlayerTools());
Hooks.on("deleteCombatant", () => gbRefreshPlayerTools());
// Rare parts, feature parts and the rest change what a body offers.
Hooks.on("updateSetting", (setting) => { if (String(setting?.key).startsWith(`${GB_ID}.`)) gbRefreshPlayerTools(); });
// The first job in a world creates its Setting (review, 0.130.0): no button until a reload.
Hooks.on("createSetting", (setting) => { if (String(setting?.key).startsWith(`${GB_ID}.`)) gbRefreshPlayerTools(); });

/**
 * Scene controls: one button, The Grand Bazaar.
 *
 * One button, where there were seven. See the panel below for why.
 *
 * GM only, with two exceptions, both a player's (gbPlayerTools): Harvest while
 * they target a body worth cutting or stand within two squares of one, and the
 * forge ledger while they have work at one.
 *
 * onChange only. Foundry 13 calls a tool's onClick as well as its onChange,
 * so a button carrying both built its window twice.
 */
Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.modules.get("item-piles")?.active) return;

  const tokens = Array.isArray(controls) ? controls.find(c => c.name === "token") : controls.tokens;
  if (!tokens) return;

  if (!game.user?.isGM) {
    const mine = gbPlayerTools(game.user);
    gbNotePlayerTools(mine);
    for (const tool of mine) {
      if (Array.isArray(tokens.tools)) tokens.tools.push(tool);
      else if (tokens.tools) tokens.tools[tool.name] = tool;
    }
    return;
  }

  // Everything behind one button.
  //
  // There were seven of these, each a fair idea on its own and a bad column
  // together: the token controls are a vertical strip, and seven module icons
  // stacked under Foundry's own is the same crowding that got this module's
  // button bar taken off the Actors tab. The panel can also say what each tool
  // does, which an icon never could.
  //
  // Generating a shop is the panel's first row. It had a button of its own, on
  // the grounds that it is the thing a GM does most; beside a panel that opens
  // everything else, the owner found it a second door to the same house, and
  // the panel names it first.
  const panel = {
    name: "grand-bazaar-tools",
    title: "GRAND-BAZAAR.Tool.Panel",
    icon: "fas fa-scale-balanced",
    button: true,
    visible: true,
    onChange: () => new GBToolsPanel().render(true)
  };

  // The session's own door, the hourglass (the saga, the night's rolls and the
  // tally), went to The Lorekeeper with the saga in 0.140.0; the tally itself followed in 0.142.0.

  // v13 moved tools from an array to a record; support whichever this world has.
  if (Array.isArray(tokens.tools)) tokens.tools.push(panel);
  else if (tokens.tools) tokens.tools["grand-bazaar-tools"] = panel;
});

/**
 * The same thing, on the body itself.
 *
 * The sheet menu is where every other control of ours lives, and for a shop
 * that is right: a GM opens the shop to work on it. Harvesting is not that.
 * The body is on the map, the party is standing over it, and the sheet is two
 * clicks and a shared dropdown away, below whatever DAE and CPR have added to
 * it. Reported as "I am not sure the harvesting mechanic works", which it was,
 * invisibly.
 *
 * The left column, beside elevation and the sort buttons, because the right
 * one already carries two palettes and the target toggle. Structure read off
 * the v13 template rather than assumed, and the hook is handed an HTMLElement
 * because TokenHUD is an ApplicationV2 now; the jQuery branch is there for a
 * system or module that still wraps it.
 */
Hooks.on("renderTokenHUD", (hud, html) => {
  if (!game.user?.isGM) return;

  const root = html instanceof HTMLElement ? html : html?.[0];
  const actor = hud?.object?.actor ?? hud?.document?.actor ?? null;
  if (!root || !actor) return;

  // Existence-checked for the same reason the sheet buttons are: a hook that
  // throws takes the whole HUD with it, and this file is loaded whether or not
  // harvest-ui.js was.
  if (typeof gbCanBeHarvested !== "function" || typeof GBHarvestDialog !== "function") return;

  let offered = false;
  try { offered = gbCanBeHarvested(actor); }
  catch (err) { console.error("Angel's Emporium | reading the body failed:", err); return; }
  if (!offered) return;

  const col = root.querySelector(".col.left") ?? root.querySelector(".col");
  if (!col || col.querySelector(".grand-bazaar-harvest")) return;

  const button = document.createElement("button");
  button.type = "button";
  // The same icon the sheet entry uses, so the two read as one thing.
  button.className = "control-icon grand-bazaar-harvest";
  button.dataset.tooltip = "GRAND-BAZAAR.Actor.Harvest";
  button.setAttribute("aria-label", game.i18n.localize("GRAND-BAZAAR.Actor.Harvest"));
  button.innerHTML = '<i class="fas fa-box-open"></i>';
  button.addEventListener("click", (event) => {
    // Or the click reaches the canvas underneath and deselects the body.
    event.preventDefault();
    event.stopPropagation();
    gbOpenHarvest(actor);
  });
  col.append(button);

  // The GM's say on it (0.145.0): lit while the party may not harvest it.
  if (typeof gbHarvestDecision !== "function" || typeof gbToggleHarvestGate !== "function") return;
  const said = gbHarvestDecision(actor);
  const closed = said === "no" || said === "never";
  const gate = document.createElement("button");
  gate.type = "button";
  gate.className = `control-icon grand-bazaar-harvest-gate${closed ? " active" : ""}`;
  // A body closed with its kind says so: a click opens every one of them (found live).
  const kindNever = said === "never" || (closed && typeof gbHarvestKindNever === "function" && gbHarvestKindNever(actor));
  const tip = kindNever ? gbT("Actor.HarvestNever", { name: actor.name }) : gbT(closed ? "Actor.HarvestClosed" : "Actor.HarvestOpen");
  gate.dataset.tooltip = tip;
  gate.setAttribute("aria-label", tip);
  gate.innerHTML = '<i class="fas fa-ban"></i>';
  gate.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    try { await gbToggleHarvestGate(actor); }
    catch (err) { console.error("Angel's Emporium | closing the body failed:", err); }
    hud.render();
  });
  col.append(gate);
});

/**
 * What this module offers on an actor's sheet, as data.
 *
 * @param {Actor} actor
 * @returns {Array<{key: string, label: string, icon: string, onClick: Function}>}
 */
function gbActorSheetButtons(actor) {
  // Every entry below is guarded, and the reason is worth stating. This runs
  // inside a Foundry hook, so one ReferenceError here removes EVERY button
  // rather than one: measured by deleting harvest-ui.js's exports, after
  // which a GM lost Import, Stock, Restock, Hours and Save as well, and the
  // module looked wholly broken because one file of twenty had not landed.
  // A half-finished upload is the ordinary way that happens.
  const offer = (label, fn) => {
    try { return fn(); }
    catch (err) { console.error(`Angel's Emporium | the ${label} sheet button failed:`, err); return null; }
  };

  // Any Item Pile can be filled, not only a shop this module made: a loot pile,
  // a container, a vault, a merchant from another module. What differs is what
  // gets written -- one of ours is updated in full, anything else only receives
  // items. A plain actor is offered it too, since "put this list in the
  // bandit's pockets" is the same job.
  const ours = !!offer("shop", () => gbShopData(actor));
  const buttons = [
    { key: "import", label: "GRAND-BAZAAR.Window.Import", icon: "fas fa-file-import",
      group: "fill", hint: "GRAND-BAZAAR.Panel.Hint.Import",
      onClick: () => new GBImportReview({ actor }).render(true) }
  ];
  // Stocking replaces everything an actor holds and makes it a merchant. On a
  // player's character that was a whole inventory gone in one press, offered
  // on every sheet a GM opened (0.135.0), so it is not offered there at all.
  if (ours || !gbIsPlayersOwn(actor)) {
    buttons.push({ key: "stock", label: ours ? "GRAND-BAZAAR.Actor.Rebuild" : "GRAND-BAZAAR.Actor.Stock", icon: "fas fa-store",
      group: "fill", hint: ours ? "GRAND-BAZAAR.Panel.Hint.StockShop" : "GRAND-BAZAAR.Panel.Hint.StockOther",
      onClick: () => new GBShopDialog({ actor }).render(true) });
  }

  // Topping up only makes sense for a shop with dials to raise, and it goes
  // above Stock: a GM whose party has come back wants this one, and the other
  // rebuilds the shop from scratch with a new keeper.
  if (ours) {
    // A shop made from a book's table comes back the way the book says, not
    // by revisiting a theme it does not have.
    if (offer("book", () => gbShopData(actor)?.book)) {
      buttons.unshift({ key: "bookrestock", label: "GRAND-BAZAAR.Actor.BookRestock", icon: "fas fa-dice-d20",
                        group: "shop", hint: "GRAND-BAZAAR.Panel.Hint.BookRestock",
                        onClick: () => gbRestockBookShop(actor) });
    } else {
      // The restock the clock does, on demand: a fresh shelf, the same keeper,
      // the same name, the same memory of who they know. Stock, below it,
      // rebuilds all of that, and the guide had promised this of that one.
      buttons.unshift({ key: "restocknow", label: "GRAND-BAZAAR.Actor.RestockNow", icon: "fas fa-boxes-stacked",
                        group: "shop", hint: "GRAND-BAZAAR.Panel.Hint.RestockNow",
                        onClick: () => gbRestockNowAsked(actor) });
      // The shelf before the last restock, while it is fresh (D-AE4, 0.159.0).
      if (offer("undo restock", () => gbFreshShelf(actor))) {
        buttons.unshift({ key: "undorestock", label: "GRAND-BAZAAR.Actor.UndoRestock", icon: "fas fa-rotate-left",
                          group: "shop", hint: "GRAND-BAZAAR.Panel.Hint.UndoRestock",
                          onClick: () => gbUndoLastRestock(actor) });
      }
      buttons.unshift({ key: "revisit", label: "GRAND-BAZAAR.Actor.Revisit", icon: "fas fa-arrow-rotate-left",
                        group: "shop", hint: "GRAND-BAZAAR.Panel.Hint.Revisit",
                        onClick: () => new GBRevisitDialog({ actor }).render(true) });
    }
    // A shop that is done haggling opens again the next day by itself; this
    // is for the GM who decides it should sooner. Bargains already struck stay.
    if (offer("haggle lock", () => gbHaggleIsLocked(actor))) {
      buttons.unshift({ key: "lethaggle", label: "GRAND-BAZAAR.Actor.LetHaggle", icon: "fas fa-comments-dollar",
                        group: "shop", hint: "GRAND-BAZAAR.Panel.Hint.LetHaggle",
                        onClick: () => gbLiftHaggleLock(actor, { tell: true }) });
    }
    // Hours and restocking are the only two things about a shop that the
    // generate dialog could set and nothing could change afterwards, because
    // running it again rebuilds the shelf.
    buttons.unshift({ key: "schedule", label: "GRAND-BAZAAR.Actor.Schedule", icon: "fas fa-clock",
                      group: "shop", hint: "GRAND-BAZAAR.Panel.Hint.Schedule",
                      onClick: () => new GBScheduleDialog({ actor }).render(true) });
    // The slate: who owes the keeper, and for what (idea 8, 0.180.0).
    if (game.user?.isGM) {
      buttons.push({ key: "slate", label: "GRAND-BAZAAR.Memory.Slate.Row", icon: "fas fa-chalkboard", group: "shop",
                     hint: "GRAND-BAZAAR.Memory.Slate.Hint", onClick: () => gbDebtSlateDialog(actor) });
    }
    // Its own campaign theme, when it should not wear the world's (campaign themes, 2026-11-26).
    if (game.user?.isGM) {
      buttons.push({ key: "dress", label: "GRAND-BAZAAR.Look.Shop.Row", icon: "fas fa-brush", group: "shop",
                     hint: "GRAND-BAZAAR.Look.Shop.Hint", onClick: () => gbChooseShopLook(actor) });
    }
    // Shut it now, or open it now, whatever the hours say (D-AE2, 0.159.0).
    const shut = !!offer("open sign", () => gbShopShowsClosed(actor));
    const held = offer("hold", () => gbShopData(actor)?.held) ?? null;
    buttons.unshift({ key: "openclose", label: shut ? "GRAND-BAZAAR.Actor.OpenNow" : "GRAND-BAZAAR.Actor.CloseNow",
                      icon: shut ? "fas fa-door-open" : "fas fa-door-closed", group: "shop",
                      hint: held ? (held === "closed" ? "GRAND-BAZAAR.Panel.Hint.HeldClosed" : "GRAND-BAZAAR.Panel.Hint.HeldOpen")
                        : (shut ? "GRAND-BAZAAR.Panel.Hint.OpenNow" : "GRAND-BAZAAR.Panel.Hint.CloseNow"),
                      onClick: async () => {
                        if (await gbSetShopOpen(actor, shut)) gbInfo(shut ? "Shop.OpenedNow" : "Shop.ClosedNow", { shop: actor.name });
                      } });
  }

  // A dead thing is not a shop, and this is the one sheet button that appears
  // on something the module did not make.
  if (offer("harvest", () => typeof gbCanBeHarvested === "function" && gbCanBeHarvested(actor))) {
    buttons.unshift({ key: "harvest", label: "GRAND-BAZAAR.Actor.Harvest", icon: "fas fa-box-open",
                      group: "body", hint: "GRAND-BAZAAR.Panel.Hint.Harvest",
                      onClick: () => gbOpenHarvest(actor) });
  }

  // Saving is only offered for shops this module made, because it is the only
  // case where the flags being preserved mean anything on the way back in.
  if (offer("archive", () => typeof gbIsArchivable === "function" && gbIsArchivable(actor))) {
    buttons.unshift({ key: "archive", label: "GRAND-BAZAAR.Actor.Save", icon: "fas fa-box-archive",
                      group: "keep", hint: "GRAND-BAZAAR.Panel.Hint.Save",
                      onClick: () => gbArchiveOne(actor) });
  }

  return buttons;
}

/**
 * A player's character or anything a player owns: never stocked like a shop.
 * @param {Actor} actor
 */
function gbIsPlayersOwn(actor) {
  return actor?.type === "character" || !!actor?.hasPlayerOwner;
}

/**
 * Restock now, asked first: the shelf is replaced, so whatever the party sold
 * there goes with it, the same as when the clock does it.
 * @param {Actor} actor
 */
async function gbRestockNowAsked(actor) {
  const yes = await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.Actor.RestockNow" },
    content: `<p>${gbEscapeHtml(gbT("Restock.NowAsk", { shop: actor.name }))}</p>`
  });
  if (!yes) return null;
  const report = await gbRestockShop(actor);
  if (!report) return null;
  gbInfo("Restock.NowDone", { shop: actor.name });
  // Said on the boards the shop is on, as the clock's restock is.
  if (typeof gbBoardNews === "function") await gbBoardNews(actor, "Board.News.Restocked", { force: true });
  return report;
}

/**
 * What a shop's own window offers: the counter for everyone, and for a GM the
 * shop's controls too. The window a GM double-clicks open is this one, and it
 * had only the counter: hours, The party is back and restocking lived on the
 * actor sheet, a window they seldom open (0.135.0).
 * @param {Actor} merchant
 */
function gbMerchantWindowActions(merchant) {
  const counter = gbMerchantButtons(merchant);
  return game.user?.isGM ? [...counter, ...gbActorSheetButtons(merchant)] : counter;
}

/**
 * What a window shows, in the terms the sheet actions are offered by.
 *
 * "merchant" is Item Piles' shop window, which keeps its actor on `merchant`
 * and is still ApplicationV1; "actor" and "item" are sheets; "pile" is any
 * other window that carries an actor, such as a pile's own inventory window.
 *
 * @param {object} app
 * @returns {{kind: string|null, doc: object|null, app: object}}
 */
function gbWindowSubject(app) {
  // A V2 window that is a merchant says so in its name or carries the
  // merchant itself, and a token's sheet is the same actor seen twice: a
  // merchant window gets the merchant set, never the actor set as well.
  if (app?.constructor?.name === "MerchantApp" || /merchant/i.test(app?.constructor?.name ?? "") || app?.merchant) {
    return { kind: "merchant", doc: gbMerchantOfWindow(app) ?? app?.merchant ?? app?.actor ?? null, app };
  }
  const doc = app?.document ?? app?.object ?? null;
  // Only the document's own sheet: a Hit Points config or a roll's dialog
  // carries the actor too, and the chip sat over its title (0.162.3).
  if ((doc instanceof Actor || doc instanceof Item) && !gbIsOwnSheet(app, doc)) return { kind: null, doc: null, app };
  if (doc instanceof Actor) return { kind: "actor", doc, app };
  if (doc instanceof Item) return { kind: "item", doc, app };
  // Only an ApplicationV1 window, which is what Item Piles' own are. A V2
  // window that merely carries an actor (a token's settings) is not a pile.
  const v2 = typeof foundry.applications?.api?.ApplicationV2 === "function" &&
    app instanceof foundry.applications.api.ApplicationV2;
  if (!v2 && app?.actor instanceof Actor) return { kind: "pile", doc: app.actor, app };
  return { kind: null, doc: null, app };
}

/**
 * Whether a window is a document's own sheet, the window the chip and its card
 * were made for (0.117.0: "everything this module offers on a sheet"), and not
 * one of the small windows a sheet opens about the same document: dnd5e's Hit
 * Points, Armor Class or skill config, a roll's dialog, Foundry's Ownership or
 * Sheet config. Those carry the actor as their document as well, so the chip
 * landed on them and covered dnd5e's hanging title (live check, 0.162.3).
 *
 * @param {object} app
 * @param {Actor|Item} doc
 * @returns {boolean}
 */
function gbIsOwnSheet(app, doc) {
  const kinds = [foundry.applications?.sheets?.ActorSheetV2, foundry.applications?.sheets?.ItemSheetV2,
    foundry.appv1?.sheets?.ActorSheet, foundry.appv1?.sheets?.ItemSheet];
  if (kinds.some(k => typeof k === "function" && app instanceof k)) return true;
  // dnd5e's item sheet is a plain document sheet: the one the document keeps is its own.
  const own = doc?._sheet;
  if (own) return own === app;
  // No sheet made yet (a window opened from a macro): turn away the side windows by kind or by name.
  const config = globalThis.dnd5e?.applications?.actor?.BaseConfigSheetV2 ?? globalThis.dnd5e?.applications?.actor?.BaseConfigSheet;
  if (typeof config === "function" && app instanceof config) return false;
  return !/(Config|Dialog)$/.test(app?.constructor?.name ?? "");
}

/**
 * Everything every file offers on this window, each file asked on its own.
 *
 * Guarded one by one, for the reason gbActorSheetButtons is: this runs inside
 * a Foundry hook, and one file that failed to load must lose its own entries,
 * not every entry the module has.
 *
 * @param {object} app
 * @returns {object[]}
 */
function gbWindowActions(app) {
  const subject = gbWindowSubject(app);
  if (!subject.kind || !subject.doc) return [];
  const actions = [];
  for (const contribute of GB_SHEET_CONTRIBUTORS) {
    try { actions.push(...(contribute(subject) ?? [])); }
    catch (err) { console.error("Angel's Emporium | a sheet action failed:", err); }
  }
  return actions;
}

/**
 * The entry was pressed: the one action it stands for, or the card.
 *
 * The actions are worked out again here, from the window as it is now, rather
 * than carried from when the menu was drawn: a V2 header control is dispatched
 * through the sheet's own actions map, which may outlive the document it was
 * first drawn for.
 *
 * @param {object} app
 */
function gbOpenWindowMenu(app) {
  const menu = gbSheetMenu(gbWindowActions(app));
  if (menu.mode === "single") return menu.single.onClick();
  if (menu.mode === "panel") new GBBazaarPanel({ source: app, menu }).render(true);
}

/** The one handler every header control of ours is dispatched to. */
const GB_MENU_ACTION = "gbBazaarMenu";

/**
 * The one entry, on both kinds of window.
 *
 * ApplicationV1 (Item Piles' merchant and pile windows, and any sheet that
 * has not moved) takes an onclick. ApplicationV2 (dnd5e's sheets as of 5.2.5)
 * never calls an onClick a header control carries -- measured at 13.351, where
 * such a control renders as data-action="undefined" and does nothing -- so the
 * handler goes into the window's own actions map instead. `options` itself is
 * frozen; the actions object inside it is not. Both hooks build from the same
 * place, or they drift apart.
 */
/**
 * How the chip on a sheet reads (owner's pick 2A, 0.136.0): the one thing it
 * opens, by name, with that thing's own icon and its hint on hover; or
 * "Bazaar" and the store when it opens the card.
 * @param {{mode: string, single?: object}} menu
 * @returns {{word: string, icon: string, tip: string}}
 */
function gbChipLook(menu) {
  const one = menu?.mode === "single" ? menu.single : null;
  if (one) {
    return { word: game.i18n.localize(one.label), icon: one.icon || "fas fa-store",
             tip: one.hint ? game.i18n.localize(one.hint) : game.i18n.localize(one.label) };
  }
  return { word: game.i18n.localize("GRAND-BAZAAR.Panel.Chip"), icon: "fas fa-store",
           tip: game.i18n.localize("GRAND-BAZAAR.Panel.ChipHint") };
}

/**
 * The entry on a shop's own Item Piles window. A player's says what it is for,
 * "Haggle and more", with coins ("Grand Bazaar" said whose button it was, not
 * what it did); a GM's card holds the shop's controls too and keeps the name.
 * @returns {{label: string, icon: string, tip: string}}
 */
function gbShopEntryLook() {
  return game.user?.isGM
    ? { label: "GRAND-BAZAAR.Panel.Entry", icon: "fas fa-store", tip: "GRAND-BAZAAR.Panel.ChipHint" }
    : { label: "GRAND-BAZAAR.Panel.ShopEntry", icon: "fas fa-coins", tip: "GRAND-BAZAAR.Panel.ShopEntryHint" };
}

function gbHeaderEntry(menu) {
  const one = menu.single;
  return one
    ? { key: one.key, label: one.label, icon: one.icon }
    : { key: "menu", label: "GRAND-BAZAAR.Panel.Entry", icon: "fas fa-store" };
}

Hooks.on("getApplicationHeaderButtons", (app, buttons) => {
  gbLabelItemPilesClose(app, buttons);
  const menu = gbSheetMenu(gbWindowActions(app));
  if (menu.mode === "none") return;
  const entry = gbHeaderEntry(menu);
  // A shop's window says what its card is for (pick 2A); any other window
  // reads as the chip does on a sheet.
  const shop = gbWindowSubject(app).kind === "merchant" && menu.mode === "panel" ? gbShopEntryLook() : null;
  const look = shop ? { label: game.i18n.localize(shop.label), icon: shop.icon, tip: game.i18n.localize(shop.tip) }
    : { label: gbChipLook(menu).word, icon: gbChipLook(menu).icon, tip: gbChipLook(menu).tip };
  // Item Piles' windows (TJS, app.reactive) draw an icon given as HTML and
  // any classes; a plain V1 window wants one class and an icon class (review).
  const tjs = !!app?.reactive;
  buttons.unshift({
    label: look.label,
    class: tjs ? `grand-bazaar-${entry.key} gb-chip-v1` : `grand-bazaar-${entry.key}`,
    // As HTML, so Item Piles draws it as given: Foundry's own tooltip, not the
    // browser's, on the icon; gbTipTheChipV1 puts it on the whole button.
    icon: tjs ? `<i class="${look.icon}" data-tooltip="${gbEscapeHtml(look.tip)}"></i>` : look.icon,
    ...(tjs ? {} : { tooltip: look.tip }),
    onclick: () => gbOpenWindowMenu(app)
  });
});

/**
 * The tooltip on the whole of a V1 window's entry, not just its icon. Item
 * Piles draws its windows itself and no render hook reaches them (found live,
 * 0.136.0), so it is copied across as the pointer arrives: pointerover comes
 * before the pointerenter Foundry's tooltips listen for.
 * @param {PointerEvent} event
 */
function gbTipTheChipV1(event) {
  const a = event?.target?.closest?.("a.header-button");
  if (!a) return;
  // Item Piles reuses a header link by position: one that is no longer ours
  // gives back the tooltip we put on it (review).
  if (!a.classList?.contains?.("gb-chip-v1")) {
    if (a.dataset.gbTip) { delete a.dataset.tooltip; delete a.dataset.gbTip; }
    return;
  }
  const tip = a.querySelector("[data-tooltip]")?.dataset?.tooltip;
  if (tip && a.dataset.tooltip !== tip) { a.dataset.tooltip = tip; a.dataset.gbTip = "1"; }
}
globalThis.document?.addEventListener?.("pointerover", gbTipTheChipV1, true);

Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
  const menu = gbSheetMenu(gbWindowActions(app));
  if (menu.mode === "none") return;
  if (app.options?.actions && !app.options.actions[GB_MENU_ACTION]) {
    // `this` is the window at click time, never the one it was drawn for.
    app.options.actions[GB_MENU_ACTION] = function () { gbOpenWindowMenu(this); };
  }
  // No entry in the menu itself: the chip beside it (gbHeaderChip) is the way in.
});

/**
 * The Grand Bazaar chip (owner's pick, 0.117.0): a small "Bazaar" button in
 * a V2 window's title bar, just left of the ⋮ menu (or of the close, on a
 * window with no menu), in place of an entry inside the menu. It carries the
 * window's own action, as the menu entry did, so a click reaches
 * gbOpenWindowMenu with the window it was pressed on. Drawn on every render,
 * since what a window offers can change; never twice, and taken away when
 * the window has nothing to offer.
 *
 * @param {ApplicationV2} app
 * @param {HTMLElement} element
 */
function gbHeaderChip(app, element) {
  const root = element?.querySelector ? element : (element?.[0] ?? app?.element);
  const bar = root?.querySelector?.(".window-header");
  if (!bar) return;
  const have = bar.querySelector(".gb-header-chip");
  const menu = gbSheetMenu(gbWindowActions(app));
  if (menu.mode === "none") { have?.remove(); return; }
  if (app?.options?.actions && !app.options.actions[GB_MENU_ACTION]) {
    app.options.actions[GB_MENU_ACTION] = function () { gbOpenWindowMenu(this); };
  }
  // The little plate (the owner's pick A for sheets, 2026-11-20): a count of what waits, kept fresh on each render.
  const count = gbChipCount(app, menu);
  if (have) { gbChipSetCount(have, count); return; }
  // One thing on offer says its own name, with its own icon (a hammer for the
  // Workbench), and its hint on hover; several say "Bazaar" (picks 2A, 3A).
  const look = gbChipLook(menu);
  const button = document.createElement("button");
  button.type = "button";
  button.classList.add("header-control", "gb-header-chip", "gb-plate-chip");
  button.dataset.action = GB_MENU_ACTION;
  button.dataset.tooltip = look.tip;
  button.setAttribute("aria-label", look.word);
  button.innerHTML = `<span class="gb-chip-seal" inert><i class="${gbEscapeHtml(look.icon)}"></i></span><span>${gbEscapeHtml(look.word)}</span>`;
  gbChipSetCount(button, count);
  const anchor = bar.querySelector('[data-action="toggleControls"]') ?? bar.querySelector('[data-action="close"]');
  bar.insertBefore(button, anchor ?? null);
}


/**
 * How many things wait behind a window's Emporium chip: the numbers its rows'
 * badges carry (work to study, work in hand). Read at most every ten seconds
 * per window, since a sheet renders often and a badge reads the ledger.
 * @param {ApplicationV2} app
 * @param {{single?: object, groups?: Array<{actions: object[]}>}} menu
 * @returns {number}
 */
const GB_CHIP_COUNTS = new WeakMap();
function gbChipCount(app, menu) {
  const now = Date.now();
  const kept = app ? GB_CHIP_COUNTS.get(app) : null;
  if (kept && now - kept.at < 10000) return kept.n;
  const n = gbBadgeCount([menu?.single, ...(menu?.groups ?? []).flatMap(g => g.actions ?? [])].filter(Boolean));
  if (app) GB_CHIP_COUNTS.set(app, { at: now, n });
  return n;
}

/**
 * The sum of the counts on some rows' badges. A badge given as a function is
 * read now; one that throws counts nothing. Pure but for that call.
 * @param {Array<{badges?: Function|Array}>} actions
 * @returns {number}
 */
function gbBadgeCount(actions) {
  let n = 0;
  for (const a of actions ?? []) {
    let list = [];
    try { list = typeof a?.badges === "function" ? a.badges() : a?.badges; } catch { list = []; }
    for (const b of Array.isArray(list) ? list : []) n += Math.max(0, Math.floor(Number(b?.count) || 0));
  }
  return n;
}

/** Write a count onto a chip, or take it away at none. */
function gbChipSetCount(button, n) {
  let el = button?.querySelector?.(".gb-chip-count");
  if (!n) { el?.remove(); return; }
  if (!el) { el = document.createElement("span"); el.className = "gb-chip-count"; button.append(el); }
  el.textContent = String(n);
  el.setAttribute("aria-label", gbCount("Panel.ChipCount", n));
}


/**
 * Put a word on a Bazaar window's close: "Close", or "Step away" on the
 * harvest window. The cross stays, beside the word, in the same corner.
 * Foundry draws the header once and a render hook fires on every render,
 * so this checks before it changes anything.
 *
 * @param {ApplicationV2} app
 * @param {HTMLElement} element
 */
function gbLabelTheClose(app, element) {
  const root = element instanceof HTMLElement ? element : (element?.[0] ?? app?.element);
  const button = root?.querySelector?.('.window-header [data-action="close"]');
  if (!button || button.classList.contains("gb-exit")) return;
  const kind = typeof GBHarvestDialog === "function" && app instanceof GBHarvestDialog ? "harvest" : null;
  button.classList.add("gb-exit");
  button.classList.remove("icon");
  // Where the way out goes, as its icon (pick 1A): the cross by default.
  const icon = gbExitIcon(kind);
  if (icon !== "fa-xmark") button.classList.replace("fa-xmark", icon) || button.classList.add(icon);
  const text = document.createElement("span");
  text.className = "gb-exit-label";
  text.textContent = game.i18n.localize(gbExitWord(kind));
  button.prepend(text);
}

/**
 * The small word at the right of a window's title plate: the window's own
 * title, or "Toolbox" for the one window whose title is the module's name.
 * @param {string} title
 * @param {string} moduleName
 * @param {string} toolbox
 * @returns {string}
 */
function gbPlateWord(title, moduleName, toolbox) {
  let word = String(title ?? "").trim();
  // The plate already says the module's name, so "Angel's Emporium: Erling Luta" reads "Erling Luta" (0.162.1).
  if (moduleName && word.startsWith(`${moduleName}: `)) word = word.slice(moduleName.length + 2).trim();
  return !word || word === moduleName ? toolbox : word;
}

/**
 * Dress a window's title bar as the plate (the shared look, "Paper under the
 * plate"): the module's name in front of the window's title, which the
 * stylesheet then sets small at the right. Foundry keeps the title's own text
 * current, so that element is left as it is; only the toolbox, whose title is
 * the module's name, has its word written for it. Checked before anything is
 * changed, as a render hook fires on every render.
 *
 * @param {ApplicationV2} app
 * @param {HTMLElement} element
 */
function gbDressThePlate(app, element) {
  const root = element instanceof HTMLElement ? element : (element?.[0] ?? app?.element);
  const title = root?.querySelector?.(":scope > .window-header > .window-title");
  if (!title) return;
  const word = gbPlateWord(app?.title, GB_TITLE, game.i18n.localize("GRAND-BAZAAR.Plate.Toolbox"));
  if (title.textContent !== word) title.textContent = word;
  if (title.previousElementSibling?.classList?.contains("gb-plate-name")) return;
  const name = document.createElement("span");
  name.className = "gb-plate-name";
  name.textContent = GB_TITLE;
  // The title is the window's accessible name already; the module's name beside it is dressing.
  name.setAttribute("aria-hidden", "true");
  title.before(name);
}

Hooks.on("renderApplicationV2", (app, element) => {
  if (!app?.options?.classes?.includes("grand-bazaar")) return;
  try { gbLabelTheClose(app, element); }
  catch (err) { console.error("Angel's Emporium | labelling the close button failed:", err); }
  try { gbDressThePlate(app, element); }
  catch (err) { console.error("Angel's Emporium | dressing the title plate failed:", err); }
});

/**
 * The same word on Item Piles' own windows, where the module cannot reach
 * inside: its header buttons are data, and the close is one of them. "Leave
 * the shop" on one of our shops, "Step away" on a body's loot window.
 *
 * For players only. A GM's title bar on these windows also carries Item Piles'
 * Open Sheet, Show To Players and Configure Pile, and measured live at their
 * usual width the labelled close ran past the edge and took its cross with
 * it: a GM who could not close the window at all. A player's bar holds two
 * or three buttons and has the room.
 *
 * @param {Application} app
 * @param {object[]} buttons
 */
function gbLabelItemPilesClose(app, buttons) {
  if (game.user?.isGM) return;
  try {
    const subject = gbWindowSubject(app);
    const kind = subject.kind === "merchant" && gbMerchantOfWindow(app) ? "shop"
      : subject.kind === "pile" && typeof gbHarvestCreatureOf === "function" && gbHarvestCreatureOf(subject.doc) ? "body"
      : null;
    if (!kind) return;
    const close = buttons.find(b => b?.class === "close");
    if (!close) return;
    close.label = game.i18n.localize(gbExitWord(kind));
    close.icon = `fas ${gbExitIcon(kind)}`;
    // Foundry draws an ApplicationV1 close as a bare icon (width 26px, text
    // size 0), so a label alone is written and never seen: found live. The
    // class stays "close" for anything that looks for it; ours is added.
    close.class = "close gb-ip-exit";
  } catch (err) {
    console.error("Angel's Emporium | labelling the close button failed:", err);
  }
}

/**
 * The card behind the entry: what this module offers on one window, grouped,
 * each row saying what it does before it is pressed. The Tools launcher's
 * rows, in a narrower window, because it is the same job.
 */
const GB_PANEL_GROUP_LABELS = Object.freeze({
  shop: "GRAND-BAZAAR.Panel.Group.Shop",
  body: "GRAND-BAZAAR.Panel.Group.Body",
  workbench: "GRAND-BAZAAR.Panel.Group.Workbench",
  you: "GRAND-BAZAAR.Panel.Group.You",
  counter: "GRAND-BAZAAR.Panel.Group.Counter",
  behind: "GRAND-BAZAAR.Panel.Group.Behind",
  fill: "GRAND-BAZAAR.Panel.Group.Fill",
  item: "GRAND-BAZAAR.Panel.Group.Item",
  keep: "GRAND-BAZAAR.Panel.Group.Keep",
  other: "GRAND-BAZAAR.Panel.Group.Other"
});

/**
 * A window's height for what is in it, up to most of the screen.
 *
 * No fixed height was right: measured live, rows render taller in a world
 * than on paper. Still bounded, so a list longer than the screen scrolls.
 *
 * @param {{content: number, chrome: number, padding: number, screen: number}} sizes
 * @returns {number}
 */
function gbFitHeight({ content, chrome, padding, screen }) {
  return Math.min(Math.ceil(content + chrome + padding + 2), Math.floor(screen * 0.85));
}

/**
 * Fit a window to its .gb-shell once it has drawn: the shop card's own fit,
 * shared since 0.148.0 with the toolbox and What this world plays.
 *
 * @param {ApplicationV2} app
 */
function gbFitToContent(app) {
  requestAnimationFrame(() => {
    const shell = app.element?.querySelector(".gb-shell");
    const content = app.element?.querySelector(".window-content");
    if (!shell || !content) return;
    const style = getComputedStyle(content);
    app.setPosition({ height: gbFitHeight({
      content: shell.offsetHeight,
      chrome: app.element.offsetHeight - content.clientHeight,
      padding: (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0),
      screen: window.innerHeight
    }) });
  });
}

const { ApplicationV2: GBPanelAppV2, HandlebarsApplicationMixin: GBPanelHbs } = foundry.applications.api;

class GBBazaarPanel extends GBPanelHbs(GBPanelAppV2) {
  static DEFAULT_OPTIONS = {
    tag: "div",
    // Bounded and resizable like every other window here. The height is only
    // where it starts: the first render fits it to its rows (see below).
    window: { title: "GRAND-BAZAAR.Panel.Entry", icon: "fas fa-store", resizable: true },
    position: { width: 340, height: 470 },
    classes: ["grand-bazaar", "gb-dialog", "gb-bazaar-panel"],
    actions: { run: GBBazaarPanel.#onRun, nudge: GBBazaarPanel.#onNudge,
      wordKnown: GBBazaarPanel.#onWordKnown, wordQuiet: GBBazaarPanel.#onWordQuiet, wordForget: GBBazaarPanel.#onWordForget,
      wordHear: GBBazaarPanel.#onWordHear, wordAdd: GBBazaarPanel.#onWordAdd, wordReach: GBBazaarPanel.#onWordReach }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/bazaar-panel.hbs" } };

  constructor(options = {}) {
    // Kept off the options Foundry merges: the source is a live window and the
    // menu carries functions, and neither is anything to deep-merge.
    const { source = null, menu = null, ...rest } = options;
    // One card per window, so a shop's and a character's can be open at once.
    const id = `grand-bazaar-panel-${String(source?.id ?? source?.appId ?? "x").replace(/[^\w-]/g, "-")}`;
    const at = source?.position ?? {};
    super({ ...rest, id, position: { left: (Number(at.left) || 200) + 40, top: (Number(at.top) || 120) + 40 } });
    this.source = source;
    this.menu = menu ?? { groups: [] };
  }

  /**
   * Fit the card to its rows, up to most of the screen. No fixed height was
   * right: measured live, 380 hid a shop's last two rows and 470 still hid one,
   * while a monster's three rows sat in a window sized for a shop's six.
   */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    gbFitToContent(this);
  }

  /** A fold opened or shut on the keeper's page fits the card again. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const fold of this.element?.querySelectorAll?.("details.gb-page-all") ?? []) {
      fold.addEventListener("toggle", () => gbFitToContent(this));
    }
  }

  get title() {
    const doc = gbWindowSubject(this.source).doc;
    return doc?.name ? gbT("Panel.Title", { name: doc.name }) : gbT("Panel.Entry");
  }

  /** The shop this card is for, when a GM has one open: its Who they know is shown (pick 4A). */
  get shop() {
    const doc = gbWindowSubject(this.source).doc;
    return game.user?.isGM && doc && gbShopData(doc) ? doc : null;
  }

  async _prepareContext() {
    // A row's badges and its own line are worked out now, when the card is
    // drawn, rather than on every render of the sheet (review, 0.136.0).
    const val = (v) => { try { return typeof v === "function" ? v() : v; } catch { return undefined; } };
    const shop = this.shop;
    let who = null;
    if (shop) {
      const rows = gbWhoTheyKnow(shop);
      const known = new Set(rows.map(r => r.uuid));
      // The party first and the blank sheets under Others, two of one name
      // told apart by their players (0.149.0, look A).
      const labels = gbPeopleLabels();
      const others = (game.actors?.contents ?? [...(game.actors ?? [])])
        .filter(a => a.type === "character" && !gbShopData(a) && !known.has(a.uuid))
        .map(a => ({ uuid: a.uuid, name: labels.get(a.id) ?? a.name, other: gbIsBlankSheet(a) }))
        .sort((a, b) => (Number(a.other) - Number(b.other)) || a.name.localeCompare(b.name));
      who = { rows, others, hint: gbT(rows.length ? "Panel.Who.Others" : "Panel.Who.None") };
    }
    // The keeper's page (I, owner's pick A, 2026-11-26): the shop's state and
    // its next steps above the rows, which fold away under All of it.
    let page = null;
    if (shop) { try { page = gbShopPageContext(shop, this.menu); } catch (err) { console.error("Angel's Emporium | the shop's page failed:", err); } }
    // What the town has heard (word travels, look A): beside Who they know.
    let heard = null;
    if (shop) { try { heard = gbWordCardContext(shop); } catch (err) { console.error("Angel's Emporium | what the town has heard failed:", err); } }
    return {
      who, page, heard,
      groups: this.menu.groups.map(g => ({
        label: game.i18n.localize(GB_PANEL_GROUP_LABELS[g.key] ?? GB_PANEL_GROUP_LABELS.other),
        actions: g.actions.map(a => ({
          key: a.key, icon: a.icon,
          label: game.i18n.localize(a.label),
          // What waits there, when a row says (pick 3A): its own line, its pills.
          hint: val(a.hintText) ?? (a.hint ? game.i18n.localize(a.hint) : ""),
          badges: (() => { const b = val(a.badges); return Array.isArray(b) ? b : []; })()
        }))
      }))
    };
  }

  /** One point warmer or cooler, said to the GM as a haggle's would be. */
  static async #onNudge(event, target) {
    const shop = this.shop;
    if (!shop) return;
    const uuid = target?.dataset?.pick ? this.element?.querySelector('select[name="gbWhoNew"]')?.value : target?.dataset?.uuid;
    const actor = uuid ? await fromUuid(uuid) : null;
    if (!actor) return;
    const moved = await gbAdjustReputation(shop, actor, Number(target.dataset.delta) || 0);
    await gbTellReputationMoved(actor, moved);
    this.render();
  }

  /** Word travels: let a deed be known beyond its town. The setting's change draws the card again. */
  static async #onWordKnown(event, target) {
    await gbWordEdit(target?.dataset?.id, { state: "known" });
  }

  /** Word travels: keep a deed to its own town. */
  static async #onWordQuiet(event, target) {
    await gbWordEdit(target?.dataset?.id, { state: "quiet" });
  }

  /** Word travels: forget a deed everywhere, asked first. */
  static async #onWordForget(event, target) {
    await gbWordForget(target?.dataset?.id);
  }

  /** Word travels: whether players may hear of a deed as a rumour. */
  static async #onWordHear(event, target) {
    await gbWordEdit(target?.dataset?.id, { hear: !!target?.checked });
  }

  /** Word travels: louder or quieter, for word already let be known. The setting's change works out the spread again. */
  static async #onWordReach(event, target) {
    await gbWordSetReach(target?.dataset?.id, target?.dataset?.reach);
  }

  /** Word travels: the GM's own word about a character, heard first in this shop's town. */
  static async #onWordAdd() {
    if (this.shop) await gbWordAddDialog(this.shop);
  }

  /** A launcher that stays open behind the thing it launched is clutter. */
  static async #onRun(event, target) {
    const key = target?.dataset?.key;
    const action = this.menu.groups.flatMap(g => g.actions).find(a => a.key === key);
    if (!action) return;
    await this.close();
    action.onClick();
  }
}

/**
 * A player's own character sheet, made their way into everything theirs
 * (owner's pick 3A, 0.136.0): the workshop ledger and the players' guide
 * beside the Workbench (the tally went to The Lorekeeper, 0.142.0), so the chip says Bazaar and opens the card.
 * Each only when there is something behind it; a GM's sheets are unchanged.
 * @param {Actor} actor
 * @returns {object[]}
 */
function gbPlayerSheetActions(actor) {
  if (game.user?.isGM || actor?.type !== "character" || !actor?.isOwner || gbShopData(actor)) return [];
  const rows = [];
  const own = (() => { try { return gbAllCommissions().some(r => r?.actorUuid === actor.uuid); } catch { return false; } })();
  // Each row says what waits there when something does (the look as drawn):
  // the next piece of work and when, and how many this character has felled.
  if (gbSetting("craftEnabled", true) !== false || own) {
    // Read when the card opens, not on every render of the sheet (review).
    const hintText = () => {
      let next = null;
      try { next = gbWorkbenchInHand(gbAllCommissions(), actor.uuid, game.time?.worldTime ?? 0)[0] ?? null; } catch { next = null; }
      return next ? gbT("Panel.Hint.MyLedgerNext", { name: next.name, when: next.when }) : undefined;
    };
    rows.push({ key: "myledger", group: "you", label: "GRAND-BAZAAR.Window.Ledger", icon: "fas fa-clipboard-list",
                hint: "GRAND-BAZAAR.Panel.Hint.MyLedger", hintText, onClick: () => gbOpenLedger() });
  }
  // Always there, so the chip always says Bazaar rather than flipping between
  // words as work starts and ends; before the GM builds the guide it says so.
  rows.push({ key: "myguide", group: "you", label: "GRAND-BAZAAR.PlayersGuide.Short", icon: "fas fa-book-open",
              hint: "GRAND-BAZAAR.Panel.Hint.MyGuide", onClick: () => {
                const guide = game.journal?.find?.(j => j?.flags?.[GB_ID]?.playersGuide && j.testUserPermission?.(game.user, "OBSERVER"));
                if (guide) guide.sheet?.render(true);
                else gbInfo("PlayersGuide.NotYet");
              } });
  return rows;
}

/**
 * This file's own contributions: an actor's sheet (the GM's set) and a shop's
 * window (everyone's, and the single place this module reaches beyond the GM:
 * those only open a picker and send a request).
 */
function gbRegisterSheetMenu() {
  gbAddSheetActions(({ kind, doc }) =>
    kind === "actor" && game.user?.isGM ? gbActorSheetButtons(doc) : []);
  gbAddSheetActions(({ kind, doc }) => (kind === "actor" ? gbPlayerSheetActions(doc) : []));
  gbAddSheetActions(({ kind, app }) => {
    if (kind !== "merchant") return [];
    const merchant = gbMerchantOfWindow(app);
    return merchant ? gbMerchantWindowActions(merchant) : [];
  });
}

/**
 * The same, from the Actors tab, where a GM is more likely to be looking at a
 * list of shops than at one open sheet.
 *
 * v13 renamed the hook; both names are registered so this works either side of
 * the change, and the guard stops it being added twice if both fire.
 */
for (const hook of ["getActorContextOptions", "getActorDirectoryEntryContext"]) {
  Hooks.on(hook, (_directory, options) => {
    if (!game.user?.isGM) return;
    if (options.some(o => o.name === "Save to Angel's Emporium")) return;

    options.push({
      name: "Save to Angel's Emporium",
      icon: '<i class="fas fa-box-archive"></i>',
      condition: (target) => {
        const actor = gbActorFromContext(target);
        return !!actor && gbIsArchivable(actor);
      },
      callback: (target) => {
        const actor = gbActorFromContext(target);
        if (actor) gbArchiveOne(actor);
      }
    });
  });
}

/**
 * The actor a directory context menu was opened on.
 *
 * v13 hands the callback an HTMLElement; older builds hand it a jQuery object.
 * Both carry the id in a dataset, under one of two names depending on version.
 *
 * @param {HTMLElement|object} target
 * @returns {Actor|null}
 */
function gbActorFromContext(target) {
  const el = target instanceof HTMLElement ? target : target?.[0];
  const id = el?.dataset?.entryId ?? el?.dataset?.documentId ?? el?.closest?.("[data-entry-id]")?.dataset?.entryId;
  return id ? game.actors.get(id) ?? null : null;
}

/**
 * Ask the player which of their own items they want worked on.
 *
 * Offered only for things this system knows how to improve, so the list is
 * short and nobody picks a potion.
 *
 * @param {Actor} merchant
 */
async function gbPickItemToCommission(merchant) {
  // A GM owns every character, so "the first one they own" was the first in
  // the world, whoever was at the counter (0.135.0). The GM's is whoever they
  // have selected; a player's is their own, as before.
  const actor = game.user.isGM
    ? gbShopperAt(merchant)
    : game.user.character ?? game.actors.find(a => a.type === "character" && a.isOwner);

  if (!actor) {
    if (!game.user.isGM) gbWarn("Main.NoCharacter");
    return;
  }

  const known = gbKnownBaseItems();
  const candidates = actor.items.filter(i =>
    gbIsUpgradable(i, known) && !foundry.utils.getProperty(i, `flags.${GB_ID}.commission`));

  if (!candidates.length) {
    gbInfo("Main.NothingToCommission", { actor: actor.name });
    return;
  }

  const options = candidates.map(i => `<option value="${gbEscapeHtml(i.id)}">${gbEscapeHtml(i.name)}</option>`).join("");

  const itemId = await gbDialog.wait({
    window: { title: "GRAND-BAZAAR.Window.Commission", icon: "fas fa-hammer" },
    content: `
      <div class="grand-bazaar">
        <p>${gbT("Commission.Picker.Question", { shop: gbEscapeHtml(merchant.name), actor: gbEscapeHtml(actor.name) })}</p>
        <select name="itemId" style="width: 100%">${options}</select>
      </div>`,
    buttons: [
      { action: "ask", label: gbT("Commission.Picker.Ask"), default: true,
        callback: (event, button) => button.form.elements.itemId.value },
      { action: "cancel", label: gbT("Commission.Picker.Decline"), callback: () => false }
    ],
    rejectClose: false
  });

  if (!itemId) return;
  gbRequestCommission(merchant, actor.items.get(itemId), actor);
}

/**
 * The shop this window is for, or null if it is not a merchant window.
 *
 * Item Piles' MerchantApp keeps the actor on `merchant`, not the `actor` or
 * `object` a Foundry sheet would use. Verified live: its own prototype exposes
 * only refreshItems, _getHeaderButtons and close.
 *
 * @param {object} app
 * @returns {Actor|null}
 */
function gbMerchantOfWindow(app) {
  const merchant = app?.merchant ?? app?.actor ?? app?.object ?? app?.document;
  if (!(merchant instanceof Actor)) return null;
  if (!foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop`)) return null;
  return merchant;
}

/**
 * What this module adds to a merchant's window, as data.
 *
 * @param {Actor} merchant
 * @returns {Array<{key: string, label: string, icon: string, onClick: Function}>}
 */
function gbMerchantButtons(merchant) {
  const buttons = [
    { key: "haggle", label: "GRAND-BAZAAR.Window.Haggle", icon: "fas fa-comments-dollar",
      group: "counter", hint: "GRAND-BAZAAR.Panel.Hint.Haggle",
      onClick: () => gbOpenSourcePicker(merchant, "haggle") },
    // The half of the counter a party actually spends its time at.
    { key: "sell", label: "GRAND-BAZAAR.Main.Sell", icon: "fas fa-hand-holding-dollar",
      group: "counter", hint: "GRAND-BAZAAR.Panel.Hint.Sell",
      onClick: () => gbOpenSourcePicker(merchant, "sell") },
    { key: "order", label: "GRAND-BAZAAR.Main.Order", icon: "fas fa-scroll",
      group: "counter", hint: "GRAND-BAZAAR.Panel.Hint.Order",
      onClick: () => {
        const actor = gbShopperAt(merchant);
        if (!actor) return;
        if (game.user.isGM) new GBOrderDialog({ merchant, actor }).render(true);
        else gbOpenOrderAsk(merchant, actor);
      } },
    // Only where this world plays stealing (0.140.0).
    ...(gbPlaysOn("stealing") ? [{ key: "steal", label: "GRAND-BAZAAR.Window.Steal", icon: "fas fa-hand",
      group: "behind", hint: "GRAND-BAZAAR.Panel.Hint.Steal",
      onClick: () => gbOpenSourcePicker(merchant, "steal") }] : [])
  ];

  // Only a trade that does this work offers it. Every merchant did until this
  // check existed, so a tavern would undertake to forge a Holy Avenger.
  const shop = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop`);
  const theme = gbResolveTheme(shop?.themeId, gbSetting("themeOverrides", {}));
  if (gbThemeTakesCommissions(theme)) {
    buttons.push({ key: "commission", label: "GRAND-BAZAAR.Window.Commission", icon: "fas fa-hammer",
                   group: "behind", hint: "GRAND-BAZAAR.Panel.Hint.Commission",
                   onClick: () => gbPickItemToCommission(merchant) });
  }

  // Only a trade with something it can work, and only while the feature is
  // on. The theme's works list is the gate, not commissions: an alchemist who
  // cannot put a +1 on a sword can still brew a potion. A distinct icon from
  // Commission's hammer, since the two would otherwise sit side by side
  // looking identical.
  if (gbSetting("craftEnabled", true) && (theme?.works ?? []).length) {
    buttons.push({ key: "workbench", label: "GRAND-BAZAAR.Craft.Button", icon: "fas fa-screwdriver-wrench",
                   group: "behind", hint: "GRAND-BAZAAR.Panel.Hint.ShopWorkbench",
                   onClick: () => {
                     const actor = gbShopperAt(merchant);
                     if (!actor) return;
                     gbOpenWorkbench({ actor, merchant });
                   } });
  }

  return buttons;
}

/**
 * Who is at this shop's counter, or null having said why not.
 *
 * The user's own character first, then the tokens they have selected, and
 * never a shop: see gbShopperFrom. A GM whose only selected token is the shop
 * is told so, because "select a token" reads as nonsense to someone who has.
 *
 * @param {Actor} merchant
 * @returns {Actor|null}
 */
function gbShopperAt(merchant) {
  const candidates = [game.user?.character, ...(globalThis.canvas?.tokens?.controlled ?? []).map(t => t?.actor)]
    .filter(Boolean)
    .map(actor => ({
      actor,
      isShop: !!gbShopData(actor) || !!foundry.utils.getProperty(actor, "flags.item-piles.data.enabled")
    }));
  const actor = gbShopperFrom(merchant, candidates);
  if (!actor) gbWarn(candidates.length ? "Main.NotTheShop" : "Main.NoCharacterSelected");
  return actor;
}

/**
 * Pick something to argue over, then ask.
 *
 * Two modes through one picker: haggling over a price on the shelf, and taking
 * something without paying. Selling has a counter of its own, because a sale is
 * an offer to take or argue with, not a single choice (see sell-ui.js).
 *
 * @param {Actor} merchant
 * @param {"haggle"|"sell"|"steal"} [mode]
 * @param {{actor?: Actor}} [opts]  who is at the counter, when the caller
 *   knows: the Rolls rehearsal names its own character. Otherwise it is found.
 */
async function gbOpenSourcePicker(merchant, mode = "haggle", { actor: chosen = null } = {}) {
  const stealing = mode === "steal";
  const selling = mode === "sell";
  // A Steal left on an old window, after this world stopped playing it (0.140.0).
  if (stealing && !gbPlaysOn("stealing")) return;

  // A shop done haggling still buys. It was a single lock for everything, so a
  // missed haggle stopped the party selling the very thing they had argued over.
  if (!selling && gbHaggleIsLocked(merchant)) {
    gbWarn(stealing ? "Steal.TooClosely" : "Haggle.DoneForTodayShort");
    return;
  }

  const actor = chosen ?? gbShopperAt(merchant);
  if (!actor) return;

  if (selling) {
    gbOpenSellCounter(merchant, actor);
    return;
  }

  const priced = merchant.items.contents
    .filter(i => Number(foundry.utils.getProperty(i, "system.price.value")) > 0)
    // A service is work, not goods. You can haggle over the price of a night's
    // lodging or an hour of a smith's time; you cannot put either in your
    // pocket. Found live, with Reforging and Repairs on the list of things to
    // steal from a blacksmith.
    .filter(i => !stealing || !gbIsServiceStock(i))
    .sort((a, b) => a.name.localeCompare(b.name));

  // One haggle per item: what has been haggled over climbs from its own chat
  // card's Push, not from a fresh haggle (gbPromptHaggle refuses one).
  const haggledAlready = (i) => foundry.utils.getProperty(i, `flags.${GB_ID}.haggle.originalGp`) != null;
  // What the shop window charges this character; free there is nothing to haggle down from (review, 0.130.0).
  const shelf = (i) => gbItemPilesPriceGp(i, { seller: merchant, buyer: actor }) ?? gbPriceToGp(i.system?.price);
  const items = stealing ? priced : priced.filter(i => !haggledAlready(i) && !(!stealing && shelf(i) === 0));

  if (!items.length) {
    // A temple that sells nothing but blessings has plenty priced and nothing
    // to take, so the two cases cannot share a sentence.
    gbWarn(stealing ? "Steal.NothingToTake" : priced.length ? "Haggle.AllHaggled" : "Main.NothingPriced");
    return;
  }

  const options = items.map(i => {
    const weight = Number(foundry.utils.getProperty(i, "system.weight.value")) || 0;
    // In gold, whatever the item is priced in: a torch is 0.01 gp, not "1 gp".
    // What the shop window says it costs this character (playtest, 0.130.0: the
    // list price under it read 200 gp beside a shelf that said 240).
    const price = gbShelfPriceText(shelf(i));
    // Weight is shown when stealing because it is half the difficulty.
    const detail = stealing ? `${price}, ${weight} lb` : price;
    // A middle dot, not an em dash: a standing rule of this project's, and the
    // only place in the module that still broke it.
    return `<option value="${gbEscapeHtml(i.id)}">${gbEscapeHtml(i.name)} &middot; ${gbEscapeHtml(detail)}</option>`;
  }).join("");

  // Across the counter (II, owner's pick A, 2026-11-26): the thing to argue over sits on the counter between the
  // two of them, with the keeper's mood toward this character in words and as a strip.
  const choice = await foundry.applications.api.DialogV2.wait({
    window: {
      title: gbT(stealing ? "Picker.StealTitle" : "Picker.HaggleTitle", { shop: merchant.name }),
      icon: stealing ? "fas fa-hand" : "fas fa-comments-dollar"
    },
    ...gbCounterDialogOptions(actor),
    content: gbCounterHtml({
      merchant, actor, mode: stealing ? "steal" : "haggle",
      thing: `<label for="gb-pick-item">${gbT(stealing ? "Picker.StealLead" : "Picker.HaggleLead", { actor: gbEscapeHtml(actor.name) })}</label>
        <select id="gb-pick-item" name="itemId">${options}</select>`,
      stakes: stealing ? gbT("Picker.StealStakes") : ""
    }),
    buttons: [
      // Its old label, Ask the price, read as a price check (0.135.0).
      { action: "ask", label: gbT(stealing ? "Picker.Steal" : "Picker.Haggle"), default: true,
        callback: (event, button) => button.form.elements.itemId.value },
      { action: "cancel", label: gbT("Picker.Never"), callback: () => false }
    ],
    rejectClose: false
  });

  if (!choice) return;
  const item = merchant.items.get(choice);
  if (!item) return;

  if (!stealing) {
    await gbHaggleOver(merchant, item, actor);
    return;
  }
  // A GM clicking their own button skips the request: they are the approver.
  if (game.user.isGM) await gbPromptSteal({ merchant, item, actor });
  else gbRequestSteal(merchant, item, actor);
}

/**
 * Haggle over one thing on the shelf: the GM's own press opens the prompt (they are the approver), a player's asks
 * the GM. The title bar's picker and the scales on a shelf row (E9) both end here.
 *
 * @param {Actor} merchant
 * @param {Item} item
 * @param {Actor} actor  who is at the counter
 */
async function gbHaggleOver(merchant, item, actor) {
  if (game.user.isGM) await gbPromptHaggle({ merchant, item, actor });
  else gbRequestHaggle(merchant, item, actor);
}

Object.assign(globalThis, { GBBazaarPanel, GB_PANEL_GROUP_LABELS, GB_MENU_ACTION });

// The Bazaar chip in a V2 window's title bar (gbHeaderChip), on any window that offers something.
Hooks.on("renderApplicationV2", (app, element) => {
  try { gbHeaderChip(app, element); }
  catch (err) { console.error("Angel's Emporium | drawing the Emporium chip failed:", err); }
});

(globalThis.GB_RAN ??= new Set()).add("scripts/main.js");
