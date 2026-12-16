/**
 * grand-bazaar | unidentified.js
 *
 * A loot pile's magic, unidentified: what it looks like, and how strong it
 * feels, never what it does.
 *
 * dnd5e already knows how to hide an item: an unidentified one shows players
 * only its unidentified name and description, and no price. What it lacks is
 * the words. This decides which of a pile's items are magic enough to hide,
 * and writes them a name from their look ("Grey-green cloak") and a
 * description of that look with one sense of their strength by rarity. The
 * same item always reads the same. Writing it, and when, lives in
 * unidentified-ui.js. See docs/superpowers/specs/2026-10-04-unidentified-loot-design.md.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/**
 * How strong it feels, by rarity: the one hint a description gives. Nothing
 * here says what it does.
 */
const GB_VEIL_SENSES = Object.freeze({
  common: "Something about it is not quite ordinary.",
  uncommon: "It is faintly warm to the touch.",
  rare: "It hums, a little, in your teeth when you hold it.",
  veryRare: "Colours seem brighter near it.",
  legendary: "The air goes still around it."
});

/** The same, for a pair or a bundle: boots, gloves, arrows are "they". */
const GB_VEIL_SENSES_THEY = Object.freeze({
  common: "Something about them is not quite ordinary.",
  uncommon: "They are faintly warm to the touch.",
  rare: "They hum, a little, in your teeth when you hold them.",
  veryRare: "Colours seem brighter near them.",
  legendary: "The air goes still around them."
});

/** The kinds that are a pair or a bundle. */
const GB_VEIL_PLURAL = new Set(["boots", "slippers", "gloves", "gauntlets", "bracers", "ammunition"]);

/** A weapon's kind, by dnd5e's base item id. */
const GB_VEIL_WEAPONS = Object.freeze({
  longsword: "sword", shortsword: "sword", greatsword: "sword", scimitar: "sword", rapier: "sword",
  handaxe: "axe", battleaxe: "axe", greataxe: "axe",
  spear: "spear", pike: "spear", javelin: "spear", trident: "spear", glaive: "spear", halberd: "spear", lance: "spear",
  longbow: "bow", shortbow: "bow",
  lightcrossbow: "crossbow", heavycrossbow: "crossbow", handcrossbow: "crossbow",
  dagger: "dagger",
  warhammer: "hammer", lighthammer: "hammer", maul: "hammer",
  quarterstaff: "staff"
});

/** Worn and carried things, by a word in their name, in the order they are tried. */
const GB_VEIL_WORDS = Object.freeze([
  ["ring", /\bring\b/i], ["brooch", /\b(brooch|pin)\b/i], ["amulet", /\b(amulet|necklace|periapt|medallion|talisman|pendant)\b/i],
  ["cloak", /\b(cloak|cape|mantle|robe)\b/i], ["slippers", /\b(slippers|shoes)\b/i], ["boots", /\bboots\b/i],
  ["gauntlets", /\bgauntlets\b/i], ["gloves", /\bgloves\b/i], ["belt", /\b(belt|girdle)\b/i], ["bracers", /\bbracers\b/i],
  ["circlet", /\b(circlet|crown|headband|diadem)\b/i], ["helm", /\b(helm|helmet)\b/i], ["hat", /\b(hat|cap|hood)\b/i],
  ["bag", /\b(bag|sack|haversack|pouch)\b/i], ["horn", /\bhorn\b/i], ["figurine", /\bfigurine\b/i],
  ["stone", /\b(stone|ioun)\b/i], ["wand", /\bwand\b/i], ["rod", /\brod\b/i], ["staff", /\bstaff\b/i]
]);

/** [name, sentence] pairs, by kind. */
const GB_VEIL_PLAIN = Object.freeze({
  sword: [["Notched steel", "A plain steel blade with a nick near the guard and a grip wound in old leather."],
    ["Blue-sheened", "A long blade with a faint blue sheen along its edge, the hilt wrapped in dark cord."],
    ["Black-hilted", "A straight blade under a hilt of blackened wood, its pommel a smooth grey stone."],
    ["Wire-wound", "A slender blade, its grip wound in fine copper wire gone green with age."]],
  axe: [["Bearded", "An axe with a long bearded head and a haft polished smooth by many hands."],
    ["Pitted iron", "A heavy axe head of pitted iron, bound to its haft with tarred cord."],
    ["Broad-bladed", "A broad blade on a short haft, a line of tiny marks stamped along its cheek."],
    ["Ash-hafted", "A clean axe head on a pale ash haft, the wood oiled to a soft shine."]],
  spear: [["Leaf-bladed", "A long spear with a leaf-shaped head and a socket bound in wire."],
    ["Grey-shafted", "A spear of grey wood, its point narrow and bright, a strip of red cloth knotted below it."],
    ["Barbed", "A spear head with two small barbs, set on a shaft scored with shallow rings."],
    ["Long-socketed", "A spear with a long iron socket and a point that has been sharpened often."]],
  bow: [["Recurved", "A recurved bow of layered horn and wood, its string waxed and taut."],
    ["Yew", "A tall bow of pale yew, the grip wrapped in green leather."],
    ["Dark-limbed", "A bow with dark, glossy limbs and tips capped in bone."],
    ["Painted", "A short bow painted with faded rings of ochre and white."]],
  crossbow: [["Brass-fitted", "A crossbow with brass fittings and a stock of reddish wood."],
    ["Heavy-stocked", "A crossbow with a thick stock and a steel bow, its trigger worn bright."],
    ["Lacquered", "A crossbow lacquered black, the lacquer cracked in a fine web."],
    ["Small", "A small crossbow, light in the hand, its string of twisted gut."]],
  dagger: [["Narrow", "A narrow blade no longer than a hand, its point needle-fine."],
    ["Horn-handled", "A short blade with a handle of polished horn and a plain cross-guard."],
    ["Curved", "A curved knife, its edge rippled like water in a still pool."],
    ["Silver-pommeled", "A plain dagger whose pommel is a small ball of tarnished silver."]],
  hammer: [["Square-headed", "A hammer with a square iron head, the haft banded where it meets the steel."],
    ["Spiked", "A heavy hammer with a spike on its back, the handle wrapped in rawhide."],
    ["Dark iron", "A hammer of dark iron, its face worn smooth by long use."],
    ["Long-hafted", "A long-hafted hammer, its head small and dense, the wood dark with oil."]],
  staff: [["Knotted", "A staff of knotted wood, the knots worn glossy where hands have held it."],
    ["Iron-shod", "A straight staff shod in iron at both ends."],
    ["Pale", "A pale, smooth staff, almost white, light for its length."],
    ["Carved", "A staff carved along its length with a spiral of tiny leaves."]],
  weapon: [["Worn", "A well-used weapon, its edges and grip marked by long service."],
    ["Dark", "A weapon of dark metal, heavier than it looks."],
    ["Plain", "A plain weapon with nothing to mark it out but its good balance."],
    ["Banded", "A weapon whose grip is banded with thin strips of brass."]],
  armour: [["Dented", "A suit of armour with old dents hammered nearly flat."],
    ["Dark-lacquered", "Armour lacquered nearly black, the lacquer chipped at the edges."],
    ["Riveted", "Armour fastened with rows of small bright rivets, each polished."],
    ["Patched", "Well-made armour, patched in places with newer pieces that do not quite match."]],
  shield: [["Round", "A round shield, its rim bound in iron and its face painted over more than once."],
    ["Battered", "A shield scarred by many blows, its boss dented but whole."],
    ["Kite-shaped", "A tall kite-shaped shield faced in faded green."],
    ["Small", "A small shield, light on the arm, its straps renewed."]],
  ring: [["Tarnished silver", "A band of silver gone dark with tarnish, worn thin on one side."],
    ["Plain gold", "A plain gold band, heavier than it looks, without a mark on it."],
    ["Stone-set", "A narrow ring set with a smoky stone the size of a lentil."],
    ["Twisted", "A ring of two strands of metal twisted together, one pale and one dark."]],
  amulet: [["Smooth-stone", "A smooth stone pendant on a leather thong, polished by handling."],
    ["Silver-chained", "A small disc on a fine silver chain, its face worn blank."],
    ["Glass", "A pendant of dark green glass with a bubble trapped inside."],
    ["Carved bone", "A pendant of bone carved into a closed eye, on a cord of braided hair."]],
  cloak: [["Grey-green", "A cloak of grey-green wool, fastened with a bone pin carved like a leaf."],
    ["Deep blue", "A long cloak of deep blue cloth, its hem frayed and mended."],
    ["Patchwork", "A cloak sewn from many patches of brown and grey."],
    ["Fur-lined", "A heavy cloak lined with short grey fur, the clasp a plain iron ring."]],
  boots: [["Soft leather", "Soft leather boots, laced to the calf, the soles hardly worn."],
    ["Tall black", "Tall black boots, polished, with small silver buckles."],
    ["Fur-trimmed", "Boots of brown hide trimmed with fur at the top."],
    ["Scuffed", "A pair of scuffed travelling boots, mended at the heel."]],
  gloves: [["Thin leather", "A pair of thin leather gloves, supple as skin."],
    ["Studded", "Gloves of thick hide studded across the knuckles."],
    ["Embroidered", "Fine gloves embroidered at the cuff with a pattern of vines."],
    ["Fingerless", "Fingerless gloves of grey felt, darned at the thumbs."]],
  belt: [["Wide leather", "A wide leather belt with a heavy bronze buckle."],
    ["Linked", "A belt of small linked plates that moves like cloth."],
    ["Woven", "A belt woven from bright threads in a zigzag pattern."],
    ["Plain", "A plain belt of dark leather, its holes stretched by long use."]],
  bracers: [["Tooled", "A pair of leather bracers tooled with a pattern of interlocking rings."],
    ["Bronze", "Bracers of thin bronze, greened at the edges."],
    ["Laced", "Bracers laced with red cord along the inner wrist."],
    ["Scarred", "Hard leather bracers scarred by blades and bowstrings."]],
  circlet: [["Thin silver", "A thin silver band to sit on the brow, set with one pale stone."],
    ["Braided", "A circlet of three braided wires, gold, copper and iron."],
    ["Leaf-worked", "A circlet worked into a ring of tiny metal leaves."],
    ["Plain", "A plain band of polished copper-coloured metal, cut to sit on a brow."]],
  helm: [["Open-faced", "An open-faced helm with a short nasal guard."],
    ["Crested", "A helm with a low crest worn down by the years."],
    ["Felt", "A felt cap with a narrow brim, sweat-stained at the band."],
    ["Rounded", "A rounded iron helm, plain and snug, its lining recently replaced."]],
  bag: [["Worn leather", "A worn leather bag with a flap and a single brass toggle."],
    ["Drawstring", "A small drawstring bag of heavy brown cloth."],
    ["Embroidered", "A bag of dark cloth embroidered with tiny silver stars."],
    ["Patched", "A patched canvas sack, its drawstring knotted twice."]],
  horn: [["Banded", "A curved horn banded in brass at the mouth and the bell."],
    ["Pale", "A pale horn, smooth and unmarked, with a worn leather strap."],
    ["Spiral", "A horn with a gentle spiral to it, its tip capped in iron."],
    ["Carved", "A horn carved along its length with running beasts."]],
  figurine: [["Small stone", "A small figure of a beast carved from grey stone, smooth from handling."],
    ["Onyx", "A dark figurine no taller than a thumb, polished to a shine."],
    ["Ivory", "A tiny ivory figure, yellowed, of some four-legged animal."],
    ["Bronze", "A small bronze figure of a bird with folded wings."]],
  stone: [["Smooth grey", "A smooth grey stone, round as an egg."],
    ["Pale pink", "A pale pink stone, faceted unevenly, about the size of a plum."],
    ["Dark", "A dark stone, slightly oily to the touch, its surface dull."],
    ["Milky", "A milky stone with a faint ring of colour around its middle."]],
  wand: [["Slender", "A slender stick of dark wood, its tip worn smooth."],
    ["Bone", "A short rod of carved bone, yellowed, ringed with fine lines."],
    ["Silver-tipped", "A wand of pale wood tipped with silver."],
    ["Crooked", "A crooked little wand of blackthorn, its bark left on."]],
  rod: [["Iron", "A plain iron rod as long as a forearm, capped at both ends."],
    ["Banded", "A rod banded with rings of copper and silver."],
    ["Heavy", "A heavy, smooth rod of dark metal, one end slightly flared."],
    ["Studded", "A rod studded with small dull stones along its length."]],
  potion: [["Cloudy", "A stoppered vial of cloudy liquid that settles slowly when shaken."],
    ["Amber", "A small bottle of amber liquid, sealed with red wax."],
    ["Swirling", "A flask of dark liquid with faint swirls that do not quite settle."],
    ["Pale blue", "A thin glass vial of pale blue liquid, stoppered with cork."]],
  oil: [["Thick", "A small flask of thick, slow-moving oil, the glass greasy to the touch."],
    ["Golden", "A sealed vial of golden oil that clings to the glass."],
    ["Clear", "A flask of oil so clear it is hard to see, until the light catches it."],
    ["Dark", "A stoppered pot of dark oil smelling faintly of resin."]],
  scroll: [["Sealed", "A rolled sheet of heavy paper, sealed with a blob of plain wax."],
    ["Vellum", "A scroll of fine vellum, tied with a faded ribbon."],
    ["Water-stained", "A water-stained scroll, its writing small and close."],
    ["Tightly bound", "A tightly bound scroll in an unfamiliar, angular hand."]],
  ammunition: [["Bright-tipped", "A small bundle of ammunition, each piece tipped in bright metal."],
    ["Dark-tipped", "A bundle of ammunition with dark, narrow heads, tied with twine."],
    ["Notched", "A handful of ammunition, each piece notched with a small mark."],
    ["Waxed", "A small bundle of ammunition, its bindings waxed against the wet."]],
  hat: [["Wide-brimmed", "A wide-brimmed hat of dark felt, its band faded."],
    ["Feathered", "A soft hat with a single long feather tucked in its band."],
    ["Plain wool", "A plain wool cap, close-fitting and well worn."],
    ["Pointed", "A tall pointed hat of stiff cloth, its tip bent over."]],
  slippers: [["Soft", "A pair of soft slippers of grey felt."],
    ["Embroidered", "Slippers embroidered with tiny flowers along the toes."],
    ["Worn", "A pair of worn house slippers, the soles thin."],
    ["Velvet", "Slippers of dark velvet with pointed toes."]],
  gauntlets: [["Steel", "A pair of steel gauntlets, the fingers jointed in small plates."],
    ["Blackened", "Blackened iron gauntlets with leather palms."],
    ["Riveted", "Heavy gauntlets riveted along the back of the hand."],
    ["Brass-knuckled", "Gauntlets with knuckle plates of brass, dented from use."]],
  brooch: [["Round", "A round brooch of bronze, its pin long and bright."],
    ["Enamelled", "A small brooch enamelled in blue and white."],
    ["Silver", "A silver brooch shaped like a knot."],
    ["Garnet-set", "A brooch set with three small dark-red stones."]],
  trinket: [["Curious", "A small object of uncertain purpose, carefully made."],
    ["Worn", "A worn little thing, handled often by someone who valued it."],
    ["Odd", "An odd piece of craftwork, heavier than its size suggests."],
    ["Small", "A small, finely made trinket with no maker's mark."]]
});

/** The Norse setting pack's own, beside the plain ones. */
const GB_VEIL_NORSE = Object.freeze({
  sword: [["Rune-etched", "A blade with a line of runes etched near the hilt, too worn to read."],
    ["Pattern-welded", "A blade whose steel shows a pattern like rippling water, the hilt bound in silver wire."]],
  axe: [["Rune-cut", "A broad axe with runes cut into its cheek and a haft of dark ash."],
    ["Silver-inlaid", "An axe head inlaid with twisting silver lines that knot and unknot."]],
  spear: [["Rune-cut", "A spear whose socket is cut with runes, the shaft of ash wound with red thread."],
    ["Winged", "A spear with small wings below its head, the iron dark and well kept."]],
  bow: [["Elm", "A bow of pale elm with a grip of plaited walrus hide."],
    ["Horn-tipped", "A bow tipped in reindeer horn, its string of twisted sinew."]],
  crossbow: [["Iron-bound", "A crossbow bound in iron bands, its stock carved with a coiling beast."],
    ["Whale-bone", "A crossbow fitted with whale-bone, smooth and pale."]],
  dagger: [["Seax", "A single-edged knife with a heavy back, its handle wrapped in birch bark."],
    ["Walrus-ivory", "A short knife with a handle of yellowed walrus ivory."]],
  hammer: [["Rune-struck", "A short hammer with a rune struck deep into each face."],
    ["Iron-headed", "A hammer with a blunt iron head shaped like a squat tooth."]],
  staff: [["Rune-carved", "A staff carved from top to foot with runes worn soft by hands."],
    ["Driftwood", "A staff of silvered driftwood, salt-white and light."]],
  weapon: [["Rune-marked", "A weapon marked with a single rune near the grip."],
    ["Sea-worn", "A weapon worn by salt and wind, still sound."]],
  armour: [["Ring-mail", "A shirt of small iron rings, each riveted shut."],
    ["Walrus-hide", "Armour of thick walrus hide, stiff and dark with oil."]],
  shield: [["Linden", "A round linden shield, its face painted with a faded coiling beast."],
    ["Iron-rimmed", "A round shield rimmed in iron, its boss a plain dome."]],
  ring: [["Rune-cut", "A heavy ring of iron with a rune cut on its inside."],
    ["Hacksilver", "A ring of hammered silver, one side clipped as if for payment."]],
  amulet: [["Hammer-shaped", "A small pendant shaped like a hammer, on a cord of braided hair."],
    ["Amber-bead", "A string of amber beads with a single carved bone among them."]],
  cloak: [["Sealskin", "A cloak of sealskin, sleek and dark, fastened with a bronze ring-pin."],
    ["Wolf-pelt", "A cloak of grey wolf pelt, the head left on as a hood."]],
  boots: [["Reindeer-hide", "Boots of reindeer hide, the fur turned inward."],
    ["Turnshoe", "Soft turnshoes of oiled leather, stitched with sinew."]],
  gloves: [["Sealskin", "Gloves of sealskin, close-fitting and supple."],
    ["Mail-backed", "Gloves with small iron rings sewn across their backs."]],
  belt: [["Knotwork", "A belt whose buckle is a knot of bronze beasts biting each other's tails."],
    ["Walrus-hide", "A belt of walrus hide hung with small iron rings."]],
  bracers: [["Rune-stamped", "Leather bracers stamped with a row of runes."],
    ["Twisted-silver", "Arm rings of twisted silver, wide and heavy."]],
  circlet: [["Iron", "A plain circlet of black iron with a small knot at the brow."],
    ["Amber-set", "A band of bronze set with a single piece of amber."]],
  helm: [["Spectacled", "A round iron helm with spectacle guards around the eyes."],
    ["Fur-lined", "A helm lined with fur, its iron dark with soot."]],
  bag: [["Sealskin", "A small sealskin bag, the seams sewn with sinew."],
    ["Rune-stitched", "A bag of grey wool stitched with a rune in red thread."]],
  horn: [["Drinking", "A drinking horn rimmed in silver, carved with running wolves."],
    ["Aurochs", "A great curved aurochs horn, banded in iron at the mouth."]],
  figurine: [["Walrus-ivory", "A small walrus-ivory figure of a seated man with a long beard."],
    ["Soapstone", "A little soapstone figure of a raven, its eyes two dots of tin."]],
  stone: [["Rune-scratched", "A flat grey stone with a single rune scratched into one face."],
    ["Sea-polished", "A sea-polished stone with a natural hole through its middle."]],
  wand: [["Rune-cut", "A short stick of rowan with runes cut along it."],
    ["Bone", "A thin rod of whale-bone, smooth and pale."]],
  rod: [["Rune-banded", "An iron rod banded with a single line of runes."],
    ["Antler", "A rod of antler, polished, its tines cut away."]],
  potion: [["Mead-dark", "A clay flask of something dark and sweet-smelling, sealed with pitch."],
    ["Horn-stoppered", "A small horn vessel stoppered with wood, something sloshing within."]],
  oil: [["Seal-fat", "A small pot of pale oil that smells of the sea."],
    ["Pitch-sealed", "A flask of oil sealed with black pitch."]],
  scroll: [["Birch-bark", "A strip of birch bark scratched with close lines of runes."],
    ["Rune-staved", "A rolled hide marked in runes along its edge."]],
  ammunition: [["Goose-fletched", "A bundle of ammunition fletched with grey goose feathers, bound with sinew."],
    ["Rune-marked", "A bundle of ammunition, each shaft marked with a single rune."]],
  hat: [["Fur", "A round fur hat, the fur worn thin at the brow."],
    ["Hooded", "A woollen hood, dyed a deep red, its edge stitched in a zigzag."]],
  slippers: [["Sealskin", "Soft sealskin shoes, stitched with sinew."],
    ["Felted", "Felted wool shoes, thick and soft."]],
  gauntlets: [["Mail", "Gauntlets of fine mail over padded wool."],
    ["Iron-backed", "Leather gauntlets with iron plates sewn across the backs."]],
  brooch: [["Ring-pin", "A bronze ring-pin, its ring worked with interlace."],
    ["Trefoil", "A three-lobed brooch of gilt bronze, worn smooth at the edges."]],
  trinket: [["Rune-scratched", "A small worn thing with a rune scratched into it."],
    ["Hacksilver", "A lump of worked silver, cut from something larger."]]
});

/** Each kind's looks, as {name, sentence}: the plain ones, and the Norse ones beside them. */
const GB_VEIL_LOOKS = Object.freeze({
  generic: Object.freeze(Object.fromEntries(Object.entries(GB_VEIL_PLAIN).map(([kind, list]) => [kind, list.map(([name, sentence]) => Object.freeze({ name, sentence }))]))),
  norse: Object.freeze(Object.fromEntries(Object.entries(GB_VEIL_NORSE).map(([kind, list]) => [kind, list.map(([name, sentence]) => Object.freeze({ name, sentence }))])))
});

/** The rarity a description's sense reads: none recorded reads as uncommon. */
function gbVeilRarity(item) {
  const raw = String(item?.system?.rarity ?? "").trim();
  if (!raw) return "uncommon";
  const rarity = gbNormalizeRarity(raw);
  // gbNormalizeRarity reads words it does not know as common; only "common" is.
  return rarity === "common" && raw.toLowerCase().replace(/[\s_-]+/g, "") !== "common" ? "uncommon" : rarity;
}

/**
 * Plain bonus gear: a weapon, armour, shield or ammunition whose name carries
 * its +N ("Longsword +1", "+2 Shield", "Arrow +1"). It is what it says it is.
 * A unique magic weapon or armour (a Flame Tongue, Dragon Scale Mail) is not,
 * and a +1 on anything else (a Wand of the War Mage, +1) does not count.
 *
 * @param {object} item
 * @returns {boolean}
 */
function gbIsPlainBonusGear(item) {
  // One that asks to be attuned is never plain: a Moon Sickle, +1.
  const attune = item?.system?.attunement;
  if (attune === "required" || attune === true || Number(attune) === 1) return false;
  const sub = String(item?.system?.type?.value ?? "");
  const gear = item?.type === "weapon" || (item?.type === "equipment" && ["light", "medium", "heavy", "shield"].includes(sub))
    || (item?.type === "consumable" && sub === "ammo");
  return gear && /(?:^|\s)\+\d+\b/.test(String(item?.name ?? ""));
}

/**
 * Whether a pile's item is magic enough to arrive unidentified: a thing (not a
 * spell or a feature) uncommon or better (the owner, 0.110.1), or with a magic
 * bonus or the magical property and no rarity recorded, which reads as
 * uncommon. Common magic (a Potion of Healing) and plain bonus gear
 * (gbIsPlainBonusGear) arrive as they are. Never one already unidentified, a
 * harvested part, or one of the Bazaar's services.
 *
 * @param {object} item  an Item or its data
 * @returns {boolean}
 */
function gbIsVeilable(item) {
  const sys = item?.system ?? {};
  if (!GB_APPRAISE_TYPES.has(item?.type) || sys.identified === false) return false;
  // A creature's own attacks, magical or not, are its anatomy: the harvest reads them by name.
  if (String(sys.type?.value ?? "") === "natural") return false;
  // Hidden once and identified since: what the party has learned stays learned.
  if (item.flags?.["grand-bazaar"]?.veiled) return false;
  if (item.flags?.["grand-bazaar"]?.harvest || gbIsServiceStock(item)) return false;
  const raw = String(sys.rarity ?? "").trim();
  // Common only when it says common: a rarity in words of its own ("Rare
  // (requires attunement)") is magic, read as uncommon.
  if (raw.toLowerCase().replace(/[\s_-]+/g, "") === "common") return false;
  const magic = !!raw || Number(sys.magicalBonus) > 0 || Number(sys.armor?.magicalBonus) > 0
    || [...(sys.properties ?? [])].includes("mgc");
  return magic && !gbIsPlainBonusGear(item);
}

/**
 * What kind of thing it is, as its name will say: a weapon by its base item,
 * armour and shields by weight, a potion, oil or scroll by its consumable
 * type, a worn or carried thing by a word in its name; else a trinket.
 *
 * @param {object} item
 * @returns {string}
 */
function gbVeilKind(item) {
  const sys = item?.system ?? {};
  const sub = String(sys.type?.value ?? "");
  const name = String(item?.name ?? "");
  if (item?.type === "weapon") return GB_VEIL_WEAPONS[String(sys.type?.baseItem ?? "")] ?? "weapon";
  if (item?.type === "equipment" && ["light", "medium", "heavy"].includes(sub)) return "armour";
  if (item?.type === "equipment" && sub === "shield") return "shield";
  if (item?.type === "consumable") {
    if (sub === "potion") return /^oil\b/i.test(name) ? "oil" : "potion";
    if (sub === "ammo") return "ammunition";
    if (["scroll", "wand", "rod"].includes(sub)) return sub;
  }
  if (sub === "ring") return "ring";
  return GB_VEIL_WORDS.find(([, word]) => word.test(name))?.[0] ?? "trinket";
}

/**
 * An unidentified item's name and description: its look ("Grey-green cloak"),
 * and that look in a sentence with how strong it feels. The same item always
 * reads the same.
 *
 * @param {object} item
 * @param {{norse?: boolean}} [opts]  a world on the Norse setting pack draws on its looks too
 * @returns {{name: string, description: string}}
 */
function gbVeilText(item, { norse = false } = {}) {
  const kind = gbVeilKind(item);
  const pool = [...(GB_VEIL_LOOKS.generic[kind] ?? GB_VEIL_LOOKS.generic.trinket),
    ...(norse ? GB_VEIL_LOOKS.norse[kind] ?? GB_VEIL_LOOKS.norse.trinket : [])];
  const look = gbMakeRng(`${kind}|${item?.name ?? ""}`).pick(pool);
  const name = `${look.name} ${kind}`;
  return {
    name: name.charAt(0).toUpperCase() + name.slice(1),
    description: `<p>${look.sentence} ${(GB_VEIL_PLURAL.has(kind) ? GB_VEIL_SENSES_THEY : GB_VEIL_SENSES)[gbVeilRarity(item)]
      ?? GB_VEIL_SENSES.uncommon}</p>`
  };
}

/**
 * The update that makes an item unidentified, or null when it is not one to
 * hide: dnd5e's own flag, its unidentified name and description (each only
 * when empty, so a GM's own words stay), and a note that the Bazaar did it.
 *
 * @param {object} item
 * @param {{norse?: boolean}} [opts]
 * @returns {object|null}
 */
function gbVeilUpdate(item, { norse = false } = {}) {
  if (!gbIsVeilable(item)) return null;
  const text = gbVeilText(item, { norse });
  const own = item.system?.unidentified ?? {};
  return {
    "system.identified": false,
    ...(String(own.name ?? "").trim() ? {} : { "system.unidentified.name": text.name }),
    ...(String(own.description ?? "").trim() ? {} : { "system.unidentified.description": text.description }),
    "flags.grand-bazaar.veiled": true
  };
}

Object.assign(globalThis, {
  GB_VEIL_SENSES, GB_VEIL_SENSES_THEY, GB_VEIL_PLURAL, GB_VEIL_WEAPONS, GB_VEIL_LOOKS
});

(globalThis.GB_RAN ??= new Set()).add("scripts/unidentified.js");
