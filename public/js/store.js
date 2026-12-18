// Client store: socket connection, room state pushed by the server, identity and helpers.
import { io } from '/vendor/socket.io.esm.js';
import { THEMES, PHASES, REACTIONS, AVATARS, AVATAR_COLORS } from '/shared/themes.js';
import { errorText } from './i18n.js';

const { reactive, computed } = Vue;

export { THEMES, PHASES, REACTIONS, AVATARS, AVATAR_COLORS };

const PROFILE_KEY = 'retro.profile';
const sessionKey = (code) => `retro.session.${code}`;

function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}
function writeJSON(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode: ignore */
  }
}

function randomAvatar() {
  return {
    kind: 'emoji',
    emoji: AVATARS[Math.floor(Math.random() * AVATARS.length)],
    color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
  };
}

export const store = reactive({
  connected: false,
  room: null, // server view
  session: null, // { code, pid, secret }
  profile: readJSON(PROFILE_KEY) || { name: '', avatar: randomAvatar() },
  offset: 0,
  now: Date.now(),
  toasts: [],
  kicked: false,
  busy: false,
});

setInterval(() => (store.now = Date.now() + store.offset), 250);

export const socket = io({ transports: ['websocket', 'polling'], autoConnect: true });

socket.on('connect', async () => {
  store.connected = true;
  if (store.session) {
    const res = await emit('resume', { code: store.session.code, pid: store.session.pid, secret: store.session.secret });
    if (res.error) {
      writeJSON(sessionKey(store.session.code), null);
      store.session = null;
      store.room = null;
      toast(errorText(res), 'error');
    }
  }
});
socket.on('disconnect', () => (store.connected = false));
// UI state shared between components (not sent to the server).
export const ui = reactive({
  canvas: null, // camera API registered by the mounted canvas
  detailId: null, // ticket (or pile root) shown in the detail panel
  editor: null, // { mode: 'new', zone } | { mode: 'edit', id }
  flipping: {}, // ids of tickets being revealed right now (flip animation)
  landing: {}, // ids of tickets just created (fly-in animation)
  muted: false,
});

const flash = (bag, id, ms) => {
  bag[id] = true;
  setTimeout(() => delete bag[id], ms);
};
export const markLanding = (id) => flash(ui.landing, id, 900);

let revealedBefore = null;
socket.on('state', (view) => {
  store.offset = view.serverNow - Date.now();
  // Tickets revealed by this update get a flip animation.
  const now = new Set(view.tickets.filter((t) => t.revealed).map((t) => t.id));
  if (revealedBefore && view.code === store.room?.code) {
    for (const id of now) if (!revealedBefore.has(id) && store.room.tickets.some((t) => t.id === id)) flash(ui.flipping, id, 1400);
  }
  revealedBefore = now;
  store.room = view;
});
socket.on('kicked', () => {
  if (store.session) writeJSON(sessionKey(store.session.code), null);
  store.session = null;
  store.room = null;
  store.kicked = true;
});

function emit(event, payload) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ error: 'noAnswer' }), 8000);
    socket.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res || {});
    });
  });
}

export function toast(text, kind = 'info', ms = 3500) {
  const id = Math.random();
  store.toasts.push({ id, text, kind });
  setTimeout(() => {
    const i = store.toasts.findIndex((t) => t.id === id);
    if (i >= 0) store.toasts.splice(i, 1);
  }, ms);
}

/** Sends a room command. Shows errors as toasts. Returns the server answer. */
export async function cmd(type, data = {}) {
  const res = await emit('cmd', { type, ...data });
  if (res.error) toast(errorText(res), 'error');
  return res;
}

export function saveProfile() {
  writeJSON(PROFILE_KEY, store.profile);
}

function enter(res) {
  store.session = { code: res.code, pid: res.pid, secret: res.secret };
  writeJSON(sessionKey(res.code), store.session);
  const url = new URL(location.href);
  url.searchParams.set('code', res.code);
  history.replaceState(null, '', url);
}

export async function createRoom(theme) {
  saveProfile();
  const res = await emit('create', { name: store.profile.name, avatar: store.profile.avatar, theme });
  if (res.error) return toast(errorText(res), 'error');
  enter(res);
}

export async function joinRoom(code) {
  saveProfile();
  const known = readJSON(sessionKey(code));
  const res = await emit('join', {
    code,
    name: store.profile.name,
    avatar: store.profile.avatar,
    ...(known ? { pid: known.pid, secret: known.secret } : {}),
  });
  if (res.error) return toast(errorText(res), 'error');
  enter(res);
}

/** On page load: resume a known session for ?code= without asking the profile again. */
export async function tryResume(code) {
  const known = readJSON(sessionKey(code));
  if (!known) return false;
  store.session = known;
  if (!socket.connected) return true; // the connect handler resumes
  const res = await emit('resume', known);
  if (res.error) {
    writeJSON(sessionKey(code), null);
    store.session = null;
    return false;
  }
  return true;
}

export function leaveRoom() {
  if (store.session) writeJSON(sessionKey(store.session.code), null);
  store.session = null;
  store.room = null;
  const url = new URL(location.href);
  url.searchParams.delete('code');
  history.replaceState(null, '', url);
  socket.disconnect();
  socket.connect();
}

// ---------- derived helpers ----------

export const me = computed(() => store.room?.me || {});
export const isHost = computed(() => Boolean(store.room?.me?.isHost));
export const theme = computed(() => (store.room ? THEMES[store.room.theme] : null));
export const people = computed(() => Object.fromEntries((store.room?.participants || []).map((p) => [p.id, p])));
export const person = (id) => people.value[id] || { id, name: '—', avatar: { kind: 'emoji', emoji: '👻', color: '#eee' } };
export const ticketById = computed(() => Object.fromEntries((store.room?.tickets || []).map((t) => [t.id, t])));
export const zoneById = (id) => theme.value?.zones.find((z) => z.id === id);

export function authHeaders() {
  return { 'x-pid': store.session?.pid || '', 'x-secret': store.session?.secret || '' };
}

export function shareLink() {
  const url = new URL(location.origin + location.pathname);
  url.searchParams.set('code', store.room?.code || '');
  return url.toString();
}
