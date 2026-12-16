/**
 * grand-bazaar | journal-loot.js
 *
 * Turning a chapter a GM already wrote into piles they can hand out.
 *
 * The reading is loot-prose.js's job and the matching is the importer's. This
 * file does the three things that need a world: getting the text out of a
 * journal, showing the GM what was found in each page before anything exists,
 * and writing the actors when they say so.
 *
 * A chapter is a JournalEntry and a location is a PAGE of it, which is how
 * both of this table's campaigns are filed. So a chapter makes a folder and
 * each ticked page makes one loot pile named after that page. Right-clicking a
 * forty-page chapter and getting forty piles nobody asked for is the failure
 * this shape exists to avoid.
 */

const { ApplicationV2: GBJLAppV2, HandlebarsApplicationMixin: GBJLHbs } = foundry.applications.api;

/**
 * Foundry's content links as the words they show on screen.
 *
 * A stored page keeps "@Compendium[pack.journal.id]{charm of Hel}" as text,
 * which the rendered page shows as a link reading "charm of Hel". Read raw, it
 * became an item called Journal and another called "njdhy2y4mgexogjm]{charm
 * of hel}". A link with no label shows the document's name, which the text
 * does not have, so it reads as nothing. Pure.
 *
 * @param {string} text
 * @returns {string}
 */
function gbPlainLinks(text) {
  return String(text ?? "").replace(/@[A-Z][A-Za-z]*\[[^\]]*\](?:\{([^}]*)\})?/g, (_, label) => label ?? "");
}

/**
 * Headings that mean "and here is what they can take".
 *
 * This is the whole of why the feature works on a real adventure. Driven
 * against a published adventure's chapter: reading a location's whole
 * text produced 94 candidates in one section, every one of them narrative
 * ("the creaking of gears as the wooden platform is raised"), and read 10,350
 * gp that was 10,000 in rubies the party cannot carry, 50 that was what EACH
 * garnet is worth, and a 300 gp donation the party would PAY.
 *
 * Published adventures do not describe loot in their prose. They put it under
 * a heading, by convention, and the four Treasure blocks in that chapter were
 * four real hoards with nothing else in them.
 */
const GB_TREASURE_CUES = Object.freeze([
  "treasure", "loot", "reward", "rewards", "spoils", "valuables", "riches"
]);

/** Does this heading announce loot? */
function gbIsTreasureCue(text) {
  const t = String(text ?? "").trim().toLowerCase().replace(/[:.]+$/, "");
  if (!t || t.length > 40) return false;
  return GB_TREASURE_CUES.some(cue => t === cue || t.startsWith(`${cue} `));
}

/**
 * A paragraph that opens with a cue word as its own label, "Treasure." or
 * "Treasure:", in the running text rather than as a heading: Curse of Strahd
 * writes its crypts and cells this way, and 34 of them had no button. Returns
 * the rest of the paragraph, or null. "Treasure hunters gave up here" is not
 * one: the cue has to be followed by the full stop or colon that makes it a
 * label.
 *
 * @param {string} text
 * @returns {string|null}
 */
function gbTreasureLead(text) {
  const m = String(text ?? "").trim().match(/^(?:treasure|loot|rewards?|spoils|valuables|riches)\s*[.:]\s+(\S[\s\S]*)$/i);
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}

/**
 * The treasure blocks of one page, each tied to the location it sits in.
 *
 * A location is the shallowest heading level the page uses: H3 in the chapter
 * this was built against, where H4 is the subsection a Treasure block lives
 * in. Taking the nearest location heading above the cue names the pile "A9.
 * The Last Homestead" rather than "Treasure", which is the name a GM needs
 * when a chapter has four of them.
 *
 * @param {JournalEntryPage} page
 * @returns {Array<{name: string, text: string}>}
 */
function gbTreasureBlocks(page) {
  const html = String(foundry.utils.getProperty(page, "text.content") ?? "");
  if (!html) return [];

  const doc = new DOMParser().parseFromString(html, "text/html");
  return gbTreasureWalk(gbTreasureChildren(gbTreasureFlatten(doc.body)), page.name)
    .map(({ name, text }) => ({ name, text }));
}

/** Elements that are a unit of text: a heading, a paragraph, a list, a table. */
const GB_TREASURE_UNITS = new Set(["H1", "H2", "H3", "H4", "H5", "H6", "P", "UL", "OL", "TABLE", "PRE", "BLOCKQUOTE", "DL"]);

/** Elements that only hold other blocks. */
const GB_TREASURE_WRAPPERS = new Set(["DIV", "SECTION", "ARTICLE", "ASIDE", "HEADER", "FOOTER", "MAIN", "FIGURE", "DETAILS"]);

/**
 * A page's blocks in reading order, however deeply they are wrapped.
 *
 * Found live: an imported Curse of Strahd nests every section in <div>s, so a
 * page's top level was one div, the walk saw one child, and no treasure block
 * was found on any of its pages, not even under a Treasure heading. A wrapper
 * is opened; a unit of text is taken whole, as the top level always was, so a
 * flat page flattens to its own children. A div holding only inline text is a
 * unit too. Pure: it reads tagName and children, nothing else.
 *
 * @param {{children: ArrayLike<object>}} root
 * @returns {object[]}
 */
function gbTreasureFlatten(root) {
  const out = [];
  const walk = (node) => {
    for (const child of [...(node?.children ?? [])]) {
      const tag = String(child?.tagName ?? "").toUpperCase();
      const blocks = [...(child?.children ?? [])].some(c => {
        const t = String(c?.tagName ?? "").toUpperCase();
        return GB_TREASURE_UNITS.has(t) || GB_TREASURE_WRAPPERS.has(t);
      });
      if (GB_TREASURE_WRAPPERS.has(tag) && blocks) walk(child);
      else out.push(child);
    }
  };
  walk(root);
  return out;
}

/**
 * A page's top-level children as plain data: a heading carries its level and
 * everything else 0. The reader builds this from the stored HTML and the
 * button builds it from what is on screen, so the two walk the same shape.
 *
 * @param {Element[]} elements
 * @returns {Array<{level: number, text: string}>}
 */
function gbTreasureChildren(elements) {
  return (elements ?? []).map(el => ({
    level: /^H[1-6]$/.test(el?.tagName ?? "") ? Number(el.tagName.slice(1)) : 0,
    text: gbPlainLinks(el?.textContent ?? "")
  }));
}

/**
 * The one rule for where a page's treasure is, over plain data.
 *
 * The reader and the "Make pile" button both walk a page through this, because
 * they have to agree on which heading opens which block and the obvious way to
 * agree is wrong: a Treasure heading with nothing under it makes no block, so
 * "the third Treasure heading" is not always "the third block".
 *
 * @param {Array<{level: number, text: string}>} children
 * @param {string} pageName
 * @returns {Array<{name: string, text: string, at: number}>}
 *   `at` is the index of the child that was the block's heading
 */
function gbTreasureWalk(children, pageName) {
  const list = children ?? [];
  const depths = list.filter(c => c.level).map(c => c.level);
  const locationLevel = depths.length ? Math.min(...depths) : 0;

  const blocks = [];
  let location = pageName;
  // The nearest heading of any level, for a block that is a labelled
  // paragraph: its room is the heading right above it ("Crypt 10"), where a
  // Treasure heading's room is the location above that.
  let nearest = pageName;
  // The last heading seen at each level, so a Treasure heading is named for
  // the nearest heading above it and shallower than it: its room. The
  // shallowest level alone named every block on a nested page after the
  // chapter title, "Chapter 4", four times over.
  const lastAt = {};

  for (let i = 0; i < list.length; i++) {
    const child = list[i];
    if (child.level) {
      nearest = child.text.trim() || nearest;
      if (!gbIsTreasureCue(child.text)) {
        lastAt[child.level] = child.text.trim();
        for (const lvl of Object.keys(lastAt)) if (Number(lvl) > child.level) delete lastAt[lvl];
      }
    }
    if (child.level && child.level === locationLevel) {
      location = child.text.trim() || location;
      continue;
    }
    if (!child.level) {
      const lead = gbTreasureLead(child.text);
      if (lead) blocks.push({ name: nearest, text: lead, at: i });
      continue;
    }
    if (!gbIsTreasureCue(child.text)) continue;

    let text = "";
    for (let j = i + 1; j < list.length && !list[j].level; j++) text += " " + list[j].text;
    text = text.replace(/\s+/g, " ").trim();
    const room = Object.keys(lastAt).map(Number).filter(l => l < child.level).sort((a, b) => b - a)[0];
    if (text) blocks.push({ name: room ? lastAt[room] || location : location, text, at: i });
  }
  return blocks;
}

/**
 * Which rendered heading gets a button, and which block it opens.
 *
 * Reads the page as displayed. If that yields a different number of blocks
 * than the reader found in the stored page, something between the two changed
 * the content, and every button opens the window with everything ticked rather
 * than risk ticking the wrong block.
 *
 * @param {Array<{level: number, text: string}>} renderedChildren
 * @param {number} storedBlockCount
 * @param {string} pageName
 * @returns {Array<{at: number, block: number|null}>}
 */
function gbTreasureButtonPlan(renderedChildren, storedBlockCount, pageName) {
  const blocks = gbTreasureWalk(renderedChildren, pageName);
  const agree = blocks.length === Number(storedBlockCount);
  return blocks.map((b, index) => ({ at: b.at, block: agree ? index : null }));
}

/**
 * Which rows the window opens with ticked.
 *
 * From a button, only the block it stood beside, even one built before: the GM
 * asked for it, and the Build question will say so. From the menu, or when the
 * block asked for is not there or has nothing in it, everything worth building
 * that has not been built already, because nothing ticked would read as "this
 * page has no loot" and a second B7 is how four of them came to exist.
 *
 * @param {Array<{id: string, anything: boolean}>} findings
 * @param {string|null} only
 * @param {Object<string, {count: number, folders: string[]}>} [built]
 * @returns {Set<string>}
 */
function gbInitialTicks(findings, only, built = {}) {
  const worth = (findings ?? []).filter(f => f.anything);
  const asked = only ? worth.find(f => f.id === only) : null;
  if (asked) return new Set([asked.id]);
  return new Set(worth.filter(f => !built?.[f.id]).map(f => f.id));
}

/** The seed a journal pile carries: which block of which page it came from. */
function gbJournalPileSeed(findingId) {
  return `journal:${findingId}`;
}

/**
 * Which of these blocks already have a pile somewhere in the world, and in
 * which folders. Pure, over plain rows: known by the seed, never by the name,
 * so a merchant that happens to share a location's name is not one of them.
 *
 * @param {Array<{seed: string|null, name: string, folder: string}>} actors
 * @param {string[]} ids
 * @returns {Object<string, {count: number, folders: string[]}>}
 */
function gbBuiltPiles(actors, ids) {
  const out = {};
  const wanted = new Set(ids ?? []);
  for (const a of actors ?? []) {
    const seed = String(a?.seed ?? "");
    if (!seed.startsWith("journal:")) continue;
    const id = seed.slice("journal:".length);
    if (!wanted.has(id)) continue;
    const row = (out[id] ??= { count: 0, folders: [] });
    row.count += 1;
    const folder = String(a.folder ?? "");
    if (folder && !row.folders.includes(folder)) row.folders.push(folder);
  }
  return out;
}

/** The ticked blocks, split into ones never built and ones built before. */
function gbSplitDuplicates(wanted, built) {
  const fresh = [], again = [];
  for (const f of wanted ?? []) (built?.[f.id] ? again : fresh).push(f);
  return { fresh, again };
}

/** Every journal pile in the world, as the plain rows gbBuiltPiles reads. */
function gbWorldJournalPiles() {
  return (game.actors?.contents ?? []).map(a => ({
    seed: gbShopData(a)?.seed ?? null, name: a.name, folder: a.folder?.name ?? ""
  }));
}

/**
 * A handful of gems the book prices but does not name: "12 (50 gp) gemstones",
 * "assorted gems worth 100 gp each". A named stone ("three diamonds") is the
 * matcher's, and a thing with a gem in it ("gemstone necklace") is a thing.
 *
 * @param {string} name
 * @returns {boolean}
 */
function gbIsGenericGems(name) {
  return /^(?:(?:assorted|various|mixed|small|large|tiny|uncut|cut|polished|rough|loose|scattered|precious|semi-?precious)\s+)*(?:gems?|gemstones?|jewels?|precious stones?)$/
    .test(String(name ?? "").toLowerCase().trim());
}

/**
 * The module's own gems, as the stones a chest might hold. Not the powders and
 * pouches: those are a spell's components, bought for a purpose.
 *
 * @returns {Array<{uuid: string, name: string, priceGp: number}>}
 */
function gbLootGems() {
  return (globalThis.GB_MODULE_ITEMS ?? [])
    .filter(i => i.system?.type?.value === "gem" && !/dust|powder|pouch/i.test(i.name))
    .map(i => ({ uuid: i.uuid, name: i.name, priceGp: Number(i.system.price?.value) || 0 }))
    .filter(g => g.priceGp > 0);
}

/**
 * Which real stones a handful of gems is, spread across the band the book's
 * price falls in. Pure, and seeded, so the same block always gives the same
 * stones. A price between bands takes the nearest by ratio; the pile keeps the
 * book's own price on them either way.
 *
 * @param {number} qty
 * @param {number} unitGp
 * @param {string} seed
 * @param {Array<{uuid: string, name: string, priceGp: number}>} gems
 * @returns {Array<{uuid: string, name: string, priceGp: number, qty: number}>}
 */
function gbGemSpread(qty, unitGp, seed, gems) {
  const count = Math.max(1, Math.floor(Number(qty) || 1));
  const price = Number(unitGp) || 0;
  if (!gems?.length || !(price > 0)) return [];

  const distance = g => Math.abs(Math.log(g.priceGp / price));
  const nearest = Math.min(...gems.map(distance));
  const band = gems.filter(g => distance(g) === nearest).sort((a, b) => a.name.localeCompare(b.name));

  const rng = gbMakeRng(seed);
  for (let i = band.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [band[i], band[j]] = [band[j], band[i]];
  }
  const n = Math.min(band.length, count);
  return band.slice(0, n).map((g, k) => ({ ...g, qty: Math.floor(count / n) + (k < count % n ? 1 : 0) }));
}

/** "12 gems (50 gp each): 4 Black Onyx, 4 Moonstone, 4 Smoky Quartz" */
function gbGemsLabel(group) {
  const list = (group?.picks ?? []).map(p => (p.qty > 1 ? `${p.qty} ${p.name}` : p.name)).join(", ");
  return gbCount("JournalLoot.Gems", Math.max(1, Number(group?.qty) || 1), { price: group?.unitGp, list });
}

/**
 * The picture a journal pile wears, from what is in it: a bag for things, a
 * gold stack for coin alone, a gem cluster for gems with or without coin. The
 * owner's pick of Foundry's own icons. Pure.
 *
 * @param {{items?: number, gems?: number, coins?: boolean}} contents
 * @returns {string}
 */
function gbLootPileImage({ items = 0, gems = 0, coins = false } = {}) {
  if (items > 0) return "icons/containers/bags/sack-simple-leather-brown.webp";
  if (gems > 0) return "icons/commodities/gems/gem-cluster-red.webp";
  if (coins) return "icons/commodities/currency/coins-plain-stack-gold-yellow.webp";
  return "icons/containers/bags/sack-simple-leather-brown.webp";
}

/**
 * A rolled amount added to a purse, in the denomination the book rolled it in.
 * Pure. A roll never takes money away.
 *
 * @param {object} coins
 * @param {string} denomination
 * @param {number} total
 * @returns {object}
 */
function gbAddRolled(coins, denomination, total) {
  const out = { ...(coins ?? {}) };
  const n = Math.max(0, Math.floor(Number(total) || 0));
  if (n > 0) out[denomination] = (Number(out[denomination]) || 0) + n;
  return out;
}

/** The kinds of world item a treasure can be: things, not feats or spells. */
const GB_WORLD_LOOT_TYPES = Object.freeze(new Set(["weapon", "equipment", "consumable", "tool", "loot", "container"]));

/**
 * Lines no compendium matched exactly, matched against the world's own items
 * by exact name. Pure.
 *
 * Exact only: measured against one adventure world's 2,392 physical items, an
 * exact name was right every time and a near one mostly wrong ("pearls" to a
 * Spear, "ring of evasion" to Greaves of Evasion). And only the leftovers, so
 * a compendium's exact match is never swapped for a world copy.
 *
 * @param {{matched: object[], fuzzy: object[], unmatched: object[]}} resolved
 * @param {object[]} world  normalised world items
 * @returns {{matched: object[], fuzzy: object[], unmatched: object[]}}
 */
function gbWorldExact(resolved, world) {
  if (!world?.length) return resolved;
  const exact = gbFirstByNorm(world);
  // The same name as the resolver means it: gbNormalizeName, which already
  // folds "rooster coins" into "rooster coin".
  return gbRematch(resolved, (line) => {
    const entry = exact.get(gbNormalizeName(line.rawName));
    return entry ? { line, entry } : null;
  });
}

/** The first row of each normalised name. */
function gbFirstByNorm(rows) {
  const map = new Map();
  for (const e of rows ?? []) if (!map.has(e.normName)) map.set(e.normName, e);
  return map;
}

/**
 * The resolver's unmatched and fuzzy lines tried once more: each `hit` finds
 * ({line, entry}) is matched, the rest stay where they were.
 */
function gbRematch(resolved, hit) {
  const out = { matched: [...resolved.matched], fuzzy: [], unmatched: [] };
  for (const line of resolved.unmatched) {
    const m = hit(line);
    if (m) out.matched.push(m); else out.unmatched.push(line);
  }
  for (const f of resolved.fuzzy) {
    const m = hit(f.line);
    if (m) out.matched.push(m); else out.fuzzy.push(f);
  }
  return out;
}

/**
 * "+2 skeggøx" or "spear +1": the bonus and the thing. Only +1 to +3, the
 * ladder dnd5e prices, and only at either end: "quiver of 15 +1 arrows" is a
 * name with a bonus inside it. Pure.
 *
 * @param {string} name
 * @returns {{bonus: number, base: string}|null}
 */
function gbPlusBonus(name) {
  const s = String(name ?? "").trim();
  const m = s.match(/^\+([1-3])\s+(.+)$/) ?? s.match(/^(.+?)\s+\+([1-3])$/);
  if (!m) return null;
  const [bonus, base] = /^\+/.test(s) ? [m[1], m[2]] : [m[2], m[1]];
  return base.trim() ? { bonus: Number(bonus), base: base.trim() } : null;
}

/**
 * Lines still unmatched or only half-matched that read "+N thing", where the
 * thing has an exact match: the compendium's first, then the world's. The
 * match carries `enhance`, and the pile makes the item at that bonus with the
 * forge's own upgrade. Pure.
 *
 * @param {{matched: object[], fuzzy: object[], unmatched: object[]}} resolved
 * @param {object[]} catalog
 * @param {object[]} world
 * @returns {{matched: object[], fuzzy: object[], unmatched: object[]}}
 */
function gbPlusMatches(resolved, catalog, world) {
  const fromCatalog = gbFirstByNorm(catalog);
  const fromWorld = gbFirstByNorm(world);
  return gbRematch(resolved, (line) => {
    const plus = gbPlusBonus(line.rawName);
    if (!plus) return null;
    const key = gbNormalizeName(plus.base);
    const entry = fromCatalog.get(key) ?? fromWorld.get(key);
    return entry ? { line: { ...line, enhance: plus.bonus }, entry } : null;
  });
}

/**
 * The world's own items, as catalogue rows, for reading journals. Not for
 * shops: a shop sells from the sources the GM chose, and a loot pile holds
 * what the book says is in the room, which in a published adventure is often
 * an item the GM imported into the Items tab and nowhere else.
 *
 * @returns {object[]}
 */
function gbWorldLootCatalog() {
  const rules = gbCurrentRuleset();
  return (game.items?.contents ?? [])
    .filter(i => GB_WORLD_LOOT_TYPES.has(i.type))
    .map(i => gbNormalizeEntry({ name: i.name, type: i.type, img: i.img, system: i.system, uuid: i.uuid }, "world", rules));
}

/**
 * Made-up names that are one of the world's creatures, dropped. Pure.
 *
 * "Cekka" (an NPC) and "tussers" (the adventure's creatures) were offered as
 * items made from the book. The world knows them as actors, which is a better
 * test than any word list: it is the campaign's own cast.
 *
 * @param {object[]} invented
 * @param {string[]} creatureNames
 * @returns {object[]}
 */
function gbNotACreature(invented, creatureNames) {
  const cast = new Set((creatureNames ?? []).map(n => gbNormalizeName(n)).filter(Boolean));
  if (!cast.size) return invented;
  return (invented ?? []).filter(i => !cast.has(gbNormalizeName(i.name)) && !cast.has(gbNormalizeName(gbLootSingular(i.name))));
}

/**
 * What one treasure block offers, resolved against the catalogue.
 *
 * @param {object} block
 * @param {string} id
 * @param {object[]} catalog
 * @returns {object}
 */
function gbBlockFindings(block, id, catalog, world = [], creatures = []) {
  const read = gbReadLootProse(block.text, gbProseFragments);
  // A priced handful of unnamed gems becomes real stones, and a lot ("5000 gp
  // worth of paintings, statues and gems") is one thing at its price. Neither
  // goes to the matcher: no compendium has a lot, and "gemstones" would only
  // ever match one kind of stone.
  const gemItems = read.items.filter(i => !i.lot && i.unitGp != null && gbIsGenericGems(i.name));
  const lots = read.items.filter(i => i.lot);
  const gems = gemItems.map(i => ({
    asWritten: i.name, qty: i.qty, unitGp: i.unitGp,
    picks: gbGemSpread(i.qty, i.unitGp, `${id}:${i.name}`, gbLootGems())
  })).filter(g => g.picks.length);
  const toResolve = read.items.filter(i => !lots.includes(i) && !gems.some(g => g.asWritten === i.name && gemItems.includes(i)));
  // A priced object carries the book's price as an override, so "three
  // diamonds (each worth 750 gp)" reaches the pile at 750 each even when the
  // compendium's diamond is priced differently.
  const lines = toResolve.map(i => ({ rawName: i.name, qty: i.qty, priceOverrideGp: i.unitGp ?? undefined }));
  const resolved = gbPlusMatches(gbWorldExact(gbResolveLines(lines, catalog), world), catalog, world);
  // The item gate applies to the dropdowns too. The matcher pairs narration
  // with a real item on a shared word ("provided some food to the outpost"
  // with rations), and a dropdown counts as something found, so Lurx, which
  // has no treasure, started ticked.
  const fuzzy = resolved.fuzzy.filter(f => gbLooksLikeAnItem(f.line.rawName));
  const fuzzyDropped = resolved.fuzzy.filter(f => !gbLooksLikeAnItem(f.line.rawName)).map(f => f.line.rawName);

  return {
    id,
    name: block.name,
    text: block.text,
    matched: resolved.matched,
    fuzzy,
    unmatched: resolved.unmatched,
    coins: read.coins,
    coinGp: gbCoinsToGp(read.coins),
    // Lines no compendium matched that still read like the name of a thing.
    // Adventure-specific loot is exactly the loot a compendium never has, so
    // these are made as plain items carrying the book's own words rather than
    // dropped: bootleather and a cloak of the tallfolk are real treasure in
    // that room and neither exists in any pack.
    // Both buckets, because the loot that needs this most lands in the wrong
    // one. "cloak of the tallfolk" is not unmatched: the matcher offers Cloak
    // of the Bat on the shared word, so it arrives as a candidate and
    // declining it used to mean losing it. A candidate the GM does not take
    // is the same situation as no candidate at all.
    // Carrying the count and the price, so twelve gemstones at 50 gp each are
    // made as twelve at 50, not one worth nothing.
    invented: gbNotACreature([
      ...[...resolved.unmatched, ...fuzzy.map(f => f.line)]
        .filter(l => gbLooksLikeAnItem(l.rawName))
        .map(l => ({
          name: gbItemNameFrom(l.rawName), asWritten: l.rawName,
          qty: Math.max(1, Number(l.qty) || 1), unitGp: l.priceOverrideGp ?? null
        })),
      ...lots.map(i => ({ name: gbItemNameFrom(i.name), asWritten: i.name, qty: 1, unitGp: i.unitGp }))
    ], creatures),
    gems,
    rolls: read.rolls ?? [],
    // What nothing will build: unmatched lines that are not made from the
    // book either. Listing every unmatched line here told a GM the gemstones
    // were left out on the line under the one that made them.
    leftOut: [...resolved.unmatched.filter(l => !gbLooksLikeAnItem(l.rawName)).map(l => l.rawName), ...fuzzyDropped],
    certain: resolved.matched.length,
    questionable: fuzzy.length,
    // A priced thing counts as something: the book put a value on it, which an
    // unpriced phrase like the ones narration leaves behind never has.
    anything: resolved.matched.length > 0 || fuzzy.length > 0 || gbCoinsToGp(read.coins) > 0 ||
      read.items.some(i => i.unitGp != null) || gems.length > 0 || (read.rolls ?? []).length > 0
  };
}

/**
 * How one found thing reads in the window: its count, and the book's price
 * when it gave one, so a GM checks "12x Gemstones (50 gp each)" before a pile
 * is built rather than finding a single gemstone worth nothing after.
 *
 * @param {string} name
 * @param {number} qty
 * @param {number|null|undefined} unitGp
 * @returns {string}
 */
function gbLootLabel(name, qty, unitGp) {
  const count = Math.max(1, Number(qty) || 1);
  if (unitGp == null) return count > 1 ? `${count}x ${name}` : name;
  return gbCount("JournalLoot.Priced", count, { name, price: unitGp });
}

/**
 * Every treasure block in a chapter's entry.
 *
 * @param {JournalEntry} entry
 * @returns {Promise<object[]>}
 */
async function gbReadChapter(entryOrEntries) {
  // One journal, or every journal in a chapter folder. The catalogue is built
  // once either way: it is the slow part, and a folder of eight would build it
  // eight times.
  const entries = (Array.isArray(entryOrEntries) ? entryOrEntries : [entryOrEntries]).filter(Boolean);
  const { entries: catalog } = await gbBuildCatalog({ includeSpells: false, settingPack: gbActivePack() });

  const world = gbWorldLootCatalog();
  // The campaign's cast: creatures and people, not the piles and shops that
  // are also actors.
  const creatures = game.actors.contents
    .filter(a => a.type === "npc" || (a.type === "character" && !gbShopData(a) && !a.flags?.["item-piles"]?.data?.enabled))
    .map(a => a.name);
  const out = [];
  // A folder can hold a page and its copy (a handout keeps the page ids of the
  // chapter it was copied from). Read once: the same treasure twice, under the
  // same id, would tick and build as one row and show as two.
  const seenPages = new Set();
  for (const entry of entries) {
    for (const page of [...(entry?.pages ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))) {
      // A map page has no prose to read.
      if (page.type !== "text") continue;
      if (seenPages.has(page.id)) continue;
      seenPages.add(page.id);
      for (const [index, block] of gbTreasureBlocks(page).entries()) {
        // Which journal it came from: a folder's piles are filed by their own
        // journal's chapter, and the window groups rows under it.
        out.push({ ...gbBlockFindings(block, `${page.id}:${index}`, catalog, world, creatures), entryId: entry?.id, entryName: entry?.name ?? "" });
      }
    }
  }
  return out;
}

/**
 * Every journal in a folder and its subfolders, in the order the sidebar shows
 * them: the folder's own first, by sort, then each subfolder's.
 *
 * @param {Folder} folder
 * @returns {JournalEntry[]}
 */
function gbFolderJournals(folder) {
  if (!folder) return [];
  const bySort = (list) => [...(list ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const out = bySort(folder.contents);
  for (const sub of bySort(folder.getSubfolders?.(true) ?? [])) out.push(...bySort(sub.contents));
  return out;
}

/** A folder named like a chapter: "Chapter 6", "Part 2", "Act III". */
const GB_CHAPTER_FOLDER = /^(?:chapter|part|act)\s+(?:\d+|[ivxlcdm]+)\b/i;

/**
 * Two page names that are the same page, however they were typed.
 *
 * A handout is a copy of a chapter's page, and the copy's name drifts in
 * punctuation: "Palter’s Abode" in one, "Palter's Abode" in the other.
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function gbSamePageName(a, b) {
  const norm = s => String(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const x = norm(a);
  return !!x && x === norm(b);
}

/**
 * The chapter a journal belongs to, which is what its piles are filed under.
 *
 * Pure. Read off an adventure world: a location's journal is either inside a
 * "Chapter N" folder (sometimes a level down, as in "Chapter 1 / Nowhere"), or
 * a handout copied out of one. Of the 15 handouts with a Treasure heading, 14
 * share a page name with exactly one chapter. Filing by the journal's own
 * folder put all of them in an Actors folder called "Handouts".
 *
 * @param {object} where
 * @param {string[]} where.folders   the journal's folders, nearest first
 * @param {string[]} where.mirrors   chapters holding a page of the same name
 * @param {string} where.entryName
 * @returns {string|null}
 */
function gbChapterName({ folders = [], mirrors = [], entryName = "" } = {}) {
  const own = folders.map(n => String(n ?? "").trim()).find(n => GB_CHAPTER_FOLDER.test(n));
  if (own) return own;
  // Only one chapter, or it is a guess. The Temple is a page in both Chapter 2
  // and Chapter 11, and the wrong one would hide its pile in the wrong place.
  const chapters = [...new Set(mirrors)];
  if (chapters.length === 1) return chapters[0];
  return String(entryName ?? "").trim() || null;
}

/**
 * The journal's folders, nearest first.
 * @param {JournalEntry} entry
 * @returns {string[]}
 */
function gbFolderNames(entry) {
  const names = [];
  for (let f = entry?.folder, depth = 0; f && depth < 10; f = f.folder, depth++) names.push(f.name);
  return names;
}

/**
 * The chapter a journal belongs to, read off the world: its own chapter
 * folder, or for a handout the one chapter holding the same page.
 *
 * @param {JournalEntry} entry
 * @returns {string}
 */
function gbChapterNameOf(entry) {
  const folders = gbFolderNames(entry);
  const mirrors = [];
  // A handout: look for the chapter that holds the same page. Only worth the
  // walk when the journal is not already in a chapter.
  if (!folders.some(n => GB_CHAPTER_FOLDER.test(String(n ?? "").trim()))) {
    const names = [entry?.name, ...[...(entry?.pages ?? [])].map(p => p.name)];
    for (const other of game.journal ?? []) {
      if (other === entry) continue;
      const chapter = gbFolderNames(other).map(n => String(n ?? "").trim()).find(n => GB_CHAPTER_FOLDER.test(n));
      if (!chapter) continue;
      const theirs = [other.name, ...[...(other.pages ?? [])].map(p => p.name)];
      if (names.some(a => theirs.some(b => gbSamePageName(a, b)))) mirrors.push(chapter);
    }
  }

  return gbChapterName({ folders, mirrors, entryName: entry?.name }) ?? gbT("JournalLoot.Untitled");
}

/**
 * The folder a chapter's piles belong in: an Actors folder with the chapter's
 * name, so a tower's room B7 lands in "Chapter 2" beside the rest of it.
 *
 * @param {JournalEntry} entry
 * @returns {Promise<Folder|null>}
 */
async function gbChapterFolder(entry) {
  const name = gbChapterNameOf(entry);
  const existing = game.folders.find(f => f.type === "Actor" && f.name === name);
  if (existing) return existing;

  try {
    return await Folder.create({ name, type: "Actor", color: "#6b4a2f" });
  } catch (err) {
    console.error("Angel's Emporium | could not make a folder for the chapter:", err);
    return null;
  }
}

/**
 * Show the GM where the piles went: the Actors tab, with the chapter's folder
 * open, and the pile itself when there is only one. Nothing here is allowed to
 * throw, because the piles already exist and a failure to open a tab must not
 * read as a failure to build.
 *
 * @param {Actor[]} actors
 * @param {Folder|null} folder
 */
function gbShowMadePiles(actors, folder) {
  try {
    // Open each folder and every folder above it, or a nested chapter stays
    // shut behind its parent. Several when a whole folder was read.
    for (const top of [].concat(folder ?? [])) {
      for (let f = top, depth = 0; f && depth < 10; f = f.folder, depth++) game.folders._expanded[f.uuid] = true;
    }
    ui.actors?.activate();
    ui.actors?.render();
  } catch (err) {
    console.warn("Angel's Emporium | could not open the Actors tab:", err);
  }
  try {
    // One pile is opened as the players will see it. Several are left in the
    // folder rather than stacking a dozen windows on the map.
    if (actors.length === 1) game.itempiles?.API?.renderItemPileInterface(actors[0]);
  } catch (err) {
    console.warn("Angel's Emporium | could not open the pile:", err);
  }
}

/**
 * Place the piles just built, one after another, with the same click-to-place
 * a new shop uses (place.js): a ghost of the token follows the cursor and
 * lands where the GM clicks, hidden from the players until the GM reveals it. Esc or a right-click stops, and whatever is left
 * stays in its folder to be dragged out later.
 *
 * gbPlaceToken waits a frame before listening, which matters here too: the
 * window that was just closed by the Build button must not have its click
 * land on the map as the first placement.
 *
 * @param {Actor[]} actors
 */
async function gbPlacePiles(actors) {
  if (!actors?.length || !game.user?.isGM || !canvas?.ready) return;
  for (const actor of actors) {
    try {
      // Hidden: treasure in a closed chest should not appear to the players
      // the moment it is placed. Alt-click places it visible.
      if (!(await gbPlaceToken(actor, { hidden: true }))) return;
    } catch (err) {
      // Loud, and it stops: the next pile's prompt would read as though this
      // one had been placed.
      console.error(`Angel's Emporium | could not place ${actor.name}:`, err);
      gbWarn("JournalLoot.PlaceFailed", { name: actor.name });
      return;
    }
  }
}

/**
 * Build one pile from one page's findings.
 *
 * Only what the GM accepted: matched lines always, and a candidate only where
 * they picked one. Nothing is guessed at this stage, because the guessing
 * already happened and they have just been through it.
 *
 * @param {object} finding
 * @param {Object<string, string>} choices  line index to chosen uuid
 * @param {Folder} folder
 * @returns {Promise<Actor|null>}
 */
async function gbPileFromPage(finding, choices, folder, { kind = "loot", seed = null, description = null } = {}) {
  // A merchant from a shop table goes through here too: the stock, the made
  // up items and the upgrades are the same work. What differs is the kind of
  // Item Pile, the purse and the picture.
  const merchant = kind === "merchant";
  const entries = [];

  // A "+2 skeggøx" is its base item upgraded, made below once the pile exists.
  const enhanced = [];
  for (const m of finding.matched) {
    const row = { uuid: m.entry.uuid, qty: Math.max(1, Number(m.line.qty) || 1), priceOverrideGp: m.line.priceOverrideGp };
    if (m.line.enhance) enhanced.push({ ...row, enhance: m.line.enhance });
    else entries.push(row);
  }
  for (const [index, f] of finding.fuzzy.entries()) {
    const uuid = choices?.[`${finding.id}:${index}`];
    if (uuid) entries.push({ uuid, qty: Math.max(1, Number(f.line.qty) || 1), priceOverrideGp: f.line.priceOverrideGp });
  }
  // The real stones, at the book's price rather than the band's.
  for (const g of finding.gems ?? []) {
    for (const p of g.picks) entries.push({ uuid: p.uuid, qty: p.qty, priceOverrideGp: g.unitGp });
  }

  // Made from the block's own words, so a GM opening the item reads what the
  // book said and can write the rules in when the party uses it.
  // A phrase the GM matched to a real item is not invented as well: that
  // would put both Spear +1 and an empty "Spear +1" in the same pile.
  const taken = new Set([
    ...finding.matched.map(m => m.line.rawName),
    ...finding.fuzzy.map((f, index) => (choices?.[`${finding.id}:${index}`] ? f.line.rawName : null))
  ].filter(Boolean));

  const invented = (finding.invented ?? []).filter(i => !taken.has(i.asWritten)).map(i => ({
    name: i.name,
    type: "loot",
    system: {
      description: { value: `<p>${foundry.utils.escapeHTML(i.note || finding.text || "")}</p>` },
      quantity: i.qty,
      price: { value: i.unitGp ?? 0, denomination: gbCoinKey() }
    },
    flags: { [GB_ID]: { fromJournal: { page: finding.name, asWritten: i.asWritten } } }
  }));

  // A rolled amount is rolled now, with Foundry's dice, as a GM-only roll in
  // chat: the GM sees what came up and the players do not.
  let coins = { ...(finding.coins ?? {}) };
  for (const r of finding.rolls ?? []) {
    try {
      const roll = await new Roll(r.formula).evaluate();
      await roll.toMessage({ flavor: gbT("JournalLoot.Rolled", { page: finding.name, asWritten: r.asWritten }) },
        (game.release?.generation ?? 13) >= 14 ? { messageMode: "gm" } : { rollMode: "gmroll" });
      coins = gbAddRolled(coins, r.denomination, roll.total);
    } catch (err) {
      console.error(`Angel's Emporium | could not roll ${r.formula} for ${finding.name}:`, err);
    }
  }
  const coinGp = gbCoinsToGp(coins);

  if (!entries.length && !enhanced.length && !invented.length && !(coinGp > 0)) return null;

  const plan = {
    name: finding.name,
    entries,
    wants: [],
    keeper: null,
    // A shop needs money to buy from the party: a town's purse.
    currencyGp: merchant ? gbWealthTable().town.purseGp : 0,
    description: description ?? gbT("JournalLoot.Description", { page: finding.name }),
    themeId: "",
    seed: seed ?? gbJournalPileSeed(finding.id),
    // The shape gbGenerateStock produces, in full. A hand-built plan missing
    // scrollFailures made gbApplyPlanToActor throw on a spread of undefined,
    // and gbPileFromPage's own catch swallowed it: the folder appeared, the
    // piles did not, and nothing said why.
    report: {
      unresolvedSignatures: [],
      skippedPacks: [],
      scrollFailures: [],
      poolSize: entries.length
    }
  };

  const gemCount = (finding.gems ?? []).reduce((n, g) => n + g.picks.length, 0);
  const img = gbLootPileImage({ items: entries.length - gemCount + enhanced.length + invented.length, gems: gemCount, coins: coinGp > 0 });

  try {
    const { actor } = await gbCreateShopActor(plan, {
      // A shop wears the shop's own picture; loot wears what it holds.
      ...(merchant ? {} : { img }),
      dials: { level: 1, wealth: "town" },
      hours: { enabled: false, open: { hour: 0, minute: 0 }, close: { hour: 23, minute: 59 }, closedWeekdays: [] },
      restock: { mode: "manual", intervalDays: 0, lastRestockWorldTime: null },
      theme: null,
      // A loot pile is not a merchant: nothing in it is for sale, it is lying
      // in a room waiting to be picked up.
      pileKind: merchant ? "merchant" : "loot",
      writePurse: merchant
    });
    if (!actor) return null;

    // The journal it came from, because a page id alone can belong to a
    // handout and the chapter it was copied from.
    await actor.update({
      ...(folder ? { folder: folder.id } : {}),
      [`flags.${GB_ID}.journalSource`]: { entryId: finding.entryId ?? null, pageId: String(finding.id).split(":")[0] }
    });
    if (invented.length) await actor.createEmbeddedDocuments("Item", invented);
    // The base item made at its bonus by the forge's own upgrade: the bonus in
    // the field dnd5e reads for that kind of item, the magical property, the
    // rarity, the name and a price. The book's price wins when it gave one.
    const upgraded = [];
    for (const e of enhanced) {
      const base = await gbCatalogItemData(e.uuid);
      if (!base) continue;
      const rarity = gbBonusRarity(e.enhance, base.type, base.system?.type?.value);
      const price = e.priceOverrideGp ?? ((Number(base.system?.price?.value) || 0) + (GB_RARITY_FALLBACK_GP[rarity] ?? 0));
      const data = foundry.utils.mergeObject(base,
        foundry.utils.expandObject(gbEnhancementUpdate(base, { bonus: e.enhance, rarity }, price)), { inplace: false });
      delete data._id;
      foundry.utils.setProperty(data, "system.quantity", e.qty);
      upgraded.push(data);
    }
    if (upgraded.length) await actor.createEmbeddedDocuments("Item", upgraded);
    // The treasure's invented and enhanced magic, unidentified when the GM
    // wants it so, as its other magic already is (a plain +1 is shown as it
    // is, gbIsPlainBonusGear). A failure costs the veil only.
    try { await gbVeilPile(actor, { anyGM: true }); } catch (err) { console.warn("Angel's Emporium | could not make the treasure's magic unidentified:", err); }
    // The coins as coins, in the denominations the GM wrote, rather than
    // converted to a gold total: "30 sp" on a body should be thirty silver.
    if (coinGp > 0) await gbSetPurse(actor, 0, coins);
    return actor;
  } catch (err) {
    // Loud, because the caller counts what came back and a silent null reads
    // to a GM as "it did nothing" rather than "it broke".
    console.error(`Angel's Emporium | could not build a pile for ${finding.name}:`, err);
    gbWarn("JournalLoot.PileFailed", { page: finding.name });
    return null;
  }
}

class GBJournalLoot extends GBJLHbs(GBJLAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-journal-loot",
    tag: "div",
    window: { title: "GRAND-BAZAAR.JournalLoot.Window", icon: "fas fa-book-open", resizable: true },
    position: { width: 680, height: 620 },
    classes: ["grand-bazaar", "gb-dialog", "gb-journal-loot"],
    actions: { build: GBJournalLoot.#onBuild }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/journal-loot.hbs" } };

  constructor(options = {}) {
    super(options);
    this.entry = options.entry ?? null;
    // Or a whole folder of journals: "Chapter 6" is eight of them.
    this.folder = options.folder ?? null;
    this.journals = this.folder ? gbFolderJournals(this.folder) : [this.entry].filter(Boolean);
    // Set by the "Make pile" button beside a heading: the one block to tick.
    this.only = options.only ?? null;
    this.findings = null;
    this.ticked = new Set();
    this.choices = {};
    this.built = {};
  }

  async _prepareContext() {
    if (!this.findings) {
      this.findings = await gbReadChapter(this.journals);
      this.built = gbBuiltPiles(gbWorldJournalPiles(), this.findings.map(f => f.id));
      // Everything with something in it starts ticked, because a GM who opened
      // this wants the loot; the ones with nothing start clear so the count at
      // the bottom is honest. Opened from a heading's button, only that block.
      this.ticked = gbInitialTicks(this.findings, this.only, this.built);
    }

    const many = this.journals.length > 1;
    return {
      chapter: (this.folder ?? this.entry)?.name ?? "",
      pages: this.findings.map((f, i) => ({
        id: f.id,
        // A folder's rows under their journal's name, once per journal.
        group: many && f.entryName !== this.findings[i - 1]?.entryName ? f.entryName : "",
        name: f.name,
        ticked: this.ticked.has(f.id),
        anything: f.anything,
        certain: f.certain,
        questionable: f.questionable,
        coinGp: f.coinGp,
        built: this.built[f.id]
          ? gbCount("JournalLoot.AlreadyBuilt", this.built[f.id].count, { where: this.built[f.id].folders.join(", ") || "-" })
          : "",
        // The coins as the book wrote them, so "3000 sp, 150 gp, 8 pp" is checked
        // before building rather than only a converted 530 gp.
        coins: gbHasCoins(f.coins) ? gbT(gbIsSw5e() ? "JournalLoot.CoinsCredits" : "JournalLoot.Coins", { label: gbCoinsLabel(f.coins), gp: f.coinGp }) : "",
        summary: f.anything
          ? gbT("JournalLoot.Found", { certain: f.certain, questionable: f.questionable, gp: f.coinGp })
          : gbT("JournalLoot.Nothing"),
        matched: f.matched.map(m => gbLootLabel(m.line.enhance ? gbUpgradedName(m.entry.name, m.line.enhance) : m.entry.name,
          m.line.qty, m.line.priceOverrideGp)),
        fuzzy: f.fuzzy.map((fz, index) => ({
          key: `${f.id}:${index}`,
          asWritten: fz.line.rawName,
          qty: fz.line.qty,
          candidates: (fz.candidates ?? []).slice(0, 5).map(c => ({
            uuid: c.entry?.uuid ?? c.uuid,
            name: c.entry?.name ?? c.name,
            chosen: this.choices[`${f.id}:${index}`] === (c.entry?.uuid ?? c.uuid)
          }))
        })),
        invented: f.invented.map(i => gbLootLabel(i.name, i.qty, i.unitGp)),
        gems: (f.gems ?? []).map(g => gbGemsLabel(g)),
        rolls: (f.rolls ?? []).map(r => r.asWritten),
        unmatched: f.leftOut
      })),
      tickedCount: this.findings.filter(f => this.ticked.has(f.id)).length
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);

    for (const box of this.element.querySelectorAll('[data-gb-page]')) {
      box.addEventListener("change", (event) => {
        const id = event.target.dataset.gbPage;
        if (event.target.checked) this.ticked.add(id);
        else this.ticked.delete(id);
        this.render();
      });
    }

    for (const select of this.element.querySelectorAll('[data-gb-choice]')) {
      select.addEventListener("change", (event) => {
        this.choices[event.target.dataset.gbChoice] = event.target.value || null;
      });
    }
  }

  static async #onBuild() {
    let wanted = (this.findings ?? []).filter(f => this.ticked.has(f.id));
    if (!wanted.length) {
      gbWarn("JournalLoot.NothingTicked");
      return;
    }

    // Read again rather than trusting the window's copy: another GM, or this
    // one in another window, may have built since it opened.
    this.built = gbBuiltPiles(gbWorldJournalPiles(), wanted.map(f => f.id));
    const { fresh, again } = gbSplitDuplicates(wanted, this.built);
    if (again.length) {
      const list = again.map(f => `<li><strong>${foundry.utils.escapeHTML(f.name)}</strong>: ${
        gbCount("JournalLoot.AlreadyBuilt", this.built[f.id].count, { where: foundry.utils.escapeHTML(this.built[f.id].folders.join(", ") || "-") })}</li>`).join("");
      const answer = await gbDialog.wait({
        window: { title: "GRAND-BAZAAR.JournalLoot.AgainTitle", icon: "fas fa-clone" },
        content: `<p>${gbT("JournalLoot.AgainIntro")}</p><ul>${list}</ul>`,
        buttons: [
          { action: "skip", label: gbT("JournalLoot.AgainSkip"), icon: "fas fa-forward", default: true },
          { action: "again", label: gbT("JournalLoot.AgainBuild"), icon: "fas fa-clone" }
        ],
        rejectClose: false
      });
      if (!answer) return;
      if (answer === "skip") wanted = fresh;
      if (!wanted.length) {
        gbInfo("JournalLoot.AllSkipped");
        return;
      }
    }

    // Each journal's own chapter: from a mixed folder like Handouts, a tower's
    // Tower's piles go to Chapter 2 and The Arson's to Chapter 3.
    const folders = new Map();
    const made = [];
    for (const finding of wanted) {
      if (!folders.has(finding.entryId)) {
        folders.set(finding.entryId, await gbChapterFolder(this.journals.find(j => j.id === finding.entryId) ?? this.entry));
      }
      const actor = await gbPileFromPage(finding, this.choices, folders.get(finding.entryId));
      if (actor) made.push(actor);
    }

    if (!made.length) {
      gbWarn("JournalLoot.NothingMade");
      return;
    }

    const chapter = (this.folder ?? this.entry)?.name ?? "";
    const names = [...new Set([...folders.values()].filter(Boolean).map(f => f.name))];
    const filed = names.length ? ` ${gbT("JournalLoot.FiledIn", { folder: names.join(", ") })}` : "";
    // Each pile as a link in the whisper: click it to open, or drag it onto the
    // map where the treasure lies.
    await ChatMessage.create({
      whisper: ChatMessage.getWhisperRecipients("GM"),
      content: `<div class="grand-bazaar-report">${gbCount("JournalLoot.Made", made.length, {
        chapter, names: made.map(a => `@UUID[${a.uuid}]{${a.name}}`).join(", ")
      })}${filed}</div>`
    });
    gbInfoCount("JournalLoot.Made", made.length, { chapter, names: made.map(a => a.name).join(", ") });
    await this.close();
    gbShowMadePiles(made, [...folders.values()]);
    gbPlacePiles(made);
  }
}

/**
 * Every journal pile, where it came from and every map it is on. Pure, over
 * plain rows, so the three ways of finding one (the heading, the journal, the
 * search window) read the same answer.
 *
 * @param {Array<{id: string, name: string, seed: string|null, folder: string}>} actors
 * @param {Array<{sceneId: string, sceneName: string, tokenId: string, actorId: string, x: number, y: number}>} tokens
 * @param {Object<string, {entryId: string, entryName: string, pageName: string}>} pages  by page id
 * @returns {object[]}
 */
function gbPileIndex(actors, tokens, pages) {
  const placed = new Map();
  for (const t of tokens ?? []) {
    if (!placed.has(t.actorId)) placed.set(t.actorId, []);
    placed.get(t.actorId).push({ sceneId: t.sceneId, sceneName: t.sceneName, tokenId: t.tokenId, x: t.x, y: t.y });
  }
  const rows = [];
  for (const a of actors ?? []) {
    const seed = String(a.seed ?? "");
    if (!seed.startsWith("journal:")) continue;
    const [pageId = "", block = ""] = seed.slice("journal:".length).split(":");
    // A page id can belong to more than one journal: a handout copied out of a
    // chapter keeps its page ids. The journal the pile recorded at build wins;
    // an older pile takes the first, and the rest are named rather than lost.
    const candidates = [].concat(pages?.[pageId] ?? []);
    const where = candidates.find(c => a.entryId && c.entryId === a.entryId) ?? candidates[0] ?? {};
    rows.push({
      actorId: a.id, name: a.name, folder: a.folder ?? "", seed, pageId, block,
      // A page since deleted leaves its piles behind; they are still listed.
      entryId: where.entryId ?? "", entryName: where.entryName ?? "", pageName: where.pageName ?? "",
      alsoIn: candidates.filter(c => c !== where).map(c => c.entryName),
      placements: placed.get(a.id) ?? []
    });
  }
  return rows;
}

/**
 * The piles a search asks for: every word typed must appear in the pile's
 * name, chapter folder, journal, page or a map it is on. Optionally held to
 * some journals, or to one treasure block by its seed. Pure.
 *
 * @param {object[]} rows  from gbPileIndex
 * @param {string} query
 * @param {{entryIds?: string[], seed?: string}} [only]
 * @returns {object[]}
 */
function gbFilterPiles(rows, query, only = {}) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const entries = only?.entryIds?.length ? new Set(only.entryIds) : null;
  return (rows ?? []).filter(r => {
    if (entries && !entries.has(r.entryId)) return false;
    if (only?.seed && r.seed !== only.seed) return false;
    const hay = [r.name, r.folder, r.entryName, r.pageName, ...(r.alsoIn ?? []), ...r.placements.map(p => p.sceneName)].join(" ").toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

/**
 * What "Find pile" should do with these piles. Pure.
 *
 * One on the map the GM is looking at: go to it. Otherwise one pile only: go
 * to its map, or open it when it has not been placed. Several: list them, and
 * let the GM say which, rather than guessing among four B7s.
 *
 * @param {object[]} rows
 * @param {string|null} viewedSceneId
 * @returns {{kind: "pan"|"scene"|"open"|"list"|"none", row?: object, placement?: object}}
 */
function gbFindChoice(rows, viewedSceneId) {
  const list = rows ?? [];
  if (!list.length) return { kind: "none" };
  for (const row of list) {
    const here = row.placements.find(p => p.sceneId === viewedSceneId);
    if (here) return { kind: "pan", row, placement: here };
  }
  if (list.length > 1) return { kind: "list" };
  const [row] = list;
  if (row.placements.length) return { kind: "scene", row, placement: row.placements[0] };
  return { kind: "open", row };
}

/** The index, read off this world. */
function gbWorldPileIndex() {
  const ids = new Set();
  const withIds = game.actors.contents
    .map(a => ({ id: a.id, name: a.name, seed: gbShopData(a)?.seed ?? null, folder: a.folder?.name ?? "",
      entryId: a.getFlag(GB_ID, "journalSource")?.entryId ?? null }))
    .filter(a => String(a.seed ?? "").startsWith("journal:"));
  for (const a of withIds) ids.add(a.id);

  const tokens = [];
  for (const scene of game.scenes) {
    for (const t of scene.tokens) {
      if (ids.has(t.actorId)) tokens.push({ sceneId: scene.id, sceneName: scene.name, tokenId: t.id, actorId: t.actorId, x: t.x, y: t.y });
    }
  }

  const pages = {};
  const wanted = new Set(withIds.map(a => String(a.seed).slice("journal:".length).split(":")[0]));
  for (const entry of game.journal) {
    for (const page of entry.pages) {
      if (wanted.has(page.id)) (pages[page.id] ??= []).push({ entryId: entry.id, entryName: entry.name, pageName: page.name });
    }
  }
  return gbPileIndex(withIds, tokens, pages);
}

/**
 * Take the GM to a placed pile: their own view to its map, then the camera to
 * the token, which is selected so it stands out. Never a ping: a ping shows
 * every player on that map where the hidden treasure is.
 *
 * @param {object} placement  from a gbPileIndex row
 */
async function gbGoToPile(placement) {
  const scene = game.scenes.get(placement?.sceneId);
  if (!scene) return;
  if (canvas.scene?.id !== scene.id) await scene.view();
  const token = canvas.tokens?.get(placement.tokenId);
  const center = token?.center ?? { x: placement.x, y: placement.y };
  await canvas.animatePan({ x: center.x, y: center.y, scale: Math.max(canvas.stage?.scale?.x ?? 1, 1), duration: 400 });
  token?.control?.({ releaseOthers: true });
}

/** Open a pile, as its players would see it, and show it in the Actors tab. */
function gbOpenPileRow(row) {
  const actor = game.actors.get(row?.actorId);
  if (actor) gbShowMadePiles([actor], actor.folder);
}

/** Open the journal page a pile was built from. */
function gbOpenPileJournal(row) {
  const entry = game.journal.get(row?.entryId);
  if (!entry) return;
  entry.sheet.render(true, row.pageId ? { pageId: row.pageId } : {});
}

/**
 * "Find pile": do the obvious thing when there is one, list them when there
 * is a choice to make.
 *
 * @param {{seed?: string, entryIds?: string[]}} only
 */
async function gbFindPiles(only) {
  const rows = gbFilterPiles(gbWorldPileIndex(), "", only);
  const pick = gbFindChoice(rows, canvas.scene?.id ?? null);
  if (pick.kind === "pan" || pick.kind === "scene") return gbGoToPile(pick.placement);
  if (pick.kind === "open") return gbOpenPileRow(pick.row);
  if (pick.kind === "list") return new GBPileFinder(only).render(true);
  gbInfo("JournalLoot.FindNone");
}

/**
 * Every pile made from a journal, searchable: by name, chapter, journal, page
 * or the map it is on. Opened from the toolbox, or held to one journal from
 * its right-click menu, or to one treasure block when "Find pile" has a choice.
 */
class GBPileFinder extends GBJLHbs(GBJLAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-pile-finder",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.PileFinder", icon: "fas fa-location-crosshairs", resizable: true },
    position: { width: 620, height: 560 },
    classes: ["grand-bazaar", "gb-dialog", "gb-pile-finder"],
    actions: {
      go: GBPileFinder.#onGo,
      open: GBPileFinder.#onOpen,
      journal: GBPileFinder.#onJournal,
      delete: GBPileFinder.#onDelete
    }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/pile-finder.hbs" } };

  constructor(options = {}) {
    super(options);
    this.only = { entryIds: options.entryIds ?? null, seed: options.seed ?? null };
    this.query = "";
  }

  async _prepareContext() {
    this.rows = gbFilterPiles(gbWorldPileIndex(), "", this.only);
    const held = this.only.seed || this.only.entryIds?.length;
    return {
      held: !!held,
      total: this.rows.length,
      rows: this.rows.map((r, i) => {
        // A copy of the same journal says nothing new (0.154.0): "Key Locations (the page is also in Key Locations)".
        const also = (r.alsoIn ?? []).filter(name => name !== r.entryName);
        return {
          index: i,
          name: r.name,
          folder: r.folder,
          from: [r.entryName, r.pageName !== r.entryName ? r.pageName : ""].filter(Boolean).join(": ") +
            (also.length ? ` ${gbT("PileFinder.AlsoIn", { names: [...new Set(also)].join(", ") })}` : ""),
          placements: r.placements.map((p, j) => ({ index: j, sceneName: p.sceneName })),
          unplaced: !r.placements.length,
          hasJournal: !!r.entryId,
          // Lowercased once for the filter, which runs on every keystroke.
          search: [r.name, r.folder, r.entryName, r.pageName, ...(r.alsoIn ?? []), ...r.placements.map(p => p.sceneName)].join(" ").toLowerCase()
        };
      })
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const input = this.element.querySelector("input[name=gb-pf-query]");
    // Filtered in place, not by re-rendering: a re-render takes the cursor out
    // of the box after every letter.
    const apply = () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const row of this.element.querySelectorAll("[data-gb-pile]")) {
        const hit = words.every(w => row.dataset.search.includes(w));
        row.hidden = !hit;
        if (hit) shown++;
      }
      const none = this.element.querySelector(".gb-pf-none");
      if (none) none.hidden = shown > 0;
    };
    input?.addEventListener("input", apply);
    input?.focus();
  }

  static async #onGo(event, target) {
    const row = this.rows?.[Number(target.closest("[data-gb-pile]")?.dataset.gbPile)];
    const placement = row?.placements?.[Number(target.dataset.placement)];
    if (placement) await gbGoToPile(placement);
  }

  static #onOpen(event, target) {
    gbOpenPileRow(this.rows?.[Number(target.closest("[data-gb-pile]")?.dataset.gbPile)]);
  }

  static #onJournal(event, target) {
    gbOpenPileJournal(this.rows?.[Number(target.closest("[data-gb-pile]")?.dataset.gbPile)]);
  }

  /**
   * A pile built by mistake, gone: its tokens first, on every map, then the
   * actor, so no token is left pointing at an actor that no longer exists.
   * Asks first, and says which maps it is on.
   */
  static async #onDelete(event, target) {
    const row = this.rows?.[Number(target.closest("[data-gb-pile]")?.dataset.gbPile)];
    const actor = game.actors.get(row?.actorId);
    if (!actor) return;
    // Never anything but a journal pile, whatever the row says.
    if (!String(gbShopData(actor)?.seed ?? "").startsWith("journal:")) return;

    const maps = [...new Set(row.placements.map(p => p.sceneName))];
    const esc = foundry.utils.escapeHTML;
    const yes = await gbDialog.confirm({
      window: { title: "GRAND-BAZAAR.PileFinder.DeleteTitle", icon: "fas fa-trash" },
      content: `<p>${gbT("PileFinder.DeleteAsk", { name: esc(actor.name) })}</p>` +
        (maps.length ? `<p>${gbT("PileFinder.DeleteMaps", { maps: esc(maps.join(", ")) })}</p>` : ""),
      rejectClose: false
    });
    if (!yes) return;

    for (const scene of game.scenes) {
      const ids = scene.tokens.filter(t => t.actorId === actor.id).map(t => t.id);
      if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids);
    }
    await actor.delete();
    await this.render();
  }
}

/** Rarities that make a thing magic, in the order the ledger lists them. */
const GB_LEDGER_RARITIES = Object.freeze(["uncommon", "rare", "veryRare", "legendary", "artifact"]);

/** Their labels, written out so every string is findable where it is used. */
const GB_LEDGER_RARITY_KEYS = Object.freeze({
  uncommon: "TreasureLedger.Rarity.uncommon",
  rare: "TreasureLedger.Rarity.rare",
  veryRare: "TreasureLedger.Rarity.veryRare",
  legendary: "TreasureLedger.Rarity.legendary",
  artifact: "TreasureLedger.Rarity.artifact"
});

/**
 * Chapters in reading order: "Chapter 2" before "Chapter 10", then parts and
 * acts, then anything unnumbered by name. For Array#sort.
 */
function gbChapterOrder(a, b) {
  const roman = (s) => [...s.toLowerCase()].reduce((n, c, i, all) => {
    const v = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }[c] ?? 0;
    const next = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }[all[i + 1]] ?? 0;
    return n + (v < next ? -v : v);
  }, 0);
  const key = (name) => {
    const m = String(name ?? "").match(/^(chapter|part|act)\s+(\d+|[ivxlcdm]+)\b/i);
    if (!m) return [1, "", 0, String(name ?? "").toLowerCase()];
    const n = /^\d+$/.test(m[2]) ? Number(m[2]) : roman(m[2]);
    return [0, ["chapter", "part", "act"].indexOf(m[1].toLowerCase()), n, ""];
  };
  const [ka, kb] = [key(a), key(b)];
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] < kb[i]) return -1;
    if (ka[i] > kb[i]) return 1;
  }
  return 0;
}

/**
 * What each chapter hands out, as the book writes it. Pure, over the same
 * findings the pile window reads, so the two never disagree.
 *
 * @param {object[]} findings  from gbReadChapter, carrying entryId
 * @param {{chapterOf: Object<string, string>, built: object, placed: Set<string>}} where
 * @returns {object[]} one row per chapter, in chapter order, with a running total
 */
function gbTreasureLedger(findings, { chapterOf = {}, built = {}, placed = new Set() } = {}) {
  const byChapter = new Map();
  for (const f of findings ?? []) {
    if (!f.anything) continue;
    const chapter = chapterOf[f.entryId] ?? f.entryName ?? "";
    if (!byChapter.has(chapter)) {
      byChapter.set(chapter, { chapter, coinGp: 0, valuablesGp: 0, rolls: [], magic: {}, blocks: 0, built: 0, placed: 0 });
    }
    const row = byChapter.get(chapter);
    row.blocks++;
    if (built?.[f.id]) row.built++;
    if (placed?.has?.(f.id)) row.placed++;
    row.coinGp += Number(f.coinGp) || 0;
    for (const r of f.rolls ?? []) row.rolls.push(r.asWritten);
    for (const g of f.gems ?? []) row.valuablesGp += (Number(g.qty) || 0) * (Number(g.unitGp) || 0);
    for (const i of f.invented ?? []) {
      if (i.unitGp != null) row.valuablesGp += (Number(i.qty) || 1) * (Number(i.unitGp) || 0);
    }
    for (const m of f.matched ?? []) {
      const qty = Math.max(1, Number(m.line?.qty) || 1);
      if (m.line?.priceOverrideGp != null) row.valuablesGp += qty * (Number(m.line.priceOverrideGp) || 0);
      const enhance = Number(m.line?.enhance) || 0;
      const rarity = enhance ? gbBonusRarity(enhance, m.entry?.type, m.entry?.subtype) : m.entry?.rarity;
      if (!GB_LEDGER_RARITIES.includes(rarity)) continue;
      const name = enhance ? gbUpgradedName(m.entry.name, enhance) : m.entry.name;
      (row.magic[rarity] ??= []).push(qty > 1 ? `${qty}x ${name}` : name);
    }
  }
  const rows = [...byChapter.values()].sort((a, b) => gbChapterOrder(a.chapter, b.chapter));
  let running = 0;
  for (const row of rows) {
    row.coinGp = Math.round(row.coinGp * 100) / 100;
    row.valuablesGp = Math.round(row.valuablesGp * 100) / 100;
    running += row.coinGp + row.valuablesGp;
    row.runningGp = Math.round(running * 100) / 100;
  }
  return rows;
}

/**
 * The treasure ledger: every chapter's written treasure, totalled, with how
 * much of it has been built and placed. For pacing a party's wealth.
 */
class GBTreasureLedger extends GBJLHbs(GBJLAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-treasure-ledger",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Window.TreasureLedger", icon: "fas fa-sack-dollar", resizable: true },
    position: { width: 640, height: 640 },
    classes: ["grand-bazaar", "gb-dialog", "gb-treasure-ledger"]
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/treasure-ledger.hbs" } };

  async _prepareContext() {
    // Every journal, read once: a handout and the chapter it was copied from
    // share their page ids, and gbReadChapter reads a shared page only once.
    const journals = game.journal.contents;
    const findings = await gbReadChapter(journals);
    const chapterOf = {};
    for (const entry of journals) chapterOf[entry.id] = gbChapterNameOf(entry);
    const built = gbBuiltPiles(gbWorldJournalPiles(), findings.map(f => f.id));
    const placed = new Set(gbWorldPileIndex().filter(r => r.placements.length).map(r => r.seed.slice("journal:".length)));

    const gp = (n) => Number(n || 0).toLocaleString();
    const rows = gbTreasureLedger(findings, { chapterOf, built, placed });
    return {
      empty: !rows.length,
      totalGp: gp(rows.at(-1)?.runningGp ?? 0),
      rows: rows.map(r => ({
        chapter: r.chapter,
        coin: gp(r.coinGp),
        valuables: gp(r.valuablesGp),
        running: gp(r.runningGp),
        rolls: r.rolls.join(", "),
        magic: GB_LEDGER_RARITIES.filter(k => r.magic[k]?.length)
          .map(k => ({ rarity: gbT(GB_LEDGER_RARITY_KEYS[k]), count: r.magic[k].length, names: r.magic[k].join(", ") })),
        status: gbCount("TreasureLedger.Status", r.blocks, { built: r.built, placed: r.placed })
      }))
    };
  }
}

// ── merchants from the book's shop tables ────────────────────────────────

/** Headers that name what a shop sells. Read off an adventure world's tables. */
const GB_SHOP_ITEM_HEADER = /^(?:items?|magic items?|names?|foods?|goods|wares|meads?|drinks?|beverages?|weapons?|armou?r|gear|equipment)$/i;
const GB_SHOP_COST_HEADER = /\b(?:cost|price)\b/i;
const GB_SHOP_QTY_HEADER = /\b(?:quantity|available|stock|qty)\b/i;
const GB_SHOP_DICE_HEADER = /^\d*d\d+$/i;
// "Replenish DC", and the book's own "Replensih DC" on Xisa's first list.
const GB_SHOP_REPLENISH_HEADER = /\b(?:repl[ae]nish|replensih|restock)\b/i;
const GB_SHOP_STATS_HEADER = /\b(?:damage|armou?r class|properties|weight|stealth|strength)\b/i;

/** A price as a shop table writes it: "40 gp", "4 CP", the book's "350 go". */
function gbShopPriceGp(cell) {
  const m = String(cell ?? "").match(/(\d[\d,]*(?:\.\d+)?)\s*(gp|go|sp|cp|pp|ep)\b/i);
  if (!m) return null;
  const denomination = m[2].toLowerCase() === "go" ? "gp" : m[2].toLowerCase();
  return gbLootPriceGp(m[1], denomination);
}

/**
 * A journal table read as a shop, or null when it is not one. Pure, over the
 * table's cells as text, header row first.
 *
 * A shop has a column saying what is sold and one saying what it costs.
 * Quantity comes from a "Quantity Available" or "Available" column when there
 * is one; every other column (Replenish DC, Religion DC, Tier, Dislike Cost)
 * is kept as the row's note, and a d20 column is read past. A services table
 * sells no goods and is not a shop.
 *
 * @param {string[][]} rows
 * @returns {{lines: object[], unpriced: string[]}|null}
 */
function gbShopTable(rows) {
  const [head = [], ...body] = rows ?? [];
  const headers = head.map(h => String(h ?? "").replace(/\s+/g, " ").trim());
  const itemCol = headers.findIndex(h => GB_SHOP_ITEM_HEADER.test(h));
  if (itemCol < 0) return null;
  const costCol = headers.findIndex((h, i) => i !== itemCol && GB_SHOP_COST_HEADER.test(h));
  if (costCol < 0) return null;
  // A table of stats is a reference, not a shop: an adventure's tools table prices
  // its new weapons beside their damage and weight.
  if (headers.some(h => GB_SHOP_STATS_HEADER.test(h))) return null;
  const qtyCol = headers.findIndex((h, i) => i !== itemCol && i !== costCol && GB_SHOP_QTY_HEADER.test(h));
  const noteCols = headers.map((h, i) => i).filter(i => ![itemCol, costCol, qtyCol].includes(i) && !GB_SHOP_DICE_HEADER.test(headers[i]));
  const replenishCol = headers.findIndex(h => GB_SHOP_REPLENISH_HEADER.test(h));

  const lines = [];
  const unpriced = [];
  for (const row of body) {
    const name = String(row[itemCol] ?? "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    const priceGp = gbShopPriceGp(row[costCol]);
    if (priceGp === null) { unpriced.push(name); continue; }

    const notes = [];
    let qty = 1;
    if (qtyCol >= 0) {
      const cell = String(row[qtyCol] ?? "").replace(/\s+/g, " ").trim();
      const lead = cell.match(/^(\d+)\b/);
      if (lead) qty = Math.max(1, Number(lead[1]));
      // "25 bottles" and "no more than 1d4, not until Stage 3" say more than a
      // number; the GM keeps the rest.
      if (cell && !/^\d+$/.test(cell)) notes.push(`${headers[qtyCol]}: ${cell}`);
    }
    for (const i of noteCols) {
      const cell = String(row[i] ?? "").replace(/\s+/g, " ").trim();
      // "-" in a column says there is nothing to say.
      if (cell && !/^[-\u2013\u2014]+$/.test(cell)) notes.push(`${headers[i]}: ${cell}`);
    }
    // How the row comes back on a restock: a DC to roll against, "never" for
    // a dash (a one-off), or null for no column at all (always comes back).
    let replenish = null;
    if (replenishCol >= 0) {
      const cell = String(row[replenishCol] ?? "").trim();
      const dc = cell.match(/\d+/);
      replenish = dc ? Number(dc[0]) : (/^[-\u2013\u2014]+$/.test(cell) ? "never" : null);
    }
    lines.push({ rawName: name.toLowerCase(), asWritten: name, qty, priceGp, note: notes.join("; "), replenish });
  }
  return { lines, unpriced };
}

/**
 * What a restock does to a book shop's rows. Pure: the dice are handed in.
 *
 * Only a row that is short is touched. A dash in the book means a one-off and
 * it never comes back; a DC is rolled against and a success refills the row;
 * a row the book gives no DC for is refilled outright.
 *
 * @param {Array<{id: string, name: string, qty: number, want: number, replenish: number|"never"|null}>} rows
 * @param {function(object): number} roll  the d20 for a row with a DC
 * @returns {Array<{id: string, name: string, restore: boolean, rolled: number|null, dc: number|null, never: boolean}>}
 */
function gbBookRestock(rows, roll) {
  const out = [];
  for (const row of rows ?? []) {
    if (!(Number(row.qty) < Number(row.want))) continue;
    if (row.replenish === "never") {
      out.push({ id: row.id, name: row.name, restore: false, rolled: null, dc: null, never: true });
    } else if (typeof row.replenish === "number") {
      const rolled = Number(roll(row)) || 0;
      out.push({ id: row.id, name: row.name, restore: rolled >= row.replenish, rolled, dc: row.replenish, never: false });
    } else {
      out.push({ id: row.id, name: row.name, restore: true, rolled: null, dc: null, never: false });
    }
  }
  return out;
}

/**
 * Restock a shop made from a book table, the way the book says: each short
 * row rolls its Replenish DC, and the GM is told what came back and what did
 * not. Only quantities change; the shop keeps its sold-out rows at nothing.
 *
 * @param {Actor} actor
 * @returns {Promise<{restored: number}>}
 */
async function gbRestockBookShop(actor) {
  const rows = actor.items.filter(i => i.getFlag(GB_ID, "bookRow")).map(i => {
    const r = i.getFlag(GB_ID, "bookRow");
    return { id: i.id, name: i.name, qty: Number(i.system?.quantity) || 0, want: Number(r.want) || 1, replenish: r.replenish ?? null };
  });
  const rolls = new Map();
  for (const row of rows) {
    if (typeof row.replenish === "number" && row.qty < row.want) rolls.set(row.id, (await new Roll("1d20").evaluate()).total);
  }
  const out = gbBookRestock(rows, (row) => rolls.get(row.id));
  const want = new Map(rows.map(r => [r.id, r.want]));
  const updates = out.filter(o => o.restore).map(o => ({ _id: o.id, "system.quantity": want.get(o.id) }));
  // Word to every screen with this shop open: the rows that came back ink in behind a pen (motion.js, 0.163.0).
  if (updates.length && typeof gbInkRestockSignal === "function") gbInkRestockSignal(actor, { back: updates.map(u => u._id) });
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
  await actor.update({ [`flags.${GB_ID}.shop.restock.lastRestockWorldTime`]: game.time.worldTime });

  const esc = foundry.utils.escapeHTML;
  const line = (o) => {
    if (o.never) return gbT("BookShop.RestockNever", { name: esc(o.name) });
    if (o.rolled === null) return gbT("BookShop.RestockBack", { name: esc(o.name) });
    return gbT(o.restore ? "BookShop.RestockBackRolled" : "BookShop.RestockStillOut", { name: esc(o.name), rolled: o.rolled, dc: o.dc });
  };
  await ChatMessage.create({
    whisper: ChatMessage.getWhisperRecipients("GM"),
    content: `<div class="grand-bazaar-report"><p>${gbT("BookShop.Restocked", { name: esc(actor.name) })}</p>` +
      (out.length ? `<ul>${out.map(o => `<li>${line(o)}</li>`).join("")}</ul>` : `<p>${gbT("BookShop.RestockNothing")}</p>`) + "</div>"
  });
  return { restored: updates.length };
}

/** Headings too plain to name a shop: the page's name says more. */
const GB_SHOP_GENERIC_HEADING = /^(?:trade goods|goods|items|wares|stock|inventory|for sale|prices?|shop|store|merchandise)$/i;

/** The shop's name: its heading, or its page when the heading says nothing. */
function gbShopName(heading, pageName) {
  const h = String(heading ?? "").replace(/\s+/g, " ").trim();
  if (h && !GB_SHOP_GENERIC_HEADING.test(h)) return h;
  return String(pageName ?? "").replace(/\s+table$/i, "").trim();
}

/**
 * Lines still unmatched whose name carries a trailing aside, matched exactly
 * on what comes before it: "Stone Court effigy (any god except Luta)" is a
 * Stone Court Effigy. Pure.
 */
function gbParenMatches(resolved, catalog, world) {
  const fromCatalog = gbFirstByNorm(catalog);
  const fromWorld = gbFirstByNorm(world);
  return gbRematch(resolved, (line) => {
    const bare = String(line.rawName ?? "").replace(/\s*\([^)]*\)\s*$/, "");
    if (!bare || bare === line.rawName) return null;
    const key = gbNormalizeName(bare);
    const entry = fromCatalog.get(key) ?? fromWorld.get(key);
    return entry ? { line, entry } : null;
  });
}

/**
 * What a shop table offers, resolved the way treasure is, in the shape the
 * pile builder reads. Every row is sold at the book's price. Pure.
 *
 * No item gate: a cell under an "Item" header is an item by definition, and
 * the gate would drop "Vial of Holy Water (5 available)" for its number.
 *
 * @param {{lines: object[], unpriced: string[]}} table  from gbShopTable
 * @param {string} id
 * @param {string} name
 * @param {object[]} catalog
 * @param {object[]} world
 * @returns {object}
 */
function gbShopFindings(table, id, name, catalog, world = []) {
  const lines = (table?.lines ?? []).map(l => ({
    rawName: l.rawName, asWritten: l.asWritten, qty: l.qty, priceOverrideGp: l.priceGp, note: l.note
  }));
  const resolved = gbParenMatches(
    gbPlusMatches(gbWorldExact(gbResolveLines(lines, catalog), world), catalog, world), catalog, world);
  const invented = [...resolved.unmatched, ...resolved.fuzzy.map(f => f.line)].map(l => ({
    // As the book writes it, capitalised only when the table wrote it all in
    // lower case ("toy raider" beside "Bracers of Defense").
    name: /[A-Z]/.test(l.asWritten ?? "") ? l.asWritten : gbItemNameFrom(l.asWritten ?? l.rawName), asWritten: l.rawName,
    qty: Math.max(1, Number(l.qty) || 1), unitGp: l.priceOverrideGp ?? null, note: l.note ?? ""
  }));
  return {
    id,
    name,
    text: (table?.lines ?? []).filter(l => l.note).map(l => `${l.asWritten}: ${l.note}`).join("; "),
    matched: resolved.matched,
    fuzzy: resolved.fuzzy,
    unmatched: resolved.unmatched,
    invented,
    gems: [],
    rolls: [],
    coins: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
    coinGp: 0,
    leftOut: table?.unpriced ?? [],
    certain: resolved.matched.length,
    questionable: resolved.fuzzy.length,
    anything: true
  };
}

/** A rendered table's cells as text, header row first. */
function gbTableCells(table) {
  return [...(table?.rows ?? [])].map(tr => [...tr.cells].map(td => td.textContent ?? ""));
}

/**
 * "Make shop" above every table on a page that reads as a shop. The same
 * rules as "Make pile": GM only, never into a page being edited, once per
 * render however many hooks fire.
 *
 * @param {DocumentSheet} sheet
 * @param {HTMLElement|jQuery} element
 */
function gbShopButtons(sheet, element) {
  if (!game.user?.isGM) return;

  const page = sheet?.document;
  if (page?.documentName !== "JournalEntryPage" || page.type !== "text") return;

  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!(root instanceof HTMLElement)) return;
  if (root.querySelector('[contenteditable="true"], .ProseMirror')) return;
  if (root.querySelector(".gb-shop-make")) return;

  const headings = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  const label = game.i18n.localize("GRAND-BAZAAR.BookShop.Make");
  const hint = game.i18n.localize("GRAND-BAZAAR.BookShop.MakeHint");

  [...root.querySelectorAll("table")].forEach((table, index) => {
    const rows = gbTableCells(table);
    if (!gbShopTable(rows)) return;
    // The nearest heading above the table, without our own buttons' words.
    const heading = headings.filter(h => h.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
    const headingText = [...(heading?.childNodes ?? [])]
      .filter(n => !n.classList?.contains("gb-jl-make")).map(n => n.textContent).join("");
    const name = gbShopName(headingText, page.name);

    table.insertAdjacentHTML("beforebegin",
      `<p class="grand-bazaar-report gb-shop-bar" contenteditable="false">` +
      `<a class="grand-bazaar-report gb-jl-make gb-shop-make" data-tooltip="${hint}"><i class="fas fa-store"></i> ${label}</a></p>`);
    table.previousElementSibling.querySelector(".gb-shop-make")?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      new GBBookShop({ page, rows, tableIndex: index, name }).render(true);
    });
  });
}

/**
 * A merchant made from a shop table: every row, at the book's price, matched
 * the way treasure is, reviewed before anything is written.
 */
class GBBookShop extends GBJLHbs(GBJLAppV2) {
  static DEFAULT_OPTIONS = {
    tag: "div",
    window: { title: "GRAND-BAZAAR.BookShop.Window", icon: "fas fa-store", resizable: true },
    position: { width: 560, height: 620 },
    classes: ["grand-bazaar", "gb-dialog", "gb-book-shop"],
    actions: { build: GBBookShop.#onBuild }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/book-shop.hbs" } };

  constructor(options = {}) {
    super(options);
    this.page = options.page ?? null;
    this.table = gbShopTable(options.rows ?? []);
    this.tableIndex = options.tableIndex ?? 0;
    this.name = options.name ?? "";
    // Its own kind of seed: a book shop is never a journal pile, so the pile
    // finder, the ledger and the "already built" check never count it.
    this.seed = `bookshop:${this.page?.id ?? ""}:${this.tableIndex}`;
    this.choices = {};
    this.finding = null;
  }

  async _prepareContext() {
    if (!this.finding) {
      const { entries: catalog } = await gbBuildCatalog({ includeSpells: false, settingPack: gbActivePack() });
      this.finding = gbShopFindings(this.table, `${this.page?.id}:t${this.tableIndex}`, this.name, catalog, gbWorldLootCatalog());
    }
    const f = this.finding;
    const already = game.actors.filter(a => gbShopData(a)?.seed === this.seed).length;
    return {
      name: this.name,
      intro: gbCount("BookShop.Intro", this.table?.lines?.length ?? 0),
      already: already ? gbCount("BookShop.Already", already) : "",
      matched: f.matched.map(m => gbLootLabel(m.line.enhance ? gbUpgradedName(m.entry.name, m.line.enhance) : m.entry.name,
        m.line.qty, m.line.priceOverrideGp)),
      fuzzy: f.fuzzy.map((fz, index) => ({
        key: `${f.id}:${index}`,
        asWritten: fz.line.asWritten ?? fz.line.rawName,
        candidates: (fz.candidates ?? []).slice(0, 5).map(c => ({
          uuid: c.entry?.uuid ?? c.uuid,
          name: c.entry?.name ?? c.name,
          chosen: this.choices[`${f.id}:${index}`] === (c.entry?.uuid ?? c.uuid)
        }))
      })),
      invented: f.invented.map(i => gbLootLabel(i.name, i.qty, i.unitGp)),
      unpriced: f.leftOut
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const select of this.element.querySelectorAll("[data-gb-choice]")) {
      select.addEventListener("change", (event) => { this.choices[event.target.dataset.gbChoice] = event.target.value; });
    }
    this.element.querySelector("input[name=gb-bs-name]")?.addEventListener("change", (event) => {
      this.name = event.target.value.trim() || this.name;
    });
  }

  /** Each table row as the name its item was made under, with how it restocks. */
  #madeNames() {
    const f = this.finding;
    const lineOf = new Map((this.table?.lines ?? []).map(l => [l.rawName, l]));
    const row = (name, rawName) => ({ name, want: lineOf.get(rawName)?.qty ?? 1, replenish: lineOf.get(rawName)?.replenish ?? null });
    const out = f.matched.map(m => row(m.line.enhance ? gbUpgradedName(m.entry.name, m.line.enhance) : m.entry.name, m.line.rawName));
    const chosen = new Set();
    f.fuzzy.forEach((z, i) => {
      const uuid = this.choices[`${f.id}:${i}`];
      const pick = uuid ? (z.candidates ?? []).find(c => (c.entry?.uuid ?? c.uuid) === uuid) : null;
      if (!pick) return;
      chosen.add(z.line.rawName);
      out.push(row(pick.entry?.name ?? pick.name, z.line.rawName));
    });
    for (const i of f.invented) if (!chosen.has(i.asWritten)) out.push(row(i.name, i.asWritten));
    return out;
  }

  static async #onBuild() {
    const page = this.page;
    const entry = page?.parent ?? null;
    const folder = await gbChapterFolder(entry);
    const esc = foundry.utils.escapeHTML;
    const notes = (this.table?.lines ?? []).filter(l => l.note)
      .map(l => `<li><strong>${esc(l.asWritten)}</strong>: ${esc(l.note)}</li>`).join("");
    const description = `<p>${gbT("BookShop.Description", { page: esc(page?.name ?? "") })}</p>` + (notes ? `<ul>${notes}</ul>` : "");

    const actor = await gbPileFromPage({ ...this.finding, name: this.name, entryId: entry?.id }, this.choices, folder,
      { kind: "merchant", seed: this.seed, description });
    if (!actor) return;

    // A book shop restocks by the book, so a sold-out row stays on the shelf
    // at nothing, and every item remembers which row it is and how it comes
    // back. Tied by the name each row was made under.
    await actor.update({
      "flags.item-piles.data.keepZeroQuantity": true,
      [`flags.${GB_ID}.shop.book`]: { page: page?.uuid ?? null, table: this.tableIndex }
    });
    const rows = this.#madeNames();
    const updates = [];
    for (const item of actor.items) {
      const row = rows.find(r => !r.used && r.name.toLowerCase() === item.name.toLowerCase());
      if (!row) continue;
      row.used = true;
      updates.push({ _id: item.id, [`flags.${GB_ID}.bookRow`]: { want: row.want, replenish: row.replenish } });
    }
    if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);

    await ChatMessage.create({
      whisper: ChatMessage.getWhisperRecipients("GM"),
      content: `<div class="grand-bazaar-report">${gbT("BookShop.Made", { name: `@UUID[${actor.uuid}]{${actor.name}}`, page: esc(page?.name ?? "") })}</div>`
    });
    await this.close();
    gbShowMadePiles([actor], folder);
    // Placed like any shop the module makes: visible, where the GM clicks.
    try {
      await gbPlaceToken(actor);
    } catch (err) {
      console.error(`Angel's Emporium | could not place ${actor.name}:`, err);
    }
  }
}

/** The journal a context-menu target refers to. */
function gbJournalFromContext(target) {
  const el = target?.[0] ?? target;
  const id = el?.dataset?.entryId ?? el?.dataset?.documentId
    ?? el?.closest?.("[data-entry-id]")?.dataset?.entryId
    ?? el?.closest?.("[data-document-id]")?.dataset?.documentId;
  return id ? game.journal.get(id) ?? null : null;
}

/**
 * A "Make pile" button beside each treasure heading, on the page as it is read.
 *
 * Not a header control, and the reason is measured rather than a preference:
 * header controls land in the window's toggle-controls menu, which is where
 * "What can be taken" sat looking broken, and Monk's Enhanced Journal only
 * draws visible header buttons for a page, never for a journal entry. The page
 * itself is the one place both viewers show.
 *
 * Added to the rendered page only, never to its stored text, and never while
 * the page is being edited, so it cannot end up saved into a journal. GM only:
 * a handout shown to players must not carry it.
 *
 * @param {object} sheet    the page sheet being rendered
 * @param {HTMLElement|object} element  its element, or a jQuery wrapping it
 */
function gbTreasureButtons(sheet, element) {
  if (!game.user?.isGM) return;

  const page = sheet?.document;
  if (page?.documentName !== "JournalEntryPage" || page.type !== "text") return;

  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!(root instanceof HTMLElement)) return;
  if (root.querySelector('[contenteditable="true"], .ProseMirror')) return;
  // Some viewers fire more than one render hook for one page.
  if (root.querySelector(".gb-jl-make")) return;

  // The first thing that opens a block, a Treasure heading or a paragraph
  // labelled "Treasure.", and the page's content is its parent.
  const opener = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6, p")]
    .find(el => /^H\d$/.test(el.tagName) ? gbIsTreasureCue(el.textContent) : gbTreasureLead(el.textContent) !== null);
  if (!opener) return;
  // The page's own content, not the sheet around it, flattened the way the
  // stored page is, so both find the same blocks in the same order.
  const content = root.querySelector(".journal-page-content") ?? opener.closest(".journal-page-content, .editor-content, section") ?? opener.parentElement;
  const children = gbTreasureFlatten(content);
  const plan = gbTreasureButtonPlan(gbTreasureChildren(children), gbTreasureBlocks(page).length, page.name);
  const label = game.i18n.localize("GRAND-BAZAAR.JournalLoot.MakeOne");
  const hint = game.i18n.localize("GRAND-BAZAAR.JournalLoot.MakeOneHint");
  // Which of this page's blocks already have a pile: read off the actors only,
  // which is cheap. Where they are placed is worked out on the click.
  const built = gbBuiltPiles(gbWorldJournalPiles(), plan.filter(p => p.block !== null).map(p => `${page.id}:${p.block}`));
  const findLabel = game.i18n.localize("GRAND-BAZAAR.JournalLoot.FindOne");
  const findHint = game.i18n.localize("GRAND-BAZAAR.JournalLoot.FindOneHint");

  for (const { at, block } of plan) {
    const heading = children[at];
    if (!heading) continue;
    heading.insertAdjacentHTML("beforeend",
      `<a class="grand-bazaar-report gb-jl-make" contenteditable="false" data-tooltip="${hint}">` +
      `<i class="fas fa-box-open"></i> ${label}</a>`);
    heading.lastElementChild.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const entry = page.parent;
      if (!entry) return;
      new GBJournalLoot({ entry, only: block === null ? null : `${page.id}:${block}` }).render(true);
    });

    if (block === null || !built[`${page.id}:${block}`]) continue;
    heading.insertAdjacentHTML("beforeend",
      `<a class="grand-bazaar-report gb-jl-make gb-jl-find" contenteditable="false" data-tooltip="${findHint}">` +
      `<i class="fas fa-location-crosshairs"></i> ${findLabel}</a>`);
    heading.lastElementChild.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      gbFindPiles({ seed: gbJournalPileSeed(`${page.id}:${block}`) });
    });
  }
}

function gbRegisterJournalLootHooks() {
  // Both names, because v13 renamed the hook and a module that works on only
  // one side of that is a module that works for half the tables.
  // Foundry's own page sheet, and the two names Monk's Enhanced Journal fires
  // for a page it draws. gbTreasureButtons ignores a page it has already done.
  for (const hook of ["renderJournalEntryPageTextSheet", "renderJournalTextPageSheet", "renderJournalPageSheet"]) {
    Hooks.on(hook, gbTreasureButtons);
    Hooks.on(hook, gbShopButtons);
  }

  // A whole chapter folder at once. v13 fires one hook for every directory's
  // folders, so it checks the folder is a journal folder.
  Hooks.on("getFolderContextOptions", (_directory, options) => {
    if (!game.user?.isGM) return;
    const label = game.i18n.localize("GRAND-BAZAAR.JournalLoot.MenuFolder");
    if (options.some(o => o.name === label)) return;
    const folderOf = (target) => {
      const el = target?.[0] ?? target;
      const uuid = el?.closest?.(".directory-item")?.dataset?.uuid;
      return uuid ? fromUuidSync(uuid) : null;
    };
    options.push({
      name: label,
      icon: '<i class="fas fa-box-open"></i>',
      condition: (target) => folderOf(target)?.type === "JournalEntry",
      callback: (target) => {
        const folder = folderOf(target);
        if (folder?.type === "JournalEntry") new GBJournalLoot({ folder }).render(true);
      }
    });
    options.push({
      name: game.i18n.localize("GRAND-BAZAAR.JournalLoot.FindMenu"),
      icon: '<i class="fas fa-location-crosshairs"></i>',
      condition: (target) => folderOf(target)?.type === "JournalEntry",
      callback: (target) => {
        const folder = folderOf(target);
        if (folder?.type === "JournalEntry") new GBPileFinder({ entryIds: gbFolderJournals(folder).map(e => e.id) }).render(true);
      }
    });
  });

  for (const hook of ["getJournalEntryContextOptions", "getJournalDirectoryEntryContext"]) {
    Hooks.on(hook, (_directory, options) => {
      if (!game.user?.isGM) return;
      const label = game.i18n.localize("GRAND-BAZAAR.JournalLoot.Menu");
      if (options.some(o => o.name === label)) return;

      options.push({
        name: label,
        icon: '<i class="fas fa-box-open"></i>',
        condition: (target) => !!gbJournalFromContext(target),
        callback: (target) => {
          const entry = gbJournalFromContext(target);
          if (entry) new GBJournalLoot({ entry }).render(true);
        }
      });
      // Every pile already built from this journal, and where each one is.
      options.push({
        name: game.i18n.localize("GRAND-BAZAAR.JournalLoot.FindMenu"),
        icon: '<i class="fas fa-location-crosshairs"></i>',
        condition: (target) => !!gbJournalFromContext(target),
        callback: (target) => {
          const entry = gbJournalFromContext(target);
          if (entry) new GBPileFinder({ entryIds: [entry.id] }).render(true);
        }
      });
    });
  }
}

Object.assign(globalThis, {
  GB_TREASURE_UNITS, GB_TREASURE_WRAPPERS, GBJournalLoot, GB_TREASURE_CUES, GB_WORLD_LOOT_TYPES,
  GB_CHAPTER_FOLDER, GBBookShop, GB_LEDGER_RARITIES, GBTreasureLedger, GBPileFinder
});

(globalThis.GB_RAN ??= new Set()).add("scripts/journal-loot.js");
