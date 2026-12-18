// Animated SVG backgrounds of the canvas, one per theme. Static markup only (no user data).
import { SCENE } from '/shared/themes.js';

const { w: W, h: H } = SCENE;

function wavePath() {
  let d = 'M0 30';
  for (let x = 0; x <= W + 600; x += 150) d += ` Q ${x + 75} 0 ${x + 150} 30`;
  return `${d} V 90 H 0 Z`;
}

function stars(n, seed = 7) {
  let s = seed;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = Math.round(rnd() * W);
    const y = Math.round(rnd() * H);
    const r = (rnd() * 2.2 + 0.8).toFixed(1);
    const dur = (rnd() * 3 + 2).toFixed(1);
    out += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"><animate attributeName="opacity" values="1;.2;1" dur="${dur}s" repeatCount="indefinite"/></circle>`;
  }
  return out;
}

const cloud = (cls, x, y, k = 1, op = 1) =>
  `<g class="cloud ${cls}" opacity="${op}"><ellipse cx="${x}" cy="${y}" rx="${120 * k}" ry="${42 * k}" fill="#fff"/><ellipse cx="${x + 75 * k}" cy="${y - 25 * k}" rx="${80 * k}" ry="${50 * k}" fill="#fff"/><ellipse cx="${x - 70 * k}" cy="${y - 18 * k}" rx="${60 * k}" ry="${38 * k}" fill="#fff"/></g>`;

const speedboat = () => `
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd3ff"/><stop offset="1" stop-color="#e8f7ff"/></linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fa7d6"/><stop offset="1" stop-color="#0b3f66"/></linearGradient>
    <path id="wave" d="${wavePath()}"/>
  </defs>
  <rect width="${W}" height="740" fill="url(#sky)"/>
  <circle cx="2150" cy="170" r="90" fill="#ffe27a" opacity=".9"><animate attributeName="r" values="88;96;88" dur="6s" repeatCount="indefinite"/></circle>
  ${cloud('c1', 560, 200)}${cloud('c2', 1250, 300, 1.1, 0.85)}${cloud('c3', 1800, 450, 0.8, 0.7)}
  <g class="wind-lines" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" opacity=".8">
    <path d="M150 560 q 120 -60 240 0 t 240 0"/><path d="M300 620 q 100 -40 200 0 t 200 0"/><path d="M760 520 q 90 -40 180 0"/>
  </g>
  <g><ellipse cx="1830" cy="735" rx="300" ry="55" fill="#f4d58d"/><text x="1830" y="700" font-size="200" text-anchor="middle">🌴</text></g>
  <rect y="720" width="${W}" height="${H - 720}" fill="url(#sea)"/>
  <g class="waves w1" fill="#5cc0ea" opacity=".6"><use href="#wave" y="700"/></g>
  <g class="waves w2" fill="#2b8cc4" opacity=".5"><use href="#wave" y="760"/></g>
  <g class="bob" style="transform-origin:1200px 700px"><text x="1200" y="760" font-size="240" text-anchor="middle">🚤</text></g>
  <line x1="1170" y1="740" x2="1050" y2="1180" stroke="#5a4632" stroke-width="5" stroke-dasharray="14 8"/>
  <text x="1050" y="1250" font-size="110" text-anchor="middle">⚓</text>
  <g fill="#3b3f4a"><path d="M1900 1500 L1960 1330 L2040 1300 L2120 1380 L2160 1500 Z"/><path d="M2160 1500 L2220 1400 L2300 1420 L2340 1500 Z" fill="#4a4f5c"/></g>
  <g class="bubbles" fill="#fff" opacity=".5"><circle cx="500" cy="1400" r="10"/><circle cx="530" cy="1440" r="6"/><circle cx="1600" cy="1420" r="8"/></g>`;

const balloon = () => `
  <defs>
    <linearGradient id="bsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcf9f"/><stop offset=".55" stop-color="#ffe9d1"/><stop offset="1" stop-color="#c8e7ff"/></linearGradient>
    <linearGradient id="env" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff6b6b"/><stop offset=".5" stop-color="#ffd93d"/><stop offset="1" stop-color="#ff6b6b"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bsky)"/>
  <circle cx="2080" cy="230" r="120" fill="#fff3b0"><animate attributeName="r" values="115;130;115" dur="5s" repeatCount="indefinite"/></circle>
  <circle cx="2080" cy="230" r="80" fill="#ffd93d"/>
  ${cloud('c1', 500, 250, 1.1)}${cloud('c2', 1500, 420, 0.9, 0.8)}${cloud('c3', 900, 640, 0.7, 0.7)}
  <path d="M0 1380 Q 400 1260 800 1360 T 1600 1340 T 2400 1320 V 1500 H 0 Z" fill="#9ed29b"/>
  <path d="M0 1440 Q 500 1360 1000 1430 T 2400 1410 V 1500 H 0 Z" fill="#7cbf78"/>
  <g class="bob slow" style="transform-origin:1200px 700px">
    <path d="M1200 420 C 1060 420 1010 560 1050 660 C 1080 740 1150 790 1170 830 L 1230 830 C 1250 790 1320 740 1350 660 C 1390 560 1340 420 1200 420 Z" fill="url(#env)" stroke="#c0392b" stroke-width="4"/>
    <path d="M1200 420 C 1150 520 1150 720 1185 830 M1200 420 C 1250 520 1250 720 1215 830" stroke="#c0392b" stroke-width="3" fill="none" opacity=".6"/>
    <g class="flame"><path d="M1200 868 q -14 -26 0 -50 q 14 24 0 50" fill="#ff9f1c"/></g>
    <line x1="1172" y1="830" x2="1180" y2="880" stroke="#6b4f2a" stroke-width="3"/><line x1="1228" y1="830" x2="1220" y2="880" stroke="#6b4f2a" stroke-width="3"/>
    <rect x="1172" y="878" width="56" height="42" rx="6" fill="#a0703c" stroke="#6b4f2a" stroke-width="3"/>
    <line x1="1180" y1="918" x2="1110" y2="1040" stroke="#6b4f2a" stroke-width="2"/><line x1="1220" y1="918" x2="1170" y2="1090" stroke="#6b4f2a" stroke-width="2"/>
    <ellipse cx="1105" cy="1060" rx="28" ry="34" fill="#c2a27a"/><ellipse cx="1166" cy="1110" rx="24" ry="30" fill="#b38f63"/>
  </g>
  <g class="storm"><g fill="#5d6475">${cloud('', 1800, 980, 1.3).replace(/#fff/g, '#5d6475')}</g>
    <path d="M1830 1030 l -40 90 h 40 l -30 90" stroke="#ffe066" stroke-width="10" fill="none" stroke-linejoin="round"><animate attributeName="opacity" values="0;0;1;0;1;0;0" dur="4s" repeatCount="indefinite"/></path>
    <g class="rain" stroke="#7aa6d6" stroke-width="4" stroke-linecap="round"><line x1="1700" y1="1060" x2="1690" y2="1090"/><line x1="1760" y1="1080" x2="1750" y2="1110"/><line x1="1900" y1="1070" x2="1890" y2="1100"/><line x1="1960" y1="1050" x2="1950" y2="1080"/></g>
  </g>`;

const rocket = () => `
  <defs>
    <linearGradient id="space" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#141a3d"/><stop offset=".6" stop-color="#2f2766"/><stop offset="1" stop-color="#5b3a96"/></linearGradient>
    <radialGradient id="planet" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#ffd59e"/><stop offset="1" stop-color="#e07a5f"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#space)"/>
  ${stars(160)}
  <g transform="translate(2050 260)"><circle r="150" fill="url(#planet)"/><ellipse rx="240" ry="46" fill="none" stroke="#f9c784" stroke-width="12" transform="rotate(-18)" opacity=".85"/></g>
  <g class="trail" stroke="#9ad1ff" stroke-width="5" stroke-linecap="round" opacity=".6"><line x1="200" y1="560" x2="520" y2="420"/><line x1="320" y1="620" x2="700" y2="460"/><line x1="560" y1="600" x2="820" y2="490"/></g>
  <g class="bob slow" style="transform-origin:1200px 700px"><text x="1200" y="790" font-size="230" text-anchor="middle">🚀</text></g>
  <g class="drift"><text x="380" y="1300" font-size="120">🛰️</text><rect x="700" y="1200" width="30" height="14" fill="#9aa0b4" transform="rotate(25 715 1207)"/><rect x="560" y="1380" width="18" height="40" fill="#7d8296"/></g>
  <g class="spin-slow" style="transform-origin:1800px 1130px"><path d="M1740 1080 l 60 -30 l 70 20 l 20 60 l -50 50 l -80 -10 l -30 -50 Z" fill="#8d7b68"/><circle cx="1800" cy="1110" r="10" fill="#6b5b4b"/></g>
  <g class="spin-slow rev" style="transform-origin:2100px 1300px"><path d="M2060 1270 l 50 -20 l 40 30 l -10 50 l -60 10 Z" fill="#9c8a76"/></g>`;

const DECORS = { speedboat, balloon, rocket };
// Decors of the optional local themes (shared/themes.local.js, ignored by Git).
const local = await import('/shared/themes.local.js').catch(() => null);
if (local?.LOCAL_DECORS) Object.assign(DECORS, local.LOCAL_DECORS);

export function decorSVG(themeId) {
  return `<svg class="decor" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${(DECORS[themeId] || speedboat)()}</svg>`;
}
