// Drawing of the city of "Chaos en ville": textured streets and sidewalks, parks and alleys, pseudo-3D buildings
// that lean with the camera, long shadows and a warm retro colour grade. All art is procedural and original.
import { MAP, CITY, ROAD, BLOCK_W, BLOCK_H, COLS, ROWS, PIERS, HARBOUR, QUAY, LOOP, LINKS, BOARDWALK, PERIMETER, shoreline, outline, coastAt, roadOffsetAt, edgeAt } from '/shared/arena-map.js';
import { drawTree, rng, circle, TAU } from './arena-sprites.js';

function seeded(seed) {
  let s = Math.floor(seed * 100000) + 1;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

/** Visual height of a building (world px of lean factor). Collisions only use the footprint. */
export const heightOf = (b) => 0.09 + b.seed * 0.11;
const SHADOW = { x: -1.2, y: 0.9 }; // light comes from the top right
const ASPHALT = '#3c3d41';
const RING_CORNER = 150; // radius of the outer corners of the ring road

function manhole(g, x, y) {
  g.fillStyle = '#2a2b2e';
  circle(g, x, y, 11);
  g.fill();
  g.strokeStyle = '#5a5b5e';
  g.lineWidth = 1.5;
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.12)';
  g.lineWidth = 1;
  for (let i = -7; i <= 7; i += 3.5) {
    g.beginPath();
    g.moveTo(x + i, y - 8);
    g.lineTo(x + i, y + 8);
    g.stroke();
  }
}

// ---------- sea, drawn every frame under the island ----------
const SEA_DEEP = '#1d5f7a';
let waveTile = null;
function waves() {
  if (waveTile) return waveTile;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const r = rng(91);
  for (let i = 0; i < 70; i++) {
    const x = r() * 256;
    const y = r() * 256;
    const w = 10 + r() * 26;
    g.strokeStyle = `rgba(210,240,255,${0.1 + r() * 0.16})`;
    g.lineWidth = 1.5 + r() * 1.5;
    for (const ox of [-256, 0, 256])
      for (const oy of [-256, 0, 256]) {
        g.beginPath();
        g.moveTo(x + ox - w / 2, y + oy);
        g.quadraticCurveTo(x + ox, y + oy - 4, x + ox + w / 2, y + oy);
        g.stroke();
      }
  }
  waveTile = c;
  return c;
}
/** Deep blue with two layers of drifting wavelets over the visible part of the world. */
export function drawSea(g, view, tSec) {
  const m = 40; // room for the camera shake
  g.fillStyle = SEA_DEEP;
  g.fillRect(view.x0 - m, view.y0 - m, view.x1 - view.x0 + 2 * m, view.y1 - view.y0 + 2 * m);
  for (const [speed, alpha, scale] of [[9, 0.9, 1], [-6, 0.5, 1.7]]) {
    const pat = g.createPattern(waves(), 'repeat');
    pat.setTransform(new DOMMatrix().translateSelf(tSec * speed, tSec * speed * 0.4).scaleSelf(scale, scale));
    g.globalAlpha = alpha;
    g.fillStyle = pat;
    g.fillRect(view.x0 - m, view.y0 - m, view.x1 - view.x0 + 2 * m, view.y1 - view.y0 + 2 * m);
  }
  g.globalAlpha = 1;
}

/** Palm seen from above: fronds in a star around a small crown. */
function drawPalm(g, x, y, R, seed) {
  const r = rng(seed);
  g.fillStyle = 'rgba(0,0,0,.28)';
  g.beginPath();
  g.ellipse(x - R * 0.55, y + R * 0.5, R * 0.95, R * 0.8, 0, 0, TAU);
  g.fill();
  const n = 7 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r() * 0.4;
    const len = R * (0.85 + r() * 0.3);
    for (const [col, wd] of [['#1f4d1c', 7], ['#3f8a2c', 4.5], ['#78b847', 1.6]]) {
      g.strokeStyle = col;
      g.lineWidth = wd;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a + 0.25) * len * 0.6, y + Math.sin(a + 0.25) * len * 0.6, x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
  }
  g.fillStyle = '#6b4a2b';
  circle(g, x, y, 5);
  g.fill();
}

/** Rock in the sea: a grey boulder with a ring of foam. */
function drawRock(g, rk) {
  const r = rng(rk.seed);
  g.fillStyle = 'rgba(230,248,255,.35)';
  circle(g, rk.x, rk.y, rk.r + 9);
  g.fill();
  g.fillStyle = 'rgba(0,0,0,.3)';
  circle(g, rk.x - 6, rk.y + 6, rk.r);
  g.fill();
  const pts = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    const d = rk.r * (0.8 + r() * 0.25);
    pts.push([rk.x + Math.cos(a) * d, rk.y + Math.sin(a) * d]);
  }
  const gr = g.createRadialGradient(rk.x - rk.r * 0.4, rk.y - rk.r * 0.4, 2, rk.x, rk.y, rk.r);
  gr.addColorStop(0, '#a9a59c');
  gr.addColorStop(1, '#56534e');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(...pts[0]);
  for (const p of pts.slice(1)) g.lineTo(...p);
  g.closePath();
  g.fill();
}

/** Beach umbrella and towel, seen from above. */
function drawParasol(g, x, y, seed) {
  const r = rng(seed);
  const cols = [['#e84a5f', '#f7f3e8'], ['#2a9d8f', '#f7f3e8'], ['#f4a261', '#264653'], ['#3d5a80', '#ffd166']][Math.floor(r() * 4)];
  g.save();
  g.translate(x + 26, y + 6);
  g.rotate(r() * TAU);
  g.fillStyle = ['#ffd166', '#90e0ef', '#ff8fab'][Math.floor(r() * 3)];
  g.fillRect(-9, -20, 18, 40);
  g.restore();
  g.fillStyle = 'rgba(0,0,0,.25)';
  circle(g, x - 8, y + 8, 24);
  g.fill();
  for (let i = 0; i < 8; i++) {
    g.fillStyle = cols[i % 2];
    g.beginPath();
    g.moveTo(x, y);
    g.arc(x, y, 24, (i / 8) * TAU, ((i + 1) / 8) * TAU);
    g.closePath();
    g.fill();
  }
}

/** Shallow water, beaches and quay: the island outline, around the city. */
function drawCoast(g, rnd) {
  const shore = shoreline();
  const path = () => {
    g.beginPath();
    g.moveTo(...shore[0]);
    for (const p of shore.slice(1)) g.lineTo(...p);
    g.closePath();
  };
  g.lineJoin = 'round';
  // Shallow water: lighter bands along the shore.
  for (const [w, col] of [[200, 'rgba(64,170,190,.22)'], [120, 'rgba(90,200,205,.28)'], [50, 'rgba(140,225,215,.35)']]) {
    path();
    g.strokeStyle = col;
    g.lineWidth = w;
    g.stroke();
  }
  // Sand with grain, wet sand and foam at the water line.
  path();
  g.fillStyle = '#e3cf9a';
  g.fill();
  g.save();
  path();
  g.clip();
  for (let i = 0; i < 40000; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(150,120,70,.18)' : 'rgba(255,250,230,.25)';
    g.fillRect(-400 + rnd() * (CITY.w + 800), -400 + rnd() * (CITY.h + 800), 1.5, 1.5);
  }
  path();
  g.strokeStyle = 'rgba(160,130,80,.45)';
  g.lineWidth = 26;
  g.stroke();
  // Harbour: concrete quay with a yellow edge, bollards, and the quay wall.
  g.fillStyle = '#8f8c86';
  g.fillRect(HARBOUR.x0, CITY.h, HARBOUR.x1 - HARBOUR.x0, QUAY);
  for (let x = HARBOUR.x0; x < HARBOUR.x1; x += 48) {
    g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.08})`;
    g.fillRect(x, CITY.h, 47, QUAY);
  }
  g.restore();
  g.fillStyle = '#e0b43a';
  g.fillRect(HARBOUR.x0, CITY.h + QUAY - 9, HARBOUR.x1 - HARBOUR.x0, 5);
  for (let x = HARBOUR.x0 + 40; x < HARBOUR.x1 - 20; x += 120) {
    g.fillStyle = '#2b2b2e';
    circle(g, x, CITY.h + QUAY - 16, 5);
    g.fill();
  }
  path();
  g.strokeStyle = 'rgba(255,255,255,.75)';
  g.lineWidth = 4;
  g.setLineDash([22, 9, 6, 12]);
  g.stroke();
  g.setLineDash([]);
  // Piers: wooden planks on posts.
  for (const pr of PIERS) {
    g.fillStyle = 'rgba(0,0,0,.3)';
    g.fillRect(pr.x - 6, pr.y + 8, pr.w, pr.h);
    g.fillStyle = '#8a6a45';
    g.fillRect(pr.x, pr.y, pr.w, pr.h);
    g.strokeStyle = 'rgba(40,25,10,.5)';
    g.lineWidth = 1.5;
    for (let y = pr.y + 8; y < pr.y + pr.h; y += 9) {
      g.beginPath();
      g.moveTo(pr.x, y);
      g.lineTo(pr.x + pr.w, y);
      g.stroke();
    }
    g.fillStyle = '#4a3622';
    for (let y = pr.y + 30; y < pr.y + pr.h; y += 60) for (const x of [pr.x + 3, pr.x + pr.w - 3]) {
      circle(g, x, y, 4);
      g.fill();
    }
  }
  // Promenade: a concrete strip along the outer side of the ring road, round at the corners like the road.
  g.fillStyle = '#b5b0a5';
  g.beginPath();
  g.roundRect(-24, -24, CITY.w + 48, CITY.h + 48, RING_CORNER + 24);
  g.fill();
  // Dune grass on the verge between the promenade and the coast road.
  const r = rng(5);
  for (let i = 0; i < 900; i++) {
    const p = r() * PERIMETER;
    const e = edgeAt(p);
    const room = roadOffsetAt(p) - BOARDWALK.half - 34;
    if (room < 20) continue;
    const d = 30 + r() * room;
    const x = e.x + e.nx * d;
    const y = e.y + e.ny * d;
    if (y > CITY.h && x > HARBOUR.x0 && x < HARBOUR.x1) continue; // no grass on the quay
    g.strokeStyle = r() < 0.5 ? 'rgba(110,130,60,.7)' : 'rgba(150,160,80,.6)';
    g.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) {
      const a = -Math.PI / 2 + (r() - 0.5) * 1.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7);
      g.stroke();
    }
  }
  drawBoardwalk(g);
  // Beach life on the sea side of the boardwalk, palms.
  for (let i = 0; i < 40; i++) {
    const p = r() * PERIMETER;
    const e = edgeAt(p);
    const from = roadOffsetAt(p) + BOARDWALK.half + 45;
    const to = coastAt(p) - 45;
    if (to - from < 20) continue;
    const d = from + r() * (to - from);
    const x = e.x + e.nx * d;
    const y = e.y + e.ny * d;
    if (MAP.palms.some((pl) => Math.hypot(pl.x - x, pl.y - y) < 60)) continue;
    drawParasol(g, x, y, i + 1);
  }
  for (const p of MAP.palms) drawPalm(g, p.x, p.y, p.r, p.seed);
}

/** Wooden boardwalk for walkers: grey planks across, edge beams, posts with a rope, and wooden paths to the city. */
function drawBoardwalk(g) {
  const H = BOARDWALK.half;
  const WOOD = '#ab9a80';
  const r = rng(23);
  const loop = (pts) => {
    g.moveTo(...pts[0]);
    for (const p of pts.slice(1)) g.lineTo(...p);
    g.closePath();
  };
  const planks = (x0, y0, ux, uy, len, half) => {
    // Planks across the direction (ux, uy), every 7 px, each with its own shade.
    for (let d = 0; d < len; d += 7) {
      const cx = x0 + ux * d;
      const cy = y0 + uy * d;
      g.strokeStyle = `rgba(${r() < 0.5 ? '255,250,240' : '40,30,20'},${0.05 + r() * 0.1})`;
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(cx - uy * half, cy + ux * half);
      g.lineTo(cx + uy * half, cy - ux * half);
      g.stroke();
      g.strokeStyle = 'rgba(60,45,30,.45)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx - uy * half, cy + ux * half);
      g.lineTo(cx + uy * half, cy - ux * half);
      g.stroke();
    }
  };
  // Paths from the promenade to the boardwalk.
  for (const l of LINKS) {
    const len = l.len - 24;
    const x0 = l.x + l.nx * 24;
    const y0 = l.y + l.ny * 24;
    g.fillStyle = 'rgba(0,0,0,.2)';
    g.fillRect(Math.min(x0, x0 + l.nx * len) - (l.ny ? 15 : 0) - 3, Math.min(y0, y0 + l.ny * len) - (l.nx ? 15 : 0) + 4, l.ny ? 30 : len, l.nx ? 30 : len);
    g.fillStyle = WOOD;
    g.fillRect(Math.min(x0, x0 + l.nx * len) - (l.ny ? 15 : 0), Math.min(y0, y0 + l.ny * len) - (l.nx ? 15 : 0), l.ny ? 30 : len, l.nx ? 30 : len);
    planks(x0, y0, l.nx, l.ny, len, 15);
  }
  g.lineJoin = 'round';
  g.beginPath();
  loop(LOOP.pts);
  g.strokeStyle = 'rgba(0,0,0,.2)';
  g.lineWidth = 2 * H + 8;
  g.stroke();
  g.strokeStyle = WOOD;
  g.lineWidth = 2 * H;
  g.stroke();
  for (let s = 0; s < LOOP.length; s += 7) {
    const q = LOOP.at(s);
    planks(q.x, q.y, Math.cos(q.a), Math.sin(q.a), 1, H);
  }
  // Edge beams, then posts every 70 px on both sides, linked by a rope.
  for (const side of [-1, 1]) {
    g.beginPath();
    loop(outline((p) => roadOffsetAt(p) + side * (H - 1.5), 10));
    g.strokeStyle = '#6f5d46';
    g.lineWidth = 3;
    g.stroke();
    g.beginPath();
    loop(outline((p) => roadOffsetAt(p) + side * (H + 7), 10));
    g.strokeStyle = 'rgba(70,55,40,.55)';
    g.lineWidth = 1.2;
    g.stroke();
  }
  for (let s = 0; s < LOOP.length; s += 70) {
    const q = LOOP.at(s);
    for (const side of [-1, 1]) {
      const x = q.x - Math.sin(q.a) * side * (H + 7);
      const y = q.y + Math.cos(q.a) * side * (H + 7);
      g.fillStyle = 'rgba(0,0,0,.3)';
      g.fillRect(x - 6, y - 1, 7, 7);
      g.fillStyle = '#5c4a36';
      g.fillRect(x - 3.5, y - 3.5, 7, 7);
      g.fillStyle = 'rgba(255,255,255,.18)';
      g.fillRect(x - 3.5, y - 3.5, 7, 2);
    }
  }
}

/** Rocks lie far out at sea, past the ground canvas: drawn every frame (there are only a few). */
export function drawRocks(g, visible) {
  for (const rk of MAP.rocks) if (visible(rk.x, rk.y, rk.r + 20)) drawRock(g, rk);
}

// ---------- ground, drawn once ----------
/** The ground canvas covers the city plus this margin on each side (beaches, piers, shallow water). */
export const GROUND_PAD = 520;
let ground = null;
export function groundCanvas() {
  if (ground) return ground;
  const c = document.createElement('canvas');
  c.width = CITY.w + 2 * GROUND_PAD;
  c.height = CITY.h + 2 * GROUND_PAD;
  const g = c.getContext('2d');
  g.translate(GROUND_PAD, GROUND_PAD);
  const rnd = seeded(0.731);
  drawCoast(g, rnd);
  // The city with round corners: its outer streets (the ring road) turn in a curve.
  g.save();
  g.beginPath();
  g.roundRect(0, 0, CITY.w, CITY.h, RING_CORNER);
  g.clip();

  // Asphalt: dark grey with grain, oil stains and cracks.
  g.fillStyle = ASPHALT;
  g.fillRect(0, 0, CITY.w, CITY.h);
  for (let i = 0; i < 60000; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.08 + rnd() * 0.1})` : `rgba(255,255,255,${0.03 + rnd() * 0.05})`;
    g.fillRect(rnd() * CITY.w, rnd() * CITY.h, 1.5 + rnd() * 1.5, 1.5 + rnd());
  }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(8,8,12,${0.12 + rnd() * 0.18})`;
    g.beginPath();
    g.ellipse(rnd() * CITY.w, rnd() * CITY.h, 8 + rnd() * 22, 5 + rnd() * 12, rnd() * 3, 0, TAU);
    g.fill();
  }
  g.strokeStyle = 'rgba(0,0,0,.35)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 160; i++) {
    let x = rnd() * CITY.w;
    let y = rnd() * CITY.h;
    g.beginPath();
    g.moveTo(x, y);
    for (let j = 0; j < 5; j++) {
      x += (rnd() - 0.5) * 30;
      y += (rnd() - 0.5) * 30;
      g.lineTo(x, y);
    }
    g.stroke();
  }

  const streetX = (c2) => c2 * (BLOCK_W + ROAD);
  const streetY = (r) => r * (BLOCK_H + ROAD);

  // Tyre wear in the middle of each lane.
  g.fillStyle = 'rgba(0,0,0,.09)';
  for (let c2 = 0; c2 <= COLS; c2++)
    for (const f of [0.14, 0.36, 0.64, 0.86]) for (const o of [-12, 12]) g.fillRect(streetX(c2) + ROAD * f + o - 4, 0, 8, CITY.h);
  for (let r = 0; r <= ROWS; r++)
    for (const f of [0.14, 0.36, 0.64, 0.86]) for (const o of [-12, 12]) g.fillRect(0, streetY(r) + ROAD * f + o - 4, CITY.w, 8);

  // Lane markings: dashed white lane dividers, double yellow centre line.
  g.lineCap = 'butt';
  const lines = (vertical, pos) => {
    const line = (o, dash, color, width) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.beginPath();
      if (vertical) {
        g.moveTo(pos + o, 0);
        g.lineTo(pos + o, CITY.h);
      } else {
        g.moveTo(0, pos + o);
        g.lineTo(CITY.w, pos + o);
      }
      g.stroke();
    };
    line(ROAD / 2 - 4, [], 'rgba(232,197,71,.9)', 3);
    line(ROAD / 2 + 4, [], 'rgba(232,197,71,.9)', 3);
    line(ROAD / 4, [34, 30], 'rgba(240,240,235,.75)', 3);
    line((ROAD * 3) / 4, [34, 30], 'rgba(240,240,235,.75)', 3);
  };
  for (let c2 = 0; c2 <= COLS; c2++) lines(true, streetX(c2));
  for (let r = 0; r <= ROWS; r++) lines(false, streetY(r));
  g.setLineDash([]);

  // Intersections: clean square, zebra crossings, stop lines and painted STOP before some of them.
  for (let c2 = 0; c2 <= COLS; c2++)
    for (let r = 0; r <= ROWS; r++) {
      const x = streetX(c2);
      const y = streetY(r);
      g.fillStyle = ASPHALT;
      g.fillRect(x, y, ROAD, ROAD);
      g.fillStyle = 'rgba(0,0,0,.06)';
      g.fillRect(x, y, ROAD, ROAD);
      g.fillStyle = 'rgba(238,236,226,.85)';
      for (let k = 0; k < 8; k++) {
        const o = 10 + k * 19;
        if (y > 0) g.fillRect(x + o, y - 44, 11, 40);
        if (y + ROAD < CITY.h) g.fillRect(x + o, y + ROAD + 4, 11, 40);
        if (x > 0) g.fillRect(x - 44, y + o, 40, 11);
        if (x + ROAD < CITY.w) g.fillRect(x + ROAD + 4, y + o, 40, 11);
      }
      if (y > 0) g.fillRect(x + ROAD / 2 + 6, y - 54, ROAD / 2 - 12, 6);
      if (y + ROAD < CITY.h) g.fillRect(x + 6, y + ROAD + 48, ROAD / 2 - 12, 6);
      if (x > 0) g.fillRect(x - 54, y + 6, 6, ROAD / 2 - 12);
      if (x + ROAD < CITY.w) g.fillRect(x + ROAD + 48, y + ROAD / 2 + 6, 6, ROAD / 2 - 12);
      if (rnd() < 0.45 && y > 160) {
        g.save();
        g.translate(x + ROAD * 0.72, y - 92);
        g.rotate(Math.PI);
        g.fillStyle = 'rgba(238,236,226,.75)';
        g.font = 'bold 30px Impact, "Arial Black", sans-serif';
        g.textAlign = 'center';
        g.fillText('STOP', 0, 10);
        g.restore();
      }
      if (rnd() < 0.5) manhole(g, x + ROAD * (0.3 + rnd() * 0.4), y + ROAD * (0.3 + rnd() * 0.4));
    }
  // Worn paint.
  for (let i = 0; i < 30000; i++) {
    g.fillStyle = 'rgba(60,61,65,.55)';
    g.fillRect(rnd() * CITY.w, rnd() * CITY.h, 1.5, 1.5);
  }

  // Building shadows on the ground (long, to the bottom left).
  for (const b of MAP.buildings) {
    const h = heightOf(b) * 900;
    const dx = SHADOW.x * h * 0.5;
    const dy = SHADOW.y * h * 0.5;
    g.fillStyle = 'rgba(10,12,18,.38)';
    g.beginPath();
    g.moveTo(b.x, b.y);
    g.lineTo(b.x + b.w, b.y);
    g.lineTo(b.x + b.w + dx, b.y + dy);
    g.lineTo(b.x + b.w + dx, b.y + b.h + dy);
    g.lineTo(b.x + dx, b.y + b.h + dy);
    g.lineTo(b.x + dx, b.y + dy);
    g.closePath();
    g.fill();
  }

  // Sidewalks: grey concrete tiles, light curb, drawn after the shadows so the shadow falls on the street only.
  for (const blk of MAP.blocks) {
    g.fillStyle = 'rgba(0,0,0,.4)';
    g.fillRect(blk.x - 3, blk.y - 3, blk.w + 6, blk.h + 6);
    g.save();
    g.beginPath();
    g.rect(blk.x, blk.y, blk.w, blk.h);
    g.clip();
    g.fillStyle = '#9b968c';
    g.fillRect(blk.x, blk.y, blk.w, blk.h);
    for (let x = blk.x; x < blk.x + blk.w; x += 24)
      for (let y = blk.y; y < blk.y + blk.h; y += 24) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * 0.06})`;
        g.fillRect(x, y, 24, 24);
      }
    g.strokeStyle = 'rgba(0,0,0,.14)';
    g.lineWidth = 1;
    for (let x = blk.x; x <= blk.x + blk.w; x += 24) {
      g.beginPath();
      g.moveTo(x, blk.y);
      g.lineTo(x, blk.y + blk.h);
      g.stroke();
    }
    for (let y = blk.y; y <= blk.y + blk.h; y += 24) {
      g.beginPath();
      g.moveTo(blk.x, y);
      g.lineTo(blk.x + blk.w, y);
      g.stroke();
    }
    for (const b of MAP.buildings) {
      const h = heightOf(b) * 900;
      g.fillStyle = 'rgba(10,12,18,.3)';
      g.beginPath();
      g.moveTo(b.x, b.y);
      g.lineTo(b.x + SHADOW.x * h * 0.5, b.y + SHADOW.y * h * 0.5);
      g.lineTo(b.x + SHADOW.x * h * 0.5, b.y + b.h + SHADOW.y * h * 0.5);
      g.lineTo(b.x + b.w + SHADOW.x * h * 0.5, b.y + b.h + SHADOW.y * h * 0.5);
      g.lineTo(b.x + b.w, b.y + b.h);
      g.lineTo(b.x, b.y + b.h);
      g.closePath();
      g.fill();
    }
    g.restore();
    g.strokeStyle = '#c9c4b8';
    g.lineWidth = 4;
    g.strokeRect(blk.x + 2, blk.y + 2, blk.w - 4, blk.h - 4);
  }

  // Alleys: dark ground, a puddle, rubbish bags.
  for (const al of MAP.alleys) {
    g.fillStyle = '#55524c';
    g.fillRect(al.x, al.y, al.w, al.h);
    const r = rng(al.x + al.y);
    g.fillStyle = 'rgba(120,150,180,.35)';
    g.beginPath();
    g.ellipse(al.x + al.w / 2, al.y + al.h * 0.55, 16, 8, 0.3, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.18)';
    g.beginPath();
    g.ellipse(al.x + al.w / 2 - 4, al.y + al.h * 0.55 - 2, 6, 2, 0.3, 0, TAU);
    g.fill();
    for (let i = 0; i < 4; i++) {
      const bx = al.x + 10 + r() * (al.w - 20);
      const by = al.y + 95 + r() * 30;
      g.fillStyle = '#141416';
      circle(g, bx, by, 6 + r() * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,.18)';
      circle(g, bx - 2, by - 2, 2);
      g.fill();
    }
  }

  // Parks: mown grass, sandy paths, hedge, flower beds, trees.
  for (const p of MAP.parks) {
    g.fillStyle = '#4b7433';
    g.fillRect(p.x, p.y, p.w, p.h);
    for (let i = 0; i < (p.w * p.h) / 25; i++) {
      g.fillStyle = rnd() < 0.5 ? `rgba(20,45,10,${0.1 + rnd() * 0.15})` : `rgba(170,210,110,${0.06 + rnd() * 0.1})`;
      g.fillRect(p.x + rnd() * p.w, p.y + rnd() * p.h, 1.5, 2.5);
    }
    for (let x = p.x; x < p.x + p.w; x += 36) {
      g.fillStyle = 'rgba(255,255,255,.035)';
      g.fillRect(x, p.y, 18, p.h);
    }
    for (const [col, w] of [['#7f6d4d', 36], ['#bba67e', 30]]) {
      g.fillStyle = col;
      g.fillRect(p.x + p.w / 2 - w / 2, p.y, w, p.h);
      g.fillRect(p.x, p.y + p.h / 2 - w / 2, p.w, w);
    }
    const r = rng(p.x * 7 + p.y);
    for (let i = 0; i < 3; i++) {
      const fx = p.x + 40 + r() * (p.w - 80);
      const fy = p.y + 40 + r() * (p.h - 80);
      if (Math.abs(fx - (p.x + p.w / 2)) < 60 || Math.abs(fy - (p.y + p.h / 2)) < 50) continue;
      g.fillStyle = '#5b3a22';
      g.beginPath();
      g.ellipse(fx, fy, 28, 13, 0, 0, TAU);
      g.fill();
      for (let k = 0; k < 40; k++) {
        g.fillStyle = ['#e84a5f', '#ffd166', '#f7f7f7', '#b56cd1'][k % 4];
        circle(g, fx + (r() - 0.5) * 46, fy + (r() - 0.5) * 18, 1.6);
        g.fill();
      }
    }
    g.strokeStyle = '#2d5520';
    g.lineWidth = 10;
    g.strokeRect(p.x + 5, p.y + 5, p.w - 10, p.h - 10);
  }
  for (const [i, t] of MAP.trees.entries()) drawTree(g, t.x, t.y, t.r, i + 1);
  g.restore();
  ground = c;
  return c;
}

// ---------- roofs, one texture per building ----------
const ROOF_STYLES = [
  { base: '#8b5a45', mortar: 'rgba(40,20,10,.35)', rim: '#e3d6b8', wall: '#6d4636', kind: 'brick' },
  { base: '#5d7476', mortar: 'rgba(10,25,28,.35)', rim: '#cfd8cf', wall: '#455759', kind: 'slab' },
  { base: '#9b9384', mortar: 'rgba(40,35,25,.25)', rim: '#e6dfcd', wall: '#76705f', kind: 'slab' },
  { base: '#4c4a50', mortar: 'rgba(0,0,0,.3)', rim: '#b9b3a6', wall: '#38363b', kind: 'tar' },
  { base: '#a0664b', mortar: 'rgba(50,20,10,.35)', rim: '#ead9b8', wall: '#7b4a35', kind: 'brick' },
];
export const styleOf = (b) => ROOF_STYLES[Math.floor(b.seed * 997) % ROOF_STYLES.length];

const roofCache = new Map();
export function roofCanvas(b) {
  if (roofCache.has(b)) return roofCache.get(b);
  const st = styleOf(b);
  const c = document.createElement('canvas');
  c.width = Math.ceil(b.w);
  c.height = Math.ceil(b.h);
  const g = c.getContext('2d');
  const rnd = seeded(b.seed + 0.17);
  g.fillStyle = st.base;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = st.mortar;
  g.lineWidth = 2;
  if (st.kind === 'brick') {
    for (let y = 0, row = 0; y < c.height; y += 14, row++) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(c.width, y);
      g.stroke();
      for (let x = row % 2 ? 0 : 20; x < c.width; x += 40) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + 14);
        g.stroke();
      }
    }
  } else if (st.kind === 'slab') {
    for (let x = 0; x < c.width; x += 46) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, c.height);
      g.stroke();
    }
    for (let y = 0; y < c.height; y += 46) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(c.width, y);
      g.stroke();
    }
  }
  for (let i = 0; i < (c.width * c.height) / 30; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.09)';
    g.fillRect(rnd() * c.width, rnd() * c.height, 1.5 + rnd() * 2, 1.5 + rnd() * 2);
  }
  // Parapet with an inner shadow.
  g.strokeStyle = st.rim;
  g.lineWidth = 16;
  g.strokeRect(8, 8, c.width - 16, c.height - 16);
  g.strokeStyle = 'rgba(0,0,0,.28)';
  g.lineWidth = 6;
  g.strokeRect(19, 19, c.width - 38, c.height - 38);
  // Rooftop equipment: AC units, vents, a water tank, skylights.
  const box = (w, h, fill, edge) => {
    const x = 34 + rnd() * Math.max(1, c.width - 68 - w);
    const y = 34 + rnd() * Math.max(1, c.height - 68 - h);
    g.fillStyle = 'rgba(0,0,0,.3)';
    g.fillRect(x - 6, y + 6, w, h);
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
    g.strokeStyle = edge;
    g.lineWidth = 2;
    g.strokeRect(x, y, w, h);
    return [x, y];
  };
  for (let k = 0; k < 2 + Math.floor(rnd() * 3); k++) {
    const [x, y] = box(34, 26, '#c3c3bd', '#7f7f78');
    g.fillStyle = '#3c3f44';
    g.beginPath();
    g.arc(x + 17, y + 13, 9, 0, TAU);
    g.fill();
    g.strokeStyle = '#1d1f22';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x + 9, y + 13);
    g.lineTo(x + 25, y + 13);
    g.moveTo(x + 17, y + 5);
    g.lineTo(x + 17, y + 21);
    g.stroke();
  }
  if (rnd() < 0.7) {
    const [x, y] = box(60, 40, '#2b3f5c', '#cfcfca');
    g.fillStyle = 'rgba(255,255,255,.25)';
    g.beginPath();
    g.moveTo(x + 8, y + 40);
    g.lineTo(x + 30, y);
    g.lineTo(x + 42, y);
    g.lineTo(x + 20, y + 40);
    g.fill();
    g.strokeStyle = '#cfcfca';
    g.beginPath();
    g.moveTo(x + 30, y);
    g.lineTo(x + 30, y + 40);
    g.stroke();
  }
  if (rnd() < 0.5) {
    const x = 50 + rnd() * (c.width - 100);
    const y = 50 + rnd() * (c.height - 100);
    g.fillStyle = 'rgba(0,0,0,.3)';
    g.beginPath();
    g.arc(x - 7, y + 7, 26, 0, TAU);
    g.fill();
    const gr = g.createRadialGradient(x - 8, y - 8, 4, x, y, 26);
    gr.addColorStop(0, '#b0865a');
    gr.addColorStop(1, '#5a3c22');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, 26, 0, TAU);
    g.fill();
    g.strokeStyle = '#3b2a18';
    g.lineWidth = 2;
    for (let r = 8; r < 26; r += 7) {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    }
  }
  roofCache.set(b, c);
  return c;
}

const lerp = (a, b, t) => a + (b - a) * t;
/** Point of a wall quad [base a, base b, roof b, roof a] at (u along the wall, v up the wall). */
function quadPt(q, u, v) {
  const x0 = lerp(q[0][0], q[1][0], u), y0 = lerp(q[0][1], q[1][1], u);
  const x1 = lerp(q[3][0], q[2][0], u), y1 = lerp(q[3][1], q[2][1], u);
  return [lerp(x0, x1, v), lerp(y0, y1, v)];
}

/** Buildings in pseudo-3D: walls lean away from the camera centre, the roof is projected. */
export function drawBuildings(g, camX, camY, view) {
  const list = MAP.buildings
    .filter((b) => b.x + b.w > view.x0 - 300 && b.x < view.x1 + 300 && b.y + b.h > view.y0 - 300 && b.y < view.y1 + 300)
    // Draw the buildings far from the camera first.
    .sort((a, b) => Math.hypot(b.x + b.w / 2 - camX, b.y + b.h / 2 - camY) - Math.hypot(a.x + a.w / 2 - camX, a.y + a.h / 2 - camY));
  const FLOORS = 5;
  for (const b of list) {
    const h = heightOf(b);
    const st = styleOf(b);
    const P = (x, y) => [x + (x - camX) * h, y + (y - camY) * h];
    const base = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
    const roof = base.map(([x, y]) => P(x, y));
    // Walls: one quad per side, shaded by orientation, with floors and windows.
    const shades = [0.12, -0.18, -0.32, 0.02]; // top, right, bottom, left
    for (let i = 0; i < 4; i++) {
      const q = [base[i], base[(i + 1) % 4], roof[(i + 1) % 4], roof[i]];
      g.fillStyle = st.wall;
      g.beginPath();
      g.moveTo(...q[0]);
      g.lineTo(...q[1]);
      g.lineTo(...q[2]);
      g.lineTo(...q[3]);
      g.closePath();
      g.fill();
      g.fillStyle = shades[i] > 0 ? `rgba(255,255,255,${shades[i]})` : `rgba(0,0,0,${-shades[i]})`;
      g.fill();
      const len = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
      const cols = Math.max(1, Math.floor(len / 38));
      const r = rng(b.seed * 1000 + i);
      for (let f = 0; f < FLOORS; f++)
        for (let c = 0; c < cols; c++) {
          const lit = r() < 0.14;
          const pts = [quadPt(q, (c + 0.28) / cols, (f + 0.28) / FLOORS), quadPt(q, (c + 0.72) / cols, (f + 0.28) / FLOORS), quadPt(q, (c + 0.72) / cols, (f + 0.78) / FLOORS), quadPt(q, (c + 0.28) / cols, (f + 0.78) / FLOORS)];
          g.fillStyle = lit ? '#d9c27a' : '#263040';
          g.beginPath();
          g.moveTo(...pts[0]);
          for (const pt of pts.slice(1)) g.lineTo(...pt);
          g.closePath();
          g.fill();
        }
      g.strokeStyle = 'rgba(20,24,30,.35)';
      g.lineWidth = 2;
      for (let k = 1; k < FLOORS; k++) {
        g.beginPath();
        g.moveTo(...quadPt(q, 0, k / FLOORS));
        g.lineTo(...quadPt(q, 1, k / FLOORS));
        g.stroke();
      }
    }
    const [rx, ry] = roof[0];
    g.drawImage(roofCanvas(b), rx, ry, b.w * (1 + h), b.h * (1 + h));
  }
}

/** Warm retro colour grade and vignette, in screen space. */
export function grade(g, w, h) {
  g.fillStyle = 'rgba(255,200,140,.06)';
  g.fillRect(0, 0, w, h);
  const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,.35)');
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
}
