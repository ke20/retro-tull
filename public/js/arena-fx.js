// Client-side effects of "Chaos en ville", rebuilt from the server snapshots: bodies on the ground, burning wrecks,
// explosions, scorch marks, tracers, shell casings, impacts and rocket smoke. Pure decoration: the server stays
// the only authority on the game. Times are local (performance.now()).
import { hitsSolid, isWater, WEAPONS } from '/shared/arena-map.js';
import { MODELS, CAR_PAINTS, drawCorpse, drawVehicle, drawFire, drawSmoke, explosionGround, explosionAir, drawRocketProjectile, hash, clamp, easeOut, circle, WIND, PED_SCALE } from './arena-sprites.js';

const CORPSE_MS = 20_000;
const MAX_CORPSES = 30;
const WRECK_MS = 30_000;
const SCORCH_MS = 30_000;
const CASING_MS = 15_000;
const MAX_CASINGS = 160;
const PUFF_MS = 1400;
const IMPACT_MS = 90;
const SPLASH_MS = 1100;

const inView = (v, x, y, m = 200) => x > v.x0 - m && x < v.x1 + m && y > v.y0 - m && y < v.y1 + m;

export class ArenaFx {
  constructor() {
    this.reset();
  }

  reset() {
    this.seen = new Set();
    this.corpses = [];
    this.wrecks = [];
    this.booms = [];
    this.casings = [];
    this.puffs = [];
    this.impacts = [];
    this.splashes = [];
    this.bullets = [];
    this.bulletsAt = 0;
    this.flashUntil = new Map();
    this.lastShot = new Map();
    this.shakeAt = -1e9;
    this.shakeAmp = 0;
  }

  /**
   * Reads one server snapshot.
   * @param {object} snap server snapshot
   * @param {object} ctx { now, serverNow, view (Map of smoothed entities), cars (Map id -> last car seen),
   *   peds (Map id -> last ped seen), lookOfPlayer(id), me (my smoothed position or null) }
   */
  ingest(snap, ctx) {
    const { now } = ctx;
    this.events = []; // what happened in this snapshot, for the sounds: shot, boom, ko
    for (const f of snap.fx) {
      const key = `${f.kind}:${f.at}:${f.x}:${f.y}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      const at = now - (ctx.serverNow - f.at);
      if (f.kind === 'boom') this.onBoom(f, at, snap, ctx);
      else if (f.kind === 'ko') this.onKo(f, at, snap, ctx);
      else if (f.kind === 'splash') this.onSplash(f, at);
    }
    if (this.seen.size > 400) this.seen = new Set([...this.seen].slice(-200));

    // Bullets: match each one with the previous snapshot to know its direction; new ones are shots.
    const prev = this.bullets;
    const used = new Set();
    const shooters = new Set();
    const cur = snap.bullets.map(([x, y, rocket, owner]) => ({ x, y, rocket: !!rocket, owner, dx: 1, dy: 0 }));
    for (const b of cur) {
      let best = -1;
      let bd = 160;
      prev.forEach((p, i) => {
        if (used.has(i) || p.owner !== b.owner || p.rocket !== b.rocket) return;
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d > 0 && d < bd) {
          bd = d;
          best = i;
        }
      });
      const shooter = ctx.view.get(b.owner) || ctx.officers.get(b.owner);
      if (best >= 0) {
        used.add(best);
        b.dx = (b.x - prev[best].x) / bd;
        b.dy = (b.y - prev[best].y) / bd;
      } else if (shooter) {
        b.dx = Math.cos(shooter.a);
        b.dy = Math.sin(shooter.a);
        if (!shooters.has(b.owner)) {
          shooters.add(b.owner);
          this.onShot(b, shooter, ctx);
        }
      }
      if (b.rocket) {
        this.puffs.push({ x: b.x, y: b.y, at: now });
        if (best >= 0) this.puffs.push({ x: (b.x + prev[best].x) / 2, y: (b.y + prev[best].y) / 2, at: now - 30 });
      }
    }
    // Bullets that vanished next to something solid leave sparks.
    prev.forEach((p, i) => {
      if (used.has(i) || p.rocket) return;
      const x = p.x + p.dx * 30;
      const y = p.y + p.dy * 30;
      const nearCar = (snap.cars || []).some((c) => Math.hypot(c[1] - x, c[2] - y) < 60);
      if (nearCar || hitsSolid(x, y, 6)) this.impacts.push({ x, y, a: Math.atan2(p.dy, p.dx), at: now, seed: i + 1 });
    });
    this.bullets = cur;
    this.bulletsAt = now;
    // Wrecks come from the server: they block the way for 30 s.
    // Wrecks can be pushed: they glide from where they were drawn to the new position (see smoothWrecks).
    const before = new Map(this.wrecks.map((w) => [w.id, w]));
    this.wrecks = (snap.wrecks || []).map(([id, x, y, a, model, color, wat]) => {
      const o = before.get(id);
      return { id, x: o ? o.x : x, y: o ? o.y : y, a: o ? o.a : a, tx: x, ty: y, ta: a, model: MODELS[model], color: CAR_PAINTS[color % CAR_PAINTS.length], at: now - (ctx.serverNow - wat), seed: id % 997 };
    });
    if (this.puffs.length > 400) this.puffs.splice(0, this.puffs.length - 400);
    this.cleanup(now);
    return this.events;
  }

  onShot(b, shooter, ctx) {
    const { now } = ctx;
    this.events.push({ type: 'shot', owner: b.owner, weapon: b.rocket ? 'rocket' : ctx.weaponOf(b.owner), x: b.x, y: b.y });
    this.flashUntil.set(b.owner, now + 70);
    this.lastShot.set(b.owner, now);
    if (b.rocket) return;
    const w = ctx.weaponOf(b.owner);
    const c = Math.cos(shooter.a);
    const s = Math.sin(shooter.a);
    const r = hash(now + b.x);
    const from = [shooter.x + (c * 12 - s * 7) * PED_SCALE, shooter.y + (s * 12 + c * 7) * PED_SCALE];
    const side = 12 + r * 12;
    const back = (hash(now * 3) - 0.5) * 8;
    const to = [from[0] + c * back - s * side, from[1] + s * back + c * side];
    this.casings.push({ from, to, rot: r * 6.3, at: now + (w === 'shotgun' ? 350 : 0), shell: w === 'shotgun' });
    if (this.casings.length > MAX_CASINGS) this.casings.shift();
  }

  onBoom(f, at, snap, ctx) {
    this.events.push({ type: 'boom', x: f.x, y: f.y });
    const boom = { x: f.x, y: f.y, at, seed: (f.x * 7 + f.y * 13 + f.at) % 9973, paint: '#5f6670' };
    this.booms.push(boom);
    // Debris take the colour of the car that blew up there.
    const w = ctx.wrecks.find((o) => Math.hypot(o[1] - f.x, o[2] - f.y) < 20);
    if (w) boom.paint = MODELS[w[4]].paint || CAR_PAINTS[w[5] % CAR_PAINTS.length];
    if (ctx.me) {
      const d = Math.hypot(ctx.me.x - f.x, ctx.me.y - f.y);
      if (d < 800) {
        this.shakeAt = at;
        this.shakeAmp = Math.max(this.shakeAmp * 0.5, 16 * (1 - d / 800));
      }
    }
  }

  onSplash(f, at) {
    this.events.push({ type: 'splash', x: f.x, y: f.y });
    this.splashes.push({ x: f.x, y: f.y, at, seed: (f.x * 3 + f.y) % 997 });
  }

  onKo(f, at, snap, ctx) {
    // Knocked out in the sea: a splash, no body left floating.
    if (isWater(f.x, f.y)) {
      this.events.push({ type: 'ko', x: f.x, y: f.y, victim: snap.players.find((p) => !p.al && ctx.view.get(p.id) && Math.hypot(ctx.view.get(p.id).x - f.x, ctx.view.get(p.id).y - f.y) < 80)?.id || null });
      this.splashes.push({ x: f.x, y: f.y, at, seed: (f.x + f.y) % 997 });
      return;
    }
    let victim = null;
    let bd = 80;
    for (const p of snap.players) {
      if (p.al) continue;
      const v = ctx.view.get(p.id);
      const d = v ? Math.hypot(v.x - f.x, v.y - f.y) : Infinity;
      if (d < bd) {
        bd = d;
        victim = { id: p.id, look: ctx.lookOfPlayer(p.id), weapon: p.car ? null : p.w };
      }
    }
    // Passers-by and police officers who just went down.
    const alivePeds = new Set([...(snap.peds || []), ...(snap.officers || [])].map((p) => p[0]));
    for (const [id, pd] of [...ctx.peds, ...ctx.officers]) {
      if (alivePeds.has(id) || pd.down) continue;
      const d = Math.hypot(pd.x - f.x, pd.y - f.y);
      if (d < bd) {
        bd = d;
        victim = { ped: pd, look: pd.look, weapon: null };
      }
    }
    this.events.push({ type: 'ko', x: f.x, y: f.y, victim: victim?.id || null });
    if (!victim) return;
    if (victim.ped) victim.ped.down = true;
    // Fall away from the nearest other player (most likely the shooter).
    let a = hash(f.at) * Math.PI * 2;
    let near = 1000;
    for (const p of snap.players) {
      if (!p.al || p.id === victim.id) continue;
      const v = ctx.view.get(p.id);
      if (!v) continue;
      const d = Math.hypot(v.x - f.x, v.y - f.y);
      if (d < near) {
        near = d;
        a = Math.atan2(f.y - v.y, f.x - v.x);
      }
    }
    this.corpses.push({ x: f.x, y: f.y, a, look: victim.look, weapon: victim.weapon, variant: Math.floor(hash(f.at + f.x) * 3), seed: (f.x + f.y + f.at) % 9973, at });
    if (this.corpses.length > MAX_CORPSES) this.corpses.shift();
  }

  cleanup(now) {
    this.corpses = this.corpses.filter((c) => now - c.at < CORPSE_MS);
    this.booms = this.booms.filter((b) => now - b.at < SCORCH_MS);
    this.casings = this.casings.filter((c) => now - c.at < CASING_MS);
    this.puffs = this.puffs.filter((p) => now - p.at < PUFF_MS);
    this.impacts = this.impacts.filter((p) => now - p.at < IMPACT_MS);
    this.splashes = this.splashes.filter((p) => now - p.at < SPLASH_MS);
  }

  /** Camera shake offset in world px. */
  shake(now) {
    const t = (now - this.shakeAt) / 450;
    if (t < 0 || t > 1) return [0, 0];
    const k = (1 - t) * this.shakeAmp;
    return [(hash(now) - 0.5) * 2 * k, (hash(now + 7) - 0.5) * 2 * k];
  }

  isFiring(id, now) {
    return now < (this.flashUntil.get(id) || 0);
  }

  /** The rocket launcher shows its warhead again a moment after a shot. */
  isLoaded(id, now) {
    return now - (this.lastShot.get(id) || -1e9) > 700;
  }

  /** Wrecks move towards their last server position, like the cars. */
  smoothWrecks(now) {
    const k = 1 - Math.exp((-(now - (this.wrecksDrawnAt || now)) / 1000) * 14);
    this.wrecksDrawnAt = now;
    for (const w of this.wrecks) {
      w.x += (w.tx - w.x) * k;
      w.y += (w.ty - w.y) * k;
      w.a += Math.atan2(Math.sin(w.ta - w.a), Math.cos(w.ta - w.a)) * k;
    }
  }

  /** Under the people and cars: scorch marks and debris, casings, bodies, wrecks. */
  drawGround(g, now, view) {
    this.smoothWrecks(now);
    for (const b of this.booms) {
      if (!inView(view, b.x, b.y) || isWater(b.x, b.y)) continue; // no scorch mark on the sea
      const t = (now - b.at) / 1000;
      if (t < 0) continue;
      g.save();
      g.globalAlpha = clamp((SCORCH_MS / 1000 - t) / 4, 0, 1);
      g.translate(b.x, b.y);
      explosionGround(g, t, b.seed, b.paint);
      g.restore();
    }
    for (const c of this.casings) {
      const t = (now - c.at) / 1000;
      if (t < 0 || !inView(view, c.to[0], c.to[1], 20)) continue;
      const k = easeOut(t / 0.35);
      g.save();
      g.translate(c.from[0] + (c.to[0] - c.from[0]) * k, c.from[1] + (c.to[1] - c.from[1]) * k);
      g.rotate(c.rot + (1 - k) * 12);
      g.fillStyle = c.shell ? '#b3202a' : '#c9a14a';
      g.fillRect(-1.6, -0.7, 3.2, 1.4);
      g.fillStyle = c.shell ? '#c9a14a' : '#7a5a1e';
      g.fillRect(-1.6, -0.7, 0.8, 1.4);
      g.restore();
    }
    for (const c of this.corpses) {
      if (!inView(view, c.x, c.y, 60)) continue;
      const age = (now - c.at) / 1000;
      if (age < 0) continue;
      const slide = easeOut(age / 0.25) * 10;
      g.save();
      g.globalAlpha = clamp((CORPSE_MS / 1000 - age) / 2, 0, 1);
      g.translate(c.x + Math.cos(c.a) * slide, c.y + Math.sin(c.a) * slide);
      g.rotate(c.a);
      g.scale(PED_SCALE, PED_SCALE);
      drawCorpse(g, c.look, age, c.seed, c.variant, c.weapon);
      g.restore();
    }
    for (const w of this.wrecks) {
      if (!inView(view, w.x, w.y)) continue;
      const t = (now - w.at) / 1000;
      if (t < 0) continue;
      const k = clamp(t / 0.5, 0, 1);
      const s = 1 + 0.15 * Math.sin(Math.PI * k);
      g.save();
      g.globalAlpha = clamp((WRECK_MS / 1000 - t) / 1, 0, 1);
      g.translate(w.x, w.y);
      g.rotate(w.a);
      g.scale(s, s);
      drawVehicle(g, w.model, w.color, { wreck: true, seed: w.seed });
      g.restore();
    }
  }

  /** Over everything in the world: tracers, rockets, sparks, fire, smoke, explosions. */
  drawAir(g, now, view, speedOf) {
    // Splashes: foam rings spreading out, and drops thrown up then falling back.
    for (const s of this.splashes) {
      const k = (now - s.at) / SPLASH_MS;
      if (k < 0 || !inView(view, s.x, s.y)) continue;
      g.strokeStyle = `rgba(235,250,255,${0.8 * (1 - k)})`;
      for (const [d, w] of [[0, 4], [0.25, 2.5]]) {
        const r = 10 + easeOut(clamp(k - d, 0, 1)) * 60;
        g.lineWidth = w;
        g.beginPath();
        g.ellipse(s.x, s.y, r, r * 0.8, 0, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = `rgba(220,245,255,${0.9 * (1 - k)})`;
      for (let i = 0; i < 14; i++) {
        const a = hash(s.seed + i) * Math.PI * 2;
        const d = 8 + k * (30 + hash(s.seed + i * 7) * 40);
        const up = Math.sin(Math.min(1, k * 1.6) * Math.PI) * 26;
        circle(g, s.x + Math.cos(a) * d, s.y + Math.sin(a) * d * 0.8 - up, 2.2 * (1 - k) + 0.8);
        g.fill();
      }
    }
    const dt = Math.min(0.07, (now - this.bulletsAt) / 1000);
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (const b of this.bullets) {
      if (b.rocket) continue;
      const v = speedOf(b.owner);
      const x = b.x + b.dx * v * dt;
      const y = b.y + b.dy * v * dt;
      if (!inView(view, x, y, 40)) continue;
      g.strokeStyle = 'rgba(255,236,160,.9)';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(x - b.dx * 22, y - b.dy * 22);
      g.lineTo(x, y);
      g.stroke();
    }
    for (const p of this.impacts) {
      const r = hash(p.seed + p.at);
      g.strokeStyle = 'rgba(255,220,130,.9)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const a = p.a + Math.PI + (hash(r + i) - 0.5) * 2;
        const l = 4 + hash(r * 3 + i) * 8;
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(p.x + Math.cos(a) * l, p.y + Math.sin(a) * l);
        g.stroke();
      }
    }
    g.restore();
    for (const p of this.puffs) {
      if (!inView(view, p.x, p.y, 40)) continue;
      const k = clamp((now - p.at) / PUFF_MS, 0, 1);
      const age = (now - p.at) / 1000;
      const c = (200 - k * 60) | 0;
      g.fillStyle = `rgba(${c},${c},${c - 5},${0.5 * (1 - k)})`;
      circle(g, p.x + WIND[0] * age * 10, p.y + WIND[1] * age * 10, 3 + k * 10);
      g.fill();
    }
    for (const b of this.bullets) {
      if (!b.rocket) continue;
      const x = b.x + b.dx * WEAPONS.rocket.speed * dt;
      const y = b.y + b.dy * WEAPONS.rocket.speed * dt;
      if (!inView(view, x, y, 40)) continue;
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(b.dy, b.dx));
      g.scale(1.5, 1.5);
      drawRocketProjectile(g);
      g.restore();
    }
    const tSec = now / 1000;
    for (const w of this.wrecks) {
      if (!inView(view, w.x, w.y, 250)) continue;
      const t = (now - w.at) / 1000;
      if (t < 0) continue;
      const left = WRECK_MS / 1000 - t;
      const fire = t < 10 ? 1 : clamp(1 - (t - 10) / 8, 0, 1) * 0.6;
      drawSmoke(g, w.x, w.y, tSec, clamp(left / 6, 0, 1) * 1.3, w.seed, true);
      drawFire(g, w.x, w.y, tSec, fire, w.seed + 1, w.model.L * 0.9, w.model.W);
    }
    for (const b of this.booms) {
      const t = (now - b.at) / 1000;
      if (t < 0 || t > 4 || !inView(view, b.x, b.y, 250)) continue;
      g.save();
      g.translate(b.x, b.y);
      explosionAir(g, t, b.seed);
      g.restore();
    }
  }
}
