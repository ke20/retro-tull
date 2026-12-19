// "Chaos en ville": top-down arena ice breaker. The server simulates, the browser draws and sends the keys.
import { store, socket, cmd, isHost, person } from './store.js';
import { Avatar } from './ui.js';
import { sound } from './sound.js';
import { MAP, WORLD, CITY, WEAPONS, PICKUPS, ARENA, VEHICLES, isWater } from '/shared/arena-map.js';
import { groundCanvas, drawBuildings, styleOf, grade, drawSea, drawRocks, GROUND_PAD } from './arena-render.js';
import { drawPed, drawVehicle, drawProp, drawSmoke, drawFire, featIcon, easeOut, MODELS, CAR_PAINTS, PED_SCALE, playerLook, pedLook, officerLook, isHex } from './arena-sprites.js';
import { sfx, place, preloadSamples } from './arena-audio.js';
import { ArenaFx } from './arena-fx.js';
import { t } from './i18n.js';

const { computed, ref, reactive, watch, onMounted, onBeforeUnmount, nextTick } = Vue;

// Map drawing lives in arena-render.js (ground, pseudo-3D buildings, colour grade), sprites in arena-sprites.js,
// client-side effects (bodies, wrecks, explosions, tracers) in arena-fx.js.
let miniCanvas = null;
function miniMap() {
  if (miniCanvas) return miniCanvas;
  const c = document.createElement('canvas');
  c.width = WORLD.w / 8;
  c.height = WORLD.h / 8;
  const g = c.getContext('2d');
  g.fillStyle = '#1d5f7a';
  g.fillRect(0, 0, c.width, c.height);
  g.scale(1 / 8, 1 / 8);
  g.translate(-WORLD.x0, -WORLD.y0);
  g.drawImage(groundCanvas(), -GROUND_PAD, -GROUND_PAD);
  for (const b of MAP.buildings) {
    g.fillStyle = styleOf(b).base;
    g.fillRect(b.x, b.y, b.w, b.h);
  }
  g.fillStyle = '#56534e';
  for (const r of MAP.rocks) g.fillRect(r.x - r.r, r.y - r.r, r.r * 2, r.r * 2);
  miniCanvas = c;
  return c;
}

// ---------- keyboard ----------
const KEYS = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', Space: 'f', Enter: 'a', KeyE: 'a' };

const fmt = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const ArenaGame = {
  components: { Avatar },
  setup() {
    const canvas = ref(null);
    const wrap = ref(null);
    const minutes = ref(store.room.arena?.minutes || 5);
    const meta = computed(() => store.room.arena);
    const playing = computed(() => meta.value?.status === 'playing');
    const hud = reactive({ left: 0, me: null, board: [], feed: [], ko: null, banner: '' });
    let snap = null;
    let raf = 0;
    const view = new Map(); // player id -> rendered { x, y, a }
    const carViews = new Map(); // traffic car id -> rendered { x, y, a, model, color }
    const pedViews = new Map(); // pedestrian id -> rendered { x, y, a, look }
    const offViews = new Map(); // police officer id -> rendered { x, y, a, look }
    const fx = new ArenaFx();
    const SMOOTH_KEY = 'retro.arena.smooth';
    const smoothRender = ref(false);
    try {
      smoothRender.value = localStorage.getItem(SMOOTH_KEY) === '1';
    } catch {
      // Storage can be blocked: keep the default.
    }
    function toggleSmooth() {
      smoothRender.value = !smoothRender.value;
      try {
        localStorage.setItem(SMOOTH_KEY, smoothRender.value ? '1' : '0');
      } catch {
        // Not saved: the choice still applies to this session.
      }
    }
    const input = { u: false, d: false, l: false, r: false, f: false, a: false };
    let lastSent = '';
    let sendTimer = 0;
    let lastWeapon = 'pistol';
    let lastWanted = 0;
    // Effects run on their own clock, slowed down for a moment when I am knocked out.
    let slowOffset = 0;
    const fxNow = () => performance.now() - slowOffset;
    let feedSeen = new Set();
    let streaks = new Map(); // player id -> KOs in a row without being knocked out
    let bannerTimer = 0;
    const honked = new Map(); // traffic car id -> time of its last horn
    let prevMe = null;
    let lastScreech = 0;
    const EMERGENCY = new Set(['police', 'ambulance', 'firetruck']);
    let brokenSeen = new Set(); // props already heard breaking
    const METAL_PROPS = new Set(['lamp', 'bin', 'hydrant']);

    const myId = computed(() => store.room.me.id);

    function send(force = false) {
      const s = JSON.stringify(input);
      if (!force && s === lastSent) return;
      lastSent = s;
      socket.emit('arena.input', { ...input });
    }

    // ---------- mouse: aim with the pointer, hold the left button to shoot ----------
    // While the pointer is over the game, the player faces it; up / down walk toward it or away, left / right step aside.
    const mouse = { on: false, x: 0, y: 0, sentAt: 0, view: null };
    function onMouseMove(e) {
      const r = canvas.value.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
      mouse.on = true;
    }
    function onMouseLeave() {
      mouse.on = false;
      if (input.f) {
        input.f = false;
        send();
      }
    }
    function onMouseButton(e, down) {
      if (e.button !== 0 || !playing.value) return;
      e.preventDefault();
      mouse.on = true;
      if (input.f !== down) {
        input.f = down;
        send();
      }
    }
    const mouseDown = (e) => onMouseButton(e, true);
    const mouseUp = (e) => onMouseButton(e, false);
    /** Aim angle from my position to the pointer, sent at most 20 times a second. */
    function updateAim(meView, onFoot, now) {
      if (!mouse.on || !onFoot || !mouse.view) {
        if ('ma' in input) {
          delete input.ma;
          send();
        }
        return null;
      }
      const { cam, css } = mouse.view;
      const a = Math.round(Math.atan2(cam.y + mouse.y / css - meView.y, cam.x + mouse.x / css - meView.x) * 100) / 100;
      if (input.ma !== a && now - mouse.sentAt > 50) {
        input.ma = a;
        mouse.sentAt = now;
        send();
      }
      return a;
    }
    function onKey(e, down) {
      const k = KEYS[e.code];
      if (!k || !playing.value) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      e.preventDefault();
      if (input[k] !== down) {
        input[k] = down;
        send();
      }
    }
    const keydown = (e) => onKey(e, true);
    const keyup = (e) => onKey(e, false);
    const blur = () => {
      Object.keys(input).forEach((k) => (input[k] = false));
      send(true);
    };

    function onSnap(s) {
      snap = s;
      const me = s.players.find((p) => p.id === myId.value);
      const events = fx.ingest(s, {
        now: fxNow(),
        serverNow: Date.now() + store.offset,
        view,
        cars: carViews,
        peds: pedViews,
        officers: offViews,
        lookOfPlayer,
        wrecks: s.wrecks || [],
        weaponOf: (id) => s.players.find((p) => p.id === id)?.w || 'pistol', // officers carry a pistol
        me: me ? view.get(me.id) : null,
      });
      playSounds(s, me, events);
      readFeed(s);
      if (me && me.w !== lastWeapon && me.w !== 'pistol' && !me.car) sound.fanfare();
      if (me) lastWeapon = me.w;
      // New star: the police is after me.
      if (me && me.wn > lastWanted) {
        hud.banner = t('arena.wanted');
        clearTimeout(bannerTimer);
        bannerTimer = setTimeout(() => (hud.banner = ''), 2600);
      }
      lastWanted = me?.wn || 0;
    }

    /** Sounds heard from my position: shots, explosions, knock-outs, horns, sirens, my engine and tyres. */
    function playSounds(s, me, events) {
      preloadSamples();
      const ear = (me && view.get(me.id)) || me;
      const at = (x, y, range) => (ear ? place(x, y, ear.x, ear.y, range) : { vol: 0, pan: 0 });
      // Street furniture breaking: glass for a shelter, metal for a lamp, a bin or a hydrant.
      for (const [id] of s.props || []) {
        if (brokenSeen.has(id)) continue;
        brokenSeen.add(id);
        const prop = MAP.props[id];
        if (!prop) continue;
        const { vol, pan } = at(prop.x, prop.y, 900);
        if (prop.kind === 'shelter') sfx.glass(vol, pan);
        else if (METAL_PROPS.has(prop.kind)) sfx.metal(vol, pan);
      }
      // My car takes a hit.
      if (me?.car && prevMe?.car && me.vh < prevMe.vh) sfx.metal(1, 0);
      for (const e of events) {
        if (e.type === 'shot') {
          const { vol, pan } = e.owner === myId.value ? { vol: 1, pan: 0 } : at(e.x, e.y, 1000);
          sfx.shot(e.weapon, vol, pan);
        } else if (e.type === 'boom') {
          const { vol, pan } = at(e.x, e.y, 1800);
          sfx.boom(vol, pan);
        } else if (e.type === 'splash') {
          const { vol, pan } = at(e.x, e.y, 1000);
          sfx.splash(vol, pan);
        } else if (e.type === 'ko') {
          const mine = e.victim === myId.value;
          const { vol, pan } = mine ? { vol: 1, pan: 0 } : at(e.x, e.y, 900);
          sfx.ko(mine, vol, pan);
        }
      }
      const now = performance.now();
      let siren = { vol: 0, pan: 0 };
      for (const [id, x, y, , model, , , burning, honk] of s.cars || []) {
        if (honk && now - (honked.get(id) || 0) > 2500) {
          honked.set(id, now);
          const { vol, pan } = at(x, y, 700);
          sfx.honk(vol, pan);
        }
        if (EMERGENCY.has(model) && !burning) {
          const h = at(x, y, 1100);
          if (h.vol > siren.vol) siren = h;
        }
      }
      sfx.siren(siren.vol, siren.pan);
      if (me?.al && me.car) {
        sfx.engine(me.sp);
        if (prevMe?.car) {
          let da = me.a - prevMe.a;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          const rate = Math.abs(da) / Math.max(0.03, (s.t - prevMe.t) / 1000);
          if (me.sp > 240 && rate > 1.6 && now - lastScreech > 450) {
            lastScreech = now;
            sfx.screech(0.8);
          }
        }
      } else sfx.engine(null);
      prevMe = me ? { ...me, t: s.t } : null;
    }

    /** New lines of the kill feed: kill streaks, and who knocked me out. */
    function readFeed(s) {
      for (const f of s.feed) {
        const key = `${f.at}:${f.v}`;
        if (feedSeen.has(key)) continue;
        feedSeen.add(key);
        streaks.set(f.v, 0);
        if (f.k && f.k !== f.v) {
          const n = (streaks.get(f.k) || 0) + 1;
          streaks.set(f.k, n);
          if (n === 3 || n === 5) {
            hud.banner = t(n === 3 ? 'arena.onFire' : 'arena.unstoppable', { name: person(f.k).name });
            clearTimeout(bannerTimer);
            bannerTimer = setTimeout(() => (hud.banner = ''), 2600);
          }
        }
        if (f.v === myId.value) hud.ko = { k: f.k, how: f.how };
      }
      if (feedSeen.size > 300) feedSeen = new Set([...feedSeen].slice(-100));
    }
    const nameColor = (id) => {
      const c = person(id).avatar.color;
      return isHex(c) ? c : '#ffffff';
    };

    let hudAt = 0;
    function updateHud(now) {
      if (!snap || now - hudAt < 250) return;
      hudAt = now;
      const me = snap.players.find((p) => p.id === myId.value);
      hud.left = snap.endsAt - (Date.now() + store.offset);
      hud.me = me ? { ...me } : null;
      hud.board = [...snap.players].sort((a, b) => b.kos - a.kos || a.de - b.de).slice(0, 6).map((p) => ({ ...p }));
      hud.feed = snap.feed
        .slice(-5)
        .reverse()
        .map((f) => ({
          key: `${f.at}:${f.v}`,
          killer: f.k && f.k !== f.v ? { name: person(f.k).name, color: nameColor(f.k) } : null,
          victim: { name: person(f.v).name, color: nameColor(f.v) },
          icon: featIcon(['traffic', 'car', 'boom', 'water', 'arrest', 'police'].includes(f.how) ? f.how : WEAPONS[f.how] ? f.how : 'boom'),
          how: f.how,
        }));
    }

    // ---------- drawing ----------
    function lerpAngle(a, b, t) {
      let d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return a + d * t;
    }
    // Smoothed position of a server entity, kept between snapshots.
    function smooth(map, key, x, y, a, t, now) {
      let v = map.get(key);
      if (!v || Math.hypot(v.x - x, v.y - y) > 200) map.set(key, (v = { x, y, a, walk: 0 }));
      v.x += (x - v.x) * t;
      v.y += (y - v.y) * t;
      v.a = lerpAngle(v.a, a, t);
      v.seen = now;
      return v;
    }
    const looks = new Map();
    function lookOfPlayer(id) {
      const color = person(id).avatar.color;
      const key = id + color;
      if (!looks.has(key)) looks.set(key, playerLook(id, color));
      return looks.get(key);
    }
    const pedLooks = new Map();
    function lookOfPed(n) {
      if (!pedLooks.has(n)) pedLooks.set(n, pedLook(n));
      return pedLooks.get(n);
    }
    const paint = (n) => CAR_PAINTS[n % CAR_PAINTS.length];
    /** A vehicle with its damage: grey smoke, then black smoke, then fire when it is about to blow up. */
    function drawCar(g, v, model, color, hp, burning, tSec, siren) {
      const m = MODELS[model];
      g.save();
      g.translate(v.x, v.y);
      g.rotate(v.a);
      drawVehicle(g, m, paint(color), { siren, t: tSec });
      g.restore();
      const ratio = hp / VEHICLES[model].hp;
      if (!burning && ratio >= 1) return;
      const nose = [v.x + Math.cos(v.a) * m.L * 0.6, v.y + Math.sin(v.a) * m.L * 0.6];
      drawSmoke(g, nose[0], nose[1], tSec, burning ? 1.2 : (1 - ratio) * 0.9, v.id || 1, burning || ratio <= 0.34);
      if (burning) drawFire(g, nose[0], nose[1], tSec, 0.75, (v.id || 1) + 3, m.L * 0.7, m.W);
    }
    /** Foam trail behind a jet ski: two white lines opening backwards, and churned water at the stern. */
    function drawWake(g, v, power, tSec) {
      const c = Math.cos(v.a);
      const s = Math.sin(v.a);
      const back = (d, side) => [v.x - c * d - s * side, v.y - s * d + c * side];
      g.save();
      g.lineCap = 'round';
      for (const side of [-1, 1]) {
        g.strokeStyle = `rgba(240,252,255,${0.55 * power})`;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(...back(18, side * 8));
        for (let d = 30; d <= 150; d += 15) g.lineTo(...back(d, side * (8 + d * 0.35) + Math.sin(tSec * 9 + d) * 2));
        g.stroke();
      }
      g.fillStyle = `rgba(240,252,255,${0.5 * power})`;
      for (let i = 0; i < 6; i++) {
        const [x, y] = back(26 + i * 7, Math.sin(tSec * 20 + i * 2) * 5);
        g.beginPath();
        g.arc(x, y, 5 - i * 0.6, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    // Broken street furniture, from the server: prop id -> { age (s), a }.
    const HYDRANT_S = ARENA.hydrantMs / 1000;
    function brokenProps() {
      const out = new Map();
      const sNow = Date.now() + store.offset;
      for (const [id, at, a] of snap.props || []) out.set(id, { age: (sNow - at) / 1000, a });
      return out;
    }

    const lo = document.createElement('canvas');
    let deadAt = 0;
    let lastFrame = performance.now();
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const cv = canvas.value;
      if (!cv || !snap) return;
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      const meNow = snap.players.find((p) => p.id === myId.value);
      if (meNow && !meNow.al) {
        // Knocked out: slow motion for the effects, zoom on my body.
        deadAt = deadAt || now;
        slowOffset += dt * 1000 * 0.6;
      } else deadAt = 0;
      const box = wrap.value.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(box.width * dpr) || cv.height !== Math.round(box.height * dpr)) {
        cv.width = Math.round(box.width * dpr);
        cv.height = Math.round(box.height * dpr);
      }
      // The world is drawn in a buffer: half the CSS resolution in pixel mode (chunky 90s look), full resolution otherwise.
      const pixel = !smoothRender.value;
      const k = pixel ? 0.5 : dpr;
      const lw = Math.max(1, Math.round(box.width * k));
      const lh = Math.max(1, Math.round(box.height * k));
      if (lo.width !== lw || lo.height !== lh) {
        lo.width = lw;
        lo.height = lh;
      }
      const g = lo.getContext('2d');
      const blend = 1 - Math.exp(-dt * 14);
      for (const p of snap.players) {
        const vv = smooth(view, p.id, p.x, p.y, p.a, blend, now);
        vv.moving = p.al && !p.car && p.sp > 5;
        vv.walk += vv.moving ? dt * p.sp * 0.055 : 0;
      }
      const me = snap.players.find((p) => p.id === myId.value);
      const mv = (me && view.get(me.id)) || { x: CITY.w / 2, y: CITY.h / 2 };
      // Mouse aim: my player turns at once on screen, without waiting for the server.
      const aimA = me ? updateAim(mv, me.al && !me.car, now) : null;
      if (aimA !== null) mv.a = aimA;
      let css = Math.max(0.55, Math.min(1.3, box.width / 1100));
      if (me?.car) css *= 0.82;
      if (deadAt) css *= 1 + 0.18 * easeOut((now - deadAt) / 700);
      const s = css * k;
      // The camera follows me but stops at the edge of the world: the screen never shows past the sea.
      const fit = (centre, size, lo, hi) => (size >= hi - lo ? (lo + hi - size) / 2 : Math.max(lo, Math.min(hi - size, centre - size / 2)));
      const cam = { x: fit(mv.x, lw / s, WORLD.x0, WORLD.x1), y: fit(mv.y, lh / s, WORLD.y0, WORLD.y1) };
      mouse.view = { cam, css };
      const clock = fxNow();
      const [shx, shy] = fx.shake(clock);
      const tSec = clock / 1000;

      g.setTransform(s, 0, 0, s, (shx - cam.x) * s, (shy - cam.y) * s);
      const viewRect = { x0: cam.x, y0: cam.y, x1: cam.x + lw / s, y1: cam.y + lh / s };
      const visible = (x, y, m = 120) => x > viewRect.x0 - m && x < viewRect.x1 + m && y > viewRect.y0 - m && y < viewRect.y1 + m;
      drawSea(g, viewRect, tSec);
      g.drawImage(groundCanvas(), -GROUND_PAD, -GROUND_PAD);
      drawRocks(g, visible);
      const broken = brokenProps();
      for (const p of MAP.props) if (visible(p.x, p.y)) drawProp(g, p, 'ground', tSec, broken.get(p.id));
      fx.drawGround(g, clock, viewRect);
      drawBuildings(g, mv.x, mv.y, viewRect);

      // Pedestrians and traffic (smoothed like the players).
      for (const [id, x, y, a, look, panic] of snap.peds || []) {
        const v = smooth(pedViews, id, x, y, a, blend, now);
        v.look = lookOfPed(look);
        v.walk += dt * (panic ? 14 : 5);
        if (!visible(v.x, v.y)) continue;
        g.save();
        g.translate(v.x, v.y);
        g.rotate(v.a);
        g.scale(PED_SCALE * 0.95, PED_SCALE * 0.95);
        drawPed(g, v.look, { moving: true, phase: v.walk });
        g.restore();
      }
      for (const [id, x, y, a, model, color, hp, burning] of snap.cars || []) {
        const v = smooth(carViews, id, x, y, a, blend, now);
        v.id = id;
        if (visible(v.x, v.y, 200)) drawCar(g, v, model, color, hp, burning, tSec, true);
      }
      // Parked cars can be pushed: smoothed too (same ids as when they drove).
      for (const [id, x, y, a, model, color, hp, burning] of snap.parked || []) {
        const v = smooth(carViews, id, x, y, a, blend, now);
        v.id = id;
        if (visible(v.x, v.y, 200)) drawCar(g, v, model, color, hp, burning, tSec, false);
      }
      // Police officers out of their cars.
      for (const [id, x, y, a, moving, firing] of snap.officers || []) {
        const v = smooth(offViews, id, x, y, a, blend, now);
        v.look ||= officerLook(id.length + x);
        v.walk += moving ? dt * 9 : 0;
        if (!visible(v.x, v.y)) continue;
        g.save();
        g.translate(v.x, v.y);
        g.rotate(v.a);
        g.scale(PED_SCALE, PED_SCALE);
        drawPed(g, v.look, { weapon: 'pistol', moving: !!moving, phase: v.walk, firing: !!firing, seed: Math.floor(now / 70) });
        g.restore();
      }
      for (const map of [carViews, pedViews, offViews]) for (const [id, v] of map) if (now - v.seen > 5000) map.delete(id);

      // Pickups.
      const pulse = 1 + Math.sin(now / 200) * 0.08;
      for (const [, x, y, kind] of snap.pickups) {
        if (!visible(x, y)) continue;
        const info = PICKUPS[kind];
        g.fillStyle = info.color + '55';
        g.beginPath();
        g.arc(x, y, 30 * pulse, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(x, y, 22, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = info.color;
        g.lineWidth = 4;
        g.stroke();
        g.font = '26px system-ui';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(info.icon, x, y + 1);
      }
      // Players.
      for (const p of snap.players) {
        if (!p.al) continue;
        const v = view.get(p.id);
        if (!visible(v.x, v.y, 200)) continue;
        if (p.inv && Math.floor(now / 120) % 2) g.globalAlpha = 0.45;
        g.save();
        g.translate(v.x, v.y);
        g.rotate(v.a);
        // A ring in the player's colour on the ground, so players stand out from the passers-by.
        g.strokeStyle = nameColor(p.id);
        g.lineWidth = 2.5;
        g.globalAlpha *= 0.85;
        g.beginPath();
        if (p.car) {
          const m = MODELS[p.vm];
          g.roundRect(-m.L - 7, -m.W - 7, 2 * m.L + 14, 2 * m.W + 14, 12);
        } else g.ellipse(0, 0, 24, 24, 0, 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = p.inv && Math.floor(now / 120) % 2 ? 0.45 : 1;
        if (p.car) {
          g.restore();
          if (VEHICLES[p.vm]?.water && p.sp > 30 && isWater(v.x, v.y)) drawWake(g, v, Math.min(1, p.sp / 400), tSec);
          drawCar(g, { id: p.id.length, x: v.x, y: v.y, a: v.a }, p.vm, p.vc, p.vh, p.vb, tSec, true);
          g.globalAlpha = 1;
          continue;
        } else if (isWater(v.x, v.y)) {
          // Swimming: only the head and shoulders above the water, ripples around.
          g.scale(PED_SCALE, PED_SCALE);
          g.strokeStyle = 'rgba(230,250,255,.6)';
          g.lineWidth = 1.5;
          for (const k of [0, 0.5]) {
            const r = 10 + ((tSec * 0.8 + k) % 1) * 12;
            g.globalAlpha = 1 - ((tSec * 0.8 + k) % 1);
            g.beginPath();
            g.ellipse(0, 0, r, r * 0.85, 0, 0, Math.PI * 2);
            g.stroke();
          }
          g.globalAlpha = 1;
          g.beginPath();
          g.arc(0, 0, 10, 0, Math.PI * 2);
          g.clip();
          drawPed(g, lookOfPlayer(p.id), { moving: false });
          g.fillStyle = 'rgba(29,95,122,.45)';
          g.fillRect(-12, -12, 24, 24);
        } else {
          g.scale(PED_SCALE, PED_SCALE);
          drawPed(g, lookOfPlayer(p.id), { weapon: p.w, moving: v.moving, phase: v.walk, firing: fx.isFiring(p.id, clock), loaded: fx.isLoaded(p.id, clock), seed: Math.floor(now / 70) });
        }
        g.restore();
        g.globalAlpha = 1;
      }
      for (const p of MAP.props) if (visible(p.x, p.y)) drawProp(g, p, 'top', tSec, broken.get(p.id));
      fx.drawAir(g, clock, viewRect, (id) => WEAPONS[snap.players.find((p) => p.id === id)?.w]?.speed || 1000);

      // Back to the screen canvas: the world buffer, then crisp labels and the HUD drawn at full resolution.
      const sg = cv.getContext('2d');
      sg.setTransform(1, 0, 0, 1, 0, 0);
      sg.imageSmoothingEnabled = !pixel;
      sg.drawImage(lo, 0, 0, cv.width, cv.height);
      const S = (s * cv.width) / lw;
      sg.setTransform(S, 0, 0, S, (shx - cam.x) * S, (shy - cam.y) * S);
      for (const p of snap.players) {
        if (!p.al) continue;
        const v = view.get(p.id);
        if (!visible(v.x, v.y)) continue;
        const who = person(p.id);
        sg.font = 'bold 15px system-ui';
        sg.textAlign = 'center';
        sg.textBaseline = 'alphabetic';
        sg.lineWidth = 4;
        sg.strokeStyle = 'rgba(0,0,0,.7)';
        const label = (p.id === myId.value ? `${who.name} ${t('room.you')}` : who.name) + (p.wn ? ` ${'★'.repeat(p.wn)}` : '');
        const ly = p.car ? v.y - 52 : v.y - 38;
        sg.strokeText(label, v.x + 10, ly);
        sg.fillStyle = p.id === myId.value ? '#ffe066' : '#ffffff';
        sg.fillText(label, v.x + 10, ly);
        drawBadge(sg, who, v.x + 10 - sg.measureText(label).width / 2 - 13, ly - 5);
        if (p.car) {
          // In a car the bar shows the car's state.
          const max = VEHICLES[p.vm]?.hp || 1;
          sg.fillStyle = 'rgba(0,0,0,.5)';
          sg.fillRect(v.x - 21, ly + 5, 42, 7);
          sg.fillStyle = p.vb ? '#ff7a1a' : p.vh / max > 0.34 ? '#7bd88f' : '#ffb000';
          sg.fillRect(v.x - 20, ly + 6, (40 * p.vh) / max, 5);
        } else
          for (let h = 0; h < ARENA.maxHp; h++) {
            sg.fillStyle = h < p.hp ? '#ff4d6a' : 'rgba(255,255,255,.35)';
            sg.fillRect(v.x - 18 + h * 13, ly + 6, 10, 5);
          }
        if (p.id === myId.value) {
          const bob = Math.sin(now / 250) * 2;
          sg.fillStyle = '#ffe066';
          sg.strokeStyle = 'rgba(0,0,0,.7)';
          sg.lineWidth = 2;
          sg.beginPath();
          sg.moveTo(v.x + 10, ly - 22 + bob);
          sg.lineTo(v.x + 4, ly - 30 + bob);
          sg.lineTo(v.x + 16, ly - 30 + bob);
          sg.closePath();
          sg.stroke();
          sg.fill();
        }
      }
      // Arrows on the edge of the screen toward the players out of view.
      sg.setTransform(1, 0, 0, 1, 0, 0);
      const margin = 26 * dpr;
      for (const p of snap.players) {
        if (!p.al || p.id === myId.value) continue;
        const v = view.get(p.id);
        const sx = (v.x - cam.x + shx) * S;
        const sy = (v.y - cam.y + shy) * S;
        if (sx > 0 && sx < cv.width && sy > 0 && sy < cv.height) continue;
        const cx = cv.width / 2;
        const cy = cv.height / 2;
        const a = Math.atan2(sy - cy, sx - cx);
        const f = Math.min((cx - margin) / Math.abs(Math.cos(a) || 1e-6), (cy - margin) / Math.abs(Math.sin(a) || 1e-6));
        sg.save();
        sg.translate(cx + Math.cos(a) * f, cy + Math.sin(a) * f);
        sg.rotate(a);
        sg.scale(dpr, dpr);
        sg.fillStyle = nameColor(p.id);
        sg.strokeStyle = 'rgba(0,0,0,.75)';
        sg.lineWidth = 2;
        sg.beginPath();
        sg.moveTo(12, 0);
        sg.lineTo(-8, -9);
        sg.lineTo(-4, 0);
        sg.lineTo(-8, 9);
        sg.closePath();
        sg.stroke();
        sg.fill();
        sg.restore();
      }
      // Minimap.
      sg.setTransform(1, 0, 0, 1, 0, 0);
      const mw = 200 * dpr;
      const mh = (mw * WORLD.h) / WORLD.w;
      const mx = cv.width - mw - 14 * dpr;
      const my = cv.height - mh - 14 * dpr;
      grade(sg, cv.width, cv.height);
      sg.globalAlpha = 0.9;
      sg.drawImage(miniMap(), mx, my, mw, mh);
      sg.globalAlpha = 1;
      sg.strokeStyle = '#fff';
      sg.lineWidth = 2 * dpr;
      sg.strokeRect(mx, my, mw, mh);
      for (const p of snap.players) {
        if (!p.al) continue;
        sg.fillStyle = p.id === myId.value ? '#ffe066' : '#ff4d6a';
        sg.beginPath();
        sg.arc(mx + ((p.x - WORLD.x0) / WORLD.w) * mw, my + ((p.y - WORLD.y0) / WORLD.h) * mh, (p.id === myId.value ? 5 : 3.5) * dpr, 0, Math.PI * 2);
        sg.fill();
      }
      updateHud(now);
    }

    function drawBadge(g, who, x, y) {
      g.fillStyle = who.avatar.color || '#fff';
      g.beginPath();
      g.arc(x, y, 10, 0, Math.PI * 2);
      g.fill();
      if (who.avatar.kind === 'image') {
        const img = avatarImg(who.avatar.url);
        if (img.complete) {
          g.save();
          g.beginPath();
          g.arc(x, y, 9.5, 0, Math.PI * 2);
          g.clip();
          g.drawImage(img, x - 10, y - 10, 20, 20);
          g.restore();
        }
      } else {
        g.font = '13px system-ui';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(who.avatar.emoji, x, y + 1);
        g.textBaseline = 'alphabetic';
      }
    }

    const imgCache = new Map();
    function avatarImg(url) {
      if (!imgCache.has(url)) {
        const i = new Image();
        i.src = url;
        imgCache.set(url, i);
      }
      return imgCache.get(url);
    }

    function startLoop() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
      clearInterval(sendTimer);
      sendTimer = setInterval(() => send(true), 250);
    }
    function stopLoop() {
      cancelAnimationFrame(raf);
      clearInterval(sendTimer);
      sfx.stopLoops();
    }

    watch(playing, (on) => {
      if (on) {
        snap = null;
        view.clear();
        carViews.clear();
        pedViews.clear();
        offViews.clear();
        fx.reset();
        feedSeen = new Set();
        brokenSeen = new Set();
        streaks = new Map();
        hud.ko = null;
        hud.banner = '';
        nextTick(startLoop);
      } else stopLoop();
    });

    // The canvas is created when the game starts: attach the mouse to it then.
    watch(canvas, (cv, old) => {
      old?.removeEventListener('mousemove', onMouseMove);
      old?.removeEventListener('mouseleave', onMouseLeave);
      old?.removeEventListener('mousedown', mouseDown);
      cv?.addEventListener('mousemove', onMouseMove);
      cv?.addEventListener('mouseleave', onMouseLeave);
      cv?.addEventListener('mousedown', mouseDown);
    });

    onMounted(() => {
      window.addEventListener('mouseup', mouseUp);
      socket.on('arena', onSnap);
      window.addEventListener('keydown', keydown);
      window.addEventListener('keyup', keyup);
      window.addEventListener('blur', blur);
      if (playing.value) nextTick(startLoop);
    });
    onBeforeUnmount(() => {
      socket.off('arena', onSnap);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      window.removeEventListener('mouseup', mouseUp);
      stopLoop();
    });

    const start = () => cmd('arena.start', { minutes: Number(minutes.value) });
    const stop = () => confirm(t('arena.confirmStop')) && cmd('arena.stop');
    const results = computed(() => (meta.value?.results || []).map((r, i) => ({ ...r, rank: i + 1, p: person(r.id) })));
    const weaponOf = (w) => (WEAPONS[w] ? w : 'pistol');
    const weaponText = (w) => `${WEAPONS[weaponOf(w)].icon} ${t('weapon.' + weaponOf(w))}`;
    const WITH = ['pistol', 'smg', 'shotgun', 'rocket', 'boom', 'water'];
    /** Who knocked me out, and how (neutral wording). */
    const koText = computed(() => {
      const ko = hud.ko;
      if (!ko) return '';
      if (ko.how === 'arrest') return t('arena.koArrest');
      if (ko.how === 'police') return t('arena.koPolice');
      if (ko.how === 'traffic') return t('arena.koTraffic');
      if (ko.how === 'water' && (!ko.k || ko.k === myId.value)) return t('arena.koWater');
      if (ko.how === 'boom' && (!ko.k || ko.k === myId.value)) return t('arena.koOwnCar');
      if (!ko.k || ko.k === myId.value) return t('arena.koSelf');
      const name = person(ko.k).name;
      if (ko.how === 'car') return t('arena.koCar', { name });
      return t('arena.koBy', { name, how: t(`arena.with.${WITH.includes(ko.how) ? ko.how : 'other'}`) });
    });

    const carLabel = (me) => `${VEHICLES[me.vm]?.water ? '🌊' : '🚗'} ${t(VEHICLES[me.vm] ? `vehicle.${me.vm}` : 'vehicle.car')}`;
    return { canvas, wrap, minutes, meta, playing, hud, start, stop, isHost, results, person, fmt, weaponText, koText, ARENA, VEHICLES, myId, smoothRender, toggleSmooth, carLabel };
  },
  template: `
  <section class="arena">
    <div v-if="!playing" class="center-card arena-lobby">
      <div class="big-emoji">🚗💨</div>
      <h2>{{ $t('arena.title') }}</h2>
      <p>{{ $t('arena.intro') }}</p>
      <div class="arena-help">
        <span><kbd>↑</kbd> <kbd>↓</kbd> {{ $t('arena.keyMove') }}</span>
        <span><kbd>←</kbd> <kbd>→</kbd> {{ $t('arena.keyTurn') }}</span>
        <span><kbd>{{ $t('arena.space') }}</kbd> {{ $t('arena.keyFire') }}</span>
        <span><kbd>{{ $t('arena.enter') }}</kbd> {{ $t('arena.keyCar') }}</span>
        <span><kbd>🖱️</kbd> {{ $t('arena.keyMouse') }}</span>
      </div>
      <p class="muted">{{ $t('arena.mouseHint') }}</p>
      <p class="muted">{{ $t('arena.bonus', { s: ARENA.weaponMs / 1000 }) }}</p>
      <p class="muted">{{ $t('arena.island') }}</p>
      <p class="muted">{{ $t('arena.police') }}</p>

      <div v-if="meta.status === 'done' && results.length" class="podium-wrap">
        <div class="podium">
          <div v-for="slot in [2, 1, 3]" :key="slot" class="podium-slot" :class="'p' + slot">
            <template v-if="results[slot - 1]">
              <Avatar :p="results[slot - 1].p" :size="slot === 1 ? 72 : 56" ring />
              <div class="podium-name">{{ results[slot - 1].p.name }}</div>
              <div class="podium-meta">{{ $t('arena.podium', { kos: results[slot - 1].kos, deaths: results[slot - 1].deaths }) }}</div>
            </template>
            <div class="podium-step">{{ ['🥇','🥈','🥉'][slot - 1] }}</div>
          </div>
        </div>
        <ol v-if="results.length > 3" class="rest" start="4">
          <li v-for="r in results.slice(3)" :key="r.id">{{ r.p.name }} — {{ r.kos }} KO</li>
        </ol>
      </div>

      <div v-if="isHost" class="row center">
        <select v-model="minutes" :aria-label="$t('arena.duration')">
          <option :value="1">1 min</option><option :value="2">2 min</option><option :value="5">5 min</option>
          <option :value="10">10 min</option><option :value="15">15 min</option>
        </select>
        <button class="btn primary" @click="start">{{ meta.status === 'done' ? $t('arena.replay') : $t('arena.start') }}</button>
      </div>
      <p v-else class="muted">{{ $t('arena.wait') }}</p>
    </div>

    <div v-else ref="wrap" class="arena-stage" :class="{ dead: hud.me && !hud.me.al }">
      <canvas ref="canvas" class="arena-canvas"></canvas>
      <div class="arena-hud no-capture-off">
        <div class="hud-timer" :class="{ hot: hud.left < 30000 }">⏱️ {{ fmt(hud.left) }}</div>
        <div v-if="hud.me" class="hud-me">
          <span class="hud-hp"><span v-for="h in ARENA.maxHp" :key="h">{{ h <= hud.me.hp ? '❤️' : '🤍' }}</span></span>
          <span class="hud-weapon">{{ hud.me.car ? carLabel(hud.me) : weaponText(hud.me.w) }}
            <small v-if="hud.me.car">{{ hud.me.vb ? $t('arena.getOut') : '🔧 ' + hud.me.vh + '/' + (VEHICLES[hud.me.vm]?.hp || 0) }}</small>
            <small v-else-if="hud.me.wl">{{ Math.ceil(hud.me.wl / 1000) }} s</small></span>
          <span class="hud-kos">💥 {{ hud.me.kos }} KO</span>
          <span v-if="hud.me.wn" class="hud-wanted" :class="{ lost: !hud.me.ws }" :title="$t(hud.me.ws ? 'arena.wantedSeen' : 'arena.wantedLost')">🚨 {{ '★'.repeat(hud.me.wn) }}<span class="off">{{ '★'.repeat(ARENA.maxWanted - hud.me.wn) }}</span></span>
        </div>
        <div class="hud-right">
          <ol class="hud-board">
            <li v-for="p in hud.board" :key="p.id" :class="{ me: p.id === myId }"><span>{{ person(p.id).name }}</span><b>{{ p.kos }}</b></li>
          </ol>
          <div class="hud-feed">
            <div v-for="f in hud.feed" :key="f.key">
              <b v-if="f.killer" :style="{ color: f.killer.color }">{{ f.killer.name }}</b>
              <img :src="f.icon" alt="" class="feed-icon" :class="'feed-' + f.how">
              <b :style="{ color: f.victim.color }">{{ f.victim.name }}</b>
            </div>
          </div>
        </div>
        <div v-if="hud.banner" class="hud-banner">{{ hud.banner }}</div>
        <div v-if="hud.me && !hud.me.al" class="hud-ko">
          <div class="ko-title">{{ hud.ko?.how === 'arrest' ? $t('arena.arrested') : 'K.O.' }}</div>
          <div class="ko-by">{{ koText }}</div>
          <div class="ko-back">{{ $t('arena.back') }}</div>
        </div>
        <button v-if="isHost" class="btn small ghost hud-stop" @click="stop">{{ $t('arena.stop') }}</button>
        <button class="btn small ghost hud-render" :title="smoothRender ? $t('arena.toPixel') : $t('arena.toSmooth')" @click="toggleSmooth">{{ smoothRender ? $t('arena.smooth') : $t('arena.pixel') }}</button>
      </div>
    </div>
  </section>`,
};
