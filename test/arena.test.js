import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Arena } from '../server/arena.js';
import { MAP, ARENA, VEHICLES, PICKUPS, CITY, PIERS, LOOP, BOARDWALK, isWater, isLand, blocksBoat, lineOfSight } from '../shared/arena-map.js';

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
  const cars = arena.parked.filter((v) => !VEHICLES[v.model].water);
  assert.equal(cars.length, ARENA.parkedCars);
  assert.ok(cars.every((v) => VEHICLES[v.model].parked));
  assert.equal(arena.parked.filter((v) => v.model === 'jetski').length, ARENA.jetskis);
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
  assert.equal(driver.veh.hp, VEHICLES.van.hp - ARENA.bulletCarDmg);
});

test('a fast car knocks a hydrant down and goes on; a slow one stops', () => {
  const arena = emptyArena();
  const hydrant = MAP.props.find((p) => p.kind === 'hydrant');
  const p = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y);
  p.v = 100;
  assert.equal(arena.crash(p, { kind: 'prop', prop: hydrant }, later()), false);
  assert.equal(arena.broken.has(hydrant.id), false);
  p.v = 300;
  assert.equal(arena.crash(p, { kind: 'prop', prop: hydrant }, later()), true);
  assert.ok(arena.broken.has(hydrant.id));
  assert.equal(p.veh.hp, VEHICLES.sedan.hp, 'no damage for a small prop');
});

test('lamps never block: people walk through, a slow car too, a fast car knocks them down', () => {
  const arena = emptyArena();
  const lamp = MAP.props.find((p) => p.kind === 'lamp');
  assert.equal(arena.footBlocked(lamp.x, lamp.y, 18, []), false);
  const p = inCar(arena, 'driver', 'sedan', lamp.x, lamp.y);
  assert.equal(arena.carContact(p, lamp.x, lamp.y, 0, [])?.prop, undefined);
  p.v = 60;
  arena.drive(p, { u: false, d: false, l: false, r: false }, 0.033, later(), []);
  assert.equal(arena.broken.has(lamp.id), false, 'still standing after a slow car');
  p.v = 300;
  arena.drive(p, { u: true, d: false, l: false, r: false }, 0.033, later(), []);
  assert.ok(arena.broken.has(lamp.id));
  assert.equal(p.veh.hp, VEHICLES.sedan.hp);
});

test('a big prop holds and costs the car hit points at speed', () => {
  const arena = emptyArena();
  const dumpster = MAP.props.find((p) => p.kind === 'dumpster');
  const p = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y);
  p.v = 320;
  assert.equal(arena.crash(p, { kind: 'prop', prop: dumpster }, later()), false);
  assert.equal(arena.broken.has(dumpster.id), false);
  assert.equal(p.veh.hp, VEHICLES.sedan.hp - 2);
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
  assert.equal(fast.veh.hp, VEHICLES.sport.hp - 3);
  assert.equal(slow.veh.hp, VEHICLES.sedan.hp - 3);
  assert.equal(slow.veh.by, fast);
});

// The widest building, with every small prop of the curb knocked down so only the wall is in the way.
function againstWall(arena) {
  for (const pr of MAP.props) if (pr.kind !== 'shelter') arena.broken.set(pr.id, { at: 0, a: 0 });
  return [...MAP.buildings].sort((a, b) => b.w - a.w)[0];
}
const DRIVE = { u: true, d: false, l: false, r: false };

test('a car that scrapes along a wall slides along it, straightens up, without damage', () => {
  const arena = emptyArena();
  const b = againstWall(arena);
  const p = inCar(arena, 'driver', 'sedan', b.x + 40, b.y - VEHICLES.sedan.W - 15, 0.3);
  p.v = 400;
  for (let i = 0; i < 15; i++) arena.drive(p, DRIVE, 0.033, later(), []);
  assert.ok(p.x - b.x > 150, `went on along the wall (${Math.round(p.x - b.x)} px)`);
  assert.ok(p.v > 200, `kept its speed (${Math.round(p.v)})`);
  assert.ok(p.a < 0.15, 'turned along the wall');
  assert.equal(p.veh.hp, VEHICLES.sedan.hp);
  assert.ok(p.y + VEHICLES.sedan.W <= b.y + 1, 'never inside the building');
});

test('a hard head-on hit on a wall costs hit points and bounces the car back', () => {
  const arena = emptyArena();
  const b = againstWall(arena);
  const p = inCar(arena, 'driver', 'sedan', b.x + b.w / 2, b.y - VEHICLES.sedan.L - 10, Math.PI / 2);
  p.v = 480;
  for (let i = 0; i < 4; i++) arena.drive(p, DRIVE, 0.033, later(), []);
  assert.ok(p.veh.hp < VEHICLES.sedan.hp);
  assert.ok(p.v < 0, 'bounced back');
});

test('a car pushes a parked car out of its way; both take the crash', () => {
  const arena = emptyArena();
  const p = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x - 150, ROAD_SPOT.y, 0);
  arena.parked.push({ ...arena.newVehicle('compact'), x: ROAD_SPOT.x, y: ROAD_SPOT.y, a: 0, expires: 0, home: false, at: 0 });
  const parked = arena.parked[0];
  p.v = 450;
  for (let i = 0; i < 20; i++) {
    const now = later();
    arena.drive(p, DRIVE, 0.033, now, arena.bodies());
    arena.updateLoose(0.033, now, arena.bodies());
  }
  assert.ok(parked.x - ROAD_SPOT.x > 80, `pushed ${Math.round(parked.x - ROAD_SPOT.x)} px`);
  assert.ok(p.v > 0, 'the car goes on');
  assert.ok(p.veh.hp < VEHICLES.sedan.hp && parked.hp < VEHICLES.compact.hp);
});

test('a car rammed from behind is pushed forward', () => {
  const arena = emptyArena();
  const front = inCar(arena, 'front', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y, 0);
  const back = inCar(arena, 'back', 'van', ROAD_SPOT.x - 125, ROAD_SPOT.y, 0);
  back.v = 400;
  for (let i = 0; i < 4; i++) arena.drive(back, DRIVE, 0.033, later(), arena.bodies());
  assert.ok(front.v > 150, `front car speed ${Math.round(front.v)}`);
});

test('a bullet does not go through a person when the server lags', () => {
  const arena = emptyArena();
  const walker = onFoot(arena, 'walker', ROAD_SPOT.x + 60, ROAD_SPOT.y);
  arena.bullets.push({ x: ROAD_SPOT.x, y: ROAD_SPOT.y, vx: 950, vy: 0, life: 1, owner: 'nobody', k: 'pistol' });
  arena.updateBullets(0.1, later());
  assert.equal(walker.hp, ARENA.maxHp - 1);
});

test('someone pushed inside a car can walk out of it', () => {
  const arena = emptyArena();
  arena.parked.push({ ...arena.newVehicle('sedan'), x: ROAD_SPOT.x, y: ROAD_SPOT.y, a: 0, expires: 0, home: false, at: 0 });
  const p = onFoot(arena, 'p', ROAD_SPOT.x + 10, ROAD_SPOT.y);
  for (let i = 0; i < 10; i++) arena.walk(p, { u: true, d: false, l: false, r: false, f: false }, 0.033, later(), arena.bodies());
  assert.ok(p.x - ROAD_SPOT.x > 50);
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

// ---------- island ----------
// A row across the west beach with no palm and no rock in the way.
const clearRow = () => {
  for (let y = 300; y < CITY.h - 300; y += 10)
    if (!MAP.palms.some((p) => Math.abs(p.y - y) < 70 && p.x < 0) && !MAP.rocks.some((r) => Math.abs(r.y - y) < r.r + 60 && r.x < 0)) return y;
  throw new Error('no clear row');
};
const SEA_SPOT = { x: 1420 + 140, y: CITY.h + 250 }; // in the harbour, next to the middle pier

test('the city is an island: the sea all around, the piers and the moorings in the harbour', () => {
  assert.ok(isLand(CITY.w / 2, CITY.h / 2));
  assert.ok(isWater(-500, CITY.h / 2) && isWater(CITY.w / 2, -500) && isWater(CITY.w + 500, 10) && isWater(10, CITY.h + 500));
  for (const pr of PIERS) assert.ok(isLand(pr.x + pr.w / 2, pr.y + pr.h - 5), 'walk to the end of a pier');
  assert.ok(MAP.moorings.every((m) => isWater(m.x, m.y)));
  assert.ok(MAP.palms.every((p) => isLand(p.x, p.y)) && MAP.rocks.every((r) => isWater(r.x, r.y)));
});

test('traffic stays in the city: at the ring road the cars turn instead of leaving', () => {
  const arena = emptyArena();
  for (let i = 0; i < 30; i++) arena.cars.push(arena.newCar());
  const now = later();
  for (let i = 0; i < 1500; i++) arena.updateTraffic(0.05, now, []);
  for (const c of arena.cars) {
    const { x, y } = arena.carXY(c);
    assert.ok(x > 0 && x < CITY.w && y > 0 && y < CITY.h, `car at ${Math.round(x)},${Math.round(y)}`);
  }
});

test('walkers stroll on the boardwalk, which stays on land, away from the palms', () => {
  for (let s = 0; s < LOOP.length; s += 9) {
    const q = LOOP.at(s);
    for (const d of [-BOARDWALK.half, 0, BOARDWALK.half]) assert.ok(isLand(q.x - Math.sin(q.a) * d, q.y + Math.cos(q.a) * d), `boardwalk at ${s}`);
  }
  for (const p of MAP.palms) for (let s = 0; s < LOOP.length; s += 20) {
    const q = LOOP.at(s);
    assert.ok(Math.hypot(q.x - p.x, q.y - p.y) > BOARDWALK.half + 20, `palm ${Math.round(p.x)},${Math.round(p.y)} on the boardwalk`);
  }
  const arena = emptyArena();
  const w = arena.newPed(true);
  arena.peds.push(w);
  const s0 = w.s;
  arena.updatePeds(1, later());
  assert.ok(Math.abs(w.s - s0) > 20, 'walks');
  assert.ok(isLand(w.x, w.y) && !(w.x > 0 && w.y > 0 && w.x < CITY.w && w.y < CITY.h), 'outside the city, on land');
});

test('a car takes several crashes before it catches fire', () => {
  const arena = emptyArena();
  const p = inCar(arena, 'driver', 'sedan', ROAD_SPOT.x, ROAD_SPOT.y);
  const wall = { kind: 'static', circles: [] };
  let crashes = 0;
  for (let t = 0; !p.veh.explodeAt && crashes < 50; t += 1000) {
    p.v = 480; // a hard hit, faster than most crashes
    arena.crash(p, wall, later() + t);
    crashes += 1;
  }
  assert.ok(crashes >= 4, `on fire after ${crashes} hard crashes`);
});

test('a car driven into the sea sinks with its driver; whoever damaged it gets the credit', () => {
  const arena = emptyArena();
  const shooter = onFoot(arena, 'shooter', 1100, 85);
  const p = inCar(arena, 'driver', 'sedan', -60, clearRow(), Math.PI);
  arena.hitVehicle(p.veh, 1, shooter, later());
  p.v = 400;
  for (let i = 0; i < 40 && p.alive; i++) arena.drive(p, { u: true, d: false, l: false, r: false }, 0.05, later(), []);
  assert.equal(p.alive, false);
  assert.equal(arena.feed.at(-1).how, 'water');
  assert.equal(shooter.kos, 1);
  assert.equal(arena.wrecks.length, 0, 'no wreck in the water');
});

test('a jet ski runs aground on the sand: it slides further when faster, without damage, then crawls', () => {
  const slide = (speed) => {
    const arena = emptyArena();
    const y = clearRow();
    const p = inCar(arena, 'rider', 'jetski', -700, y, 0); // far out at sea, heading to the west beach
    let x = p.x;
    while (isWater(x, y)) x += 4;
    p.x = x - 40; // just before the water line
    p.v = speed;
    const shore = x;
    for (let i = 0; i < 40; i++) arena.drive(p, { u: false, d: false, l: false, r: false }, 0.05, later(), []);
    assert.ok(p.alive && p.veh, 'still riding');
    assert.equal(p.veh.hp, VEHICLES.jetski.hp, 'no damage');
    assert.ok(!blocksBoat(p.x, p.y), 'stops before the coast road');
    return p.x - shore;
  };
  const slow = slide(250);
  const fast = slide(600);
  assert.ok(fast > slow + 50, `fast ${Math.round(fast)} vs slow ${Math.round(slow)}`);
  // On the sand it only crawls: back to the water at sand speed.
  const arena = emptyArena();
  const row = clearRow();
  let sx = -200;
  while (blocksBoat(sx, row) || isWater(sx, row)) sx -= 5; // on the sand, past the coast road
  const p = inCar(arena, 'rider', 'jetski', sx, row, Math.PI);
  for (let i = 0; i < 10; i++) arena.drive(p, { u: true, d: false, l: false, r: false }, 0.05, later(), []);
  assert.ok(Math.abs(p.v) <= ARENA.sandSpeed + 1);
});

test('swimming: slow, and no shooting', () => {
  const arena = emptyArena();
  const p = onFoot(arena, 'swimmer', SEA_SPOT.x, SEA_SPOT.y + 200);
  const x0 = p.x;
  arena.walk(p, { u: true, d: false, l: false, r: false, f: true }, 0.1, later(), []);
  assert.ok(Math.abs(p.x - x0 - ARENA.footSpeed * ARENA.swimSpeed * 0.1) < 0.01);
  assert.equal(arena.bullets.length, 0);
});

test('a moored jet ski taken comes back at the harbour', () => {
  const arena = emptyArena();
  const now = later();
  const m = MAP.moorings[0];
  arena.parked.push({ ...arena.newVehicle('jetski'), x: m.x, y: m.y, a: m.a, expires: 0, home: true, at: now });
  const p = onFoot(arena, 'p', m.x + 32, m.y);
  arena.enterVehicle(p, now, arena.bodies());
  assert.equal(p.veh?.model, 'jetski');
  assert.deepEqual(arena.parkedRespawns, [{ at: now + ARENA.wreckMs, water: true }]);
});

// ---------- police ----------
test('offences give stars: a passer-by knocked out, a car stolen from the traffic, the police attacked', () => {
  const arena = emptyArena();
  const now = later();
  const p = onFoot(arena, 'p', ROAD_SPOT.x, ROAD_SPOT.y + 55);
  const ped = arena.newPed();
  arena.peds.push(ped);
  arena.pedDown(ped, p, now);
  assert.equal(p.wanted, 1);
  const car = arena.newCar();
  Object.assign(car, { vertical: false, dir: 1, lane: ROAD_SPOT.y, laneTarget: ROAD_SPOT.y, along: ROAD_SPOT.x });
  arena.cars.push(car);
  arena.enterVehicle(p, now, arena.bodies());
  assert.equal(p.wanted, 2);
  const police = arena.newCar();
  Object.assign(police, { model: 'police', vertical: false, dir: 1, lane: ROAD_SPOT.y, laneTarget: ROAD_SPOT.y, along: ROAD_SPOT.x + 400 });
  arena.cars.push(police);
  arena.bullets.push({ x: ROAD_SPOT.x + 300, y: ROAD_SPOT.y, vx: 1000, vy: 0, life: 1, owner: 'p', k: 'pistol' });
  for (let i = 0; i < 6; i++) arena.updateBullets(0.033, now);
  assert.equal(p.wanted, 3);
  arena.offence(p, now);
  assert.equal(p.wanted, ARENA.maxWanted, 'no more than the maximum');
});

test('the police chases a wanted player on foot and arrests them: knocked out, one point less, stars cleared', () => {
  const arena = emptyArena();
  let now = later();
  const p = onFoot(arena, 'p', 1345, 615); // a street crossing
  Object.assign(p, { kos: 2, wanted: 1, wantedAt: now });
  arena.spotted(p, now); // the place of the offence is known
  let arrested = false;
  for (let i = 0; i < 1200 && !arrested; i++) {
    now += 50;
    arena.updatePolice(0.05, now, arena.bodies());
    arena.updateOfficers(0.05, now, arena.bodies());
    arrested = !p.alive;
  }
  assert.ok(arrested, `cop at ${arena.cops.map((c) => `${Math.round(c.x)},${Math.round(c.y)}`)}`);
  assert.ok(arena.cops[0].crewOut || arena.officers.length, 'arrested by an officer out of the car');
  assert.equal(p.kos, 1);
  assert.equal(p.deaths, 1);
  assert.equal(p.wanted, 0);
  assert.equal(arena.feed.at(-1).how, 'arrest');
});

test('stars fade when nobody in uniform sees the player', () => {
  const arena = emptyArena();
  const now = later();
  const p = onFoot(arena, 'p', ROAD_SPOT.x, ROAD_SPOT.y);
  Object.assign(p, { wanted: 2, wantedAt: now });
  arena.lastCopAt = now + 1e9; // no police car can come
  arena.updatePolice(0.05, now + ARENA.wantedDecayMs + 10, []);
  assert.equal(p.wanted, 1);
});

test('line of sight: buildings hide, open streets do not', () => {
  const b = MAP.buildings[0];
  assert.equal(lineOfSight(b.x - 50, b.y + b.h / 2, b.x + b.w + 50, b.y + b.h / 2), false, 'through a building');
  assert.equal(lineOfSight(b.x - 50, b.y - 30, b.x + b.w + 50, b.y - 30), true, 'along the street');
});

// A wanted player reported at a street crossing, then gone somewhere the police cannot see.
function hiding() {
  const arena = emptyArena();
  const now = later();
  const p = onFoot(arena, 'p', 1345, 615);
  Object.assign(p, { wanted: 1, wantedAt: now });
  arena.spotted(p, now);
  Object.assign(p, { x: -780, y: -780 }); // far out at sea, out of sight from every street
  return { arena, p, now };
}

test('no radar: out of sight, the police goes to where the player was last seen, then searches around', () => {
  const { arena, p, now } = hiding();
  let t = now;
  let closest = Infinity;
  for (let i = 0; i < 400; i++) {
    t += 50;
    arena.updatePolice(0.05, t, arena.bodies());
    const c = arena.cops[0];
    if (c) closest = Math.min(closest, Math.hypot(c.x - 1345, c.y - 615));
    assert.ok(!c || !arena.sees(c.x, c.y, p, ARENA.copSight), 'the test needs the player out of sight');
  }
  assert.ok(closest < 150, `went to the last known position (closest ${Math.round(closest)} px)`);
  assert.deepEqual([p.seenX, p.seenY], [1345, 615], 'still does not know where the player is');
  assert.ok(Math.hypot(arena.cops[0].x - 1345, arena.cops[0].y - 615) < ARENA.searchRadius + 200, 'searches around it');
});

test('seen by a police car: the police knows where the player is, and the stars stay', () => {
  const { arena, p, now } = hiding();
  Object.assign(p, { x: 85, y: 85 }); // in a corner of the ring road, in front of a police car
  const c = { veh: arena.newVehicle('police'), x: 85, y: 500, a: -Math.PI / 2, v: 0, cop: true, id: 'copX', target: p.id, stuck: 0, reverseUntil: 0, turn: 1, hold: 0, idleSince: 0, wp: null, wpAt: 0, reached: -1, search: null };
  arena.cops.push(c);
  arena.updatePolice(0.05, now + ARENA.wantedDecayMs + 10, arena.bodies());
  assert.deepEqual([p.seenX, p.seenY], [85, 85]);
  assert.equal(p.wanted, 1);
  assert.equal(arena.snapshot(now + ARENA.wantedDecayMs + 10).players[0].ws, 1);
});

test('a star fades after a while unseen, even with a police car nearby behind a building', () => {
  const { arena, p, now } = hiding();
  arena.lastCopAt = now + 1e9; // no police car can come
  const b = MAP.buildings[0];
  Object.assign(p, { x: b.x - 40, y: b.y + b.h / 2 });
  arena.cops.push({ veh: arena.newVehicle('police'), x: b.x + b.w + 40, y: b.y + b.h / 2, a: 0, v: 0, cop: true, id: 'copY', target: p.id, crewOut: { x: 0, y: 0 }, stuck: 0, reverseUntil: 0, turn: 1, hold: 0, idleSince: 0, wp: null, wpAt: 0, reached: -1, search: null });
  arena.updatePolice(0.05, now + ARENA.wantedDecayMs + 10, arena.bodies());
  assert.equal(p.wanted, 0);
});

test('the officer shoots a wanted player who runs away, then goes back to the car', () => {
  const arena = emptyArena();
  let now = later();
  const p = onFoot(arena, 'p', 1345, 615);
  Object.assign(p, { wanted: 1, wantedAt: now, invUntil: 0 });
  arena.spotted(p, now);
  // Wait for the officer to be out, then run away along the street.
  for (let i = 0; i < 1200 && !arena.officers.length; i++) {
    now += 50;
    arena.updatePolice(0.05, now, arena.bodies());
    arena.updateOfficers(0.05, now, arena.bodies());
  }
  assert.equal(arena.officers.length, 1, 'an officer got out');
  const o = arena.officers[0];
  Object.assign(p, { x: o.x + 300, y: o.y }); // out of reach, in the open
  let police = 0;
  for (let i = 0; i < 60; i++) {
    now += 50;
    arena.updateOfficers(0.05, now, arena.bodies());
    police += arena.bullets.filter((b) => b.police).length;
    arena.updateBullets(0.05, now);
  }
  assert.ok(police > 0, 'shots fired');
  // Shot down by the police: a knock-out, with no point lost.
  const kos = p.kos;
  p.hp = 1;
  p.invUntil = 0;
  arena.damage(p, 1, undefined, 'police', now);
  assert.equal(p.alive, false);
  assert.equal(p.kos, kos);
  // The target is gone: the officer walks back and gets in.
  for (let i = 0; i < 400 && arena.officers.length; i++) {
    now += 50;
    arena.updatePolice(0.05, now, arena.bodies());
    arena.updateOfficers(0.05, now, arena.bodies());
  }
  assert.equal(arena.officers.length, 0, 'back in the car');
});

test('shooting an officer is an offence; two bullets knock them out', () => {
  const arena = emptyArena();
  const now = later();
  const p = onFoot(arena, 'p', ROAD_SPOT.x, ROAD_SPOT.y);
  const o = { id: 'off1', car: null, x: ROAD_SPOT.x + 200, y: ROAD_SPOT.y, a: 0, hp: ARENA.officerHp, alive: true, hold: 0, nextShot: now + 1e9, lastShot: 0, moving: false, since: now };
  arena.officers.push(o);
  for (let k = 0; k < 2; k++) {
    arena.bullets.push({ x: ROAD_SPOT.x + 30, y: ROAD_SPOT.y, vx: 1000, vy: 0, life: 1, owner: 'p', k: 'pistol' });
    for (let i = 0; i < 10; i++) arena.updateBullets(0.033, now);
  }
  assert.equal(o.alive, false);
  assert.equal(p.wanted, 2);
});

test('mouse: the player faces the pointer; up walks toward it, down walks back, left / right step aside', () => {
  const arena = emptyArena();
  const p = onFoot(arena, 'p', ROAD_SPOT.x, ROAD_SPOT.y);
  const step = (inp) => arena.walk(p, { u: false, d: false, l: false, r: false, f: false, ...inp }, 0.1, later(), []);
  const v = ARENA.footSpeed * 0.1;
  const moved = (fn) => {
    const [x0, y0] = [p.x, p.y];
    fn();
    return [Math.round(p.x - x0), Math.round(p.y - y0)];
  };
  assert.deepEqual(moved(() => step({ ma: Math.PI, u: true })), [-Math.round(v), 0], 'looks left, up: walks left');
  assert.equal(p.a, Math.PI);
  assert.deepEqual(moved(() => step({ ma: Math.PI / 2, u: true })), [0, Math.round(v)], 'looks down, up: walks down');
  assert.deepEqual(moved(() => step({ ma: Math.PI / 2, d: true })), [0, -Math.round(v * 0.75)], 'looks down, down: backs up, slower');
  assert.deepEqual(moved(() => step({ ma: 0, r: true })), [0, Math.round(v)], 'looks right, right: steps to its right (down)');
  step({ ma: 0, f: true });
  assert.equal(arena.bullets.length, 1, 'shoots toward the pointer');
  assert.ok(arena.bullets[0].vx > 0 && Math.abs(arena.bullets[0].vy) < arena.bullets[0].vx);
});
