// "Chaos en ville": top-down arena, simulated on the server (authoritative), streamed to browsers.
import { randomInt } from 'node:crypto';
import {
  MAP, WORLD, PLAYER_R, WEAPONS, ARENA, ROAD, BLOCK_W, BLOCK_H, COLS, ROWS, VEHICLES, PAINT_COUNT, PROP_RULES,
  hitsSolid, propAt, propsNear, bodyCircles, circlesOverlap, inBody,
} from '../shared/arena-map.js';

const TICK_MS = 33;
const SNAPSHOT_EVERY = 2; // ticks: about 15 snapshots per second
const PICKUP_KINDS = ['smg', 'shotgun', 'rocket', 'health'];

const pick = (list) => list[randomInt(list.length)];
const NPC_CARS = 12;
const NPC_PEDS = 22;
const streetX = (c) => c * (BLOCK_W + ROAD);
const streetY = (r) => r * (BLOCK_H + ROAD);
// Right-hand traffic: two lanes per direction inside a street (inner, outer). Parked cars use the outer lane.
const laneOffset = (dir, outer = false) => ROAD * (dir > 0 ? (outer ? 0.86 : 0.64) : outer ? 0.14 : 0.36);
const emptyInput = () => ({ u: false, d: false, l: false, r: false, f: false, a: false });
const round2 = (a) => Math.round(a * 100) / 100;
// Traffic models drawn by weight (common cars often, buses and fire trucks rarely).
const TRAFFIC_POOL = Object.entries(VEHICLES).flatMap(([id, m]) => Array(m.weight).fill(id));
const PARKED_POOL = TRAFFIC_POOL.filter((id) => VEHICLES[id].parked);

export class Arena {
  /**
   * @param {object} opts
   * @param {number} opts.durationMs
   * @param {(snap: object) => void} opts.onSnapshot
   * @param {(results: object[]) => void} opts.onEnd
   */
  constructor({ durationMs, onSnapshot, onEnd }) {
    this.players = new Map();
    this.bullets = [];
    this.pickups = [];
    this.fx = [];
    this.feed = [];
    this.nextId = 1;
    this.startedAt = Date.now();
    this.endsAt = this.startedAt + durationMs;
    this.lastPickupAt = 0;
    this.onSnapshot = onSnapshot;
    this.onEnd = onEnd;
    this.tickCount = 0;
    this.last = Date.now();
    this.cars = []; // traffic, driving along the lanes
    this.parked = []; // standing vehicles: parked at start, or left by a player
    this.wrecks = [];
    this.parkedRespawns = []; // times at which a new parked car appears
    this.broken = new Map(); // prop id -> { at, a }
    this.propHits = new Map(); // prop id -> bullets taken
    this.bumps = new Map(); // "a:b" -> time of the last crash between two bodies
    this.peds = [];
    for (let i = 0; i < 5; i++) this.spawnPickup();
    for (let i = 0; i < NPC_CARS; i++) this.cars.push(this.newCar());
    for (let i = 0; i < NPC_PEDS; i++) this.peds.push(this.newPed());
    this.spawnParked(ARENA.parkedCars, this.startedAt);
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  addPlayer(id) {
    if (this.players.has(id)) return this.players.get(id);
    const p = { id, x: 0, y: 0, a: 0, v: 0, hp: ARENA.maxHp, alive: true, respawnAt: 0, invUntil: 0, kos: 0, deaths: 0, weapon: 'pistol', weaponUntil: 0, car: false, veh: null, nextShot: 0, input: emptyInput(), lastA: false };
    this.respawn(p, Date.now());
    this.players.set(id, p);
    return p;
  }

  removePlayer(id) {
    this.players.delete(id);
  }

  setInput(id, input) {
    const p = this.players.get(id) || this.addPlayer(id);
    p.input = input;
  }

  respawn(p, now) {
    // Pick a free spawn point, the farthest from the other players.
    const bodies = this.bodies();
    let best = MAP.spawns[0];
    let bestD = -1;
    for (let k = 0; k < 12; k++) {
      const s = pick(MAP.spawns);
      if (this.footBlocked(s.x, s.y, PLAYER_R, bodies)) continue;
      let d = Infinity;
      for (const o of this.players.values()) if (o !== p && o.alive) d = Math.min(d, (o.x - s.x) ** 2 + (o.y - s.y) ** 2);
      if (d > bestD) {
        bestD = d;
        best = s;
      }
    }
    Object.assign(p, { x: best.x, y: best.y, a: Math.random() * Math.PI * 2, v: 0, hp: ARENA.maxHp, alive: true, invUntil: now + ARENA.invulnerableMs, weapon: 'pistol', weaponUntil: 0, car: false, veh: null });
  }

  spawnPickup() {
    if (this.pickups.length >= ARENA.maxPickups) return;
    const s = pick(MAP.spawns);
    if (this.pickups.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < 60)) return;
    this.pickups.push({ id: this.nextId++, x: s.x, y: s.y, k: pick(PICKUP_KINDS) });
  }

  ko(victim, killer, how, now) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.respawnAt = now + ARENA.respawnMs;
    victim.deaths += 1;
    victim.car = false;
    victim.veh = null;
    if (killer && killer !== victim) killer.kos += 1;
    this.feed.push({ k: killer?.id || null, v: victim.id, how, at: now });
    if (this.feed.length > 6) this.feed.shift();
    this.fx.push({ x: Math.round(victim.x), y: Math.round(victim.y), kind: 'ko', at: now });
  }

  /** Damage to a player on foot. A driver is protected: only the explosion of the car puts them out. */
  damage(victim, amount, attacker, how, now) {
    if (!victim.alive || victim.veh || now < victim.invUntil) return;
    victim.hp -= amount;
    if (victim.hp <= 0) this.ko(victim, attacker, how, now);
  }

  // ---------- vehicles ----------

  newVehicle(model, color = randomInt(PAINT_COUNT)) {
    return { id: this.nextId++, model, color, hp: VEHICLES[model].hp, explodeAt: 0, by: null };
  }

  newCar() {
    const vertical = Math.random() < 0.5;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const street = vertical ? streetX(randomInt(COLS + 1)) : streetY(randomInt(ROWS + 1));
    const along = Math.random() * (vertical ? WORLD.h : WORLD.w);
    const lane = street + laneOffset(dir, Math.random() < 0.25);
    const veh = this.newVehicle(pick(TRAFFIC_POOL));
    const [lo, hi] = VEHICLES[veh.model].speed;
    return { ...veh, vertical, dir, lane, laneTarget: lane, along, speed: lo + Math.random() * (hi - lo), v: 0, alive: true, respawnAt: 0, cooldown: 0, blocked: 0 };
  }

  carXY(c) {
    return c.vertical ? { x: c.lane, y: c.along, a: c.dir > 0 ? Math.PI / 2 : -Math.PI / 2 } : { x: c.along, y: c.lane, a: c.dir > 0 ? 0 : Math.PI };
  }

  /** Puts `n` cars on free parking spots, away from the players. */
  spawnParked(n, now) {
    const bodies = this.bodies();
    const spots = MAP.parking.filter(
      (s) =>
        !bodies.some((b) => Math.hypot(b.x - s.x, b.y - s.y) < b.L + 70) &&
        ![...this.players.values()].some((p) => p.alive && Math.hypot(p.x - s.x, p.y - s.y) < 160),
    );
    for (let i = 0; i < n && spots.length; i++) {
      const s = spots.splice(randomInt(spots.length), 1)[0];
      this.parked.push({ ...this.newVehicle(pick(PARKED_POOL)), x: s.x, y: s.y, a: s.a, expires: 0, home: true, at: now });
      for (let j = spots.length - 1; j >= 0; j--) if (Math.hypot(spots[j].x - s.x, spots[j].y - s.y) < 130) spots.splice(j, 1);
    }
  }

  /** Everything with a car-sized body at this moment: traffic, parked cars, player cars, wrecks. */
  bodies() {
    const out = [];
    for (const c of this.cars) {
      if (!c.alive) continue;
      const { x, y, a } = this.carXY(c);
      out.push({ kind: 'traffic', ref: c, x, y, a, ...this.dims(c.model), vx: Math.cos(a) * c.v, vy: Math.sin(a) * c.v, driver: null });
    }
    for (const v of this.parked) out.push({ kind: 'parked', ref: v, x: v.x, y: v.y, a: v.a, ...this.dims(v.model), vx: 0, vy: 0, driver: null });
    for (const p of this.players.values())
      if (p.alive && p.veh) out.push({ kind: 'player', ref: p.veh, x: p.x, y: p.y, a: p.a, ...this.dims(p.veh.model), vx: Math.cos(p.a) * p.v, vy: Math.sin(p.a) * p.v, driver: p });
    for (const w of this.wrecks) out.push({ kind: 'wreck', ref: w, x: w.x, y: w.y, a: w.a, ...this.dims(w.model), vx: 0, vy: 0, driver: null });
    for (const b of out) b.circles = bodyCircles(b.x, b.y, b.a, b.L, b.W);
    return out;
  }

  dims(model) {
    const m = VEHICLES[model];
    return { L: m.L, W: m.W };
  }

  /** Damage to a vehicle. At 0 it catches fire and explodes 2 s later. `by` is credited for the explosion. */
  hitVehicle(v, dmg, by, now) {
    if (by) v.by = by;
    if (v.explodeAt) return;
    v.hp = Math.max(0, v.hp - dmg);
    if (v.hp <= 0) this.ignite(v, v.by, now, ARENA.burnMs);
  }

  ignite(v, by, now, delay) {
    if (by) v.by = by;
    v.hp = 0;
    if (!v.explodeAt || v.explodeAt > now + delay) v.explodeAt = now + delay;
  }

  /** The vehicle explodes: a wreck stays, its driver is out, everything around is hit. */
  blowUp(v, now) {
    let pos = null;
    const c = this.cars.find((o) => o === v && o.alive);
    if (c) {
      pos = this.carXY(c);
      c.alive = false;
      c.respawnAt = now + ARENA.wreckMs;
    }
    const pi = this.parked.indexOf(v);
    if (pi >= 0) {
      pos = v;
      this.parked.splice(pi, 1);
      if (v.home) this.parkedRespawns.push(now + ARENA.wreckMs);
    }
    for (const p of this.players.values())
      if (p.veh === v) {
        pos = { x: p.x, y: p.y, a: p.a };
        p.veh = null;
        p.car = false;
        this.ko(p, v.by, 'boom', now);
      }
    if (!pos) return;
    this.wrecks.push({ id: v.id, x: pos.x, y: pos.y, a: pos.a, model: v.model, color: v.color, at: now, until: now + ARENA.wreckMs });
    this.explode(pos.x, pos.y, v.by, now, 'boom');
  }

  explode(x, y, owner, now, how = 'rocket') {
    this.fx.push({ x: Math.round(x), y: Math.round(y), kind: 'boom', at: now });
    const r = WEAPONS.rocket.splash;
    for (const pd of this.peds) if (pd.alive && Math.hypot(pd.x - x, pd.y - y) < r) this.pedDown(pd, owner, now);
    // Chain reaction: vehicles close to the blast go up a moment later.
    for (const b of this.bodies()) {
      if (b.kind === 'wreck' || b.ref.explodeAt) continue;
      if (b.circles.some(([cx, cy, cr]) => Math.hypot(cx - x, cy - y) < r * 0.8 + cr * 0.5)) this.ignite(b.ref, owner, now, 150);
    }
    for (const p of this.players.values()) {
      if (p === owner || !p.alive) continue;
      if (Math.hypot(p.x - x, p.y - y) < r + PLAYER_R) this.damage(p, WEAPONS.rocket.dmg, owner, how, now);
    }
    for (const pr of propsNear(x, y)) {
      if (Math.hypot(pr.x - x, pr.y - y) > r) continue;
      if (PROP_RULES[pr.kind].carBreaks || pr.kind === 'shelter') this.breakProp(pr, Math.atan2(pr.y - y, pr.x - x), now);
    }
  }

  breakProp(prop, a, now) {
    if (this.broken.has(prop.id)) return;
    this.broken.set(prop.id, { at: now, a });
  }

  // ---------- city life: traffic and pedestrians ----------

  newPed() {
    const blk = pick(MAP.blocks);
    return { id: this.nextId++, blk, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, speed: 40 + Math.random() * 30, panicUntil: 0, alive: true, respawnAt: 0, x: 0, y: 0, a: 0, look: randomInt(1000) };
  }

  /** Position on the sidewalk loop of the ped's block, t in [0, 1). */
  pedXY(pd) {
    const b = pd.blk;
    const m = 13;
    const w = b.w - 2 * m;
    const h = b.h - 2 * m;
    const per = 2 * (w + h);
    let d = (((pd.t % 1) + 1) % 1) * per;
    if (d < w) return { x: b.x + m + d, y: b.y + m, a: 0 };
    d -= w;
    if (d < h) return { x: b.x + m + w, y: b.y + m + d, a: Math.PI / 2 };
    d -= h;
    if (d < w) return { x: b.x + m + w - d, y: b.y + m + h, a: Math.PI };
    d -= w;
    return { x: b.x + m, y: b.y + m + h - d, a: -Math.PI / 2 };
  }

  pedDown(pd, killer, now) {
    if (!pd.alive) return;
    pd.alive = false;
    pd.respawnAt = now + 6000;
    this.fx.push({ x: Math.round(pd.x), y: Math.round(pd.y), kind: 'ko', at: now });
  }

  /** A car body runs into people: knocked out above the run-over speed, pushed aside below. */
  hitPeople(circles, speed, driver, how, now) {
    for (const p of this.players.values()) {
      if (!p.alive || p.veh || p === driver) continue;
      for (const [cx, cy, cr] of circles) {
        const d = Math.hypot(p.x - cx, p.y - cy);
        if (d >= cr + PLAYER_R) continue;
        if (speed > ARENA.runOverSpeed) this.damage(p, ARENA.maxHp, driver, how, now);
        else {
          const k = (cr + PLAYER_R - d + 1) / (d || 1);
          const nx = p.x + (p.x - cx) * k;
          const ny = p.y + (p.y - cy) * k;
          if (!hitsSolid(nx, ny, PLAYER_R)) {
            p.x = nx;
            p.y = ny;
          }
        }
        break;
      }
    }
    if (speed > ARENA.runOverSpeed)
      for (const pd of this.peds) if (pd.alive && circles.some(([cx, cy, cr]) => Math.hypot(pd.x - cx, pd.y - cy) < cr + 10)) this.pedDown(pd, driver, now);
  }

  updateTraffic(dt, now, bodies) {
    for (const [i, c] of this.cars.entries()) {
      if (!c.alive) {
        if (now >= c.respawnAt) this.cars[i] = this.newCar();
        continue;
      }
      const m = VEHICLES[c.model];
      const here = this.carXY(c);
      const heading = here.a;
      // Free gap ahead in the current lane, and whether the other lane of the same direction is clear.
      const origin = c.vertical ? Math.round((c.laneTarget - ROAD / 2) / (BLOCK_W + ROAD)) * (BLOCK_W + ROAD) : Math.round((c.laneTarget - ROAD / 2) / (BLOCK_H + ROAD)) * (BLOCK_H + ROAD);
      const inner = origin + laneOffset(c.dir, false);
      const outer = origin + laneOffset(c.dir, true);
      const other = Math.abs(c.laneTarget - inner) < 1 ? outer : inner;
      let gap = Infinity;
      let otherFree = true;
      for (const b of bodies) {
        if (b.ref === c) continue;
        const ahead = c.vertical ? (b.y - here.y) * c.dir : (b.x - here.x) * c.dir;
        const cross = c.vertical ? b.x : b.y;
        const d = b.a - heading;
        const halfAlong = Math.abs(Math.cos(d)) * b.L + Math.abs(Math.sin(d)) * b.W;
        const halfAcross = Math.abs(Math.sin(d)) * b.L + Math.abs(Math.cos(d)) * b.W;
        if (Math.abs(cross - c.lane) < m.W + halfAcross - 4 && ahead > 0) gap = Math.min(gap, ahead - m.L - halfAlong);
        if (Math.abs(cross - other) < m.W + halfAcross - 4 && ahead > -(m.L + halfAlong + 25) && ahead - m.L - halfAlong < 170) otherFree = false;
      }
      let target = c.explodeAt ? 0 : Math.min(c.speed, Math.max(0, (gap - 12) * 3));
      // Usually brake for someone on foot standing in front (not always: it is a wild city).
      for (const p of this.players.values()) {
        if (!p.alive || p.veh) continue;
        const ahead = c.vertical ? (p.y - here.y) * c.dir : (p.x - here.x) * c.dir;
        const side = c.vertical ? Math.abs(p.x - here.x) : Math.abs(p.y - here.y);
        if (ahead > 0 && ahead < 150 + m.L && side < m.W + 20 && (c.id + Math.floor(now / 4000)) % 4 !== 0) target = Math.min(target, Math.max(0, (ahead - m.L - 30) * 2));
      }
      if (now < c.cooldown) target = 0;
      // Stuck behind something: change lane when the other one is clear.
      c.blocked = gap < 60 && !c.explodeAt ? c.blocked + dt : 0;
      if (c.blocked > 1.2 && otherFree && c.laneTarget === c.lane) {
        c.laneTarget = other;
        c.blocked = 0;
      }
      if (c.lane !== c.laneTarget) {
        const step = 70 * dt;
        c.lane = Math.abs(c.laneTarget - c.lane) <= step ? c.laneTarget : c.lane + Math.sign(c.laneTarget - c.lane) * step;
        target = Math.max(target, Math.min(c.speed, 60));
      }
      c.v += Math.max(-500 * dt, Math.min(260 * dt, target - c.v));
      const before = c.along;
      c.along += c.dir * c.v * dt;
      // Intersections: sometimes turn onto the crossing street.
      if (!c.explodeAt && c.lane === c.laneTarget) {
        const centres = c.vertical ? Array.from({ length: ROWS + 1 }, (_, r) => streetY(r) + ROAD / 2) : Array.from({ length: COLS + 1 }, (_, k) => streetX(k) + ROAD / 2);
        for (const ctr of centres) {
          if ((before - ctr) * (c.along - ctr) > 0 || before === ctr) continue;
          if (Math.random() < 0.35) {
            const pos = c.vertical ? { x: c.lane, y: ctr } : { x: ctr, y: c.lane };
            c.vertical = !c.vertical;
            c.dir = Math.random() < 0.5 ? 1 : -1;
            const st = c.vertical ? Math.round((pos.x - ROAD / 2) / (BLOCK_W + ROAD)) * (BLOCK_W + ROAD) : Math.round((pos.y - ROAD / 2) / (BLOCK_H + ROAD)) * (BLOCK_H + ROAD);
            c.lane = c.laneTarget = st + laneOffset(c.dir, Math.random() < 0.25);
            c.along = c.vertical ? pos.y : pos.x;
          }
          break;
        }
      }
      const max = c.vertical ? WORLD.h : WORLD.w;
      if (c.along < -80) c.along = max + 60;
      if (c.along > max + 80) c.along = -60;
      const pos = this.carXY(c);
      this.hitPeople(bodyCircles(pos.x, pos.y, pos.a, m.L, m.W), c.v, null, 'traffic', now);
    }
  }

  /** Traffic and pedestrians for one step. */
  updateCity(dt, now) {
    this.updateTraffic(dt, now, this.bodies());
    this.updatePeds(dt, now);
  }

  updatePeds(dt, now) {
    for (const [i, pd] of this.peds.entries()) {
      if (!pd.alive) {
        if (now >= pd.respawnAt) this.peds[i] = this.newPed();
        continue;
      }
      const b = pd.blk;
      const per = 2 * (b.w + b.h - 52);
      const speed = now < pd.panicUntil ? pd.speed * 3 : pd.speed;
      pd.t += (pd.dir * speed * dt) / per;
      Object.assign(pd, this.pedXY(pd));
      if (pd.dir < 0) pd.a += Math.PI;
    }
  }

  // ---------- players ----------

  /** Is a person-sized circle blocked here (world, solid props, any vehicle or wreck)? */
  footBlocked(x, y, r, bodies) {
    if (hitsSolid(x, y, r) || propAt(x, y, r, this.broken)) return true;
    return bodies.some((b) => Math.hypot(b.x - x, b.y - y) < b.L + r + 4 && b.circles.some(([cx, cy, cr]) => Math.hypot(cx - x, cy - y) < cr + r));
  }

  /** Enter key next to a vehicle (traffic or standing): take it. */
  enterVehicle(p, now, bodies) {
    let best = null;
    let bestD = ARENA.enterDistance;
    for (const b of bodies) {
      if (b.kind !== 'traffic' && b.kind !== 'parked') continue;
      const d = Math.min(...b.circles.map(([cx, cy, cr]) => Math.hypot(cx - p.x, cy - p.y) - cr - PLAYER_R));
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best) return;
    const v = best.ref;
    if (best.kind === 'traffic') {
      v.alive = false;
      v.respawnAt = now + 5000;
    } else {
      this.parked.splice(this.parked.indexOf(v), 1);
      if (v.home) this.parkedRespawns.push(now + ARENA.wreckMs);
    }
    p.veh = { id: v.id, model: v.model, color: v.color, hp: v.hp, explodeAt: v.explodeAt, by: v.by };
    Object.assign(p, { car: true, v: 0, x: best.x, y: best.y, a: best.a });
  }

  /** Enter key in a car: get out on one side; the car stays there for a while. */
  leaveVehicle(p, now, bodies) {
    const v = p.veh;
    const { L, W } = VEHICLES[v.model];
    const c = Math.cos(p.a);
    const s = Math.sin(p.a);
    const others = bodies.filter((b) => b.ref !== v);
    for (const [ox, oy] of [[0, -(W + PLAYER_R + 6)], [0, W + PLAYER_R + 6], [-(L + PLAYER_R + 6), 0], [L + PLAYER_R + 6, 0]]) {
      const x = p.x + ox * c - oy * s;
      const y = p.y + ox * s + oy * c;
      if (this.footBlocked(x, y, PLAYER_R, others)) continue;
      this.parked.push({ ...v, x: p.x, y: p.y, a: p.a, expires: now + ARENA.leftCarMs, home: false, at: now });
      Object.assign(p, { veh: null, car: false, v: 0, x, y, invUntil: Math.max(p.invUntil, now) });
      return;
    }
  }

  /** First contact of a car body at this pose: the world, a solid prop or another body. */
  carContact(p, x, y, a, bodies) {
    const { L, W } = VEHICLES[p.veh.model];
    const circles = bodyCircles(x, y, a, L, W);
    for (const [cx, cy, cr] of circles) if (hitsSolid(cx, cy, cr)) return { kind: 'static', circles };
    for (const [cx, cy, cr] of circles) {
      const prop = propAt(cx, cy, cr, this.broken);
      if (prop) return { kind: 'prop', prop, circles };
    }
    for (const b of bodies) {
      if (b.ref === p.veh || Math.hypot(b.x - x, b.y - y) > b.L + L + 8) continue;
      if (circlesOverlap(circles, b.circles)) return { kind: 'body', body: b, circles };
    }
    return null;
  }

  bump(a, b, now) {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (now - (this.bumps.get(key) || 0) < 600) return false;
    this.bumps.set(key, now);
    return true;
  }

  /** Effects of a crash. Returns true when the car goes through (small prop knocked down). */
  crash(p, hit, now) {
    const speed = Math.abs(p.v);
    if (hit.kind === 'prop' && PROP_RULES[hit.prop.kind].carBreaks) {
      if (speed > ARENA.smallBreakSpeed) {
        this.breakProp(hit.prop, p.a, now);
        p.v *= 0.7;
        return true;
      }
      p.v = 0;
      return false;
    }
    if (hit.kind === 'static' || hit.kind === 'prop') {
      if (speed > ARENA.crashSpeed && this.bump(p.veh.id, hit.prop ? `prop${hit.prop.id}` : 'world', now)) this.hitVehicle(p.veh, 1, null, now);
      p.v *= -0.3;
      return false;
    }
    const b = hit.body;
    const rel = Math.hypot(Math.cos(p.a) * p.v - b.vx, Math.sin(p.a) * p.v - b.vy);
    const dmg = rel > ARENA.crashSpeedHard ? 2 : rel > ARENA.crashSpeed ? 1 : 0;
    if (dmg && this.bump(p.veh.id, b.ref.id, now)) {
      // The explosion that may follow is credited to whoever drove faster.
      const faster = speed >= Math.hypot(b.vx, b.vy) ? p : b.driver;
      this.hitVehicle(p.veh, dmg, faster, now);
      if (b.kind !== 'wreck') this.hitVehicle(b.ref, dmg, faster, now);
    }
    if (b.kind === 'traffic') b.ref.cooldown = now + 1500;
    if (b.kind === 'player') b.driver.v *= -0.3;
    p.v *= -0.3;
    return false;
  }

  drive(p, inp, dt, now, bodies) {
    const m = VEHICLES[p.veh.model];
    const burning = !!p.veh.explodeAt;
    const turn = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
    const maxV = ARENA.carMaxSpeed * m.drive * (burning ? 0.5 : 1);
    const thrust = inp.u ? 1 : inp.d ? -0.6 : 0;
    p.v += thrust * ARENA.carAccel * m.drive * dt;
    p.v *= 1 - 1.2 * dt; // friction
    p.v = Math.max(-maxV * 0.4, Math.min(maxV, p.v));
    const na = p.a + turn * ARENA.carTurn * dt * Math.min(1, Math.abs(p.v) / 120 + 0.25) * Math.sign(p.v || 1);
    const dx = Math.cos(na) * p.v * dt;
    const dy = Math.sin(na) * p.v * dt;
    // Try the full move, then sliding along each axis, then turning on the spot.
    let moved = false;
    for (const [x, y, a] of [[p.x + dx, p.y + dy, na], [p.x + dx, p.y, na], [p.x, p.y + dy, na], [p.x, p.y, na]]) {
      const hit = this.carContact(p, x, y, a, bodies);
      if (hit && !this.crash(p, hit, now)) continue;
      Object.assign(p, { x, y, a });
      moved = true;
      break;
    }
    // Already stuck inside something (e.g. a wreck appeared under the car): let it drive out.
    if (!moved && this.carContact(p, p.x, p.y, p.a, bodies)) Object.assign(p, { x: p.x + dx, y: p.y + dy, a: na });
    this.hitPeople(bodyCircles(p.x, p.y, p.a, m.L, m.W), Math.abs(p.v), p, 'car', now);
  }

  walk(p, inp, dt, now, bodies) {
    const turn = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
    p.a += turn * ARENA.footTurn * dt;
    const thrust = inp.u ? 1 : inp.d ? -0.55 : 0;
    p.v = thrust * ARENA.footSpeed;
    const dx = Math.cos(p.a) * p.v * dt;
    const dy = Math.sin(p.a) * p.v * dt;
    if (!this.footBlocked(p.x + dx, p.y, PLAYER_R, bodies)) p.x += dx;
    if (!this.footBlocked(p.x, p.y + dy, PLAYER_R, bodies)) p.y += dy;
    if (inp.f && now >= p.nextShot) this.fire(p, now);
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      if (Math.hypot(k.x - p.x, k.y - p.y) > 36) continue;
      if (k.k === 'health') p.hp = ARENA.maxHp;
      else Object.assign(p, { weapon: k.k, weaponUntil: now + ARENA.weaponMs });
      this.pickups.splice(i, 1);
    }
  }

  // ---------- main loop ----------

  tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;

    if (now >= this.endsAt) return this.finish();
    if (now - this.lastPickupAt > ARENA.pickupEveryMs) {
      this.lastPickupAt = now;
      this.spawnPickup();
    }

    let bodies = this.bodies();
    for (const p of this.players.values()) {
      if (!p.alive) {
        if (now >= p.respawnAt) this.respawn(p, now);
        continue;
      }
      if (p.weapon !== 'pistol' && now >= p.weaponUntil) p.weapon = 'pistol';
      const inp = p.input;
      if (inp.a && !p.lastA) {
        if (p.veh) this.leaveVehicle(p, now, bodies);
        else this.enterVehicle(p, now, bodies);
        bodies = this.bodies();
      }
      p.lastA = inp.a;
      if (p.veh) this.drive(p, inp, dt, now, bodies);
      else this.walk(p, inp, dt, now, bodies);
      p.a = ((p.a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    }

    this.updateCity(dt, now);
    this.updateBullets(dt, now);

    // Burning vehicles explode, wrecks and abandoned cars go away, parked cars come back.
    for (const b of this.bodies()) if (b.kind !== 'wreck' && b.ref.explodeAt && now >= b.ref.explodeAt) this.blowUp(b.ref, now);
    this.wrecks = this.wrecks.filter((w) => now < w.until);
    this.parked = this.parked.filter((v) => !v.expires || v.explodeAt || now < v.expires);
    const due = this.parkedRespawns.filter((t) => now >= t).length;
    if (due) {
      this.parkedRespawns = this.parkedRespawns.filter((t) => now < t);
      this.spawnParked(due, now);
    }
    for (const [k, t] of this.bumps) if (now - t > 2000) this.bumps.delete(k);
    this.fx = this.fx.filter((f) => now - f.at < 700);

    if (++this.tickCount % SNAPSHOT_EVERY === 0) this.onSnapshot(this.snapshot(now));
  }

  updateBullets(dt, now) {
    const bodies = this.bodies();
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const shooter = this.players.get(b.owner);
      const steps = b.k === 'rocket' ? 2 : 1;
      let gone = false;
      for (let s = 0; s < steps && !gone; s++) {
        b.x += (b.vx * dt) / steps;
        b.y += (b.vy * dt) / steps;
        b.life -= dt / steps;
        gone = b.life <= 0 || hitsSolid(b.x, b.y, 3);
        if (gone) break;
        const prop = propAt(b.x, b.y, 3, this.broken);
        if (prop) {
          const rule = PROP_RULES[prop.kind].bullet;
          if (b.k === 'rocket' || rule === 'stop') gone = true;
          else if (rule === 'break3') {
            const n = (this.propHits.get(prop.id) || 0) + 1;
            this.propHits.set(prop.id, n);
            if (n >= 3) this.breakProp(prop, Math.atan2(b.vy, b.vx), now);
            gone = true;
          } else if (rule === 'glass') this.breakProp(prop, Math.atan2(b.vy, b.vx), now);
          if (gone) break;
        }
        for (const pd of this.peds) {
          if (!pd.alive) continue;
          const d = Math.hypot(pd.x - b.x, pd.y - b.y);
          if (d < 220) pd.panicUntil = now + 3000;
          if (d < 14) {
            if (b.k !== 'rocket') this.pedDown(pd, shooter, now);
            gone = true;
            break;
          }
        }
        if (gone) break;
        for (const body of bodies) {
          if (body.driver?.id === b.owner || !inBody(b.x, b.y, body.x, body.y, body.a, body.L, body.W, 3)) continue;
          if (b.k !== 'rocket' && body.kind !== 'wreck') {
            this.hitVehicle(body.ref, 1, shooter, now);
            if (body.kind === 'traffic') body.ref.cooldown = now + 1200;
          }
          gone = true;
          break;
        }
        if (gone) break;
        for (const p of this.players.values()) {
          if (p.id === b.owner || !p.alive || p.veh) continue;
          if (Math.hypot(p.x - b.x, p.y - b.y) < PLAYER_R + 4) {
            if (b.k !== 'rocket') this.damage(p, WEAPONS[b.k].dmg, shooter, b.k, now);
            gone = true;
            break;
          }
        }
      }
      if (gone) {
        if (b.k === 'rocket') this.explode(b.x, b.y, shooter, now);
        this.bullets.splice(i, 1);
      }
    }
  }

  fire(p, now) {
    const w = WEAPONS[p.weapon];
    p.nextShot = now + w.cd;
    for (let k = 0; k < w.pellets; k++) {
      const a = p.a + (Math.random() - 0.5) * w.spread * (w.pellets > 1 ? 1 : 2);
      const sx = p.x + Math.cos(p.a) * (PLAYER_R + 6);
      const sy = p.y + Math.sin(p.a) * (PLAYER_R + 6);
      this.bullets.push({ x: sx, y: sy, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed, life: w.life, owner: p.id, k: p.weapon });
    }
  }

  snapshot(now = Date.now()) {
    const veh = (v, x, y, a) => [v.id, Math.round(x), Math.round(y), round2(a), v.model, v.color, v.hp, v.explodeAt ? 1 : 0, v.blocked > 0.8 ? 1 : 0];
    return {
      t: now,
      endsAt: this.endsAt,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        x: Math.round(p.x),
        y: Math.round(p.y),
        a: round2(p.a),
        hp: p.hp,
        al: p.alive,
        inv: now < p.invUntil,
        kos: p.kos,
        de: p.deaths,
        w: p.weapon,
        wl: p.weapon === 'pistol' ? 0 : Math.max(0, p.weaponUntil - now),
        car: !!p.veh,
        vm: p.veh?.model ?? null,
        vc: p.veh?.color ?? null,
        vh: p.veh?.hp ?? 0,
        vb: p.veh?.explodeAt ? 1 : 0,
        sp: Math.round(Math.abs(p.v)),
      })),
      bullets: this.bullets.map((b) => [Math.round(b.x), Math.round(b.y), b.k === 'rocket' ? 1 : 0, b.owner]),
      pickups: this.pickups.map((k) => [k.id, k.x, k.y, k.k]),
      cars: this.cars.filter((c) => c.alive).map((c) => {
        const { x, y, a } = this.carXY(c);
        return veh(c, x, y, a);
      }),
      parked: this.parked.map((v) => veh(v, v.x, v.y, v.a)),
      wrecks: this.wrecks.map((w) => [w.id, Math.round(w.x), Math.round(w.y), round2(w.a), w.model, w.color, w.at]),
      props: [...this.broken].map(([id, s]) => [id, s.at, round2(s.a)]),
      peds: this.peds.filter((pd) => pd.alive).map((pd) => [pd.id, Math.round(pd.x), Math.round(pd.y), round2(pd.a), pd.look, now < pd.panicUntil ? 1 : 0]),
      fx: this.fx,
      feed: this.feed,
    };
  }

  results() {
    return [...this.players.values()].map((p) => ({ id: p.id, kos: p.kos, deaths: p.deaths })).sort((a, b) => b.kos - a.kos || a.deaths - b.deaths);
  }

  finish() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    this.onSnapshot(this.snapshot());
    this.onEnd(this.results());
  }

  dispose() {
    clearInterval(this.timer);
    this.timer = null;
  }
}

export { WORLD };
