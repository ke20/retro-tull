// "Chaos en ville" mini-game: city map shared by the server (collisions) and the browser (drawing).
// Original top-down city on an island: a grid of streets, blocks with buildings or parks, a ring road along the
// coast, beaches, a harbour with piers and jet skis, rocks in the sea. Deterministic (seeded).

export const ROAD = 170;
export const BLOCK_W = 460;
export const BLOCK_H = 360;
export const COLS = 5;
export const ROWS = 4;
/** The city: streets and blocks, from (0, 0). Its outer streets form the ring road along the coast. */
export const CITY = {
  w: ROAD + COLS * (BLOCK_W + ROAD),
  h: ROAD + ROWS * (BLOCK_H + ROAD),
};
/** Open sea around the island, up to the edge of the world. */
export const SEA = 860;
/** The whole world: the island and the sea. Coordinates go from (x0, y0), which is negative, to (x1, y1). */
export const WORLD = { x0: -SEA, y0: -SEA, x1: CITY.w + SEA, y1: CITY.h + SEA, w: CITY.w + 2 * SEA, h: CITY.h + 2 * SEA };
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


// ---------- coast ----------
// The land goes past the city rectangle by a distance that changes along the coast (wide sandy beaches), except at
// the harbour (south side) where a straight quay ends on the water. A wooden boardwalk for walkers runs around the
// island, between the city and the beach, following the shape of the coast. Distances are measured from the city edge.
const PERIM = 2 * (CITY.w + CITY.h);
export const QUAY = 150; // depth of the harbour quay, past the ring road (the coast road runs on it)
export const HARBOUR = { x0: 760, x1: 2080 };
const BLEND = 220; // the beach turns into the quay over this length
export const BOARDWALK = { half: 20, minOffset: 70, sand: 180 }; // half width; a beach of `sand` px on the sea side
/** Position along the city outline, clockwise from the top-left corner (top, right, bottom, left sides). */
function perimeterAt(x, y) {
  const { w, h } = CITY;
  if (y <= 0 && x >= 0 && x <= w) return x;
  if (x >= w && y >= 0 && y <= h) return w + y;
  if (y >= h && x >= 0 && x <= w) return w + h + (w - x);
  if (x <= 0 && y >= 0 && y <= h) return 2 * w + h + (h - y);
  if (x > w) return y < 0 ? w : w + h; // corners keep the value of their side ends
  return y < 0 ? 0 : 2 * w + h;
}
const wave = (p, k, phase) => Math.sin((2 * Math.PI * p * k) / PERIM + phase);
const beachAt = (p) => 330 + 55 * wave(p, 7, 1.3) + 30 * wave(p, 17, 0.4) + 14 * wave(p, 31, 2.2);
/** How far the land goes past the city edge at perimeter position p. */
export function coastAt(p) {
  const beach = beachAt(p);
  // Harbour: on the bottom side, x = CITY.w + CITY.h + CITY.w - p.
  if (p < CITY.w + CITY.h || p > 2 * CITY.w + CITY.h) return beach;
  const x = 2 * CITY.w + CITY.h - p;
  const inside = Math.min(x - HARBOUR.x0, HARBOUR.x1 - x);
  if (inside >= 0) return QUAY;
  const k = -inside / BLEND;
  return k < 1 ? QUAY + (beach - QUAY) * k * k * (3 - 2 * k) : beach; // smooth join with the straight quay
}
/**
 * Distance of the boardwalk centre line from the city edge: a beach of BOARDWALK.sand px stays on the sea side.
 * Averaged along the coast so the boardwalk bends gently (no kink where the beach meets the harbour quay), and always
 * well inside the water line.
 */
const rawRoad = (p) => Math.min(Math.max(BOARDWALK.minOffset, coastAt(p) - BOARDWALK.sand), coastAt(p) - 72);
export function roadOffsetAt(p) {
  let sum = 0;
  for (let k = -4; k <= 4; k++) sum += rawRoad(p + k * 60);
  return Math.min(sum / 9, coastAt(p) - BOARDWALK.half - 12);
}

/** Piers: wooden decks from the quay into the water (walkable, solid for boats). */
export const PIERS = [1020, 1420, 1820].map((cx) => ({ x: cx - 22, y: CITY.h + QUAY - 12, w: 44, h: 280 }));

/** Distance past the city edge (0 inside) and perimeter position of a point. */
function outside(x, y) {
  const dx = x < 0 ? -x : x > CITY.w ? x - CITY.w : 0;
  const dy = y < 0 ? -y : y > CITY.h ? y - CITY.h : 0;
  return { d: Math.hypot(dx, dy), p: perimeterAt(x, y) };
}
const onPier = (x, y) => PIERS.some((pr) => x >= pr.x && x <= pr.x + pr.w && y >= pr.y && y <= pr.y + pr.h);

/** Is there land (or a pier) here? Everything else is water. */
export function isLand(x, y) {
  if (x >= 0 && y >= 0 && x <= CITY.w && y <= CITY.h) return true;
  if (onPier(x, y)) return true;
  const { d, p } = outside(x, y);
  return d < coastAt(p);
}
export const isWater = (x, y) => !isLand(x, y);
/** Where a jet ski cannot go even by sliding: the boardwalk and everything inland of it, and the piers. */
export function blocksBoat(x, y) {
  if (onPier(x, y)) return true;
  const { d, p } = outside(x, y);
  return d < roadOffsetAt(p) + BOARDWALK.half;
}

/** A closed outline at `offset(p)` px past the city edge, clockwise, with round corners. Points [x, y]. */
export function outline(offset, step = 14) {
  const { w, h } = CITY;
  const pts = [];
  const side = (n, from, to, f) => {
    for (let i = 0; i < n; i++) pts.push(f(from + ((to - from) * i) / n));
  };
  const corner = (cx, cy, p, a0) => {
    const r = offset(p);
    const n = Math.max(6, Math.ceil((r * Math.PI) / 2 / step));
    for (let i = 0; i < n; i++) {
      const a = a0 + (Math.PI / 2) * (i / n);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  corner(0, 0, 0, Math.PI);
  side(Math.ceil(w / step), 0, w, (x) => [x, -offset(x)]);
  corner(w, 0, w, -Math.PI / 2);
  side(Math.ceil(h / step), 0, h, (y) => [w + offset(w + y), y]);
  corner(w, h, w + h, 0);
  side(Math.ceil(w / step), w, 0, (x) => [x, h + offset(w + h + (w - x))]);
  corner(0, h, 2 * w + h, Math.PI / 2);
  side(Math.ceil(h / step), h, 0, (y) => [-offset(2 * w + h + (h - y)), y]);
  return pts;
}
export const shoreline = (step) => outline(coastAt, step);

/**
 * The boardwalk as a loop for the walkers: centre line points with their cumulative length.
 * at(s) gives the centre point and heading (clockwise) at distance s, smoothed over a few metres.
 */
function buildLoop() {
  const pts = outline(roadOffsetAt, 10);
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(bx - ax, by - ay));
  }
  const length = cum[pts.length];
  const point = (s) => {
    s = ((s % length) + length) % length;
    let lo = 0;
    let hi = pts.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const [ax, ay] = pts[lo];
    const [bx, by] = pts[(lo + 1) % pts.length];
    const k = (s - cum[lo]) / (cum[lo + 1] - cum[lo] || 1);
    return [ax + (bx - ax) * k, ay + (by - ay) * k];
  };
  const at = (s) => {
    const [x, y] = point(s);
    const [x0, y0] = point(s - 18);
    const [x1, y1] = point(s + 18);
    return { x, y, a: Math.atan2(y1 - y0, x1 - x0) };
  };
  return { pts, length, at };
}
export const LOOP = buildLoop();

/** Short wooden paths from some street ends of the city to the boardwalk. */
function buildLinks() {
  const { w, h } = CITY;
  const street = (i, size) => i * (size + ROAD) + ROAD / 2;
  const links = [];
  for (const c of [2, 4]) links.push({ x: street(c, BLOCK_W), y: 0, nx: 0, ny: -1, p: street(c, BLOCK_W) });
  for (const c of [1, 3]) links.push({ x: street(c, BLOCK_W), y: h, nx: 0, ny: 1, p: w + h + (w - street(c, BLOCK_W)) });
  for (const r of [1, 3]) links.push({ x: w, y: street(r, BLOCK_H), nx: 1, ny: 0, p: w + street(r, BLOCK_H) });
  links.push({ x: 0, y: street(2, BLOCK_H), nx: -1, ny: 0, p: 2 * w + h + (h - street(2, BLOCK_H)) });
  for (const l of links) l.len = roadOffsetAt(l.p);
  return links;
}
export const LINKS = buildLinks();

export const PERIMETER = PERIM;
/** Point of the city edge at perimeter position p, with the outward normal (for placing things on the coast). */
export function edgeAt(p) {
  const { w, h } = CITY;
  p = ((p % PERIM) + PERIM) % PERIM;
  if (p < w) return { x: p, y: 0, nx: 0, ny: -1 };
  if (p < w + h) return { x: w, y: p - w, nx: 1, ny: 0 };
  if (p < 2 * w + h) return { x: w - (p - w - h), y: h, nx: 0, ny: 1 };
  return { x: 0, y: h - (p - 2 * w - h), nx: -1, ny: 0 };
}

/** Palms on the beaches and the verges, rocks in the sea (both solid), jet ski moorings along the piers. */
function buildCoast() {
  const rnd = seeded(777);
  const palms = [];
  const rocks = [];
  const { w, h } = CITY;
  const outward = edgeAt;
  const nearLink = (x, y) => LINKS.some((l) => Math.abs((x - l.x) * l.ny - (y - l.y) * l.nx) < 90 && (x - l.x) * l.nx + (y - l.y) * l.ny < l.len + 60);
  for (let p = 120; p < PERIM; p += 120 + rnd() * 160) {
    const o = outward(p);
    const road = roadOffsetAt(p);
    // On the verge between the promenade and the road, or on the beach between the road and the water.
    const spots = [];
    if (road - BOARDWALK.half - 24 > 80) spots.push(24 + 40 + rnd() * (road - BOARDWALK.half - 24 - 80));
    if (coastAt(p) - road - BOARDWALK.half > 110) spots.push(road + BOARDWALK.half + 40 + rnd() * (coastAt(p) - road - BOARDWALK.half - 90));
    if (!spots.length || rnd() < 0.3) continue;
    const d = spots[Math.floor(rnd() * spots.length)];
    const x = o.x + o.nx * d;
    const y = o.y + o.ny * d;
    if (!nearLink(x, y)) palms.push({ x, y, r: 26 + rnd() * 8, seed: Math.floor(rnd() * 1000) });
  }
  for (let p = 300; p < PERIM; p += 700 + rnd() * 500) {
    const o = outward(p);
    const room = SEA - 90 - coastAt(p) - 120;
    if (room < 40) continue;
    const d = coastAt(p) + 120 + rnd() * room;
    const x = o.x + o.nx * d;
    const y = o.y + o.ny * d;
    if (x > HARBOUR.x0 - 300 && x < HARBOUR.x1 + 300 && y > h) continue; // keep the harbour entrance clear
    rocks.push({ x, y, r: 22 + rnd() * 26, seed: Math.floor(rnd() * 1000) });
  }
  const moorings = [];
  for (const pr of PIERS)
    for (const side of [-1, 1]) for (const f of [0.35, 0.75]) moorings.push({ x: pr.x + pr.w / 2 + side * (pr.w / 2 + 40), y: pr.y + pr.h * f, a: side > 0 ? 0 : Math.PI }); // nose to the open water
  return { palms, rocks, moorings };
}

const BASE = buildMap();
const COAST = buildCoast();
export const MAP = {
  ...BASE,
  ...buildProps(BASE),
  ...COAST,
  parking: buildParking(),
  // Bonuses also appear at the end of the piers.
  pickupSpots: [...BASE.spawns, ...PIERS.map((pr) => ({ x: pr.x + pr.w / 2, y: pr.y + pr.h - 40 }))],
};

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
/** Is the point inside the box (with a margin)? */
export function inBody(px, py, x, y, a, L, W, margin = 0) {
  const dx = px - x;
  const dy = py - y;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return Math.abs(dx * c + dy * s) < L + margin && Math.abs(-dx * s + dy * c) < W + margin;
}

/**
 * Street furniture rules. Props block people and cars, except `passable` ones (lamps: nobody gets caught on them).
 * carBreaks: knocked down by a fast car.
 * bullet: 'pass' (too thin), 'stop', 'break3' (stops bullets, breaks after 3), 'glass' (first bullet breaks the glass).
 */
export const PROP_RULES = {
  lamp: { carBreaks: true, bullet: 'pass', passable: true },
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
/**
 * A contact keeps the deepest overlap: `nx, ny` is the unit normal pointing out of the obstacle (the way to push the
 * moving circle), `depth` how far the circle went in.
 */
function deeper(best, nx, ny, depth, extra) {
  return depth > 0 && (!best || depth > best.depth) ? { nx, ny, depth, ...extra } : best;
}
/** Contact of a circle with another circle (cx, cy, cr), or `best` when it is deeper. */
function circleContact(best, x, y, r, cx, cy, cr, extra) {
  const dx = x - cx;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= (r + cr) ** 2) return best;
  const d = Math.sqrt(d2);
  return d > 1e-6 ? deeper(best, dx / d, dy / d, r + cr - d, extra) : deeper(best, 1, 0, r + cr, extra);
}

/** Deepest contact of a circle with a solid prop (`prop` set), or null. A broken shelter stays solid. */
export function propContact(x, y, radius, broken) {
  let best = null;
  for (const p of propsNear(x, y)) {
    if (PROP_RULES[p.kind].passable || (broken?.has(p.id) && p.kind !== 'shelter')) continue;
    for (const [px, py, pr] of p.circles) best = circleContact(best, x, y, radius, px, py, pr, { prop: p });
  }
  return best;
}
/** Standing props that let everything through (lamps) touched by a chain of circles. */
export function passablePropsTouched(circles, broken) {
  const out = new Set();
  for (const [x, y, r] of circles)
    for (const p of propsNear(x, y))
      if (PROP_RULES[p.kind].passable && !broken?.has(p.id) && p.circles.some(([px, py, pr]) => (px - x) ** 2 + (py - y) ** 2 < (pr + r) ** 2)) out.add(p);
  return out;
}
/** First solid prop touched by the circle. `broken` maps prop id to its broken state; a broken shelter stays solid. */
export function propAt(x, y, radius, broken) {
  return propContact(x, y, radius, broken)?.prop || null;
}

/** Deepest contact of a circle with the static world: edge of the world, buildings, trees, palms, rocks. */
export function solidContact(x, y, radius) {
  let best = null;
  best = deeper(best, 1, 0, WORLD.x0 + radius - x);
  best = deeper(best, -1, 0, x + radius - WORLD.x1);
  best = deeper(best, 0, 1, WORLD.y0 + radius - y);
  best = deeper(best, 0, -1, y + radius - WORLD.y1);
  for (const b of MAP.buildings) {
    const cx = Math.max(b.x, Math.min(x, b.x + b.w));
    const cy = Math.max(b.y, Math.min(y, b.y + b.h));
    const d2 = (x - cx) ** 2 + (y - cy) ** 2;
    if (d2 >= radius * radius) continue;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      best = deeper(best, (x - cx) / d, (y - cy) / d, radius - d);
    } else {
      // The centre is inside the building: out through the nearest wall.
      const walls = [[-1, 0, x - b.x], [1, 0, b.x + b.w - x], [0, -1, y - b.y], [0, 1, b.y + b.h - y]].sort((p, q) => p[2] - q[2]);
      best = deeper(best, walls[0][0], walls[0][1], walls[0][2] + radius);
    }
  }
  for (const t of MAP.trees) best = circleContact(best, x, y, radius, t.x, t.y, t.r * 0.6);
  for (const t of MAP.palms) best = circleContact(best, x, y, radius, t.x, t.y, 7); // the trunk only
  for (const r of MAP.rocks) best = circleContact(best, x, y, radius, r.x, r.y, r.r);
  return best;
}
/** Does the segment from a to b cross the box (Liang-Barsky clipping)? */
function segmentHitsBox(ax, ay, bx, by, r) {
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-dx, ax - r.x], [dx, r.x + r.w - ax], [-dy, ay - r.y], [dy, r.y + r.h - ay]]) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      t0 = Math.max(t0, t);
    } else {
      if (t < t0) return false;
      t1 = Math.min(t1, t);
    }
  }
  return true;
}
/** Can someone at a see b? Only the buildings hide (trees and palms are see-through enough). */
export function lineOfSight(ax, ay, bx, by) {
  return !MAP.buildings.some((b) => segmentHitsBox(ax, ay, bx, by, b));
}

/** Static obstacles: the edge of the world, buildings, trees, palms and rocks in the sea. */
export const hitsSolid = (x, y, radius) => solidContact(x, y, radius) !== null;

/** Deepest contact between two chains of circles (bodyCircles), the normal pointing from B towards A. */
export function bodiesContact(A, B) {
  let best = null;
  for (const [ax, ay, ar] of A) for (const [bx, by, br] of B) best = circleContact(best, ax, ay, ar, bx, by, br, { px: bx + ((ax - bx) * br) / (ar + br), py: by + ((ay - by) * br) / (ar + br) });
  return best;
}

/**
 * Vehicle models: half length L and half width W (the sprites use the same values), hit points (a bullet takes
 * ARENA.bulletCarDmg, a crash 2 to 5 depending on the speed), traffic speed
 * range, spawn weight in the traffic, driving factor for players, and whether the model can be found parked.
 */
export const VEHICLES = {
  compact: { label: 'Citadine', L: 38, W: 19, hp: 12, speed: [170, 230], weight: 4, drive: 0.95, parked: true },
  sedan: { label: 'Berline', L: 50, W: 21, hp: 12, speed: [160, 220], weight: 4, drive: 1, parked: true },
  taxi: { label: 'Taxi', L: 50, W: 21, hp: 12, speed: [170, 230], weight: 3, drive: 1, parked: true },
  sport: { label: 'Sportive', L: 48, W: 21, hp: 12, speed: [230, 290], weight: 2, drive: 1.15, parked: true },
  muscle: { label: 'Muscle car', L: 54, W: 23, hp: 12, speed: [220, 280], weight: 2, drive: 1.12, parked: true },
  pickup: { label: 'Pick-up', L: 54, W: 23, hp: 16, speed: [150, 210], weight: 2, drive: 0.9, parked: true },
  van: { label: 'Camionnette', L: 56, W: 24, hp: 16, speed: [150, 200], weight: 2, drive: 0.85, parked: true },
  limo: { label: 'Limousine', L: 74, W: 22, hp: 16, speed: [120, 160], weight: 1, drive: 0.85, parked: true },
  ambulance: { label: 'Ambulance', L: 62, W: 26, hp: 16, speed: [170, 220], weight: 1, drive: 0.95, parked: true },
  police: { label: 'Police', L: 50, W: 21, hp: 16, speed: [180, 240], weight: 1, drive: 1.08, parked: true },
  bus: { label: 'Bus', L: 98, W: 27, hp: 32, speed: [110, 140], weight: 1, drive: 0.6, parked: false },
  firetruck: { label: 'Pompiers', L: 88, W: 27, hp: 32, speed: [120, 150], weight: 1, drive: 0.65, parked: false },
  // On water only: moored along the piers, never in the traffic.
  jetski: { label: 'Jet-ski', L: 26, W: 11, hp: 8, speed: [0, 0], weight: 0, drive: 1.25, parked: false, water: true },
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
  smallBreakSpeed: 120,
  enterDistance: 45,
  hydrantMs: 20_000,
  jetskis: 6,
  // Police: stars for offences (passers-by knocked out, cars stolen from the traffic, police attacked), one chasing
  // car per star. The police only knows the place of the offence and where a police officer last saw the player:
  // no radar. A star is lost after this long without offence and without being seen.
  maxWanted: 3,
  maxCops: 4,
  wantedDecayMs: 30_000,
  copSight: 650, // px: how far a police car sees, when no building is in the way
  officerSight: 520, // px: same for an officer on foot
  searchRadius: 650, // px: around the last known position, the police searches the street crossings
  copSpawnEveryMs: 3000,
  // Police officers on foot: out of the car next to a wanted player on foot, they shoot when the player runs.
  officerHp: 2,
  officerSpeed: 0.85, // share of the walking speed of a player
  officerShotMs: 1100,
  officerRange: 520,
  bulletCarDmg: 4, // hit points a bullet takes from a vehicle
  crashDmg: [[300, 2], [450, 3], [600, 5]], // [speed above which, damage] for a crash
  sandDecel: 1100, // a jet ski that runs aground slides on the sand and stops (px/s²)
  sandSpeed: 60, // then it can only crawl on the sand, back to the water
  swimSpeed: 0.45, // share of the walking speed
};
