/**
 * grand-bazaar | wants.js
 *
 * What a shop is looking for.
 *
 * Every shop so far has been a thing you take from. A want list turns it into
 * something that wants something back: a reason to carry a dead bandit's
 * silvered sword three towns over rather than dumping it at the first counter,
 * and a reason for the loot piles to have somewhere to go.
 *
 * One constraint shapes the whole design, and it is Item Piles' rather than
 * ours. A sale price is resolved from the merchant's flags, the sold item's own
 * flags, and the item's TYPE -- getMerchantModifiersForActor consults nothing
 * else. There is no supported way to say "this merchant pays extra for a thing
 * called Dragon Scale". So a want is not a silent price change. It is stated on
 * the sheet, noticed when it is satisfied, and paid with one click by the GM,
 * which is a better shape anyway: a shopkeeper naming their price out loud is
 * the scene, and a number that changed behind everyone's back is not.
 *
 * Pure at load time, and pure at call time apart from one function.
 * gbWantsDescription composes text that is stored rather than rendered, so it
 * localises immediately instead of handing back a key; the note above it says
 * why. Everything else here takes plain data and returns plain data.
 */

/** How much over list a shop will go, and what that says about how badly. */
const GB_WANT_TIERS = [
  { multiplier: 1.25, label: "would take", weight: 3 },
  { multiplier: 1.5,  label: "is asking after", weight: 3 },
  { multiplier: 1.75, label: "wants", weight: 2 },
  { multiplier: 2,    label: "badly wants", weight: 1 }
];

/** Why they want it. The GM has to say this out loud, so it has to be sayable. */
const GB_WANT_REASONS = [
  "a customer asked for one and has not stopped asking",
  "to finish a set that has been incomplete for years",
  "someone commissioned it and paid half up front",
  "they broke the last one and would rather nobody knew",
  "a rival has one, which is reason enough",
  "it was promised to someone who is due back this month",
  "they have a buyer who does not want to be named",
  "they need it for work and cannot get one locally"
];

/** How many things a shop is looking for at once. More than three is a list. */
const GB_WANT_COUNT = { min: 1, max: 3 };

/**
 * Pick what this shop is looking for.
 *
 * Drawn from what the theme WOULD stock but does not currently hold, which is
 * the point: a want the party can satisfy off the shelf next door is not a
 * reason to go anywhere.
 *
 * Deliberately NOT filtered by the settlement's rarity ceiling, unlike the
 * shelf and unlike an order. The ceiling says what a shop can SOURCE, and a
 * want is the opposite direction: the shop cannot get the thing, which is
 * exactly why it is asking someone who travels. A village store hoping for a
 * legendary deck is the hook working, not leaking.
 *
 * @param {object} args
 * @param {object} args.theme
 * @param {object[]} args.catalog     the whole catalogue
 * @param {Array} args.entries        what this shop already has
 * @param {{pick: function, next: function}} args.rng
 * @param {number} [args.maxGp]       ignore things worth more than the shop could pay
 * @param {number} [args.minGp]       and things beneath what it trades in
 * @returns {Array<{uuid: string, name: string, multiplier: number, label: string, reason: string}>}
 */
function gbGenerateWants({ theme, catalog, entries = [], rng, maxGp = Infinity, minGp = 0 }) {
  const held = new Set((entries ?? []).map(e => e.uuid));
  const heldNames = new Set((entries ?? []).map(e => e.name).filter(Boolean));

  // Characteristic of this shop, and not already on its own shelf.
  const candidates = (catalog ?? []).filter(entry => {
    if (!entry?.uuid || held.has(entry.uuid) || heldNames.has(entry.name)) return false;
    if (!(theme?.itemTypes ?? []).includes(entry.type)) return false;
    const price = Number(entry.priceGp) || 0;
    if (price > maxGp) return false;

    // The same floor the shelf uses, and for the same reason. Without it a
    // want was drawn from the whole catalogue including the 64 rows the
    // compendium prices at nothing, so shops asked after Unarmed Strike, a
    // Spiked Pit, the Handy Haversack's Left Pouch and a Deck of Many Things
    // card, and offered a premium of one and a half times nothing. 131 of 920
    // wants across every theme, wealth and level were one of those. It also
    // stops a dragon hoard asking the party to bring it a blanket: 39% of that
    // theme's candidates sat below the band it trades in.
    if (price < minGp || price <= 0) return false;
    // Only things the shop would recognise as its own trade. A blacksmith
    // asking after a healing potion is not a hook, it is a bug.
    return gbKeywordScore(entry, theme) > 0;
  });

  if (!candidates.length) return [];

  const count = Math.min(
    candidates.length,
    GB_WANT_COUNT.min + Math.floor(rng.next() * (GB_WANT_COUNT.max - GB_WANT_COUNT.min + 1))
  );

  const wants = [];
  const taken = new Set();

  for (let i = 0; i < count; i++) {
    // A few attempts rather than a filter-and-retry loop: the candidate list is
    // large and collisions are rare.
    let entry = null;
    for (let attempt = 0; attempt < 8 && !entry; attempt++) {
      const pick = rng.pick(candidates);
      if (pick && !taken.has(pick.uuid)) entry = pick;
    }
    if (!entry) break;
    taken.add(entry.uuid);

    const tier = gbPickWantTier(rng);
    wants.push({
      uuid: entry.uuid,
      name: entry.name,
      priceGp: Number(entry.priceGp) || 0,
      multiplier: tier.multiplier,
      label: tier.label,
      reason: rng.pick(GB_WANT_REASONS) ?? ""
    });
  }

  return wants;
}

/**
 * The monster parts each trade would pay over the odds for, by theme id. A
 * harvested hide or venom sac had nowhere to go but the general counter at
 * list; this gives it a buyer who asked. Every part named is one harvesting
 * can yield, and every id a real trade: a test holds both.
 */
const GB_WANT_PARTS = Object.freeze({
  alchemist: ["Venom", "Organ", "Ichor", "Residue", "Mote", "Stinger"],
  herbalist: ["Sap", "Venom", "Organ"],
  armorer: ["Hide", "Scale", "Chitin"],
  blacksmith: ["Horn", "Tooth", "Claw", "Bone"],
  jeweler: ["Mote", "Dust", "Tusk", "Horn"],
  temple: ["Feather", "Bone Dust"],
  "magic-shop": ["Mote", "Dust", "Feather", "Ichor"],
  "exotic-bazaar": ["Scale", "Horn", "Feather", "Tusk", "Tentacle"],
  "necromancers-curio": ["Bone", "Bone Dust", "Ichor", "Organ", "Tooth"],
  "black-market": ["Venom", "Scale", "Organ"],
  "general-store": ["Pelt", "Hide"],
  "traveling-peddler": ["Pelt", "Hide", "Feather"],
  stable: ["Hoof", "Hide"]
});

/**
 * The rare parts (a heart, an eye) each trade is sometimes after instead: a
 * buyer for what a rare part is worth over list, beyond the Workbench.
 */
const GB_WANT_RARE_PARTS = Object.freeze({
  "magic-shop": ["Heart", "Eye", "Essence", "Core"],
  alchemist: ["Blood", "Brain", "Nucleus"],
  jeweler: ["Eye", "Core"],
  "necromancers-curio": ["Heart", "Essence"],
  "black-market": ["Heart", "Eye"],
  herbalist: ["Heartwood"],
  "exotic-bazaar": ["Heart", "Eye"]
});

/** How often a part want is for a rare part, where the trade deals in one. */
const GB_RARE_WANT_CHANCE = 0.25;

/**
 * How tough the creature behind a rare part must have been: a rare part comes
 * only from challenge 2 or more, and a city's buyer wants something worse.
 *
 * @param {number} maxGp
 * @param {{pick: function}} rng
 * @returns {number}
 */
function gbRarePartWantMinCr(maxGp, rng) {
  const gp = Number(maxGp) || 0;
  const bands = gp >= 20000 ? [5, 10, 15] : gp >= 3000 ? [2, 5] : [2];
  return rng.pick(bands) ?? 2;
}

/** Why a shop is after a part. Sayable, like GB_WANT_REASONS. */
const GB_PART_WANT_REASONS = [
  "a batch is spoiling for want of it",
  "the last delivery rotted on the road",
  "a client wants a whole cloak of it by the new moon",
  "the old stock turned out to be fake",
  "a rival bought up everything in town",
  "it is the one thing the recipe cannot do without"
];

/** How often a trade that deals in parts is after one. */
const GB_PART_WANT_CHANCE = 0.6;

/**
 * How tough the creature must have been. A village's shop takes a wolf's
 * hide gladly; a city's wants something that took some killing.
 *
 * @param {number} maxGp  the settlement's ceiling, as the shelf uses it
 * @param {{pick: function}} rng
 * @returns {number}
 */
function gbPartWantMinCr(maxGp, rng) {
  const gp = Number(maxGp) || 0;
  const bands = gp >= 20000 ? [3, 5, 8, 12] : gp >= 3000 ? [1, 3, 5] : [0, 1, 2];
  return rng.pick(bands) ?? 0;
}

/**
 * Maybe one monster part this shop is after, stated by kind and challenge
 * rather than by name: "Hide from anything of challenge 3 or more". Matched on
 * what a harvested part records about itself (see gbMatchWant), because a
 * shop that wants a good hide does not care whose it was.
 *
 * @param {object} args
 * @param {string} args.themeId
 * @param {number} args.maxGp
 * @param {{next: function, pick: function}} args.rng
 * @returns {object|null}
 */
function gbGeneratePartWant({ themeId, maxGp, rng }) {
  const parts = GB_WANT_PARTS[themeId] ?? [];
  if (!parts.length || rng.next() >= GB_PART_WANT_CHANCE) return null;
  // About one in four is for a rare part, from something tougher.
  const rareParts = GB_WANT_RARE_PARTS[themeId] ?? [];
  const rare = rareParts.length > 0 && rng.next() < GB_RARE_WANT_CHANCE;
  const part = rng.pick(rare ? rareParts : parts);
  const minCr = rare ? gbRarePartWantMinCr(maxGp, rng) : gbPartWantMinCr(maxGp, rng);
  const tier = gbPickWantTier(rng);
  return {
    part, minCr,
    name: minCr > 0 ? `${part} from anything of challenge ${minCr} or more` : `${part}, from any creature`,
    priceGp: 0,
    multiplier: tier.multiplier,
    label: tier.label,
    reason: rng.pick(GB_PART_WANT_REASONS) ?? ""
  };
}

/**
 * A bare part name typed into "Who wants this?", as the facts a harvested
 * part of that kind would carry, from a creature tough enough for any shop.
 *
 * @param {string} query
 * @returns {{part: string, cr: number}|null}
 */
function gbPartFromQuery(query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return null;
  const singular = q.endsWith("ies") ? q.replace(/ies$/, "y") : q.replace(/s$/, "");
  const parts = [...new Set(Object.values(GB_WANT_PARTS).flat())];
  const part = parts.find(p => p.toLowerCase() === q || p.toLowerCase() === singular);
  return part ? { part, cr: Infinity } : null;
}

/**
 * Choose how badly, weighted so desperation is rarer than mild interest.
 * @param {{next: function}} rng
 * @returns {object}
 */
function gbPickWantTier(rng) {
  const total = GB_WANT_TIERS.reduce((sum, t) => sum + t.weight, 0);
  let roll = rng.next() * total;
  for (const tier of GB_WANT_TIERS) {
    roll -= tier.weight;
    if (roll <= 0) return tier;
  }
  return GB_WANT_TIERS[0];
}

/**
 * Is this item one of the things the shop asked for?
 *
 * Matched on normalised name rather than uuid, because the sword the party
 * found in a tomb is a different document from the catalogue entry the want was
 * drawn from, and a uuid match would never fire. A part want is matched on
 * the facts a harvested part carries instead (its part and the creature's
 * challenge), never on the name: a want reads "Hide from anything of
 * challenge 3 or more", which no item is called.
 *
 * @param {string} itemName
 * @param {Array} wants
 * @param {{part: string, cr: number}|null} [facts]  a harvested part's, when it is one
 * @returns {object|null}
 */
function gbMatchWant(itemName, wants, facts = null, { sellerUuid = null, now = null } = {}) {
  const wanted = gbNormalizeName(itemName ?? "");
  return (wants ?? []).find(w => {
    // A shop wanted one. Once it is found, it is not wanted again until the
    // next revisit draws the list anew.
    if (w?.met) return false;
    // Taken off the board by one character: held for them while the claim
    // runs, so anyone else sells at the ordinary price. Only a sale says who
    // is selling; a lookup passes no seller and sees every want.
    if (now !== null && gbClaimHeld(w, now) && w.claim.actorUuid !== sellerUuid) return false;
    if (w?.part) {
      // A spoiled part is worth nothing to anyone who asked for a good one.
      if (facts?.spoiled) return false;
      return !!facts?.part && facts.part === w.part && (Number(facts.cr) || 0) >= (Number(w.minCr) || 0);
    }
    return !!wanted && gbNormalizeName(w?.name ?? "") === wanted;
  }) ?? null;
}

// ── claims: a poster taken off the board ────────────────────────────────

/** How long a claim runs when the setting says nothing. */
const GB_CLAIM_DAYS_DEFAULT = 3;

/**
 * Is this want held for someone right now? Pure.
 *
 * @param {object} want
 * @param {number} now  world time, in seconds
 * @returns {boolean}
 */
function gbClaimHeld(want, now) {
  const c = want?.claim;
  return !!c?.actorUuid && Number(c.until) > Number(now);
}

/**
 * May this character take the want off the board? Open, or already theirs
 * (taking it again renews it), and not yet found. Pure.
 *
 * @param {object} want
 * @param {string} actorUuid
 * @param {number} now
 * @returns {boolean}
 */
function gbCanClaim(want, actorUuid, now) {
  if (!want || want.met || !actorUuid) return false;
  return !gbClaimHeld(want, now) || want.claim.actorUuid === actorUuid;
}

/**
 * When a claim taken now runs out. Pure.
 *
 * @param {number} now
 * @param {number} days
 * @param {number} [secondsPerDay]
 * @returns {number}
 */
function gbClaimUntil(now, days, secondsPerDay = 86400) {
  const d = Math.max(1, Math.round(Number(days) || GB_CLAIM_DAYS_DEFAULT));
  return (Number(now) || 0) + d * (Number(secondsPerDay) || 86400);
}

/**
 * The list with one want taken by a character. Pure: a new list, the want
 * found by its key (see gbWantKey).
 *
 * @param {Array} wants
 * @param {string} key
 * @param {{actorUuid: string, name: string, until: number}} claim
 * @returns {Array}
 */
function gbClaimWant(wants, key, claim) {
  return (wants ?? []).map(w => gbWantKey(w) === key
    ? { ...w, claim: { actorUuid: String(claim.actorUuid), name: String(claim.name ?? ""), until: Number(claim.until) || 0 } }
    : w);
}

/** The list with one want put back on the board. Pure. */
function gbReleaseClaim(wants, key) {
  return (wants ?? []).map(w => {
    if (gbWantKey(w) !== key || !w?.claim) return w;
    const { claim, ...rest } = w;
    return rest;
  });
}

/**
 * What the shop should pay for one of these, over what it would normally offer.
 *
 * @param {object} want
 * @param {number} offeredGp   what Item Piles already paid
 * @returns {number} the extra, rounded to the copper; never negative
 */
function gbWantBonus(want, offeredGp) {
  const offered = Number(offeredGp) || 0;
  const multiplier = Number(want?.multiplier) || 1;
  const bonus = offered * multiplier - offered;
  return Math.max(0, Math.round(bonus * 100) / 100);
}

/**
 * Every shop in the world that is after this, dearest first.
 *
 * The want lists were written when each shop was made and read only when
 * something was sold across that shop's own counter. Nobody could ask the
 * world a question about them, so the party came back with a chest of dragon
 * scale and the GM had to remember which of eleven shops had asked after it.
 *
 * Pure: it is handed the shops rather than reading the world, so it can be
 * tested and so the caller decides what counts as a shop.
 *
 * @param {string} itemName
 * @param {Array<{name: string, uuid: string, wants: Array}>} shops
 * @returns {Array<{shop: string, uuid: string, want: object, multiplier: number}>}
 */
function gbShopsWanting(itemName, shops, facts = null) {
  const wanted = gbNormalizeName(itemName ?? "");
  if (!wanted && !facts?.part) return [];

  return (shops ?? [])
    .map(shop => ({ shop, want: gbMatchWant(itemName, shop?.wants, facts) }))
    .filter(row => row.want)
    .map(row => ({
      shop: row.shop.name,
      uuid: row.shop.uuid,
      want: row.want,
      multiplier: Number(row.want.multiplier) || 1
    }))
    // Dearest first: the question is always "who pays most", and a tie falls
    // back to the name so the same question gives the same answer twice.
    .sort((a, b) => (b.multiplier - a.multiplier) || String(a.shop).localeCompare(String(b.shop)));
}

/** A want's identity: its part for a part want, its name otherwise. */
function gbWantKey(w) {
  return w?.part ? `part:${w.part}` : `name:${gbNormalizeName(w?.name ?? "")}`;
}

/**
 * A shop's Looking for list after the party has been away. What was found
 * drops off; what is still wanted stays, except that when nothing was found
 * the oldest is given up, so a list moves even for a party that never
 * delivers; new wants are drawn from the revisit's own plan, monster parts
 * first, so a shop made before parts were wanted starts asking for them. The
 * list stays as long as it was (and never longer than GB_WANT_COUNT.max).
 * Nothing already on the list, or just given up, is drawn again. Pure.
 *
 * @param {Array} oldWants    the shop's list, some perhaps marked met
 * @param {Array} freshWants  the revisit plan's wants
 * @returns {Array}
 */
function gbRefreshWants(oldWants, freshWants) {
  const old = [...(oldWants ?? [])];
  let kept = old.filter(w => !w?.met);
  if (kept.length && kept.length === old.length) kept = kept.slice(1);
  const seen = new Set(old.map(gbWantKey));
  const target = Math.min(GB_WANT_COUNT.max, Math.max(old.length, (freshWants ?? []).length, 1));
  const draws = [...(freshWants ?? [])].sort((a, b) => Number(!!b?.part) - Number(!!a?.part));
  const out = kept.map(w => ({ ...w }));
  for (const w of draws) {
    if (out.length >= target) break;
    const key = gbWantKey(w);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...w });
  }
  return out;
}

/**
 * The list with this want marked found, so the next revisit drops it and the
 * notice board stops asking for it. Matched by the same identity a refresh
 * uses. Pure.
 *
 * @param {Array} wants
 * @param {object} want
 * @param {object} [how]  who met it and how (metBy, metItem, metAt, metRep, metCard), for the ledger's Undo
 * @returns {Array}
 */
function gbMarkWantMet(wants, want, how = null) {
  const key = gbWantKey(want);
  return (wants ?? []).map(w => (gbWantKey(w) === key ? { ...w, met: true, ...(how ?? {}) } : w));
}

/**
 * A shop description with its Looking for block replaced where it sits, or
 * the new block added at the end when there was none; an empty block takes it out.
 * Pure.
 *
 * @param {string} html
 * @param {string} listTemplate
 * @param {string} block  the new block, "" for none
 * @returns {string}
 */
function gbReplaceWantsBlock(html, listTemplate, block) {
  const text = String(html ?? "");
  const [before, after] = String(listTemplate ?? "").split("{lines}");
  const start = before ? text.indexOf(before) : -1;
  const end = start === -1 || after === undefined ? -1 : text.indexOf(after, start + before.length);
  if (start === -1 || end === -1) return text + (block ?? "");
  return text.slice(0, start) + (block ?? "") + text.slice(end + after.length);
}

/**
 * One town's notice board, as rows: each shop with what it still wants, by
 * shop name. Found wants are left off, and so is a shop wanting nothing now,
 * so the board reads as a list of errands rather than a directory. Pure.
 *
 * @param {Array<{name: string, uuid: string, wants: Array}>} shops  one town's
 * @returns {Array<{shop: string, uuid: string, wants: Array<{name: string, label: string, percent: number, reason: string}>}>}
 */
function gbNoticeBoardRows(shops) {
  return (shops ?? [])
    .map(s => ({
      shop: String(s?.name ?? ""), uuid: s?.uuid ?? "",
      wants: (s?.wants ?? []).filter(w => !w?.met).map(w => ({
        key: gbWantKey(w),
        name: String(w?.name ?? ""), label: String(w?.label ?? ""),
        percent: Math.round((Number(w?.multiplier) || 1) * 100), reason: String(w?.reason ?? ""),
        img: String(w?.img ?? ""),
        claim: w?.claim?.actorUuid ? { ...w.claim } : null
      }))
    }))
    .filter(r => r.wants.length)
    .sort((a, b) => a.shop.localeCompare(b.shop));
}

/**
 * The board as posters: one WANTED poster per open want, the best paying
 * first, so the want worth walking across town for is the one at the top.
 * Ties go to the shop's name and then the want's, so the same board reads the
 * same twice. Pure.
 *
 * @param {Array} rows  from gbNoticeBoardRows
 * @returns {Array<{shop: string, uuid: string, key: string, name: string, label: string, percent: number, reason: string, img: string, claim: object|null}>}
 */
function gbNoticeBoardPosters(rows) {
  return (rows ?? [])
    .flatMap(r => (r?.wants ?? []).map(w => ({ shop: r.shop, uuid: r.uuid, ...w })))
    .sort((a, b) => (b.percent - a.percent) || a.shop.localeCompare(b.shop) || a.name.localeCompare(b.name));
}

// ── boards you make yourself: picked shops, hand-written posters, news ─────

/** The picture on a hand-written notice: a sealed letter. */
const GB_NOTICE_ICON = "icons/sundries/documents/document-sealed-red-tan.webp";

/** A board on the map: Foundry's own hanging sign. */
const GB_BOARD_PIN_ICON = "icons/svg/hanging-sign.svg";

/** How many "Around the market" lines a board keeps. */
const GB_BOARD_NEWS_KEEP = 5;

/**
 * The shops a board lists: the ones picked for it, or, for a town's own board,
 * every shop in that town. Pure.
 *
 * @param {Array<{uuid: string, town: string}>} shops
 * @param {string} key          the board's name: a town, for a town's board
 * @param {string[]|null} picked  the shops chosen for a board made by hand
 * @returns {Array}
 */
function gbBoardShopsPick(shops, key, picked = null) {
  if (Array.isArray(picked)) {
    const want = new Set(picked);
    return (shops ?? []).filter(s => want.has(s?.uuid));
  }
  return (shops ?? []).filter(s => s?.town && s.town === key);
}

/**
 * A hand-written poster, as the form sent it, made safe to keep. A notice
 * needs saying what is wanted; a bounty needs the creature, the part that
 * proves it and a reward for each. Pure.
 *
 * @param {object} input
 * @param {string} id
 * @returns {{poster: object}|{error: string}}  error is a lang key
 */
function gbHandPoster(input, id) {
  const text = (v, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const kind = input?.kind === "bounty" ? "bounty" : "notice";
  const base = { id: String(id), kind, by: text(input?.by, 80), why: text(input?.why, 160) };
  if (kind === "notice") {
    const what = text(input?.what);
    if (!what) return { error: "Board.Hand.NeedWhat" };
    return { poster: { ...base, what, reward: text(input?.reward, 60) } };
  }
  const creature = text(input?.creature, 60);
  const part = text(input?.part, 40);
  const perGp = Math.round((Number(input?.perGp) || 0) * 100) / 100;
  if (!creature) return { error: "Board.Hand.NeedCreature" };
  if (!part) return { error: "Board.Hand.NeedPart" };
  if (!(perGp > 0)) return { error: "Board.Hand.NeedReward" };
  // A trader's own bounty pinned to a board (bounties.js): the poster says whose it is, and Turn in goes to that trader.
  const trader = input?.trader?.shop && input?.trader?.id ? { trader: { shop: String(input.trader.shop), id: String(input.trader.id) } } : {};
  // A shop's own bounty (bounties.js gbShopBountyKept): its danger stamp, where it was seen, its picture, how many and the town.
  const own = {};
  if (["nuisance", "danger", "deadly"].includes(input?.danger)) own.danger = input.danger;
  if (input?.seen && typeof input.seen === "object" && text(input.seen.place, 80)) {
    own.seen = { place: text(input.seen.place, 80), at: Number(input.seen.at) || 0, away: Math.max(0, Math.floor(Number(input.seen.away) || 0)) };
  }
  if (input?.face) own.face = text(input.face, 300);
  if (Number(input?.wanted) > 0) own.wanted = Math.floor(Number(input.wanted));
  if (input?.town) own.town = text(input.town, 80);
  return { poster: { ...base, what: text(input?.what) || creature, creature, part, perGp, payer: String(input?.payer ?? ""), ...trader, ...own } };
}

/**
 * Does this harvested part prove this bounty? The part must be the one asked
 * for, and it must have come off the creature named, as a whole word, so a
 * bounty on wolves takes a Dire Wolf's pelt and not a Werewolf's. Pure.
 *
 * @param {{creature: string, part: string}} bounty
 * @param {{part: string, creature: string}|null} facts
 * @returns {boolean}
 */
function gbBountyMatch(bounty, facts) {
  if (!bounty?.creature || !bounty?.part || !facts?.part) return false;
  if (gbNormalizeName(facts.part) !== gbNormalizeName(bounty.part)) return false;
  // Both sides through the module's own normaliser, which lower-cases and
  // singularises. Word edges are drawn by hand
  // rather than \b, which has no edge beside a bracket: "Giant (Hill)" would
  // never have matched anything.
  // The normaliser leaves "wolves" as "wolve", so both sides take the same
  // further step: a word ending ve or fe ends f, one ending ie ends y. It does
  // not have to be good English, only the same on both sides.
  const canon = (v) => gbNormalizeName(v).replace(/(?:ve|fe)\b/g, "f").replace(/ie\b/g, "y");
  const want = canon(bounty.creature);
  const have = canon(facts.creature ?? "");
  if (!want || !have) return false;
  const at = (from) => have.indexOf(want, from);
  const edge = (ch) => ch === undefined || !/[a-z0-9]/.test(ch);
  for (let k = at(0); k !== -1; k = at(k + 1)) {
    if (edge(have[k - 1]) && edge(have[k + want.length])) return true;
  }
  return false;
}

/**
 * The proof a character carries for a bounty: every matching part, less what
 * has already been counted for this bounty (the party keeps its proof, so
 * each piece is marked once it has been paid for). Pure.
 *
 * @param {object} bounty
 * @param {Array<{id: string, name: string, qty: number, harvest: object, claims?: object}>} items
 * @returns {{rows: Array<{id: string, name: string, count: number}>, count: number}}
 */
function gbBountyProof(bounty, items) {
  const rows = [];
  // A part cut since 0.153.0 says which harvest it came from and how many that
  // harvest cut. The bounty keeps what it paid of each, so no harvest pays
  // for more than it cut, even once Item Piles has stacked its parts into
  // another stack and the stack's own marks were lost.
  const paid = bounty?.paid && typeof bounty.paid === "object" ? bounty.paid : {};
  const left = new Map();
  for (const i of items ?? []) {
    if (!gbBountyMatch(bounty, i?.harvest)) continue;
    const used = Number(i?.claims?.[bounty.id]) || 0;
    let count = Math.max(0, (Number(i?.qty) || 0) - used);
    const cut = String(i?.harvest?.cut ?? "");
    if (cut) {
      if (!left.has(cut)) {
        const cutQty = Number(i.harvest.cutQty);
        left.set(cut, Math.max(0, (cutQty > 0 ? cutQty : Infinity) - (Number(paid[cut]) || 0)));
      }
      count = Math.min(count, left.get(cut));
      left.set(cut, left.get(cut) - count);
    }
    if (count > 0) rows.push({ id: i.id, name: i.name, count, ...(cut ? { cut } : {}) });
  }
  return { rows, count: rows.reduce((n, r) => n + r.count, 0) };
}

/** What a bounty pays for this much proof, to the copper. Pure. */
function gbBountyAmount(bounty, count) {
  return Math.round((Number(bounty?.perGp) || 0) * (Number(count) || 0) * 100) / 100;
}

/**
 * A board's "Around the market" list with one line added: newest first, the
 * same line not twice in a row, and never more than a few. Pure.
 *
 * @param {Array<{text: string, at: number}>} news
 * @param {{text: string, at: number}} entry
 * @param {number} [keep]
 * @returns {Array}
 */
function gbBoardNewsAdd(news, entry, keep = GB_BOARD_NEWS_KEEP) {
  const list = Array.isArray(news) ? news : [];
  if (!entry?.text) return list;
  const rest = list[0]?.text === entry.text ? list.slice(1) : list;
  return [{ text: String(entry.text), at: Number(entry.at) || 0 }, ...rest].slice(0, Math.max(1, keep));
}

/**
 * The towns that could have a board: the settlements shops belong to, with
 * how many shops and how many open wants each has. A shop with no town (a
 * journal pile, a one-off) has no board. Pure.
 *
 * @param {Array<{town: string, wants: Array}>} shops
 * @returns {Array<{town: string, shops: number, open: number}>}
 */
function gbBoardTowns(shops) {
  const by = new Map();
  for (const s of shops ?? []) {
    const town = String(s?.town ?? "").trim();
    if (!town) continue;
    const row = by.get(town) ?? { town, shops: 0, open: 0 };
    row.shops += 1;
    row.open += (s?.wants ?? []).filter(w => !w?.met).length;
    by.set(town, row);
  }
  return [...by.values()].sort((a, b) => a.town.localeCompare(b.town));
}

/**
 * The shops a player would have heard of: one whose token they can see on the
 * map they are on, or one that already knows one of their characters (a
 * standing, from a haggle, a theft or a want brought in). A GM hears of all of
 * them. A player asking "who buys this hide?" is asking around the market,
 * not reading the GM's notes on every shop in the campaign.
 *
 * @param {Array<{uuid: string, reputation?: Array<{actorUuid: string}>}>} shops
 * @param {{isGM?: boolean, onMap?: Iterable<string>, mine?: Iterable<string>}} [who]
 * @returns {Array}
 */
function gbShopsHeardOf(shops, { isGM = false, onMap = [], mine = [] } = {}) {
  if (isGM) return [...(shops ?? [])];
  const map = new Set(onMap);
  const own = new Set(mine);
  return (shops ?? []).filter(s => map.has(s?.uuid) || (s?.reputation ?? []).some(r => own.has(r?.actorUuid)));
}

/**
 * The want list as a shopkeeper would say it.
 * @param {Array} wants
 * @returns {string}
 */
function gbWantsDescription(wants) {
  if (!wants?.length) return "";

  // Said now rather than handed back as a key, because this is written into the
  // shop's own description and stored there. A card is rendered every time it
  // is read; a description is authored once.
  const lines = (wants ?? []).map(w => game.i18n.format("GRAND-BAZAAR.Shop.WantLine", {
    name: w.name, label: w.label, percent: Math.round(w.multiplier * 100), reason: w.reason
  }));
  return game.i18n.format("GRAND-BAZAAR.Shop.WantList", { lines: lines.join("") });
}

Object.assign(globalThis, {
  GB_WANT_TIERS, GB_WANT_REASONS, GB_WANT_COUNT, GB_WANT_PARTS, GB_WANT_RARE_PARTS, GB_RARE_WANT_CHANCE,
  GB_PART_WANT_REASONS, GB_PART_WANT_CHANCE, GB_CLAIM_DAYS_DEFAULT, GB_NOTICE_ICON, GB_BOARD_PIN_ICON,
  GB_BOARD_NEWS_KEEP
});

(globalThis.GB_RAN ??= new Set()).add("scripts/wants.js");
