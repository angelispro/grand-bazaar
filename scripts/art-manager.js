/**
 * grand-bazaar | art-manager.js
 *
 * One window for merchant art: what you have, where it goes, and applying it to
 * the shops you already built.
 *
 * This exists because the folder feature had a hole in it. Art only ever
 * reached shops created after the files went in, and the folders had to be made
 * by hand with no hint anywhere that they were wanted or what to call them. A
 * GM with a world already full of merchants got nothing, and no explanation.
 *
 * So the panel answers three questions in one place: which trades have art,
 * which shops are waiting for some, and what happens if I press the button.
 */

const { ApplicationV2: GBArtAppV2, HandlebarsApplicationMixin: GBArtHbs } = foundry.applications.api;

/**
 * Make the art folders, one per trade.
 *
 * Nothing tells a GM these folders are wanted, or what they must be called, and
 * a mistyped folder name fails silently: the scan finds nothing and every shop
 * quietly keeps its theme icon. Creating them removes the guessing.
 *
 * @returns {Promise<{made: string[], existing: string[], failed: string[]}>}
 */
async function gbCreateArtFolders() {
  const picker = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
  const made = [];
  const existing = [];
  const failed = [];

  // The root first: creating a child before its parent fails on every backend.
  // This world's own folders. The shared library is left alone: it may be
  // full of a previous campaign's art and is not ours to reorganise.
  const world = gbWorldId();
  const wanted = [GB_ART_ROOT, ...(world ? [`${GB_ART_ROOT}/${gbArtSegment(world)}`] : []),
                  ...gbAllThemes(gbSetting("themeOverrides", {})).map(t => gbArtFolder(t.id, world)).filter(Boolean)];

  for (const path of wanted) {
    try {
      await picker.createDirectory("data", path);
      made.push(path);
    } catch (err) {
      // "EEXIST" is the expected answer on a second run, and is not a failure.
      if (/exist/i.test(String(err?.message ?? err))) existing.push(path);
      else { failed.push(path); console.warn(`Angel's Emporium | could not create ${path}:`, err); }
    }
  }

  gbRescanArt();
  return { made, existing, failed };
}

/**
 * Every shop in the world this module made, as plain rows the pure core reads.
 * @returns {Array<{actor: Actor, name: string, themeId: string, chosen: string}>}
 */
function gbAllShops() {
  return game.actors
    .filter(a => gbShopData(a))
    .map(a => ({
      actor: a,
      name: a.name,
      themeId: gbShopData(a)?.themeId ?? "",
      chosen: gbShopData(a)?.img ?? ""
    }));
}

/**
 * Every shop holding magic items that do nothing.
 *
 * The inert report was only ever on the chat card a shop prints when it is
 * made, so a world built before it shipped could not be checked at all -- the
 * same shape as the art folder only reaching shops created after the files
 * went in. This is the view for the world you already have.
 *
 * @returns {Array<{actor: Actor, name: string, items: string[]}>}
 */
function gbInertAcrossWorld() {
  return gbAllShops()
    .map(shop => ({ actor: shop.actor, name: shop.name, items: gbInertItems(shop.actor) }))
    .filter(row => row.items.length)
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
}

/**
 * Every shop selling material goods for less than the rule says.
 *
 * The base table is the whole world's stock rather than one shelf at a time.
 * Measured: Runar's Anvil sells an Adamantine Breastplate, the plain Breastplate
 * it is made of is on another shop's counter four settlements away, and a
 * shelf-at-a-time pass reported the mithral plate beside it and walked straight
 * past the adamantine. Every shop's goods go in at once, and gbMaterialPrices
 * still leaves alone anything whose base is nowhere to be found.
 *
 * Cheap enough to run on every render: it reads documents already in memory and
 * builds no catalogue.
 *
 * @returns {Array<{actor: Actor, name: string, items: object[]}>}
 */
function gbMispricedAcrossWorld() {
  const owners = [];
  const rows = [];

  for (const shop of gbAllShops()) {
    for (const item of shop.actor.items) {
      owners.push({ actor: shop.actor, shopName: shop.name, item });
      rows.push({
        name: item.name,
        priceGp: Number(foundry.utils.getProperty(item, "system.price.value")) || 0,
        rarity: String(foundry.utils.getProperty(item, "system.rarity") ?? "")
      });
    }
  }

  const materials = typeof gbAllMaterials === "function" ? gbAllMaterials() : GB_MATERIALS;
  const moved = gbMaterialRepricing(rows, materials);

  // Back to documents by index, never by name: two shops can both sell a
  // Mithral Plate Armor and a name lookup would reprice one twice.
  const byShop = new Map();
  for (const m of moved) {
    const owner = owners[m.index];
    if (!owner) continue;
    if (!byShop.has(owner.actor.id)) {
      byShop.set(owner.actor.id, { actor: owner.actor, name: owner.shopName, items: [] });
    }
    byShop.get(owner.actor.id).items.push({ id: owner.item.id, name: m.name, was: m.was, should: m.should });
  }

  return [...byShop.values()]
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
}

/**
 * Put those prices right, on every shop at once.
 *
 * Only ever called from the button. A price is a thing a GM may have set on
 * purpose, so this never runs on its own the way the shopfront repair does.
 *
 * @returns {Promise<number>} how many items changed
 */
async function gbRepriceMaterials() {
  let changed = 0;
  for (const row of gbMispricedAcrossWorld()) {
    const updates = row.items.map(i => ({ _id: i.id, "system.price.value": i.should }));
    if (!updates.length) continue;
    await row.actor.updateEmbeddedDocuments("Item", updates);
    changed += updates.length;
  }
  if (changed) console.log(`Angel's Emporium | repriced ${changed} material item(s)`);
  return changed;
}

/**
 * Give the shops that have no chosen picture one from their trade's folder.
 *
 * @param {string|null} themeId  one trade, or null for all of them
 * @returns {Promise<number>} how many shops changed
 */
async function gbReartShops(themeId = null) {
  const shops = gbAllShops().filter(s => !themeId || s.themeId === themeId);
  if (!shops.length) return 0;

  const pools = {};
  for (const id of new Set(shops.map(s => s.themeId))) pools[id] = await gbArtPool(id);

  const plan = gbReartPlan(shops, pools);
  let changed = 0;

  for (const row of plan) {
    const shop = shops.find(s => s.name === row.name);
    if (shop && await gbApplyShopImage(shop.actor, row.img)) changed++;
  }

  return changed;
}

class GBArtManager extends GBArtHbs(GBArtAppV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-art",
    tag: "div",
    window: { title: "GRAND-BAZAAR.Art.Window", icon: "fas fa-images", resizable: true },
    position: { width: 640, height: 720 },
    classes: ["grand-bazaar", "gb-dialog", "gb-art-manager"],
    actions: {
      createFolders: GBArtManager.#onCreateFolders,
      rescan: GBArtManager.#onRescan,
      reart: GBArtManager.#onReart,
      browse: GBArtManager.#onBrowse,
      reprice: GBArtManager.#onReprice,
      findTwins: GBArtManager.#onFindTwins,
      adoptTwins: GBArtManager.#onAdoptTwins,
      forgetSources: GBArtManager.#onForgetSources,
      forgive: GBArtManager.#onForgive,
      settle: GBArtManager.#onSettle
    }
  };

  static PARTS = { form: { template: "modules/grand-bazaar/templates/art-manager.hbs" } };

  async _prepareContext() {
    const shops = gbAllShops();
    const counts = gbShopsByTheme(shops);
    const waiting = {};
    for (const s of shops) if (!s.chosen) waiting[s.themeId] = (waiting[s.themeId] ?? 0) + 1;

    const rows = [];
    for (const theme of gbAllThemes(gbSetting("themeOverrides", {}))) {
      const pool = await gbArtPool(theme.id);
      // Split so the panel can say which pictures this campaign owns and which
      // come from the library every world shares.
      const own = await gbBrowseArt(gbArtFolder(theme.id, gbWorldId()));
      rows.push({
        id: theme.id,
        label: gbLabel("Theme", theme.id, theme.label),
        img: gbThemeImage(theme),
        folder: gbArtFolder(theme.id, gbWorldId()),
        shared: gbArtFolder(theme.id),
        pictures: pool.length,
        ownPictures: own.length,
        sharedPictures: pool.length - own.length,
        shops: counts[theme.id] ?? 0,
        // What pressing the button would actually do, rather than a count of
        // shops that includes ones it will refuse to touch.
        waiting: Math.min(waiting[theme.id] ?? 0, pool.length),
        hasArt: pool.length > 0
      });
    }

    // Trades with art first, then trades with shops waiting for some. A GM with
    // sixteen rows wants the two that matter at the top.
    rows.sort((a, b) => (b.hasArt - a.hasArt) || (b.shops - a.shops) || a.label.localeCompare(b.label));

    const inert = gbInertAcrossWorld();
    const settledReport = gbSettledReport(
      inert.map(row => ({ name: row.name, items: row.items })),
      gbAllSettled()
    );
    const mispriced = gbMispricedAcrossWorld();
    const watched = gbStandingNotices();

    return {
      // Built here rather than in the template, because the two halves are
      // separately pluralised and Handlebars cannot join them without either a
      // helper per phrase or English hiding in the markup.
      twins: (this.twins ?? []).map(r => ({
        shop: r.shopName, item: r.itemName,
        from: gbT("Twins.From", { from: r.from }),
        gains: [
          r.activities ? gbCount("Twins.Gains.Activities", r.activities) : null,
          r.effects ? gbCount("Twins.Gains.Effects", r.effects) : null
        ].filter(Boolean).join(", ")
      })),
      twinCount: (this.twins ?? []).length,
      remembered: Object.keys(gbAllPreferences()).length,
      searched: this.searched ?? 0,
      looked: this.looked === true,
      root: GB_ART_ROOT,
      worldFolder: gbWorldId() ? `${GB_ART_ROOT}/${gbArtSegment(gbWorldId())}` : GB_ART_ROOT,
      rows,
      // One row per item rather than per shop. A shop is not the thing a GM
      // would act on, and settling is a decision about the item.
      inert: settledReport.rows.map(row => ({
        name: row.name,
        settled: row.settled,
        tone: row.settled ? "ok" : "warn",
        label: gbT(row.settled ? "Art.Settled.Tag" : "Art.Settled.Open"),
        action: gbT(row.settled ? "Art.Settled.Undo" : "Art.Settled.Do"),
        where: row.shops.slice(0, 3).join(", "),
        more: Math.max(0, row.shops.length - 3)
      })),
      inertAny: settledReport.total,
      inertOpen: settledReport.open,
      inertSettled: settledReport.settled,

      mispriced: mispriced.map(row => ({
        shop: row.name,
        items: row.items.map(i => `${i.name} ${i.was} &rarr; ${i.should} ${gbCoinWord()}`).join(", ")
      })),
      mispricedShops: mispriced.length,
      mispricedItems: mispriced.reduce((n, r) => n + r.items.length, 0),

      watched,
      watchedCount: watched.length,
      totalPictures: rows.reduce((n, r) => n + r.pictures, 0),
      totalShops: shops.length,
      totalWaiting: rows.reduce((n, r) => n + r.waiting, 0),
      extensions: GB_ART_EXTENSIONS.join(", ")
    };
  }

  static async #onCreateFolders() {
    const { made, existing, failed } = await gbCreateArtFolders();
    if (failed.length) gbWarn("Art.FoldersFailed", { count: failed.length });
    else gbInfo("Art.FoldersMade", { made: made.length, existing: existing.length });
    this.render();
  }

  /** Walk every installed item pack looking for versions that work. */
  static async #onFindTwins() {
    // Said out loud first: on a world with a hundred packs this takes a moment,
    // and a window that freezes without a word looks broken rather than busy.
    gbInfo("Twins.Looking");
    const { rows, searched } = await gbFindWorkingTwins();
    this.twins = rows;
    this.searched = searched;
    this.looked = true;
    gbInfoCount("Twins.Found", rows.length, { packs: searched });
    this.render();
  }

  /** Give them their twin's mechanics. */
  static async #onAdoptTwins() {
    const changed = await gbAdoptTwins(this.twins ?? []);
    gbInfoCount("Twins.Adopted", changed);
    this.twins = [];
    this.render();
  }

  /** Stop preferring a particular pack for anything. */
  static async #onForgetSources() {
    const dropped = await gbClearPreferences();
    gbInfoCount("Twins.Forgot", dropped);
    this.render();
  }

  /** Put the material prices right, everywhere at once. */
  static async #onReprice() {
    const changed = await gbRepriceMaterials();
    gbInfoCount("Art.Repriced", changed);
    this.render();
  }

  /** Let a settlement forget what it was told about somebody. */
  static async #onForgive(event, target) {
    const where = target?.dataset?.settlement ?? null;
    const dropped = await gbClearNotices(where);
    gbInfoCount("Art.Forgiven", dropped);
    this.render();
  }

  static async #onRescan() {
    gbInfoCount("Art.Rescanned", gbRescanArt());
    this.render();
  }

  /** Re-art one trade, or every trade from the button that names none. */
  static async #onReart(event, target) {
    const themeId = target?.dataset?.theme;
    const changed = await gbReartShops(themeId);
    gbInfoCount("Art.Rearted", changed);
    this.render();
  }

  /** Open the file browser at a trade's folder, which is also how you upload. */
  static #onBrowse(event, target) {
    const folder = target?.dataset?.folder;
    const picker = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
    new picker({ type: "image", current: folder ? `${folder}/` : "", displayMode: "tiles" }).render(true);
  }

  /**
   * Say that an item has nothing to automate, or take it back.
   *
   * One button for both directions: the row already says which state it is in,
   * and two buttons where one would do is how a list of six items becomes a
   * wall of controls.
   */
  static async #onSettle(event, target) {
    const name = target?.dataset?.item;
    if (!name) return;

    const settled = gbAllSettled();
    const next = gbIsSettled(name, settled)
      ? gbUnsettleName(settled, name)
      : gbSettleName(settled, name, Date.now());

    await gbSaveSettled(next);
    this.render();
  }
}

/**
 * The decisions a GM has already made about items that do nothing.
 * @returns {object}
 */
function gbAllSettled() {
  const map = gbSetting("settledItems", {});
  return map && typeof map === "object" ? map : {};
}

/**
 * @param {object} settled
 * @returns {Promise<void>}
 */
async function gbSaveSettled(settled) {
  await game.settings.set(GB_ID, "settledItems", settled ?? {});
}

/** The Settings-menu shim, in the shape registerMenu expects. */
class GBArtMenu extends foundry.applications.api.ApplicationV2 {
  constructor(...args) {
    super(...args);
    new GBArtManager().render(true);
    this.close();
  }
}

Object.assign(globalThis, { GBArtManager, GBArtMenu });

(globalThis.GB_RAN ??= new Set()).add("scripts/art-manager.js");
