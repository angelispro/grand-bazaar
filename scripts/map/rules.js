// Angel's Emporium map moments: which approved look each moment plays and who plays its parts (2026-12, the owner's
// picks from ~/Game/docs/hero-fx/emporium-a.html and emporium-b.html). Pure, tested.
//   sale     The sale, look B "tally thread": a thread from the buyer to the keeper, coin marks, the stamp, the thing
//            bought rides back. B the buyer, K the shop's token.
//   caught   Caught stealing, look C "the shop's light flares": the keeper's lantern flares and its beam finds the
//            thief. T the thief, K the shop's token, b a bystander the beam passes (the nearest other token, if any).
//   made     A commission finished, look A "hammer and anvil", with the name struck into its card. S the smith's
//            shop token, C the one who commissioned it.
//   reveal   Identify, look C "the burn": the card burns from the unknown face to the true one. h1 the holder's
//            token, h2-h4 the party's tokens nearby (their rims catch the light).
// Open and closed (5B, the lantern) and restock day (6A, lanterns in turn) are the lantern's own (engine lanterns).
//   set      which page: "A" fx-emporium-a.js, "B" fx-emporium-b.js
//   pal      how the page takes its palette: "object" (page A) or "key" (page B)
//   cast     where each part's token comes from (castParts): "self" the moment's anchor, or a pool by name
//   parts    the parts in order, for a moment whose page has no scene() (the reveal sets its tokens in play)
//   homes    the review spots of those parts (the page's own setup())
//   need     parts without which the moment is not drawn on the map (a sale needs its buyer)
//   rel      two parts whose review spots and real places lay out the moment's fixed spots (relMap)
//   hud      the moment draws a card on the screen too
//   dur      how long it runs (the page's timing); tail: seconds the last frame stands before it fades (a card to read)
const SELF = { from: "self" };
export const MOMENTS = {
  sale: { set: "A", name: "sale", look: "B", pal: "object", cast: { B: { from: "actor" }, K: SELF }, need: ["B", "K"], dur: 1.95 },
  caught: { set: "A", name: "steal", look: "C", pal: "object", cast: { T: { from: "actor" }, K: SELF, b: { from: "near" } }, need: ["T", "K"], rel: ["K", "T"], dur: 3.3 },
  made: { set: "A", name: "commission", look: "A", pal: "object", cast: { S: SELF, C: { from: "actor" } }, hud: "middle", dur: 5.4 },
  reveal: { set: "B", name: "reveal", look: "C", pal: "key", parts: ["h1", "h2", "h3", "h4"], homes: { h1: [262, 420], h2: [702, 424], h3: [236, 132], h4: [726, 128] }, cast: { h1: SELF, h2: { from: "party" }, h3: { from: "party" }, h4: { from: "party" } }, hud: "middle", dur: 4.6, tail: 1.6 }
};
/** Every moment a GM's message may name: the four above, the hours' change and restock day. */
export const KINDS = [...Object.keys(MOMENTS), "hours", "restock"];
/** The fade after a moment's last frame, when it has a tail. */
export const FADE = 0.5;
/** The most moments one screen draws at once (the lantern aside). */
export const MAX_LIVE = 3;
/** How long a moment stands in all: its run, its tail and the fade. */
export const lengthOf = (spec) => (spec ? spec.dur + (spec.tail ? spec.tail + FADE : 0) : 0);
