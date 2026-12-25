/**
 * grand-bazaar | harvest-book-ui.js
 *
 * The harvest books in this world: every journal flagged as one, read page by
 * page into entries (harvest-book.js), remembered until a page changes. And
 * the loot a book says a body carries, made into an item when it is taken.
 */

let gbHarvestBookMemo = null;

/** Read every flagged journal's pages once, until one of them changes. */
function gbReadHarvestBooks() {
  if (gbHarvestBookMemo) return gbHarvestBookMemo;
  const known = { materials: GB_BODY_MATERIALS, parts: gbHarvestPartNames(), tools: GB_DND5E_TOOL_IDS };
  const entries = [];
  const problems = [];
  // The names already read (0.184.2: comparing each page with every one before it was most of the reading).
  const seen = new Set();
  // A collection, or anything else a stand-in world calls its journal.
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  // A campaign's own books before the standard one, so theirs is the page that stands (0.141.0).
  for (const journal of gbHarvestBookJournals()) {
    const book = foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook`);
    for (const page of all(journal.pages)) {
      if (page?.type && page.type !== "text") continue;
      // A generated book's page rules its creature only once a GM edited it (gbBookPageRules).
      if (!gbBookPageRules({ generated: !!book.generated, html: page?.text?.content ?? "",
        mirrorOf: foundry.utils.getProperty(page, `flags.${GB_ID}.mirrorOf`) ?? "",
        placedHash: foundry.utils.getProperty(page, `flags.${GB_ID}.placedHash`) ?? "" })) continue;
      const read = gbParseHarvestBookPage(page?.text?.content ?? "", page?.name, known);
      // One page per creature: a second book (or a copied page) never doubles
      // its parts or its recipes. The first read stands.
      const name = gbBookName(read.entry.creature);
      if (seen.has(name)) continue;
      seen.add(name);
      entries.push(read.entry);
      problems.push(...read.problems.map(p => ({ page: String(page?.name ?? ""), ...p })));
    }
  }
  gbHarvestBookMemo = { entries, problems };
  return gbHarvestBookMemo;
}

/** Every journal flagged as a harvest book, in the order they are read (gbOrderHarvestBooks). */
function gbHarvestBookJournals() {
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  return gbOrderHarvestBooks(all(game.journal).filter(j => foundry.utils.getProperty(j, `flags.${GB_ID}.harvestBook`)));
}

/** Every creature's entry, from every harvest book in the world. */
function gbHarvestBooks() {
  return gbReadHarvestBooks().entries;
}

/** Every row the books could not read, with its page and why. */
function gbHarvestBookProblems() {
  return gbReadHarvestBooks().problems;
}

/** Forget what was read, so the next harvest reads the books again. */
function gbForgetHarvestBooks() {
  gbHarvestBookMemo = null;
}

/**
 * Is this page or journal a harvest book's, or did this change make a journal one, or stop it being one? Every other page
 * written (the Lorekeeper writes one for each new face as a fight begins) had the whole book read again (0.184.2).
 */
function gbTouchesHarvestBook(doc, change) {
  if (!doc) return true;
  const journal = doc.documentName === "JournalEntryPage" ? doc.parent : doc;
  if (!journal || foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook`)) return true;
  return Object.keys(foundry.utils.flattenObject(change?.flags ?? {})).some(k => k.includes(GB_ID)) || Object.keys(change ?? {}).some(k => k.startsWith("flags."));
}

for (const hook of ["createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage",
                    "createJournalEntry", "updateJournalEntry", "deleteJournalEntry"]) {
  Hooks.on(hook, (doc, change) => { if (gbTouchesHarvestBook(doc, change)) gbForgetHarvestBooks(); });
}

/**
 * A book's loot, as the item it becomes: the real item when the packs hold
 * one by that name (the mundane pack, then the magic one), otherwise plain
 * loot made from its row.
 *
 * @param {{name: string, qty: number, worthGp: number, lore?: string}} row
 * @returns {Promise<object>} item data
 */
async function gbBookLootItemData(row) {
  const qty = Math.max(1, Math.round(Number(row?.qty) || 1));
  const real = await gbStomachThingData(row?.name);
  if (real) {
    foundry.utils.setProperty(real, "system.quantity", qty);
    return real;
  }
  return {
    name: String(row?.name ?? ""),
    type: "loot",
    img: "icons/svg/item-bag.svg",
    system: {
      quantity: qty,
      price: { value: Number(row?.worthGp) || 0, denomination: "gp" },
      description: { value: row?.lore ? `<p>${gbEscapeHtml(row.lore)}</p>` : "", chat: "" },
      type: { value: "treasure", subtype: "" }
    }
  };
}

/** The module or system an actor was imported from ("" for a hand-made one). */
function gbActorSourcePackage(a) {
  const source = String(a?._stats?.compendiumSource ?? a?.flags?.core?.sourceId ?? "");
  return source.startsWith("Compendium.") ? source.split(".")[1] ?? "" : "";
}

/**
 * For each module or system, how many of the book's creatures this world has
 * a copy of from it (0.183.1). The book's own adventure has the most, so its
 * copies win over the same creature brought in by another module's shop.
 * @param {string[]} names
 * @returns {Map<string, number>}
 */
function gbBookSourceScores(names) {
  const scores = new Map();
  for (const name of new Set(names)) {
    const from = new Set((game.actors?.filter?.(a => a.name === name) ?? []).map(gbActorSourcePackage).filter(Boolean));
    for (const p of from) scores.set(p, (scores.get(p) ?? 0) + 1);
  }
  return scores;
}

/**
 * The world's actor of that name: one imported from a compendium or an
 * adventure first (a hand-made copy of the same name is the GM's scratch);
 * among those, one from the module most of the book's creatures come from
 * (`scores`, gbBookSourceScores), then one filed in a folder over a stray
 * (0.183.1: in one adventure world a creature's page opened another
 * module's copy of it). Else the system's own creature of that name (`packed`,
 * from gbBookPackedActors), so a page of the standard book in a world
 * without the creature still opens its statblock.
 */
function gbHarvestBookActorUuid(name, packed = null, scores = null) {
  const named = [...(game.actors?.filter?.(a => a.name === name) ?? [])];
  const rank = (a) => { const p = gbActorSourcePackage(a); return [p ? 1 : 0, p ? scores?.get?.(p) ?? 0 : 0, a?.folder ? 1 : 0]; };
  let best = null, bestRank = null;
  for (const a of named) {
    const r = rank(a);
    if (!best || r[0] > bestRank[0] || (r[0] === bestRank[0] && (r[1] > bestRank[1] || (r[1] === bestRank[1] && r[2] > bestRank[2])))) { best = a; bestRank = r; }
  }
  return best?.uuid ?? packed?.get?.(name) ?? "";
}

/**
 * The system's creatures by name, as statblock links: this world's rules'
 * pack first, then the other's, so a creature only the other rules have
 * still opens (found live: 34 SRD pages had no link in a 2014 world).
 * Empty when neither can be read.
 */
async function gbBookPackedActors() {
  const out = new Map();
  const first = typeof gbMonsterPacks === "function" ? gbMonsterPacks() : [];
  const both = ["dnd5e.actors24", "dnd5e.monsters"].map(id => game.packs?.get?.(id)).filter(Boolean);
  for (const pack of [...new Set([...first, ...both])]) {
    try {
      for (const e of await pack.getIndex()) {
        if (e?.name && !out.has(e.name)) out.set(e.name, e.uuid ?? `Compendium.${pack.collection}.Actor.${e._id}`);
      }
    } catch (err) { console.warn("Angel's Emporium | could not read the monster pack for statblock links:", err); }
  }
  return out;
}

/**
 * Place a harvest book in this world, or bring one already placed up to date:
 * one page per creature, A to Z, each linked to its statblock. A page a GM has
 * edited since it was placed is kept as they left it. Each book is its own
 * journal, found by its id (gbHarvestBookId): the standard one the module
 * ships (`standard`), and any a GM imports from a file (0.141.0).
 *
 * @param {{version?: string, id?: string, book: string, creatures: object[]}} data
 * @param {{standard?: boolean}} [opts]
 * @returns {Promise<{book: string, made: string[], refreshed: string[], kept: string[], left: string[]}>}
 */
function gbPlaceHarvestBook(data, opts = {}) {
  return gbOneAtATime("harvest-book", () => gbPlaceHarvestBookNow(data, opts));
}

async function gbPlaceHarvestBookNow(data, { standard = false } = {}) {
  const id = gbHarvestBookId(data);
  const name = String(data?.book ?? "").trim() || gbT("HarvestFile.Untitled");
  const flag = { version: String(data?.version ?? ""), id, ...(standard ? { standard: true } : {}) };
  // The book of this id already placed, whatever a GM has since renamed it;
  // never a journal of theirs that only shares its name, and never the generated book.
  let journal = gbFindBookJournal({ generated: false, id });
  if (journal) await journal.setFlag(GB_ID, "harvestBook", flag);
  else journal = await JournalEntry.create({ name, flags: { [GB_ID]: { harvestBook: flag } } });
  await gbFileJournal(journal);

  const packed = await gbBookPackedActors();
  const entries = [...(data?.creatures ?? [])].sort((a, b) => String(a.creature).localeCompare(String(b.creature)));
  const scores = gbBookSourceScores(entries.map(e => e.actor || e.creature));
  const wanted = entries.map(e => ({ name: e.creature, html: gbHarvestBookPageHtml(e, gbHarvestBookActorUuid(e.actor || e.creature, packed, scores)) }));
  return { book: String(journal.name ?? name), ...await gbWriteBookPages(journal, wanted) };
}

/**
 * A book's pages, brought to what is wanted: new ones made, the module's own
 * refreshed, a GM's edited ones kept, every page A to Z. Made in batches of a
 * hundred, so a bestiary of hundreds is no single enormous request.
 *
 * @param {JournalEntry} journal
 * @param {Array<{name: string, html: string}>} wanted
 * @returns {Promise<{made: string[], refreshed: string[], kept: string[], left: string[]}>}
 */
async function gbWriteBookPages(journal, wanted) {
  const pages = [...(journal.pages?.contents ?? journal.pages ?? [])];
  const byName = new Map(pages.map(p => [p.name, p]));
  const copies = new Set(pages.filter(p => foundry.utils.getProperty(p, `flags.${GB_ID}.mirrorOf`)).map(p => p.name));
  const plan = gbPlanHarvestBook(pages.map(p => ({ name: p.name, html: p.text?.content ?? "",
    placedHash: foundry.utils.getProperty(p, `flags.${GB_ID}.placedHash`) ?? "",
    layout: foundry.utils.getProperty(p, `flags.${GB_ID}.layout`) })), wanted);
  const order = new Map(plan.sort);
  // A copy is always its page's: a GM's edit to it is rewritten, not kept.
  // Only a page that already is a copy; a generated page a GM edited stays theirs.
  const forced = plan.keep.filter(k => k.force && copies.has(k.name));
  plan.refresh.push(...forced);
  plan.keep = plan.keep.filter(k => !forced.includes(k));
  // Each page stamped as it is written, and again from what Foundry stored: a
  // press cut short leaves no unstamped page, which would rule the harvest.
  const stampOf = (w, html = w.html) => ({ [GB_ID]: { placedHash: gbBookTextHash(html ?? ""), layout: GB_BOOK_LAYOUT,
    mirrorOf: w?.mirrorOf ?? null, mirrorBook: w?.mirrorBook ?? null } });

  const made = [];
  for (let i = 0; i < plan.make.length; i += 100) {
    made.push(...await journal.createEmbeddedDocuments("JournalEntryPage", plan.make.slice(i, i + 100).map(w => ({
      name: w.name, type: "text", sort: order.get(w.name), text: { content: w.html, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML },
      flags: stampOf(w)
    }))));
  }
  const refreshed = plan.refresh.length ? await journal.updateEmbeddedDocuments("JournalEntryPage",
    plan.refresh.map(w => ({ _id: byName.get(w.name).id, "text.content": w.html, flags: stampOf(w) }))) : [];
  // The fingerprint of the page's text as Foundry stored it, and the layout it
  // was written in: an editor save that changes nothing is no edit.
  // And what it copies, if it is a copy (none, if it no longer is).
  const wantedBy = new Map((wanted ?? []).map(w => [String(w.name), w]));
  const stamps = [...made, ...refreshed].filter(Boolean).map(page => {
    const w = wantedBy.get(String(page.name ?? "")) ?? wantedBy.get(String(pages.find(p => p.id === page.id)?.name ?? ""));
    return { _id: page.id, flags: stampOf(w, page.text?.content ?? "") };
  });
  if (stamps.length) await journal.updateEmbeddedDocuments("JournalEntryPage", stamps);
  // Every page already there takes its place A to Z, edited or not.
  const resort = pages.filter(p => order.has(p.name) && p.sort !== order.get(p.name)).map(p => ({ _id: p.id, sort: order.get(p.name) }));
  if (resort.length) await journal.updateEmbeddedDocuments("JournalEntryPage", resort);
  gbForgetHarvestBooks();
  return { made: plan.make.map(w => w.name), refreshed: plan.refresh.map(w => w.name),
           kept: plan.keep.map(w => w.name), left: plan.leave.map(p => p.name) };
}

/**
 * The harvest book a button places: a hand-written one by its id, or the
 * generated one. Found by its flag, whatever a GM has renamed it.
 *
 * @param {{generated?: boolean, id?: string|null}} opts  with no id, the first of its kind
 * @returns {JournalEntry|null}
 */
function gbFindBookJournal({ generated = false, id = null } = {}) {
  return game.journal?.find?.(j => {
    const book = foundry.utils.getProperty(j, `flags.${GB_ID}.harvestBook`);
    if (!book || !!book.generated !== !!generated) return false;
    return generated || !id || gbHarvestBookIdOf(book) === id;
  }) ?? null;
}

/** Every page of a hand-written harvest book, which the generated book copies. */
function gbAuthoredBookPages() {
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  return gbHarvestBookJournals().filter(j => !foundry.utils.getProperty(j, `flags.${GB_ID}.harvestBook`)?.generated).flatMap(j => all(j.pages).filter(p => !p?.type || p.type === "text")
    .map(p => ({ name: String(p?.name ?? ""), html: p?.text?.content ?? "", uuid: p?.uuid ?? "", book: String(j?.name ?? "") })))
    .filter(p => p.name);
}

/**
 * A page a GM deletes from the generated book stays out: remembered on the
 * book, so the next press does not make it again. Only on the deleting GM's
 * client; the module itself never deletes a page.
 */
function gbRememberSkipped(page, options, userId) {
  if (!game.user?.isGM || userId !== game.user.id) return Promise.resolve();
  const journal = page?.parent;
  if (!foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook`)?.generated) return Promise.resolve();
  const name = String(page?.name ?? "");
  if (!name) return Promise.resolve();
  // One at a time, each reading the list afresh: pages deleted together are all kept.
  return gbOneAtATime(`skip:${journal?.id ?? "bestiary"}`, async () => {
    const book = foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook`) ?? {};
    const skipped = [...(book.skipped ?? [])];
    if (skipped.includes(name)) return;
    await journal.setFlag(GB_ID, "harvestBook", { ...book, skipped: [...skipped, name] });
  }).catch(err => console.warn("Angel's Emporium | remembering a deleted page failed:", err));
}

Hooks.on("deleteJournalEntryPage", (page, options, userId) => { gbRememberSkipped(page, options, userId); });

/**
 * An edit to a hand-written page reaches its copy in the generated book at
 * once, on the editing GM's client, so the two books never disagree between
 * presses.
 */
async function gbSyncMirror(page, changes, options, userId) {
  if (!game.user?.isGM || userId !== game.user.id) return;
  if (foundry.utils.getProperty(changes, "text.content") === undefined) return;
  const book = foundry.utils.getProperty(page?.parent, `flags.${GB_ID}.harvestBook`);
  if (!book || book.generated) return;
  const bestiary = gbFindBookJournal({ generated: true });
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  const copy = all(bestiary?.pages).find(p => foundry.utils.getProperty(p, `flags.${GB_ID}.mirrorOf`) === page.uuid);
  if (!copy) return;
  const html = page.text?.content ?? "";
  try {
    await bestiary.updateEmbeddedDocuments("JournalEntryPage", [{ _id: copy.id, "text.content": html,
      flags: { [GB_ID]: { placedHash: gbBookTextHash(html), layout: GB_BOOK_LAYOUT } } }]);
  } catch (err) {
    console.warn("Angel's Emporium | bringing a copied page up to date failed:", err);
  }
}

Hooks.on("updateJournalEntryPage", (page, changes, options, userId) => { gbSyncMirror(page, changes, options, userId); });

/** The settings that change what a creature's body yields, and so what a generated page says. */
const GB_BOOK_YIELD_SETTINGS = Object.freeze(["harvestYieldScale", "rareParts", "extraParts", "harvestJournal"]);

/**
 * A generated page says what a creature yielded when it was last pressed, and
 * the harvest follows the settings as they are: when one of those changes, the
 * GM is told to press again.
 */
function gbNoteBookStale(setting) {
  if (!game.user?.isGM) return;
  const key = String(setting?.key ?? "");
  if (!GB_BOOK_YIELD_SETTINGS.some(k => key === `${GB_ID}.${k}`)) return;
  if (!gbFindBookJournal({ generated: true })) return;
  ui.notifications.info(gbT("BestiaryBook.Stale"));
}

Hooks.on("updateSetting", (setting) => { gbNoteBookStale(setting); });

/**
 * Place Bestiary Harvest, or bring it up to date: a page for every creature in
 * this world that yields parts and has no hand-written page
 * (gbBestiaryCandidates), each what the module's own rules yield for it
 * (gbHarvestOffer, as though it had just died of nothing in particular), with
 * its statblock's source when the sheet names one.
 *
 * @returns {Promise<{made: string[], refreshed: string[], kept: string[], left: string[], skipped: number}>}
 */
function gbPlaceBestiaryBook() {
  return gbOneAtATime("bestiary-book", () => gbPlaceBestiaryBookNow());
}

/** The name of the top-level folder a document sits in, or "". */
function gbTopFolderName(doc) {
  let folder = doc?.folder ?? null;
  while (folder?.folder) folder = folder.folder;
  return String(folder?.name ?? "");
}

/**
 * One actor as Bestiary Harvest reads it (gbBestiaryCandidates' row), what
 * its body yields fresh; null for anything not an npc, or one that cannot be read.
 *
 * @param {Actor} actor
 * @param {User[]} players  whose ownership makes it a companion
 * @param {{folder?: string}} [opts]  its top-level folder's name
 * @returns {object|null}
 */
function gbBestiaryRowOf(actor, players, { folder = "" } = {}) {
  if (actor?.type !== "npc") return null;
  let facts = null;
  let harvest = [];
  try {
    facts = { ...gbCreatureFacts(actor), killedBy: "" };
    harvest = gbHarvestOffer(actor, facts, { fresh: true }).harvest ?? [];
  } catch (err) {
    console.warn(`Angel's Emporium | could not read ${actor?.name} for Bestiary Harvest:`, err);
    return null;
  }
  return { actor, facts, harvest, name: actor.name, npc: true, type: facts.type, swarm: facts.swarm,
    hpMax: Number(foundry.utils.getProperty(actor, "system.attributes.hp.max")) || 0,
    shop: typeof gbShopData === "function" && !!gbShopData(actor),
    pile: !!game.itempiles?.API?.isValidItemPile?.(actor),
    playerOwned: (players ?? []).some(u => actor.testUserPermission?.(u, "OWNER")),
    yields: harvest.length > 0, folder };
}

/**
 * The creatures of the ticked Actor compendiums, each pack in turn and its
 * documents loaded once, with a notice of the progress. A pack that cannot be
 * read is passed over.
 *
 * @param {string[]} packIds  the bestiaryPacks setting, in its order
 * @returns {Promise<object[]>} rows as gbBestiaryRowOf makes them
 */
async function gbBestiaryPackRows(packIds) {
  const packs = [...new Set(packIds ?? [])].map(id => game.packs?.get?.(id)).filter(p => p?.documentName === "Actor");
  if (!packs.length) return [];
  const notice = ui.notifications?.info?.(gbT("BestiaryBook.ReadingPacks"), { progress: true });
  const rows = [];
  for (const [i, pack] of packs.entries()) {
    try {
      for (const actor of await pack.getDocuments()) {
        const row = gbBestiaryRowOf(actor, []);
        if (row) rows.push(row);
      }
    } catch (err) {
      console.warn(`Angel's Emporium | could not read the compendium ${pack.collection} for Bestiary Harvest:`, err);
    }
    notice?.update?.({ pct: (i + 1) / packs.length });
  }
  return rows;
}

async function gbPlaceBestiaryBookNow() {
  const version = String(game.modules?.get?.(GB_ID)?.version ?? "");
  let journal = gbFindBookJournal({ generated: true });
  if (journal) {
    const book = foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook`) ?? {};
    await journal.setFlag(GB_ID, "harvestBook", { ...book, version, generated: true });
  } else {
    journal = await JournalEntry.create({ name: gbT("BestiaryBook.Name"),
      flags: { [GB_ID]: { harvestBook: { version, generated: true, skipped: [] } } } });
  }
  await gbFileJournal(journal);
  const skipped = foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook.skipped`) ?? [];
  const players = (game.users ?? []).filter(u => !u.isGM);
  const rows = [];
  for (const actor of game.actors ?? []) {
    const row = gbBestiaryRowOf(actor, players, { folder: gbTopFolderName(actor) });
    if (row) rows.push(row);
  }
  // Then each ticked compendium's: a creature already read keeps its first page, the world's (gbBestiaryCandidates).
  rows.push(...await gbBestiaryPackRows(gbSetting("bestiaryPacks", []) ?? []));
  const chosen = gbBestiaryCandidates(rows, { skipped });
  // A creature with a hand-written page gets a copy of it (gbBestiaryWanted).
  const wanted = gbBestiaryWanted(chosen, gbAuthoredBookPages(), (r) => {
    const source = gbBookSource(foundry.utils.getProperty(r.actor, "system.source"), CONFIG.DND5E?.sourceBooks ?? {});
    return gbHarvestBookPageHtml(gbGeneratedBookEntry(r.facts, r.harvest, source), r.actor.uuid);
  });
  return { ...await gbWriteBookPages(journal, wanted), skipped: skipped.length };
}

/**
 * Build all journals (owner's ask, 0.116.0): Starter journals, then the SRD
 * harvest book (0.141.0; it was one campaign's own book before), then the
 * Bestiary book, which copies the hand-written pages. Each press says what it
 * did, as from its own row; one failing is logged and the next still runs.
 */
async function gbBuildAllJournals() {
  if (!game.user?.isGM) return;
  const presses = [gbPressStarterJournals, gbPressSrdBook, gbPressBestiaryBook];
  for (const press of presses) {
    try { await press(); }
    catch (err) { console.error(`Angel's Emporium | building journals: ${press.name} failed:`, err); }
  }
}

/** The Tools row: place Bestiary Harvest, and say what happened. */
async function gbPressBestiaryBook() {
  if (!game.user?.isGM) return;
  let result;
  try {
    result = await gbPlaceBestiaryBook();
  } catch (err) {
    console.error("Angel's Emporium | placing Bestiary Harvest failed:", err);
    ui.notifications.error(gbT("BestiaryBook.Failed"));
    return;
  }
  ui.notifications.info(gbBestiaryPressSaid(result));
}

/** The creatures named in a notice before a count takes over. */
const GB_BESTIARY_NAMED = 6;

/**
 * What a press did, said: a few new creatures by name, many by count, then
 * what was refreshed, kept and left out.
 *
 * @param {{made: string[], refreshed: string[], kept: string[], skipped: number}} result
 * @returns {string}
 */
function gbBestiaryPressSaid({ made = [], refreshed = [], kept = [], skipped = 0 } = {}) {
  const said = [
    !made.length ? "" : made.length > GB_BESTIARY_NAMED ? gbCount("BestiaryBook.Made", made.length)
      : gbT(made.length === 1 ? "BestiaryBook.MadeName" : "BestiaryBook.MadeNames", { names: gbListWords(made) }),
    refreshed.length ? gbCount("HarvestBook.Refreshed", refreshed.length) : "",
    kept.length ? gbCount("HarvestBook.Kept", kept.length, { names: kept.join(", ") }) : "",
    skipped ? gbCount("BestiaryBook.Skipped", skipped) : ""
  ].filter(Boolean);
  return said.length ? said.join(" ") : gbT("BestiaryBook.There");
}

/**
 * The creatures a press of Bestiary harvest book would add now, read cheaply:
 * only an actor with no page is asked what it yields. Null before the book
 * is first placed.
 *
 * @returns {string[]|null}
 */
function gbBestiaryWhatsNew() {
  const journal = gbFindBookJournal({ generated: true });
  if (!journal) return null;
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  const pages = all(journal.pages).map(p => String(p.name ?? ""));
  const have = new Set(pages.map(gbBookName));
  const skipped = foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook.skipped`) ?? [];
  const players = all(game.users).filter(u => !u.isGM);
  const rows = [];
  for (const actor of all(game.actors)) {
    if (actor?.type !== "npc" || have.has(gbBookName(actor.name))) continue;
    let facts = null;
    try { facts = gbCreatureFacts(actor); } catch { continue; }
    const row = { name: actor.name, npc: true, type: facts.type, swarm: facts.swarm,
      hpMax: Number(foundry.utils.getProperty(actor, "system.attributes.hp.max")) || 0,
      shop: typeof gbShopData === "function" && !!gbShopData(actor),
      pile: !!game.itempiles?.API?.isValidItemPile?.(actor),
      playerOwned: players.some(u => actor.testUserPermission?.(u, "OWNER")),
      yields: true, folder: gbTopFolderName(actor) };
    // Only a creature that could have a page is asked what it yields, the one costly read.
    if (!gbBestiaryCandidates([row], { skipped }).length) continue;
    try { row.yields = (gbHarvestOffer(actor, { ...facts, killedBy: "" }, { fresh: true }).harvest ?? []).length > 0; } catch { continue; }
    rows.push(row);
  }
  return gbBestiaryNewNames(rows, pages, { skipped });
}

/**
 * The Tools row: place the standard harvest book the module ships, for the
 * SRD's creatures (0.141.0; it shipped one campaign's book, written for a paid
 * campaign, which is now a file its owner imports), and say what happened.
 */
async function gbPressSrdBook() {
  return gbPressShippedBook("srd-harvest.json");
}

/**
 * Place a harvest book the module ships in data/, by its file: the SRD book,
 * or the Dawn of Defiance book in an SW5E world (0.151.0).
 *
 * @param {string} file
 */
async function gbPressShippedBook(file) {
  if (!game.user?.isGM) return;
  let data = null;
  try {
    data = await (await fetch(`modules/${GB_ID}/data/${file}`)).json();
  } catch (err) {
    console.warn("Angel's Emporium | could not read the harvest book the module ships:", err);
    ui.notifications.warn(gbT("HarvestBook.NoData"));
    return;
  }
  ui.notifications.info(gbBookPressSaid(await gbPlaceHarvestBook(data, { standard: true })));
}

/** What placing a book did, said: its new pages, those brought up to date, and those kept as a GM edited them. */
function gbBookPressSaid({ book = "", made = [], refreshed = [], kept = [] } = {}) {
  const said = [
    made.length ? gbCount("HarvestFile.Made", made.length, { book }) : "",
    refreshed.length ? gbCount("HarvestBook.Refreshed", refreshed.length) : "",
    kept.length ? gbCount("HarvestBook.Kept", kept.length, { names: kept.join(", ") }) : ""
  ].filter(Boolean);
  return said.length ? said.join(" ") : gbT("HarvestFile.There", { book });
}

/** What the harvest knows, for reading a page as it will. */
function gbBookKnown() {
  return { materials: GB_BODY_MATERIALS, parts: gbHarvestPartNames(), tools: GB_DND5E_TOOL_IDS };
}

/** The Tools row Harvest book files: import a book from a file, or export one to a file. */
async function gbOpenBookFiles() {
  if (!game.user?.isGM) return;
  const choice = await gbDialog.wait({
    window: { title: "GRAND-BAZAAR.HarvestFile.Title", icon: "fas fa-feather-pointed" },
    // On paper like every other window of ours (audit, 2026-11-26: it was the one plain Foundry dialog left).
    classes: ["grand-bazaar", "gb-dialog"],
    content: `<p>${gbEscapeHtml(gbT("HarvestFile.Intro"))}</p>`,
    buttons: [
      { action: "import", label: "GRAND-BAZAAR.HarvestFile.Import", icon: "fas fa-file-import", default: true },
      { action: "export", label: "GRAND-BAZAAR.HarvestFile.Export", icon: "fas fa-file-export", act: false }
    ],
    rejectClose: false
  });
  if (choice === "import") return gbImportHarvestBookFile();
  if (choice === "export") return gbExportHarvestBook();
}

/**
 * Import a harvest book from a file (0.141.0): checked page by page as the
 * harvest will read it (gbCheckHarvestBookFile), said what it will do, and
 * placed as its own book once the GM agrees. A file whose id is a book here
 * already updates that book, keeping the pages a GM has edited.
 */
async function gbImportHarvestBookFile() {
  const file = await gbDialog.prompt({
    window: { title: "GRAND-BAZAAR.HarvestFile.ImportTitle", icon: "fas fa-file-import" },
    classes: ["grand-bazaar", "gb-dialog"],
    content: `<p>${gbEscapeHtml(gbT("HarvestFile.ImportHint"))}</p><input type="file" name="file" accept=".json,application/json">`,
    ok: { label: "GRAND-BAZAAR.HarvestFile.Read", callback: (event, button) => button?.form?.elements?.file?.files?.[0] ?? null },
    rejectClose: false
  });
  if (!file) return;
  let data = null;
  try { data = JSON.parse(await file.text()); } catch { gbWarn("HarvestFile.NotJson", { file: file.name }); return; }
  const check = gbCheckHarvestBookFile(data, gbBookKnown());
  if (check.fatal) { gbWarn(check.fatal, { file: file.name }); return; }
  const book = check.book || String(file.name).replace(/\.json$/i, "");
  const there = gbFindBookJournal({ generated: false, id: check.id });
  const lines = [
    there ? gbCount("HarvestFile.Updates", check.entries.length, { book: there.name })
      : gbCount("HarvestFile.Makes", check.entries.length, { book }),
    check.problems.length ? gbCount("HarvestFile.Problems", check.problems.length) : ""
  ].filter(Boolean).map(line => `<p>${gbEscapeHtml(line)}</p>`).join("");
  const rows = check.problems.slice(0, 8)
    .map(p => `<li>${gbEscapeHtml(`${p.creature}: ${p.reason}${p.row ? ` (${p.row})` : ""}`)}</li>`).join("");
  const yes = await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.HarvestFile.ImportTitle", icon: "fas fa-file-import" },
    content: `${lines}${rows ? `<ul>${rows}</ul>` : ""}`,
    rejectClose: false
  });
  if (!yes) return;
  ui.notifications.info(gbBookPressSaid(await gbPlaceHarvestBook({ version: String(data.version ?? ""), id: check.id, book, creatures: check.entries })));
}

/**
 * Export a harvest book to a file (0.141.0), in the format a book is imported
 * from: to keep, to share, or to copy as the start of a campaign's own. With
 * more than one book in the world, the GM picks which.
 */
async function gbExportHarvestBook() {
  const books = gbHarvestBookJournals();
  if (!books.length) { gbWarn("HarvestFile.NoBooks"); return; }
  let journal = books[0];
  if (books.length > 1) {
    const options = books.map((j, i) => `<option value="${i}">${gbEscapeHtml(j.name)}</option>`).join("");
    const at = await gbDialog.prompt({
      window: { title: "GRAND-BAZAAR.HarvestFile.ExportTitle", icon: "fas fa-file-export" },
      content: `<p>${gbEscapeHtml(gbT("HarvestFile.ExportHint"))}</p><select name="book">${options}</select>`,
      ok: { label: "GRAND-BAZAAR.HarvestFile.Export", callback: (event, button) => button?.form?.elements?.book?.value ?? null },
      rejectClose: false
    });
    if (at === null || at === undefined || !books[Number(at)]) return;
    journal = books[Number(at)];
  }
  const flag = foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook`) ?? {};
  const id = flag.generated ? gbHarvestBookId({ book: journal.name }) : gbHarvestBookIdOf(flag);
  const all = (list) => [...(list?.contents ?? (typeof list?.[Symbol.iterator] === "function" ? list : []))];
  const { data, problems } = gbHarvestBookFileData({ book: journal.name, id, version: gbLoadedVersion(),
    pages: all(journal.pages).map(p => ({ name: p.name, type: p.type, html: p.text?.content ?? "" })) }, gbBookKnown());
  const file = `${id}.json`;
  foundry.utils.saveDataToFile(JSON.stringify(data, null, 2), "application/json", file);
  gbInfoCount("HarvestFile.Saved", data.creatures.length, { file });
  if (problems.length) ui.notifications.warn(`${GB_TITLE}: ${gbCount("HarvestFile.SavedProblems", problems.length)}`);
}

/**
 * The recipe journal's name and the harvest journal's, as their settings name
 * them; blank when a GM blanked the setting, which turns that journal off
 * (gbWorldRecipes, gbWorldHarvestTable), and so its read-out.
 */
function gbBazaarJournalNames() {
  return { recipes: String(gbSetting("craftRecipeJournal", "Bazaar Recipes") ?? "").trim(),
    harvest: String(gbSetting("harvestJournal", "Bazaar Harvest") ?? "").trim(),
    parts: "Bazaar Creature Parts" };
}

/** Every recipe the module ships, by id: a journal line with one of these ids replaces it. */
function gbBuiltInRecipeIds() {
  let book = [];
  try { book = gbBookRecipes(gbHarvestBooks(), typeof gbCraftRules === "function" ? gbCraftRules() : {}); } catch { book = []; }
  return [...GB_RECIPES, ...GB_RARE_RECIPES, ...GB_FEATURE_RECIPES, ...GB_MATERIAL_RECIPES, ...book].map(r => r.id);
}

/**
 * The recipes the module comes with, as the Workbench reads them
 * (gbWorldRecipes): the features' and materials' graded by this world's
 * crafting ladder. A harvest book's own recipes are left to its pages.
 */
function gbBuiltInRecipeRows() {
  const rules = typeof gbCraftRules === "function" ? gbCraftRules() : {};
  return [...GB_RECIPES, ...GB_RARE_RECIPES,
    ...(typeof gbFeatureRecipes === "function" ? gbFeatureRecipes(rules) : GB_FEATURE_RECIPES),
    ...(typeof gbMaterialRecipes === "function" ? gbMaterialRecipes(rules) : GB_MATERIAL_RECIPES)];
}

/**
 * Bazaar Recipes' Built-in recipes page for this world (gbBuiltInRecipesHtml).
 * With no options, the page players see, which is what is stored.
 *
 * @param {{gm?: boolean, replaced?: Iterable<string>}} [opts]
 * @returns {string}
 */
function gbBuiltInsPageHtml({ gm = false, replaced = [] } = {}) {
  return gbBuiltInRecipesHtml({ rows: gbBuiltInRecipeRows(), gm, replaced, config: gbBookCraftConfig(),
    prices: typeof GB_CRAFT_MUNDANE_PRICES === "object" ? GB_CRAFT_MUNDANE_PRICES : {} });
}

/**
 * Bazaar Recipes' Built-in recipes page, drawn where it is read from the
 * module's own table, so it always shows this version and this world's
 * settings: the GM's with each recipe's id and the ones their lines replace,
 * players' clean. A page the GM has changed since it was written is theirs,
 * and shown as they left it.
 *
 * @param {JournalEntryPageSheet} sheet
 * @param {HTMLElement} element
 */
function gbShowBuiltInsPage(sheet, element) {
  const page = sheet?.document;
  if (gbReferencePageEdited(page?.flags?.[GB_ID], String(page?.text?.content ?? ""))) return;
  const root = typeof element?.querySelector === "function" ? element : element?.[0];
  const content = root?.querySelector?.(".journal-page-content");
  if (!content) return;
  try {
    // The ids the GM's own lines use, read as the Workbench reads them: only
    // from the journal it reads (gbWorldRecipes, the first of that name),
    // never a copy of the same name, and guide pages left out (gbJournalText).
    const names = gbBazaarJournalNames();
    const reads = names.recipes ? game.journal?.getName?.(names.recipes) : null;
    const here = page?.parent;
    const replaced = reads && here && (reads === here || (reads.id && reads.id === here.id))
      ? gbParseRecipeJournal(gbJournalText(here), gbHarvestPartNames(), GB_DND5E_TOOL_IDS).rows.map(r => r.id) : [];
    content.innerHTML = gbBuiltInsPageHtml({ gm: !!game.user?.isGM, replaced });
    if (typeof JournalEntryPage !== "undefined" && JournalEntryPage.implementation?.buildTOC) {
      sheet.toc = JournalEntryPage.implementation.buildTOC(sheet.element ?? root);
    }
  } catch (err) {
    console.error("Angel's Emporium | drawing the Built-in recipes page failed, so it is shown as written:", err);
  }
}

/**
 * Bazaar Creature Parts' own page, as the GM reads it: tables, as a harvest
 * book page's are (gbCreaturePartsHtml), drawn where it is read. Players read
 * the page as written, the same facts written out. A page the GM has changed
 * since it was written is theirs, and shown as they left it.
 *
 * @param {JournalEntryPageSheet} sheet
 * @param {HTMLElement} element
 */
function gbShowCreaturePartsPage(sheet, element) {
  const page = sheet?.document;
  if (!game.user?.isGM) return;
  // The module's page, whatever the GM has renamed it (gbIsCreaturePartsPage).
  if (String(page?.parent?.name ?? "") !== gbBazaarJournalNames().parts || !gbIsCreaturePartsPage(page)) return;
  if (gbReferencePageEdited(page?.flags?.[GB_ID], String(page?.text?.content ?? ""))) return;
  const root = typeof element?.querySelector === "function" ? element : element?.[0];
  const content = root?.querySelector?.(".journal-page-content");
  if (!content) return;
  try {
    content.innerHTML = gbCreaturePartsHtml({ gm: true });
    if (typeof JournalEntryPage !== "undefined" && JournalEntryPage.implementation?.buildTOC) {
      sheet.toc = JournalEntryPage.implementation.buildTOC(sheet.element ?? root);
    }
  } catch (err) {
    console.error("Angel's Emporium | drawing Bazaar Creature Parts' tables failed, so it is shown as written:", err);
  }
}

/**
 * Whether a journal reads as a saga page (styles/harvest-book.css): a harvest
 * book, one of the three journals Starter journals makes, or the kill tally.
 */
function gbIsSagaJournal(journal) {
  if (foundry.utils.getProperty(journal, `flags.${GB_ID}.harvestBook`)) return true;
  // The kill tally's journal, left in worlds that had it (no longer written, 0.142.0).
  if (foundry.utils.getProperty(journal, `flags.${GB_ID}.killTally`)) return true;
  // The session saga's (gbWriteSaga).
  if (foundry.utils.getProperty(journal, `flags.${GB_ID}.saga`)) return true;
  const names = gbBazaarJournalNames();
  return [names.recipes, names.harvest, names.parts].filter(Boolean).includes(String(journal?.name ?? ""));
}

Hooks.on("renderJournalEntrySheet", (app, element) => {
  const el = typeof element?.classList?.add === "function" ? element : app?.element;
  if (gbIsSagaJournal(app?.document)) el?.classList?.add("gb-saga-book");
});

/**
 * A saga journal's pages carry the parchment in whatever window draws them.
 * Monk's Enhanced Journal opens a GM's journals in a window of its own, which
 * no renderJournalEntrySheet reaches, so the page's own render marks the list
 * of pages it sits in, and unmarks it for any other journal the same window
 * moves on to.
 *
 * @param {JournalEntryPageSheet} sheet
 * @param {HTMLElement} element  the page as drawn
 */
function gbMarkSagaHost(sheet, element) {
  const root = typeof element?.closest === "function" ? element : element?.[0];
  const host = root?.closest?.(".journal-entry-pages");
  host?.classList?.toggle?.("gb-saga-book", !!gbIsSagaJournal(sheet?.document?.parent));
}

// After the page is in place: the hook runs as the page draws, before its window puts it in the list.
Hooks.on("renderJournalEntryPageTextSheet", (sheet, element) => { setTimeout(() => gbMarkSagaHost(sheet, element), 0); });

/**
 * A page of Bazaar Recipes or Bazaar Harvest, read out where it is read: each
 * line an entry (gbRecipeLinesHtml, gbHarvestLinesHtml), the GM's with the
 * line under it and a line the module cannot read flagged; players' clean.
 * Built from the page as Foundry drew it, secrets out; the page itself, and
 * its guide page, are never changed. The contents list follows.
 *
 * @param {JournalEntryPageSheet} sheet
 * @param {HTMLElement} element
 */
function gbShowLinesPage(sheet, element) {
  const page = sheet?.document;
  if (!sheet?.isView || page?.type !== "text") return;
  if (foundry.utils.getProperty(page, `flags.${GB_ID}.guide`)) {
    if (foundry.utils.getProperty(page, `flags.${GB_ID}.builtIns`)) gbShowBuiltInsPage(sheet, element);
    else gbShowCreaturePartsPage(sheet, element);
    return;
  }
  const names = gbBazaarJournalNames();
  const journal = String(page?.parent?.name ?? "");
  const kind = names.recipes && journal === names.recipes ? "recipes" : names.harvest && journal === names.harvest ? "harvest" : "";
  if (!kind) return;
  const root = typeof element?.querySelector === "function" ? element : element?.[0];
  const content = root?.querySelector?.(".journal-page-content");
  if (!content) return;
  try {
    // Read as the Workbench reads it: the page as stored, every page but the
    // guide in its order, secrets included and marked (gbJournalText).
    const gm = !!game.user?.isGM;
    const knownParts = gbHarvestPartNames();
    const stored = (p) => String(p?.text?.content ?? "");
    if (kind === "recipes") {
      const pages = [...(page.parent?.pages ?? [])].filter(p => !p?.flags?.[GB_ID]?.guide && (!p?.type || p.type === "text"));
      const at = Math.max(0, pages.findIndex(p => p === page || (p?.id && p.id === page.id)));
      const htmls = pages.length ? pages.map(stored) : [stored(page)];
      const lines = gbRecipePageLines(htmls, pages.length ? at : 0, { knownParts, knownTools: GB_DND5E_TOOL_IDS });
      content.innerHTML = gbRecipeLinesHtml(lines, { gm, knownParts, knownTools: GB_DND5E_TOOL_IDS, builtInIds: gbBuiltInRecipeIds(), config: gbBookCraftConfig(),
        prices: typeof GB_CRAFT_MUNDANE_PRICES === "object" ? GB_CRAFT_MUNDANE_PRICES : {}, known: gm ? null : gbDiscoveryViewer().known });
    } else {
      content.innerHTML = gbHarvestLinesHtml(gbHarvestPageLines(stored(page)), { gm, knownParts });
    }
    if (typeof JournalEntryPage !== "undefined" && JournalEntryPage.implementation?.buildTOC) {
      sheet.toc = JournalEntryPage.implementation.buildTOC(sheet.element ?? root);
    }
  } catch (err) {
    console.error("Angel's Emporium | reading out an Emporium journal page failed, so it is shown as written:", err);
  }
}

Hooks.on("renderJournalEntryPageTextSheet", (sheet, element) => { gbShowLinesPage(sheet, element); });

/** Whether this GM is looking at the harvest books as players see them: one flag for this client, never saved. */
let gbBookAsPlayers = false;

/**
 * Whose learning a page is read with (docs/superpowers/specs/2026-10-03-discovery-voices-design.md):
 * a player's assigned character; for a player with none, a character that
 * has learned nothing; for the GM's preview, the same, called "a character".
 * known is null, holding nothing back, for the GM's own view and with the
 * setting off.
 *
 * @returns {{known: Set<string>|null, actor: string}}
 */
function gbDiscoveryViewer() {
  if (!gbSetting("discoverRecipes", true)) return { known: null, actor: "" };
  if (game.user?.isGM) return gbBookAsPlayers ? { known: new Set(), actor: gbT("Discovery.AnyCharacter") } : { known: null, actor: "" };
  const character = game.user?.character ?? null;
  return { known: new Set(character?.getFlag?.(GB_ID, "knownRecipes") ?? []), actor: character?.name || gbT("Discovery.YourCharacter") };
}

/** The recipe table, read once for a journal's worth of pages (gbBookCraftTable). */
let gbBookCraftMemo = null;

/** Forget the recipe table, so the next page reads it afresh. */
function gbForgetBookCraftTable() {
  gbBookCraftMemo = null;
}

/**
 * The recipes a player's page offers: the Workbench's own table, a GM's
 * journal included. Read at most once every two seconds: Show Players opens a
 * whole book at once, and a page a render is enough to rebuild it 253 times.
 */
function gbBookCraftTable() {
  const now = Date.now();
  if (gbBookCraftMemo && now - gbBookCraftMemo.at < 2000) return gbBookCraftMemo.table;
  let table = null;
  try {
    if (typeof gbWorldRecipes === "function") table = gbWorldRecipes().table;
  } catch (err) {
    console.warn("Angel's Emporium | reading the world's recipes for a book page failed:", err);
  }
  table ??= [...GB_RECIPES, ...GB_RARE_RECIPES, ...GB_FEATURE_RECIPES, ...GB_MATERIAL_RECIPES];
  gbBookCraftMemo = { at: now, table };
  return table;
}

/** The GM's harvesting settings, as the harvest and the Workbench read them. */
function gbBookCraftConfig() {
  const rules = typeof gbCraftRules === "function" ? gbCraftRules() : {};
  return { rareParts: !!gbSetting("rareParts", true), featureParts: !!gbSetting("featureParts", true),
    recipePartsScale: rules.recipePartsScale, rarePriceScale: rules.rarePriceScale };
}

/**
 * A harvest book page, shown: a player reads it written out
 * (gbHarvestBookPlayerHtml), a GM reads and edits the tables, with a button
 * to see the page as players do. Only the view is changed, never the page.
 *
 * Built from the page as Foundry drew it for this reader, not from what is
 * stored: Foundry has already taken out the GM's secrets for a player and
 * drawn every link and roll, so the written page shows a link's name, never
 * its code, and a secret never. A GM's preview takes the secrets out itself.
 * What a GM wrote around the tables stays below (gbBookExtras). A page with
 * no parts table (a cover, the house rules) is left as Foundry drew it. The
 * contents list is rebuilt from what is shown, or its links would point at
 * the tables' headings.
 *
 * @param {JournalEntryPageSheet} sheet
 * @param {HTMLElement} element
 */
function gbShowPlayerPage(sheet, element) {
  const page = sheet?.document;
  if (!sheet?.isView || page?.type !== "text") return;
  if (!foundry.utils.getProperty(page?.parent, `flags.${GB_ID}.harvestBook`)) return;
  // An element, or a jQuery wrapper a system or module may still hand over.
  const root = typeof element?.querySelector === "function" ? element : element?.[0];
  const content = root?.querySelector?.(".journal-page-content");
  if (!content) return;
  // Read before the GM's button is added, which is no part of the page.
  const drawnHtml = String(content.innerHTML ?? "");

  let button = null;
  if (game.user?.isGM) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "gb-book-view";
    button.textContent = gbT(gbBookAsPlayers ? "HarvestBook.TableView" : "HarvestBook.PlayerView");
    button.addEventListener("click", (event) => { event.preventDefault(); gbToggleBookView(sheet); });
    content.prepend(button);
    if (!gbBookAsPlayers) {
      gbShowWorkedList(sheet, content, drawnHtml, button, root);
      return;
    }
  }

  try {
    const drawn = gbBookWithoutSecrets(drawnHtml);
    const known = { materials: GB_BODY_MATERIALS, parts: gbHarvestPartNames(), tools: GB_DND5E_TOOL_IDS };
    const { entry } = gbParseHarvestBookPage(drawn, page.name, known);
    if (!entry.parts.length) return;
    // The statblock it links to grades its rare part's item.
    const uuid = String(page.text?.content ?? "").match(/@UUID\[([^\]]+)\]/)?.[1];
    let cr = null;
    let type = "";
    let statblock = null;
    try {
      statblock = uuid ? fromUuidSync(uuid) : null;
      cr = Number(statblock?.system?.details?.cr ?? NaN);
      // As the harvest records it (gbHarvestType): a campaign's "Beast (Yoten)" is a beast.
      const kind = statblock?.system?.details?.type;
      type = String(gbHarvestType(kind?.value, kind?.custom)?.type ?? "");
    } catch { cr = null; }
    // The names its parts may be recorded under: a renamed creature's
    // compendium creature, and the page that rules it.
    const also = [];
    try {
      const source = typeof gbSourceName === "function" && statblock?.documentName === "Actor" ? gbSourceName(statblock) : "";
      if (source) also.push(source);
      const ruling = gbFindBookEntry(gbHarvestBooks(), { name: page.name, sourceName: source })?.creature;
      if (ruling) also.push(ruling);
    } catch { /* the page's own name stands */ }
    const craft = gbHarvestBookCraft(entry, { table: gbBookCraftTable(), cr: Number.isFinite(cr) ? cr : null,
      prices: typeof GB_CRAFT_MUNDANE_PRICES === "object" ? GB_CRAFT_MUNDANE_PRICES : {}, config: gbBookCraftConfig(), also });
    const extras = gbBookExtras(drawn);
    // What the reader's character has not learned is left out, and the last
    // line says so in the voice of the skill its creature is studied with.
    const viewer = gbDiscoveryViewer();
    const skill = gbDiscoverySkill(type, gbDiscoverySkillMap(gbSetting("discoverySkillMap", {})));
    const voice = { words: gbDiscoveryWords(skill, gbSetting("discoveryWording", {})), actor: viewer.actor, skill: gbStudySkillName(skill) };
    content.innerHTML = gbHarvestBookPlayerHtml(entry, craft, { known: viewer.known, voice, also }) + (extras ? `<div class="gb-saga-extra">${extras}</div>` : "");
    if (button) content.prepend(button);
    if (typeof JournalEntryPage !== "undefined" && JournalEntryPage.implementation?.buildTOC) {
      sheet.toc = JournalEntryPage.implementation.buildTOC(sheet.element ?? root);
    }
  } catch (err) {
    console.error("Angel's Emporium | writing out a player's page failed, so the tables are shown:", err);
  }
}

/**
 * Under a GM's tables, what the parts make, worked out from them
 * (gbHarvestBookCraftHtml): the same items players read, as a table of the
 * page's own kind, so a GM need not switch views to see it. Shown, never
 * saved; a page with no parts table gets none.
 */
function gbShowWorkedList(sheet, content, drawnHtml, button, root) {
  try {
    const page = sheet.document;
    // A copy says where its page is, so an edit is made there.
    const mirrorBook = foundry.utils.getProperty(page, `flags.${GB_ID}.mirrorOf`)
      ? String(foundry.utils.getProperty(page, `flags.${GB_ID}.mirrorBook`) ?? "") : "";
    const note = mirrorBook ? `<p class="gb-saga-note">${foundry.utils.escapeHTML?.(gbT("BestiaryBook.Mirror", { book: mirrorBook }))
      ?? gbEscapeHtml(gbT("BestiaryBook.Mirror", { book: mirrorBook }))}</p>` : "";
    const known = { materials: GB_BODY_MATERIALS, parts: gbHarvestPartNames(), tools: GB_DND5E_TOOL_IDS };
    const { entry } = gbParseHarvestBookPage(gbBookWithoutSecrets(drawnHtml), page.name, known);
    if (!entry.parts.length) {
      if (note) { content.innerHTML = note + drawnHtml; if (button) content.prepend(button); }
      return;
    }
    const uuid = String(page.text?.content ?? "").match(/@UUID\[([^\]]+)\]/)?.[1];
    let cr = null;
    try { cr = Number(uuid ? fromUuidSync(uuid)?.system?.details?.cr : NaN); } catch { cr = null; }
    const craft = gbHarvestBookCraft(entry, { table: gbBookCraftTable(), cr: Number.isFinite(cr) ? cr : null,
      prices: typeof GB_CRAFT_MUNDANE_PRICES === "object" ? GB_CRAFT_MUNDANE_PRICES : {}, config: gbBookCraftConfig() });
    content.innerHTML = `${note}${drawnHtml}<div class="gb-saga-worked">${gbHarvestBookCraftHtml(entry, craft, { gm: true })}`
      + `<p class="gb-saga-note">${gbT("HarvestBook.Worked")}</p></div>`;
    if (button) content.prepend(button);
    if (typeof JournalEntryPage !== "undefined" && JournalEntryPage.implementation?.buildTOC) {
      sheet.toc = JournalEntryPage.implementation.buildTOC(sheet.element ?? root);
    }
  } catch (err) {
    console.error("Angel's Emporium | working out what a page's parts make failed:", err);
  }
}

/**
 * The GM's button: the books as players see them, or the tables. Every open
 * harvest book is redrawn, so no other window keeps a stale button.
 */
function gbToggleBookView(sheet) {
  gbBookAsPlayers = !gbBookAsPlayers;
  const open = [...(foundry.applications?.instances?.values?.() ?? [])]
    .filter(app => app?.rendered && foundry.utils.getProperty(app?.document, `flags.${GB_ID}.harvestBook`));
  if (open.length) for (const app of open) app.render();
  else sheet?.document?.parent?.sheet?.render?.();
}

Hooks.on("renderJournalEntryPageTextSheet", (sheet, element) => { gbShowPlayerPage(sheet, element); });

/**
 * A body's harvest book loot, onto the body itself, once: rolled as the harvest
 * window rolls it (gbBookLoot, seeded by the body), less what was already taken
 * through the window, so whatever loots the body (Item Piles' own window, a pile
 * the module made, the harvest window) finds it there as ordinary gear.
 *
 * Only a token's own body: written onto a world actor (a linked token, or the
 * actor in the sidebar), Foundry would copy it into every unlinked token of
 * that creature, so those are left to the harvest window's own rows. One body
 * at a time, so two deaths landing together place it once.
 *
 * @param {Actor} creature
 * @returns {Promise<object[]>} the items made
 */
function gbPlaceBookLoot(creature) {
  if (!creature?.isToken) return Promise.resolve([]);
  return gbOneAtATime(`book-loot:${creature.uuid}`, () => gbPlaceBookLootNow(creature));
}

async function gbPlaceBookLootNow(creature) {
  if (foundry.utils.getProperty(creature, `flags.${GB_ID}.bookLootPlaced`)) return [];
  const entry = gbFindBookEntry(gbHarvestBooks(), gbCreatureFacts(creature));
  if (!entry) return [];
  const taken = new Set(foundry.utils.getProperty(creature, `flags.${GB_ID}.gearTaken`) ?? []);
  const data = [];
  for (const row of gbBookLoot(entry.carries, creature.uuid ?? "").filter(r => !taken.has(r.id))) {
    const item = await gbBookLootItemData(row);
    foundry.utils.setProperty(item, `flags.${GB_ID}.bookLoot`, row.id);
    data.push(item);
  }
  const made = data.length ? await creature.createEmbeddedDocuments("Item", data) : [];
  await creature.setFlag(GB_ID, "bookLootPlaced", true);
  return made;
}

const { ApplicationV2: GBBestiaryPacksAppV2, HandlebarsApplicationMixin: GBBestiaryPacksHbs } = foundry.applications.api;

/**
 * The packs ticked on Bestiary compendiums, in the window's order; a pack no
 * longer in the world is dropped.
 *
 * @param {object} data  the form's values, "pack.<id>": ticked
 * @param {string[]} order  the packs the window listed
 * @returns {string[]}
 */
function gbBestiaryPacksTicked(data, order) {
  return (order ?? []).filter(id => !!data?.[`pack.${id}`]);
}

/** Bestiary compendiums: which Actor packs Bestiary harvest book reads after the world's own creatures. */
class GBBestiaryPacks extends GBBestiaryPacksHbs(GBBestiaryPacksAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-bestiary-packs",
    tag: "form",
    window: { title: "GRAND-BAZAAR.BestiaryPacks.Window", icon: "fas fa-paw", resizable: true },
    position: { width: 520, height: 480 },
    form: { handler: GBBestiaryPacks.#onSubmit, closeOnSubmit: true },
    classes: ["grand-bazaar", "gb-dialog", "gb-bestiary-packs"]
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/bestiary-packs.hbs" } };

  /** The packs listed, in order, for the save. */
  listed = [];

  async _prepareContext() {
    const ticked = new Set(gbSetting("bestiaryPacks", []) ?? []);
    const packs = (game.packs?.filter?.(p => p?.documentName === "Actor") ?? []).map(p => ({
      id: p.collection, title: String(p.title ?? p.metadata?.label ?? p.collection),
      package: String(p.metadata?.packageName ?? ""), count: Number(p.index?.size) || 0, ticked: ticked.has(p.collection)
    }));
    this.listed = packs.map(p => p.id);
    return { packs };
  }

  static async #onSubmit(event, form, formData) {
    await game.settings.set(GB_ID, "bestiaryPacks", gbBestiaryPacksTicked(formData.object, this.listed));
  }
}

Object.assign(globalThis, { GB_BOOK_YIELD_SETTINGS, GBBestiaryPacks });

(globalThis.GB_RAN ??= new Set()).add("scripts/harvest-book-ui.js");
