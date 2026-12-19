// Sound effects of "Chaos en ville". Recorded CC0 samples (public/sfx, see CREDITS.md) for the pistol, the
// machine gun, the shotgun, explosions, knock-outs, glass and metal; WebAudio synthesis for the rest (rocket, horns,
// tyre screech, engine, sirens) and as a fallback while a sample loads. Muted with the 🔊 button like the rest.
import { sound } from './sound.js';

const SAMPLES = { gunshot: '/sfx/gunshot.m4a', shotgun: '/sfx/shotgun.m4a', explosion: '/sfx/explosion.m4a', impact: '/sfx/impact.m4a', glass: '/sfx/glass.m4a', metal: '/sfx/metal.m4a' };
const buffers = new Map(); // name -> AudioBuffer, a pending Promise, or 'failed'
function sample(ctx, name) {
  const b = buffers.get(name);
  if (b === undefined)
    buffers.set(
      name,
      fetch(SAMPLES[name])
        .then((r) => r.arrayBuffer())
        .then((a) => ctx.decodeAudioData(a))
        .then((buf) => buffers.set(name, buf))
        .catch(() => buffers.set(name, 'failed')),
    );
  return b instanceof AudioBuffer ? b : null;
}
/** Starts loading the samples (once the audio is unlocked). */
export function preloadSamples() {
  const ctx = sound.context();
  if (ctx) for (const name of Object.keys(SAMPLES)) sample(ctx, name);
}
/** Plays a sample; false when it is not loaded (the caller falls back to synthesis). */
function playSample(ctx, name, dest, { rate = 1, dur, at = 0, vol = 1 } = {}) {
  const buf = sample(ctx, name);
  if (!buf) return false;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g).connect(dest);
  src.start(ctx.currentTime + at, 0, dur);
  return true;
}
const vary = (k) => 1 + (Math.random() - 0.5) * k;

let noiseBuf = null;
function noiseBuffer(ctx) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
/** Output chain: gain then stereo pan. */
function output(ctx, vol, pan) {
  const g = ctx.createGain();
  g.gain.value = vol;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(ctx.destination);
  } else g.connect(ctx.destination);
  return g;
}
/** Burst of filtered noise with an exponential decay. */
function noise(ctx, dest, { at = 0, dur, type = 'lowpass', freq, freqEnd = freq, q = 1, vol = 1, attack = 0 }) {
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  if (attack) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
  } else g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}
/** Oscillator with a pitch sweep and a decay. */
function tone(ctx, dest, { at = 0, dur, type = 'sine', freq, freqEnd = freq, vol = 1 }) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** Volume and pan of a sound at (x, y) heard from (lx, ly). */
export function place(x, y, lx, ly, range = 900) {
  const d = Math.hypot(x - lx, y - ly);
  return { vol: Math.pow(Math.max(0, 1 - d / range), 1.5), pan: (x - lx) / 600 };
}

let engine = null;
let siren = null;

export const sfx = {
  shot(kind, vol = 1, pan = 0) {
    const ctx = sound.context();
    if (!ctx || vol < 0.02) return;
    if (kind === 'pistol' && playSample(ctx, 'gunshot', output(ctx, 0.9 * vol, pan), { rate: vary(0.08), dur: 1.4 })) return;
    if (kind === 'shotgun' && playSample(ctx, 'shotgun', output(ctx, 0.9 * vol, pan), { rate: vary(0.06) })) return;
    if (kind === 'smg' && playSample(ctx, 'gunshot', output(ctx, 0.6 * vol, pan), { rate: 1.1 * vary(0.1), dur: 0.32 })) return;
    const out = output(ctx, 0.5 * vol, pan);
    if (kind === 'pistol') {
      noise(ctx, out, { dur: 0.14, type: 'bandpass', freq: 2200, freqEnd: 600, q: 0.8, vol: 0.9 });
      tone(ctx, out, { dur: 0.09, freq: 160, freqEnd: 55, vol: 0.7 });
    } else if (kind === 'smg') {
      noise(ctx, out, { dur: 0.07, type: 'highpass', freq: 900, freqEnd: 500, vol: 0.6 });
      tone(ctx, out, { dur: 0.05, freq: 140, freqEnd: 70, vol: 0.4 });
    } else if (kind === 'shotgun') {
      noise(ctx, out, { dur: 0.4, type: 'lowpass', freq: 2400, freqEnd: 250, vol: 1 });
      tone(ctx, out, { dur: 0.22, freq: 95, freqEnd: 38, vol: 0.9 });
      noise(ctx, out, { at: 0.36, dur: 0.04, type: 'highpass', freq: 3000, vol: 0.4 });
      noise(ctx, out, { at: 0.5, dur: 0.05, type: 'highpass', freq: 2500, vol: 0.45 });
    } else if (kind === 'rocket') {
      // Launch crack, then a long blast of air fading away.
      tone(ctx, out, { dur: 0.25, freq: 160, freqEnd: 40, vol: 0.8 });
      noise(ctx, out, { dur: 0.18, type: 'lowpass', freq: 4000, freqEnd: 800, vol: 0.6 });
      noise(ctx, out, { at: 0.03, dur: 1.4, type: 'bandpass', freq: 900, freqEnd: 300, q: 0.7, vol: 0.7, attack: 0.08 });
    }
  },
  /** Something falls into the sea: a heavy plop, then the water rushing back. */
  splash(vol = 1, pan = 0) {
    const ctx = sound.context();
    if (!ctx || vol < 0.02) return;
    const out = output(ctx, 0.7 * vol, pan);
    tone(ctx, out, { dur: 0.18, freq: 220, freqEnd: 70, vol: 0.6 });
    noise(ctx, out, { dur: 0.25, type: 'lowpass', freq: 1800, freqEnd: 500, vol: 0.9 });
    noise(ctx, out, { at: 0.12, dur: 0.9, type: 'bandpass', freq: 1400, freqEnd: 600, q: 0.6, vol: 0.6, attack: 0.05 });
  },
  boom(vol = 1, pan = 0) {
    const ctx = sound.context();
    if (!ctx || vol < 0.02) return;
    if (playSample(ctx, 'explosion', output(ctx, vol, pan), { rate: vary(0.12) })) return;
    const out = output(ctx, 0.8 * vol, pan);
    noise(ctx, out, { dur: 1.6, type: 'lowpass', freq: 1400, freqEnd: 90, vol: 1 });
    tone(ctx, out, { dur: 0.9, freq: 70, freqEnd: 28, vol: 1 });
    for (let i = 0; i < 6; i++) noise(ctx, out, { at: 0.2 + Math.random() * 0.8, dur: 0.05, type: 'highpass', freq: 2000, vol: 0.25 });
  },
  ko(mine, vol = 1, pan = 0) {
    const ctx = sound.context();
    if (!ctx || vol < 0.02) return;
    const out = output(ctx, 0.6 * vol, pan);
    if (!playSample(ctx, 'impact', output(ctx, vol, pan), { rate: vary(0.1) })) {
      tone(ctx, out, { dur: 0.25, freq: 130, freqEnd: 45, vol: 0.9 });
      noise(ctx, out, { dur: 0.15, type: 'lowpass', freq: 500, vol: 0.6 });
    }
    if (mine) {
      tone(ctx, out, { at: 0.05, dur: 0.9, type: 'triangle', freq: 440, freqEnd: 90, vol: 0.5 });
      tone(ctx, out, { at: 0.05, dur: 0.9, type: 'triangle', freq: 466, freqEnd: 95, vol: 0.35 });
    }
  },
  /** Shelter glass breaking. */
  glass(vol = 1, pan = 0) {
    const ctx = sound.context();
    if (ctx && vol >= 0.02) playSample(ctx, 'glass', output(ctx, 0.8 * vol, pan), { rate: vary(0.1) });
  },
  /** Metal hit: lamp or bin knocked down, a car taking a hit. */
  metal(vol = 1, pan = 0) {
    const ctx = sound.context();
    if (ctx && vol >= 0.02) playSample(ctx, 'metal', output(ctx, 0.8 * vol, pan), { rate: vary(0.15) });
  },
  honk(vol = 1, pan = 0) {
    const ctx = sound.context();
    if (!ctx || vol < 0.02) return;
    const out = output(ctx, 0.18 * vol, pan);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1800;
    f.connect(out);
    for (const [at, dur] of [[0, 0.18], [0.24, 0.32]]) {
      tone(ctx, f, { at, dur, type: 'square', freq: 392, vol: 0.6 });
      tone(ctx, f, { at, dur, type: 'square', freq: 494, vol: 0.5 });
    }
  },
  screech(vol = 1) {
    const ctx = sound.context();
    if (!ctx) return;
    noise(ctx, output(ctx, 0.25 * vol, 0), { dur: 0.35, type: 'bandpass', freq: 2600, freqEnd: 2200, q: 9, vol: 1 });
  },
  /** Engine of my car: pitch follows the speed. `speed` null stops it. */
  engine(speed) {
    const ctx = sound.context();
    if (!ctx || speed == null) {
      if (engine) engine.gain.gain.setTargetAtTime(0, engine.ctx.currentTime, 0.1);
      return;
    }
    if (!engine || engine.ctx !== ctx) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 500;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      o.connect(f).connect(gain).connect(ctx.destination);
      o.start();
      engine = { ctx, o, f, gain };
    }
    const k = Math.min(1, speed / 520);
    engine.o.frequency.setTargetAtTime(38 + k * 110, ctx.currentTime, 0.08);
    engine.f.frequency.setTargetAtTime(300 + k * 900, ctx.currentTime, 0.08);
    engine.gain.gain.setTargetAtTime(0.05 + k * 0.05, ctx.currentTime, 0.1);
  },
  /** Siren of the nearest emergency vehicle (vol 0 to stop). */
  siren(vol, pan = 0) {
    const ctx = sound.context();
    if (!ctx || !vol) {
      if (siren) siren.gain.gain.setTargetAtTime(0, siren.ctx.currentTime, 0.2);
      return;
    }
    if (!siren || siren.ctx !== ctx) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 850;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.45;
      const depth = ctx.createGain();
      depth.gain.value = 280;
      lfo.connect(depth).connect(o.frequency);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (p) o.connect(gain).connect(p).connect(ctx.destination);
      else o.connect(gain).connect(ctx.destination);
      o.start();
      lfo.start();
      siren = { ctx, gain, p };
    }
    siren.gain.gain.setTargetAtTime(0.06 * vol, ctx.currentTime, 0.2);
    if (siren.p) siren.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime, 0.2);
  },
  stopLoops() {
    this.engine(null);
    this.siren(0);
  },
};
