// Sprites of "Chaos en ville", drawn with Canvas 2D: people, weapons, vehicles, wrecks, street furniture,
// fire, smoke and explosions. Everything faces +x and is centred on the origin. All art is procedural and original.

export const TAU = Math.PI * 2;
/** People are drawn a bit larger than their art units so they read well next to the cars. */
export const PED_SCALE = 1.25;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const fract = (x) => x - Math.floor(x);
export const hash = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

export function rng(seed) {
  let s = (Math.floor(seed * 9973) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function rgbOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Lighter (amount > 0) or darker (amount < 0) version of a #rrggbb colour. */
export function shade(hex, amount) {
  const f = (v) => Math.round(amount > 0 ? v + (255 - v) * amount : v * (1 + amount));
  const [r, g, b] = rgbOf(hex);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
export const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
export function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
}
export function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
}

/** Metal part with a cylinder-like shading across its width. */
export function cyl(g, x, y, w, h, base, r = 1) {
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, shade(base, 0.45));
  gr.addColorStop(0.3, shade(base, 0.1));
  gr.addColorStop(0.65, base);
  gr.addColorStop(1, shade(base, -0.6));
  g.fillStyle = gr;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.strokeStyle = shade(base, -0.75);
  g.lineWidth = 0.45;
  g.stroke();
}
/** Wooden part with grain. */
export function woodPart(g, pts) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, '#c48c52');
  gr.addColorStop(0.45, '#8a5a2f');
  gr.addColorStop(1, '#4b2c14');
  poly(g, pts);
  g.fillStyle = gr;
  g.fill();
  g.strokeStyle = '#2c190a';
  g.lineWidth = 0.45;
  g.stroke();
  g.save();
  poly(g, pts);
  g.clip();
  g.strokeStyle = 'rgba(50,25,8,.4)';
  g.lineWidth = 0.3;
  for (let i = 1; i < 4; i++) {
    const y = y0 + ((y1 - y0) * i) / 4;
    g.beginPath();
    g.moveTo(x0, y);
    g.bezierCurveTo(x0 + (x1 - x0) * 0.3, y - 0.5, x0 + (x1 - x0) * 0.6, y + 0.5, x1, y);
    g.stroke();
  }
  g.restore();
}

// ============================================================ weapons
function wPistol(g) {
  cyl(g, -1, -1.7, 13, 3.4, '#33363c', 0.8);
  g.fillStyle = 'rgba(0,0,0,.5)';
  for (let i = 0; i < 4; i++) g.fillRect(-0.4 + i * 0.8, -1.5, 0.35, 3);
  g.fillStyle = '#121315';
  g.fillRect(4, -0.8, 3.2, 1.1);
  g.fillStyle = '#c9c9c2';
  g.fillRect(10.6, -0.3, 0.7, 0.6);
  g.fillStyle = '#0a0a0b';
  circle(g, 12, 0, 0.6);
  g.fill();
}
function wSmg(g) {
  g.strokeStyle = '#2a2c31';
  g.lineWidth = 0.8;
  g.strokeRect(-10, -1.7, 8.5, 3.4);
  cyl(g, -11, -2.1, 1.6, 4.2, '#1f2024', 0.5);
  cyl(g, -2, -2.5, 15.5, 5, '#3a3d44', 1.2);
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.fillRect(1, -2.4, 0.4, 4.8);
  g.fillRect(9, -2.4, 0.4, 4.8);
  g.fillStyle = '#16171a';
  g.fillRect(5, -3.3, 2.4, 1.1);
  cyl(g, 13, -1.6, 6.5, 3.2, '#2d2f35', 0.6);
  g.fillStyle = '#0b0b0c';
  for (let i = 0; i < 3; i++) {
    circle(g, 14.4 + i * 1.8, 0, 0.55);
    g.fill();
  }
  cyl(g, 19.3, -0.8, 2.4, 1.6, '#1b1c1f', 0.3);
  g.strokeStyle = '#6a5034';
  g.lineWidth = 0.7;
  g.beginPath();
  g.moveTo(-9, 2);
  g.quadraticCurveTo(4, 5.5, 14, 1.8);
  g.stroke();
}
function wShotgun(g) {
  woodPart(g, [[-11, -2.7], [2.5, -1.9], [2.5, 1.9], [-11, 2.7]]);
  g.fillStyle = '#1b1b1d';
  g.fillRect(-11.6, -2.8, 1, 5.6);
  cyl(g, 2, -2.1, 9.5, 4.2, '#2e3035', 0.8);
  g.fillStyle = '#121315';
  g.fillRect(5, -1.2, 3.5, 1);
  cyl(g, 11, 0.2, 21, 1.9, '#24262a', 0.9);
  cyl(g, 11, -1.7, 26.5, 2, '#41444b', 0.9);
  woodPart(g, [[19, -2.4], [27.5, -2.4], [27.5, 2.6], [19, 2.6]]);
  g.strokeStyle = 'rgba(30,15,5,.6)';
  g.lineWidth = 0.35;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.moveTo(20 + i * 1.3, -2.3);
    g.lineTo(20 + i * 1.3, 2.5);
    g.stroke();
  }
  g.fillStyle = '#dcdcd4';
  g.fillRect(36.8, -1.1, 0.7, 0.7);
}
function wRocket(g, loaded = true) {
  poly(g, [[-3, -5.2], [4, -4.1], [4, 4.1], [-3, 5.2]]);
  g.fillStyle = '#2f3524';
  g.fill();
  g.strokeStyle = '#161a10';
  g.lineWidth = 0.5;
  g.stroke();
  g.fillStyle = '#0b0c08';
  g.beginPath();
  g.ellipse(-3, 0, 1.2, 4.6, 0, 0, TAU);
  g.fill();
  cyl(g, 3, -4, 40, 8, '#5a6842', 2);
  cyl(g, 10, -4.4, 2.2, 8.8, '#3e4830', 0.6);
  cyl(g, 30, -4.4, 2.2, 8.8, '#3e4830', 0.6);
  g.fillStyle = '#d6b02a';
  g.fillRect(37, -3.9, 1.3, 7.8);
  cyl(g, 17, -6.6, 7, 2.8, '#24262a', 0.6);
  g.fillStyle = '#7cc0e6';
  g.fillRect(23.3, -6.1, 0.8, 1.8);
  if (loaded) {
    const gr = g.createLinearGradient(0, -3.4, 0, 3.4);
    gr.addColorStop(0, '#a9b08f');
    gr.addColorStop(0.4, '#6f7a55');
    gr.addColorStop(1, '#323a22');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(43, -3.4);
    g.lineTo(48, -2.6);
    g.quadraticCurveTo(52.5, 0, 48, 2.6);
    g.lineTo(43, 3.4);
    g.closePath();
    g.fill();
    g.strokeStyle = '#1d2213';
    g.lineWidth = 0.45;
    g.stroke();
  }
  cyl(g, 41.5, -4.5, 2, 9, '#2c3322', 0.5);
}
/** Weapon art: where it sits in the hands (ped space), hand positions, muzzle, flash size. */
export const WEAPON_ART = {
  pistol: { draw: wPistol, at: [14, 1.4], L: [14, -0.6], R: [15.2, 3], muzzle: [26.6, 1.4], flash: 7 },
  smg: { draw: wSmg, at: [9, 4], L: [21, 3], R: [10, 5.6], muzzle: [31, 4], flash: 9 },
  shotgun: { draw: wShotgun, at: [3, 4.6], L: [25, 4.4], R: [9, 6.2], muzzle: [40.5, 3.8], flash: 12 },
  rocket: { draw: wRocket, at: [-14, 9], L: [16, 5.2], R: [4, 12.6], muzzle: [38, 9], flash: 15, back: [-17, 9] },
};

export function muzzleFlash(g, x, y, size, seed) {
  const r = rng(seed);
  g.save();
  g.translate(x, y);
  g.globalCompositeOperation = 'lighter';
  const gl = g.createRadialGradient(size * 0.3, 0, 0, size * 0.3, 0, size * 1.8);
  gl.addColorStop(0, 'rgba(255,220,140,.5)');
  gl.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = gl;
  circle(g, size * 0.3, 0, size * 1.8);
  g.fill();
  g.beginPath();
  g.moveTo(0, 0);
  const n = 7;
  for (let i = 0; i <= n * 2; i++) {
    const a = -Math.PI / 2 + (i / (n * 2)) * Math.PI;
    const rad = i % 2 ? size * 0.3 : size * (0.55 + r() * 0.6) * (Math.abs(a) < 0.4 ? 1.7 : 1);
    g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  g.closePath();
  const fg = g.createRadialGradient(0, 0, 0, 0, 0, size * 1.7);
  fg.addColorStop(0, '#fffbe6');
  fg.addColorStop(0.35, '#ffd35a');
  fg.addColorStop(1, 'rgba(255,100,0,0)');
  g.fillStyle = fg;
  g.fill();
  g.restore();
}

// ============================================================ people
const SKINS = ['#e8b894', '#c98e66', '#8f5c3c', '#f1cfae', '#d9a57c'];
const HAIRS = ['#1d1611', '#4a2f1d', '#b78b52', '#2a2a2a', '#7a3b1e', '#d8d2c4'];
const PANTS = ['#2c2f3a', '#3a3f4f', '#1b1b1f', '#4a4237', '#2f3b52'];
const SHOES = ['#151515', '#3a2414', '#e8e8e8', '#262a33'];
// Passers-by wear muted colours so the players stand out.
const DULL = ['#8a7d66', '#6e7072', '#5d6650', '#3f4a5c', '#7a6a58', '#9a958a', '#4d4a45', '#6b5a4a'];
const HATS = ['#2a2d33', '#5a4632', '#3f4a5c'];

/** Look of a player: jacket in the avatar colour, the rest derived from the id. */
export function playerLook(id, color) {
  const h = [...String(id)].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return {
    jacket: isHex(color) ? color : '#4dabf7',
    pants: PANTS[h % PANTS.length],
    skin: SKINS[(h >>> 3) % SKINS.length],
    hair: HAIRS[(h >>> 6) % HAIRS.length],
    shoes: SHOES[(h >>> 9) % SHOES.length],
  };
}
/** Police officer: dark blue uniform and cap. */
export function officerLook(n) {
  return { jacket: '#24406e', pants: '#1a2440', skin: SKINS[n % SKINS.length], hair: HAIRS[0], shoes: '#111111', hat: '#16223d' };
}
/** Look of a passer-by from its server-side look number. */
export function pedLook(n) {
  return {
    jacket: DULL[n % DULL.length],
    pants: PANTS[(n >>> 2) % PANTS.length],
    skin: SKINS[(n >>> 4) % SKINS.length],
    hair: HAIRS[(n >>> 5) % HAIRS.length],
    shoes: SHOES[(n >>> 7) % SHOES.length],
    hat: n % 5 === 0 ? HATS[(n >>> 3) % HATS.length] : null,
  };
}

function limb(g, ax, ay, bx, by, bend, w, col) {
  const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  const ex = mx + (-dy / len) * bend, ey = my + (dx / len) * bend;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = shade(col, -0.6);
  g.lineWidth = w + 1.5;
  g.beginPath();
  g.moveTo(ax, ay);
  g.lineTo(ex, ey);
  g.lineTo(bx, by);
  g.stroke();
  g.strokeStyle = col;
  g.lineWidth = w;
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.16)';
  g.lineWidth = w * 0.35;
  g.beginPath();
  g.moveTo(ax, ay - w * 0.2);
  g.lineTo(ex, ey - w * 0.2);
  g.stroke();
}
function hand(g, p, x, y) {
  g.fillStyle = p.skin;
  g.strokeStyle = shade(p.skin, -0.6);
  g.lineWidth = 0.6;
  circle(g, x, y, 2.3);
  g.fill();
  g.stroke();
}
function drawHead(g, p) {
  g.fillStyle = 'rgba(0,0,0,.28)';
  g.beginPath();
  g.ellipse(-0.5, 1.4, 6, 5.6, 0, 0, TAU);
  g.fill();
  g.fillStyle = p.skin;
  g.beginPath();
  g.ellipse(0.8, -5, 1.3, 1.1, 0, 0, TAU);
  g.ellipse(0.8, 5, 1.3, 1.1, 0, 0, TAU);
  g.fill();
  const hg = g.createRadialGradient(-0.5, -2, 0.5, 1, 0, 6);
  hg.addColorStop(0, shade(p.skin, 0.2));
  hg.addColorStop(1, shade(p.skin, -0.2));
  g.fillStyle = hg;
  circle(g, 1.2, 0, 5.3);
  g.fill();
  g.fillStyle = shade(p.skin, -0.25);
  g.beginPath();
  g.ellipse(6.3, 0, 1.2, 1.4, 0, 0, TAU);
  g.fill();
  if (p.hat) {
    g.fillStyle = shade(p.hat, -0.2);
    g.beginPath();
    g.ellipse(5, 0, 3.2, 4.8, 0, -Math.PI / 2, Math.PI / 2);
    g.fill();
    const cg = g.createRadialGradient(-1, -2, 0.5, 0.8, 0, 6);
    cg.addColorStop(0, shade(p.hat, 0.35));
    cg.addColorStop(1, shade(p.hat, -0.35));
    g.fillStyle = cg;
    circle(g, 0.8, 0, 5.4);
    g.fill();
  } else {
    const hr = g.createRadialGradient(-1.5, -2.2, 0.4, 0.5, 0, 6);
    hr.addColorStop(0, shade(p.hair, 0.35));
    hr.addColorStop(1, shade(p.hair, -0.3));
    g.fillStyle = hr;
    g.beginPath();
    g.arc(0.7, 0, 5.4, Math.PI * 0.38, Math.PI * 1.62);
    g.quadraticCurveTo(5.2, 0, 0.7 + 5.4 * Math.cos(Math.PI * 0.38), 5.4 * Math.sin(Math.PI * 0.38));
    g.fill();
  }
  g.strokeStyle = 'rgba(0,0,0,.45)';
  g.lineWidth = 0.6;
  circle(g, 1, 0, 5.5);
  g.stroke();
}

/**
 * A person seen from above, facing +x.
 * @param {object} p look: { jacket, pants, skin, hair, shoes, hat }
 * @param {object} s state: { phase, moving, weapon, firing, loaded, seed }
 */
export function drawPed(g, p, s) {
  const sw = s.moving ? Math.sin(s.phase) : 0;
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.beginPath();
  g.ellipse(-4, 5, 9, 14, 0, 0, TAU);
  g.fill();
  if (s.moving)
    for (const side of [-1, 1]) {
      const fx = sw * side * 9;
      limb(g, -1, side * 4.5, fx, side * 5.2, 0, 4.6, p.pants);
      g.fillStyle = p.shoes;
      g.beginPath();
      g.ellipse(fx + 1.5, side * 5.2, 3.6, 2.5, 0, 0, TAU);
      g.fill();
    }
  g.save();
  g.rotate(-sw * 0.12);
  const W = s.weapon && WEAPON_ART[s.weapon] ? WEAPON_ART[s.weapon] : null;
  const tg = g.createLinearGradient(-6, -13, 5, 13);
  tg.addColorStop(0, shade(p.jacket, 0.3));
  tg.addColorStop(0.5, p.jacket);
  tg.addColorStop(1, shade(p.jacket, -0.45));
  g.fillStyle = tg;
  g.strokeStyle = shade(p.jacket, -0.65);
  g.lineWidth = 1.2;
  g.beginPath();
  g.ellipse(-1.5, 0, 6.8, 13, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,.14)';
  g.beginPath();
  g.ellipse(-2.5, -6.5, 3.2, 4.2, 0.2, 0, TAU);
  g.fill();
  g.fillStyle = shade(p.jacket, -0.25);
  g.beginPath();
  g.ellipse(1, 0, 3.5, 6.5, 0, 0, TAU);
  g.fill();
  const hL = W ? W.L : [-sw * 8 + 2, -13.5];
  const hR = W ? W.R : [sw * 8 + 2, 13.5];
  limb(g, -1, -10.5, hL[0], hL[1], W ? -3.5 : -1.2, 4.2, p.jacket);
  limb(g, -1, 10.5, hR[0], hR[1], W ? 3 : 1.2, 4.2, p.jacket);
  if (W) {
    g.save();
    g.translate(W.at[0], W.at[1]);
    W.draw(g, s.loaded !== false);
    g.restore();
  }
  hand(g, p, hL[0], hL[1]);
  hand(g, p, hR[0], hR[1]);
  drawHead(g, p);
  if (W && s.firing) {
    muzzleFlash(g, W.muzzle[0], W.muzzle[1], W.flash, s.seed || 1);
    if (W.back) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      const gr = g.createRadialGradient(W.back[0], W.back[1], 0, W.back[0] - 8, W.back[1], 22);
      gr.addColorStop(0, 'rgba(255,230,160,.9)');
      gr.addColorStop(1, 'rgba(255,120,20,0)');
      g.fillStyle = gr;
      circle(g, W.back[0] - 6, W.back[1], 22);
      g.fill();
      g.restore();
    }
  }
  g.restore();
}

/** Pool of blood that spreads for 4 s. */
export function bloodPool(g, age, seed) {
  const k = easeOut(age / 4);
  if (k <= 0.01) return;
  const r = rng(seed);
  const blobs = [];
  for (let i = 0; i < 9; i++) {
    const a = r() * TAU, d = r() * 16;
    blobs.push([Math.cos(a) * d * k, Math.sin(a) * d * k * 0.85, (10 + r() * 12) * k, (8 + r() * 9) * k, r() * TAU]);
  }
  for (const [col, grow] of [['#3a0407', 1.8], ['#6a0a10', 0], ['#82121a', -3]]) {
    g.fillStyle = col;
    for (const b of blobs) {
      g.beginPath();
      g.ellipse(b[0], b[1], Math.max(0.5, b[2] + grow * k), Math.max(0.5, b[3] + grow * k), b[4], 0, TAU);
      g.fill();
    }
  }
  g.fillStyle = 'rgba(255,200,200,.28)';
  for (let i = 0; i < 3; i++) {
    const b = blobs[i];
    g.beginPath();
    g.ellipse(b[0] - 3 * k, b[1] - 3 * k, 3.5 * k, 1.4 * k, -0.5, 0, TAU);
    g.fill();
  }
  const sp = rng(seed + 1);
  g.fillStyle = '#5e080d';
  for (let i = 0; i < 12; i++) {
    const a = sp() * TAU, d = (26 + sp() * 16) * k;
    circle(g, Math.cos(a) * d, Math.sin(a) * d, 0.8 + sp() * 1.4);
    g.fill();
  }
}
const CORPSE = [
  { legs: [[-23, -9], [-22, 9]], arms: [[13, -21], [-6, 22]], up: true },
  { legs: [[-23, -3], [-16, 13]], arms: [[17, -12], [14, 13]], up: false },
  { legs: [[-17, -13], [-22, 2]], arms: [[-3, -20], [17, 9]], up: true },
];
/** Body lying on the ground, head toward +x, in a pool that spreads with age (seconds). */
export function drawCorpse(g, p, age, seed, variant, weapon) {
  const V = CORPSE[variant % 3];
  g.save();
  g.translate(2, 0);
  bloodPool(g, age, seed);
  g.restore();
  if (weapon && WEAPON_ART[weapon]) {
    g.save();
    g.translate(-4, 22);
    g.rotate(2.6);
    WEAPON_ART[weapon].draw(g, false);
    g.restore();
  }
  V.legs.forEach((f, i) => {
    const side = i ? 1 : -1;
    limb(g, -7, side * 4, f[0], f[1], side * 2.5, 5, p.pants);
    g.fillStyle = p.shoes;
    g.beginPath();
    g.ellipse(f[0] - 1.5, f[1], 3.6, 2.6, Math.atan2(f[1] - side * 4, f[0] + 7), 0, TAU);
    g.fill();
  });
  V.arms.forEach((h, i) => {
    const side = i ? 1 : -1;
    limb(g, 3, side * 10, h[0], h[1], -side * 3, 4.3, p.jacket);
    hand(g, p, h[0], h[1]);
  });
  const tg = g.createLinearGradient(-8, -12, 6, 12);
  tg.addColorStop(0, shade(p.jacket, 0.2));
  tg.addColorStop(1, shade(p.jacket, -0.45));
  g.fillStyle = tg;
  g.strokeStyle = shade(p.jacket, -0.65);
  g.lineWidth = 1.2;
  g.beginPath();
  g.ellipse(-1.5, 0, 9, 12.5, 0, 0, TAU);
  g.fill();
  g.stroke();
  if (V.up) {
    g.fillStyle = '#d6d0c2';
    g.beginPath();
    g.roundRect(-9, -2.6, 16, 5.2, 2);
    g.fill();
    g.fillStyle = 'rgba(110,10,16,.9)';
    g.beginPath();
    g.ellipse(-1, 0.5, 4.5, 3.6, 0.3, 0, TAU);
    g.fill();
  } else {
    g.strokeStyle = 'rgba(0,0,0,.3)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(-10, 0);
    g.lineTo(6, 0);
    g.stroke();
    g.fillStyle = 'rgba(110,10,16,.85)';
    g.beginPath();
    g.ellipse(-3, -3, 3.5, 2.8, 0.6, 0, TAU);
    g.fill();
  }
  const hx = 12.5, hy = variant % 3 === 2 ? 3 : -1;
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.beginPath();
  g.ellipse(hx - 1, hy + 1.5, 6, 5.5, 0, 0, TAU);
  g.fill();
  g.fillStyle = p.skin;
  circle(g, hx, hy, 5.3);
  g.fill();
  if (V.up) {
    g.fillStyle = p.hat || p.hair;
    g.beginPath();
    g.arc(hx, hy, 5.5, -Math.PI * 0.45, Math.PI * 0.45);
    g.quadraticCurveTo(hx + 2.5, hy, hx + 5.5 * Math.cos(-Math.PI * 0.45), hy + 5.5 * Math.sin(-Math.PI * 0.45));
    g.fill();
    g.strokeStyle = '#2a1a14';
    g.lineWidth = 0.7;
    for (const s of [-2, 2]) {
      g.beginPath();
      g.moveTo(hx - 0.3, hy + s - 0.9);
      g.lineTo(hx - 0.3, hy + s + 0.9);
      g.stroke();
    }
  } else {
    const hr = g.createRadialGradient(hx - 1.5, hy - 2, 0.4, hx, hy, 6);
    hr.addColorStop(0, shade(p.hat || p.hair, 0.3));
    hr.addColorStop(1, shade(p.hat || p.hair, -0.3));
    g.fillStyle = hr;
    circle(g, hx + 0.4, hy, 5);
    g.fill();
  }
  g.strokeStyle = 'rgba(0,0,0,.45)';
  g.lineWidth = 0.6;
  circle(g, hx, hy, 5.5);
  g.stroke();
}

// ============================================================ vehicles
function glass(g, pts, st, refl = true) {
  poly(g, pts);
  if (st.wreck) {
    g.fillStyle = '#100d0c';
    g.fill();
    return;
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, '#121a2a');
  gr.addColorStop(0.6, '#2b3f5c');
  gr.addColorStop(1, '#5d7ea6');
  g.fillStyle = gr;
  g.fill();
  if (refl) {
    g.save();
    poly(g, pts);
    g.clip();
    const w = x1 - x0;
    g.fillStyle = 'rgba(255,255,255,.22)';
    g.beginPath();
    g.moveTo(x0 + w * 0.15, y1);
    g.lineTo(x0 + w * 0.55, y0);
    g.lineTo(x0 + w * 0.75, y0);
    g.lineTo(x0 + w * 0.35, y1);
    g.fill();
    g.restore();
  }
  g.strokeStyle = 'rgba(0,0,0,.6)';
  g.lineWidth = 0.6;
  poly(g, pts);
  g.stroke();
}
function roofPanel(g, x0, x1, hw, c, st, r = 3) {
  const gr = g.createLinearGradient(0, -hw, 0, hw);
  gr.addColorStop(0, shade(c, 0.32));
  gr.addColorStop(0.5, shade(c, 0.1));
  gr.addColorStop(1, shade(c, -0.2));
  g.fillStyle = gr;
  g.beginPath();
  g.roundRect(x0, -hw, x1 - x0, hw * 2, r);
  g.fill();
  g.strokeStyle = shade(c, -0.5);
  g.lineWidth = 0.6;
  g.stroke();
  if (!st.wreck) {
    g.fillStyle = 'rgba(255,255,255,.2)';
    g.beginPath();
    g.ellipse(x0 + (x1 - x0) * 0.4, -hw * 0.45, (x1 - x0) * 0.32, hw * 0.22, 0, 0, TAU);
    g.fill();
  }
}
function cabin(g, m, c, st, o) {
  const W = m.W, hw = o.hw ?? W - 6.5;
  g.fillStyle = st.wreck ? '#100d0c' : '#1a2232';
  const sx0 = o.rw ? o.rw[0] + 2 : o.roof[0], sx1 = o.ws[0] + 1;
  g.beginPath();
  g.roundRect(sx0, -hw - 2.2, sx1 - sx0, 2.4, 1);
  g.roundRect(sx0, hw - 0.2, sx1 - sx0, 2.4, 1);
  g.fill();
  glass(g, [[o.ws[0], -hw], [o.ws[1], -(W - 4)], [o.ws[1], W - 4], [o.ws[0], hw]], st);
  if (o.rw) glass(g, [[o.rw[1], -hw], [o.rw[0], -(W - 4.5)], [o.rw[0], W - 4.5], [o.rw[1], hw]], st, false);
  roofPanel(g, o.roof[0], o.roof[1], hw, c, st);
}
function hood(g, m, x0, x1) {
  const W = m.W;
  g.lineWidth = 0.7;
  g.strokeStyle = 'rgba(0,0,0,.22)';
  g.beginPath();
  g.moveTo(x0, -W * 0.45);
  g.lineTo(x1, -W * 0.38);
  g.moveTo(x0, W * 0.45);
  g.lineTo(x1, W * 0.38);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.16)';
  g.beginPath();
  g.moveTo(x0, -W * 0.45 - 0.8);
  g.lineTo(x1, -W * 0.38 - 0.8);
  g.stroke();
}
function lamps(g, m, st, o = {}) {
  if (st.wreck) return;
  const L = m.L, W = m.W, h = o.h ?? 5;
  g.fillStyle = '#fff6cf';
  g.beginPath();
  g.roundRect(L - 3.6, -W + 2.6, 2.6, h, 1);
  g.roundRect(L - 3.6, W - 2.6 - h, 2.6, h, 1);
  g.fill();
  g.fillStyle = '#f0a33a';
  g.fillRect(L - 3.2, -W + 2.6 + h, 1.8, 1.6);
  g.fillRect(L - 3.2, W - 4.2 - h, 1.8, 1.6);
  g.fillStyle = '#b3141f';
  g.beginPath();
  g.roundRect(-L + 1, -W + 2.6, 2.2, h, 0.8);
  g.roundRect(-L + 1, W - 2.6 - h, 2.2, h, 0.8);
  g.fill();
}
function bumpers(g, m, st) {
  const L = m.L, W = m.W;
  for (const x of [L - 1.2, -L - 0.8]) {
    if (st.wreck) g.fillStyle = '#4b4541';
    else {
      const gr = g.createLinearGradient(0, -W, 0, W);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.5, '#d2d2cc');
      gr.addColorStop(1, '#6d6d6a');
      g.fillStyle = gr;
    }
    g.beginPath();
    g.roundRect(x, -W + 4, 2, 2 * W - 8, 1);
    g.fill();
  }
}
function mirrors(g, m, c, x) {
  g.fillStyle = shade(c, -0.25);
  g.beginPath();
  g.roundRect(x, -m.W - 2.2, 3, 2.4, 0.8);
  g.roundRect(x, m.W - 0.2, 3, 2.4, 0.8);
  g.fill();
}
function lightbar(g, x, hw, st, len = 5) {
  g.fillStyle = '#1a1b1f';
  g.beginPath();
  g.roundRect(x, -hw, len, hw * 2, 1.2);
  g.fill();
  const on = !st.wreck && st.siren, ph = Math.floor((st.t || 0) * 6) % 2;
  g.fillStyle = on && ph ? '#ff3344' : '#7a1820';
  g.fillRect(x + 0.8, -hw + 0.8, len - 1.6, hw - 1.4);
  g.fillStyle = on && !ph ? '#4d86ff' : '#1b2a6b';
  g.fillRect(x + 0.8, 0.6, len - 1.6, hw - 1.4);
  if (on) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const cy = ph ? -hw / 2 : hw / 2;
    const gr = g.createRadialGradient(x + len / 2, cy, 0, x + len / 2, cy, 46);
    gr.addColorStop(0, ph ? 'rgba(255,60,70,.55)' : 'rgba(70,120,255,.55)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    circle(g, x + len / 2, cy, 46);
    g.fill();
    g.restore();
  }
}
function sedanBody(o) {
  return (g, m, c, st) => {
    if (o.before) o.before(g, m, c, st);
    hood(g, m, o.ws[1] + 2, m.L - 4);
    if (o.rw) {
      g.strokeStyle = 'rgba(0,0,0,.28)';
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(o.rw[0] - 2, -m.W + 4);
      g.lineTo(o.rw[0] - 2, m.W - 4);
      g.stroke();
    }
    cabin(g, m, c, st, o);
    if (o.after) o.after(g, m, c, st);
    lamps(g, m, st, { h: o.lampH });
    bumpers(g, m, st);
    mirrors(g, m, c, o.ws[1] - 3.5);
  };
}
const SEDAN = { L: 50, W: 21, rf: 9, rr: 8, axles: [0.62, -0.62], wheel: 7.5 };
const SEDAN_CAB = { ws: [10, 23], roof: [-21, 10], rw: [-33, -21] };

/** The 12 vehicle models. L and W are half length and half width. `paint` forces a livery colour. */
export const MODELS = {
  compact: { label: 'Citadine', L: 38, W: 19, rf: 10, rr: 8, axles: [0.6, -0.62], wheel: 6, draw: sedanBody({ ws: [5, 15], roof: [-17, 5], rw: [-26, -17] }) },
  sedan: { label: 'Berline', ...SEDAN, draw: sedanBody(SEDAN_CAB) },
  taxi: {
    label: 'Taxi',
    ...SEDAN,
    paint: '#f0b51c',
    draw: sedanBody({
      ...SEDAN_CAB,
      before: (g, m) => {
        for (const sy of [-1, 1])
          for (let i = 0; i < 14; i++) {
            g.fillStyle = i % 2 ? '#151515' : '#f5f5f0';
            g.fillRect(-28 + i * 4, sy < 0 ? -m.W + 3 : m.W - 5.4, 4, 2.4);
          }
      },
      after: (g, m, c, st) => {
        const gr = g.createLinearGradient(0, -5, 0, 5);
        gr.addColorStop(0, '#fff8dc');
        gr.addColorStop(1, '#c9b27a');
        g.fillStyle = st.wreck ? '#2a2420' : gr;
        g.beginPath();
        g.roundRect(-9, -5, 8, 10, 1.2);
        g.fill();
        g.strokeStyle = '#3a2d10';
        g.lineWidth = 0.6;
        g.stroke();
        g.fillStyle = '#3a2d10';
        g.fillRect(-6, -3, 2, 6);
      },
    }),
  },
  police: {
    label: 'Police',
    ...SEDAN,
    paint: '#f4f4f2',
    siren: true,
    draw: sedanBody({
      ...SEDAN_CAB,
      before: (g, m) => {
        const L = m.L, W = m.W;
        g.fillStyle = '#17181c';
        g.beginPath();
        g.roundRect(24, -W + 2.6, L - 2.6 - 24, 2 * (W - 2.6), [0, m.rf - 2, m.rf - 2, 0]);
        g.fill();
        g.beginPath();
        g.roundRect(-L + 2.6, -W + 2.6, -34 + L - 2.6, 2 * (W - 2.6), [m.rr - 2, 0, 0, m.rr - 2]);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,.12)';
        g.fillRect(26, -W + 4, L - 30, 3);
      },
      after: (g, m, c, st) => lightbar(g, -8, 13.5, st, 6),
    }),
  },
  sport: {
    label: 'Sportive',
    L: 48, W: 21, rf: 15, rr: 9, axles: [0.64, -0.6], wheel: 7.5,
    draw: sedanBody({
      ws: [-1, 14], roof: [-16, -1], rw: [-26, -16], hw: 12.5, lampH: 3.5,
      before: (g, m) => {
        g.fillStyle = 'rgba(255,255,255,.88)';
        g.fillRect(-m.L + 3, -4, 2 * m.L - 6, 2.4);
        g.fillRect(-m.L + 3, 1.6, 2 * m.L - 6, 2.4);
      },
      after: (g, m) => {
        g.fillStyle = '#0d0d0f';
        for (const y of [-9, 7]) for (let i = 0; i < 3; i++) g.fillRect(22 + i * 4, y, 2.2, 2);
        g.fillStyle = '#151619';
        g.beginPath();
        g.roundRect(-m.L - 1.5, -m.W + 0.5, 5, 2 * m.W - 1, 1);
        g.fill();
      },
    }),
  },
  muscle: {
    label: 'Muscle car',
    L: 54, W: 23, rf: 6, rr: 6, axles: [0.62, -0.62], wheel: 8,
    draw: sedanBody({
      ws: [6, 18], roof: [-15, 6], rw: [-26, -15], hw: 15.5,
      before: (g, m) => {
        g.fillStyle = 'rgba(12,12,14,.88)';
        g.fillRect(-m.L + 3, -5.5, 2 * m.L - 6, 3);
        g.fillRect(-m.L + 3, 2.5, 2 * m.L - 6, 3);
      },
      after: (g, m, c) => {
        cyl(g, 26, -5, 13, 10, c, 2);
        g.fillStyle = '#0c0c0c';
        g.beginPath();
        g.roundRect(36.5, -3.4, 2.6, 6.8, 1);
        g.fill();
      },
    }),
  },
  limo: {
    label: 'Limousine',
    L: 74, W: 22, rf: 9, rr: 8, axles: [0.7, -0.7], wheel: 7.5,
    paint: '#15161b',
    draw: sedanBody({
      ws: [34, 46], roof: [-48, 34], rw: [-58, -48], hw: 14.5,
      after: (g, m, c, st) => {
        g.strokeStyle = 'rgba(0,0,0,.45)';
        g.lineWidth = 0.8;
        for (const x of [-22, 6]) {
          g.beginPath();
          g.moveTo(x, -14);
          g.lineTo(x, 14);
          g.stroke();
        }
        glass(g, [[-16, -6], [-2, -6], [-2, 6], [-16, 6]], st);
      },
    }),
  },
  pickup: {
    label: 'Pick-up',
    L: 54, W: 23, rf: 7, rr: 3, axles: [0.62, -0.6], wheel: 8,
    draw(g, m, c, st) {
      const L = m.L, W = m.W;
      g.fillStyle = shade(c, -0.62);
      g.beginPath();
      g.roundRect(-L + 3, -W + 3.4, L - 10, 2 * W - 6.8, 1.5);
      g.fill();
      g.strokeStyle = shade(c, -0.35);
      g.lineWidth = 1;
      for (let y = -W + 7; y < W - 5; y += 4.2) {
        g.beginPath();
        g.moveTo(-L + 4, y);
        g.lineTo(-8, y);
        g.stroke();
      }
      if (!st.wreck) {
        woodPart(g, [[-46, -14], [-34, -14], [-34, -2], [-46, -2]]);
        g.fillStyle = '#141414';
        circle(g, -24, 7, 6);
        g.fill();
        g.fillStyle = '#8b8b8b';
        circle(g, -24, 7, 2.6);
        g.fill();
      }
      g.fillStyle = '#1c1d20';
      g.fillRect(-8.5, -W + 3, 2.2, 2 * W - 6);
      hood(g, m, 30, L - 4);
      cabin(g, m, c, st, { ws: [16, 28], roof: [0, 16], rw: [-5, 0], hw: 15.5 });
      lamps(g, m, st);
      bumpers(g, m, st);
      mirrors(g, m, c, 24);
    },
  },
  van: {
    label: 'Camionnette',
    L: 56, W: 24, rf: 10, rr: 3, axles: [0.66, -0.62], wheel: 8,
    draw(g, m, c, st) {
      const L = m.L, W = m.W;
      hood(g, m, 45, L - 4);
      roofPanel(g, -L + 2.5, 31, W - 3.6, c, st, 2);
      g.strokeStyle = 'rgba(0,0,0,.16)';
      g.lineWidth = 0.8;
      for (let x = -L + 9; x < 30; x += 7) {
        g.beginPath();
        g.moveTo(x, -W + 4);
        g.lineTo(x, W - 4);
        g.stroke();
      }
      cyl(g, -22, -5, 10, 10, '#9a9a96', 1.5);
      g.fillStyle = '#c0392b';
      g.fillRect(-L + 3, -W + 2.6, L + 28, 1.6);
      g.fillRect(-L + 3, W - 4.2, L + 28, 1.6);
      glass(g, [[32, -W + 5], [44, -W + 4], [44, W - 4], [32, W - 5]], st);
      lamps(g, m, st);
      bumpers(g, m, st);
      mirrors(g, m, c, 40);
    },
  },
  ambulance: {
    label: 'Ambulance',
    L: 62, W: 26, rf: 9, rr: 3, axles: [0.66, -0.62], wheel: 8.5,
    paint: '#f3f3ef',
    siren: true,
    draw(g, m, c, st) {
      const L = m.L, W = m.W;
      hood(g, m, 52, L - 4);
      glass(g, [[39, -W + 6], [51, -W + 4.5], [51, W - 4.5], [39, W - 6]], st);
      roofPanel(g, 30, 39, W - 6, c, st, 2);
      const bx0 = -L + 1.2, bx1 = 31;
      const gr = g.createLinearGradient(0, -W, 0, W);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.6, '#ecece6');
      gr.addColorStop(1, '#b9b9b2');
      g.fillStyle = gr;
      g.beginPath();
      g.roundRect(bx0, -W + 0.6, bx1 - bx0, 2 * W - 1.2, 2.5);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,.5)';
      g.lineWidth = 0.8;
      g.stroke();
      g.fillStyle = '#c8202e';
      g.fillRect(bx0 + 1, -W + 2.2, bx1 - bx0 - 2, 2.6);
      g.fillRect(bx0 + 1, W - 4.8, bx1 - bx0 - 2, 2.6);
      g.fillRect(-22, -2.6, 18, 5.2);
      g.fillRect(-15.6, -9, 5.2, 18);
      cyl(g, -50, -10, 7, 7, '#b0b0aa', 1);
      cyl(g, -50, 4, 7, 7, '#b0b0aa', 1);
      lightbar(g, 24, W - 6, st, 5);
      lamps(g, m, st);
      bumpers(g, m, st);
      mirrors(g, m, c, 46);
    },
  },
  firetruck: {
    label: 'Pompiers',
    L: 88, W: 27, rf: 8, rr: 3, axles: [0.74, -0.42, -0.7], wheel: 9,
    paint: '#b3121b',
    siren: true,
    draw(g, m, c, st) {
      const L = m.L, W = m.W;
      hood(g, m, 81, L - 3);
      glass(g, [[68, -W + 6], [80, -W + 4.5], [80, W - 4.5], [68, W - 6]], st);
      roofPanel(g, 48, 68, W - 6, c, st, 2);
      lightbar(g, 61, W - 7, st, 5);
      const bx0 = -L + 1.5, bx1 = 46;
      g.fillStyle = shade(c, -0.08);
      g.beginPath();
      g.roundRect(bx0, -W + 1, bx1 - bx0, 2 * W - 2, 2);
      g.fill();
      for (let x = bx0 + 2; x < bx1 - 14; x += 16) {
        g.fillStyle = shade(c, 0.14);
        g.fillRect(x, -W + 2, 14, 5);
        g.fillRect(x, W - 7, 14, 5);
        g.fillStyle = '#d8d8d2';
        g.fillRect(x + 5, -W + 4, 4, 0.8);
        g.fillRect(x + 5, W - 4.8, 4, 0.8);
      }
      g.fillStyle = '#8d8f93';
      g.fillRect(bx0 + 2, -W + 8, bx1 - bx0 - 4, 2 * W - 16);
      g.fillStyle = '#55585e';
      circle(g, -66, 0, 11);
      g.fill();
      g.fillStyle = '#e0b52a';
      circle(g, 30, -13, 4);
      circle(g, 30, 13, 4);
      g.fill();
      cyl(g, -84, -8, 140, 2.6, '#c9ccd1', 1);
      cyl(g, -84, 5.4, 140, 2.6, '#c9ccd1', 1);
      g.fillStyle = '#a8abb0';
      for (let x = -82; x < 55; x += 5) g.fillRect(x, -5.6, 1.2, 11.2);
      lamps(g, m, st);
      bumpers(g, m, st);
      mirrors(g, m, c, 74);
    },
  },
  bus: {
    label: 'Bus',
    L: 98, W: 27, rf: 7, rr: 6, axles: [0.66, -0.58], wheel: 9,
    draw(g, m, c, st) {
      const W = m.W;
      g.fillStyle = st.wreck ? '#100d0c' : '#1a2232';
      g.fillRect(-90, -W + 2.6, 174, 3);
      g.fillRect(-90, W - 5.6, 174, 3);
      roofPanel(g, -94, 86, W - 6, '#e2e0d8', st, 3);
      for (const x of [10, -52]) {
        cyl(g, x, -11, 26, 22, '#b9bbbd', 2);
        g.fillStyle = '#4a4d52';
        circle(g, x + 7, 0, 5);
        circle(g, x + 19, 0, 5);
        g.fill();
      }
      g.fillStyle = '#8f9294';
      g.fillRect(52, -4, 8, 8);
      g.fillRect(-80, -4, 8, 8);
      g.fillStyle = c;
      g.fillRect(-94, -W + 6, 180, 2);
      g.fillRect(-94, W - 8, 180, 2);
      glass(g, [[86, -W + 4], [94, -W + 3.5], [94, W - 3.5], [86, W - 4]], st);
      g.fillStyle = '#111';
      g.fillRect(84, -8, 2, 16);
      if (!st.wreck) {
        g.fillStyle = '#ffb000';
        g.fillRect(84.4, -6, 1.2, 12);
      }
      lamps(g, m, st, { h: 4 });
      bumpers(g, m, st);
      mirrors(g, m, c, 91);
    },
  },
};
// Jet ski: no wheels, a pointed hull, a long seat and handlebars. Added after the 12 road models.
MODELS.jetski = {
  label: 'Jet-ski',
  L: 26, W: 11, rf: 11, rr: 4, axles: [], wheel: 0,
  draw(g, m, c, st) {
    g.fillStyle = st.wreck ? '#1a1615' : '#f2f2ee';
    g.beginPath();
    g.moveTo(26, 0);
    g.quadraticCurveTo(14, -10, 2, -9);
    g.lineTo(2, 9);
    g.quadraticCurveTo(14, 10, 26, 0);
    g.fill();
    g.fillStyle = shade(c, 0.2);
    g.beginPath();
    g.moveTo(24, 0);
    g.quadraticCurveTo(14, -6, 6, -5.5);
    g.lineTo(6, 5.5);
    g.quadraticCurveTo(14, 6, 24, 0);
    g.fill();
    glass(g, [[6, -5], [11, -4], [11, 4], [6, 5]], st, false);
    g.fillStyle = '#1b1c20';
    g.beginPath();
    g.roundRect(-20, -4.5, 24, 9, 4);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.18)';
    g.fillRect(-18, -3.5, 20, 1.5);
    g.strokeStyle = '#2b2d33';
    g.lineWidth = 2.4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(5, -8);
    g.lineTo(5, 8);
    g.stroke();
    g.fillStyle = '#2b2d33';
    g.fillRect(-25, -8, 3, 16);
  },
};

/** Body paints for vehicles without a forced livery (indexed by the server colour number). */
export const CAR_PAINTS = ['#8c1c24', '#1d3557', '#e7e3d6', '#2f5d5a', '#556b2f', '#c9a227', '#5f6670', '#3f7fbf', '#d9472b'];

function charred(g, m, seed) {
  const { L, W } = m;
  const r = rng(seed);
  g.save();
  g.beginPath();
  g.roundRect(-L - 1, -W - 1, 2 * L + 2, 2 * W + 2, [m.rr, m.rf, m.rf, m.rr]);
  g.clip();
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = 'rgb(58,52,48)';
  g.fillRect(-L - 2, -W - 2, 2 * L + 4, 2 * W + 4);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(62,58,55,.45)';
  g.fillRect(-L - 2, -W - 2, 2 * L + 4, 2 * W + 4);
  const n = Math.round(L / 4);
  for (let k = 0; k < n; k++) {
    g.fillStyle = `rgba(${(95 + r() * 30) | 0},${(45 + r() * 15) | 0},22,${0.25 + r() * 0.25})`;
    g.beginPath();
    g.ellipse(-L + r() * 2 * L, -W + r() * 2 * W, 1 + r() * 3.5, 1 + r() * 2.5, r() * 3, 0, TAU);
    g.fill();
  }
  for (let k = 0; k < n / 2; k++) {
    const x = -L + r() * 2 * L, y = -W + r() * 2 * W, rad = 5 + r() * 12;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(0,0,0,.65)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    circle(g, x, y, rad);
    g.fill();
  }
  g.strokeStyle = 'rgba(0,0,0,.6)';
  g.lineWidth = 0.8;
  for (let k = 0; k < 5; k++) {
    let x = -L + r() * 2 * L, y = -W + r() * 2 * W;
    g.beginPath();
    g.moveTo(x, y);
    for (let j = 0; j < 4; j++) {
      x += (r() - 0.5) * 12;
      y += (r() - 0.5) * 12;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  g.restore();
}

/**
 * A vehicle seen from above, facing +x.
 * @param {object} st { wreck, seed, siren, t }
 */
export function drawVehicle(g, m, color, st = {}) {
  const { L, W } = m;
  const c = m.paint || color;
  g.fillStyle = 'rgba(0,0,0,.4)';
  g.beginPath();
  g.roundRect(-L - 5, -W + 6, 2 * L + 2, 2 * W + 1, Math.min(m.rf, m.rr) + 2);
  g.fill();
  for (const ax of m.axles)
    for (const sy of [-1, 1]) {
      const x = ax * L, y = sy > 0 ? W - 3 : -W - 3;
      g.fillStyle = '#0c0c0e';
      g.beginPath();
      g.roundRect(x - m.wheel, y, m.wheel * 2, 6, 2);
      g.fill();
      g.fillStyle = st.wreck ? '#7a726b' : 'rgba(255,255,255,.14)';
      g.fillRect(x - m.wheel + 1.5, sy > 0 ? y + 4.2 : y + 0.6, m.wheel * 2 - 3, 0.9);
    }
  g.beginPath();
  g.roundRect(-L, -W, 2 * L, 2 * W, [m.rr, m.rf, m.rf, m.rr]);
  g.fillStyle = shade(c, -0.4);
  g.fill();
  g.strokeStyle = 'rgba(10,10,12,.85)';
  g.lineWidth = 1.3;
  g.stroke();
  const i = 2.6, rr = Math.max(1, m.rr - 2), rf = Math.max(1, m.rf - 2);
  const tg = g.createLinearGradient(0, -W, 0, W);
  tg.addColorStop(0, shade(c, 0.32));
  tg.addColorStop(0.3, shade(c, 0.1));
  tg.addColorStop(0.7, c);
  tg.addColorStop(1, shade(c, -0.25));
  g.fillStyle = tg;
  g.beginPath();
  g.roundRect(-L + i, -W + i, 2 * (L - i), 2 * (W - i), [rr, rf, rf, rr]);
  g.fill();
  m.draw(g, m, c, { ...st, siren: st.siren && m.siren });
  if (st.wreck) charred(g, m, st.seed || 1);
}

// ============================================================ fire, smoke, explosions
export const WIND = [0.55, -0.83];

export function drawFire(g, x, y, t, intensity, seed, sx = 50, sy = 26) {
  if (intensity <= 0) return;
  const r = rng(seed);
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 12; i++) {
    const ox = (r() - 0.5) * sx, oy = (r() - 0.5) * sy, ph = r() * TAU, sp = 6 + r() * 6, hh = 9 + r() * 10;
    if (i >= Math.ceil(12 * intensity)) continue;
    const fl = 0.6 + 0.4 * Math.sin(t * sp + ph);
    const h = hh * fl * (0.5 + intensity * 0.5);
    const cx = x + ox, cy = y + oy;
    const gr = g.createRadialGradient(cx, cy, 0, cx + WIND[0] * h * 0.4, cy + WIND[1] * h * 0.4, h);
    gr.addColorStop(0, 'rgba(255,250,210,.95)');
    gr.addColorStop(0.35, 'rgba(255,170,40,.75)');
    gr.addColorStop(0.7, 'rgba(220,60,10,.35)');
    gr.addColorStop(1, 'rgba(120,20,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(cx + WIND[0] * h * 0.35, cy + WIND[1] * h * 0.35, h * 0.55, h * 0.38, Math.atan2(WIND[1], WIND[0]), 0, TAU);
    g.fill();
  }
  g.restore();
}

/** Column of smoke drifting with the wind. `dark` for burning, light grey for a damaged engine. */
export function drawSmoke(g, x, y, t, strength, seed, dark = true) {
  if (strength <= 0) return;
  const r = rng(seed), life = 2.6;
  for (let i = 0; i < 16; i++) {
    const off = r(), jx = (r() - 0.5) * 16, jy = (r() - 0.5) * 16, grow = 1 + r();
    const k = fract(t / life + off), d = k * 130;
    const px = x + jx + WIND[0] * d + Math.sin(t * 0.7 + off * 9) * 6 * k, py = y + jy + WIND[1] * d;
    const rad = (8 + 26 * k) * grow * (0.6 + 0.4 * Math.min(1, strength));
    const a = Math.min(0.85, (k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9) * 0.6 * strength);
    const col = dark ? lerp(28, 95, k) : lerp(150, 205, k);
    const gr = g.createRadialGradient(px - rad * 0.3, py - rad * 0.3, rad * 0.1, px, py, rad);
    gr.addColorStop(0, `rgba(${(col + 30) | 0},${(col + 26) | 0},${(col + 22) | 0},${a})`);
    gr.addColorStop(1, `rgba(${col | 0},${col | 0},${col | 0},0)`);
    g.fillStyle = gr;
    circle(g, px, py, rad);
    g.fill();
  }
}

/** Scorch mark and debris of an explosion, t seconds after it. */
export function explosionGround(g, t, seed, paint = '#5d1016') {
  if (t < 0) return;
  const k = clamp(t / 0.3, 0, 1);
  const gr = g.createRadialGradient(0, 0, 10, 0, 0, 90);
  gr.addColorStop(0, `rgba(12,9,7,${0.8 * k})`);
  gr.addColorStop(0.6, `rgba(22,17,13,${0.45 * k})`);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(0, 0, 95, 78, 0, 0, TAU);
  g.fill();
  const r = rng(seed + 3);
  for (let i = 0; i < 18; i++) {
    const a = r() * TAU, v = 140 + r() * 260, drag = 3 + r() * 2, rot0 = r() * TAU, spin = (r() - 0.5) * 20, s = 2 + r() * 4.5, kind = r();
    const e = 1 - Math.exp(-drag * t), d = (v / drag) * e;
    g.save();
    g.translate(Math.cos(a) * d, Math.sin(a) * d);
    g.rotate(rot0 + spin * e);
    g.fillStyle = kind < 0.4 ? '#2a2624' : kind < 0.7 ? paint : '#77716a';
    g.beginPath();
    g.moveTo(-s, -s * 0.5);
    g.lineTo(s * 0.8, -s * 0.7);
    g.lineTo(s, s * 0.4);
    g.lineTo(-s * 0.6, s * 0.7);
    g.closePath();
    g.fill();
    g.restore();
  }
}

/** Fireball, sparks, flash, shock wave and smoke of an explosion, t seconds after it. */
export function explosionAir(g, t, seed) {
  if (t < 0 || t > 4) return;
  const r = rng(seed + 11);
  for (let i = 0; i < 20; i++) {
    const a = r() * TAU, sp = 25 + r() * 75, rad0 = 10 + r() * 14, delay = r() * 0.25, life = 1.8 + r() * 1.6;
    const tt = t - delay;
    if (tt < 0 || tt > life) continue;
    const k = tt / life, d = sp * (1 - Math.exp(-tt * 2.5));
    const px = Math.cos(a) * d + 30 * tt * WIND[0], py = Math.sin(a) * d + 30 * tt * WIND[1];
    const rad = rad0 * (1 + k * 2.4), al = (tt < 0.15 ? tt / 0.15 : 1) * (1 - k) * 0.7, col = lerp(25, 85, k);
    const gr = g.createRadialGradient(px - rad * 0.3, py - rad * 0.3, rad * 0.1, px, py, rad);
    gr.addColorStop(0, `rgba(${(col + 25) | 0},${(col + 20) | 0},${(col + 16) | 0},${al})`);
    gr.addColorStop(1, `rgba(${col | 0},${col | 0},${col | 0},0)`);
    g.fillStyle = gr;
    circle(g, px, py, rad);
    g.fill();
  }
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 18; i++) {
    const a = r() * TAU, sp = 30 + r() * 80, rad = 12 + r() * 16, life = 0.3 + r() * 0.55;
    if (t > life) continue;
    const k = t / life, d = sp * easeOut(k);
    const px = Math.cos(a) * d, py = Math.sin(a) * d, rr = rad * (0.6 + 0.9 * easeOut(k * 1.5)), al = Math.pow(1 - k, 1.3);
    const gr = g.createRadialGradient(px, py, 0, px, py, rr);
    gr.addColorStop(0, `rgba(255,255,220,${al})`);
    gr.addColorStop(0.3, `rgba(255,200,70,${al * 0.9})`);
    gr.addColorStop(0.65, `rgba(230,90,20,${al * 0.6})`);
    gr.addColorStop(1, 'rgba(120,20,0,0)');
    g.fillStyle = gr;
    circle(g, px, py, rr);
    g.fill();
  }
  for (let i = 0; i < 26; i++) {
    const a = r() * TAU, v = 200 + r() * 300, life = 0.25 + r() * 0.4;
    if (t > life) continue;
    const k = t / life, d = v * t * (1 - k * 0.5), x = Math.cos(a) * d, y = Math.sin(a) * d;
    g.strokeStyle = `rgba(255,220,140,${1 - k})`;
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - Math.cos(a) * 10, y - Math.sin(a) * 10);
    g.stroke();
  }
  if (t < 0.14) {
    const k = t / 0.14, gr = g.createRadialGradient(0, 0, 0, 0, 0, 170);
    gr.addColorStop(0, `rgba(255,255,240,${1 - k})`);
    gr.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = gr;
    circle(g, 0, 0, 170);
    g.fill();
  }
  g.restore();
  if (t < 0.4) {
    const k = t / 0.4;
    g.strokeStyle = `rgba(255,235,200,${0.55 * (1 - k)})`;
    g.lineWidth = 5 * (1 - k) + 1;
    circle(g, 0, 0, 20 + 160 * easeOut(k));
    g.stroke();
  }
}

export function drawRocketProjectile(g) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  const gr = g.createRadialGradient(-8, 0, 0, -8, 0, 10);
  gr.addColorStop(0, 'rgba(255,250,200,1)');
  gr.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(-10, 0, 10, 4, 0, 0, TAU);
  g.fill();
  g.restore();
  g.fillStyle = '#2a3121';
  poly(g, [[-6, -3.6], [-2, -1.4], [-2, 1.4], [-6, 3.6]]);
  g.fill();
  cyl(g, -6, -1.6, 9, 3.2, '#6f7a55', 1);
  g.fillStyle = '#8f9870';
  g.beginPath();
  g.moveTo(3, -1.6);
  g.quadraticCurveTo(7, 0, 3, 1.6);
  g.fill();
}

// ============================================================ HUD icons
const ICON_BOUNDS = { pistol: [-1, 13], smg: [-11, 22], shotgun: [-12, 38], rocket: [-3, 53] };
const iconCache = new Map();
/** Small picture for the kill feed: a weapon, a car (run over, traffic) or a fire (explosion). Data URL. */
export function featIcon(kind) {
  if (iconCache.has(kind)) return iconCache.get(kind);
  const c = document.createElement('canvas');
  c.width = 84;
  c.height = 30;
  const g = c.getContext('2d');
  if (ICON_BOUNDS[kind]) {
    const [x0, x1] = ICON_BOUNDS[kind];
    const s = Math.min(3.4, 76 / (x1 - x0));
    g.translate(42 - ((x0 + x1) / 2) * s, 15);
    g.scale(s, s);
    WEAPON_ART[kind].draw(g, true);
  } else if (kind === 'boom') {
    drawFire(g, 42, 20, 1.3, 1, 7, 26, 10);
    drawFire(g, 42, 20, 2.1, 1, 9, 20, 8);
  } else if (kind === 'water') {
    // Three waves: knocked out in the sea.
    g.lineCap = 'round';
    for (const [y, col] of [[9, '#9be7ff'], [16, '#4fc3f7'], [23, '#1e88e5']]) {
      g.strokeStyle = col;
      g.lineWidth = 3.5;
      g.beginPath();
      for (let x = 14; x <= 70; x += 2) g[x === 14 ? 'moveTo' : 'lineTo'](x, y + Math.sin(x / 5) * 3);
      g.stroke();
    }
  } else {
    g.translate(42, 15);
    g.scale(0.5, 0.5);
    const police = kind === 'arrest' || kind === 'police';
    drawVehicle(g, MODELS[kind === 'traffic' ? 'taxi' : police ? 'police' : 'sedan'], '#8c1c24', { siren: police, t: 0.2 });
  }
  const url = c.toDataURL();
  iconCache.set(kind, url);
  return url;
}

// ============================================================ street furniture
/** Tree crown seen from above (layered foliage, light from the top left). */
export function drawTree(g, x, y, R, seed) {
  const r = rng(seed);
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.beginPath();
  g.ellipse(x - R * 0.5, y + R * 0.5, R * 1.05, R * 0.95, 0, 0, TAU);
  g.fill();
  const blobs = [];
  for (let i = 0; i < 10; i++) {
    const a = r() * TAU, d = r() * R * 0.5;
    blobs.push([x + Math.cos(a) * d, y + Math.sin(a) * d, R * (0.42 + r() * 0.25)]);
  }
  for (const [col, dx, dy, s] of [['#22401a', 0, 0, 1.05], ['#33622a', -1.5, -1.5, 0.92], ['#4c8a36', -3, -3, 0.68], ['#6aa848', -4.5, -4.5, 0.38]]) {
    g.fillStyle = col;
    for (const b of blobs) {
      circle(g, b[0] + dx, b[1] + dy, b[2] * s);
      g.fill();
    }
  }
  g.fillStyle = 'rgba(200,240,150,.25)';
  for (let i = 0; i < 12; i++) {
    circle(g, x - R * 0.4 + r() * R * 0.6, y - R * 0.4 + r() * R * 0.6, 1.2);
    g.fill();
  }
}

/** Water gushing from a broken hydrant, for `age` seconds out of `life`. */
function waterJet(g, x, y, t, age, life) {
  const k = clamp(1 - age / life, 0, 1);
  if (k <= 0) return;
  for (let i = 0; i < 26; i++) {
    const ph = fract(t * 1.6 + i / 26);
    const spread = (hash(i) - 0.5) * 0.9;
    const d = ph * 70 * k;
    const px = x + Math.cos(-1.9 + spread) * d + WIND[0] * ph * 12;
    const py = y + Math.sin(-1.9 + spread) * d - Math.sin(ph * Math.PI) * 10 * k;
    g.fillStyle = `rgba(200,230,250,${0.7 * (1 - ph) * k})`;
    circle(g, px, py, 1.5 + ph * 3);
    g.fill();
  }
}

/**
 * One prop of MAP.props. Layer 'ground' is drawn under the people and cars, layer 'top' over them
 * (lamp heads, shelter roofs). `st` is the broken state from the server ({ age in s, a: fall angle }), if any.
 */
export function drawProp(g, p, layer, t, st = null) {
  const top = layer === 'top';
  const broken = !!st;
  switch (p.kind) {
    case 'lamp': {
      if (broken) {
        if (top) return;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(st.a);
        g.fillStyle = 'rgba(0,0,0,.3)';
        g.fillRect(-1, 1, 46, 4);
        cyl(g, 0, -1.6, 44, 3.2, '#4a4d52', 1);
        g.fillStyle = '#d9d7cc';
        circle(g, 46, 0, 3.2);
        g.fill();
        g.restore();
        return;
      }
      if (!top) {
        g.fillStyle = 'rgba(0,0,0,.35)';
        circle(g, p.x - 2, p.y + 2, 3.5);
        g.fill();
        g.fillStyle = '#2c2d31';
        circle(g, p.x, p.y, 3.2);
        g.fill();
        return;
      }
      const ex = p.x + p.dx * 18, ey = p.y + p.dy * 18;
      g.strokeStyle = 'rgba(0,0,0,.25)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(p.x - 5, p.y + 5);
      g.lineTo(ex - 5, ey + 5);
      g.stroke();
      g.strokeStyle = '#3d3f44';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(ex, ey);
      g.stroke();
      g.fillStyle = '#d9d7cc';
      g.strokeStyle = '#3d3f44';
      g.lineWidth = 0.8;
      g.beginPath();
      g.ellipse(ex, ey, 3.4, 3.4, 0, 0, TAU);
      g.fill();
      g.stroke();
      return;
    }
    case 'hydrant': {
      if (top) {
        if (broken) waterJet(g, p.x, p.y, t, st.age, 20);
        return;
      }
      if (broken) {
        const k = clamp(st.age / 6, 0, 1);
        g.fillStyle = 'rgba(110,140,170,.35)';
        g.beginPath();
        g.ellipse(p.x + 6, p.y - 10, 10 + 26 * k, 6 + 14 * k, 0.4, 0, TAU);
        g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,.35)';
      circle(g, p.x - 2, p.y + 2, 4.5);
      g.fill();
      if (broken) {
        g.fillStyle = '#6e1a1f';
        circle(g, p.x, p.y, 3);
        g.fill();
        return;
      }
      g.fillStyle = '#b8222b';
      g.fillRect(p.x - 5.5, p.y - 1.4, 11, 2.8);
      circle(g, p.x, p.y, 4);
      g.fill();
      g.fillStyle = '#e8545c';
      circle(g, p.x - 1.2, p.y - 1.2, 1.5);
      g.fill();
      return;
    }
    case 'bin': {
      if (top) return;
      if (broken) {
        g.save();
        g.translate(p.x, p.y);
        g.rotate(st.a);
        g.translate(14, 0);
        cyl(g, -6, -5, 14, 10, '#2f4a33', 2);
        g.fillStyle = '#1c2a1e';
        g.beginPath();
        g.ellipse(8, 0, 1.8, 4.5, 0, 0, TAU);
        g.fill();
        g.restore();
        return;
      }
      g.fillStyle = 'rgba(0,0,0,.35)';
      circle(g, p.x - 3, p.y + 3, 6.5);
      g.fill();
      g.fillStyle = '#2f4a33';
      circle(g, p.x, p.y, 6.5);
      g.fill();
      g.fillStyle = '#41664a';
      circle(g, p.x - 1, p.y - 1, 4.3);
      g.fill();
      g.fillStyle = '#1c2a1e';
      circle(g, p.x, p.y, 1.8);
      g.fill();
      return;
    }
    case 'bench': {
      if (top) return;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a || 0);
      if (broken) {
        const r = rng(p.x + p.y);
        for (let i = 0; i < 5; i++) {
          g.save();
          g.translate((r() - 0.5) * 34, (r() - 0.5) * 20);
          g.rotate(r() * 3);
          woodPart(g, [[-7, -1], [7, -1], [7, 1], [-7, 1]]);
          g.restore();
        }
      } else {
        g.fillStyle = 'rgba(0,0,0,.3)';
        g.fillRect(-18, -2, 36, 11);
        g.fillStyle = '#2b2c30';
        g.fillRect(-15, -6, 2.5, 12);
        g.fillRect(12.5, -6, 2.5, 12);
        for (let i = 0; i < 3; i++) woodPart(g, [[-17, -5.5 + i * 3.6], [17, -5.5 + i * 3.6], [17, -3.3 + i * 3.6], [-17, -3.3 + i * 3.6]]);
      }
      g.restore();
      return;
    }
    case 'crate': {
      if (top) return;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a || 0);
      if (broken) {
        const r = rng(p.x * 3 + p.y);
        for (let i = 0; i < 5; i++) {
          g.save();
          g.translate((r() - 0.5) * 24, (r() - 0.5) * 24);
          g.rotate(r() * 3);
          woodPart(g, [[-6, -1.2], [6, -1.2], [6, 1.2], [-6, 1.2]]);
          g.restore();
        }
      } else {
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.fillRect(-12, -6, 20, 20);
        woodPart(g, [[-9, -9], [9, -9], [9, 9], [-9, 9]]);
        g.strokeStyle = '#4b2c14';
        g.lineWidth = 1.6;
        g.strokeRect(-8, -8, 16, 16);
        g.beginPath();
        g.moveTo(-8, -8);
        g.lineTo(8, 8);
        g.stroke();
      }
      g.restore();
      return;
    }
    case 'dumpster': {
      if (top) return;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a || 0);
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(-26, -9, 48, 28);
      cyl(g, -22, -13, 44, 26, '#2f5a3a', 2);
      g.strokeStyle = 'rgba(0,0,0,.45)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, -13);
      g.lineTo(0, 13);
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,.15)';
      g.fillRect(-20, -11, 18, 2);
      g.restore();
      return;
    }
    case 'fountain': {
      if (top) return;
      g.fillStyle = 'rgba(0,0,0,.3)';
      circle(g, p.x - 5, p.y + 5, p.r);
      g.fill();
      g.fillStyle = '#8f8a80';
      circle(g, p.x, p.y, p.r);
      g.fill();
      g.strokeStyle = '#b5b0a5';
      g.lineWidth = 2;
      g.stroke();
      const wg = g.createRadialGradient(p.x - 6, p.y - 6, 4, p.x, p.y, p.r - 6);
      wg.addColorStop(0, '#9ccbe0');
      wg.addColorStop(1, '#3d7393');
      g.fillStyle = wg;
      circle(g, p.x, p.y, p.r - 6);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,.35)';
      g.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const k = fract(t * 0.5 + i / 3);
        circle(g, p.x, p.y, 8 + k * (p.r - 14));
        g.globalAlpha = 1 - k;
        g.stroke();
        g.globalAlpha = 1;
      }
      g.fillStyle = '#d8d3c6';
      circle(g, p.x, p.y, 7);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,.8)';
      circle(g, p.x - 1, p.y - 1, 3.5 + Math.sin(t * 9) * 0.6);
      g.fill();
      return;
    }
    case 'shelter': {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a || 0);
      if (!top) {
        g.fillStyle = 'rgba(0,0,0,.3)';
        g.fillRect(-37, -4, 74, 16);
        g.fillStyle = '#3a3c40';
        for (const x of [-34, 32]) for (const y of [-8, 6]) g.fillRect(x, y, 2.5, 2.5);
        if (broken) {
          const r = rng(p.x + 7 * p.y);
          g.fillStyle = 'rgba(200,230,240,.7)';
          for (let i = 0; i < 30; i++) g.fillRect((r() - 0.5) * 80, (r() - 0.5) * 30, 1.5, 1.5);
        }
      } else {
        g.fillStyle = broken ? 'rgba(60,62,66,.25)' : 'rgba(150,190,220,.42)';
        g.fillRect(-35, -9, 70, 18);
        g.strokeStyle = '#3a3c40';
        g.lineWidth = 1.6;
        g.strokeRect(-35, -9, 70, 18);
        if (!broken) {
          g.strokeStyle = 'rgba(255,255,255,.35)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(-30, 7);
          g.lineTo(-18, -7);
          g.stroke();
        }
      }
      g.restore();
      return;
    }
    default:
  }
}
