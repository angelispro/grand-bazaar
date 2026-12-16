/**
 * grand-bazaar | diagnose.js
 *
 * The things that go wrong quietly.
 *
 * This module has 1300 unit tests and has still shipped, repeatedly, a bug that
 * only a live world could find: a remembered source undone by the next restock,
 * a seed that ate itself, a ledger line written twice, a shop stocking from the
 * SRD alone because a compendium named in settings was not installed. What they
 * have in common is that nothing throws. The feature simply does less than it
 * says, and the GM has no reason to suspect it.
 *
 * So the checks below are not a test suite. Every one of them is a failure this
 * module has actually had, or one the code makes possible, phrased as a
 * question a GM can answer by looking: is the thing you configured present, is
 * the thing you chose still there, is the client you are reading this on the one
 * that does the writing.
 *
 * Pure. It is handed a plain description of the world and returns a verdict, so
 * the gathering, which has to touch every global there is, stays in the shell
 * and the judgement stays testable. No Foundry globals, at load time or call
 * time.
 */

/** Nothing to do. */
const GB_DIAG_OK = "ok";
/** Worth knowing, but it works. */
const GB_DIAG_LOOK = "look";
/** Something is not doing what the GM asked for. */
const GB_DIAG_FAIL = "fail";

/**
 * Is `have` an earlier version than `need`?
 *
 * Numeric parts only, compared left to right, missing parts read as zero, so
 * "3.2" is not below "3.2.0". Anything unparseable answers false: refusing to
 * guess is better than telling a GM their working module is too old.
 *
 * @param {string} have
 * @param {string} need
 * @returns {boolean}
 */
function gbVersionBelow(have, need) {
  // Fully numeric parts only. parseInt is lenient enough to read "0-beta" as
  // zero, which called a working 3.2.0-beta older than 3.2.0 and would have
  // sent a GM to fix something that was not broken.
  const parts = (v) => String(v ?? "").split(".").map(p => /^\d+$/.test(p) ? Number(p) : NaN);
  const a = parts(have);
  const b = parts(need);
  if (!a.length || !b.length || a.some(Number.isNaN) || b.some(Number.isNaN)) return false;

  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

/**
 * One line of the report.
 *
 * `fix` names a repair the panel knows how to run, or null when the only honest
 * answer is to tell the GM where to go. A button that pretends to fix something
 * is worse than no button.
 *
 * @returns {object}
 */
function gbDiagRow(key, status, title, detail, { data = null, names = [], fix = null } = {}) {
  return { key, status, title, detail, data, names, fix };
}

/* ------------------------------------------------------------------------ *
 * Installed correctly
 *
 * A hosted world reads module.json once, when it starts. An upload that is
 * only reloaded keeps the old file list, so the files a release added are
 * simply not on the page, and an upload cut short leaves a file that never
 * parsed. Both fail silently, a feature at a time. The table of every script
 * file this build ships, each with one thing it defines, is generated into
 * diagnose-ui.js: a file every older manifest already lists, so the check
 * still runs on the first upgrade that needs it.
 * ------------------------------------------------------------------------ */


/**
 * What the page loaded, against this build's own list. A file is missing when
 * no script tag on the page is it; broken when its tag is there but the name
 * it defines is not.
 *
 * @param {object} args
 * @param {Array<[string, string]>} args.sentinels  [file, name] per script file
 * @param {string} args.built     this build's version
 * @param {string} args.reported  the version Foundry says is installed
 * @param {string[]} args.loaded  every script src on the page
 * @param {(name: string) => boolean} args.defined
 * @param {((file: string) => boolean)|null} [args.ran]  whether the file ran to its
 *   last line (review, 0.129.0: a file can parse and still stop partway)
 * @returns {{built: string, reported: string, files: number, missing: string[], broken: string[]}}
 */
function gbInstallFacts({ sentinels = [], built = "", reported = "", loaded = [], defined = () => false, ran = null, self = null } = {}) {
  // The module's own folder; diagnose.js is checked without settings.js, so not GB_ID.
  const marker = "/modules/grand-bazaar/";
  const tails = [];
  for (const src of loaded) {
    const at = String(src ?? "").indexOf(marker);
    if (at >= 0) tails.push(String(src).slice(at + marker.length).split(/[?#]/)[0]);
  }
  // A file is on the page when an address ends in its own path, so a host that
  // puts a version folder in between still matches (review, 0.129.0).
  // 0.180.3: a zip from the kit build ships every script joined into scripts/bundle.js (one request, not 129), so when
  // that file is on the page every file is; each still marks itself in GB_RAN as it runs.
  const packed = tails.some(t => t === "scripts/bundle.js" || t.endsWith("/scripts/bundle.js"));
  const isOnPage = (file) => packed || tails.some(t => t === file || t.endsWith(`/${file}`));
  // The file running this check is certainly loaded: when even it is not found,
  // the addresses could not be read, and nothing can be judged from them.
  const unreadable = !!self && !isOnPage(self);
  return {
    built: String(built ?? ""),
    reported: String(reported ?? ""),
    files: sentinels.length,
    missing: unreadable ? [] : sentinels.filter(([file]) => !isOnPage(file)).map(([file]) => file),
    broken: unreadable ? [] : sentinels.filter(([file, name]) => isOnPage(file) && (!defined(name) || (ran && !ran(file)))).map(([file]) => file),
    unreadable
  };
}

/** Is every script file of this build on the page, and did each one arrive whole. */
function gbDiagInstall(facts) {
  const install = facts?.install;
  if (!install) return null;
  const title = "Diag.Install.Title";
  if (install.unreadable) return gbDiagRow("install", GB_DIAG_LOOK, title, "Diag.Install.Unread");
  const missing = install.missing ?? [];
  const broken = install.broken ?? [];
  if (missing.length) {
    return gbDiagRow("install", GB_DIAG_FAIL, title, "Diag.Install.Stale",
      { data: { built: install.built, reported: install.reported, count: missing.length }, names: missing });
  }
  if (broken.length) {
    return gbDiagRow("install", GB_DIAG_FAIL, title, "Diag.Install.Broken",
      { data: { count: broken.length }, names: broken });
  }
  if (install.reported !== install.built) {
    return gbDiagRow("install", GB_DIAG_LOOK, title, "Diag.Install.Version",
      { data: { built: install.built, reported: install.reported } });
  }
  return gbDiagRow("install", GB_DIAG_OK, title, "Diag.Install.Fine",
    { data: { version: install.built, count: install.files } });
}

/** Is the module every shop in this world depends on actually there. */
function gbDiagItemPiles(facts) {
  const ip = facts?.itemPiles ?? {};
  const title = "Diag.ItemPiles.Title";

  if (!ip.active) {
    return gbDiagRow("itemPiles", GB_DIAG_FAIL, title, "Diag.ItemPiles.Absent");
  }
  if (ip.required && gbVersionBelow(ip.version, ip.required)) {
    return gbDiagRow("itemPiles", GB_DIAG_FAIL, title, "Diag.ItemPiles.Old",
      { data: { have: String(ip.version ?? "?"), need: String(ip.required) } });
  }
  // On, but never set up for the system (found in the upgrade-jump test): no
  // currencies and no quantity field, so no trade moves money or finds its item.
  if (ip.configured === false) {
    // Which half is missing, by name (review, 0.129.0); both when it can't say.
    const missing = Array.isArray(ip.missing) ? ip.missing : [];
    const only = missing.length === 1 ? { currencies: "Diag.ItemPiles.UnsetCurrencies", quantity: "Diag.ItemPiles.UnsetQuantity" }[missing[0]] : null;
    // A button that sets it up (1.0.0): Item Piles 3.2 shows a dnd5e 5.x world
    // "System Not Recognized" and has nothing of its own to apply.
    return gbDiagRow("itemPiles", GB_DIAG_FAIL, title, only ?? "Diag.ItemPiles.Unset",
      { data: { version: String(ip.version ?? "?") }, fix: "itempiles" });
  }
  return gbDiagRow("itemPiles", GB_DIAG_OK, title, "Diag.ItemPiles.Fine",
    { data: { version: String(ip.version ?? "?") } });
}

/** Foundry and the system, against what this module says it was built for. */
function gbDiagVersions(facts) {
  const core = facts?.foundry ?? {};
  const system = facts?.system ?? {};
  const title = "Diag.Versions.Title";
  const data = { foundry: String(core.version ?? "?"), system: String(system.version ?? "?") };

  if (system.minimum && gbVersionBelow(system.version, system.minimum)) {
    return gbDiagRow("versions", GB_DIAG_FAIL, title, "Diag.Versions.SystemOld",
      { data: { ...data, need: String(system.minimum) } });
  }
  if (core.minimum && gbVersionBelow(core.version, core.minimum)) {
    return gbDiagRow("versions", GB_DIAG_FAIL, title, "Diag.Versions.FoundryOld",
      { data: { ...data, need: String(core.minimum) } });
  }
  // Above the verified version is not a fault. It is worth saying once, because
  // it is the first thing to suspect when something behaves oddly.
  if (system.verified && gbVersionBelow(system.verified, system.version)) {
    return gbDiagRow("versions", GB_DIAG_LOOK, title, "Diag.Versions.SystemUntested",
      { data: { ...data, tested: String(system.verified) } });
  }
  return gbDiagRow("versions", GB_DIAG_OK, title, "Diag.Versions.Fine", { data });
}

/**
 * The catalogue, which is what every shop is built out of.
 *
 * An empty one is the difference between a module that looks installed and a
 * module that can do anything at all, and it fails silently: a shop generated
 * from nothing is just a shop with no stock.
 */
function gbDiagCatalog(facts) {
  const cat = facts?.catalog ?? {};
  const title = "Diag.Catalog.Title";
  const rows = Number(cat.rows) || 0;

  if (cat.error) {
    return gbDiagRow("catalog", GB_DIAG_FAIL, title, "Diag.Catalog.Failed",
      { data: { error: String(cat.error) } });
  }
  if (!rows) return gbDiagRow("catalog", GB_DIAG_FAIL, title, "Diag.Catalog.Empty");
  // The SRD alone is a few hundred stockable items. Well under that means the
  // packs a GM thinks they are stocking from are not reaching the catalogue.
  if (rows < 50) return gbDiagRow("catalog", GB_DIAG_LOOK, title, "Diag.Catalog.Thin", { data: { count: rows } });

  return gbDiagRow("catalog", GB_DIAG_OK, title, "Diag.Catalog.Built", { data: { count: rows } });
}

/** Compendiums and folders named in settings that this world does not have. */
function gbDiagPacks(facts) {
  const packs = facts?.packs ?? {};
  const missing = (packs.missing ?? []).filter(Boolean);
  const searched = Number(packs.searched) || 0;
  const title = "Diag.Packs.Title";

  if (missing.length) {
    // No fix button. The setting that names them is a screen of its own, and
    // quietly editing a GM's compendium choices from a report is not this
    // window's business.
    return gbDiagRow("packs", GB_DIAG_FAIL, title, "Diag.Packs.Missing",
      { data: { count: missing.length }, names: missing });
  }
  if (!searched) return gbDiagRow("packs", GB_DIAG_LOOK, title, "Diag.Packs.None");

  return gbDiagRow("packs", GB_DIAG_OK, title, "Diag.Packs.Fine", { data: { count: searched } });
}

/**
 * Remembered item sources that no longer resolve.
 *
 * A preference points at a uuid in a compendium. Uninstall the compendium and
 * the preference survives, so every restock looks up something that is not
 * there, warns to a console nobody is reading, and stocks the broken original.
 */
function gbDiagSources(facts) {
  const sources = facts?.sources ?? {};
  const total = Number(sources.total) || 0;
  const dead = (sources.dead ?? []).filter(Boolean);
  const title = "Diag.Sources.Title";

  // A GM who has never adopted a twin does not need a row telling them so.
  if (!total) return null;

  if (dead.length) {
    return gbDiagRow("sources", GB_DIAG_FAIL, title, "Diag.Sources.Dead",
      { data: { count: dead.length }, names: dead, fix: "sources" });
  }
  return gbDiagRow("sources", GB_DIAG_OK, title, "Diag.Sources.Fine", { data: { count: total } });
}

/**
 * Shops with no seed.
 *
 * Every shop made before v0.39.2, and every shop whose seed was eaten by the
 * restock bug that version fixed. Without one a restock rerolls from scratch,
 * so the same shop restocked twice is two different shops.
 */
function gbDiagSeeds(facts) {
  const shops = facts?.shops ?? [];
  const title = "Diag.Seeds.Title";
  if (!shops.length) return null;

  const without = shops.filter(s => !s?.hasSeed).map(s => String(s?.name ?? ""));
  if (without.length) {
    return gbDiagRow("seeds", GB_DIAG_LOOK, title, "Diag.Seeds.Missing",
      { data: { count: without.length }, names: without, fix: "seeds" });
  }
  return gbDiagRow("seeds", GB_DIAG_OK, title, "Diag.Seeds.Fine", { data: { count: shops.length } });
}

/** Shopfronts whose portrait and keeper have drifted from the shop's own. */
function gbDiagShopfronts(facts) {
  const shops = facts?.shops ?? [];
  const title = "Diag.Shopfronts.Title";
  if (!shops.length) return null;

  const wrong = shops.filter(s => s?.keeperWrong).map(s => String(s?.name ?? ""));
  if (wrong.length) {
    return gbDiagRow("shopfronts", GB_DIAG_LOOK, title, "Diag.Shopfronts.Wrong",
      { data: { count: wrong.length }, names: wrong, fix: "shopfronts" });
  }
  return gbDiagRow("shopfronts", GB_DIAG_OK, title, "Diag.Shopfronts.Fine");
}

/**
 * Which client does the writing.
 *
 * Every connected GM sees the same clock tick and the same trade hook. One of
 * them acts. A GM watching a restock fail to happen on their screen is usually
 * watching it happen correctly on somebody else's.
 */
function gbDiagGMs(facts) {
  const gms = facts?.gms ?? {};
  const title = "Diag.GMs.Title";

  if (gms.responsible) return gbDiagRow("gms", GB_DIAG_OK, title, "Diag.GMs.Yours");
  return gbDiagRow("gms", GB_DIAG_LOOK, title, "Diag.GMs.Other",
    { data: { name: String(gms.name ?? "?") } });
}

/** The market ledger, and whether it has started dropping the oldest lines. */
function gbDiagJournal(facts) {
  const journal = facts?.journal ?? {};
  const title = "Diag.Journal.Title";
  const count = Number(journal.count) || 0;
  const cap = Number(journal.cap) || 0;

  if (!journal.keeping) return gbDiagRow("journal", GB_DIAG_OK, title, "Diag.Journal.Off");
  if (cap && count >= cap) {
    return gbDiagRow("journal", GB_DIAG_LOOK, title, "Diag.Journal.Full", { data: { cap } });
  }
  return gbDiagRow("journal", GB_DIAG_OK, title, "Diag.Journal.Fine", { data: { count } });
}

/**
 * Raw spells on shelves.
 *
 * A spell has no price and no quantity, and a player who buys one gets a spell
 * document in their bag that does nothing. They render exactly like anything
 * else on a shelf, so nothing about the shop looks wrong.
 */
function gbDiagScrolls(facts) {
  const spells = facts?.spells ?? {};
  const count = Number(spells.count) || 0;
  const title = "Diag.Scrolls.Title";

  if (!count) return null;   // nothing to say about a world that has none
  return gbDiagRow("scrolls", GB_DIAG_FAIL, title, "Diag.Scrolls.Raw",
    { data: { count }, names: spells.names ?? [], fix: "scrolls" });
}

/**
 * Electrum among Item Piles' coins (the owner's call, 2026-10-17). Item Piles
 * says every price in every coin it knows, so a half-price sale read "53GP 1EP
 * 4SP". Taken out, prices are in gold, silver and copper. Once it is out,
 * electrum already held is coin Item Piles no longer counts, so it is named,
 * with a press to change it into gold and silver.
 */
function gbDiagElectrum(facts) {
  const electrum = facts?.electrum;
  // An SW5E world has no electrum: its one coin is the credit (0.137.0).
  if (!electrum || facts?.credits?.sw5e) return null;
  const title = "Diag.Electrum.Title";
  if (electrum.inItemPiles) {
    return gbDiagRow("electrum", GB_DIAG_LOOK, title, "Diag.Electrum.InItemPiles", { fix: "electrum" });
  }
  const held = Array.isArray(electrum.held) ? electrum.held : [];
  if (!held.length) return null;
  return gbDiagRow("electrum", GB_DIAG_LOOK, title, "Diag.Electrum.Held",
    { data: { count: held.length }, names: held.map(h => `${h.name} (${h.ep} ep)`), fix: "electrumcoins" });
}

/**
 * Credits in an SW5E world (0.137.0): every purse there is system.currency.gc
 * alone, so Item Piles must pay and charge in that one credit, or a shop could
 * neither pay nor be paid. Nothing to say in a fantasy world.
 */
function gbDiagCredits(facts) {
  const credits = facts?.credits;
  if (!credits?.sw5e) return null;
  const title = "Diag.Credits.Title";
  const list = Array.isArray(credits.currencies) ? credits.currencies : [];
  const one = list.length === 1 && list[0]?.primary === true && list[0]?.data?.path === "system.currency.gc";
  if (one) return gbDiagRow("credits", GB_DIAG_OK, title, "Diag.Credits.Ok");
  const names = list.map(c => String(c?.data?.path ?? c?.name ?? "?").split(".").pop());
  return gbDiagRow("credits", GB_DIAG_FAIL, title, "Diag.Credits.Wrong", { data: { list: names.join(", ") }, fix: "credits" });
}

/** Commissions whose customer, shop or item has been deleted out from under them. */
function gbDiagCommissions(facts) {
  const commissions = facts?.commissions ?? {};
  const total = Number(commissions.total) || 0;
  const orphans = (commissions.orphans ?? []).filter(Boolean);
  const title = "Diag.Commissions.Title";

  if (!total) return null;
  if (orphans.length) {
    return gbDiagRow("commissions", GB_DIAG_LOOK, title, "Diag.Commissions.Orphans",
      { data: { count: orphans.length }, names: orphans, fix: "commissions" });
  }
  return gbDiagRow("commissions", GB_DIAG_OK, title, "Diag.Commissions.Fine", { data: { count: total } });
}

/**
 * A GM's recipe journal, and whether every row in it actually parses.
 *
 * gbParseRecipeJournal never drops a bad line in silence: it reports the
 * line and the reason instead. This is where that report reaches a GM who
 * never opens the console, which is the whole reason it exists.
 */
function gbDiagRecipes(facts) {
  const problems = (facts?.recipes?.problems ?? []).filter(Boolean);
  const title = "Diag.CraftRecipes.Title";

  if (problems.length) {
    return gbDiagRow("craftRecipes", GB_DIAG_FAIL, title, "Diag.CraftRecipes.Bad", {
      data: { count: problems.length },
      names: problems.map(p => `${p.reason}: ${p.line}`)
    });
  }
  return gbDiagRow("craftRecipes", GB_DIAG_OK, title, "Diag.CraftRecipes.Fine");
}

/** Lines in the GM's harvest journal that could not be read. */
function gbDiagHarvestTable(facts) {
  const table = facts?.harvestTable;
  if (!table?.present) return null;
  const title = "Diag.HarvestTable.Title";
  const problems = (table.problems ?? []).filter(Boolean);
  if (problems.length) {
    return gbDiagRow("harvestTable", GB_DIAG_FAIL, title, "Diag.HarvestTable.Bad", {
      data: { count: problems.length }, names: problems.map(p => `${p.reason}: ${p.line}`)
    });
  }
  return gbDiagRow("harvestTable", GB_DIAG_OK, title, "Diag.HarvestTable.Fine", { data: { count: table.rows ?? 0 } });
}

/** Rows in a harvest book that could not be read, page by page. */
function gbDiagHarvestBook(facts) {
  const book = facts?.harvestBook;
  if (!book?.present) return null;
  const title = "Diag.HarvestBook.Title";
  const problems = (book.problems ?? []).filter(Boolean);
  if (problems.length) {
    return gbDiagRow("harvestBook", GB_DIAG_LOOK, title, "Diag.HarvestBook.Bad", {
      data: { count: problems.length }, names: problems.map(p => `${p.page}: ${p.reason} (${p.row})`)
    });
  }
  return gbDiagRow("harvestBook", GB_DIAG_OK, title, "Diag.HarvestBook.Fine", { data: { count: book.pages ?? 0 } });
}

/**
 * The Epic Rolls version the one-roll guard was built and checked against. The
 * guard leans on how Epic Rolls draws its window (a GM's click on a finished
 * number rolls again, and the guard catches that click first), so any other
 * version is worth one run of the Rolls rehearsal.
 */
const GB_EPIC_ROLLS_TESTED = "5.1.3";

/**
 * Epic Rolls, where it is installed: is it what the module calls, and can the
 * one-roll guard still see the number it guards.
 *
 * Null without Epic Rolls: every check then goes to the character's owner, and
 * there is no ceremony to guard.
 */
function gbDiagEpicRolls(facts) {
  const er = facts?.epicRolls;
  if (!er?.active) return null;
  const title = "Diag.EpicRolls.Title";
  const data = { version: String(er.version || "?"), tested: GB_EPIC_ROLLS_TESTED };

  // Turned off for the Bazaar is a choice the GM made, not a fault.
  if (!er.use) return gbDiagRow("epicRolls", GB_DIAG_OK, title, "Diag.EpicRolls.NotUsed", { data });
  if (!er.api) return gbDiagRow("epicRolls", GB_DIAG_FAIL, title, "Diag.EpicRolls.NoApi", { data });
  if (er.blind) return gbDiagRow("epicRolls", GB_DIAG_FAIL, title, "Diag.EpicRolls.Blind", { data });
  if (String(er.version) !== GB_EPIC_ROLLS_TESTED) {
    return gbDiagRow("epicRolls", GB_DIAG_LOOK, title, "Diag.EpicRolls.Untested", { data });
  }
  return gbDiagRow("epicRolls", GB_DIAG_OK, title, "Diag.EpicRolls.Fine", { data });
}

/**
 * Every check, in the order they are read.
 *
 * Fixed order rather than worst-first: a GM who opens this window twice should
 * find the same thing in the same place, and the summary at the top already
 * says whether anything is wrong.
 */
const GB_DIAG_CHECKS = Object.freeze([
  gbDiagInstall,
  gbDiagItemPiles,
  gbDiagElectrum,
  gbDiagCredits,
  gbDiagVersions,
  gbDiagCatalog,
  gbDiagPacks,
  gbDiagSources,
  gbDiagSeeds,
  gbDiagShopfronts,
  gbDiagScrolls,
  gbDiagGMs,
  gbDiagJournal,
  gbDiagCommissions,
  gbDiagRecipes,
  gbDiagHarvestTable,
  gbDiagHarvestBook,
  gbDiagLootArt,
  gbDiagOldParts,
  gbDiagRareRecords,
  gbDiagEpicRolls
]);

/**
 * Journal piles still wearing the shop's market stall. Piles built before
 * v0.66 fell through to it, because the art fallback had no picture for loot.
 */
function gbDiagLootArt(facts) {
  const art = facts?.lootArt;
  if (!art) return null;
  const title = "Diag.LootArt.Title";
  const stale = art.stale ?? [];
  if (stale.length) {
    return gbDiagRow("lootart", GB_DIAG_LOOK, title, "Diag.LootArt.Stale",
      { data: { count: stale.length }, names: stale, fix: "lootart" });
  }
  if (!(art.total > 0)) return null;
  return gbDiagRow("lootart", GB_DIAG_OK, title, "Diag.LootArt.Fine");
}

/**
 * Harvested parts still named the old way, before parts were named for their
 * creature: Item Piles stacks loot by name, so a white and a silver dragon's
 * "Cold Dragon Scale" can merge into one stack recorded as one dragon's.
 * Listed with what each will be called; Rename them puts them right.
 */
function gbDiagOldParts(facts) {
  const old = (facts?.oldParts ?? []).filter(Boolean);
  if (!old.length) return null;
  return gbDiagRow("partnames", GB_DIAG_LOOK, "Diag.OldParts.Title", "Diag.OldParts.Old", {
    data: { count: old.length },
    names: old.map(p => `${p.name} to ${p.to} (${p.where})`),
    fix: "partnames"
  });
}

/**
 * Rare parts with no record of their creature: cut before rare parts kept a
 * snapshot, or made by hand. The Workbench lists them and they make nothing;
 * there is nothing to repair, since the creature they came from is gone.
 */
function gbDiagRareRecords(facts) {
  const missing = (facts?.rareRecords ?? []).filter(Boolean);
  if (!missing.length) return null;
  return gbDiagRow("rarerecords", GB_DIAG_LOOK, "Diag.RareRecords.Title", "Diag.RareRecords.Missing", {
    data: { count: missing.length },
    names: missing.map(p => `${p.name} (${p.where})`)
  });
}

/**
 * The report.
 *
 * @param {object} facts  as the shell gathers them
 * @returns {{rows: object[], counts: object, total: number, worst: string}}
 */
function gbDiagnose(facts = {}) {
  const rows = [];
  for (const check of GB_DIAG_CHECKS) {
    const row = check(facts);
    if (row) rows.push(row);
  }

  const counts = { ok: 0, look: 0, fail: 0 };
  for (const row of rows) counts[row.status]++;

  return {
    rows,
    counts,
    total: rows.length,
    worst: counts.fail ? GB_DIAG_FAIL : counts.look ? GB_DIAG_LOOK : GB_DIAG_OK
  };
}

/* ------------------------------------------------------------------------ *
 * The rehearsal
 *
 * The checks above read the world as it stands. The rehearsal does something:
 * it walks a throwaway wolf through the whole loop a table actually plays
 * (the fight ends, the call goes out, someone cuts with a friend helping, a
 * second press takes nothing, a tool makes it easier, armour is broken down,
 * a shop is told) and judges each step by what came of it. It exists because
 * the bugs that got through were all of this kind: every unit test passing
 * and a card that never posted, a roll dnd5e took without the advantage it
 * was asked for, a hide cut twice by two quick presses.
 *
 * The judging lives here, pure, so what counts as a pass is tested; the shell
 * in diagnose-ui.js makes the things and presses the buttons.
 * ------------------------------------------------------------------------ */

/** A step the rehearsal has not reached yet. */
const GB_REHEARSAL_WAITING = "waiting";

/**
 * Every step, in the order it runs, with its words. Written out in full so
 * every string can be found in the source.
 */
const GB_REHEARSAL_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "call", title: "Rehearse.Call.Title", ok: "Rehearse.Call.Ok", fail: "Rehearse.Call.Fail", look: "Rehearse.Call.Off" }),
  Object.freeze({ key: "roll", title: "Rehearse.Roll.Title", ok: "Rehearse.Roll.Ok", fail: "Rehearse.Roll.Fail", look: "Rehearse.Roll.Stuck" }),
  Object.freeze({ key: "harvest", title: "Rehearse.Harvest.Title", ok: "Rehearse.Harvest.Ok", fail: "Rehearse.Harvest.Fail", look: "Rehearse.Harvest.NoHelper" }),
  Object.freeze({ key: "once", title: "Rehearse.Once.Title", ok: "Rehearse.Once.Ok", fail: "Rehearse.Once.Fail", look: "Rehearse.Once.Fail" }),
  Object.freeze({ key: "tools", title: "Rehearse.Tools.Title", ok: "Rehearse.Tools.Ok", fail: "Rehearse.Tools.Fail", look: "Rehearse.Tools.NoPart" }),
  Object.freeze({ key: "salvage", title: "Rehearse.Salvage.Title", ok: "Rehearse.Salvage.Ok", fail: "Rehearse.Salvage.Fail", look: "Rehearse.Salvage.Stuck" }),
  Object.freeze({ key: "wants", title: "Rehearse.Wants.Title", ok: "Rehearse.Wants.Ok", fail: "Rehearse.Wants.Fail", look: "Rehearse.Wants.NoPart" }),
  Object.freeze({ key: "close", title: "Rehearse.Close.Title", ok: "Rehearse.Close.Ok", fail: "Rehearse.Close.Fail", look: "Rehearse.Close.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/**
 * The shopping run: buy, sell, haggle, and a stolen thing at the counter. The
 * ledger is judged last, once every trade has had its chance to be written.
 */
const GB_REHEARSAL_SHOPPING_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Shop.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "buy", title: "Rehearse.Shop.Buy.Title", ok: "Rehearse.Shop.Buy.Ok", fail: "Rehearse.Shop.Buy.Fail", look: "Rehearse.Shop.Buy.Fail" }),
  Object.freeze({ key: "claim", title: "Rehearse.Shop.Claim.Title", ok: "Rehearse.Shop.Claim.Ok", fail: "Rehearse.Shop.Claim.Fail", look: "Rehearse.Shop.Claim.Fail" }),
  Object.freeze({ key: "sell", title: "Rehearse.Shop.Sell.Title", ok: "Rehearse.Shop.Sell.Ok", fail: "Rehearse.Shop.Sell.Fail", look: "Rehearse.Shop.Sell.Loud" }),
  Object.freeze({ key: "haggle", title: "Rehearse.Shop.Haggle.Title", ok: "Rehearse.Shop.Haggle.Ok", fail: "Rehearse.Shop.Haggle.Fail", look: "Rehearse.Shop.Haggle.Fail" }),
  Object.freeze({ key: "stolen", title: "Rehearse.Shop.Stolen.Title", ok: "Rehearse.Shop.Stolen.Ok", fail: "Rehearse.Shop.Stolen.Fail", look: "Rehearse.Shop.Stolen.Quiet" }),
  Object.freeze({ key: "ledger", title: "Rehearse.Shop.Ledger.Title", ok: "Rehearse.Shop.Ledger.Ok", fail: "Rehearse.Shop.Ledger.Fail", look: "Rehearse.Shop.Ledger.Off" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/** The forge run: a job quoted, started, and finished early by back-dating it. */
const GB_REHEARSAL_FORGE_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Forge.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "quote", title: "Rehearse.Forge.Quote.Title", ok: "Rehearse.Forge.Quote.Ok", fail: "Rehearse.Forge.Quote.Fail", look: "Rehearse.Forge.Quote.None" }),
  Object.freeze({ key: "start", title: "Rehearse.Forge.Start.Title", ok: "Rehearse.Forge.Start.Ok", fail: "Rehearse.Forge.Start.Fail", look: "Rehearse.Forge.Start.Fail" }),
  Object.freeze({ key: "finish", title: "Rehearse.Forge.Finish.Title", ok: "Rehearse.Forge.Finish.Ok", fail: "Rehearse.Forge.Finish.Fail", look: "Rehearse.Forge.Finish.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/** The boards run: a board posted, a poster taken and put back, posters by hand, a bounty paid, news, a pin. */
const GB_REHEARSAL_BOARDS_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Boards.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "post", title: "Rehearse.Boards.Post.Title", ok: "Rehearse.Boards.Post.Ok", fail: "Rehearse.Boards.Post.Fail", look: "Rehearse.Boards.Post.Fail" }),
  Object.freeze({ key: "take", title: "Rehearse.Boards.Take.Title", ok: "Rehearse.Boards.Take.Ok", fail: "Rehearse.Boards.Take.Fail", look: "Rehearse.Boards.Take.Fail" }),
  Object.freeze({ key: "putback", title: "Rehearse.Boards.PutBack.Title", ok: "Rehearse.Boards.PutBack.Ok", fail: "Rehearse.Boards.PutBack.Fail", look: "Rehearse.Boards.PutBack.Fail" }),
  Object.freeze({ key: "write", title: "Rehearse.Boards.Write.Title", ok: "Rehearse.Boards.Write.Ok", fail: "Rehearse.Boards.Write.Fail", look: "Rehearse.Boards.Write.Fail" }),
  Object.freeze({ key: "bounty", title: "Rehearse.Boards.Bounty.Title", ok: "Rehearse.Boards.Bounty.Ok", fail: "Rehearse.Boards.Bounty.Fail", look: "Rehearse.Boards.Bounty.Loud" }),
  Object.freeze({ key: "news", title: "Rehearse.Boards.News.Title", ok: "Rehearse.Boards.News.Ok", fail: "Rehearse.Boards.News.Fail", look: "Rehearse.Boards.News.Fail" }),
  Object.freeze({ key: "pin", title: "Rehearse.Boards.Pin.Title", ok: "Rehearse.Boards.Pin.Ok", fail: "Rehearse.Boards.Pin.Fail", look: "Rehearse.Boards.Pin.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/**
 * The rolls run: a steal and a sale, each through the real picker and the GM's
 * real prompt, and, where Epic Rolls is on, a real Epic Roll that the run rolls
 * and then clicks the finished number of. The two places Steal and Sell broke,
 * and the only run that reaches either.
 */
const GB_REHEARSAL_ROLLS_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Rolls.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Rolls.Stage.NotRun",
    lookPlain: "Rehearse.Rolls.Stage.NotRunPlain" }),
  Object.freeze({ key: "stealPick", title: "Rehearse.Rolls.StealPick.Title", ok: "Rehearse.Rolls.StealPick.Ok", fail: "Rehearse.Rolls.StealPick.Fail", look: "Rehearse.Rolls.StealPick.Fail" }),
  Object.freeze({ key: "stealRoll", title: "Rehearse.Rolls.StealRoll.Title", ok: "Rehearse.Rolls.StealRoll.Ok", fail: "Rehearse.Rolls.Roll.Fail", look: "Rehearse.Rolls.Roll.NoEpic",
    okPlain: "Rehearse.Rolls.StealRoll.OkPlain", failPlain: "Rehearse.Rolls.Roll.FailPlain" }),
  Object.freeze({ key: "sellPick", title: "Rehearse.Rolls.SellPick.Title", ok: "Rehearse.Rolls.SellPick.Ok", fail: "Rehearse.Rolls.SellPick.Fail", look: "Rehearse.Rolls.SellPick.Fail" }),
  Object.freeze({ key: "sellRoll", title: "Rehearse.Rolls.SellRoll.Title", ok: "Rehearse.Rolls.SellRoll.Ok", fail: "Rehearse.Rolls.Roll.Fail", look: "Rehearse.Rolls.Roll.NoEpic",
    okPlain: "Rehearse.Rolls.SellRoll.OkPlain", failPlain: "Rehearse.Rolls.Roll.FailPlain" }),
  Object.freeze({ key: "sellWin", title: "Rehearse.Rolls.SellWin.Title", ok: "Rehearse.Rolls.SellWin.Ok", fail: "Rehearse.Rolls.SellWin.Fail", look: "Rehearse.Rolls.Roll.NoEpic" }),
  Object.freeze({ key: "sellHold", title: "Rehearse.Rolls.SellHold.Title", ok: "Rehearse.Rolls.SellHold.Ok", fail: "Rehearse.Rolls.SellHold.Fail", look: "Rehearse.Rolls.Roll.NoEpic" }),
  Object.freeze({ key: "sale", title: "Rehearse.Rolls.Sale.Title", ok: "Rehearse.Rolls.Sale.Ok", fail: "Rehearse.Rolls.Sale.Fail", look: "Rehearse.Rolls.Sale.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/**
 * The rare parts run: a dragon planted, its heart and eye offered at their own
 * DCs, the heart cut with its record of the dragon, another heart spoiled and
 * a third warned of, one preserved at a magic shop, the amulet crafted and
 * finished, and its resistance read off the sheet. No fight is made.
 */
const GB_REHEARSAL_RARE_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Rare.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "offer", title: "Rehearse.Rare.Offer.Title", ok: "Rehearse.Rare.Offer.Ok", fail: "Rehearse.Rare.Offer.Fail", look: "Rehearse.Rare.Offer.Off" }),
  Object.freeze({ key: "cut", title: "Rehearse.Rare.Cut.Title", ok: "Rehearse.Rare.Cut.Ok", fail: "Rehearse.Rare.Cut.Fail", look: "Rehearse.Rare.Cut.Fail" }),
  Object.freeze({ key: "spoil", title: "Rehearse.Rare.Spoil.Title", ok: "Rehearse.Rare.Spoil.Ok", fail: "Rehearse.Rare.Spoil.Fail", look: "Rehearse.Rare.Spoil.Fail" }),
  Object.freeze({ key: "preserve", title: "Rehearse.Rare.Preserve.Title", ok: "Rehearse.Rare.Preserve.Ok", fail: "Rehearse.Rare.Preserve.Fail", look: "Rehearse.Rare.Preserve.Fail" }),
  Object.freeze({ key: "craft", title: "Rehearse.Rare.Craft.Title", ok: "Rehearse.Rare.Craft.Ok", fail: "Rehearse.Rare.Craft.Fail", look: "Rehearse.Rare.Craft.Fail" }),
  Object.freeze({ key: "finish", title: "Rehearse.Forge.Finish.Title", ok: "Rehearse.Forge.Finish.Ok", fail: "Rehearse.Forge.Finish.Fail", look: "Rehearse.Forge.Finish.Fail" }),
  Object.freeze({ key: "sheet", title: "Rehearse.Rare.Sheet.Title", ok: "Rehearse.Rare.Sheet.Ok", fail: "Rehearse.Rare.Sheet.Fail", look: "Rehearse.Rare.Sheet.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/** The Appraiser run: a throwaway trader's unpriced things, priced from each source. */
const GB_REHEARSAL_APPRAISE_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Appraise.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "price", title: "Rehearse.Appraise.Price.Title", ok: "Rehearse.Appraise.Price.Ok", fail: "Rehearse.Appraise.Price.Fail", look: "Rehearse.Appraise.Price.Fail" }),
  Object.freeze({ key: "wait", title: "Rehearse.Appraise.Wait.Title", ok: "Rehearse.Appraise.Wait.Ok", fail: "Rehearse.Appraise.Wait.Fail", look: "Rehearse.Appraise.Wait.Fail" }),
  Object.freeze({ key: "needs", title: "Rehearse.Appraise.Needs.Title", ok: "Rehearse.Appraise.Needs.Ok", fail: "Rehearse.Appraise.Needs.Fail", look: "Rehearse.Appraise.Needs.Fail" }),
  Object.freeze({ key: "undo", title: "Rehearse.Appraise.Undo.Title", ok: "Rehearse.Appraise.Undo.Ok", fail: "Rehearse.Appraise.Undo.Fail", look: "Rehearse.Appraise.Undo.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/**
 * The Scribing run: a spell from the world's own pack made into a scroll by
 * dnd5e, in memory, the way the Workbench makes one; and the world's rules
 * for it. Nothing is created.
 */
const GB_REHEARSAL_SCRIBE_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Scribe.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "build", title: "Rehearse.Scribe.Build.Title", ok: "Rehearse.Scribe.Build.Ok", fail: "Rehearse.Scribe.Build.Fail", look: "Rehearse.Scribe.Build.Fail" }),
  Object.freeze({ key: "cost", title: "Rehearse.Scribe.Cost.Title", ok: "Rehearse.Scribe.Cost.Ok", fail: "Rehearse.Scribe.Cost.Fail", look: "Rehearse.Scribe.Cost.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/**
 * The Study run's steps (v0.128.0), in the order it plays them: a missed
 * study's wait and a long rest first, while there is still everything to
 * learn (found live: a creature with one tier was all learned by the climb,
 * leaving nothing to miss on), then the climb, then Stop.
 */
const GB_REHEARSAL_STUDY_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Study.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Study.Stage.Look" }),
  Object.freeze({ key: "rest", title: "Rehearse.Study.Rest.Title", ok: "Rehearse.Study.Rest.Ok", fail: "Rehearse.Study.Rest.Fail", look: "Rehearse.Study.Rest.Fail" }),
  Object.freeze({ key: "longrest", title: "Rehearse.Study.LongRest.Title", ok: "Rehearse.Study.LongRest.Ok", fail: "Rehearse.Study.LongRest.Fail", look: "Rehearse.Study.LongRest.Fail" }),
  Object.freeze({ key: "fumble", title: "Rehearse.Study.Fumble.Title", ok: "Rehearse.Study.Fumble.Ok", fail: "Rehearse.Study.Fumble.Fail", look: "Rehearse.Study.Fumble.Fail" }),
  Object.freeze({ key: "climb", title: "Rehearse.Study.Climb.Title", ok: "Rehearse.Study.Climb.Ok", fail: "Rehearse.Study.Climb.Fail", look: "Rehearse.Study.Climb.Look" }),
  Object.freeze({ key: "stop", title: "Rehearse.Study.Stop.Title", ok: "Rehearse.Study.Stop.Ok", fail: "Rehearse.Study.Stop.Fail", look: "Rehearse.Study.Stop.Look" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/**
 * The first roll of a climb: a tier learned, and, with more to learn, the
 * question asked and kept on the character. Nothing to study is a look, not a
 * failure: a world can have nothing discoverable.
 *
 * @param {{learned: number, tiers: number, saved?: boolean, asked?: boolean}} facts
 */
function gbJudgeStudyClimb({ learned = 0, tiers = 0, saved = false, asked = false } = {}) {
  if (!tiers) return gbStepVerdict(GB_DIAG_LOOK, { tiers });
  const ok = learned > 0 && (tiers < 2 || (saved && asked));
  // Counted, so one tier reads in the singular: no question is asked of it.
  return gbStepVerdict(ok ? GB_DIAG_OK : GB_DIAG_FAIL, { learned, tiers, count: tiers });
}

/** Stop: the question cleared, a card naming what was learned, and no wait for a long rest. One tier asks no question: a look. */
function gbJudgeStudyStop({ asked = true, cleared = false, carded = false, rested = false } = {}) {
  if (!asked) return gbStepVerdict(GB_DIAG_LOOK);
  return gbStepVerdict(cleared && carded && !rested ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** A miss: the creature's parts wait for a long rest, and a fresh press is refused unrolled. Off in this world, a look. */
function gbJudgeStudyRest({ on = true, rested = false, refused = false } = {}) {
  if (!on) return gbStepVerdict(GB_DIAG_LOOK);
  return gbStepVerdict(rested && refused ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** A long rest: dnd5e's rest listened to, and the wait lifted. */
function gbJudgeStudyLongRest({ hooked = false, lifted = false } = {}) {
  return gbStepVerdict(hooked && lifted ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** Every run, by the name its button carries. */
/**
 * The Unidentified loot run: a throwaway pile holding one of each kind of
 * thing (an uncommon cloak, a common potion, a plain +1 sword, a harvested
 * part, a dagger), its magic hidden by a GM's press; a cloak arriving later
 * hidden while one the party had learned stays learned; and a shop never.
 */
const GB_REHEARSAL_UNID_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Unid.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Stage.Fail" }),
  Object.freeze({ key: "veil", title: "Rehearse.Unid.Veil.Title", ok: "Rehearse.Unid.Veil.Ok", fail: "Rehearse.Unid.Veil.Fail", look: "Rehearse.Unid.Veil.Fail" }),
  Object.freeze({ key: "arrived", title: "Rehearse.Unid.Arrived.Title", ok: "Rehearse.Unid.Arrived.Ok", fail: "Rehearse.Unid.Arrived.Fail", look: "Rehearse.Unid.Arrived.Fail" }),
  Object.freeze({ key: "shop", title: "Rehearse.Unid.Shop.Title", ok: "Rehearse.Unid.Shop.Ok", fail: "Rehearse.Unid.Shop.Fail", look: "Rehearse.Unid.Shop.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

/**
 * The By hand run: a rare craft by the character's own hand, its work check
 * handed in rather than rolled: met, missed, and a natural 1, on whichever
 * clock the world keeps.
 */
const GB_REHEARSAL_HAND_STEPS = Object.freeze([
  Object.freeze({ key: "stage", title: "Rehearse.Stage.Title", ok: "Rehearse.Hand.Stage.Ok", fail: "Rehearse.Stage.Fail", look: "Rehearse.Hand.Stage.Look" }),
  Object.freeze({ key: "met", title: "Rehearse.Hand.Met.Title", ok: "Rehearse.Hand.Met.Ok", fail: "Rehearse.Hand.Met.Fail", look: "Rehearse.Hand.Met.Fail" }),
  Object.freeze({ key: "slow", title: "Rehearse.Hand.Slow.Title", ok: "Rehearse.Hand.Slow.Ok", fail: "Rehearse.Hand.Slow.Fail", look: "Rehearse.Hand.Slow.Fail" }),
  Object.freeze({ key: "ruined", title: "Rehearse.Hand.Ruined.Title", ok: "Rehearse.Hand.Ruined.Ok", fail: "Rehearse.Hand.Ruined.Fail", look: "Rehearse.Hand.Ruined.Fail" }),
  Object.freeze({ key: "cleanup", title: "Rehearse.Cleanup.Title", ok: "Rehearse.Cleanup.Ok", fail: "Rehearse.Cleanup.Fail", look: "Rehearse.Cleanup.Fail" })
]);

const GB_REHEARSAL_RUNS = Object.freeze({
  harvest: GB_REHEARSAL_STEPS,
  shopping: GB_REHEARSAL_SHOPPING_STEPS,
  forge: GB_REHEARSAL_FORGE_STEPS,
  boards: GB_REHEARSAL_BOARDS_STEPS,
  rolls: GB_REHEARSAL_ROLLS_STEPS,
  rare: GB_REHEARSAL_RARE_STEPS,
  appraiser: GB_REHEARSAL_APPRAISE_STEPS,
  scribe: GB_REHEARSAL_SCRIBE_STEPS,
  study: GB_REHEARSAL_STUDY_STEPS,
  unid: GB_REHEARSAL_UNID_STEPS,
  hand: GB_REHEARSAL_HAND_STEPS
});

/** The things hidden, against the ones that should be: names, in any order. */
function gbJudgeVeil({ veiled = [], expected = [] } = {}) {
  const got = [...veiled].sort();
  const want = [...expected].sort();
  const same = got.length === want.length && got.every((n, i) => n === want[i]);
  return gbStepVerdict(same ? GB_DIAG_OK : GB_DIAG_FAIL, { got: got.join(", "), want: want.join(", ") });
}

/** A thing just arrived is hidden; one the party had learned stays learned. */
function gbJudgeVeilArrived({ fresh = false, learned = false } = {}) {
  return gbStepVerdict(fresh && learned ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** A shopkeeper knows what they sell: nothing of a shop's is hidden. */
function gbJudgeVeilShop({ veiled = 0 } = {}) {
  return gbStepVerdict(veiled === 0 ? GB_DIAG_OK : GB_DIAG_FAIL, { count: veiled });
}

/** Met: on the clock the job as quoted; off it, made at once. */
function gbJudgeHandMet({ clock = true, recorded = false, days = 0, expectedDays = 0, made = false } = {}) {
  const ok = clock ? recorded && days === expectedDays : made;
  return gbStepVerdict(ok ? GB_DIAG_OK : GB_DIAG_FAIL, { days, expected: expectedDays });
}

/** The runs an SW5E world has (0.137.0): the rest rehearse harvesting and crafting, off there. */
const GB_SW5E_REHEARSAL_RUNS = Object.freeze(["shopping", "boards", "rolls"]);

/**
 * The Rehearsal's runs for this world, in GB_REHEARSAL_RUNS' order: none that
 * tests a part this world does not play (GB_PLAYS_RUNS, 0.140.0).
 * @param {{sw5e?: boolean, plays?: (id: string) => boolean}} world
 * @returns {string[]}
 */
function gbRehearsalRunsFor({ sw5e = false, plays = () => true } = {}) {
  return Object.keys(GB_REHEARSAL_RUNS).filter(key => (!sw5e || GB_SW5E_REHEARSAL_RUNS.includes(key)) && (typeof gbPlaysRunShown !== "function" || gbPlaysRunShown(key, plays)));
}

/**
 * Missed: on the clock half again as long (rounded up); off it, nothing made, paid
 * or taken. Only when a start was attempted: off the clock, no start at all looks
 * exactly like a miss that took nothing (review, 0.129.0).
 */
function gbJudgeHandSlow({ clock = true, attempted = false, recorded = false, days = 0, expectedDays = 0, paidGp = 0, used = 0 } = {}) {
  const slower = Math.ceil(Math.max(1, expectedDays) * 1.5);
  const ok = attempted && (clock ? recorded && days === slower : !recorded && paidGp === 0 && used === 0);
  return gbStepVerdict(ok ? GB_DIAG_OK : GB_DIAG_FAIL, { days, expected: slower });
}

/** A natural 1: the key part alone lost, nothing paid, nothing begun. */
function gbJudgeHandRuined({ keyLost = 0, otherUsed = 0, paidGp = 0, recorded = false } = {}) {
  const ok = keyLost === 1 && otherUsed === 0 && paidGp === 0 && !recorded;
  return gbStepVerdict(ok ? GB_DIAG_OK : GB_DIAG_FAIL, { lost: keyLost, other: otherUsed });
}

/** Study's natural 1: one unit ruined, nothing learned, and the parts resting when resting is on. */
function gbJudgeStudyFumble({ ruined = 0, learned = 0, rested = false, on = true } = {}) {
  const ok = ruined === 1 && learned === 0 && (!on || rested);
  return gbStepVerdict(ok ? GB_DIAG_OK : GB_DIAG_FAIL, { ruined });
}

/**
 * Run them all: per run, its worst status, its counts, and each failing
 * step's title and why, in GB_REHEARSAL_RUNS' order for the runs given.
 *
 * @param {Object<string, object>} all  each run's results, by run key
 * @returns {Array<{key: string, worst: string, counts: object, failing: Array<{title: string, why: string}>}>}
 */
function gbRehearsalSummary(all = {}, { plays = () => true } = {}) {
  return Object.keys(GB_REHEARSAL_RUNS).filter(key => all?.[key]).map(key => {
    const report = gbRehearsalReport(all[key], { finished: true, run: key, plays });
    return {
      key,
      worst: report.worst,
      counts: report.counts,
      failing: report.rows.filter(r => r.status === GB_DIAG_FAIL).map(r => ({ title: r.title, why: r.why }))
    };
  });
}

/** One step's verdict: a status, and the numbers its sentence needs. */
function gbStepVerdict(status, data = {}) {
  return { status, data };
}

/**
 * dnd5e made a scroll of the spell: named, and with something to cast.
 *
 * @param {{spell: string, scroll: object|null}} facts
 */
function gbJudgeScribeBuild({ spell = "", scroll = null } = {}) {
  const activities = scroll?.system?.activities;
  const count = activities ? (typeof activities.size === "number" ? activities.size : Object.keys(activities).length) : 0;
  return gbStepVerdict(scroll?.name && count > 0 ? GB_DIAG_OK : GB_DIAG_FAIL, { spell: String(spell), scroll: String(scroll?.name ?? "") });
}

/**
 * Every item priced as expected: the gp and the source, item by item.
 *
 * @param {{expected: Array<{name, gp, source}>, got: Array<{name, gp, source}>}} facts
 */
function gbJudgeAppraisal({ expected = [], got = [] } = {}) {
  const hit = (e) => got.some(g => g?.name === e.name && g?.source === e.source && Math.abs((Number(g?.gp) || 0) - (Number(e.gp) || 0)) < 0.001);
  const missing = expected.filter(e => !hit(e));
  const fine = expected.length > 0 && !missing.length;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, {
    list: expected.map(e => `${e.name} (${e.source})`).join(", "),
    missing: missing.map(e => `${e.name} (${e.source}, ${e.gp} ${gbCoinWord()})`).join(", ")
  });
}

/** An item the Appraiser should have left as it found it, and listed: true or not. */
function gbJudgeAppraiseKept({ kept = false } = {}) {
  return gbStepVerdict(kept ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * The harvest call: posted for the body, and to the GM alone. Null when the
 * GM has turned the call off, which is a choice, not a fault.
 *
 * @param {{enabled: boolean, found: boolean, whispered: boolean}} facts
 */
function gbJudgeCall({ enabled = true, found = false, whispered = false } = {}) {
  if (!enabled) return gbStepVerdict(GB_DIAG_LOOK);
  return gbStepVerdict(found && whispered ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * A helped roll: dnd5e was asked for advantage, so the dice it rolled must
 * keep the higher of two: "2d20kh" up to dnd5e 5.2, "1d20adv" from 5.3 (two
 * rolled, the higher kept; found on a 5.3 copy, 0.144.0). No formula at all
 * is a roll that never came back, which is another module holding it rather
 * than this one failing.
 *
 * @param {string|null} formula
 */
function gbJudgeAdvantage(formula) {
  if (!formula) return gbStepVerdict(GB_DIAG_LOOK);
  return gbStepVerdict(/d20(?:kh|adv)/i.test(String(formula)) ? GB_DIAG_OK : GB_DIAG_FAIL, { formula: String(formula) });
}

/**
 * The cut: every part picked came away (the total is set high enough to beat
 * them all), and the card names the helper.
 *
 * @param {{offered: number, made: number, helperNamed: boolean}} facts
 */
function gbJudgeHarvest({ offered = 0, made = 0, helperNamed = false } = {}) {
  const data = { count: made, offered };
  if (!(offered > 0) || made !== offered) return gbStepVerdict(GB_DIAG_FAIL, data);
  return gbStepVerdict(helperNamed ? GB_DIAG_OK : GB_DIAG_LOOK, data);
}

/**
 * One try per part, and one harvest at a time: pressing again takes nothing,
 * and two presses at once take one set between them.
 *
 * @param {{again: number, raced: number[], set: number}} facts
 */
function gbJudgeOnce({ again = 0, raced = [], set = 0 } = {}) {
  const got = (raced ?? []).map(n => Number(n) || 0);
  const winners = got.filter(n => n > 0);
  const fine = again === 0 && set > 0 && winners.length === 1 && winners[0] === set;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, { again, count: got.reduce((a, b) => a + b, 0), set });
}

/**
 * The right tool: the character's proficiency is read, and a part that tool
 * works is easier by the stated amount. No such part on the body says more
 * about the harvest table than about tools, so it is a look, not a failure.
 *
 * @param {{proficient: boolean, toolPart: boolean, before: number|null, after: number|null, by: number}} facts
 */
function gbJudgeTools({ proficient = false, toolPart = false, before = null, after = null, by = 0 } = {}) {
  if (!toolPart) return gbStepVerdict(GB_DIAG_LOOK);
  const fine = proficient && Number.isFinite(before) && Number.isFinite(after) &&
    after === Math.max(1, before - by);
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, { before, after });
}

/**
 * Salvage by hand with a helper: the tool check kept the higher die, the
 * armour went, and what came of it is what the total earned.
 *
 * @param {{formula: string|null, gone: boolean, got: number, expected: number}} facts
 */
function gbJudgeSalvage({ formula = null, gone = false, got = 0, expected = 0 } = {}) {
  const roll = gbJudgeAdvantage(formula);
  const data = { count: got, expected, formula: formula ?? "" };
  if (!gone || got !== expected || roll.status === GB_DIAG_FAIL) return gbStepVerdict(GB_DIAG_FAIL, data);
  return gbStepVerdict(roll.status, data);
}

/**
 * The shop that asked for a hide hears of it, and stops asking once it is
 * found.
 *
 * @param {{hadPart: boolean, heard: boolean, met: boolean, stillListed: boolean}} facts
 */
function gbJudgeWants({ hadPart = false, heard = false, met = false, stillListed = true } = {}) {
  if (!hadPart) return gbStepVerdict(GB_DIAG_LOOK);
  return gbStepVerdict(heard && met && !stillListed ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * A purchase: the thing arrived, and the purse went down by its price.
 *
 * @param {{got: boolean, paidGp: number, priceGp: number}} facts
 */
function gbJudgeBuy({ got = false, paidGp = 0, priceGp = 0 } = {}) {
  const fine = got && priceGp > 0 && Math.abs((Number(paidGp) || 0) - priceGp) < 0.01;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, { paid: Math.round((Number(paidGp) || 0) * 100) / 100, price: priceGp });
}

/**
 * The campaign's market ledger: a rehearsal's trades are not the campaign's,
 * so it must not have grown. Off in settings is a choice.
 *
 * @param {{keeping: boolean, before: number, after: number}} facts
 */
function gbJudgeLedger({ keeping = true, before = 0, after = 0 } = {}) {
  if (!keeping) return gbStepVerdict(GB_DIAG_LOOK);
  return gbStepVerdict(before === after ? GB_DIAG_OK : GB_DIAG_FAIL, { count: Math.max(0, after - before) });
}

/**
 * A taken poster holds: the claim was written, and someone else selling the
 * wanted thing got no premium and did not use the want up.
 *
 * @param {{claimed: boolean, card: boolean, met: boolean}} facts
 */
function gbJudgeClaimHold({ claimed = false, card = false, met = false } = {}) {
  return gbStepVerdict(claimed && !card && !met ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * Selling the shop what it wants: the want is found, and the GM is told of
 * the premium, quietly.
 *
 * @param {{card: boolean, met: boolean, whispered: boolean}} facts
 */
function gbJudgeWantSale({ card = false, met = false, whispered = false } = {}) {
  if (!card || !met) return gbStepVerdict(GB_DIAG_FAIL);
  return gbStepVerdict(whispered ? GB_DIAG_OK : GB_DIAG_LOOK);
}

/**
 * A haggle: the price came down to what the outcome said, by exactly the
 * rung's percentage (within the one copper a split can cost), and a reset put
 * it back where it started.
 *
 * Judged against the percentage as well as the module's own figure: whole-gold
 * rounding once made 10% off a 15 gp sword 14 gp, and "the price is what the
 * module worked out" passed it.
 *
 * @param {{before: number, during: number, expected: number, after: number, discount?: number}} facts
 */
function gbJudgeHaggle({ before = 0, during = 0, expected = 0, after = 0, discount = null, step = 0.01 } = {}) {
  // Exact to the coin the world counts in: half a copper, or in an SW5E world
  // half a credit (found live, 0.139.2: 10% off 15 cr is 13 cr, not 13.5).
  const exact = discount == null || Math.abs(before * (1 - discount) - during) <= Math.max(0.005, (Number(step) || 0.01) / 2) + 1e-9;
  const fine = during === expected && during < before && after === before && exact;
  const off = before > 0 ? `${Math.round((1 - during / before) * 1000) / 10}%` : "";
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, { before, during, after, off });
}

/**
 * Stolen goods at the shop they were stolen from: refused, so the thing stays
 * with the thief and no money moves. The refusal card is the scene; without
 * it the refusal still worked.
 *
 * @param {{kept: boolean, paid: boolean, card: boolean}} facts
 */
function gbJudgeStolen({ kept = false, paid = false, card = false } = {}) {
  if (!kept || paid) return gbStepVerdict(GB_DIAG_FAIL);
  return gbStepVerdict(card ? GB_DIAG_OK : GB_DIAG_LOOK);
}

/**
 * The smithy quotes a job for a stack of hides. None at all is the recipe
 * journal's doing, which is a look, not a fault.
 *
 * @param {{rows: number, startable: number}} facts
 */
function gbJudgeQuote({ rows = 0, startable = 0 } = {}) {
  if (!rows) return gbStepVerdict(GB_DIAG_LOOK);
  return gbStepVerdict(startable > 0 ? GB_DIAG_OK : GB_DIAG_FAIL, { count: startable });
}

/**
 * A job started: paid for, the parts used, and on the ledger, due later.
 *
 * @param {{paidGp: number, feeGp: number, used: number, need: number, recorded: boolean}} facts
 */
function gbJudgeStart({ paidGp = 0, feeGp = 0, used = 0, need = 0, recorded = false } = {}) {
  const fine = recorded && used === need && need > 0 && Math.abs((Number(paidGp) || 0) - (Number(feeGp) || 0)) < 0.01;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, { fee: feeGp, need, count: need });
}

/**
 * A job finished early: that one job and no other was resolved, marked done,
 * and the thing it made is in the character's pack.
 *
 * @param {{resolved: number, done: boolean, made: string}} facts
 */
function gbJudgeFinish({ resolved = 0, done = false, made = "" } = {}) {
  return gbStepVerdict(resolved === 1 && done && made ? GB_DIAG_OK : GB_DIAG_FAIL, { item: made });
}

/**
 * A dragon's rare parts offered: its heart at least, each harder than the
 * common parts' shared DC. Rare parts switched off is the GM's choice.
 *
 * @param {{enabled: boolean, parts: string[], rareDcs: number[], commonDc: number}} facts
 */
function gbJudgeRareOffer({ enabled = true, parts = [], rareDcs = [], commonDc = 0 } = {}) {
  if (!enabled) return gbStepVerdict(GB_DIAG_LOOK);
  const fine = parts.includes("Heart") && rareDcs.length === parts.length && rareDcs.every(dc => Number(dc) > Number(commonDc));
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, { parts: parts.join(", ") });
}

/**
 * The heart cut: in the pack, with its record of the dragon (what its item is
 * built from) and the time it was cut (what spoiling counts from).
 *
 * @param {{made: boolean, snapshot: boolean, cutAt: boolean}} facts
 */
function gbJudgeRareCut({ made = false, snapshot = false, cutAt = false } = {}) {
  return gbStepVerdict(made && snapshot && cutAt ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * Spoiling: an overdue heart spoiled and says so; one due tomorrow whispered
 * of exactly once over two sweeps; nothing outside the run touched.
 *
 * @param {{spoiled: boolean, line: boolean, warned: boolean, whispers: number, others: number}} facts
 */
function gbJudgeSpoil({ spoiled = false, line = false, warned = false, whispers = 0, others = 0 } = {}) {
  return gbStepVerdict(spoiled && line && warned && whispers === 1 && others === 0 ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * A heart preserved at a shop: its fee paid, marked preserved, its
 * description saying so.
 *
 * @param {{paidGp: number, feeGp: number, preserved: boolean, line: boolean}} facts
 */
function gbJudgePreserve({ paidGp = 0, feeGp = 0, preserved = false, line = false } = {}) {
  const paid = Number(feeGp) > 0 && Math.abs((Number(paidGp) || 0) - Number(feeGp)) < 0.01;
  return gbStepVerdict(paid && preserved && line ? GB_DIAG_OK : GB_DIAG_FAIL, { fee: feeGp });
}

/**
 * A rare craft started: quoted, paid for, the organ and the commons it named
 * used, and on the commissions ledger.
 *
 * @param {{quoted: boolean, paidGp: number, feeGp: number, rareUsed: number, commonUsed: number, commonNeed: number, recorded: boolean}} facts
 */
function gbJudgeRareStart({ quoted = true, paidGp = 0, feeGp = 0, rareUsed = 0, commonUsed = 0, commonNeed = 0, recorded = false } = {}) {
  const fine = quoted && recorded && rareUsed === 1 && commonNeed > 0 && commonUsed === commonNeed
    && Math.abs((Number(paidGp) || 0) - (Number(feeGp) || 0)) < 0.01;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, { fee: feeGp, need: commonNeed, count: commonNeed });
}

/**
 * The amulet worn and attuned, and the character resisting its element.
 *
 * @param {{worn: boolean, element: string, resists: boolean, item: string}} facts
 */
function gbJudgeSheet({ worn = false, element = "", resists = false, item = "" } = {}) {
  return gbStepVerdict(worn && resists ? GB_DIAG_OK : GB_DIAG_FAIL, { item, element });
}

/**
 * A board posted: it exists, players can read it, and Foundry kept what the
 * page needs when it saved it (the posters, their pictures, their links).
 *
 * @param {{made: boolean, readable: boolean, posters: number, pictures: number, links: number}} facts
 */
function gbJudgePost({ made = false, readable = false, posters = 0, pictures = 0, links = 0 } = {}) {
  return gbStepVerdict(made && readable && posters > 0 && pictures > 0 && links > 0 ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** A poster taken: the claim written, and the board stamped on its own. */
function gbJudgeTake({ claimed = false, stamped = false } = {}) {
  return gbStepVerdict(claimed && stamped ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** A poster put back: the claim gone, and the stamp with it. */
function gbJudgePutBack({ released = false, stampGone = false } = {}) {
  return gbStepVerdict(released && stampGone ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** Posters by hand: a notice and a bounty on the page, the bounty with Turn in. */
function gbJudgeWrite({ notice = false, bounty = false, turnIn = false } = {}) {
  return gbStepVerdict(notice && bounty && turnIn ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * A bounty paid on proof: the GM's card came and was whispered, the reward is
 * what the proof comes to, the proof is kept and marked, and the same proof
 * finds nothing a second time.
 *
 * @param {{card: boolean, whispered: boolean, paid: boolean, got: number, expected: number, kept: boolean, again: number}} facts
 */
function gbJudgeBountyPaid({ card = false, whispered = false, paid = false, got = 0, expected = 0, kept = false, again = -1 } = {}) {
  const data = { got: Math.round((Number(got) || 0) * 100) / 100, expected };
  if (!card || !paid || Math.abs(data.got - expected) >= 0.01 || !kept || again !== 0) return gbStepVerdict(GB_DIAG_FAIL, data);
  return gbStepVerdict(whispered ? GB_DIAG_OK : GB_DIAG_LOOK, data);
}

/** Market news: the line reached the board. */
function gbJudgeNews({ line = false } = {}) {
  return gbStepVerdict(line ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/** A pin on the map that opens the board. */
function gbJudgePin({ pinned = false, opens = false } = {}) {
  return gbStepVerdict(pinned && opens ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * A pick: the item was on the list, and choosing it reached the GM's prompt,
 * which names it. v0.80.0's Sell listed the item, took the choice, and then
 * did nothing at all.
 *
 * @param {{listed: boolean, prompted: boolean, named: boolean}} facts
 */
function gbJudgePick({ listed = false, prompted = false, named = false } = {}) {
  return gbStepVerdict(listed && prompted && named ? GB_DIAG_OK : GB_DIAG_FAIL);
}

/**
 * One check, one roll: the dice were rolled once, a click on the finished
 * number made no second roll, and the card says the number the Epic Roll
 * showed. Without Epic Rolls there is no ceremony to check, which is a fact
 * about the world rather than a fault.
 *
 * @param {{epic: boolean, shown: number|null, total: number|null, rolls: number}} facts
 */
function gbJudgeOneRoll({ epic = true, plain = false, shown = null, total = null, rolls = 0 } = {}) {
  if (!epic) return gbStepVerdict(GB_DIAG_LOOK);
  const number = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const s = number(shown);
  const t = number(total);
  // Rolled in dnd5e's own window where Epic Rolls is off (0.139.2): said so on the row.
  const data = { shown: Number.isFinite(s) ? s : "?", total: Number.isFinite(t) ? t : "?", rolls: Number(rolls) || 0,
    ...(plain ? { plain: true } : {}) };
  const fine = Number.isFinite(s) && Number.isFinite(t) && s === t && data.rolls === 1;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, data);
}

/**
 * A won haggle over a sale: the offer climbed exactly one rung, to what that
 * rung is worth, and the counter shows it.
 *
 * @param {{epic: boolean, rung: number, gp: number, expected: number, shown: boolean}} facts
 */
function gbJudgeClimb({ epic = true, rung = 0, gp = 0, expected = 0, shown = false } = {}) {
  if (!epic) return gbStepVerdict(GB_DIAG_LOOK);
  const data = { gp: Number(gp) || 0, expected: Number(expected) || 0 };
  const fine = rung === 1 && data.expected > 0 && Math.abs(data.gp - data.expected) < 0.01 && shown;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, data);
}

/**
 * A missed haggle over a sale: taken on one roll, the offer where it stood, the
 * haggling over it done, the shop done haggling for the day, and no Haggle
 * button left on the counter. Whether the sale still goes through is the next
 * step's to judge.
 *
 * @param {object} facts  gbJudgeOneRoll's, and {gp, expected, done, locked, haggleOffered}
 */
function gbJudgeHold({ epic = true, plain = false, shown = null, total = null, rolls = 0, gp = 0, expected = 0,
                       done = false, locked = false, haggleOffered = true } = {}) {
  if (!epic) return gbStepVerdict(GB_DIAG_LOOK);
  const one = gbJudgeOneRoll({ epic, plain, shown, total, rolls });
  const data = { ...one.data, gp: Number(gp) || 0, expected: Number(expected) || 0 };
  const fine = one.status === GB_DIAG_OK && data.expected > 0 && Math.abs(data.gp - data.expected) < 0.01
    && done && locked && !haggleOffered;
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, data);
}

/**
 * A sale taken at the counter: the item left the pack, reached the shop's
 * shelf, the offer arrived in the seller's coins, and the shop's purse paid it.
 *
 * @param {{gone: boolean, shelved: boolean, paid: number, charged: number, expected: number}} facts
 */
function gbJudgeSale({ gone = false, shelved = false, paid = 0, charged = 0, expected = 0 } = {}) {
  const near = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.01;
  const data = { gp: Math.round((Number(paid) || 0) * 100) / 100, expected: Number(expected) || 0 };
  const fine = gone && shelved && data.expected > 0 && near(paid, expected) && near(charged, expected);
  return gbStepVerdict(fine ? GB_DIAG_OK : GB_DIAG_FAIL, data);
}

/**
 * The report so far. A step with no verdict is waiting while the run goes on
 * and was not reached once it has stopped (the run gives up on a step whose
 * set-up failed, not on the whole thing).
 *
 * @param {Object<string, {status: string, data?: object}>} results
 * @param {{finished?: boolean, run?: string, plays?: (id: string) => boolean}} [opts]  run: which of
 *   GB_REHEARSAL_RUNS; plays: what this world plays, whose steps are left out where a part is off (0.140.0)
 * @returns {{rows: object[], counts: object, worst: string, finished: boolean}}
 */
function gbRehearsalReport(results = {}, { finished = false, run = "harvest", plays = () => true } = {}) {
  const counts = { ok: 0, look: 0, fail: 0, waiting: 0 };
  const steps = (GB_REHEARSAL_RUNS[run] ?? GB_REHEARSAL_STEPS).filter(step => typeof gbPlaysStepShown !== "function" || gbPlaysStepShown(run, step.key, plays));
  const rows = steps.map(step => {
    const got = results?.[step.key];
    let status = got?.status ?? (finished ? GB_DIAG_LOOK : GB_REHEARSAL_WAITING);
    if (![GB_DIAG_OK, GB_DIAG_LOOK, GB_DIAG_FAIL, GB_REHEARSAL_WAITING].includes(status)) status = GB_DIAG_FAIL;
    counts[status]++;
    // A step rolled in dnd5e's own window has its own words where it keeps them (0.139.2).
    const plain = !!got?.data?.plain;
    const detail = !got ? (finished ? "Rehearse.NotReached" : "Rehearse.Waiting")
      : status === GB_DIAG_OK ? (plain && step.okPlain) || step.ok
        : status === GB_DIAG_LOOK ? (plain && step.lookPlain) || step.look : (plain && step.failPlain) || step.fail;
    return { key: step.key, status, title: step.title, detail, data: got?.data ?? {}, why: got?.why ?? "" };
  });
  return {
    rows,
    counts,
    finished,
    worst: counts.fail ? GB_DIAG_FAIL : counts.look ? GB_DIAG_LOOK : GB_DIAG_OK
  };
}

Object.assign(globalThis, {
  GB_DIAG_OK, GB_DIAG_LOOK, GB_DIAG_FAIL, GB_DIAG_CHECKS, GB_REHEARSAL_APPRAISE_STEPS,
  GB_REHEARSAL_SCRIBE_STEPS, GB_REHEARSAL_WAITING, GB_REHEARSAL_STEPS, GB_REHEARSAL_SHOPPING_STEPS,
  GB_REHEARSAL_FORGE_STEPS, GB_REHEARSAL_RUNS, GB_REHEARSAL_RARE_STEPS, GB_REHEARSAL_BOARDS_STEPS,
  GB_REHEARSAL_ROLLS_STEPS, GB_EPIC_ROLLS_TESTED, GB_REHEARSAL_STUDY_STEPS, GB_REHEARSAL_UNID_STEPS,
  GB_REHEARSAL_HAND_STEPS
});

(globalThis.GB_RAN ??= new Set()).add("scripts/diagnose.js");
