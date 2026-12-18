import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Arena } from '../server/arena.js';
import { MAP, ARENA, VEHICLES, PICKUPS } from '../shared/arena-map.js';

// An arena with nobody else around: no traffic, no pedestrians, no parked cars, no pickups.
function emptyArena() {
  const arena = new Arena({ durationMs: 60_000, onSnapshot: () => {}, onEnd: () => {} });
  arena.dispose();
  arena.cars = [];
  arena.peds = [];
  arena.parked = [];
  arena.pickups = [];
  return arena;
}
const ROAD_SPOT = { x: 1100, y: 85 }; // middle of a horizontal street, away from props
const later = () => Date.now() + 5000; // past the spawn protection

function inCar(arena, id, model, x, y, a = 0) {
  const p = arena.addPlayer(id);
  Object.assign(p, { x, y, a, v: 0, invUntil: 0 });
  p.veh = arena.newVehicle(model);
  p.car = true;
  return p;
}
function onFoot(arena, id, x, y) {
  const p = arena.addPlayer(id);
  Object.assign(p, { x, y, a: 0, v: 0, invUntil: 0, veh: null, car: false });
  return p;
}

test('arena setup: parked cars on the curbs, no car bonus any more', () => {
  const arena = new Arena({ durationMs: 60_000, onSnapshot: () => {}, onEnd: () => {} });
  arena.dispose();
  assert.equal(arena.parked.length, ARENA.parkedCars);
  assert.ok(arena.parked.every((v) => VEHICLES[v.model].parked));
  assert.equal(PICKUPS.car, undefined);
  const snap = arena.snapshot();
  assert.equal(snap.cars[0].length, 9);
  assert.ok(Array.isArray(snap.wrecks) && Array.isArray(snap.props) && Array.isArray(snap.parked));
});

test('a car at 0 hit points catches fire, explodes 2 s later, knocks its driver out and credits the shooter', () => {
  const arena = emptyArena();
  const now = later();
  const driver = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y);
  const shooter = onFoot(arena, 'shooter', ROAD_SPOT.x + 600, ROAD_SPOT.y);
  arena.hitVehicle(driver.veh, VEHICLES.sedan.hp, shooter, now);
  assert.equal(driver.veh.explodeAt, now + ARENA.burnMs);
  assert.ok(driver.alive, 'still alive while it burns');
  arena.blowUp(driver.veh, now + ARENA.burnMs);
  assert.equal(driver.alive, false);
  assert.equal(shooter.kos, 1);
  assert.equal(arena.feed.at(-1).how, 'boom');
  assert.equal(arena.wrecks.length, 1);
  assert.ok(arena.footBlocked(arena.wrecks[0].x, arena.wrecks[0].y, 18, arena.bodies()), 'the wreck blocks the way');
});

test('a driver is protected: bullets damage the car, not the person inside', () => {
  const arena = emptyArena();
  const driver = inCar(arena, 'driver', 'van', ROAD_SPOT.x, ROAD_SPOT.y);
  arena.damage(driver, 3, null, 'pistol', later());
  assert.equal(driver.hp, ARENA.maxHp);
  arena.bullets.push({ x: ROAD_SPOT.x - 120, y: ROAD_SPOT.y, vx: 1000, vy: 0, life: 1, owner: 'nobody', k: 'pistol' });
  for (let i = 0; i < 6; i++) arena.updateBullets(0.033, later());
  assert.equal(driver.veh.hp, VEHICLES.van.hp - 1);
});

test('a fast car knocks a lamp down and goes on; a slow one stops', () => {
  const arena = emptyArena();
  const lamp = MAP.props.find((p) => p.kind === 'lamp');
  const p = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y);
  p.v = 100;
  assert.equal(arena.crash(p, { kind: 'prop', prop: lamp }, later()), false);
  assert.equal(arena.broken.has(lamp.id), false);
  p.v = 300;
  assert.equal(arena.crash(p, { kind: 'prop', prop: lamp }, later()), true);
  assert.ok(arena.broken.has(lamp.id));
  assert.equal(p.veh.hp, VEHICLES.sedan.hp, 'no damage for a small prop');
});

test('a big prop holds and costs the car a hit point at speed', () => {
  const arena = emptyArena();
  const dumpster = MAP.props.find((p) => p.kind === 'dumpster');
  const p = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y);
  p.v = 320;
  assert.equal(arena.crash(p, { kind: 'prop', prop: dumpster }, later()), false);
  assert.equal(arena.broken.has(dumpster.id), false);
  assert.equal(p.veh.hp, VEHICLES.sedan.hp - 1);
});

test('bullets: a crate breaks after 3 bullets, the first bullet breaks shelter glass and the shelter stays solid', () => {
  const arena = emptyArena();
  const shoot = (prop) => {
    arena.bullets.push({ x: prop.x - 30, y: prop.y, vx: 1000, vy: 0, life: 1, owner: 'nobody', k: 'pistol' });
    for (let i = 0; i < 4; i++) arena.updateBullets(0.016, later());
  };
  const crate = MAP.props.find((p) => p.kind === 'crate');
  shoot(crate);
  shoot(crate);
  assert.equal(arena.broken.has(crate.id), false);
  shoot(crate);
  assert.ok(arena.broken.has(crate.id));
  const shelter = MAP.props.find((p) => p.kind === 'shelter');
  shoot(shelter);
  assert.ok(arena.broken.has(shelter.id));
  assert.ok(arena.footBlocked(shelter.x, shelter.y, 10, []), 'a shelter without glass still blocks');
});

test('run over above the run-over speed, pushed aside below', () => {
  const arena = emptyArena();
  const driver = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y);
  const walker = onFoot(arena, 'walker', ROAD_SPOT.x + 50, ROAD_SPOT.y + 5);
  const circles = [[ROAD_SPOT.x + 40, ROAD_SPOT.y, 21]];
  arena.hitPeople(circles, ARENA.runOverSpeed - 60, driver, 'car', later());
  assert.ok(walker.alive);
  assert.ok(Math.hypot(walker.x - (ROAD_SPOT.x + 40), walker.y - ROAD_SPOT.y) >= 21 + 18, 'pushed out of the car');
  arena.hitPeople([[walker.x, walker.y, 21]], ARENA.runOverSpeed + 40, driver, 'car', later());
  assert.equal(walker.alive, false);
  assert.equal(driver.kos, 1);
});

test('crash between two cars: both lose hit points, the faster driver gets the credit', () => {
  const arena = emptyArena();
  const fast = inCar(arena, 'fast', 'sport', ROAD_SPOT.x, ROAD_SPOT.y, 0);
  const slow = inCar(arena, 'slow', 'sedan', ROAD_SPOT.x + 110, ROAD_SPOT.y, Math.PI);
  fast.v = 420;
  slow.v = 50;
  const body = arena.bodies().find((b) => b.driver === slow);
  arena.crash(fast, { kind: 'body', body }, later());
  assert.equal(fast.veh.hp, VEHICLES.sport.hp - 2);
  assert.equal(slow.veh.hp, VEHICLES.sedan.hp - 2);
  assert.equal(slow.veh.by, fast);
});

test('take a parked car with Enter, leave it, it stays parked for a while', () => {
  const arena = emptyArena();
  const now = later();
  arena.parked.push({ ...arena.newVehicle('pickup'), x: ROAD_SPOT.x, y: ROAD_SPOT.y, a: 0, expires: 0, home: true, at: now });
  const p = onFoot(arena, 'p', ROAD_SPOT.x, ROAD_SPOT.y + 55);
  arena.enterVehicle(p, now, arena.bodies());
  assert.equal(p.veh?.model, 'pickup');
  assert.equal(arena.parked.length, 0);
  assert.equal(arena.parkedRespawns.length, 1, 'a new parked car will appear elsewhere');
  arena.leaveVehicle(p, now, arena.bodies());
  assert.equal(p.veh, null);
  assert.equal(arena.parked.length, 1);
  assert.equal(arena.parked[0].expires, now + ARENA.leftCarMs);
});

test('an explosion sets nearby cars on fire (chain reaction) and breaks small props', () => {
  const arena = emptyArena();
  const now = later();
  arena.parked.push({ ...arena.newVehicle('sedan'), x: ROAD_SPOT.x + 60, y: ROAD_SPOT.y, a: 0, expires: 0, home: false, at: now });
  arena.explode(ROAD_SPOT.x, ROAD_SPOT.y, null, now);
  assert.ok(arena.parked[0].explodeAt > 0 && arena.parked[0].explodeAt <= now + 150);
  const lamp = MAP.props.find((p) => p.kind === 'lamp');
  arena.explode(lamp.x, lamp.y, null, now);
  assert.ok(arena.broken.has(lamp.id));
});

test('the simulation runs for a minute with players driving and shooting', () => {
  const arena = new Arena({ durationMs: 120_000, onSnapshot: () => {}, onEnd: () => {} });
  arena.dispose();
  for (const id of ['a', 'b', 'c', 'd']) arena.addPlayer(id);
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => t;
  try {
    for (let i = 0; i < 1800; i++) {
      t += 33;
      for (const p of arena.players.values()) p.input = { u: i % 7 !== 0, d: false, l: i % 50 < 10, r: i % 50 > 40, f: i % 3 === 0, a: i % 120 === 0 };
      arena.tick();
    }
  } finally {
    Date.now = realNow;
  }
  const snap = arena.snapshot();
  assert.ok(snap.cars.length > 0 && snap.peds.length > 0);
  for (const p of arena.players.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});
