// Small sound effects generated with the Web Audio API (no audio files).
const KEY = 'retro.muted';
let ctx = null;
let muted = false;
try {
  muted = localStorage.getItem(KEY) === '1';
} catch {
  /* ignore */
}

// Browsers only allow audio after a user gesture: unlock on the first click or key press.
function unlock() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
}
window.addEventListener('pointerdown', unlock, { once: false, passive: true });
window.addEventListener('keydown', unlock, { once: false, passive: true });

export const sound = {
  get muted() {
    return muted;
  },
  /** The running audio context, or null when muted or not unlocked yet (for the arena sound effects). */
  context() {
    return !muted && ctx && ctx.state === 'running' ? ctx : null;
  },
  toggle() {
    muted = !muted;
    try {
      localStorage.setItem(KEY, muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    return muted;
  },
  tone(freq, { at = 0, dur = 0.15, type = 'sine', vol = 0.18 } = {}) {
    if (muted || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  },
  tick() {
    this.tone(1400, { dur: 0.04, type: 'square', vol: 0.05 });
  },
  flip() {
    this.tone(660, { dur: 0.06, type: 'triangle', vol: 0.08 });
  },
  ding() {
    [0, 0.35, 0.7].forEach((at) => {
      this.tone(988, { at, dur: 0.5, vol: 0.22 });
      this.tone(1319, { at: at + 0.12, dur: 0.6, vol: 0.18 });
    });
  },
  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, { at: i * 0.11, dur: i === 3 ? 0.6 : 0.16, type: 'triangle', vol: 0.2 }));
  },
  pop() {
    this.tone(880, { dur: 0.08, type: 'sine', vol: 0.1 });
  },
  /** Ticks that slow down over `ms`, like a wheel losing speed. */
  spinTicks(ms) {
    if (muted || !ctx) return;
    const end = ms / 1000;
    let t = 0;
    let gap = 0.05;
    while (t < end) {
      const at = t;
      this.tone(1300, { at, dur: 0.03, type: 'square', vol: 0.045 });
      t += gap;
      gap = 0.05 + 0.35 * Math.pow(t / end, 2.2);
    }
  },
};
