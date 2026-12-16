/**
 * grand-bazaar | sound.js
 *
 * The shop's sounds (2026-11-26, the owner's picks: coin B "coin on the counter", cinch A "drawstring", scales B
 * "rocking to rest", bell B "bell on a spring"; page, pen, blot and stamp are the soft set already picked for
 * Bestiary). Made in the browser, no sound files: the engine is a copy of Bestiary's (book-world.js), kept here so
 * the two modules never lean on each other. Every voice goes through one low-pass at this player's loudness.
 *
 * Each player sets their own loudness (`sound`, 0 to 100, default 40; 0 is silence), under Foundry's interface
 * volume. Nothing plays before the browser has heard a click. The same sound twice within a moment plays once.
 */

/** How long a sound waits before the same one may play again, in ms. */
const GB_SOUND_GAP = 120;

/** This player's loudness, 0 to 1: their own setting under Foundry's interface volume. Pure. */
function gbSoundLoudness(mine, ui = 1) {
  const m = Math.max(0, Math.min(100, Number(mine)));
  const u = Number(ui);
  return (Number.isFinite(m) ? m : 40) / 100 * (Number.isFinite(u) ? Math.max(0, Math.min(1, u)) : 1);
}

/* ── the browser from here down ─────────────────────────────────────────── */

let gbEarCtx = null;
let gbNoiseBuf = null;
const gbSoundLast = new Map();

/** The audio context, once the browser allows one. */
function gbEar() {
  try {
    if (!gbEarCtx) {
      const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AC) return null;
      gbEarCtx = new AC();
    }
    if (gbEarCtx.state === "suspended") gbEarCtx.resume();
    return gbEarCtx.state === "closed" ? null : gbEarCtx;
  } catch { return null; }
}

function gbLoudness() {
  let mine = 40, ui = 1;
  try { mine = Number(game.settings.get(GB_ID, "sound")); } catch { mine = 40; }
  try { ui = Number(game.settings.get("core", "globalInterfaceVolume")); } catch { ui = 1; }
  return gbSoundLoudness(mine, ui);
}

/** Where a sound goes: the soft set's share of this player's loudness, then dulled. Metal is let a little brighter. */
function gbSoundOut(a, lp = 1900) {
  const g = a.createGain(), f = a.createBiquadFilter();
  g.gain.value = 0.42 * gbLoudness(); f.type = "lowpass"; f.frequency.value = lp;
  g.connect(f).connect(a.destination);
  return g;
}

function gbSoundNoise(a, t, dur, dest, { type = "bandpass", f = 1200, to = 0, q = 0.7, attack = 0.005, gain = 0.3 } = {}) {
  if (gbNoiseBuf?.sampleRate !== a.sampleRate) {
    const n = a.sampleRate * 2; gbNoiseBuf = a.createBuffer(1, n, a.sampleRate);
    const d = gbNoiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource(); s.buffer = gbNoiseBuf; s.loop = true;
  const fl = a.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
  if (to) fl.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl).connect(g).connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}

function gbSoundTone(a, t, f0, f1, dur, gain, dest, type = "sine") {
  const o = a.createOscillator(), g = a.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
}

/** A struck bit of metal: a few inharmonic partials, each dying at its own rate. */
function gbSoundRing(a, t, f, dur, gain, dest, parts = [1, 2.76, 5.4]) {
  parts.forEach((m, i) => gbSoundTone(a, t, f * m, f * m * 0.995, dur / (1 + i * 0.7), gain / (1 + i * 1.2), dest));
}

/** Wood on wood. */
function gbSoundKnock(a, t, gain, d, f = 220) {
  gbSoundTone(a, t, f, f * 0.6, 0.09, gain, d, "triangle");
  gbSoundNoise(a, t, 0.05, d, { f: 900, q: 1.2, gain: gain * 0.5 });
}

const GB_SOUNDS = Object.freeze({
  // The soft set, as Bestiary's.
  page: (a, t) => { const d = gbSoundOut(a); gbSoundNoise(a, t, 0.42, d, { f: 1500, to: 3600, q: 0.55, attack: 0.08, gain: 0.22 }); gbSoundNoise(a, t + 0.4, 0.12, d, { type: "lowpass", f: 380, gain: 0.12 }); },
  pen: (a, t, { dur = 1.2 } = {}) => { const d = gbSoundOut(a); let x = t; while (x < t + dur) { const len = 0.05 + Math.random() * 0.09; gbSoundNoise(a, x, len, d, { f: 3600 + Math.random() * 1800, q: 2.2, attack: 0.01, gain: 0.2 }); x += len + 0.02 + Math.random() * 0.06; } },
  blot: (a, t) => { const d = gbSoundOut(a); gbSoundNoise(a, t, 0.2, d, { type: "lowpass", f: 520, gain: 0.3, attack: 0.012 }); gbSoundTone(a, t, 150, 90, 0.1, 0.12, d); },
  stamp: (a, t) => { const d = gbSoundOut(a); gbSoundTone(a, t, 150, 85, 0.14, 0.7, d); gbSoundNoise(a, t, 0.07, d, { f: 800, q: 0.9, gain: 0.3 }); },
  // B: a coin set down on the counter, a wooden tap under a ring, each a little different.
  coin: (a, t) => { const d = gbSoundOut(a, 3600); gbSoundKnock(a, t, 0.25, d, 260); gbSoundRing(a, t + 0.004, 2300 * (0.92 + Math.random() * 0.16), 0.3, 0.16, d); },
  // A: a leather drawstring drawn through, then a soft tug.
  cinch: (a, t) => { const d = gbSoundOut(a); gbSoundNoise(a, t, 0.32, d, { f: 700, to: 1800, q: 1.4, attack: 0.05, gain: 0.25 }); gbSoundKnock(a, t + 0.33, 0.2, d, 160); },
  // B: rocking to rest, three knocks, each softer.
  scales: (a, t) => { const d = gbSoundOut(a); gbSoundKnock(a, t, 0.32, d, 230); gbSoundKnock(a, t + 0.32, 0.2, d, 210); gbSoundKnock(a, t + 0.56, 0.1, d, 225); },
  // B: a bell on a spring, two quick notes as the door swings.
  bell: (a, t) => { const d = gbSoundOut(a, 3400); gbSoundRing(a, t, 1480, 0.7, 0.18, d, [1, 2.0, 3.01]); gbSoundRing(a, t + 0.14, 1240, 0.9, 0.16, d, [1, 2.0, 3.01]); }
});

/**
 * One of the shop's sounds, after `delay` seconds.
 * @param {string} name
 * @param {{delay?: number, dur?: number}} [opts]
 * @returns {boolean} whether it played
 */
function gbSound(name, { delay = 0, dur } = {}) {
  try {
    const play = GB_SOUNDS[name];
    if (!play || !(gbLoudness() > 0)) return false;
    const now = Date.now();
    const key = `${name}@${Math.round(delay * 10)}`;
    if (now - (gbSoundLast.get(key) ?? 0) < GB_SOUND_GAP) return false;
    gbSoundLast.set(key, now);
    const a = gbEar();
    if (!a || a.state !== "running") return false;
    play(a, a.currentTime + Math.max(0, Number(delay) || 0), { dur });
    return true;
  } catch (err) {
    console.warn("Angel's Emporium | a sound failed:", err);
    return false;
  }
}

/** The player's loudness setting, under Motion. */
function gbRegisterSound() {
  globalThis.Hooks?.once?.("init", () => {
    game.settings.register(GB_ID, "sound", {
      name: "GRAND-BAZAAR.Setting.Sound.Name",
      hint: "GRAND-BAZAAR.Setting.Sound.Hint",
      scope: "client", config: true, type: Number, default: 40,
      range: { min: 0, max: 100, step: 5 }
    });
  });
  // The browser allows sound only after a click: wake the ear on the first one, quietly.
  globalThis.document?.addEventListener?.("pointerdown", () => { gbEar(); }, { once: true, capture: true });
}

gbRegisterSound();

Object.assign(globalThis, { GB_SOUNDS, gbSound, gbSoundLoudness });

(globalThis.GB_RAN ??= new Set()).add("scripts/sound.js");
