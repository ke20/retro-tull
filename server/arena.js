// "Chaos en ville": top-down arena, simulated on the server (authoritative), streamed to browsers.
import { randomInt } from 'node:crypto';
import {
  MAP, WORLD, CITY, PLAYER_R, WEAPONS, ARENA, ROAD, BLOCK_W, BLOCK_H, COLS, ROWS, VEHICLES, PAINT_COUNT, PROP_RULES,
  hitsSolid, propAt, propsNear, bodyCircles, inBody, isWater, blocksBoat, LOOP, solidContact, propContact, bodiesContact, passablePropsTouched, lineOfSight,
} from '../shared/arena-map.js';

const TICK_MS = 33;
const SNAPSHOT_EVERY = 2; // ticks: about 15 snapshots per second
const PICKUP_KINDS = ['smg', 'shotgun', 'rocket', 'health'];

const pick = (list) => list[randomInt(list.length)];
const NPC_CARS = 12;
const NPC_PEDS = 22; // on the sidewalks of the blocks
const NPC_WALKERS = 10; // on the boardwalk
const streetX = (c) => c * (BLOCK_W + ROAD);
const streetY = (r) => r * (BLOCK_H + ROAD);
// Right-hand traffic: two lanes per direction inside a street (inner, outer). Parked cars use the outer lane.
const laneOffset = (dir, outer = false) => ROAD * (dir > 0 ? (outer ? 0.86 : 0.64) : outer ? 0.14 : 0.36);
const emptyInput = () => ({ u: false, d: false, l: false, r: false, f: false, a: false });
const round2 = (a) => Math.round(a * 100) / 100;
// Traffic models drawn by weight (common cars often, buses and fire trucks rarely).
const TRAFFIC_POOL = Object.entries(VEHICLES).flatMap(([id, m]) => Array(m.weight).fill(id));
const PARKED_POOL = TRAFFIC_POOL.filter((id) => VEHICLES[id].parked);
const onWater = (model) => Boolean(VEHICLES[model]?.water);
/** Hit points a crash takes at this speed (several crashes before a car catches fire). */
/** A police car: chasing, or in the traffic. */
const isPolice = (b) => b.kind === 'cop' || (b.kind === 'traffic' && b.ref.model === 'police');
const crashDamage = (speed) => ARENA.crashDmg.reduce((dmg, [above, d]) => (speed > above ? d : dmg), 0);
/** Weight of a vehicle for the crashes: its footprint. */
const massOf = (model) => VEHICLES[model].L * VEHICLES[model].W;
const CAR_STEP = 8; // px: a vehicle moves by sub-steps no longer than this, so it never goes through a thin prop
const BULLET_STEP = 12; // px: same for the bullets, through the people
const RESTITUTION = 0.3; // share of the impact speed given back as a bounce
const LOOSE_DECEL = 650; // px/s²: a pushed parked car or wreck slides, then stops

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
    this.parkedRespawns = []; // { at, water }: when a new parked car (or moored jet ski) appears
    this.broken = new Map(); // prop id -> { at, a }
    this.propHits = new Map(); // prop id -> bullets taken
    this.bumps = new Map(); // "a:b" -> time of the last crash between two bodies
    this.peds = [];
    this.cops = []; // police cars chasing wanted players
    this.officers = []; // police officers out of their car
    this.lastCopAt = 0;
    for (let i = 0; i < 5; i++) this.spawnPickup();
    for (let i = 0; i < NPC_CARS; i++) this.cars.push(this.newCar());
    for (let i = 0; i < NPC_PEDS; i++) this.peds.push(this.newPed());
    for (let i = 0; i < NPC_WALKERS; i++) this.peds.push(this.newPed(true));
    this.spawnParked(ARENA.parkedCars, this.startedAt);
    this.spawnParked(ARENA.jetskis, this.startedAt, true);
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  addPlayer(id) {
    if (this.players.has(id)) return this.players.get(id);
    const p = { id, x: 0, y: 0, a: 0, v: 0, hp: ARENA.maxHp, alive: true, respawnAt: 0, invUntil: 0, kos: 0, deaths: 0, weapon: 'pistol', weaponUntil: 0, car: false, veh: null, nextShot: 0, input: emptyInput(), lastA: false, wanted: 0, wantedAt: 0, seenX: 0, seenY: 0, seenAt: 0 };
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
    const s = pick(MAP.pickupSpots);
    if (this.pickups.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < 60)) return;
    this.pickups.push({ id: this.nextId++, x: s.x, y: s.y, k: pick(PICKUP_KINDS) });
  }

  ko(victim, killer, how, now) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.respawnAt = now + ARENA.respawnMs;
    victim.deaths += 1;
    victim.wanted = 0;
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
    // Between the first and the last crossing: the ends of the streets are the ring road, then the sea.
    const along = ROAD + Math.random() * ((vertical ? CITY.h : CITY.w) - 2 * ROAD);
    const lane = street + laneOffset(dir, Math.random() < 0.25);
    const veh = this.newVehicle(pick(TRAFFIC_POOL));
    const [lo, hi] = VEHICLES[veh.model].speed;
    return { ...veh, vertical, dir, lane, laneTarget: lane, along, speed: lo + Math.random() * (hi - lo), v: 0, alive: true, respawnAt: 0, cooldown: 0, blocked: 0 };
  }

  carXY(c) {
    return c.vertical ? { x: c.lane, y: c.along, a: c.dir > 0 ? Math.PI / 2 : -Math.PI / 2 } : { x: c.along, y: c.lane, a: c.dir > 0 ? 0 : Math.PI };
  }

  /** Puts `n` cars on free parking spots (or `n` jet skis at the moorings), away from the players. */
  spawnParked(n, now, water = false) {
    const bodies = this.bodies();
    const spots = (water ? MAP.moorings : MAP.parking).filter(
      (s) =>
        !bodies.some((b) => Math.hypot(b.x - s.x, b.y - s.y) < b.L + 70) &&
        ![...this.players.values()].some((p) => p.alive && Math.hypot(p.x - s.x, p.y - s.y) < 160),
    );
    for (let i = 0; i < n && spots.length; i++) {
      const s = spots.splice(randomInt(spots.length), 1)[0];
      this.parked.push({ ...this.newVehicle(water ? 'jetski' : pick(PARKED_POOL)), x: s.x, y: s.y, a: s.a, expires: 0, home: true, at: now });
      const gap = water ? 60 : 130;
      for (let j = spots.length - 1; j >= 0; j--) if (Math.hypot(spots[j].x - s.x, spots[j].y - s.y) < gap) spots.splice(j, 1);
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
    for (const v of this.parked) out.push({ kind: 'parked', ref: v, x: v.x, y: v.y, a: v.a, ...this.dims(v.model), vx: v.vx || 0, vy: v.vy || 0, driver: null });
    for (const p of this.players.values())
      if (p.alive && p.veh) out.push({ kind: 'player', ref: p.veh, x: p.x, y: p.y, a: p.a, ...this.dims(p.veh.model), vx: Math.cos(p.a) * p.v, vy: Math.sin(p.a) * p.v, driver: p });
    for (const c of this.cops) out.push({ kind: 'cop', ref: c.veh, x: c.x, y: c.y, a: c.a, ...this.dims('police'), vx: Math.cos(c.a) * c.v, vy: Math.sin(c.a) * c.v, driver: c });
    for (const w of this.wrecks) out.push({ kind: 'wreck', ref: w, x: w.x, y: w.y, a: w.a, ...this.dims(w.model), vx: w.vx || 0, vy: w.vy || 0, driver: null });
    for (const b of out) {
      b.circles = bodyCircles(b.x, b.y, b.a, b.L, b.W);
      b.m = massOf(b.ref.model);
    }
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
      if (v.home) this.parkedRespawns.push({ at: now + ARENA.wreckMs, water: onWater(v.model) });
    }
    const ci = this.cops.findIndex((c) => c.veh === v);
    if (ci >= 0) {
      const c = this.cops[ci];
      pos = { x: c.x, y: c.y, a: c.a };
      this.cops.splice(ci, 1);
    }
    for (const p of this.players.values())
      if (p.veh === v) {
        pos = { x: p.x, y: p.y, a: p.a };
        p.veh = null;
        p.car = false;
        this.ko(p, v.by, 'boom', now);
      }
    if (!pos) return;
    // Whatever blows up on the water sinks: no wreck.
    if (!isWater(pos.x, pos.y)) this.wrecks.push({ id: v.id, x: pos.x, y: pos.y, a: pos.a, model: v.model, color: v.color, at: now, until: now + ARENA.wreckMs });
    else this.fx.push({ x: Math.round(pos.x), y: Math.round(pos.y), kind: 'splash', at: now });
    this.explode(pos.x, pos.y, v.by, now, 'boom');
  }

  /** A car driven into the sea goes down with its driver. Whoever damaged it last gets the credit. */
  sink(p, now) {
    const v = p.veh;
    this.fx.push({ x: Math.round(p.x), y: Math.round(p.y), kind: 'splash', at: now });
    p.veh = null;
    p.car = false;
    this.ko(p, v.by && v.by !== p ? v.by : null, 'water', now);
  }

  explode(x, y, owner, now, how = 'rocket') {
    this.fx.push({ x: Math.round(x), y: Math.round(y), kind: 'boom', at: now });
    const r = WEAPONS.rocket.splash;
    for (const pd of this.peds) if (pd.alive && Math.hypot(pd.x - x, pd.y - y) < r) this.pedDown(pd, owner, now);
    for (const o of this.officers) if (o.alive && Math.hypot(o.x - x, o.y - y) < r + PLAYER_R) this.officerDown(o, owner, now);
    // Chain reaction: vehicles close to the blast go up a moment later.
    for (const b of this.bodies()) {
      if (b.kind === 'wreck' || b.ref.explodeAt) continue;
      if (b.circles.some(([cx, cy, cr]) => Math.hypot(cx - x, cy - y) < r * 0.8 + cr * 0.5)) {
        this.ignite(b.ref, owner, now, 150);
        if (isPolice(b)) this.offence(owner, now);
      }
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

  /** A passer-by on the sidewalk loop of a block, or a walker on the boardwalk (`loop`). */
  newPed(loop = false) {
    if (loop) return { id: this.nextId++, loop: true, s: Math.random() * LOOP.length, dir: Math.random() < 0.5 ? 1 : -1, speed: 30 + Math.random() * 25, panicUntil: 0, alive: true, respawnAt: 0, x: 0, y: 0, a: 0, look: randomInt(1000) };
    const blk = pick(MAP.blocks);
    return { id: this.nextId++, blk, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, speed: 40 + Math.random() * 30, panicUntil: 0, alive: true, respawnAt: 0, x: 0, y: 0, a: 0, look: randomInt(1000) };
  }

  /** Position on the sidewalk loop of the ped's block (t in [0, 1)), or on the boardwalk, keeping to the right. */
  pedXY(pd) {
    if (pd.loop) {
      const q = LOOP.at(pd.s);
      const off = 9 * pd.dir;
      return { x: q.x - Math.sin(q.a) * off, y: q.y + Math.cos(q.a) * off, a: pd.dir > 0 ? q.a : q.a + Math.PI };
    }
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
    this.offence(killer, now);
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
    for (const o of this.officers)
      if (o.alive && circles.some(([cx, cy, cr]) => Math.hypot(o.x - cx, o.y - cy) < cr + PLAYER_R)) {
        if (speed > ARENA.runOverSpeed) this.officerDown(o, driver, now);
      }
  }

  /** Direction along a crossing street that stays on the island: inward near the ring road, random elsewhere. */
  inwardDir(along, max) {
    if (along < ROAD) return 1;
    if (along > max - ROAD) return -1;
    return Math.random() < 0.5 ? 1 : -1;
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
      // Intersections: sometimes turn onto the crossing street. At the ring road the street ends: always turn.
      const centres = c.vertical ? Array.from({ length: ROWS + 1 }, (_, r) => streetY(r) + ROAD / 2) : Array.from({ length: COLS + 1 }, (_, k) => streetX(k) + ROAD / 2);
      const first = centres[0];
      const last = centres[centres.length - 1];
      for (const ctr of centres) {
        if ((before - ctr) * (c.along - ctr) > 0 || before === ctr) continue;
        const end = (ctr === first && c.dir < 0) || (ctr === last && c.dir > 0);
        if (end || (!c.explodeAt && c.lane === c.laneTarget && Math.random() < 0.35)) {
          const pos = c.vertical ? { x: c.lane, y: ctr } : { x: ctr, y: c.lane };
          c.vertical = !c.vertical;
          const along = c.vertical ? pos.y : pos.x;
          c.dir = this.inwardDir(along, c.vertical ? CITY.h : CITY.w);
          const st = c.vertical ? Math.round((pos.x - ROAD / 2) / (BLOCK_W + ROAD)) * (BLOCK_W + ROAD) : Math.round((pos.y - ROAD / 2) / (BLOCK_H + ROAD)) * (BLOCK_H + ROAD);
          // Out of a corner of the ring road, keep to the inner lane (the corners are rounded).
          c.lane = c.laneTarget = st + laneOffset(c.dir, !end && Math.random() < 0.25);
          c.along = along;
        }
        break;
      }
      // Safety net: never past the ring road.
      if (c.along < first - ROAD / 2 || c.along > last + ROAD / 2) c.along = Math.max(first, Math.min(last, c.along));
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
        if (now >= pd.respawnAt) this.peds[i] = this.newPed(pd.loop);
        continue;
      }
      if (pd.loop) {
        pd.s += pd.dir * (now < pd.panicUntil ? pd.speed * 3 : pd.speed) * dt;
        Object.assign(pd, this.pedXY(pd));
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
      this.offence(p, now); // stolen from its driver
    } else {
      this.parked.splice(this.parked.indexOf(v), 1);
      if (v.home) this.parkedRespawns.push({ at: now + ARENA.wreckMs, water: onWater(v.model) });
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

  /**
   * Deepest contact of a vehicle body at this pose, by priority: the world, the shore (boats only), a solid prop,
   * another body. `nx, ny` points out of the obstacle; the shore has no normal (the boat just stops).
   */
  vehicleContact(model, x, y, a, self, bodies) {
    const { L, W } = VEHICLES[model];
    const circles = bodyCircles(x, y, a, L, W);
    let best = null;
    for (const [cx, cy, cr] of circles) {
      const c = solidContact(cx, cy, cr);
      if (c && (!best || c.depth > best.depth)) best = c;
    }
    if (best) return { kind: 'static', ...best, circles };
    // A jet ski can run aground on the sand, but stops at the promenade and at the piers.
    if (onWater(model) && circles.some(([cx, cy]) => blocksBoat(cx, cy))) return { kind: 'shore', circles };
    for (const [cx, cy, cr] of circles) {
      const c = propContact(cx, cy, cr, this.broken);
      if (c && (!best || c.depth > best.depth)) best = c;
    }
    if (best) return { kind: 'prop', ...best, circles };
    for (const b of bodies) {
      if (b.ref === self || Math.hypot(b.x - x, b.y - y) > b.L + L + 8) continue;
      const c = bodiesContact(circles, b.circles);
      if (c && (!best || c.depth > best.depth)) best = { ...c, body: b };
    }
    return best ? { kind: 'body', ...best, circles } : null;
  }

  /** First contact of a car body at this pose: the world, a solid prop or another body. */
  carContact(p, x, y, a, bodies) {
    return this.vehicleContact(p.veh.model, x, y, a, p.veh, bodies);
  }

  bump(a, b, now) {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (now - (this.bumps.get(key) || 0) < 600) return false;
    this.bumps.set(key, now);
    return true;
  }

  /**
   * Gives a body an impulse (jx, jy) applied at point (px, py): a driven car gains speed along its heading, a parked
   * car or a wreck slides and spins. The traffic keeps to its lane.
   */
  push(b, jx, jy, px = b.x, py = b.y) {
    if (b.kind === 'traffic') return;
    if (b.driver) {
      b.driver.v += (jx * Math.cos(b.driver.a) + jy * Math.sin(b.driver.a)) / b.m;
      return;
    }
    const o = b.ref;
    o.vx = (o.vx || 0) + jx / b.m;
    o.vy = (o.vy || 0) + jy / b.m;
    // Hit off its centre, it spins (moment of inertia of a box of 2L × 2W).
    const torque = (px - b.x) * jy - (py - b.y) * jx;
    o.w = Math.max(-5, Math.min(5, (o.w || 0) + (torque / ((b.m * (b.L * b.L + b.W * b.W)) / 3)) * 0.6));
  }

  /**
   * Effects of a crash: damage from the speed into the obstacle, then the bounce, the slide or the push.
   * Returns true when the car goes through (small prop knocked down).
   */
  crash(p, hit, now) {
    const speed = Math.abs(p.v);
    const hx = Math.cos(p.a);
    const hy = Math.sin(p.a);
    if (hit.kind === 'shore') {
      p.v = 0; // a jet ski against the promenade or a pier: it stops, no damage
      return false;
    }
    if (hit.kind === 'prop' && PROP_RULES[hit.prop.kind].carBreaks && speed > ARENA.smallBreakSpeed) {
      this.breakProp(hit.prop, p.a, now);
      p.v *= 0.7;
      return true;
    }
    if (hit.kind === 'static' || hit.kind === 'prop') {
      // Share of the speed going into the obstacle: 1 head-on, near 0 when scraping along a wall.
      const into = hit.nx === undefined ? 1 : Math.max(0, -(hx * hit.nx + hy * hit.ny) * Math.sign(p.v));
      const dmg = crashDamage(speed * into);
      if (dmg && this.bump(p.veh.id, hit.prop ? `prop${hit.prop.id}` : 'world', now)) this.hitVehicle(p.veh, dmg, null, now);
      // Hard and head-on: bounce back. Otherwise the speed into the wall is lost and the car slides along it.
      if (into > 0.85 && speed * into > 90) p.v *= -RESTITUTION;
      else p.v *= Math.sqrt(1 - into * into);
      return false;
    }
    const b = hit.body;
    const vx = hx * p.v;
    const vy = hy * p.v;
    // Normal from the other body to this car (an old crash without normal: along the line between the centres).
    let { nx, ny } = hit;
    if (nx === undefined) {
      const d = Math.hypot(p.x - b.x, p.y - b.y) || 1;
      nx = (p.x - b.x) / d;
      ny = (p.y - b.y) / d;
    }
    const closing = hit.nx === undefined ? Math.hypot(vx - b.vx, vy - b.vy) : -((vx - b.vx) * nx + (vy - b.vy) * ny);
    const dmg = crashDamage(closing);
    if (dmg && this.bump(p.veh.id, b.ref.id, now)) {
      // The explosion that may follow is credited to whoever drove faster (never to a police car).
      const faster = speed >= Math.hypot(b.vx, b.vy) ? p : b.driver;
      const credit = faster?.cop ? null : faster;
      this.hitVehicle(p.veh, dmg, credit, now);
      if (b.kind !== 'wreck') this.hitVehicle(b.ref, dmg, credit, now);
      if (isPolice(b)) this.offence(p, now);
    }
    if (b.kind === 'traffic') b.ref.cooldown = now + 1500;
    if (closing <= 0) return false;
    // Momentum exchange along the normal. The traffic keeps to its lane: as heavy as a wall.
    const m = massOf(p.veh.model);
    const j = ((1 + RESTITUTION) * closing) / (1 / m + (b.kind === 'traffic' ? 0 : 1 / b.m));
    p.v += (j * (nx * hx + ny * hy)) / m;
    this.push(b, -nx * j, -ny * j, hit.px, hit.py);
    return false;
  }

  /** Turns a vehicle to angle `a` when it fits, pushed out of what it touches if needed. */
  turnTo(p, a, bodies) {
    const hit = this.carContact(p, p.x, p.y, a, bodies);
    if (!hit) return void (p.a = a);
    if (hit.nx === undefined) return;
    const x = p.x + hit.nx * (hit.depth + 0.5);
    const y = p.y + hit.ny * (hit.depth + 0.5);
    if (!this.carContact(p, x, y, a, bodies)) Object.assign(p, { x, y, a });
  }

  /** Moves a vehicle driven by a player, or by the police (`p.cop`: never runs anybody over, sinks alone). */
  drive(p, inp, dt, now, bodies) {
    const m = VEHICLES[p.veh.model];
    const burning = !!p.veh.explodeAt;
    const turn = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
    // A jet ski on the sand: it slides and slows down hard (further when it arrives faster), then only crawls.
    const aground = m.water && !isWater(p.x, p.y);
    const maxV = aground ? ARENA.sandSpeed : ARENA.carMaxSpeed * m.drive * (burning ? 0.5 : 1);
    const thrust = inp.u ? 1 : inp.d ? -0.6 : 0;
    if (aground) {
      const slow = Math.min(Math.abs(p.v), ARENA.sandDecel * dt);
      p.v -= Math.sign(p.v) * slow;
      if (Math.abs(p.v) <= ARENA.sandSpeed) p.v = Math.max(-maxV, Math.min(maxV, p.v + thrust * ARENA.carAccel * 0.3 * dt));
    } else {
      p.v += thrust * ARENA.carAccel * m.drive * dt;
      p.v *= 1 - 1.2 * dt; // friction
      p.v = Math.max(-maxV * 0.4, Math.min(maxV, p.v));
    }
    // Already inside something (a car pushed or parked against this one): pushed out, or free to drive out of it.
    const inside = this.carContact(p, p.x, p.y, p.a, bodies);
    if (inside?.nx !== undefined) {
      const x = p.x + inside.nx * (inside.depth + 0.5);
      const y = p.y + inside.ny * (inside.depth + 0.5);
      if (!this.carContact(p, x, y, p.a, bodies)) Object.assign(p, { x, y });
      else if (inside.kind === 'body') bodies = bodies.filter((b) => b !== inside.body);
    }
    this.turnTo(p, p.a + turn * ARENA.carTurn * dt * Math.min(1, Math.abs(p.v) / 120 + 0.25) * Math.sign(p.v || 1), bodies);
    // Move by small steps. On a contact: crash effects once per obstacle, then slide along it.
    const steps = Math.max(1, Math.ceil(Math.abs(p.v * dt) / CAR_STEP));
    const crashed = new Set();
    let scrape = null;
    for (let i = 0; i < steps && p.v; i++) {
      let dx = (Math.cos(p.a) * p.v * dt) / steps;
      let dy = (Math.sin(p.a) * p.v * dt) / steps;
      let hit = this.carContact(p, p.x + dx, p.y + dy, p.a, bodies);
      if (hit) {
        const key = hit.prop ? `prop${hit.prop.id}` : hit.body ? hit.body.ref.id : hit.kind;
        if (!crashed.has(key)) {
          crashed.add(key);
          if (this.crash(p, hit, now)) hit = this.carContact(p, p.x + dx, p.y + dy, p.a, bodies);
        }
      }
      if (hit) {
        if (hit.nx === undefined) break; // the shore: stop there
        const into = dx * hit.nx + dy * hit.ny;
        if (into < 0) {
          dx -= hit.nx * into;
          dy -= hit.ny * into;
        }
        dx += hit.nx * 0.3;
        dy += hit.ny * 0.3;
        if (this.carContact(p, p.x + dx, p.y + dy, p.a, bodies)) break; // in a corner
        if (hit.kind !== 'body') scrape = hit;
      }
      p.x += dx;
      p.y += dy;
    }
    // Scraping along a wall: the car straightens up along it.
    if (scrape && Math.abs(p.v) > 40) {
      const tx = -scrape.ny;
      const ty = scrape.nx;
      const along = Math.cos(p.a) * tx + Math.sin(p.a) * ty >= 0 ? Math.atan2(ty, tx) : Math.atan2(-ty, -tx);
      const diff = Math.atan2(Math.sin(along - p.a), Math.cos(along - p.a));
      if (Math.abs(diff) < 1.2) this.turnTo(p, p.a + Math.sign(diff) * Math.min(Math.abs(diff), 3 * dt), bodies);
    }
    if (!m.water && isWater(p.x, p.y)) {
      if (!p.cop) return this.sink(p, now);
      this.fx.push({ x: Math.round(p.x), y: Math.round(p.y), kind: 'splash', at: now });
      this.cops = this.cops.filter((c) => c !== p);
      return;
    }
    const circles = bodyCircles(p.x, p.y, p.a, m.L, m.W);
    // Lamps do not stop the car: driven over fast, they fall.
    if (Math.abs(p.v) > ARENA.smallBreakSpeed) for (const prop of passablePropsTouched(circles, this.broken)) this.breakProp(prop, p.a, now);
    if (p.cop) this.hitPeople(circles, 0, null, 'car', now); // pushes people aside
    else this.hitPeople(circles, Math.abs(p.v), p, 'car', now);
  }

  /** Parked cars and wrecks pushed by a crash slide, spin, slow down and bounce off what they meet. */
  updateLoose(dt, now, bodies) {
    for (const b of bodies) {
      if (b.kind !== 'parked' && b.kind !== 'wreck') continue;
      const o = b.ref;
      const speed = Math.hypot(o.vx || 0, o.vy || 0);
      if (speed < 4 && Math.abs(o.w || 0) < 0.05) {
        o.vx = o.vy = o.w = 0;
        continue;
      }
      const x = o.x + o.vx * dt;
      const y = o.y + o.vy * dt;
      const a = o.a + o.w * dt;
      const hit = this.vehicleContact(o.model, x, y, a, o, bodies);
      if (!hit) {
        Object.assign(o, { x, y, a });
        Object.assign(b, { x, y, a, circles: bodyCircles(x, y, a, b.L, b.W) });
      } else if (hit.nx === undefined) {
        o.vx = o.vy = o.w = 0;
      } else {
        // Bounce off the obstacle; another loose or driven body takes part of the push.
        const closing = -((o.vx - (hit.body?.vx || 0)) * hit.nx + (o.vy - (hit.body?.vy || 0)) * hit.ny);
        if (closing > 0) {
          const j = ((1 + RESTITUTION) * closing) / (1 / b.m + (hit.body && hit.body.kind !== 'traffic' ? 1 / hit.body.m : 0));
          o.vx += (hit.nx * j) / b.m;
          o.vy += (hit.ny * j) / b.m;
          if (hit.body) this.push(hit.body, -hit.nx * j, -hit.ny * j, hit.px, hit.py);
        }
        o.w *= 0.5;
      }
      const left = Math.max(0, 1 - (LOOSE_DECEL * dt) / (Math.hypot(o.vx, o.vy) || 1));
      o.vx *= left;
      o.vy *= left;
      o.w *= Math.max(0, 1 - 3 * dt);
      // Shoved into the sea: it sinks (a moored jet ski floats on).
      if (!onWater(o.model) && isWater(o.x, o.y)) this.sinkLoose(b, now);
      else this.hitPeople(b.circles, 0, null, 'car', now);
    }
  }

  /** A parked car or a wreck pushed into the water goes down. */
  sinkLoose(b, now) {
    this.fx.push({ x: Math.round(b.x), y: Math.round(b.y), kind: 'splash', at: now });
    if (b.kind === 'wreck') return void (this.wrecks = this.wrecks.filter((w) => w !== b.ref));
    this.parked = this.parked.filter((v) => v !== b.ref);
    if (b.ref.home) this.parkedRespawns.push({ at: now + ARENA.wreckMs, water: false });
  }

  walk(p, inp, dt, now, bodies) {
    // In the water: slow swimming, no shooting.
    const swimming = isWater(p.x, p.y);
    const speed = ARENA.footSpeed * (swimming ? ARENA.swimSpeed : 1);
    let dx;
    let dy;
    if (typeof inp.ma === 'number') {
      // Mouse: the player faces the pointer; up / down walk forward / back toward it, left / right step sideways.
      p.a = inp.ma;
      const fwd = (inp.u ? 1 : 0) - (inp.d ? 1 : 0);
      const side = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
      const len = Math.hypot(fwd, side);
      const c = Math.cos(p.a);
      const s = Math.sin(p.a);
      // Walking backwards is a little slower.
      p.v = len ? speed * (fwd < 0 ? 0.75 : 1) : 0;
      dx = len ? ((fwd * c - side * s) / len) * p.v * dt : 0;
      dy = len ? ((fwd * s + side * c) / len) * p.v * dt : 0;
    } else {
      // Keyboard only: up / down walk forward / back, left / right turn.
      const turn = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
      p.a += turn * ARENA.footTurn * dt;
      const thrust = inp.u ? 1 : inp.d ? -0.55 : 0;
      p.v = thrust * speed;
      dx = Math.cos(p.a) * p.v * dt;
      dy = Math.sin(p.a) * p.v * dt;
    }
    // Pushed inside a vehicle (against a wall): free to walk out of it.
    const around = this.footBlocked(p.x, p.y, PLAYER_R, bodies) ? [] : bodies;
    if (!this.footBlocked(p.x + dx, p.y, PLAYER_R, around)) p.x += dx;
    if (!this.footBlocked(p.x, p.y + dy, PLAYER_R, around)) p.y += dy;
    if (inp.f && now >= p.nextShot && !swimming) this.fire(p, now);
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      if (Math.hypot(k.x - p.x, k.y - p.y) > 36) continue;
      if (k.k === 'health') p.hp = ARENA.maxHp;
      else Object.assign(p, { weapon: k.k, weaponUntil: now + ARENA.weaponMs });
      this.pickups.splice(i, 1);
    }
  }

  // ---------- police ----------

  /** An offence by a player: one more star (up to the maximum). Anything else (traffic, police) is ignored. */
  offence(p, now) {
    if (!p || p.cop || this.players.get(p.id) !== p || !p.alive) return;
    p.wanted = Math.min(ARENA.maxWanted, (p.wanted || 0) + 1);
    p.wantedAt = now;
    this.spotted(p, now); // witnesses call the police: the place of the offence is known
  }

  /** The police learns where the player is now (shared by radio with every police car and officer). */
  spotted(p, now) {
    Object.assign(p, { seenX: p.x, seenY: p.y, seenAt: now });
  }

  /** Does someone at (x, y) see player t within `range` (no building in the way)? */
  sees(x, y, t, range) {
    return Math.hypot(t.x - x, t.y - y) < range && lineOfSight(x, y, t.x, t.y);
  }

  /** Is the wanted player p seen by any police car (chasing or in the traffic) or officer on foot? */
  policeSees(p) {
    if (this.cops.some((c) => this.sees(c.x, c.y, p, ARENA.copSight))) return true;
    if (this.officers.some((o) => o.alive && this.sees(o.x, o.y, p, ARENA.officerSight))) return true;
    return this.cars.some((c) => c.alive && c.model === 'police' && this.sees(this.carXY(c).x, this.carXY(c).y, p, ARENA.copSight));
  }

  /**
   * The police updates what it knows (only what it sees), stars fade once out of sight for long enough, police cars
   * are assigned to the wanted players (taken from the traffic or sent in), then driven.
   */
  updatePolice(dt, now, bodies) {
    for (const p of this.players.values()) {
      if (!p.alive || !p.wanted) continue;
      if (this.policeSees(p)) this.spotted(p, now);
      else if (now - Math.max(p.wantedAt, p.seenAt) >= ARENA.wantedDecayMs) {
        p.wanted -= 1;
        p.wantedAt = now;
      }
    }
    for (const c of this.cops) {
      const t = this.players.get(c.target);
      if (!t || !t.alive || !t.wanted) c.target = null;
    }
    const wanted = [...this.players.values()].filter((p) => p.alive && p.wanted > 0).sort((a, b) => b.wanted - a.wanted);
    for (const p of wanted) {
      let have = this.cops.filter((c) => c.target === p.id).length;
      while (have < p.wanted) {
        const idle = this.cops.find((c) => !c.target);
        if (idle) idle.target = p.id;
        else if (!this.sendCop(p, now)) break;
        have += 1;
      }
    }
    for (const c of [...this.cops]) this.driveCop(c, dt, now, bodies);
  }

  /**
   * A police car for player p: one of the traffic that sees them or is near the last known position, or a new one
   * arriving from a street out of the player's sight.
   */
  sendCop(p, now) {
    if (this.cops.length >= ARENA.maxCops) return false;
    const traffic = this.cars.find((c) => {
      if (!c.alive || c.model !== 'police' || c.explodeAt) return false;
      const { x, y } = this.carXY(c);
      return Math.hypot(x - p.seenX, y - p.seenY) < 900 || this.sees(x, y, p, ARENA.copSight);
    });
    let cop;
    if (traffic) {
      const pos = this.carXY(traffic);
      traffic.alive = false;
      traffic.respawnAt = now + 20_000;
      cop = { veh: { id: traffic.id, model: 'police', color: traffic.color, hp: traffic.hp, explodeAt: 0, by: null }, ...pos, v: traffic.v };
    } else {
      if (now - this.lastCopAt < ARENA.copSpawnEveryMs) return false;
      const bodies = this.bodies();
      const spots = MAP.spawns.filter((s) => {
        const d = Math.hypot(s.x - p.seenX, s.y - p.seenY);
        return d > 700 && d < 1400 && !this.sees(s.x, s.y, p, ARENA.copSight + 100) && !this.footBlocked(s.x, s.y, 40, bodies);
      });
      if (!spots.length) return false;
      const s = pick(spots);
      cop = { veh: this.newVehicle('police'), x: s.x, y: s.y, a: Math.atan2(p.seenY - s.y, p.seenX - s.x), v: 0 };
    }
    this.lastCopAt = now;
    this.cops.push({ ...cop, cop: true, id: `cop${cop.veh.id}`, target: p.id, stuck: 0, reverseUntil: 0, turn: 1, hold: 0, idleSince: 0, wp: null, wpAt: 0, reached: -1, search: null });
    return true;
  }

  /** Can a car go straight from a to b (no building, tree, rock or water on the way)? */
  clearPath(ax, ay, bx, by) {
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.ceil(d / 30);
    for (let i = 1; i < n; i++) {
      const x = ax + ((bx - ax) * i) / n;
      const y = ay + ((by - ay) * i) / n;
      if (hitsSolid(x, y, 20) || isWater(x, y)) return false;
    }
    return true;
  }

  /**
   * Where the police car heads for: straight to the goal when the way is clear, else the next street crossing on the
   * shortest way along the streets (Dijkstra on the grid of crossings).
   */
  waypoint(c, goal, now) {
    if (c.wp && now - c.wpAt < 300) return c.wp;
    c.wpAt = now;
    if (this.clearPath(c.x, c.y, goal.x, goal.y)) return (c.wp = goal);
    const n = (COLS + 1) * (ROWS + 1);
    const at = (k) => ({ x: streetX(k % (COLS + 1)) + ROAD / 2, y: streetY(Math.floor(k / (COLS + 1))) + ROAD / 2 });
    const dist = new Array(n).fill(Infinity);
    const prev = new Array(n).fill(-1);
    const done = new Array(n).fill(false);
    // Start: the crossings the car can drive straight to.
    for (let k = 0; k < n; k++) {
      const q = at(k);
      if (this.clearPath(c.x, c.y, q.x, q.y)) dist[k] = Math.hypot(q.x - c.x, q.y - c.y);
    }
    let best = -1;
    let bestCost = Infinity;
    for (;;) {
      let k = -1;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (k < 0 || dist[i] < dist[k])) k = i;
      if (k < 0 || dist[k] >= bestCost) break;
      done[k] = true;
      const q = at(k);
      const toGoal = Math.hypot(goal.x - q.x, goal.y - q.y);
      if (dist[k] + toGoal < bestCost && this.clearPath(q.x, q.y, goal.x, goal.y)) {
        bestCost = dist[k] + toGoal;
        best = k;
      }
      // Along the streets to the next crossings.
      const i = k % (COLS + 1);
      const j = Math.floor(k / (COLS + 1));
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (i + di < 0 || i + di > COLS || j + dj < 0 || j + dj > ROWS) continue;
        const m = (j + dj) * (COLS + 1) + i + di;
        const len = dist[k] + (di ? BLOCK_W + ROAD : BLOCK_H + ROAD);
        if (len < dist[m]) {
          dist[m] = len;
          prev[m] = k;
        }
      }
    }
    if (best < 0) return (c.wp = goal);
    const path = [];
    for (let k = best; k >= 0; k = prev[k]) path.unshift(at(k));
    // Already at the first crossing: on to the next one (or the goal).
    const first = path[0];
    if (Math.hypot(first.x - c.x, first.y - c.y) < 60) return (c.wp = path[1] || goal);
    return (c.wp = first);
  }

  /**
   * Where a police car goes without seeing its target: to the last known position, then from street crossing to
   * street crossing around it, until someone sees the target again.
   */
  searchGoal(c, t, now) {
    const known = { x: t.seenX, y: t.seenY };
    if (c.reached !== t.seenAt) {
      if (Math.hypot(known.x - c.x, known.y - c.y) > 120) return known;
      c.reached = t.seenAt; // nobody there any more: search around
      c.search = null;
    }
    if (!c.search || now > c.search.until || Math.hypot(c.search.x - c.x, c.search.y - c.y) < 100) {
      const crossings = [];
      for (let i = 0; i <= COLS; i++)
        for (let j = 0; j <= ROWS; j++) {
          const x = streetX(i) + ROAD / 2;
          const y = streetY(j) + ROAD / 2;
          const d = Math.hypot(x - known.x, y - known.y);
          if (d < ARENA.searchRadius && Math.hypot(x - c.x, y - c.y) > 150) crossings.push({ x, y });
        }
      c.search = { ...(crossings.length ? pick(crossings) : known), until: now + 8000 };
    }
    return c.search;
  }

  /** The police driver: chase, get round the buildings, back up when stuck, stop by a target on foot, ram a car. */
  driveCop(c, dt, now, bodies) {
    const t = c.target && this.players.get(c.target);
    if (!t && c.crewOut) {
      this.drive(c, { u: false, d: c.v > 5, l: false, r: false }, dt, now, bodies); // waits for its officer
      return;
    }
    if (!t) {
      // Nobody to chase: drive on, and leave once out of everybody's sight.
      c.idleSince ||= now;
      const seen = [...this.players.values()].some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 900);
      if (now - c.idleSince > 20_000 || !seen) this.cops = this.cops.filter((o) => o !== c);
      else this.drive(c, { u: true, d: false, l: false, r: false }, dt, now, bodies);
      return;
    }
    c.idleSince = 0;
    const dist = Math.hypot(t.x - c.x, t.y - c.y);
    if (c.crewOut) {
      // The officer is out: the car waits, parked.
      this.drive(c, { u: false, d: c.v > 5, l: false, r: false }, dt, now, bodies);
      return;
    }
    // Chase what it sees; otherwise drive to where the target was last seen, and search around.
    const sees = this.sees(c.x, c.y, t, ARENA.copSight);
    if (sees && !t.veh && dist < 220 && Math.abs(c.v) < 70 && !isWater(t.x, t.y)) return this.officerOut(c, t, now);
    const wp = this.waypoint(c, sees ? t : this.searchGoal(c, t, now), now);
    let diff = Math.atan2(wp.y - c.y, wp.x - c.x) - c.a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const inp = { u: false, d: false, l: diff < -0.08, r: diff > 0.08 };
    if (now < c.reverseUntil) Object.assign(inp, { d: true, l: c.turn > 0, r: c.turn < 0 });
    else if (sees && !t.veh && dist < 160) inp.d = c.v > 40; // pull up next to the person on foot
    else if (Math.abs(diff) > 1.7) Object.assign(inp, { d: true, l: diff > 0, r: diff < 0 }); // target behind: back up while turning
    else inp.u = sees || c.v < ARENA.carMaxSpeed * 0.5; // searching: not too fast, to look around
    // Never drive into the sea: brake before the water.
    if (inp.u && isWater(c.x + Math.cos(c.a) * 90, c.y + Math.sin(c.a) * 90)) Object.assign(inp, { u: false, d: c.v > 0 });
    c.stuck = (inp.u || inp.d) && Math.abs(c.v) < 25 ? c.stuck + dt : 0;
    if (c.stuck > 0.8 && now >= c.reverseUntil) {
      c.reverseUntil = now + 900;
      c.turn = Math.random() < 0.5 ? 1 : -1;
      c.stuck = 0;
    }
    this.drive(c, inp, dt, now, bodies);
    if (!this.cops.includes(c)) return; // sank
    // Arrest of a driver: rammed until the car no longer moves. People on foot are arrested by the officer.
    const close = sees && t.veh && dist < VEHICLES[t.veh.model].L + 80 && Math.abs(t.v) < 50;
    c.hold = close ? c.hold + dt : Math.max(0, c.hold - dt);
    if (c.hold > 1.5) this.arrest(t, now);
  }

  /** Caught by the police: out like a knock-out, one point less, stars cleared. A car is left where it stopped. */
  arrest(p, now) {
    if (!p.alive) return;
    if (p.veh) {
      this.parked.push({ ...p.veh, x: p.x, y: p.y, a: p.a, expires: now + ARENA.leftCarMs, home: false, at: now });
      p.veh = null;
      p.car = false;
    }
    Object.assign(p, { alive: false, respawnAt: now + ARENA.respawnMs, deaths: p.deaths + 1, kos: Math.max(0, p.kos - 1), wanted: 0 });
    this.feed.push({ k: null, v: p.id, how: 'arrest', at: now });
    if (this.feed.length > 6) this.feed.shift();
    this.fx.push({ x: Math.round(p.x), y: Math.round(p.y), kind: 'arrest', at: now });
    for (const c of this.cops) {
      if (c.target === p.id) c.target = null;
      c.hold = 0;
    }
    for (const o of this.officers) o.hold = 0;
  }

  // ---------- police officers on foot ----------

  /** The officer gets out on the driver's side and goes after the target. */
  officerOut(c, t, now) {
    const side = c.a - Math.PI / 2;
    const o = { id: `off${c.veh.id}`, car: c, x: c.x + Math.cos(side) * 40, y: c.y + Math.sin(side) * 40, a: Math.atan2(t.y - c.y, t.x - c.x), hp: ARENA.officerHp, alive: true, hold: 0, nextShot: now + 600, lastShot: 0, moving: false, since: now };
    if (this.footBlocked(o.x, o.y, PLAYER_R, this.bodies().filter((b) => b.ref !== c.veh))) Object.assign(o, { x: c.x - Math.cos(side) * 40, y: c.y - Math.sin(side) * 40 });
    c.crewOut = o;
    c.v = 0;
    this.officers.push(o);
  }

  /** An officer knocked out (shot, blown up, run over): an offence for whoever did it. */
  officerDown(o, by, now) {
    if (!o.alive) return;
    o.alive = false;
    this.offence(by, now);
    if (o.car) o.car.crewOut = null; // the car goes on without its officer
    this.fx.push({ x: Math.round(o.x), y: Math.round(o.y), kind: 'ko', at: now });
  }

  /**
   * Officers: walk to the target and arrest them when close; shoot when the target runs away; go back to the car
   * when the target is gone, drives away or is too far.
   */
  updateOfficers(dt, now, bodies) {
    for (const o of this.officers) {
      if (!o.alive) continue;
      const c = o.car && this.cops.includes(o.car) ? o.car : null;
      const t = c?.target ? this.players.get(c.target) : null;
      const wanted = t && t.alive && t.wanted && !t.veh && !isWater(t.x, t.y);
      // Chase whom the officer sees; out of sight, look where the target was last seen, then back to the car.
      const chasing = wanted && this.sees(o.x, o.y, t, ARENA.officerSight);
      const known = wanted && !chasing && o.lost !== t.seenAt && now - t.seenAt < 5000 ? { x: t.seenX, y: t.seenY } : null;
      if (known && Math.hypot(known.x - o.x, known.y - o.y) < 30) o.lost = t.seenAt;
      const goal = chasing ? t : known && o.lost !== t.seenAt ? known : c;
      if (!goal) {
        // No car any more: stay a while, then leave.
        if (now - o.since > 20_000) o.alive = false;
        o.moving = false;
        continue;
      }
      const d = Math.hypot(goal.x - o.x, goal.y - o.y);
      if (goal === c && d < 50) {
        // Back in the car, which resumes the chase (or leaves).
        o.alive = false;
        c.crewOut = null;
        continue;
      }
      o.since = now;
      o.a = Math.atan2(goal.y - o.y, goal.x - o.x);
      o.moving = !(chasing && d < 36);
      if (o.moving) {
        const step = ARENA.footSpeed * ARENA.officerSpeed * dt;
        const others = bodies.filter((b) => !c || b.ref !== c.veh);
        // Straight on, else sideways along the obstacle.
        for (const da of [0, 0.7, -0.7, 1.4, -1.4]) {
          const nx = o.x + Math.cos(o.a + da) * step;
          const ny = o.y + Math.sin(o.a + da) * step;
          if (!this.footBlocked(nx, ny, PLAYER_R, others)) {
            o.x = nx;
            o.y = ny;
            break;
          }
        }
      }
      if (!chasing) continue;
      // Arrest when right next to the target for 1.5 s: time enough to turn round and run.
      o.hold = d < 48 ? o.hold + dt : Math.max(0, o.hold - dt);
      if (o.hold > 1.5) {
        this.arrest(t, now);
        continue;
      }
      // The target runs: warning over, the officer shoots (not too accurate).
      if (d > 140 && d < ARENA.officerRange && now >= o.nextShot && this.clearPath(o.x, o.y, t.x, t.y)) {
        o.nextShot = now + ARENA.officerShotMs;
        o.lastShot = now;
        const a = o.a + (Math.random() - 0.5) * 0.16;
        const w = WEAPONS.pistol;
        this.bullets.push({ x: o.x + Math.cos(o.a) * (PLAYER_R + 6), y: o.y + Math.sin(o.a) * (PLAYER_R + 6), vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed, life: w.life, owner: o.id, k: 'pistol', police: true });
      }
    }
    this.officers = this.officers.filter((o) => o.alive);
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

    this.updateLoose(dt, now, this.bodies());
    this.updateCity(dt, now);
    this.updatePolice(dt, now, this.bodies());
    this.updateOfficers(dt, now, this.bodies());
    this.updateBullets(dt, now);

    // Burning vehicles explode, wrecks and abandoned cars go away, parked cars come back.
    for (const b of this.bodies()) if (b.kind !== 'wreck' && b.ref.explodeAt && now >= b.ref.explodeAt) this.blowUp(b.ref, now);
    this.wrecks = this.wrecks.filter((w) => now < w.until);
    this.parked = this.parked.filter((v) => !v.expires || v.explodeAt || now < v.expires);
    const due = this.parkedRespawns.filter((r) => now >= r.at);
    if (due.length) {
      this.parkedRespawns = this.parkedRespawns.filter((r) => now < r.at);
      const boats = due.filter((r) => r.water).length;
      if (due.length - boats) this.spawnParked(due.length - boats, now);
      if (boats) this.spawnParked(boats, now, true);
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
      const steps = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy) * dt) / BULLET_STEP));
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
        for (const o of this.officers) {
          if (b.police || !o.alive || Math.hypot(o.x - b.x, o.y - b.y) > PLAYER_R + 4) continue;
          if (b.k === 'rocket') gone = true;
          else if ((o.hp -= WEAPONS[b.k].dmg) <= 0) this.officerDown(o, shooter, now);
          else this.offence(shooter, now);
          gone = true;
          break;
        }
        if (gone) break;
        for (const body of bodies) {
          if (body.driver?.id === b.owner || !inBody(b.x, b.y, body.x, body.y, body.a, body.L, body.W, 3)) continue;
          if (b.police && isPolice(body)) continue; // the police does not shoot its own cars
          if (b.k !== 'rocket' && body.kind !== 'wreck') {
            this.hitVehicle(body.ref, ARENA.bulletCarDmg, shooter, now);
            if (isPolice(body)) this.offence(shooter, now);
            if (body.kind === 'traffic') body.ref.cooldown = now + 1200;
          }
          gone = true;
          break;
        }
        if (gone) break;
        for (const p of this.players.values()) {
          if (p.id === b.owner || !p.alive || p.veh) continue;
          if (Math.hypot(p.x - b.x, p.y - b.y) < PLAYER_R + 4) {
            if (b.k !== 'rocket') this.damage(p, WEAPONS[b.k].dmg, shooter, b.police ? 'police' : b.k, now);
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
        wn: p.wanted,
        ws: p.wanted && now - p.seenAt < 1000 ? 1 : 0, // the police sees the player right now
      })),
      bullets: this.bullets.map((b) => [Math.round(b.x), Math.round(b.y), b.k === 'rocket' ? 1 : 0, b.owner]),
      pickups: this.pickups.map((k) => [k.id, k.x, k.y, k.k]),
      cars: [
        ...this.cars.filter((c) => c.alive).map((c) => {
          const { x, y, a } = this.carXY(c);
          return veh(c, x, y, a);
        }),
        ...this.cops.map((c) => veh(c.veh, c.x, c.y, c.a)),
      ],
      parked: this.parked.map((v) => veh(v, v.x, v.y, v.a)),
      wrecks: this.wrecks.map((w) => [w.id, Math.round(w.x), Math.round(w.y), round2(w.a), w.model, w.color, w.at]),
      props: [...this.broken].map(([id, s]) => [id, s.at, round2(s.a)]),
      peds: this.peds.filter((pd) => pd.alive).map((pd) => [pd.id, Math.round(pd.x), Math.round(pd.y), round2(pd.a), pd.look, now < pd.panicUntil ? 1 : 0]),
      officers: this.officers.map((o) => [o.id, Math.round(o.x), Math.round(o.y), round2(o.a), o.moving ? 1 : 0, now - o.lastShot < 120 ? 1 : 0]),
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
