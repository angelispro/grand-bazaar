// Angel's Emporium map moments, the pure part (copied from The Warband 1.6.0's scripts/barovia/live/frame.js, itself
// Ancestral Weapons 1.21.0's): how a moment drawn on the review stage is laid over the real canvas. The moments are
// written in "review units": a grid square is 110 units and a token's radius about 55. A frame maps those units onto
// the scene around the acting token. Nothing here touches Foundry or PIXI.

/** A grid square on the review stage, in review units. */
export const REVIEW_GRID = 110;
/** The largest camera shake, in screen pixels, whatever a moment asks for. */
export const MAX_SHAKE = 3;

/**
 * The frame for one play: review units are scaled by k (grid size / 110) and placed so that the acting token's spot
 * on the review stage (home) lands on its real centre. toCanvas / toReview convert points both ways.
 */
export function frameFor(center, home, gridSize, flip = false) {
  // flip: the stage mirrored left to right (a swing at a foe on the left plays the review's swing to the right, mirrored)
  const k = (Number(gridSize) || 100) / REVIEW_GRID, sx = flip ? -1 : 1;
  const origin = { x: center.x - sx * k * home.x, y: center.y - k * home.y };
  return {
    k, sx, flip: !!flip, origin,
    toCanvas: (p) => ({ x: origin.x + sx * k * p.x, y: origin.y + k * p.y }),
    toReview: (p) => ({ x: (p.x - origin.x) / (sx * k), y: (p.y - origin.y) / k })
  };
}
/** Whether a moment that swings toward its target plays mirrored: the target is to the left of the one who swings. */
export const faceLeft = (self, target) => !!self && !!target && target.x < self.x - 1;

/** A token's radius in review units, from its width on the canvas. */
export const reviewRadius = (width, k) => Math.max(10, (Number(width) || 100) / 2 / (k || 1));

/** Seconds into a moment from two performance.now() stamps, held inside [0, dur]. */
export const clock = (start, now, dur) => Math.min(Math.max((now - start) / 1000, 0), dur);

/** The camera shake a moment asked for, scaled from review units to screen pixels and held to a few pixels. */
export function capShake(amp, k = 1, max = MAX_SHAKE) {
  const a = Math.abs(Number(amp) || 0) * (k || 1) * 0.35;
  return Math.min(a, max);
}

/**
 * Who plays which part of a moment. scene() names its parts in order; a rule says where each part's token comes from:
 *   { from: "self" }                     the acting token
 *   { from: "targets" | "friends" | "foes" | "from", or?: <pool>, stay?: boolean }
 *                                        the next unused token of that pool (or of the `or` pool when it has none)
 *   { like: <part>, tex?: <option>, follow?: true }
 *                                        a copy of another part's picture (or of the picture an option names),
 *                                        drawn over the canvas where that part stands; follow: it takes that
 *                                        token's picture as it is now, frame by frame (a shape change under it)
 * With no rule naming "self", the first part is the acting token. A part nobody fills is a phantom: drawn nowhere
 * ("away") or, for a part the moment cannot do without (stay), at its spot on the review stage ("stay"). The same token
 * never plays two parts.
 *   parts: every part name, in scene() order
 *   rule:  { [part]: rule }
 *   pools: { self: [token], targets: [...], friends: [...], foes: [...], from: [...] } (tokens this screen can see,
 *          nearest first)
 * Returns { [part]: token | { phantom: "away" | "stay" } | { like, tex } }.
 */
export function castParts(parts, rule, pools) {
  const used = new Set(), taken = {}, out = {};
  const named = Object.values(rule ?? {}).some((r) => r?.from === "self");
  const take = (from) => {
    const list = pools?.[from] ?? [];
    taken[from] ??= 0;
    while (taken[from] < list.length) { const t = list[taken[from]++]; if (t && !used.has(t)) return t; }
    return null;
  };
  parts.forEach((part, i) => {
    const r = rule?.[part] ?? (i === 0 && !named ? { from: "self" } : null);
    if (!r) { out[part] = { phantom: "away" }; return; }
    if (r.like) { out[part] = { like: r.like, tex: r.tex ?? null, follow: !!r.follow }; return; }
    const pick = take(r.from) ?? (r.or ? take(r.or) : null);
    if (pick) { used.add(pick); out[part] = pick; }
    else out[part] = { phantom: r.stay ? "stay" : "away" };
  });
  return out;
}

const isToken = (v) => !!v && !v.phantom && !v.like;
/** The part the frame is laid on: the acting token's part, else the first part a real token plays; null if none. */
export function anchorPart(parts, cast, self) {
  return parts.find((p) => cast[p] === self) ?? parts.find((p) => isToken(cast[p])) ?? null;
}

/** Tokens within reach of a centre, nearest first. Each item needs x, y (canvas). reach in canvas pixels. */
export function nearest(center, items, reach) {
  return items.map((t) => ({ t, d: Math.hypot(t.x - center.x, t.y - center.y) }))
    .filter((e) => e.d > 1 && e.d <= reach).sort((a, b) => a.d - b.d).map((e) => e.t);
}

/**
 * Bookkeeping for one play: everything made is listed, and end() takes it all down once, in reverse order, even when
 * a step throws. Returns { add(fn), end(), done }.
 */
export function cleanup() {
  const steps = [];
  let done = false;
  return {
    add(fn) { if (done) { try { fn(); } catch { /* already down */ } } else steps.push(fn); return fn; },
    end() {
      if (done) return 0;
      done = true;
      let n = 0;
      while (steps.length) { const fn = steps.pop(); try { fn(); n++; } catch (err) { console.warn("Angel's Emporium | map moment cleanup", err); } }
      return n;
    },
    get done() { return done; },
    get size() { return steps.length; }
  };
}

/** A lasting picture's update rate: at most 30 times a second. */
export const LASTING_MS = 1000 / 30;
/**
 * Whether a lasting picture draws this tick: not before 1/30 s has passed since the last, and never when it would draw
 * the same second again (a held or still picture costs nothing once it stands). `drawn` null: draw now.
 */
export const lastingDue = (since, s, drawn, every = LASTING_MS) => drawn === null || (s !== drawn && since >= every - 0.5);

/**
 * The glow pass for an intensity (the "intensity" setting, 0..1): the moment's additive layer drawn at `scale` of its
 * stage (a quarter at full, an eighth below), blurred at that size by `blur` texels with `quality` passes.
 */
export function glowPlan(intensity = 1) {
  const full = Number(intensity) >= 1, scale = full ? 0.25 : 0.125;
  return { scale, width: Math.ceil(960 * scale), height: Math.ceil(540 * scale), blur: full ? 2 : 1, quality: full ? 2 : 1 };
}
/** How many glow render textures are kept between moments (two per moment, a few moments at once). */
export const RT_KEEP = 6;
/* ---------- the screen layer (1.6.0): the boss banner and entrance card are drawn on a 960 x 540 review screen ---------- */
/** The review screen's size, and the most the banner is enlarged (a wide screen does not get a giant banner). */
export const HUD_W = 960, HUD_H = 540, HUD_TOP_MAX = 1.4;
/**
 * Where the review screen sits on a real screen of w x h (CSS pixels): scale s, top-left x, y. "top" (the banner)
 * hangs from the top edge, at most HUD_TOP_MAX; "middle" (the entrance card) fills the screen's height or width.
 */
export function hudFrame(w, h, anchor = "middle") {
  const W = Number(w) > 0 ? Number(w) : HUD_W, H = Number(h) > 0 ? Number(h) : HUD_H;
  let s = Math.min(W / HUD_W, H / HUD_H);
  if (anchor === "top") s = Math.min(s, HUD_TOP_MAX);
  return { s, x: (W - HUD_W * s) / 2, y: anchor === "top" ? 0 : (H - HUD_H * s) / 2, w: W, h: H };
}
/** A screen point in the canvas stage's own units (the stage is panned by pivot and position, zoomed by scale). */
export function stageLocal(stage, x, y) {
  const sx = Number(stage?.scale?.x) || 1, sy = Number(stage?.scale?.y) || sx;
  const px = Number(stage?.position?.x) || 0, py = Number(stage?.position?.y) || 0;
  const vx = Number(stage?.pivot?.x) || 0, vy = Number(stage?.pivot?.y) || 0;
  return { x: (x - px) / sx + vx, y: (y - py) / sy + vy };
}

/* ---------- the Emporium's own (2026-12) ---------- */

/**
 * The similarity (move, turn, scale) that takes two points of the review stage onto where they really are: used to lay
 * a moment's fixed review spots (caught stealing's sweep) against the keeper and the thief as they stand. a0, b0: the
 * review points; a1, b1: the live ones (in review units of the frame). Returns (x, y) -> { x, y }.
 */
export function relMap(a0, b0, a1, b1) {
  const dx0 = b0.x - a0.x, dy0 = b0.y - a0.y, dx1 = b1.x - a1.x, dy1 = b1.y - a1.y, l0 = Math.hypot(dx0, dy0);
  if (!(l0 > 1e-6) || !(Math.hypot(dx1, dy1) > 1e-6)) return (x, y) => ({ x: a1.x + (x - a0.x), y: a1.y + (y - a0.y) });
  // the complex ratio (dx1 + i dy1) / (dx0 + i dy0)
  const q = l0 * l0, re = (dx1 * dx0 + dy1 * dy0) / q, im = (dy1 * dx0 - dx1 * dy0) / q;
  return (x, y) => { const u = x - a0.x, v = y - a0.y; return { x: a1.x + re * u - im * v, y: a1.y + im * u + re * v }; };
}

/** The table's palette for a campaign look: Gothic for Strahd (and the lich's), Norse for the Raiders and every other look. */
export const paletteFor = (look) => (look === "gothic" || look === "lich" ? "gothic" : "norse");

/**
 * Restock day across the scene (6A): the gate sits to the left of the leftmost shop on the line of the shops' middle,
 * and the wave reaches each shop in turn. Its speed is the review's (190 units a second, k canvas pixels a unit), or
 * faster on a wide town so the last shop is lit by about five seconds in. points: [{ x, y }] (canvas). Returns
 * { gate, V, at: [seconds per point] }.
 */
export function restockPlan(points, k = 1, { V = 190, T0 = 0.5, last = 5 } = {}) {
  if (!points.length) return { gate: { x: 0, y: 0 }, V: V * k, at: [] };
  const minX = Math.min(...points.map(p => p.x)), ys = points.map(p => p.y), midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const gate = { x: minX - 120 * k, y: midY };
  const far = Math.max(...points.map(p => Math.hypot(p.x - gate.x, p.y - gate.y)));
  const v = Math.max(V * k, far / Math.max(0.5, last - T0));
  return { gate, V: v, at: points.map(p => T0 + Math.hypot(p.x - gate.x, p.y - gate.y) / v) };
}

/** Whether a shop shows Closed: Item Piles' open status, which the hours and the GM's Close now / Open now write. */
export const shopClosed = (status) => status === "closed";
