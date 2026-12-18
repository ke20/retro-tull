// HTTP + WebSocket server.
// Security model (the server runs on a personal laptop, exposed through ngrok):
// - listens on 127.0.0.1 only; ngrok is the only way in from outside;
// - Host header allowlist (blocks DNS rebinding) and Origin check on the WebSocket (blocks cross-site WebSocket hijacking);
// - no shell, no eval, no file path built from user input; files live under data/ with server-generated names;
// - every message is validated by a strict schema, size-limited and rate-limited;
// - each participant holds a random secret; host actions are checked on the server.
import express from 'express';
import helmet from 'helmet';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { Server } from 'socket.io';
import { mkdir, readdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createSchema, joinSchema, resumeSchema, commandSchema, arenaInputSchema, LIMITS } from './schemas.js';
import { Room, RoomError, newCode, newId, newSecret } from './room.js';
import { buildZip } from './export.js';
import { stats as wordStats } from './words.js';
import { PHASES, THEMES } from '../shared/themes.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'data', 'rooms');
const PORT = Number(process.env.PORT) || 3000;
const BIND = '127.0.0.1';
const ROOM_TTL_MS = 24 * 3600 * 1000;

// ---------- host allowlist ----------

const ALLOWED_HOST_SUFFIXES = ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.dev', '.ngrok.io'];
const EXTRA_HOSTS = (process.env.ALLOWED_HOSTS || '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

function hostAllowed(hostHeader) {
  if (!hostHeader) return false;
  const host = hostHeader.toLowerCase().replace(/:\d+$/, '');
  if (['localhost', '127.0.0.1', '[::1]'].includes(host)) return true;
  if (EXTRA_HOSTS.includes(host)) return true;
  return ALLOWED_HOST_SUFFIXES.some((s) => host.endsWith(s) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host));
}

function originMatchesHost(origin, host) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    return u.host.toLowerCase() === String(host).toLowerCase() && ['http:', 'https:'].includes(u.protocol);
  } catch {
    return false;
  }
}

// ---------- rooms + persistence ----------

/** @type {Map<string, Room>} */
const rooms = new Map();
const saveTimers = new Map();

const roomDir = (code) => join(DATA_DIR, code);
const screensDir = (code) => join(roomDir(code), 'screens');

function scheduleSave(room) {
  const code = room.s.code;
  if (saveTimers.has(code)) return;
  saveTimers.set(
    code,
    setTimeout(async () => {
      saveTimers.delete(code);
      try {
        await mkdir(roomDir(code), { recursive: true });
        const file = join(roomDir(code), 'state.json');
        await writeFile(`${file}.tmp`, JSON.stringify(room.serialize()));
        await rename(`${file}.tmp`, file);
      } catch (e) {
        console.error('Cannot save game', code, e.message);
      }
    }, 1000),
  );
}

async function loadRooms() {
  if (!existsSync(DATA_DIR)) return;
  for (const code of await readdir(DATA_DIR)) {
    if (!/^[A-Z0-9]{6}$/.test(code)) continue;
    try {
      const data = JSON.parse(await readFile(join(roomDir(code), 'state.json'), 'utf8'));
      if (Date.now() - data.updatedAt > ROOM_TTL_MS) {
        await rm(roomDir(code), { recursive: true, force: true });
        continue;
      }
      if (!THEMES[data.theme]) continue; // theme no longer available (e.g. a removed local theme)
      registerRoom(new Room(data));
    } catch (e) {
      console.error('Unreadable game skipped', code, e.message);
    }
  }
}

function registerRoom(room) {
  room.onChange = () => changed(room);
  // Arena snapshots are frequent: sent as volatile messages (dropped rather than queued when a client lags).
  room.onArena = (snap) => io.to(room.s.code).volatile.emit('arena', snap);
  rooms.set(room.s.code, room);
  return room;
}

async function purgeOldRooms() {
  for (const [code, room] of rooms) {
    if (Date.now() - room.s.updatedAt > ROOM_TTL_MS && room.activeIds().length === 0) {
      room.dispose();
      rooms.delete(code);
      await rm(roomDir(code), { recursive: true, force: true }).catch(() => {});
    }
  }
}

// ---------- HTTP ----------

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);

app.use((req, res, next) => {
  if (!hostAllowed(req.headers.host)) return res.status(421).type('text').send('Host not allowed.');
  next();
});

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // 'unsafe-eval' is needed by the Vue in-browser template compiler. No v-html is used anywhere.
        scriptSrc: ["'self'", "'unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        // canvas-confetti draws in a worker built from a blob of its own code.
        workerSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);

app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Browser libraries, served from node_modules by fixed paths (no CDN, no user-controlled path).
const VENDOR = {
  'vue.js': 'vue/dist/vue.global.prod.js',
  'socket.io.esm.js': 'socket.io/client-dist/socket.io.esm.min.js',
  'modern-screenshot.js': 'modern-screenshot/dist/index.mjs',
  'confetti.js': 'canvas-confetti/dist/confetti.module.mjs',
};
for (const [name, mod] of Object.entries(VENDOR)) {
  const file = join(ROOT, 'node_modules', mod);
  app.get(`/vendor/${name}`, (req, res) => res.type('application/javascript').sendFile(file, { maxAge: '1h' }));
}

const staticOpts = { dotfiles: 'deny', index: 'index.html', redirect: false, maxAge: 0 };
app.use('/shared', express.static(join(ROOT, 'shared'), staticOpts));
app.use(express.static(join(ROOT, 'public'), staticOpts));

// Auth for HTTP endpoints: participant id + secret in headers.
function auth(req, res, { hostOnly = false } = {}) {
  const room = rooms.get(String(req.params.code));
  const pid = String(req.get('x-pid') || '');
  const secret = String(req.get('x-secret') || '');
  if (!room || !/^[A-Za-z0-9_-]{1,32}$/.test(pid) || !room.checkSecret(pid, secret)) {
    res.status(403).json({ error: 'forbidden' });
    return null;
  }
  if (hostOnly && pid !== room.s.hostId) {
    res.status(403).json({ error: 'hostOnly' });
    return null;
  }
  return room;
}

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/rooms/:code/avatars/:pid', (req, res) => {
  const room = rooms.get(String(req.params.code));
  const p = room?.participant(String(req.params.pid));
  if (!p?.avatarData) return res.status(404).end();
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(p.avatarData);
  if (!m) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type(m[1]).send(Buffer.from(m[2], 'base64'));
});

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

app.post('/api/rooms/:code/screens', express.raw({ type: 'image/png', limit: LIMITS.screenshotBytes }), async (req, res) => {
  const room = auth(req, res, { hostOnly: true });
  if (!room) return;
  if (!Buffer.isBuffer(req.body) || req.body.length < 8 || !req.body.subarray(0, 8).equals(PNG_MAGIC)) {
    return res.status(400).json({ error: 'pngExpected' });
  }
  const phase = PHASES.find((p) => p.id === String(req.query.phase))?.id;
  if (!phase) return res.status(400).json({ error: 'unknownStep' });
  const manual = req.query.manual === '1';
  const shots = room.s.screenshots;
  // One automatic capture per step (the latest wins). Manual captures are added next to it.
  const previous = manual ? null : shots.find((x) => x.phase === phase && !x.manual);
  if (!previous && shots.length >= LIMITS.screenshotsPerRoom) return res.status(429).json({ error: 'tooManyShots' });
  const n = previous ? previous.n : Math.max(0, ...shots.map((x) => x.n)) + 1;
  // k: number of a manual capture within its step. The label is written in the reader's language.
  const k = manual ? shots.filter((x) => x.phase === phase && x.manual).length + 1 : 0;
  await mkdir(screensDir(room.s.code), { recursive: true });
  await writeFile(join(screensDir(room.s.code), `${n}.png`), req.body);
  if (previous) previous.at = Date.now();
  else shots.push({ n, k, phase, manual, at: Date.now() });
  changed(room);
  res.json({ ok: true, n, k });
});

app.post('/api/rooms/:code/export', async (req, res) => {
  const room = auth(req, res);
  if (!room) return;
  const buf = await buildZip(room, screensDir(room.s.code), String(req.query.lang || ''));
  res.setHeader('Content-Disposition', `attachment; filename="retro-${room.s.code}.zip"`);
  res.type('application/zip').send(buf);
});

app.use((req, res) => res.status(404).type('text').send('Not found.'));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status === 413 ? 'tooBig' : 'badRequest' });
});

// ---------- WebSocket ----------

const server = createServer(app);
server.headersTimeout = 20_000;
server.requestTimeout = 60_000;

const io = new Server(server, {
  serveClient: false,
  maxHttpBufferSize: 200_000,
  pingTimeout: 20_000,
  allowRequest: (req, cb) => {
    const ok = hostAllowed(req.headers.host) && originMatchesHost(req.headers.origin, req.headers.host);
    cb(null, ok);
  },
});

const broadcastTimers = new Map();

function changed(room) {
  room.s.updatedAt = Date.now();
  scheduleSave(room);
  const code = room.s.code;
  if (broadcastTimers.has(code)) return;
  broadcastTimers.set(
    code,
    setTimeout(async () => {
      broadcastTimers.delete(code);
      for (const sock of await io.in(code).fetchSockets()) {
        if (sock.data.pid) sock.emit('state', room.view(sock.data.pid));
      }
    }, 25),
  );
}

// Token bucket: 15 burst, refills 8 per second.
function rateLimited(socket) {
  const now = Date.now();
  const b = (socket.data.bucket ||= { tokens: 15, at: now });
  b.tokens = Math.min(15, b.tokens + ((now - b.at) / 1000) * 8);
  b.at = now;
  if (b.tokens < 1) return true;
  b.tokens -= 1;
  return false;
}

// Errors are keys of shared/i18n.js (without 'err.'): each browser shows them in its own language.
const errorReply = (e) => (e instanceof RoomError ? { error: e.message, params: e.params } : { error: 'invalidData' });

function bind(socket, room, pid) {
  if (socket.data.pid) return;
  socket.data.pid = pid;
  socket.data.code = room.s.code;
  socket.join(room.s.code);
  room.setOnline(pid, +1);
}

io.on('connection', (socket) => {
  socket.data.failures = 0;

  // Wraps a handler: rate limit, ack check, error mapping, brute-force cutoff.
  const on = (event, handler) =>
    socket.on(event, async (payload, ack) => {
      if (typeof ack !== 'function') return;
      if (rateLimited(socket)) return ack({ error: 'slowDown' });
      try {
        ack((await handler(payload)) || { ok: true });
      } catch (e) {
        if (!(e instanceof RoomError)) socket.data.failures += 1;
        if (socket.data.failures > 20) socket.disconnect(true);
        ack(errorReply(e));
      }
    });

  on('create', (payload) => {
    if (socket.data.pid) throw new RoomError('alreadyInGame');
    const input = createSchema.parse(payload);
    if (rooms.size >= LIMITS.rooms) throw new RoomError('tooManyGames');
    let code;
    do code = newCode();
    while (rooms.has(code));
    const host = { id: newId(), secret: newSecret(), name: input.name, avatar: input.avatar };
    const room = registerRoom(Room.create({ code, theme: input.theme, host }));
    bind(socket, room, host.id);
    changed(room);
    return { ok: true, code, pid: host.id, secret: host.secret };
  });

  on('join', (payload) => {
    if (socket.data.pid) throw new RoomError('alreadyInGame');
    const input = joinSchema.parse(payload);
    const room = rooms.get(input.code);
    if (!room) {
      socket.data.failures += 1;
      throw new RoomError('gameNotFound');
    }
    let pid = input.pid;
    let secret = input.secret;
    if (pid && secret && room.checkSecret(pid, secret)) {
      room.s.participants[pid].name = input.name;
      room.setAvatar(pid, input.avatar);
    } else {
      pid = newId();
      secret = newSecret();
      room.addParticipant({ id: pid, secret, name: input.name, avatar: input.avatar });
    }
    bind(socket, room, pid);
    changed(room);
    return { ok: true, code: room.s.code, pid, secret };
  });

  // Reconnect with a known identity (after a refresh) without sending the profile again.
  on('resume', (payload) => {
    if (socket.data.pid) throw new RoomError('alreadyInGame');
    const input = resumeSchema.parse(payload);
    const room = rooms.get(input.code);
    if (!room || !room.checkSecret(input.pid, input.secret)) {
      socket.data.failures += 1;
      throw new RoomError('sessionExpired');
    }
    bind(socket, room, input.pid);
    changed(room);
    return { ok: true, code: room.s.code, pid: input.pid, secret: input.secret };
  });

  on('cmd', async (payload) => {
    const room = rooms.get(socket.data.code);
    const pid = socket.data.pid;
    if (!room || !pid || !room.participant(pid) || room.participant(pid).kicked) throw new RoomError('joinFirst');
    const cmd = commandSchema.parse(payload);
    const result = room.apply(pid, cmd);
    changed(room);
    if (result?.kicked) {
      for (const sock of await io.in(room.s.code).fetchSockets()) {
        if (sock.data.pid === result.kicked) {
          sock.emit('kicked');
          sock.disconnect(true);
        }
      }
    }
    if (result?.notice) return { ok: false, notice: result.notice };
    return result?.created ? { ok: true, id: result.created } : { ok: true };
  });

  // Arena controls: about 20 messages per second per player. Own throttle, no ack, silently dropped when invalid.
  socket.on('arena.input', (payload) => {
    const now = Date.now();
    const w = (socket.data.arenaWindow ||= { at: now, n: 0 });
    if (now - w.at > 1000) Object.assign(w, { at: now, n: 0 });
    if (++w.n > 40) return;
    const room = rooms.get(socket.data.code);
    const pid = socket.data.pid;
    if (!room?.arenaGame || !pid || room.participant(pid)?.kicked) return;
    const parsed = arenaInputSchema.safeParse(payload);
    if (parsed.success) room.arenaGame.setInput(pid, parsed.data);
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.code);
    if (!room || !socket.data.pid) return;
    room.setOnline(socket.data.pid, -1);
    room.checkWordDone();
    changed(room);
  });
});

// ---------- start ----------

await loadRooms();
setInterval(purgeOldRooms, 3600 * 1000).unref();

// A port counts as taken if anything answers on it, on IPv4 or IPv6. Binding 127.0.0.1 succeeds even when
// another program (a Docker container, say) holds the wildcard address, and then "localhost" reaches that program.
const answers = (host, port) => new Promise((resolve) => {
  const probe = connect({ host, port });
  const done = (taken) => { probe.destroy(); resolve(taken); };
  probe.setTimeout(500, () => done(false));
  probe.once('connect', () => done(true));
  probe.once('error', () => done(false));
});
const portTaken = async (port) => (await Promise.all([answers('127.0.0.1', port), answers('::1', port)])).some(Boolean);

const listen = (port) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, BIND, () => { server.off('error', reject); resolve(); });
});

let port = PORT;
for (; ; port++) {
  if (port >= PORT + 20) {
    console.error(`\n  No free port between ${PORT} and ${port - 1}. Start on another port: PORT=4000 mise run dev\n`);
    process.exit(1);
  }
  if (await portTaken(port)) continue;
  try {
    await listen(port);
    break;
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
  }
}

if (port !== PORT) console.log(`\n  Port ${PORT} is used by another program: the retro uses port ${port}.`);
console.log(`\n  Retro ready on http://${BIND}:${port}`);
for (const [lang, s] of Object.entries(wordStats)) console.log(`  Words (${lang}): ${s.accepted} accepted, ${s.answers} to guess ${JSON.stringify(s.byLength)}`);
console.log(`  To share it: run « ${port === PORT ? '' : `PORT=${port} `}mise run tunnel » in another terminal.\n`);

const shutdown = async () => {
  for (const [code, t] of saveTimers) {
    clearTimeout(t);
    saveTimers.delete(code);
    const room = rooms.get(code);
    await mkdir(roomDir(code), { recursive: true });
    await writeFile(join(roomDir(code), 'state.json'), JSON.stringify(room.serialize()));
  }
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
