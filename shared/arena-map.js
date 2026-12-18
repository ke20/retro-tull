// "Chaos en ville" mini-game: city map shared by the server (collisions) and the browser (drawing).
// Original top-down city: a grid of streets, blocks with buildings or parks. Deterministic (seeded).

export const ROAD = 170;
export const BLOCK_W = 460;
export const BLOCK_H = 360;
export const COLS = 5;
export const ROWS = 4;
export const WORLD = {
  w: ROAD + COLS * (BLOCK_W + ROAD),
  h: ROAD + ROWS * (BLOCK_H + ROAD),
};
export const PLAYER_R = 18;
export const CAR_R = 30;

function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

const ROOF_COLORS = ['#8a7f8e', '#9b8576', '#6f7d8c', '#a39a7c', '#7d6f88', '#8c8c80', '#94735f'];

/** Blocks, buildings (collide), parks and trees (trees collide), and spawn points on the streets. */
export function buildMap() {
  const rnd = seeded(1987);
  const blocks = [];
  const buildings = [];
  const parks = [];
  const trees = [];
  for (let c = 0; c < COLS; c++)
    for (let r = 0; r < ROWS; r++) {
      const x = ROAD + c * (BLOCK_W + ROAD);
      const y = ROAD + r * (BLOCK_H + ROAD);
      blocks.push({ x, y, w: BLOCK_W, h: BLOCK_H });
      const kind = rnd();
      const inset = 26; // sidewalk
      if (kind < 0.18) {
        parks.push({ x: x + inset, y: y + inset, w: BLOCK_W - inset * 2, h: BLOCK_H - inset * 2 });
        for (let k = 0; k < 6; k++) trees.push({ x: x + 70 + rnd() * (BLOCK_W - 140), y: y + 70 + rnd() * (BLOCK_H - 140), r: 22 + rnd() * 10 });
      } else if (kind < 0.55) {
        // Two buildings with an alley between them.
        const split = 0.4 + rnd() * 0.2;
        const w1 = (BLOCK_W - inset * 2 - 70) * split;
        buildings.push({ x: x + inset, y: y + inset, w: w1, h: BLOCK_H - inset * 2, color: ROOF_COLORS[Math.floor(rnd() * ROOF_COLORS.length)], seed: rnd() });
        buildings.push({ x: x + inset + w1 + 70, y: y + inset, w: BLOCK_W - inset * 2 - w1 - 70, h: BLOCK_H - inset * 2, color: ROOF_COLORS[Math.floor(rnd() * ROOF_COLORS.length)], seed: rnd() });
      } else {
        buildings.push({ x: x + inset, y: y + inset, w: BLOCK_W - inset * 2, h: BLOCK_H - inset * 2, color: ROOF_COLORS[Math.floor(rnd() * ROOF_COLORS.length)], seed: rnd() });
      }
    }
  // Spawn points: street crossings and mid-street points.
  const spawns = [];
  for (let c = 0; c <= COLS; c++)
    for (let r = 0; r <= ROWS; r++) {
      const x = ROAD / 2 + c * (BLOCK_W + ROAD);
      const y = ROAD / 2 + r * (BLOCK_H + ROAD);
      spawns.push({ x, y });
      if (c < COLS) spawns.push({ x: x + (BLOCK_W + ROAD) / 2, y });
      if (r < ROWS) spawns.push({ x, y: y + (BLOCK_H + ROAD) / 2 });
    }
  return { blocks, buildings, parks, trees, spawns };
}

/**
 * Street furniture and alleys, from their own seed so the rest of the map does not move.
 * Each prop has an id (its index). Sizes: `r` for round props, `w`/`h` (before rotation `a`) for boxes.
 */
function buildProps({ blocks, buildings, parks, trees }) {
  const rnd = seeded(4242);
  const props = [];
  const alleys = [];
  const add = (p) => props.push({ id: props.length, ...p });
  const nearTree = (x, y, d) => trees.some((t) => Math.hypot(t.x - x, t.y - y) < t.r * 0.6 + d);
  for (const blk of blocks) {
    const { x, y, w, h } = blk;
    // Lamps on the curb, their arm over the road.
    for (const f of [0.2, 0.5, 0.8]) {
      add({ kind: 'lamp', x: x + w * f, y: y + 6, r: 4, dx: 0, dy: -1 });
      add({ kind: 'lamp', x: x + w * f, y: y + h - 6, r: 4, dx: 0, dy: 1 });
    }
    add({ kind: 'lamp', x: x + 6, y: y + h / 2, r: 4, dx: -1, dy: 0 });
    add({ kind: 'lamp', x: x + w - 6, y: y + h / 2, r: 4, dx: 1, dy: 0 });
    add({ kind: 'hydrant', x: x + w * (rnd() < 0.5 ? 0.35 : 0.65), y: y + 7, r: 5 });
    add({ kind: 'bin', x: x + w * 0.35, y: y + 19, r: 7 });
    add({ kind: 'bin', x: x + w * 0.65, y: y + h - 19, r: 7 });
    if (rnd() < 0.35) add({ kind: 'shelter', x: x + w * 0.38, y: y + h - 13, w: 70, h: 18, a: 0 });
    // Alley between two buildings of the same block.
    const inBlock = buildings.filter((b) => b.x >= x && b.x < x + w && b.y >= y && b.y < y + h).sort((a, b) => a.x - b.x);
    if (inBlock.length === 2) {
      const [b1, b2] = inBlock;
      const al = { x: b1.x + b1.w, y: b1.y, w: b2.x - (b1.x + b1.w), h: b1.h };
      alleys.push(al);
      add({ kind: 'dumpster', x: al.x + 15, y: al.y + 60, w: 44, h: 26, a: Math.PI / 2 });
      add({ kind: 'crate', x: al.x + al.w - 14, y: al.y + al.h - 30, w: 18, h: 18, a: (rnd() - 0.5) * 0.4 });
      add({ kind: 'crate', x: al.x + al.w - 15, y: al.y + al.h - 52, w: 18, h: 18, a: (rnd() - 0.5) * 0.4 });
    }
  }
  for (const p of parks) {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    if (!nearTree(cx, cy, 50)) add({ kind: 'fountain', x: cx, y: cy, r: 40 });
    for (const [bx, by, a] of [[cx - 30, cy - 95, Math.PI / 2], [cx + 30, cy + 95, Math.PI / 2], [cx - 115, cy + 30, 0], [cx + 115, cy - 30, 0]])
      if (!nearTree(bx, by, 24)) add({ kind: 'bench', x: bx, y: by, w: 34, h: 12, a });
  }
  return { props, alleys };
}

/** Parking spots along the curbs, between the crossings (outer lane of each direction). */
function buildParking() {
  const spots = [];
  const lane = (dir) => ROAD * (dir > 0 ? 0.86 : 0.14);
  for (let r = 0; r <= ROWS; r++) {
    const y = r * (BLOCK_H + ROAD);
    for (let c = 0; c < COLS; c++) {
      const x0 = c * (BLOCK_W + ROAD) + ROAD + 70;
      const x1 = (c + 1) * (BLOCK_W + ROAD) - 70;
      for (let x = x0 + 45; x <= x1 - 45; x += 125) {
        spots.push({ x, y: y + lane(1), a: 0 });
        spots.push({ x, y: y + lane(-1), a: Math.PI });
      }
    }
  }
  for (let c = 0; c <= COLS; c++) {
    const x = c * (BLOCK_W + ROAD);
    for (let r = 0; r < ROWS; r++) {
      const y0 = r * (BLOCK_H + ROAD) + ROAD + 70;
      const y1 = (r + 1) * (BLOCK_H + ROAD) - 70;
      for (let y = y0 + 45; y <= y1 - 45; y += 125) {
        spots.push({ x: x + lane(1), y, a: Math.PI / 2 });
        spots.push({ x: x + lane(-1), y, a: -Math.PI / 2 });
      }
    }
  }
  return spots;
}

const BASE = buildMap();
export const MAP = { ...BASE, ...buildProps(BASE), parking: buildParking() };

/**
 * A box (centre x, y, angle a, half length L, half width W) approximated by a chain of circles along its axis.
 * Used for every collision of vehicles and box-shaped props.
 */
export function bodyCircles(x, y, a, L, W) {
  const n = Math.max(1, Math.ceil((2 * (L - W)) / W) + 1);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : -(L - W) + ((2 * (L - W)) / (n - 1)) * i;
    out.push([x + c * t, y + s * t, W]);
  }
  return out;
}
export const circlesOverlap = (A, B) => A.some(([ax, ay, ar]) => B.some(([bx, by, br]) => (ax - bx) ** 2 + (ay - by) ** 2 < (ar + br) ** 2));
/** Is the point inside the box (with a margin)? */
export function inBody(px, py, x, y, a, L, W, margin = 0) {
  const dx = px - x;
  const dy = py - y;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return Math.abs(dx * c + dy * s) < L + margin && Math.abs(-dx * s + dy * c) < W + margin;
}

/**
 * Street furniture rules. solid: blocks people and cars. carBreaks: knocked down by a fast car.
 * bullet: 'pass' (too thin), 'stop', 'break3' (stops bullets, breaks after 3), 'glass' (first bullet breaks the glass).
 */
export const PROP_RULES = {
  lamp: { carBreaks: true, bullet: 'pass' },
  hydrant: { carBreaks: true, bullet: 'pass' },
  bin: { carBreaks: true, bullet: 'pass' },
  bench: { carBreaks: true, bullet: 'break3' },
  crate: { carBreaks: true, bullet: 'break3' },
  dumpster: { carBreaks: false, bullet: 'stop' },
  fountain: { carBreaks: false, bullet: 'stop' },
  shelter: { carBreaks: false, bullet: 'glass' },
};
for (const p of MAP.props) p.circles = p.r ? [[p.x, p.y, p.r]] : bodyCircles(p.x, p.y, p.a || 0, p.w / 2, p.h / 2);

// Spatial grid of the props, to test collisions without scanning the whole list.
const CELL = 160;
const propGrid = new Map();
for (const p of MAP.props) {
  const k = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
  if (!propGrid.has(k)) propGrid.set(k, []);
  propGrid.get(k).push(p);
}
/** Props whose centre is within about one grid cell of the point. */
export function propsNear(x, y) {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  const out = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(propGrid.get(`${cx + i},${cy + j}`) || []));
  return out;
}
/** First solid prop touched by the circle. `broken` maps prop id to its broken state; a broken shelter stays solid. */
export function propAt(x, y, radius, broken) {
  for (const p of propsNear(x, y)) {
    if (broken?.has(p.id) && p.kind !== 'shelter') continue;
    if (p.circles.some(([px, py, pr]) => (px - x) ** 2 + (py - y) ** 2 < (pr + radius) ** 2)) return p;
  }
  return null;
}

/** Static obstacles: the edge of the world, buildings and trees. */
export function hitsSolid(x, y, radius) {
  if (x < radius || y < radius || x > WORLD.w - radius || y > WORLD.h - radius) return true;
  for (const b of MAP.buildings) {
    const cx = Math.max(b.x, Math.min(x, b.x + b.w));
    const cy = Math.max(b.y, Math.min(y, b.y + b.h));
    if ((x - cx) ** 2 + (y - cy) ** 2 < radius * radius) return true;
  }
  for (const t of MAP.trees) if ((x - t.x) ** 2 + (y - t.y) ** 2 < (radius + t.r * 0.6) ** 2) return true;
  return false;
}

/**
 * Vehicle models: half length L and half width W (the sprites use the same values), hit points, traffic speed
 * range, spawn weight in the traffic, driving factor for players, and whether the model can be found parked.
 */
export const VEHICLES = {
  compact: { label: 'Citadine', L: 38, W: 19, hp: 3, speed: [170, 230], weight: 4, drive: 0.95, parked: true },
  sedan: { label: 'Berline', L: 50, W: 21, hp: 3, speed: [160, 220], weight: 4, drive: 1, parked: true },
  taxi: { label: 'Taxi', L: 50, W: 21, hp: 3, speed: [170, 230], weight: 3, drive: 1, parked: true },
  sport: { label: 'Sportive', L: 48, W: 21, hp: 3, speed: [230, 290], weight: 2, drive: 1.15, parked: true },
  muscle: { label: 'Muscle car', L: 54, W: 23, hp: 3, speed: [220, 280], weight: 2, drive: 1.12, parked: true },
  pickup: { label: 'Pick-up', L: 54, W: 23, hp: 4, speed: [150, 210], weight: 2, drive: 0.9, parked: true },
  van: { label: 'Camionnette', L: 56, W: 24, hp: 4, speed: [150, 200], weight: 2, drive: 0.85, parked: true },
  limo: { label: 'Limousine', L: 74, W: 22, hp: 4, speed: [120, 160], weight: 1, drive: 0.85, parked: true },
  ambulance: { label: 'Ambulance', L: 62, W: 26, hp: 4, speed: [170, 220], weight: 1, drive: 0.95, parked: true },
  police: { label: 'Police', L: 50, W: 21, hp: 4, speed: [180, 240], weight: 1, drive: 1.08, parked: true },
  bus: { label: 'Bus', L: 98, W: 27, hp: 8, speed: [110, 140], weight: 1, drive: 0.6, parked: false },
  firetruck: { label: 'Pompiers', L: 88, W: 27, hp: 8, speed: [120, 150], weight: 1, drive: 0.65, parked: false },
};
/** Number of body paints (the client maps an index to a colour). */
export const PAINT_COUNT = 9;

export const WEAPONS = {
  pistol: { label: 'Pistolet', icon: '🔫', cd: 380, speed: 950, dmg: 1, life: 0.9, pellets: 1, spread: 0.04 },
  smg: { label: 'Mitraillette', icon: '💥', cd: 95, speed: 1050, dmg: 1, life: 0.7, pellets: 1, spread: 0.13 },
  shotgun: { label: 'Fusil à pompe', icon: '🧨', cd: 850, speed: 900, dmg: 1, life: 0.33, pellets: 6, spread: 0.5 },
  rocket: { label: 'Lance-roquettes', icon: '🚀', cd: 1100, speed: 640, dmg: 3, life: 1.6, pellets: 1, spread: 0, splash: 125 },
};

export const PICKUPS = {
  smg: { label: 'Mitraillette', icon: '💥', color: '#ffd23f' },
  shotgun: { label: 'Fusil à pompe', icon: '🧨', color: '#ff8c42' },
  rocket: { label: 'Lance-roquettes', icon: '🚀', color: '#ff4d6a' },
  health: { label: 'Soin', icon: '❤️', color: '#2fbf71' },
};

export const ARENA = {
  maxHp: 3,
  weaponMs: 20_000,
  respawnMs: 2500,
  invulnerableMs: 2000,
  footSpeed: 230,
  footTurn: 3.6,
  carMaxSpeed: 520,
  carAccel: 700,
  carTurn: 2.7,
  runOverSpeed: 160,
  maxPickups: 9,
  pickupEveryMs: 5000,
  parkedCars: 16,
  wreckMs: 30_000,
  leftCarMs: 60_000,
  burnMs: 2000,
  crashSpeed: 250,
  crashSpeedHard: 450,
  smallBreakSpeed: 120,
  enterDistance: 45,
  hydrantMs: 20_000,
};
