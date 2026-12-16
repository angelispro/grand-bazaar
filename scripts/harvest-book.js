/**
 * grand-bazaar | harvest-book.js
 *
 * A harvest book: one journal page per creature, saying what it is made of,
 * the parts it yields, what it carries and what its parts make. Written here
 * from an entry, and read back here from the page's own tables, so the next
 * harvest uses whatever a GM edited in Foundry's editor.
 *
 * An entry:
 *   { creature, what, material, actor,
 *     parts:   [{ name, countsAs, qty, dc, priceGp, lore, reagent }],
 *     carries: [{ name, qty, chance, worthGp, lore }],
 *     recipes: [{ makes, part, count, tool, rarity, worthGp, lore }] }
 * A part counting as a rare part (GB_HARVEST_RARE_PARTS) is the creature's rare
 * part, renamed.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How long a reagent's name may be: any spell component a GM's book names (1.0.0). */
const GB_REAGENT_MAX = 40;

/** The rarities a recipe row may name, as the page writes them. */
const GB_BOOK_RARITIES = Object.freeze(["mundane", "common", "uncommon", "rare", "very rare", "legendary"]);

/**
 * Each dnd5e tool by the name a person reads (dnd5e's own labels), so a page
 * says "Woodcarver's Tools" where the system stores "woodcarver". A page is
 * read back by either.
 */
const GB_DND5E_TOOL_NAMES = Object.freeze({
  alchemist: "Alchemist's Supplies", bagpipes: "Bagpipes", brewer: "Brewer's Supplies", calligrapher: "Calligrapher's Supplies",
  card: "Playing Card Set", carpenter: "Carpenter's Tools", cartographer: "Cartographer's Tools", chess: "Dragonchess Set",
  cobbler: "Cobbler's Tools", cook: "Cook's Utensils", dice: "Dice Set", disg: "Disguise Kit", drum: "Drum", dulcimer: "Dulcimer",
  flute: "Flute", forg: "Forgery Kit", glassblower: "Glassblower's Tools", herb: "Herbalism Kit", horn: "Horn",
  jeweler: "Jeweler's Tools", leatherworker: "Leatherworker's Tools", lute: "Lute", lyre: "Lyre", mason: "Mason's Tools",
  navg: "Navigator's Tools", painter: "Painter's Supplies", panflute: "Pan Flute", pois: "Poisoner's Kit", potter: "Potter's Tools",
  shawm: "Shawm", smith: "Smith's Tools", thief: "Thieves' Tools", tinker: "Tinker's Tools", viol: "Viol", weaver: "Weaver's Tools",
  woodcarver: "Woodcarver's Tools"
});

/** A tool's name; a tool it does not know, as written. */
function gbBookToolName(id) {
  return GB_DND5E_TOOL_NAMES[String(id ?? "")] ?? String(id ?? "");
}

/** A tool as a page names it, by its id or its name, whatever the case or apostrophe; "" when it is neither. */
function gbBookToolId(text, ids = Object.keys(GB_DND5E_TOOL_NAMES)) {
  const said = String(text ?? "").trim().replace(/[\u2018\u2019]/g, "'").toLowerCase();
  const known = new Set(ids);
  if (known.has(said)) return said;
  const named = Object.entries(GB_DND5E_TOOL_NAMES).find(([, name]) => name.toLowerCase() === said)?.[0];
  return named && known.has(named) ? named : "";
}

/** A rarity as a person says it; the dnd5e keys and the page's own words alike. */
const GB_BOOK_RARITY_WORDS = Object.freeze({ mundane: "Mundane", common: "Common", uncommon: "Uncommon", rare: "Rare",
  "very rare": "Very rare", veryRare: "Very rare", legendary: "Legendary", artifact: "Artifact" });

/** Coins as a table says them: 4,000 gp, 2 sp, 1 cp. */
function gbBookCoins(n) {
  const v = Number(n) || 0;
  if (v >= 1) return `${(Math.round(v * 100) / 100).toLocaleString("en-US")} gp`;
  if (v >= 0.1 && Number.isInteger(Math.round(v * 1000) / 100)) return `${Math.round(v * 10)} sp`;
  if (v >= 0.01) return `${Math.round(v * 100)} cp`;
  return v > 0 ? "under 1 cp" : "";
}

/** A number as a page writes it: whole, or with the decimals it has. */
function gbBookNumber(n) {
  return String(Math.round((Number(n) || 0) * 1000) / 1000);
}

/** One cell: its value, and a line of lore under it when there is one. */
function gbBookCell(value, lore = "") {
  const notes = [].concat(lore ?? []).filter(Boolean);
  return `<td><p>${gbEscapeHtml(value)}</p>${notes.map(n => `<p><em>${gbEscapeHtml(n)}</em></p>`).join("")}</td>`;
}

function gbBookTable(headers, rows, cls = "") {
  return gbBookTableRows(headers, rows.map(cells => `<tr>${cells.join("")}</tr>`), cls);
}

/**
 * A table whose rows are written already, so a row may carry a class of its
 * own; `cls` names a table drawn among others like it, whose columns the
 * stylesheet holds in line (gb-saga-recipes, gb-saga-yields).
 */
function gbBookTableRows(headers, trs, cls = "") {
  return `<table${cls ? ` class="${cls}"` : ""}><thead><tr>${headers.map(h => `<th>${gbEscapeHtml(h)}</th>`).join("")}</tr></thead>`
    + `<tbody>${trs.join("")}</tbody></table>`;
}

/** "bludgeoning, force or thunder". */
function gbBookOr(words) {
  return gbListWords(words, "disjunction");
}

/** What the killing blow does to this material, in words; empty when nothing. */
function gbBookCauseText(material) {
  const part = GB_BODY_MATERIALS[material]?.part;
  if (!part) return "";
  const effects = { halve: "half as many", none: "nothing left to take", frozen: "keeps twice as long", damaged: "worth half and good for nothing" };
  return GB_KILLED_BY.filter(r => r.parts.includes(part))
    .map(r => `Killed by ${gbBookOr(r.types)}: ${r.word}, ${effects[r.effect]}.`).join(" ");
}

/**
 * A creature's page, from its entry.
 *
 * @param {object} entry
 * @param {string} [actorUuid]  its actor in this world, for a link to its statblock
 * @returns {string} HTML
 */
function gbHarvestBookPageHtml(entry, actorUuid = "") {
  const cause = gbBookCauseText(entry?.material);
  const parts = gbBookTable(["Part", "Counts as", "Qty", "DC", "Price"], (entry?.parts ?? []).map(p => [
    gbBookCell(p.name, p.lore), gbBookCell(p.reagent ? `${p.countsAs} (${p.reagent})` : p.countsAs),
    gbBookCell(p.qty), gbBookCell(p.dc), gbBookCell(`${gbBookNumber(p.priceGp)} gp`)]));
  const carries = (entry?.carries ?? []).map(c => [gbBookCell(c.name, c.lore), gbBookCell(c.qty),
    gbBookCell(`${c.chance}%`), gbBookCell(`${gbBookNumber(c.worthGp)} gp`)]);
  const recipes = (entry?.recipes ?? []).map(r => [gbBookCell(r.makes, r.lore), gbBookCell(`${r.count} ${r.part}`),
    gbBookCell(gbBookToolName(r.tool)), gbBookCell(GB_BOOK_RARITY_WORDS[r.rarity] ?? r.rarity), gbBookCell(`${gbBookNumber(r.worthGp)} gp`)]);
  return [
    `<p class="gb-saga-what">${gbEscapeHtml(entry?.what)}</p>`,
    actorUuid ? `<p>@UUID[${actorUuid}]{${gbEscapeHtml(entry?.actor || entry?.creature)}}</p>` : "",
    "<h3>What its body gives</h3>", parts,
    cause ? `<p class="gb-saga-cause">${gbEscapeHtml(cause)}</p>` : "",
    carries.length ? `<h3>What it may carry</h3>${gbBookTable(["Item", "Qty", "Chance", "Worth"], carries)}` : "",
    recipes.length ? `<h3>Its own recipes</h3>${gbBookTable(["Makes", "From", "Tool", "Rarity", "Worth"], recipes)}` : ""
  ].filter(Boolean).join("");
}

/** A fragment's text, one line per paragraph, entities read. */
function gbBookLines(html) {
  return String(html ?? "")
    .replace(/<\/p>|<br\s*\/?>|<\/h\d>|<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&")
    .split("\n").map(s => s.replace(/ /g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
}

/**
 * A table's rows as cells, each cell its lines. A link a GM dropped into a
 * cell (@UUID[...]{Boots of Striding}) reads as its label, as Foundry draws
 * it for a player, so the stored page and the drawn one name it alike.
 */
function gbBookRows(table) {
  return String(table).split(/<tr[\s>]/i).slice(1)
    .map(chunk => [...chunk.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map(m => gbBookLines(m[1].replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1"))))
    .filter(cells => cells.length);
}

const gbBookWhole = (s) => (/^\d+$/.test(String(s ?? "").trim()) ? Number(s) : null);
const gbBookGp = (s) => {
  const m = String(s ?? "").trim().match(/^(\d+(?:\.\d+)?)\s*(?:gp)?$/i);
  return m ? Number(m[1]) : null;
};

/**
 * A creature's page, read: its entry, and every row it could not read with
 * why. A row that cannot be read is left out; the rest of the page stands.
 *
 * @param {string} html
 * @param {string} pageName  the creature
 * @param {{materials: object, parts: Iterable<string>, tools: Iterable<string>}} known
 * @returns {{entry: object, problems: Array<{row: string, reason: string}>}}
 */
function gbParseHarvestBookPage(html, pageName, known) {
  const parts = new Set(known?.parts ?? []);
  const tools = new Set(known?.tools ?? []);
  const problems = [];
  const entry = { creature: String(pageName ?? "").trim(), what: "", material: "", actor: "", parts: [], carries: [], recipes: [] };
  const text = String(html ?? "");

  // What it is: the first paragraph before any heading or table that is not
  // the statblock link. The link names its actor.
  const head = text.split(/<h\d|<table|<div/i)[0];
  entry.what = gbBookLines(head).find(line => !line.startsWith("@UUID")) ?? "";
  const link = text.match(/@UUID\[[^\]]+\]\{([^}]*)\}/);
  entry.actor = link ? gbBookLines(link[1])[0] ?? "" : "";
  const made = entry.what.match(/made of ([a-z ]+?)[.,]/i);
  if (made) {
    const word = made[1].trim().toLowerCase();
    const key = Object.entries(known?.materials ?? {}).find(([, m]) => m.label === word)?.[0];
    if (key) entry.material = key;
    else problems.push({ row: entry.what, reason: "made of must name a known material" });
  }

  for (const [table] of text.matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const rows = gbBookRows(table);
    const headerAt = rows.findIndex(cells => cells.some(c => /^(counts as|chance|makes)$/i.test(c[0] ?? "")));
    if (headerAt < 0) continue;
    const header = rows[headerAt].map(c => String(c[0] ?? "").toLowerCase());
    const kind = header.includes("counts as") ? "parts" : header.includes("chance") ? "carries" : "recipes";
    for (const cells of rows.slice(headerAt + 1)) {
      const value = (i) => cells[i]?.[0] ?? "";
      const lore = cells[0]?.slice(1).join(" ") ?? "";
      const fail = (reason) => problems.push({ row: cells.map(c => c[0] ?? "").join(" | "), reason });
      if (!value(0)) continue;
      if (kind === "parts") {
        const as = value(1).match(/^(.*?)\s*\(([^)]+)\)$/);
        const countsAs = (as ? as[1] : value(1)).trim();
        const reagent = as ? as[2].trim() : "";
        const qty = gbBookWhole(value(2));
        const dc = gbBookWhole(value(3));
        const priceGp = gbBookGp(value(4));
        if (!parts.has(countsAs)) fail("counts as must be a known part");
        else if (reagent.length > GB_REAGENT_MAX) fail("reagent must be a short name");
        else if (!(qty >= 1)) fail("qty must be a whole number");
        else if (dc === null) fail("dc must be a whole number");
        else if (priceGp === null) fail("price must be a number of gp");
        else entry.parts.push({ name: value(0), countsAs, qty, dc, priceGp, lore, reagent });
      } else if (kind === "carries") {
        const qty = gbBookWhole(value(1));
        const chance = gbBookWhole(value(2).replace(/%$/, "").trim());
        const worthGp = gbBookGp(value(3));
        if (!(qty >= 1)) fail("qty must be a whole number");
        else if (!(chance >= 1 && chance <= 100)) fail("chance must be a whole number from 1 to 100");
        else if (worthGp === null) fail("worth must be a number of gp");
        else entry.carries.push({ name: value(0), qty, chance, worthGp, lore });
      } else {
        const from = value(1).match(/^(\d+)\s+(.+)$/);
        const rarity = value(3).toLowerCase();
        const worthGp = gbBookGp(value(4));
        const tool = gbBookToolId(value(2), [...tools]);
        if (!from) fail("from must be a count and a part");
        else if (!tool) fail("tool must be a dnd5e tool");
        else if (!GB_BOOK_RARITIES.includes(rarity)) fail("rarity must be mundane, common, uncommon, rare, very rare or legendary");
        else if (worthGp === null) fail("worth must be a number of gp");
        else entry.recipes.push({ makes: value(0), part: from[2].trim(), count: Number(from[1]), tool, rarity, worthGp, lore });
      }
    }
  }
  // A recipe's part is one of this page's, by its name or what it counts as;
  // read last, so a recipes table above the parts table still checks.
  const names = new Set(entry.parts.flatMap(p => [p.name, p.countsAs]).map(n => n.toLowerCase()));
  entry.recipes = entry.recipes.filter(r => {
    if (names.has(r.part.toLowerCase())) return true;
    problems.push({ row: `${r.makes} | ${r.count} ${r.part}`, reason: "from must name one of this page's parts" });
    return false;
  });
  return { entry, problems };
}

/**
 * A page's fingerprint, blind to spacing: whether a GM has edited the page
 * since the module placed it.
 *
 * @param {string} html
 * @returns {string} eight hex digits (FNV-1a)
 */
function gbHarvestBookHash(html) {
  const text = String(html ?? "").replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** A creature's name as a book matches it: case, spacing, a copy's number and "Ghast, Aquatic" aside. */
function gbBookName(name) {
  let n = String(name ?? "").toLowerCase().replace(/\s+/g, " ").trim()
    .replace(/\s*\((?:\d+|copy)\)$/, "").replace(/\s+\d+$/, "").trim();
  const comma = n.match(/^([^,]+),\s*(.+)$/);
  if (comma) n = `${comma[2]} ${comma[1]}`;
  return n;
}

/**
 * The book entry for a creature: by its own name, then by the compendium
 * creature it was made from.
 *
 * @param {object[]} entries
 * @param {{name: string, sourceName?: string}} facts
 * @returns {object|null}
 */
function gbFindBookEntry(entries, facts) {
  const list = entries ?? [];
  const own = gbBookName(facts?.name);
  const source = gbBookName(facts?.sourceName);
  return (own && list.find(e => gbBookName(e?.creature) === own))
    || (source && list.find(e => gbBookName(e?.creature) === source))
    || null;
}

/**
 * A creature's parts by its book entry: the page's parts in place of the
 * computed ones, as written (the parts-per-body slider does not scale a page
 * any more than it scales a GM's line); a page's rare row takes the computed
 * rare part of its kind (its record of the creature), renamed and re-lored;
 * and any trophy. The page rules (the owner's ruling, 2026-10-03): a rare
 * part the page does not list is never added by the module's rules. A page's
 * part counting as a venom sac or a breath gland keeps what makes it usable.
 *
 * @param {object} creature  as gbCreatureFacts gives it
 * @param {object} entry
 * @param {object} config  as gbHarvestYield's
 * @returns {object[]} harvest rows, the killing blow applied
 */
function gbBookYield(creature, entry, config) {
  const computed = gbHarvestYield({ ...creature, killedBy: "" }, config);
  const rare = computed.filter(p => p.rare && !p.trophy);
  const usable = computed.filter(p => p.use);
  const signature = gbCreatureSignature({ type: creature?.type, di: creature?.di, dr: creature?.dr, ci: creature?.ci }, config);
  const book = { book: true, bookCreature: String(entry?.creature ?? "") };
  const renamed = new Set();
  const rows = [];
  const featureParts = new Set(GB_HARVEST_FEATURES.map(f => f.part));
  for (const r of entry?.parts ?? []) {
    const own = { name: r.name, qty: r.qty, dc: r.dc, priceGp: r.priceGp, lore: r.lore ?? "", reagent: r.reagent ?? "", ...book };
    // The GM's settings stand for a book's parts as for the module's own.
    if (GB_HARVEST_RARE_PARTS.has(r.countsAs) && config?.rareParts !== true) continue;
    if (featureParts.has(r.countsAs) && config?.featureParts !== true) continue;
    // A part from a feature is one per creature, as the module's own is.
    if (featureParts.has(r.countsAs)) {
      rows.push({ part: r.countsAs, single: true, feature: true, signature, use: null, ...own });
      continue;
    }
    if (GB_HARVEST_RARE_PARTS.has(r.countsAs)) {
      const twin = rare.find(p => p.part === r.countsAs && !renamed.has(p));
      if (twin) renamed.add(twin);
      rows.push(twin ? { ...twin, ...own } : { part: r.countsAs, single: true, signature, use: null, ...own });
      continue;
    }
    const used = usable.find(p => p.part === r.countsAs);
    rows.push({ part: r.countsAs, single: !!used?.single, signature, use: used?.use ?? null, ...own });
  }
  return gbApplyCause([...rows, ...computed.filter(p => p.trophy)], creature?.killedBy);
}

/**
 * What one body carries, by its book entry: each row rolled once for this
 * body (seeded by it, so every window and every client sees the same) and
 * kept when the roll is within its chance.
 *
 * @param {object[]} carries
 * @param {string} seedKey  the body's uuid
 * @returns {object[]} carried rows, `book:<name>` ids
 */
function gbBookLoot(carries, seedKey) {
  return (carries ?? [])
    .filter(c => gbMakeRng(`${seedKey}|${c.name}`).int(1, 100) <= (Number(c.chance) || 0))
    .map(c => ({ id: `book:${c.name}`, name: c.name, qty: c.qty, worthGp: c.worthGp, lore: c.lore ?? "", book: true,
      system: { quantity: c.qty, price: { value: c.worthGp, denomination: "gp" } } }));
}

/** A name as an id: lower case, words joined by hyphens. */
const gbBookSlug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * The books' signature recipes, as Workbench rows: each makes its real item,
 * from its page's part (by name or by what it counts as), held to its
 * creature; a magic item graded by the GM's crafting ladder, as the feature
 * recipes are.
 *
 * @param {object[]} entries
 * @param {object|null} rules  as gbCraftRules gives them
 * @returns {object[]}
 */
function gbBookRecipes(entries, rules) {
  const out = [];
  for (const entry of entries ?? []) {
    for (const r of entry?.recipes ?? []) {
      const part = (entry.parts ?? []).find(p => p.name.toLowerCase() === String(r.part).toLowerCase())?.countsAs ?? r.part;
      const mundane = r.rarity === "mundane";
      const rarity = mundane ? "" : (r.rarity === "very rare" ? "veryRare" : r.rarity);
      out.push({ id: `book-${gbBookSlug(entry.creature)}-${gbBookSlug(r.makes)}`, parts: [part], count: Number(r.count) || 1,
        output: "magic", name: r.makes, pack: mundane ? "mundane" : "magic", rarity, worthGp: Number(r.worthGp) || 0,
        tools: r.tool, creature: entry.creature, book: true, dcOffset: 0, daysOffset: 0,
        ...(rarity ? gbFinderGrade(rarity, rules) : {}) });
    }
  }
  return out;
}

/** The shape of the page the module writes; raised when it changes, so placed pages are refreshed. */
const GB_BOOK_LAYOUT = 2;

/**
 * A page's fingerprint by its visible text, not how its HTML is spelled: an
 * editor save that changes nothing leaves it the same, and a GM's own words
 * anywhere on the page (a note, a heading, the cause line) change it.
 *
 * @param {string} html
 * @returns {string}
 */
function gbBookTextHash(html) {
  return gbHarvestBookHash(gbBookLines(html).join("").replace(/\s+/g, ""));
}

/**
 * What placing the book would do to the pages already there: make a page the
 * book lacks, refresh one still as it was placed when the book or the page's
 * layout has changed, keep one a GM has edited since, leave a page the book no
 * longer has, and put every page in A to Z order.
 *
 * @param {Array<{name: string, html: string, placedHash: string, layout?: number}>} existing
 * @param {Array<{name: string, html: string}>} wanted
 * @returns {{make: object[], refresh: object[], keep: object[], leave: object[], sort: Array<[string, number]>}}
 */
function gbPlanHarvestBook(existing, wanted) {
  const have = new Map((existing ?? []).map(e => [String(e.name), e]));
  const want = new Set((wanted ?? []).map(w => String(w.name)));
  const plan = { make: [], refresh: [], keep: [], leave: [], sort: [] };
  plan.sort = [...(wanted ?? [])].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((w, i) => [w.name, (i + 1) * 100]);
  for (const w of wanted ?? []) {
    const e = have.get(String(w.name));
    if (!e) { plan.make.push(w); continue; }
    const now = gbBookTextHash(e.html);
    // As placed, by its visible text; a page placed by v0.91.0 kept the
    // fingerprint of its HTML, and is still the module's own.
    const own = e.placedHash === now || e.placedHash === gbHarvestBookHash(e.html);
    if (!own) plan.keep.push(w);
    else if (now !== gbBookTextHash(w.html) || e.layout !== GB_BOOK_LAYOUT) plan.refresh.push(w);
  }
  for (const e of existing ?? []) if (!want.has(String(e.name))) plan.leave.push(e);
  return plan;
}

/**
 * Before 0.141.0 the module placed one hand-written campaign book, and
 * its flag carried no id: a book flagged so is that one, whatever it is called now.
 */
const GB_LEGACY_BOOK_ID = "raiders-harvest";

/**
 * A book file's id (0.141.0): its own, or its name made into a slug. Placing a
 * file updates the book of its id, so a DM's edited export finds its book.
 *
 * @param {{id?: string, book?: string}} data
 * @returns {string}
 */
function gbHarvestBookId(data) {
  const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug(data?.id) || slug(data?.book) || "harvest-book";
}

/** A placed hand-written book's id, from its flag. */
function gbHarvestBookIdOf(flag) {
  return String(flag?.id ?? "") || GB_LEGACY_BOOK_ID;
}

/**
 * The harvest books in the order they are read, so the first page by a name
 * wins: a campaign's own books, then the standard one the module ships, then
 * the generated one (whose pages rule only once a GM edits them). Otherwise
 * as the world lists them.
 *
 * @param {object[]} journals  journals flagged as harvest books
 * @returns {object[]}
 */
function gbOrderHarvestBooks(journals) {
  const rank = (j) => {
    const book = j?.flags?.["grand-bazaar"]?.harvestBook ?? {};
    return book.generated ? 2 : book.standard ? 1 : 0;
  };
  return [...(journals ?? [])].map((j, i) => [j, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([j]) => j);
}

/**
 * A harvest book file, checked by writing every creature's page and reading
 * it back, exactly as the book will be read once placed: what reads is what
 * would be placed, and every row that does not is named with why. A file
 * that is not a book at all says so in `fatal` (a key under GRAND-BAZAAR).
 *
 * @param {object} data  { version?, id?, book, creatures: [...] }
 * @param {{materials: object, parts: Iterable<string>, tools: Iterable<string>}} known
 * @returns {{fatal: string, id: string, book: string, entries: object[], problems: Array<{creature: string, row: string, reason: string}>}}
 */
function gbCheckHarvestBookFile(data, known) {
  const out = { fatal: "", id: "", book: "", entries: [], problems: [] };
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.creatures)) {
    out.fatal = "HarvestFile.NotABook";
    return out;
  }
  if (!data.creatures.length) {
    out.fatal = "HarvestFile.Empty";
    return out;
  }
  out.id = gbHarvestBookId(data);
  out.book = String(data.book ?? "").trim();
  const seen = new Set();
  data.creatures.forEach((entry, i) => {
    const creature = String(entry?.creature ?? "").trim();
    if (!creature) {
      out.problems.push({ creature: `#${i + 1}`, row: "", reason: "a creature needs a name" });
      return;
    }
    if (seen.has(gbBookName(creature))) {
      out.problems.push({ creature, row: "", reason: "the same creature twice: the first stands" });
      return;
    }
    seen.add(gbBookName(creature));
    // A link, so the page names its actor as a placed page does.
    const read = gbParseHarvestBookPage(gbHarvestBookPageHtml(entry, "Actor.check"), creature, known);
    out.problems.push(...read.problems.map(p => ({ creature, ...p })));
    out.entries.push(read.entry);
  });
  return out;
}

/**
 * A placed book as a file (0.141.0): every text page read as the harvest reads
 * it, A to Z, in the format a book file is imported from, so it can be
 * imported back or copied as the start of a campaign's own. A page that does
 * not read whole says so; the rest of it is kept.
 *
 * @param {{book: string, id: string, version: string, pages: Array<{name: string, type?: string, html: string}>}} book
 * @param {object} known
 * @returns {{data: {version: string, id: string, book: string, creatures: object[]}, problems: object[]}}
 */
function gbHarvestBookFileData({ book = "", id = "", version = "", pages = [] } = {}, known) {
  const problems = [];
  const creatures = [];
  for (const page of pages ?? []) {
    if (page?.type && page.type !== "text") continue;
    const read = gbParseHarvestBookPage(page?.html ?? "", page?.name, known);
    if (!read.entry.creature) continue;
    problems.push(...read.problems.map(p => ({ creature: read.entry.creature, ...p })));
    creatures.push(read.entry);
  }
  creatures.sort((a, b) => a.creature.localeCompare(b.creature));
  return { data: { version: String(version), id: String(id), book: String(book), creatures }, problems };
}

/**
 * A part's base price and DC step, as the module would price it on this kind
 * of creature: its own type's row, else the part from an attack or a feature,
 * else its material's, else the middle of every type's price for it.
 *
 * @param {string} type
 * @param {string} part  what it counts as
 * @returns {{gp: number, dc: number, single: boolean}}
 */
function gbBookPartBase(type, part) {
  const own = (GB_HARVEST_BY_TYPE[String(type ?? "").toLowerCase()] ?? []).find(r => r.part === part);
  if (own) return { gp: own.gp, dc: own.dc, single: false };
  const anatomy = GB_HARVEST_ANATOMY.find(r => r.part === part);
  if (anatomy) return { gp: anatomy.gp, dc: anatomy.dc, single: false };
  const gland = [GB_HARVEST_VENOM, GB_HARVEST_BREATH, GB_HARVEST_SILK].find(r => r.part === part);
  if (gland) return { gp: gland.gp, dc: gland.dc, single: !!gland.single };
  const feature = GB_HARVEST_FEATURES.find(r => r.part === part);
  if (feature) return { gp: feature.gp, dc: feature.dc, single: true };
  const material = Object.values(GB_BODY_MATERIALS).find(m => m.part === part);
  if (material) return { gp: material.gp, dc: material.dc, single: false };
  const rows = Object.values(GB_HARVEST_BY_TYPE).flat().filter(r => r.part === part).sort((a, b) => a.gp - b.gp);
  const mid = rows[Math.floor((rows.length - 1) / 2)];
  return mid ? { gp: mid.gp, dc: mid.dc, single: false } : { gp: 10, dc: 0, single: false };
}

/**
 * An authored entry with the module's own numbers: each ordinary part's DC
 * (the creature's harvest DC plus its step), quantity (by size, unless the
 * author counted) and price (its base by challenge); a rare part's DC and
 * price as the module gives that creature's rare part of its kind.
 *
 * @param {object} authored  { creature, statblock: { type, size, cr }, what, material, actor?, parts, carries, recipes }
 * @returns {object} an entry
 */
function gbBuildBookEntry(authored) {
  const { type = "", size = "med", cr = 0 } = authored?.statblock ?? {};
  const creatureDC = gbHarvestDC({ cr, size });
  const worth = gbPartWorth(cr);
  const bulk = Math.max(1, GB_HARVEST_BY_SIZE[size] ?? 1);
  const computed = gbHarvestYield({ name: authored?.creature, type, size, cr }, { rareParts: true });
  const parts = (authored?.parts ?? []).map(p => {
    const lore = String(p.lore ?? "");
    const reagent = String(p.reagent ?? "");
    if (GB_HARVEST_RARE_PARTS.has(p.countsAs)) {
      const twin = computed.find(c => c.rare && c.part === p.countsAs);
      return { name: p.name, countsAs: p.countsAs, qty: 1, dc: twin?.dc ?? creatureDC + 8, priceGp: twin?.priceGp ?? 0, lore, reagent };
    }
    const base = gbBookPartBase(type, p.countsAs);
    // One of a kind (a gland, a feature's part) is one, whatever was written.
    return { name: p.name, countsAs: p.countsAs, qty: base.single ? 1 : (Number(p.qty) || bulk),
      dc: creatureDC + (Number.isFinite(Number(p.dcStep)) && p.dcStep !== undefined ? Number(p.dcStep) : base.dc),
      priceGp: Math.max(1, Math.round(base.gp * worth)), lore, reagent };
  });
  return {
    creature: String(authored?.creature ?? ""), what: String(authored?.what ?? ""), material: String(authored?.material ?? ""),
    actor: String(authored?.actor ?? authored?.creature ?? ""), parts,
    carries: (authored?.carries ?? []).map(c => ({ name: c.name, qty: Number(c.qty) || 1, chance: Number(c.chance) || 0,
      worthGp: Number(c.worthGp) || 0, lore: String(c.lore ?? "") })),
    recipes: (authored?.recipes ?? []).map(r => ({ makes: r.makes, part: r.part, count: Number(r.count) || 1, tool: r.tool,
      rarity: r.rarity, worthGp: Number(r.worthGp) || 0, lore: String(r.lore ?? "") }))
  };
}

/** A creature's size as a person says it. */
const GB_BOOK_SIZE_WORDS = Object.freeze({ tiny: "Tiny", sm: "Small", med: "Medium", lg: "Large", huge: "Huge", grg: "Gargantuan" });

/**
 * A generated page's opening line: what the creature is, how tough, and the
 * book it comes from when its sheet says.
 *
 * @param {{type: string, size: string, cr: number}} facts
 * @param {{book?: string, page?: string|number}} [source]
 * @returns {string}
 */
function gbBookCreatureWhat(facts, source = {}) {
  const line = `${GB_BOOK_SIZE_WORDS[facts?.size] ?? "Medium"} ${facts?.type ?? ""}, challenge ${gbCrText(facts?.cr)}.`;
  const book = String(source?.book ?? "").trim();
  const page = String(source?.page ?? "").trim();
  return book ? `${line} ${book}${page ? `, p. ${page}` : ""}` : line;
}

/**
 * Where a creature comes from, as its sheet says: its book by the system's
 * name for it, or what the sheet writes when it names no book ("SRD 5.1").
 *
 * @param {{book?: string, page?: string|number, custom?: string}|null} source  system.source
 * @param {Record<string, string>} [labels]  CONFIG.DND5E.sourceBooks
 * @returns {{book: string, page: string}}
 */
function gbBookSource(source, labels = {}) {
  const book = String(source?.book ?? "").trim();
  if (book) return { book: String(labels?.[book] ?? book), page: String(source?.page ?? "").trim() };
  return { book: String(source?.custom ?? "").trim(), page: "" };
}

/**
 * A page for a creature with no hand-written one, from what the module's own
 * rules yield for it (gbHarvestOffer's harvest rows): its parts, and nothing
 * it carries or makes of its own; what its parts make is the Workbench's. A
 * trophy is no part a page can hold, so it is left to the harvest, which still
 * offers it.
 *
 * @param {{name: string, type: string, size: string, cr: number}} facts
 * @param {Array<{name: string, part: string, qty: number, dc: number, priceGp: number, trophy?: boolean}>} rows
 * @param {{book?: string, page?: string}} [source]
 * @returns {object} a book entry
 */
function gbGeneratedBookEntry(facts, rows, source = {}) {
  const kinds = new Set(gbHarvestPartNames());
  return {
    creature: String(facts?.name ?? ""), what: gbBookCreatureWhat(facts, source), material: "", actor: String(facts?.name ?? ""),
    parts: (rows ?? []).filter(r => !r?.trophy && kinds.has(r?.part))
      .map(r => ({ name: String(r.name), countsAs: r.part, qty: Number(r.qty) || 1, dc: Number(r.dc) || 0, priceGp: Number(r.priceGp) || 0,
        lore: "", reagent: "" })),
    carries: [], recipes: []
  };
}

/**
 * The owner's rulings for one campaign, wherever a creature stands:
 * gods, the party's companions and a soul with no body never get a page.
 */
const GB_BESTIARY_VETOED = Object.freeze(["Aldyhn, Goddess of Wisdom", "Luta, Goddess of Will", "Mirgal, God of Trickery",
  "Thonir of Valholl", "Vani, God of Battle", "Floki", "Skuld the Valkry", "Misplaced Soul"]);

/**
 * Top-level actor folders that hold no creature to cut: player summons (they
 * vanish at 0 HP), familiars, a weapon's companions, the party, traps,
 * vessels and animation actors. The 2014 bestiary import is not among them:
 * it is what a generated book is for.
 */
const GB_BESTIARY_LEFT_OUT_FOLDERS = Object.freeze(["Cauldron of Plentiful Resources (2014)", "Familiars", "Weapons of Lore", "Party",
  "Traps", "Vessels", "Vehicles", "JB2A DnD5e Actors"]);

/**
 * The creatures a generated book gives a page: every NPC that yields parts,
 * once by name, those with a hand-written page included (gbBestiaryWanted
 * copies theirs). Never a humanoid or a swarm (left off the owner's lists), a
 * thing with no hit points to lose, a shop, a pile, a creature a player owns
 * (a companion, a familiar), a page a GM deleted, one the owner vetoed
 * (GB_BESTIARY_VETOED), a Cauldron of Plentiful Resources summon ("CPR - "),
 * or anything in a folder of GB_BESTIARY_LEFT_OUT_FOLDERS.
 *
 * @param {Array<{name: string, npc: boolean, type: string, swarm: string, hpMax: number, shop: boolean, pile: boolean,
 *   playerOwned: boolean, yields: boolean, folder?: string}>} rows  folder is the actor's top-level folder's name
 * @param {{skipped?: string[]}} [opts]
 * @returns {object[]} the rows chosen, A to Z
 */
function gbBestiaryCandidates(rows, { skipped = [] } = {}) {
  const seen = new Set(skipped.map(gbBookName));
  const vetoed = new Set(GB_BESTIARY_VETOED.map(gbBookName));
  const out = [];
  for (const r of rows ?? []) {
    if (!r?.npc || !r.type || r.type === "humanoid" || r.swarm || !(Number(r.hpMax) > 0)) continue;
    if (r.shop || r.pile || r.playerOwned || !r.yields) continue;
    if (vetoed.has(gbBookName(r.name)) || /^CPR - /.test(String(r.name)) || GB_BESTIARY_LEFT_OUT_FOLDERS.includes(String(r.folder ?? ""))) continue;
    const key = gbBookName(r.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/**
 * The creatures a press would add (gbBestiaryCandidates) that have no page
 * yet, by the names pages go by: "Aquatic Ghast" is the "Ghast, Aquatic" page's.
 *
 * @param {object[]} rows  as gbBestiaryCandidates takes them
 * @param {string[]} pageNames  the generated book's pages
 * @param {{skipped?: string[]}} [opts]
 * @returns {string[]} A to Z
 */
function gbBestiaryNewNames(rows, pageNames, { skipped = [] } = {}) {
  const have = new Set((pageNames ?? []).map(gbBookName));
  return gbBestiaryCandidates(rows, { skipped }).filter(r => !have.has(gbBookName(r.name))).map(r => String(r.name));
}

/**
 * The generated book's pages: for a creature with a hand-written page, a copy
 * of that page, always rewritten from it and never ruling (gbBookPageRules),
 * so both books say what the harvest does; for any other, a page built from
 * the module's own rules (`build`).
 *
 * @param {Array<{name: string}>} rows  the creatures chosen (gbBestiaryCandidates)
 * @param {Array<{name: string, html: string, uuid: string, book: string}>} authored  every hand-written page
 * @param {(row: object) => string} build  a generated page's HTML
 * @returns {Array<{name: string, html: string, mirrorOf?: string, mirrorBook?: string, force?: boolean}>}
 */
function gbBestiaryWanted(rows, authored, build) {
  // The first page by a name, as the harvest reads them (gbReadHarvestBooks).
  const pages = new Map();
  for (const a of authored ?? []) if (!pages.has(gbBookName(a.name))) pages.set(gbBookName(a.name), a);
  return (rows ?? []).map(row => {
    const page = pages.get(gbBookName(row.name));
    return page ? { name: row.name, html: page.html, mirrorOf: page.uuid, mirrorBook: page.book, force: true }
      : { name: row.name, html: build(row) };
  });
}

/**
 * Whether a book page rules its creature's harvest. A hand-written book's
 * always does. A generated book's only once a GM has edited it: untouched, it
 * describes what the module's rules would yield, and the harvest keeps working
 * that out itself, so a setting or a slider changed since still applies.
 *
 * @param {{generated: boolean, placedHash: string, html: string}} page
 * @returns {boolean}
 */
function gbBookPageRules({ generated = false, mirrorOf = "", placedHash = "", html = "" } = {}) {
  // A copy of a hand-written page: that page rules, never its copy.
  if (mirrorOf) return false;
  if (!generated || !placedHash) return true;
  return placedHash !== gbBookTextHash(html);
}

/**
 * A page without its GM's secrets: every Secret block not yet revealed, at
 * the top of a page or inside a cell, nested sections and all. Foundry hides
 * them from players in its own view; a player's page is built from the page,
 * so it takes them out itself. An unclosed secret takes the rest with it.
 *
 * @param {string} html
 * @returns {string}
 */
function gbBookWithoutSecrets(html) {
  const text = String(html ?? "");
  const tag = /<(\/?)section\b([^>]*)>/gi;
  let out = "";
  let from = 0;
  let depth = 0;
  let cutting = false;
  let m;
  while ((m = tag.exec(text))) {
    const closing = m[1] === "/";
    if (!cutting) {
      if (closing) continue;
      const cls = (m[2].match(/class\s*=\s*["']([^"']*)["']/i)?.[1] ?? "").split(/\s+/);
      if (cls.includes("secret") && !cls.includes("revealed")) {
        out += text.slice(from, m.index);
        cutting = true;
        depth = 1;
      }
    } else {
      depth += closing ? -1 : 1;
      if (depth === 0) { cutting = false; from = tag.lastIndex; }
    }
  }
  return cutting ? out : out + text.slice(from);
}

/** Elements that never close. */
const GB_BOOK_VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/**
 * A page's top-level blocks, in order: each paragraph, heading, table,
 * section or list whole, and any bare text between them.
 *
 * @param {string} html
 * @returns {Array<{tag: string, html: string}>}
 */
function gbBookBlocks(html) {
  const text = String(html ?? "");
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)\b[^>]*>/g;
  const blocks = [];
  let depth = 0;
  let start = 0;
  let tag = "";
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m[0].startsWith("<!--")) continue;
    const closing = m[1] === "/";
    const name = m[2].toLowerCase();
    const alone = GB_BOOK_VOID.has(name) || m[0].endsWith("/>");
    if (depth === 0) {
      const between = text.slice(last, m.index);
      if (between.trim()) blocks.push({ tag: "#text", html: between });
      last = re.lastIndex;
      if (closing) continue;
      if (alone) { blocks.push({ tag: name, html: m[0] }); continue; }
      start = m.index;
      tag = name;
      depth = 1;
      continue;
    }
    if (alone) continue;
    depth += closing ? -1 : 1;
    if (depth === 0) { blocks.push({ tag, html: text.slice(start, re.lastIndex) }); last = re.lastIndex; }
  }
  const rest = depth > 0 ? text.slice(start) : text.slice(last);
  if (rest.trim()) blocks.push({ tag: depth > 0 ? tag : "#text", html: rest });
  return blocks;
}

/** The headings the module writes over its tables, now and before. */
const GB_BOOK_HEADINGS = new Set(["what its body gives", "what it may carry", "its own recipes", "parts", "carries", "recipes"]);

/**
 * What a GM wrote on a page around the module's own: every block but the
 * what-it-is line, the statblock link (as written, or as Foundry draws it),
 * the killing blow's line, the harvest tables and their headings. Kept on a
 * player's page, below what the module writes out, in the GM's order.
 *
 * @param {string} html  the page as Foundry drew it, or as stored
 * @returns {string}
 */
function gbBookExtras(html) {
  const blocks = gbBookBlocks(html);
  const firstMark = blocks.findIndex(b => /^(h\d|table|div)$/.test(b.tag));
  let whatSeen = false;
  return blocks.filter((b, i) => {
    const text = gbBookLines(b.html).join(" ").trim();
    if (b.tag === "table") return !gbBookRows(b.html).some(cells => cells.some(c => /^(counts as|chance|makes)$/i.test(c[0] ?? "")));
    if (/^h\d$/.test(b.tag)) return !GB_BOOK_HEADINGS.has(text.toLowerCase());
    if (!text && !/<(img|hr)\b/i.test(b.html)) return false;
    if (b.tag !== "p") return true;
    if (/class\s*=\s*["'][^"']*\bgb-saga-(what|cause)\b/.test(b.html)) return false;
    const bare = b.html.replace(/<a\b[^>]*data-uuid\s*=\s*["']Actor\.[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, "")
      .replace(/@UUID\[Actor\.[^\]]*\](\{[^}]*\})?/g, "");
    if (!gbBookLines(bare).join("").trim()) return false;
    if (/^Killed by /.test(text)) return false;
    if (!whatSeen && (firstMark < 0 || i < firstMark)) { whatSeen = true; return false; }
    return true;
  }).map(b => b.html).join("");
}

/**
 * Everything a creature's parts can be made into, as one list: its own
 * recipes first, then what its rare part makes, then the rest by worth. The
 * rest is whatever recipe in `table` asks for what a part counts as (the
 * Workbench's own table, a GM's recipe journal included), so the page offers
 * what the Workbench would. A book's own rows are left to their own pages,
 * and a recipe held to another creature to that creature.
 *
 * The GM's settings stand here as at the harvest (gbBookYield) and the
 * Workbench: rare and feature parts off leave them out, with what they make;
 * parts-per-recipe scales every count, a rare item's common parts included;
 * the rare price scale prices the rare items.
 *
 * @param {object} entry  a page, read (gbParseHarvestBookPage)
 * @param {{table?: object[], cr?: number|null, prices?: object, config?: {rareParts?: boolean,
 *   featureParts?: boolean, recipePartsScale?: number, rarePriceScale?: number}}} [opts]
 *   cr grades a rare part's item; null when it cannot be read, and then the
 *   item is named but not graded. prices are the plain items' worths.
 * @returns {{rows: Array<{name: string, own: boolean, rare: boolean, lore: string, tool: string, rarity: string,
 *   worth: number, common: number, takes: Array<{part: string, count: number}>}>, shown: object[],
 *   sells: string[], feedsRare: string[], better: {armour: boolean, weapons: boolean, potions: boolean}}}
 */
function gbHarvestBookCraft(entry, { table = [], cr = null, prices = {}, config = {}, also = [] } = {}) {
  const creature = String(entry?.creature ?? "");
  // Its own recipe's id as the Workbench knows it: the page that rules this
  // creature, which a copy or a renamed creature's page names another way.
  const idNames = new Set([creature, ...(also ?? [])].filter(Boolean).map(gbLearnedName));
  const ownId = (makes) => (table ?? []).find(t => t?.book && idNames.has(gbLearnedName(t.creature))
    && gbBookSlug(t.name) === gbBookSlug(makes))?.id ?? `book-${gbBookSlug(creature)}-${gbBookSlug(makes)}`;
  const short = (name) => {
    const n = String(name ?? "");
    return creature && n.toLowerCase().startsWith(`${creature.toLowerCase()} `) ? n.slice(creature.length + 1) : n;
  };
  const featureParts = new Set(GB_HARVEST_FEATURES.map(f => f.part));
  const isRare = (p) => GB_HARVEST_RARE_PARTS.has(p?.countsAs);
  const parts = (entry?.parts ?? []).filter(p => !(isRare(p) && config?.rareParts === false)
    && !(featureParts.has(p.countsAs) && config?.featureParts === false));
  // The parts-per-recipe slider, as gbWorkbenchRows scales it.
  const scale = Number(config?.recipePartsScale) > 0 ? Number(config.recipePartsScale) : 1;
  const scaled = (n) => Math.max(1, Math.round(Math.max(1, Number(n) || 1) * scale));
  const priceScale = Number(config?.rarePriceScale) > 0 ? Number(config.rarePriceScale) : 1;
  // A recipe held to a creature, matched as the Workbench matches a part's creature.
  const heldHere = (who) => (typeof gbCreatureMatches === "function" ? gbCreatureMatches(creature, who)
    : gbBookName(who) === gbBookName(creature));
  const rows = new Map();
  const better = { armour: false, weapons: false, potions: false };

  for (const r of entry?.recipes ?? []) {
    const part = parts.find(p => [p.name, p.countsAs].some(n => String(n).toLowerCase() === String(r.part).toLowerCase()));
    if (!part) continue;
    // Its id as gbHarvestBookRecipes gives it, so a character's learning finds it.
    rows.set(`own|${r.makes}`, { name: r.makes, own: true, rare: false, better: "", lore: r.lore ?? "", tool: r.tool, ids: [ownId(r.makes)],
      id: ownId(r.makes), discover: true,
      rarity: r.rarity === "mundane" ? "" : r.rarity === "very rare" ? "veryRare" : (r.rarity ?? ""),
      worth: Number(r.worthGp) || 0, common: 0, takes: [{ part: short(part.name), count: scaled(r.count) }] });
  }

  const graded = cr !== null && cr !== undefined && Number.isFinite(Number(cr)) ? gbRareRarity(Number(cr)) : "";
  for (const p of parts) {
    const kind = String(p.countsAs ?? "").toLowerCase();
    // However many a page gives, as the harvest reads it (gbBookYield).
    const rare = isRare(p);
    for (const r of table ?? []) {
      if (!r || r.book) continue;
      if (r.creature && !heldHere(r.creature)) continue;
      if (!(r.parts ?? []).some(x => String(x).toLowerCase() === kind)) continue;
      if (r.output === "built" || r.output === "giant-potion") {
        if (!rare) continue;
        // As gbRareCommonNeed counts them.
        const common = graded ? Math.max(1, Math.round((GB_RARE_COMMON_COUNTS[graded] ?? 2) * scale)) : 0;
        // Named for its kind, age and all left off, as the Workbench names it (gbRareRows).
        const kindName = gbCreatureKind(creature) || creature;
        let name, rarity, worth;
        let need = common;
        if (r.output === "giant-potion") {
          const potion = GB_GIANT_POTIONS[kindName];
          if (!potion) continue;
          [name, rarity, worth] = [`Potion of ${kindName} Strength`, potion.rarity, Math.round(potion.gp * priceScale)];
          // Graded as the potion it is, as gbRareRows grades it, not by the giant's challenge.
          need = Math.max(1, Math.round((GB_RARE_COMMON_COUNTS[potion.rarity] ?? 2) * scale));
        } else {
          const form = GB_RARE_FORMS[r.form];
          if (!form) continue;
          [name, rarity, worth] = [`${kindName} ${form.label}`, graded, graded ? Math.round(GB_RARE_PRICES[graded] * priceScale) : 0];
        }
        // Learned for this creature's part (gbRareKnownId), as the Workbench learns it.
        const id = typeof gbRareKnownId === "function" ? gbRareKnownId(r.id, creature) : `${r.id}|${creature.toLowerCase()}`;
        rows.set(`rare|${name}`, { name, own: false, rare: true, better: "", lore: "", tool: r.tools, rarity, worth, common: need,
          id, ids: [id], recipeId: r.id, discover: true, takes: [{ part: short(p.name), count: 1 }] });
        continue;
      }
      const target = gbRecipeTarget(r, "mundane");
      const named = r.output === "magic" || r.output === "item";
      const name = named ? String(r.name ?? target?.name ?? "") : gbMundaneName(target);
      if (!name) continue;
      const worth = named ? Number(r.worthGp) || 0 : Number(prices?.[r.form ?? r.baseItem ?? r.name]) || 0;
      // The Workbench offers a resistant version beside the plain item only
      // for a recipe with one (gbRecipeTarget's signature form).
      const sig = !named && gbRecipeTarget(r, "signature", "fire") ? r.output : "";
      if (sig) better[sig === "armour" ? "armour" : sig === "weapon" ? "weapons" : "potions"] = true;
      // An item its own recipe already makes, with the same tool, is that row:
      // the general recipe only adds the parts it also takes.
      const own = rows.get(`own|${name}`);
      const key = own && own.tool === r.tools ? `own|${name}` : `make|${name}|${r.tools}`;
      // A found recipe (an item) must be learned; an everyday one that makes the same thing makes it no secret.
      const secret = typeof gbIsDiscoverable === "function" ? gbIsDiscoverable(r) : r.output === "item";
      const row = rows.get(key) ?? { name, own: false, rare: false, better: "", lore: "", tool: r.tools, rarity: r.rarity ?? "", worth, common: 0,
        id: r.id, ids: [], discover: secret, takes: [] };
      // Every secret recipe that makes it: learning any one shows it.
      if (secret && !row.ids.includes(r.id)) row.ids.push(r.id);
      // Its own recipe, but an everyday one makes the same thing: the item is
      // anyone's, its own line and tag wait for the study.
      if (row.own) row.everyday ||= !secret;
      else row.discover &&= secret;
      row.better ||= sig;
      if (!row.takes.some(t => t.part === short(p.name))) row.takes.push({ part: short(p.name), count: scaled(r.count) });
      rows.set(key, row);
    }
  }

  const group = (r) => (r.own ? 0 : r.rare ? 1 : 2);
  const list = [...rows.values()].sort((a, b) => group(a) - group(b)
    || (group(a) === 2 ? b.worth - a.worth || a.name.localeCompare(b.name) : 0));
  const used = new Set(list.flatMap(r => r.takes.map(t => t.part)));
  const idle = parts.filter(p => !used.has(short(p.name)));
  // A rare item takes the creature's ordinary parts too (gbRareRows): never a
  // rare part or a part from a feature.
  const feeds = (p) => list.some(r => r.rare) && !isRare(p) && !featureParts.has(p.countsAs);
  return { rows: list, shown: parts, sells: idle.filter(p => !feeds(p)).map(p => short(p.name)),
    feedsRare: idle.filter(feeds).map(p => short(p.name)), better };
}

/**
 * A creature's name as a learned recipe holds it, read loosely: case, spaces,
 * a token's "(dead)" or "(2)", a trailing number and "Ghast, Aquatic" order
 * set aside, as gbIsRenamed and gbBookName read a creature.
 */
function gbLearnedName(name) {
  return gbBookName(String(name ?? "").replace(/\s*\([^)]*\)\s*$/, ""));
}

/**
 * A creature's page as a player reads it: the same page, written out rather
 * than tabled, with everything its parts make (gbHarvestBookCraft). Built
 * from the tables each time it is shown, so a GM's edit reaches it at once.
 * No statblock link: a player cannot open the actor it names.
 *
 * @param {object} entry  a page, read
 * @param {ReturnType<typeof gbHarvestBookCraft>} craft
 * @returns {string}
 */
function gbHarvestBookPlayerHtml(entry, craft, opts = {}) {
  const e = gbEscapeHtml;
  const creature = String(entry?.creature ?? "");
  const short = (name) => {
    const n = String(name ?? "");
    return creature && n.toLowerCase().startsWith(`${creature.toLowerCase()} `) ? n.slice(creature.length + 1) : n;
  };
  const out = [];
  if (entry?.what) out.push(`<p class="gb-saga-what">${e(entry.what)}</p>`);

  out.push("<h3>What its body gives</h3>", `<ul class="gb-saga-list">${(craft?.shown ?? entry?.parts ?? []).map(p => {
    const rare = GB_HARVEST_RARE_PARTS.has(p.countsAs);
    const facts = `DC ${p.dc} · ${gbBookCoins(p.priceGp)}${Number(p.qty) > 1 ? " each" : ""}`;
    return `<li><b>${e(short(p.name))}</b> ×${p.qty}${rare ? `<span class="gb-saga-tag">rare</span>` : ""}`
      + `<br><span class="gb-saga-facts">${facts}</span>${p.lore ? `<br><em>${e(p.lore)}</em>` : ""}</li>`;
  }).join("")}</ul>`);
  const cause = gbBookCauseText(entry?.material);
  if (cause) out.push(`<p class="gb-saga-cause">${e(cause)}</p>`);

  if ((entry?.carries ?? []).length) {
    out.push("<h3>What it may carry</h3>", `<ul class="gb-saga-list">${entry.carries.map(c =>
      `<li><b>${e(c.name)}</b> ×${c.qty}<br><span class="gb-saga-facts">${c.chance}% chance · ${gbBookCoins(c.worthGp)}</span>`
      + `${c.lore ? `<br><em>${e(c.lore)}</em>` : ""}</li>`).join("")}</ul>`);
  }

  out.push(gbHarvestBookCraftHtml(entry, craft, opts));
  return out.join("");
}

/**
 * "What you can make from it": every item the parts make (gbHarvestBookCraft),
 * its own recipes first, then what its rare parts make, then the rest, and
 * the notes on what makes nothing. The GM reads it as the Wickerthing's own
 * recipes table (Makes, From, Tool, Rarity, Worth) under their tables;
 * players read it written out at the end of their page. An item the
 * Workbench also makes resistant, from a creature that resists an element,
 * says so on its own row.
 *
 * @param {object} entry
 * A player's list leaves out each recipe their character has not learned
 * (docs/superpowers/specs/2026-10-03-discovery-voices-design.md), and its
 * last line says so in the voice of the creature's skill: how many, and which
 * parts to study. The GM's tables leave out nothing.
 *
 * @param {ReturnType<typeof gbHarvestBookCraft>} craft
 * @param {{gm?: boolean, known?: Set<string>|null,
 *   voice?: {words: {page: string}, actor: string, skill: string}|null}} [opts]
 *   known: what the reader's character has learned; null holds nothing back.
 *   also: the other names this page's parts may be recorded under (a renamed
 *   creature's compendium creature, the page that rules), for a rare part's
 *   recipe, which is learned by the name its part records
 * @returns {string}
 */
function gbHarvestBookCraftHtml(entry, craft, { gm = false, known = null, voice = null, also = [] } = {}) {
  const e = gbEscapeHtml;
  const out = [];
  const all = craft?.rows ?? [];
  const names = new Set([entry?.creature, ...(also ?? [])].filter(Boolean).map(gbLearnedName));
  const learned = (r) => !known || (r.ids ?? [r.id]).some(id => known.has(id)) || (r.rare && [...known].some(k => {
    const at = String(k).indexOf("|");
    return at > 0 && k.slice(0, at) === r.recipeId && names.has(gbLearnedName(k.slice(at + 1)));
  }));
  const unlearned = !gm && known ? all.filter(r => r.discover && !r.everyday && !learned(r)) : [];
  const rows = gm ? all : all.filter(r => !unlearned.includes(r));
  // Its own, to this reader: its own recipe learned, or nothing held back.
  const own = (r) => r.own && (gm || !known || known.has(r.id));
  // The Workbench offers the plain item always, and beside it one more per
  // element the creature resists: an extra choice, never a replacement.
  const AS = { armour: "armour of resistance", weapon: "a vicious weapon", consumable: "a potion of that element's resistance" };
  const resist = (r) => (AS[r.better] ? `From a creature that resists an element, also as ${AS[r.better]}.` : "");
  const commons = (r) => (r.common ? `${r.common} of its common parts` : "some of its common parts");
  out.push("<h3>What you can make from it</h3>");
  if (!rows.length && !unlearned.length) out.push("<p>Nothing; its parts only sell.</p>");
  else if (!rows.length) { /* every one still to be learned: the line below says so */ }
  else if (gm) {
    out.push(gbBookTable(["Makes", "From", "Tool", "Rarity", "Worth"], rows.map(r => {
      const counts = new Set(r.takes.map(t => t.count));
      const from = r.rare ? `1 ${r.takes[0]?.part} and ${commons(r)}`
        : counts.size === 1 ? `${r.takes[0].count} ${gbBookOr(r.takes.map(t => t.part))}` : gbBookOr(r.takes.map(t => `${t.count} ${t.part}`));
      const tag = r.own ? `<span class="gb-saga-own">its own</span>` : r.rare ? `<span class="gb-saga-tag">rare part</span>` : "";
      const notes = [r.own ? r.lore : "", resist(r)].filter(Boolean).map(n => `<p><em>${e(n)}</em></p>`).join("");
      return [`<td><p>${e(r.name)}${tag}</p>${notes}</td>`, gbBookCell(from), gbBookCell(gbBookToolName(r.tool)),
        gbBookCell(GB_BOOK_RARITY_WORDS[r.rarity] ?? ""), gbBookCell(gbBookCoins(r.worth))];
    }), "gb-saga-recipes"));
  } else {
    out.push(`<ul class="gb-saga-list">${rows.map(r => {
      const takes = r.rare ? `${e(r.takes[0]?.part)} and ${commons(r)}` : r.takes.map(t => `${e(t.part)} ×${t.count}`).join(" or ");
      const facts = [`From ${takes}`, e(gbBookToolName(r.tool).toLowerCase()), GB_BOOK_RARITY_WORDS[r.rarity] ?? "", gbBookCoins(r.worth)]
        .filter(Boolean).join(" · ");
      return `<li><b>${e(r.name)}</b>${own(r) ? `<span class="gb-saga-own">its own</span>` : ""}<br><span class="gb-saga-facts">${facts}</span>`
        + `${own(r) && r.lore ? `<br><em>${e(r.lore)}</em>` : ""}${resist(r) ? `<br><em>${e(resist(r))}</em>` : ""}</li>`;
    }).join("")}</ul>`);
  }

  const page = String(voice?.words?.page ?? "");
  const saysUnlearned = unlearned.length && page.trim() && typeof gbDiscoveryFill === "function";
  if (saysUnlearned) {
    const parts = [...new Set(unlearned.flatMap(r => (r.rare ? r.takes.slice(0, 1) : r.takes).map(t => t.part)))];
    out.push(`<p class="gb-saga-note gb-saga-unlearned">${e(gbDiscoveryFill(page,
      { actor: voice.actor, parts: gbListWords(parts), skill: voice.skill, count: unlearned.length }))}</p>`);
  }

  const sells = craft?.sells ?? [];
  // The ordinary parts that go into the rare item point at it, so not while it is hidden.
  const feeds = rows.some(r => r.rare) ? craft?.feedsRare ?? [] : [];
  const notes = [
    feeds.length ? `Its ${gbListWords(feeds)} ${feeds.length > 1
      ? "make nothing on their own, but count as its common parts for the item above"
      : "makes nothing on its own, but counts as one of its common parts for the item above"}.` : "",
    sells.length ? `Its ${gbListWords(sells)} ${sells.length > 1 ? "make nothing; they only sell" : "makes nothing; it only sells"}.` : ""]
    .filter(Boolean);
  if (notes.length) out.push(`<p class="gb-saga-note">${e(notes.join(" "))}</p>`);
  // Every one still to learn and the GM's page line blank: nothing is said, heading and all.
  if (!rows.length && unlearned.length && !saysUnlearned && !notes.length) return "";
  return out.join("");
}

// ── The Bazaar journals, read out ─────────────────────────────────────────

/** Text made safe as text: quotes left as typed. */
function gbBookText(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A reason as a sentence: its first letter capitalised, a full stop at the end. */
function gbBookSentence(reason) {
  // The first letter, unless a number comes first: "4 more days", not "4 More days".
  const s = String(reason ?? "").trim().replace(/^([^a-z0-9]*)([a-z])/i, (m, lead, c) => `${lead}${c.toUpperCase()}`);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/**
 * A page's lines exactly as the Workbench reads them (gbJournalText), spaces
 * and all, blank lines dropped: so a line reads out as it is read, and two
 * spaces typed inside a part's name are flagged here as they are refused there.
 *
 * @param {string} html  the page as stored
 * @returns {string[]}
 */
function gbPageLines(html) {
  const text = typeof gbJournalText === "function" ? gbJournalText({ pages: [{ text: { content: String(html ?? "") } }] })
    : String(html ?? "").replace(/<[^>]+>/g, "\n");
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

/**
 * Which of a page's lines sit in a Secret block: those in `all` (every line)
 * missing from `pub` (the page without its secrets), matched in order.
 *
 * @param {string[]} all
 * @param {string[]} pub
 * @returns {Set<number>}
 */
function gbSecretLineIndexes(all, pub) {
  const secret = new Set();
  let j = 0;
  (all ?? []).forEach((line, i) => {
    if (j < (pub ?? []).length && pub[j] === line) j += 1;
    else secret.add(i);
  });
  return secret;
}

/** A harvest page's lines, each marked when it sits in a Secret block. */
function gbHarvestPageLines(html) {
  const all = gbPageLines(html);
  const secret = gbSecretLineIndexes(all, gbPageLines(gbBookWithoutSecrets(html)));
  return all.map((text, i) => ({ text, secret: secret.has(i) }));
}

/**
 * A recipe page's lines as the Workbench reads them, each marked when it sits
 * in a Secret block (the Workbench reads it; players are not shown it) and
 * when a later line of the journal, on this page or a later one, has the same
 * id (gbMergeRecipes keeps the last).
 *
 * @param {string[]} pages  every page of the journal but its guide, as stored, in the Workbench's order
 * @param {number} at       this page's index among them
 * @param {{knownParts?: Iterable<string>, knownTools?: Iterable<string>}} [opts]
 * @returns {Array<{text: string, secret: boolean, replaced: boolean}>}
 */
function gbRecipePageLines(pages, at, { knownParts, knownTools } = {}) {
  const perPage = (pages ?? []).map(html => {
    const all = gbPageLines(html);
    const secret = gbSecretLineIndexes(all, gbPageLines(gbBookWithoutSecrets(html)));
    return all.map((text, i) => ({ text, secret: secret.has(i) }));
  });
  const flat = perPage.flat();
  const ids = flat.map(l => (l.text.startsWith("#") ? null : gbParseRecipeJournal(l.text, knownParts, knownTools).rows[0]?.id ?? null));
  const last = new Map();
  ids.forEach((id, i) => { if (id) last.set(id, i); });
  const offset = perPage.slice(0, at).reduce((n, page) => n + page.length, 0);
  return (perPage[at] ?? []).map((l, i) => ({ ...l, replaced: !!ids[offset + i] && last.get(ids[offset + i]) !== offset + i }));
}

/** "a wolf", "an owlbear", "a unicorn"; a name as written ("Strahd von Zarovich"). */
function gbBookArticle(word) {
  const w = String(word ?? "").trim();
  if (/^[A-Z]/.test(w)) return w;
  const an = /^[aeiou]/i.test(w) && !/^(uni|use|usu|eu|one|ewe)/i.test(w);
  return `${an ? "an" : "a"} ${w}`;
}

/** What a recipe adds to crafting's usual DC and days: "DC +2, 4 more days", or "". */
function gbBookHarder(row) {
  const dc = Number(row?.dcOffset) || 0;
  const days = Number(row?.daysOffset) || 0;
  return [dc ? `DC ${dc > 0 ? "+" : ""}${dc}` : "",
    days ? `${Math.abs(days)} ${days > 0 ? "more" : "fewer"} ${Math.abs(days) === 1 ? "day" : "days"}` : ""].filter(Boolean).join(", ");
}

/**
 * One recipe as a person reads it, worked out once for every page that
 * writes it (a GM's table, players' entries): what it makes, as the Workbench
 * names it, and from what, with what, from whom, and what it is worth. Counts
 * and a rare item's worth follow the GM's settings as the Workbench applies
 * them; a rare part's item says the common parts it also takes
 * (gbRareCommonNeed), more for a rarer item.
 *
 * @param {object} row  a recipe, the module's or a line's (gbParseRecipeJournal)
 * @param {{scale?: number, priceScale?: number, prices?: object, line?: string}} [opts]
 *   scale is parts per recipe, priceScale the rare price scale, prices the plain items' worths,
 *   line the line as typed (for the creature's name as written)
 * @returns {{name: string, facts: string, from: string, fromNotes: string[], tool: string, rarity: string, worth: string}}
 */
function gbRecipeReading(row, { scale = 1, priceScale = 1, prices = {}, line = "" } = {}) {
  const per = Number(scale) > 0 ? Number(scale) : 1;
  const gpScale = Number(priceScale) > 0 ? Number(priceScale) : 1;
  const scaled = (n) => Math.max(1, Math.round(Math.max(1, Number(n) || 1) * per));
  let name = "";
  if (row.output === "built") name = GB_RARE_FORMS[row.form]?.label ?? row.form;
  else if (row.output === "giant-potion") name = "Potion of Giant Strength";
  else if (row.output === "consumable" || row.output === "item") name = row.name ?? "";
  else name = gbMundaneName(gbRecipeTarget(row, "mundane"));
  // The creature as the line wrote it: the parser keeps it in lower case.
  const typed = String(String(line).split("->")[1] ?? "").split(",").map(f => f.trim())
    .map(f => /^from\s+(.+)$/i.exec(f)?.[1] ?? "").find(Boolean) ?? "";
  const only = row.creature ? `only from ${gbBookArticle(typed || row.creature)}` : "";
  const parts = gbBookOr(row.parts ?? []);
  const tool = gbBookToolName(row.tools);
  const harder = gbBookHarder(row);
  const notes = [only, harder].filter(Boolean).map(gbBookSentence);

  if (row.output === "built" || row.output === "giant-potion") {
    const giant = row.output === "giant-potion";
    const commons = Object.values(GB_RARE_COMMON_COUNTS).map(scaled);
    const takes = `${Math.min(...commons)} to ${Math.max(...commons)} of the same ${giant ? "giant's" : "creature's"} common parts`;
    const gp = (giant ? Object.values(GB_GIANT_POTIONS).map(p => p.gp) : Object.values(GB_RARE_PRICES)).map(v => Math.round(v * gpScale));
    const graded = giant ? "uncommon to legendary, by the giant's kind" : "uncommon to legendary, by the creature's challenge";
    return { name, tool, rarity: "Uncommon to legendary",
      worth: `${gbBookCoins(Math.min(...gp)).replace(/ gp$/, "")} to ${gbBookCoins(Math.max(...gp))}`,
      from: `1 ${parts} and ${takes}`,
      fromNotes: [...notes, giant ? "Only from a giant; graded by its kind." : "Graded by the creature's challenge."],
      facts: [`From ${parts} ×1 and ${takes}`, tool.toLowerCase(), giant ? "only from a giant" : "", harder, graded, only]
        .filter(Boolean).join(" · ") };
  }
  const count = scaled(row.count);
  const worthGp = Number(row.worthGp) || Number(prices?.[row.form ?? row.baseItem ?? row.name]) || 0;
  const rarity = GB_BOOK_RARITY_WORDS[row.rarity] && row.rarity !== "mundane" ? GB_BOOK_RARITY_WORDS[row.rarity] : "";
  return { name, tool, rarity, worth: worthGp ? gbBookCoins(worthGp) : "", from: `${count} ${parts}`, fromNotes: notes,
    facts: [`From ${parts} ×${count}`, tool.toLowerCase(), rarity, worthGp ? gbBookCoins(worthGp) : "", harder, only]
      .filter(Boolean).join(" · ") };
}

/** The columns a GM's recipes table has, as a harvest book page's own recipes do. */
const GB_RECIPE_TABLE_HEADERS = Object.freeze(["Makes", "From", "Tool", "Rarity", "Worth"]);

/**
 * A Bazaar Recipes page read out. The GM reads it as a harvest book page's
 * own recipes table, the line itself under each name, a line the module
 * cannot read a row marked with why, and a comment line ("# Wolf gear") a
 * note between tables; players read each line as an entry, written out.
 * Counts and a rare item's worth follow the GM's settings (gbRecipeReading).
 *
 * @param {string[]} lines  gbPageLines
 * @param {{gm?: boolean, knownParts?: Iterable<string>, knownTools?: Iterable<string>, builtInIds?: string[],
 *   config?: {recipePartsScale?: number, rarePriceScale?: number}, prices?: object, known?: Set<string>|null}} [opts]
 *   prices are the plain items' worths, as the Workbench prices them; known
 *   is what a player's character has learned, and a line it has not is left
 *   out for them (null: nothing held back)
 * @returns {string}
 */
function gbRecipeLinesHtml(lines, { gm = false, knownParts, knownTools, builtInIds = [], config = {}, prices = {}, known = null } = {}) {
  const t = gbBookText;
  const opts = { scale: config?.recipePartsScale, priceScale: config?.rarePriceScale, prices };
  const out = [];
  let list = [];
  const flush = () => {
    if (list.length) out.push(gm ? gbBookTableRows(GB_RECIPE_TABLE_HEADERS, list, "gb-saga-recipes") : `<ul class="gb-saga-list">${list.join("")}</ul>`);
    list = [];
  };
  const blanks = GB_RECIPE_TABLE_HEADERS.slice(1).map(() => gbBookCell("")).join("");
  for (const item of lines ?? []) {
    const { text: line, secret = false, replaced = false } = typeof item === "string" ? { text: item } : item;
    // What players are never shown: a Secret block, a line a later one replaces, a comment.
    if (!gm && (secret || replaced || line.startsWith("#"))) continue;
    if (line.startsWith("#")) {
      flush();
      out.push(`<p class="gb-saga-comment">${t(line)}</p>`);
      continue;
    }
    const { rows, problems } = gbParseRecipeJournal(line, knownParts, knownTools);
    const code = `<p><code class="gb-saga-line">${t(line)}</code></p>`;
    const tags = `${replaced ? `<span class="gb-saga-tag">replaced</span>` : ""}${secret ? `<span class="gb-saga-tag">secret</span>` : ""}`;
    if (rows[0]) {
      if (!gm && known && gbRecipeLineUnlearned(rows[0], known)) continue;
      const reading = gbRecipeReading(rows[0], { ...opts, line });
      if (!gm) {
        list.push(`<li><b>${t(reading.name)}</b><br><span class="gb-saga-facts">${t(reading.facts)}</span></li>`);
        continue;
      }
      const notes = [builtInIds.includes(rows[0].id) ? "Replaces the module's own recipe." : "",
        replaced ? "A later line with the same id replaces it." : ""].filter(Boolean).join(" ");
      list.push(`<tr><td><p>${t(reading.name)}${tags}</p>${notes ? `<p class="gb-saga-facts">${t(notes)}</p>` : ""}${code}</td>`
        + `${gbBookCell(reading.from, reading.fromNotes)}${gbBookCell(reading.tool)}${gbBookCell(reading.rarity)}${gbBookCell(reading.worth)}</tr>`);
    } else if (gm && problems[0]) {
      list.push(`<tr class="gb-saga-problem"><td><p>Can't read this line</p><p><em>${t(gbBookSentence(problems[0].reason))}</em></p>${code}</td>${blanks}</tr>`);
    }
  }
  flush();
  return out.join("");
}

/**
 * Whether a recipe line is one a character has still to learn: a found recipe
 * by its id, a rare part's line once learned for any creature.
 */
function gbRecipeLineUnlearned(row, known) {
  if (typeof gbIsDiscoverable !== "function" || !gbIsDiscoverable(row)) return false;
  if (row.output === "built" || row.output === "giant-potion") return ![...known].some(k => String(k).startsWith(`${row.id}|`));
  return !known.has(row.id);
}

/** The headings Bazaar Recipes' Built-in recipes page runs under, in a reader's order. */
const GB_BUILT_IN_GROUPS = Object.freeze([
  ["armour", "Armour"], ["weapons", "Weapons and ammunition"], ["potions", "Potions and oils"],
  ["wondrous", "Wondrous items"], ["rare", "Made from a rare part"], ["gear", "Gear"], ["other", "Other things"]
]);
const GB_BUILT_IN_ARMOUR = new Set(["Shield", "Padded Armor"]);
const GB_BUILT_IN_WEAPONS = new Set(["Club", "Quarterstaff", "Greatclub", "Dagger", "Handaxe", "Spear", "Arrows", "Sling Bullet"]);
const GB_BUILT_IN_GEAR = new Set(["Torch", "Crystal", "Ink"]);

/**
 * The heading a recipe the module ships sits under, by what it makes. A named
 * item is placed by its name; the tests hold every shipped recipe to a heading
 * other than "other", so a new one is placed on purpose.
 *
 * @param {object} row  a recipe of the built-in table
 * @returns {string}    a key of GB_BUILT_IN_GROUPS
 */
function gbBuiltInRecipeGroup(row) {
  const out = row?.output;
  if (out === "built" || out === "giant-potion") return "rare";
  if (out === "armour") return "armour";
  if (out === "weapon") return "weapons";
  if (out === "consumable") return "potions";
  const name = String(row?.name ?? "");
  if (GB_BUILT_IN_ARMOUR.has(name)) return "armour";
  if (GB_BUILT_IN_WEAPONS.has(name)) return "weapons";
  if (GB_BUILT_IN_GEAR.has(name)) return "gear";
  if (/^(Potion|Oil|Antitoxin|Alchemist's Fire)\b/.test(name)) return "potions";
  if (row?.pack === "magic") return "wondrous";
  return "other";
}

/**
 * Bazaar Recipes' Built-in recipes page: every recipe the module comes with,
 * under a heading for what it makes. The GM reads it as a harvest book page's
 * own recipes table (Makes, From, Tool, Rarity, Worth), each recipe's id under
 * its name, which a line of theirs uses to replace it, and the ones their
 * lines do replace marked; players read it written out, as a book page's
 * "What you can make from it" is, a replaced one left out, as the Workbench
 * leaves it.
 *
 * The GM's settings stand here as at the Workbench and the harvest books
 * (gbHarvestBookCraft): rare and feature parts off leave out what they make,
 * parts-per-recipe scales every count, and the rare price scale prices what a
 * rare part makes.
 *
 * @param {{rows?: object[], gm?: boolean, prices?: object, config?: {rareParts?: boolean, featureParts?: boolean,
 *   recipePartsScale?: number, rarePriceScale?: number}, replaced?: Iterable<string>}} [opts]
 *   rows are the built-in table as the Workbench grades it; prices the plain items' worths;
 *   replaced the ids the GM's own lines use
 * @returns {string}
 */
function gbBuiltInRecipesHtml({ rows = [], gm = false, prices = {}, config = {}, replaced = [] } = {}) {
  const t = gbBookText;
  const scale = Number(config?.recipePartsScale) > 0 ? Number(config.recipePartsScale) : 1;
  const priceScale = Number(config?.rarePriceScale) > 0 ? Number(config.rarePriceScale) : 1;
  const featureParts = new Set(GB_HARVEST_FEATURES.map(f => f.part));
  const swapped = new Set(replaced ?? []);

  // One recipe, worked out once and written either way (gbRecipeReading).
  const read = (r) => {
    const one = { id: r.id, lore: "", ...gbRecipeReading(r, { scale, priceScale, prices }) };
    if (r.output === "built") {
      const note = GB_RARE_ITEM_NOTES[r.parts?.[0]]?.[1];
      one.lore = note ? gbBookSentence(note) : "";
    } else if (r.output === "giant-potion") {
      const kinds = Object.keys(GB_GIANT_POTIONS);
      one.lore = `Each giant's blood makes its own kind's potion, from ${kinds[0]} Strength to ${kinds.at(-1)} Strength.`;
    } else {
      const feature = GB_HARVEST_FEATURES.find(f => (r.parts ?? []).includes(f.part));
      if (feature) one.lore = `A part from a creature with ${gbBookOr(feature.features)}.`;
      // The Workbench offers the plain item always, and beside it one more per
      // element the creature resists: only for a recipe with a resistant form.
      const better = { armour: "armour of resistance", weapon: "a vicious weapon", consumable: "a potion of that element's resistance" }[r.output];
      if (better && gbRecipeTarget(r, "signature", "fire")) one.lore = `From a creature that resists an element, also as ${better}.`;
    }
    return one;
  };

  const entryHtml = (one) => `<li><b>${t(one.name)}</b><br><span class="gb-saga-facts">${t(one.facts)}</span>`
    + `${one.lore ? `<br><em>${t(one.lore)}</em>` : ""}</li>`;
  const rowCells = (one) => {
    const mine = swapped.has(one.id);
    const makes = `<td><p>${t(one.name)}${mine ? `<span class="gb-saga-tag">replaced</span>` : ""}</p>`
      + `${one.lore ? `<p><em>${t(one.lore)}</em></p>` : ""}`
      + `${mine ? `<p class="gb-saga-facts">Your line with this id replaces it.</p>` : ""}`
      + `<p><code class="gb-saga-line">${t(one.id)}</code></p></td>`;
    return [makes, gbBookCell(one.from, one.fromNotes), gbBookCell(one.tool), gbBookCell(one.rarity), gbBookCell(one.worth)];
  };

  const shown = (rows ?? []).filter(r => r?.id
    && !(config?.rareParts === false && gbBuiltInRecipeGroup(r) === "rare")
    && !(config?.featureParts === false && (r.parts ?? []).some(p => featureParts.has(p)))
    && (gm || !swapped.has(r.id)));
  const out = [`<p>Every recipe Angel's Emporium comes with, grouped by what it makes. The Workbench, on a character sheet or at a`
    + ` shop, offers each one to anyone carrying enough of its parts; a creature's own recipes are on its page in`
    + ` the harvest books.${gm ? " A line of yours with the same id replaces it; each one's id is under it." : ""}</p>`];
  for (const [key, heading] of GB_BUILT_IN_GROUPS) {
    const here = shown.filter(r => gbBuiltInRecipeGroup(r) === key).map(read)
      .sort((a, b) => a.name.localeCompare(b.name) || a.from.localeCompare(b.from));
    if (!here.length) continue;
    out.push(`<h3>${t(heading)}</h3>`, gm
      ? gbBookTable(GB_RECIPE_TABLE_HEADERS, here.map(rowCells), "gb-saga-recipes")
      : `<ul class="gb-saga-list">${here.map(entryHtml).join("")}</ul>`);
  }
  return out.join("");
}

/**
 * Whether the GM has changed a reference page (Built-in recipes, Bazaar
 * Creature Parts) since it was written:
 * its words, not its markup, so an editor save that only rewrites the HTML
 * (<strong> for <b>, a class dropped) leaves it the module's (gbBookTextHash).
 *
 * @param {object} flags    the page's own flags
 * @param {string} content  what the page holds now
 * @returns {boolean}
 */
function gbReferencePageEdited(flags, content) {
  if (flags?.textHash !== undefined) return gbBookTextHash(content) !== flags.textHash;
  return flags?.guideHash !== undefined && gbHashSeed(String(content ?? "")) !== flags.guideHash;
}

/**
 * What Starter journals does with a Built-in recipes page: "edited" when the
 * GM has changed its words (kept), "same" when it was written from this
 * version's page, "refresh" otherwise.
 *
 * @param {object} flags
 * @param {string} content
 * @param {string} freshHtml  what this version writes
 * @returns {"same"|"refresh"|"edited"}
 */
function gbReferencePageFate(flags, content, freshHtml) {
  if (gbReferencePageEdited(flags, content)) return "edited";
  return flags?.guideSource === gbHashSeed(freshHtml) ? "same" : "refresh";
}

/** A creature's parts, as its harvest book page tables them (gbHarvestBookPageHtml). */
const GB_PARTS_TABLE_HEADERS = Object.freeze(["Part", "Counts as", "Qty", "DC", "Price"]);

/**
 * A Bazaar Harvest page read out; any text between the lines as written.
 * The GM reads it as the Wickerthing's own parts tables: one per creature,
 * its lines gathered in the order the creature first appears between two
 * pieces of text, each line under its part and a line the module cannot read
 * marked with why. Players read each line as an entry: the creature, its part
 * and what it counts as.
 *
 * @param {string[]} lines  gbPageLines
 * @param {{gm?: boolean, knownParts?: Iterable<string>}} [opts]
 * @returns {string}
 */
function gbHarvestLinesHtml(lines, { gm = false, knownParts } = {}) {
  if (gm) return gbHarvestLinesTables(lines, knownParts);
  const t = gbBookText;
  const out = [];
  let list = [];
  const flush = () => { if (list.length) out.push(`<ul class="gb-saga-list">${list.join("")}</ul>`); list = []; };
  for (const item of lines ?? []) {
    const { text: line, secret = false } = typeof item === "string" ? { text: item } : item;
    if (secret && !gm) continue;
    const { rows, problems } = gbParseHarvestJournal(line, knownParts);
    const code = gm ? `<br><code class="gb-saga-line">${t(line)}</code>` : "";
    const tag = gm && secret ? `<span class="gb-saga-tag">secret</span>` : "";
    if (rows[0]) {
      const r = rows[0];
      const facts = [`${r.name} ×${r.qty}`, `DC ${r.dc}`, gbBookCoins(r.gp), r.part && r.part !== r.name ? `counts as ${r.part}` : ""]
        .filter(Boolean).join(" · ");
      list.push(`<li><b>${t(r.creature)}</b>${tag}<br><span class="gb-saga-facts">${t(facts)}</span>${code}</li>`);
    } else if (problems[0]) {
      if (gm) list.push(`<li class="gb-saga-problem"><b>Can't read this line</b><br><span class="gb-saga-facts">${t(gbBookSentence(problems[0].reason))}</span>${code}</li>`);
    } else {
      flush();
      out.push(`<p>${t(line)}</p>`);
    }
  }
  flush();
  return out.join("");
}

/** gbHarvestLinesHtml, as the GM reads it. */
function gbHarvestLinesTables(lines, knownParts) {
  const t = gbBookText;
  const out = [];
  // The lines between two pieces of text, by creature, in the order each first appears.
  let section = new Map();
  const add = (creature, tr) => section.set(creature, [...(section.get(creature) ?? []), tr]);
  const flush = () => {
    for (const [creature, trs] of section) {
      out.push(`${creature ? `<h4>${t(creature)}</h4>` : ""}${gbBookTableRows(GB_PARTS_TABLE_HEADERS, trs, "gb-saga-parts")}`);
    }
    section = new Map();
  };
  const blanks = GB_PARTS_TABLE_HEADERS.slice(1).map(() => gbBookCell("")).join("");
  for (const item of lines ?? []) {
    const { text: line, secret = false } = typeof item === "string" ? { text: item } : item;
    const { rows, problems } = gbParseHarvestJournal(line, knownParts);
    const code = `<p><code class="gb-saga-line">${t(line)}</code></p>`;
    const tag = secret ? `<span class="gb-saga-tag">secret</span>` : "";
    if (rows[0]) {
      const r = rows[0];
      add(r.creature, `<tr><td><p>${t(r.name)}${tag}</p>${code}</td>${gbBookCell(r.part)}${gbBookCell(r.qty)}${gbBookCell(r.dc)}`
        + `${gbBookCell(gbBookCoins(r.gp))}</tr>`);
    } else if (problems[0]) {
      // Under the creature it names, if it names one before its colon.
      const colon = line.indexOf(":");
      add(colon > 0 ? line.slice(0, colon).trim() : "", `<tr class="gb-saga-problem"><td><p>Can't read this line</p>`
        + `<p><em>${t(gbBookSentence(problems[0].reason))}</em></p>${code}</td>${blanks}</tr>`);
    } else {
      flush();
      out.push(`<p>${t(line)}</p>`);
    }
  }
  flush();
  return out.join("");
}

Object.assign(globalThis, {
  GB_REAGENT_MAX, GB_BOOK_RARITIES, GB_BOOK_LAYOUT, GB_DND5E_TOOL_NAMES, GB_BOOK_RARITY_WORDS,
  GB_BOOK_SIZE_WORDS, GB_BESTIARY_VETOED, GB_BESTIARY_LEFT_OUT_FOLDERS, GB_RECIPE_TABLE_HEADERS,
  GB_PARTS_TABLE_HEADERS, GB_BUILT_IN_GROUPS, GB_LEGACY_BOOK_ID
});

(globalThis.GB_RAN ??= new Set()).add("scripts/harvest-book.js");
