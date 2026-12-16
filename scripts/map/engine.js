// Angel's Emporium map moments, the live engine (2026-12): plays the owner's picks over the real canvas. The moments
// are the design pages' own (scripts/map/moments.js, generated from tools/fx-src), written against a small stage API
// (st.sprite, st.size, st.token, st.dim, st.shake, layers groundN / groundA / fxN / fxA, a screen layer st.hud). Here
// that API is laid over the scene: the ground layers under the tokens, the effect layers above them, scaled so a
// review grid square is a scene grid square and placed on the acting token; the screen layer is a 960 x 540 review
// screen laid over the real one. Real tokens stand in for the stage's tokens through Ref, which turns the moment's
// writes into offsets on the token mesh and puts everything back after. This is The Warband 1.6.0's engine (itself
// Ancestral Weapons 1.21.0's), cut to what the Emporium needs; the lanterns (5B, 6A) are the Emporium's own.
// Nothing here runs at import: the moments and their painters load on the first use (import("./moments.js")).
import { frameFor, reviewRadius, capShake, castParts, anchorPart, nearest, cleanup, glowPlan, RT_KEEP, hudFrame, stageLocal, relMap, restockPlan, REVIEW_GRID, lastingDue } from "./frame.js";
import { MOMENTS, MAX_LIVE, FADE, lengthOf } from "./rules.js";

export const MOD = "grand-bazaar";
let bundle = null, loaded = null;
/** The moments and their painters, loaded once on the first use. */
export const loadMoments = () => (bundle ??= import("./moments.js").then((B) => (loaded = B)));

const pt = (x, y) => ({ x, y, set(a, b = a) { this.x = a; this.y = b; return this; }, copyFrom(p) { this.x = p.x; this.y = p.y; return this; } });
const meshOf = (t) => (t?.mesh && !t.mesh.destroyed ? t.mesh : null);
const kill = (obj) => { if (obj && !obj.destroyed) obj.destroy({ children: true }); };
/** Where a token is drawn now: its mesh follows a gliding token; token.center is the document's. */
export const centreOf = (t) => {
  const m = meshOf(t);
  if (m?.position && Number.isFinite(m.position.x) && Number.isFinite(m.position.y)) return { x: m.position.x, y: m.position.y };
  return t?.center ?? { x: 0, y: 0 };
};
/** Whether this screen shows a token: on the canvas, not hidden from it, in its sight. */
export const seen = (t) => !!t && !t.destroyed && t.visible !== false && !(t.document?.hidden && !game.user?.isGM);

/* ---------- the layers ---------- */
/** The layer over the tokens that moments draw their light on (sorted just above the token art). */
function fxLayer() {
  const parent = canvas.interface ?? canvas.stage;
  let c = parent.children?.find?.((ch) => ch.name === "grand-bazaar-fx-layer" && !ch.destroyed);
  if (!c) {
    c = new PIXI.Container();
    c.name = "grand-bazaar-fx-layer";
    c.eventMode = "none";
    c.zIndex = (Number(canvas.tokens?.zIndex) || 200) + 1;
    parent.addChild(c);
  }
  return c;
}
function spawn() { const c = new PIXI.Container(); c.eventMode = "none"; fxLayer().addChild(c); return c; }
/** Under the tokens: a container in the primary group, sorted just under them (it dims with the map at night). */
function spawnBack(token) {
  const primary = canvas.primary;
  if (!primary) return spawn();
  const c = new PIXI.Container();
  c.eventMode = "none";
  c.elevation = token?.document?.elevation ?? 0;
  c.sortLayer = (globalThis.foundry?.canvas?.groups?.PrimaryCanvasGroup?.SORT_LAYERS?.TOKENS ?? 700) - 1;
  primary.addChild(c);
  primary.sortDirty = true;
  return c;
}

/** A token as a moment sees it: home and radius in review units, and writes that become offsets on the real mesh. */
class Ref {
  constructor(token, home, r, frame, phantom = null) {
    this.token = token; this.phantom = phantom; this.k = frame.k;
    this.home = { x: home.x, y: home.y, r };
    this.position = pt(home.x, home.y); this.scale = pt(r / 118, r / 118);
    this.rotation = 0; this.alpha = 1; this.visible = true; this.tint = 0xffffff; this.filters = null;
    const m = meshOf(token);
    this.texture = m?.texture ?? PIXI.Texture.EMPTY;
    // A copy of the picture drawn at the moment's nominal token scale covers the real token.
    const tw = Number(this.texture?.width) || 0, mw = Math.abs(Number(m?.width)) || Number(token?.w) || 0;
    this.fit = tw && mw ? (mw / (tw * frame.k)) / (r / 118) : 1;
    this.base = null;
  }
  get x() { return this.position.x; } set x(v) { this.position.x = v; }
  get y() { return this.position.y; } set y(v) { this.position.y = v; }
  apply() {
    const m = meshOf(this.token);
    if (!m || this.phantom) return;
    const b = (this.base ??= { x: m.position?.x, y: m.position?.y, sx: m.scale?.x ?? 1, sy: m.scale?.y ?? 1, rot: m.rotation, alpha: m.alpha, tint: m.tint, moved: false, scaled: false, turned: false, faded: false, tinted: false });
    const n = this.home.r / 118, dx = this.position.x - this.home.x, dy = this.position.y - this.home.y;
    if ((dx || dy || b.moved) && m.position && Number.isFinite(b.x)) { b.moved = true; m.position.set(b.x + this.k * dx, b.y + this.k * dy); }
    if ((this.scale.x !== n || this.scale.y !== n || b.scaled) && m.scale) { b.scaled = true; m.scale.set(b.sx * this.scale.x / n, b.sy * this.scale.y / n); }
    if (this.rotation || b.turned) { b.turned = true; m.rotation = (b.rot ?? 0) + this.rotation; }
    const a = this.visible === false ? 0 : this.alpha;
    if (a !== 1 || b.faded) { b.faded = true; m.alpha = (b.alpha ?? 1) * a; }
    if (this.tint !== 0xffffff || b.tinted) { b.tinted = true; m.tint = this.tint; }
    // No filter is ever put on a token (many shops, cheap): a moment's filters on a token are left out.
  }
  restore() {
    const m = meshOf(this.token), b = this.base;
    if (!m || !b) return;
    if (b.moved && m.position) m.position.set(b.x, b.y);
    if (b.scaled && m.scale) m.scale.set(b.sx, b.sy);
    if (b.turned) m.rotation = b.rot;
    if (b.faded) m.alpha = b.alpha;
    if (b.tinted) m.tint = b.tint;
    this.base = null;
    try { this.token?.renderFlags?.set?.({ refreshMesh: true, refreshPosition: true }); } catch { /* older core */ }
  }
}

/** The stage a moment draws on, laid over the canvas around the acting token. */
class LiveStage {
  constructor(B, token, frame, cast, extra = {}) {
    const S = B.Stage.Stage.prototype;
    this.live = true; this.calm = !!extra.calm;
    this.sprite = S.sprite; this.size = S.size; this.bolt = S.bolt;
    this.frame = frame; this.k = frame.k; this.cast = cast; this.toks = {}; this.refs = [];
    // The real words and pictures (never the review's placeholders): see tools/build-fx-live.mjs.
    this.words = extra.words ?? null; this.pic = extra.pic ?? null; this.piece = extra.piece ?? null;
    const self = this;
    this.zoom = 1; this.world = { scale: pt(1, 1), pivot: pt(0, 0), position: pt(0, 0), addChild: (c) => this.front.addChild(c),
      get x() { return 480 + (self.shakeAmp ? Math.sin(self.shakeS * 93) * self.shakeAmp : 0); },
      get y() { return 270 + (self.shakeAmp ? Math.cos(self.shakeS * 71) * self.shakeAmp * 0.7 : 0); } };
    this.bloom = { alpha: 0.8 }; this.bloom2 = { alpha: 0.55 };
    this.tokens = new PIXI.Container(); this.dimV = 0; this.shakeAmp = 0; this.shakeS = 0;
    this.back = spawnBack(token); this.front = spawn();
    for (const c of [this.back, this.front]) { c.position.set(frame.origin.x, frame.origin.y); c.scale.set(frame.k, frame.k); }
    // The table's night tint (st.ambient): a soft dark wash under the tokens, in the page's own colour.
    this.wash = new PIXI.Sprite(B.Stage.T.soft()); this.wash.anchor.set(0.5); this.wash.tint = 0x0a0c14; this.wash.alpha = 0;
    const wash = this.wash;
    this.ambient = { get tint() { return wash.tint; }, set tint(v) { wash.tint = v; }, alpha: 0 };
    this.groundN = new PIXI.Container(); this.groundA = new PIXI.Container();
    this.back.addChild(this.wash, this.groundN, this.groundA);
    this.fxN = new PIXI.Container(); this.fxA = new PIXI.Container();
    this.front.addChild(this.fxN, this.fxA);
    // The screen layer: a 960 x 540 review screen over the real one, kept still however the map is panned or zoomed.
    this.hud = new PIXI.Container(); this.hudAnchor = extra.hud ?? null; this.hudRoot = null;
    if (this.hudAnchor && canvas.stage?.addChild) {
      this.hudRoot = new PIXI.Container(); this.hudRoot.eventMode = "none"; this.hudRoot.zIndex = 1e6;
      this.hudRoot.addChild(this.hud); canvas.stage.addChild(this.hudRoot);
    }
    this.placeHud();
    if (extra.world === false) { this.back.visible = false; this.front.visible = false; }
    // The glow: the additive layer drawn small, blurred at that size, laid over the moment (The Warband's, cheap).
    const R = canvas.app?.renderer;
    if (R && PIXI.RenderTexture?.create && !this.calm && extra.world !== false) {
      const g = glowPlan(1);
      this.rs = g.scale;
      this.rt = takeRT(g.width, g.height); this.rt2 = takeRT(g.width, g.height);
      this.blurSrc = new PIXI.Sprite(this.rt);
      const blur = new PIXI.BlurFilter(g.blur, g.quality); blur.resolution = 1; this.blurSrc.filters = [blur];
      this.glow = new PIXI.Sprite(this.rt2); this.glow.scale.set(1 / this.rs); this.glow.blendMode = PIXI.BLEND_MODES.ADD; this.glow.alpha = 0.8;
      this.front.addChild(this.glow);
      this.glowMatrix = new PIXI.Matrix(this.rs, 0, 0, this.rs, 0, 0);
    }
  }
  token(key, ch, col, x, y, r = 54) {
    const who = this.cast[key];
    const ref = who?.token ? new Ref(who.token, who.home ?? { x, y }, who.r ?? r, this.frame)
      : new Ref(null, who?.phantom === "stay" ? { x, y } : { x: 1e5, y: 1e5 }, r, this.frame, who?.phantom ?? "away");
    this.toks[key] = ref; this.refs.push(ref);
    return ref;
  }
  /** Lays the screen layer over the screen as it is now (its size, the map's pan and zoom). */
  placeHud() {
    const scr = canvas.app?.renderer?.screen, f = hudFrame(scr?.width ?? globalThis.innerWidth, scr?.height ?? globalThis.innerHeight, this.hudAnchor ?? "middle");
    this.hudAt = f;
    const root = this.hudRoot;
    if (!root || root.destroyed) return;
    const stage = canvas.stage, p = stageLocal(stage, f.x, f.y);
    root.position.set(p.x, p.y); root.scale.set(f.s / (Number(stage?.scale?.x) || 1), f.s / (Number(stage?.scale?.y) || Number(stage?.scale?.x) || 1));
  }
  /** A veil over the whole screen, in the screen layer's units. */
  cover(veil) {
    const f = this.hudAt;
    if (!f || !veil) return;
    veil.position.set(-f.x / f.s - 24, -f.y / f.s - 24); veil.width = f.w / f.s + 48; veil.height = f.h / f.s + 48;
  }
  /** A point of the review screen (the card's), as a point of the moment's map, in review units. */
  fromHud(x, y) {
    const f = this.hudAt, p = stageLocal(canvas.stage, f.x + x * f.s, f.y + y * f.s);
    return this.frame.toReview(p);
  }
  /** A point of the review screen in screen pixels (a filter's own units). */
  toScreen(p) { const f = this.hudAt; return [f.x + p.x * f.s, f.y + p.y * f.s]; }
  /** How many screen-layer units one review unit of the map is now (the map's zoom against the screen layer's). */
  get hudPerWorld() { return (this.k * (Number(canvas.stage?.scale?.x) || 1)) / (this.hudAt?.s || 1); }
  get hudScale() { return this.hudAt?.s ?? 1; }
  dim(v) { this.dimV = v; }
  ripple() { /* the map ripple is left out on the canvas: too costly for what it adds */ }
  shake(amp, s) { this.shakeAmp = amp; this.shakeS = s; }
  /** After the moment drew a frame: the token writes, the dark wash, the glow pass, the camera nudge. */
  frameDone(src) {
    for (const r of this.refs) r.apply();
    const h = src?.home ?? { x: 480, y: 270 };
    this.wash.position.set(h.x, h.y); this.wash.width = this.wash.height = 1500; this.wash.alpha = Math.min(0.55, 0.35 * Math.max(0, this.dimV));
    if (this.rt && !this.rt.destroyed) {
      this.glow.alpha = this.bloom.alpha;
      try {
        const R = canvas.app.renderer;
        R.render(this.fxA, { renderTexture: this.rt, clear: true, transform: this.glowMatrix });
        R.render(this.blurSrc, { renderTexture: this.rt2, clear: true });
      } catch { /* a lost context: no glow this frame */ }
    }
    const px = this.calm ? 0 : capShake(this.shakeAmp, this.k), st = canvas.stage;
    if (st?.position && this.shakeBase) st.position.set(this.shakeBase.x + (px ? Math.sin(this.shakeS * 93) * px : 0), this.shakeBase.y + (px ? Math.cos(this.shakeS * 71) * px * 0.7 : 0));
    this.placeHud();
  }
}

/* ---------- the glow's small render textures, kept between moments ---------- */
const rtPool = [];
function takeRT(w, h) {
  const i = rtPool.findIndex((r) => !r.destroyed && r.width === w && r.height === h);
  if (i >= 0) return rtPool.splice(i, 1)[0];
  return PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 });
}
function giveRT(rt) { if (!rt || rt.destroyed) return; if (rtPool.length < RT_KEEP) rtPool.push(rt); else rt.destroy(true); }
export const rtKept = () => rtPool.length;

async function pictureOf(src) {
  const load = globalThis.foundry?.canvas?.loadTexture ?? globalThis.loadTexture;
  if (!src || typeof src !== "string" || !load) return null;
  try { const t = await load(src); return t && t.valid !== false ? t : null; } catch { return null; }
}
/** The item's picture cut round, for the anvil (a render texture of its own, let go with the moment). */
function roundPiece(tex) {
  const R = canvas.app?.renderer;
  if (!tex || !R || !PIXI.RenderTexture?.create) return null;
  const side = 256, sp = new PIXI.Sprite(tex), m = new PIXI.Graphics(), c = new PIXI.Container();
  sp.anchor.set(0.5); sp.position.set(side / 2); sp.scale.set(side / Math.max(Number(tex.width) || side, Number(tex.height) || side));
  m.beginFill(0xffffff); m.drawCircle(side / 2, side / 2, side / 2 - 4); m.endFill(); sp.mask = m; c.addChild(sp, m);
  const rt = PIXI.RenderTexture.create({ width: side, height: side });
  try { R.render(c, { renderTexture: rt, clear: true }); } finally { c.destroy({ children: true }); }
  return rt;
}

const live = new Set();
/** How many moments this screen is drawing now (the lanterns aside). */
export const liveCount = () => live.size;
/** Stop every moment and lantern (the canvas is going away). */
export function stopAll() {
  for (const r of [...live]) r.stop();
  live.clear();
  dropLamps();
  for (const r of rtPool.splice(0)) if (!r.destroyed) r.destroy(true);
}

/**
 * Plays a moment (rules.js MOMENTS) on this screen. opts:
 *   anchor   the token the moment is laid on (the shop's, the holder's); actor the other one (buyer, thief, client)
 *   words    the real words ({ name, kind, by } for a commission; the reveal's card words)
 *   img      the item's picture (the thing bought, the thing made, the thing revealed)
 *   calm     Motion Off: the approved still, standing as long as the moment would run, nothing moving
 *   world    false: nothing on the map (the reveal's card only)
 * Resolves to the run { stop(), done } or null when nothing was drawn.
 */
export async function playMoment(kind, opts = {}) {
  const spec = MOMENTS[kind];
  if (!spec || !globalThis.canvas?.ready || !canvas.app?.ticker) return null;
  if (live.size >= MAX_LIVE) return null;
  const B = await loadMoments();
  const fx = B[spec.set]?.[spec.name];
  if (!fx || !canvas.ready) return null;
  const anchorTok = seen(opts.anchor) ? opts.anchor : null, actorTok = seen(opts.actor) ? opts.actor : null;
  const world = opts.world !== false && !!(anchorTok || actorTok);
  // Who plays which part: the page's scene() names them, or the rule's own list.
  const calls = [];
  if (fx.scene) fx.scene({ token: (k, ch, col, x, y, r = 54) => calls.push({ k, x, y, r }), world: { scale: pt(1, 1), addChild: (c) => c?.destroy?.() } });
  else for (const k of spec.parts) calls.push({ k, x: spec.homes?.[k]?.[0] ?? 480, y: spec.homes?.[k]?.[1] ?? 270, r: 54 });
  const parts = calls.map((c) => c.k);
  const others = (canvas.tokens?.placeables ?? []).filter((t) => seen(t) && t !== anchorTok && t !== opts.actor);
  const c0 = anchorTok || actorTok ? centreOf(anchorTok ?? actorTok) : null, reach = 6 * (Number(canvas.grid?.size) || 100);
  const near = c0 ? nearest(c0, others.map((t) => Object.assign(centreOf(t), { t })), reach).map((e) => e.t) : [];
  const pools = { self: anchorTok ? [anchorTok] : [], actor: actorTok ? [actorTok] : [], near,
    party: near.filter((t) => t.actor?.hasPlayerOwner) };
  const picked = world ? castParts(parts, spec.cast, pools) : Object.fromEntries(parts.map((p) => [p, { phantom: "away" }]));
  if (world && spec.need?.some((p) => picked[p]?.phantom)) return null;
  const at0 = world ? anchorPart(parts, picked, anchorTok) : null;
  if (world && !at0) return null;
  if (!world && !spec.hud) return null;
  const home = calls.find((c) => c.k === (at0 ?? parts[0]));
  const gridSize = Number(canvas.grid?.size) || 100;
  // With nothing on the map, the frame is laid on the middle of the view (only the screen layer is drawn).
  const centre = at0 ? centreOf(picked[at0]) : stageLocal(canvas.stage, (canvas.app.renderer?.screen?.width ?? 960) / 2, (canvas.app.renderer?.screen?.height ?? 540) / 2);
  const frame = frameFor(centre, home, gridSize, false), cast = {};
  for (const p of parts) {
    const who = picked[p];
    if (who?.phantom) cast[p] = who;
    else if (p === at0) cast[p] = { token: who, home, r: reviewRadius(who.w, frame.k) };
    else cast[p] = { token: who, home: frame.toReview(centreOf(who)), r: reviewRadius(who.w, frame.k) };
  }
  const tex = opts.img ? await pictureOf(opts.img) : null;
  if (!canvas.ready) return null;
  const calm = !!opts.calm, bag = cleanup();
  let st, at;
  try {
    const piece = kind === "made" && tex ? roundPiece(tex) : null;
    if (piece) bag.add(() => piece.destroy(true));
    st = new LiveStage(B, picked[at0] ?? null, frame, cast, { calm, words: opts.words, pic: tex, piece, hud: spec.hud, world });
    bag.add(() => { kill(st.back); kill(st.front); kill(st.blurSrc); kill(st.hudRoot); kill(st.hud); kill(st.tokens); giveRT(st.rt); giveRT(st.rt2); });
    if (fx.scene) fx.scene(st);
    // Caught stealing's fixed spots are laid against the keeper and the thief where they stand.
    if (spec.rel) {
      const [a, b] = spec.rel, ha = calls.find((c) => c.k === a), hb = calls.find((c) => c.k === b), ra = st.toks[a], rb = st.toks[b];
      if (ha && hb && ra && rb && !ra.phantom && !rb.phantom) { const f = relMap(ha, hb, ra.home, rb.home); st.rel = (x, y) => f(x, y); }
    }
    bag.add(() => { for (const r of st.refs) r.restore(); });
    const stage = canvas.stage;
    if (stage?.position && !calm) { st.shakeBase = { x: stage.position.x, y: stage.position.y }; bag.add(() => { if (st.shakeBase) stage.position.set(st.shakeBase.x, st.shakeBase.y); }); }
    const pal = spec.pal === "key" ? opts.pk ?? "norse" : B.PAL_A[opts.pk ?? "norse"] ?? B.PAL_A.norse;
    at = fx.play(st, spec.look, calm, pal);
  } catch (err) { bag.end(); throw err; }
  const src = at0 ? st.toks[at0] : null, dur = spec.dur, total = lengthOf(spec);
  const ticker = canvas.app.ticker;
  let s = 0, ended = false, resolve, drawn = null, since = 0;
  const done = new Promise((r) => { resolve = r; });
  const run = {
    kind, done, get ended() { return ended; },
    stop() { if (ended) return; ended = true; ticker.remove(tick); live.delete(run); bag.end(); resolve(); }
  };
  const fade = (t) => {
    // A card stands its tail, then fades with everything else.
    if (!spec.tail) return;
    const a = t <= dur + spec.tail ? 1 : Math.max(0, 1 - (t - dur - spec.tail) / FADE);
    for (const c of [st.hud, st.front, st.back]) if (c && !c.destroyed) c.alpha = a;
  };
  const tick = () => {
    if (ended) return;
    const dt = (Number(ticker.elapsedMS) || Number(ticker.deltaMS) || 16) / 1000;
    const dbg = globalThis.CONFIG?.debug, hold = dbg?.gbFxHold, held = hold != null && Number.isFinite(Number(hold));
    s += dt * (calm ? 1 : Number(dbg?.gbFxSpeed) || 1); since += dt * 1000;
    try {
      if (calm) { st.placeHud(); fade(s); }
      else {
        const t = held ? Number(hold) : Math.min(s, dur);
        // A card that stands after its run draws no more than 30 times a second.
        if (s > dur && !held) { if (lastingDue(since, t, drawn)) { st.placeHud(); drawn = t; since = 0; } fade(s); }
        else { at(t); st.frameDone(src); drawn = t; since = 0; }
      }
    } catch (err) { console.error(`${MOD} | map moment ${kind}`, err); return run.stop(); }
    if (!held && s >= total) run.stop();
  };
  try { at(0); st.frameDone(src); }
  catch (err) { console.error(`${MOD} | map moment ${kind}`, err); bag.end(); return null; }
  live.add(run);
  ticker.add(tick);
  return run;
}

/* ======================= the lanterns: 5B open and closed, 6A restock day ======================= */
// One lamp per shop token on this screen: a few sprites with a tint (the lantern on its arm, its flame and halo, the
// pool it throws on the street, a warm or cool rim), redrawn together at most 20 times a second by one ticker. No
// filters. The token itself is tinted toward the palette's closed colour when the shop is shut (5B's own).
const lamps = new Map();
let lampTick = null, lampSince = 0, lampClock = 0;
const LAMP_MS = 1000 / 20;
export const lampCount = () => lamps.size;
export const lampOf = (id) => lamps.get(id) ?? null;

function lampLayers(Live, Stage, token) {
  const back = spawnBack(token), front = spawn();
  return { back, front, sprite: Stage.Stage.prototype.sprite, size: Stage.Stage.prototype.size };
}
/** The tint a token's mesh is given by its document (kept, so a lamp's tint can be undone). */
const docTint = (token) => { try { return Number(globalThis.foundry?.utils?.Color?.from?.(token.document?.texture?.tint ?? 0xffffff) ?? 0xffffff); } catch { return 0xffffff; } };

/**
 * Sets a shop token's lamp to the state it stands in: lit when open, dark when shut. Makes the lamp on first sight.
 * open: true or false; pk: "norse" or "gothic"; calm: no flicker.
 */
export async function setLamp(token, { open, pk = "norse", calm = false } = {}) {
  if (!token?.id || !globalThis.canvas?.ready) return null;
  const B = await loadMoments();
  if (!canvas.ready || token.destroyed) return null;
  let L = lamps.get(token.id);
  if (L && L.pk !== pk) { dropLamp(token.id); L = null; }
  if (!L) {
    const layers = lampLayers(B.Live, B.Stage, token);
    L = { token, pk, open: !!open, calm: !!calm, change: null, strike: null, layers, tinted: false };
    L.m = B.Live.lamp(layers, pk);
    // lamp() puts its layers on L.front / L.back; the street pool goes under the token, the rest above it
    lamps.set(token.id, L);
  }
  L.open = !!open; L.calm = !!calm; L.token = token;
  drawLamp(B, L, 0);
  ensureLampTick();
  return L;
}
function placeLamp(L) {
  const t = L.token, c = centreOf(t), k = (Math.max(Number(t.w) || 100, Number(t.h) || 100) / 2) / 118, show = seen(t);
  for (const layer of [L.layers.back, L.layers.front]) if (layer && !layer.destroyed) { layer.position.set(c.x, c.y); layer.scale.set(k); layer.visible = show; }
  if (L.layers.back) L.layers.back.elevation = t.document?.elevation ?? 0;
}
function tintToken(L, tint) {
  const m = meshOf(L.token), base = docTint(L.token);
  if (!m) return;
  // A token the GM tinted keeps the GM's tint; a plain one takes the lamp's.
  const want = base === 0xffffff ? tint : base;
  if (m.tint !== want) m.tint = want;
  L.tinted = want !== base;
}
function drawLamp(B, L, now) {
  if (L.token.destroyed) return dropLamp(L.token.id);
  placeLamp(L);
  const Live = B.Live, m = L.m;
  let tint;
  if (L.change) {
    const c = L.change, span = c.open ? Live.OPEN : Live.CLOSE, s = span[0] + (now - c.t0);
    if (s >= span[1]) { L.change = null; Live.dropExtras(m); tint = Live.steady(m, L.open, now, L.calm); }
    else tint = Live.change(m, c.open, s);
  } else if (L.strike) {
    const c = L.strike, age = now - c.t0;
    if (age >= 2.2) { L.strike = null; Live.dropExtras(m); tint = Live.steady(m, L.open, now, L.calm); }
    else tint = Live.strike(m, age, now, c.wasLit, c.dark);
  } else tint = Live.steady(m, L.open, now, L.calm);
  L.lastTint = tint;
  tintToken(L, tint);
}
function ensureLampTick() {
  if (lampTick || !canvas.app?.ticker) return;
  lampTick = () => {
    const dt = Number(canvas.app.ticker.elapsedMS) || Number(canvas.app.ticker.deltaMS) || 16;
    lampClock += dt / 1000; lampSince += dt;
    if (lampSince < LAMP_MS - 0.5 || !loaded) return;
    lampSince = 0;
    for (const L of [...lamps.values()]) {
      if (L.token.destroyed) { dropLamp(L.token.id); continue; }
      // A still lamp (Motion Off, nothing changing) only follows its token.
      if (L.calm && !L.change && !L.strike) { placeLamp(L); tintToken(L, L.lastTint ?? 0xffffff); continue; }
      try { drawLamp(loaded, L, lampClock); } catch (err) { console.error(`${MOD} | lantern`, err); dropLamp(L.token.id); }
    }
    for (const w of [...waves.keys()]) w(lampClock);
  };
  canvas.app.ticker.add(lampTick);
}
/** The change itself (5B): the lamp gutters out, or sparks and catches; afterwards it stands in its new state. */
export async function changeLamp(token, { open, pk = "norse", calm = false } = {}) {
  const L = await setLamp(token, { open: !open, pk, calm });
  if (!L) return null;
  L.open = !!open;
  if (calm) { const B = await loadMoments(); drawLamp(B, L, lampClock); L.lastTint = B.Kit.mix(B.PAL_B[pk].closed, 0xffffff, open ? 1 : 0); return L; }
  L.change = { open: !!open, t0: lampClock };
  return L;
}
/** Restock day (6A): a faint line runs out from the gate and each restocked shop's lamp strikes as it reaches it. */
const waves = new Map();
export const waveCount = () => waves.size;
export async function restockWave(tokens, { pk = "norse", calm = false, state = () => true } = {}) {
  const list = tokens.filter((t) => t && !t.destroyed);
  if (!list.length || calm) return null;
  const B = await loadMoments();
  if (!canvas.ready) return null;
  const k = (Number(canvas.grid?.size) || 100) / REVIEW_GRID;
  const plan = restockPlan(list.map((t) => centreOf(t)), k, { V: B.Live.RESTOCK.V, T0: B.Live.RESTOCK.T0 });
  for (const t of list) await setLamp(t, { open: state(t), pk, calm });
  // The faint line on the ground, under the tokens, laid on the gate (drawn where this screen sees a restocked shop).
  const layer = spawnBack(list[0]), L = { back: layer, front: layer, sprite: B.Stage.Stage.prototype.sprite, size: B.Stage.Stage.prototype.size };
  layer.position.set(plan.gate.x, plan.gate.y); layer.scale.set(k); layer.visible = list.some(seen);
  const w = B.Live.wave(L, pk), t0 = lampClock, end = Math.max(...plan.at) + 2.4, due = list.map((t, i) => ({ t, at: t0 + plan.at[i] }));
  const step = (now) => {
    const s = now - t0;
    B.Live.waveAt(L, w, { x: 0, y: 0 }, (s - B.Live.RESTOCK.T0) * plan.V / k, 1);
    for (const d of due) {
      if (d.done || now < d.at) continue;
      d.done = true;
      const lp = lamps.get(d.t.id);
      if (lp && !lp.change) lp.strike = { t0: now, wasLit: lp.open, dark: !lp.open };
    }
    if (s >= end) stop();
  };
  const stop = () => { if (!waves.delete(step)) return; kill(layer); };
  waves.set(step, stop);
  ensureLampTick();
  return { stop, end };
}
/** Takes a shop token's lamp down and gives the token its own tint back. */
export function dropLamp(id) {
  const L = lamps.get(id);
  if (!L) return;
  lamps.delete(id);
  kill(L.layers.back); kill(L.layers.front);
  if (L.tinted) { const m = meshOf(L.token); if (m) m.tint = docTint(L.token); try { L.token?.renderFlags?.set?.({ refreshMesh: true }); } catch { /* gone */ } }
  if (!lamps.size && !waves.size && lampTick) { canvas.app?.ticker?.remove(lampTick); lampTick = null; }
}
export function dropLamps() {
  for (const stop of [...waves.values()]) stop();
  for (const id of [...lamps.keys()]) dropLamp(id);
  if (lampTick) { canvas.app?.ticker?.remove(lampTick); lampTick = null; }
}
/** Whether any ticker of this engine is still on the canvas (a test's check that a teardown left nothing). */
export const tickersLeft = () => live.size + waves.size + (lampTick ? 1 : 0);
