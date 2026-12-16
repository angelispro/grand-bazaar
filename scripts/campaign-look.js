/**
 * grand-bazaar | campaign-look.js
 *
 * Campaign themes (the plan of 2026-11-26, the owner's picks Norse A, Gothic B, Lich A, Scholar B): the campaign
 * dresses the shop, not the table. A shop's sign and price list, the receipts and their seals, the account book's
 * rules, bounty posters, notes on the boards and the counter of a haggle take the campaign's materials, copied from
 * Bestiary's four books. The table colour stays the GM's own choice about the windows' plates.
 *
 * Which theme: Lorekeeper's `api.theme()` when Lorekeeper is on, else a guess from the world's name, else Scholar.
 * Followed by itself (0.172.1, as Bestiary 0.51.1 does): until the GM chooses under Table colour, the shops wear what
 * Lorekeeper or the world's name says, and stay plain when neither says. Plain is one click away there. Any one shop
 * may wear another theme than its world (a Norse trader in Barovia), kept on the shop's own flag.
 *
 * The first half is pure. The Foundry half is at the foot.
 */

/** The four themes, one for each of Lorekeeper's tellers. */
const GB_LOOKS = Object.freeze(["norse", "gothic", "lich", "scholar"]);

/** Whether a value names one of the four. */
function gbIsLook(value) {
  return GB_LOOKS.includes(String(value ?? ""));
}

/**
 * A guess from a world's name, for when Lorekeeper is not there to say.
 * @param {string} name
 * @returns {string|null}
 */
function gbLookFromName(name) {
  const n = String(name ?? "").toLowerCase();
  if (/serpent sea|raiders|norse|viking|skald|saga/.test(n)) return "norse";
  if (/strahd|barovia|ravenloft|gothic|mists/.test(n)) return "gothic";
  if (/vecna|lich|eve of ruin/.test(n)) return "lich";
  return null;
}

/**
 * The theme in force.
 * @param {object} a
 * @param {string} [a.chosen]       the world setting: "" not chosen yet (follows, but only a campaign it can name),
 *                                  "none" plain, "auto" follow, or one of the four
 * @param {string|null} [a.lorekeeper]  what Lorekeeper's api.theme() says, when it is on
 * @param {string} [a.worldName]
 * @param {string} [a.shop]         one shop's own choice, which wins over the world's
 * @returns {string|null} one of the four, or null for the plain look
 */
function gbResolveLook({ chosen = "", lorekeeper = null, worldName = "", shop = "" } = {}) {
  if (gbIsLook(shop)) return shop;
  if (gbIsLook(chosen)) return chosen;
  if (chosen === "") return gbIsLook(lorekeeper) ? lorekeeper : gbLookFromName(worldName);
  if (chosen !== "auto") return null;
  return gbSuggestedLook({ lorekeeper, worldName });
}

/** What following the campaign would give: Lorekeeper's word, the world's name, or Scholar. */
function gbSuggestedLook({ lorekeeper = null, worldName = "" } = {}) {
  if (gbIsLook(lorekeeper)) return lorekeeper;
  return gbLookFromName(worldName) ?? "scholar";
}

/** The words for each theme: its name and what it is made of. */
const GB_LOOK_WORDS = Object.freeze({
  norse: ["Look.Norse.Name", "Look.Norse.Line"],
  gothic: ["Look.Gothic.Name", "Look.Gothic.Line"],
  lich: ["Look.Lich.Name", "Look.Lich.Line"],
  scholar: ["Look.Scholar.Name", "Look.Scholar.Line"]
});

/* ── Foundry from here down ─────────────────────────────────────────────── */

/** What Lorekeeper says the campaign is, or null when it is off or older than 1.29.0. */
function gbLorekeeperLook() {
  try {
    const lk = game.modules?.get?.("the-lorekeeper");
    if (!lk?.active || typeof lk.api?.theme !== "function") return null;
    const said = lk.api.theme();
    return gbIsLook(said) ? said : null;
  } catch { return null; }
}

/** The world's choice as saved. */
function gbLookChosen() {
  try { return String(game.settings.get(GB_ID, "campaignLook") ?? ""); } catch { return ""; }
}

/** The theme the world's shops wear, or null for plain. */
function gbWorldLook() {
  return gbResolveLook({ chosen: gbLookChosen(), lorekeeper: gbLorekeeperLook(), worldName: game.world?.title ?? "" });
}

/** The theme one shop wears: its own, else the world's. */
function gbShopLook(merchant) {
  const own = foundry.utils.getProperty(merchant ?? {}, `flags.${GB_ID}.shop.look`) ?? "";
  return gbResolveLook({ chosen: gbLookChosen(), lorekeeper: gbLorekeeperLook(), worldName: game.world?.title ?? "", shop: own });
}

/** Put a theme's class on an element, and take any other theme's off. */
function gbWearLook(el, look) {
  if (!el?.classList) return;
  for (const id of GB_LOOKS) el.classList.toggle(`gb-look-${id}`, id === look);
}

/** The world's theme on the page, and every open shop window dressed again. */
function gbApplyLook() {
  gbWearLook(document.body, gbWorldLook());
  for (const app of Object.values(ui.windows ?? {})) {
    if (!app?.merchant) continue;
    try { gbDressShop(app); } catch { /* the window is closing */ }
  }
  const open = foundry.applications.instances?.get?.("grand-bazaar-table-colour");
  if (open?.rendered) open.render();
}

/** Choose one shop's own theme (a shop's card, The shop): follow the world, or one of the four. */
async function gbChooseShopLook(merchant) {
  if (!merchant || !game.user?.isGM) return;
  const own = foundry.utils.getProperty(merchant, `flags.${GB_ID}.shop.look`) ?? "";
  const world = gbWorldLook();
  const options = [["", world ? gbT("Look.Shop.FollowIs", { look: gbT(GB_LOOK_WORDS[world][0]) }) : gbT("Look.Shop.FollowPlain")],
    ...GB_LOOKS.map(id => [id, gbT(GB_LOOK_WORDS[id][0])])]
    .map(([id, label]) => `<option value="${id}" ${id === own ? "selected" : ""}>${gbEscapeHtml(label)}</option>`).join("");
  const pick = await gbDialog.prompt({
    window: { title: "GRAND-BAZAAR.Look.Shop.Title", icon: "fas fa-store" },
    classes: ["grand-bazaar", "gb-dialog"],
    content: `<p>${gbEscapeHtml(gbT("Look.Shop.Lead", { shop: merchant.name }))}</p>
      <div class="form-group"><label for="gb-shop-look">${gbEscapeHtml(gbT("Look.Shop.Field"))}</label><select id="gb-shop-look" name="look">${options}</select></div>`,
    ok: { label: gbT("Look.Shop.Save"), callback: (event, button) => button.form.elements.look.value },
    rejectClose: false
  });
  if (pick === null || pick === undefined) return;
  await merchant.update(gbIsLook(pick) ? { [`flags.${GB_ID}.shop.look`]: pick } : { [`flags.${GB_ID}.shop.-=look`]: null });
}

/** The two settings and the hooks that keep the page dressed. */
function gbRegisterCampaignLook() {
  game.settings.register(GB_ID, "campaignLook", { scope: "world", config: false, type: String, default: "", onChange: () => gbApplyLook() });
  Hooks.once("ready", () => gbApplyLook());
  // Lorekeeper's theme set or changed while this one follows it.
  for (const hook of ["createSetting", "updateSetting"]) {
    Hooks.on(hook, (setting) => { if (String(setting?.key ?? "").startsWith("the-lorekeeper.theme")) gbApplyLook(); });
  }
  // One shop's own theme changed: its open windows dress again.
  Hooks.on("updateActor", (actor, changes) => {
    if (!foundry.utils.hasProperty(changes, `flags.${GB_ID}.shop.look`) && !foundry.utils.hasProperty(changes, `flags.${GB_ID}.shop.-=look`)) return;
    for (const app of gbShopWindowsOf(actor)) { try { gbDressShop(app); } catch { /* closing */ } }
  });
}

Object.assign(globalThis, { GB_LOOKS, GB_LOOK_WORDS, gbIsLook, gbLookFromName, gbResolveLook, gbSuggestedLook, gbWorldLook,
  gbShopLook, gbWearLook, gbApplyLook, gbChooseShopLook, gbRegisterCampaignLook });

(globalThis.GB_RAN ??= new Set()).add("scripts/campaign-look.js");
