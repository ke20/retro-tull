// Root app: home (create / join), room shell, phase routing, screenshots and export.
import { store, ui, cmd, toast, createRoom, joinRoom, tryResume, leaveRoom, isHost, theme, person, shareLink, authHeaders, zoneById, THEMES, PHASES } from './store.js';
import { Avatar, ProfileEditor, Toasts, LangSwitch, focusDirective, fmtDuration } from './ui.js';
import { t, loc, lang, errorText } from './i18n.js';
import { WordGame } from './word.js';
import { ArenaGame } from './arena.js';
import { WritingView, ExpositionView, SortingView, ActionsView } from './board.js';
import { DetailPanel, cardOf } from './canvas.js';
import { SlotMachine } from './draws.js';
import { sound } from './sound.js';
import { CANVAS_PHASES } from '/shared/themes.js';
import { domToBlob } from '/vendor/modern-screenshot.js';
import confetti from '/vendor/confetti.js';

const { createApp, computed, ref, watch, onMounted } = Vue;

function celebrate() {
  confetti({ particleCount: 160, spread: 90, origin: { y: 0.6 } });
  setTimeout(() => confetti({ particleCount: 90, angle: 60, spread: 70, origin: { x: 0 } }), 250);
  setTimeout(() => confetti({ particleCount: 90, angle: 120, spread: 70, origin: { x: 1 } }), 400);
}

// ---------- screenshots ----------

let capturing = false;
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
async function capture(phase, manual = false) {
  const el = document.getElementById('stage');
  if (!el || capturing) return;
  capturing = true;
  // On the canvas, capture the whole board whatever the current zoom, then restore the camera.
  const saved = ui.canvas?.get();
  // The archive goes to everybody: hide the host's own unrevealed tickets in the capture.
  el.classList.add('capturing');
  try {
    if (ui.canvas) {
      ui.canvas.fitAll(false);
      await frame();
      await frame();
      await new Promise((r) => setTimeout(r, 120));
    }
    const blob = await domToBlob(el, {
      type: 'image/png',
      scale: Math.min(2, window.devicePixelRatio || 1),
      backgroundColor: getComputedStyle(document.body).backgroundColor,
      filter: (node) => !(node instanceof Element && node.classList.contains('no-capture')),
    });
    const res = await fetch(`/api/rooms/${store.room.code}/screens?phase=${encodeURIComponent(phase)}${manual ? '&manual=1' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', ...authHeaders() },
      body: blob,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ? errorText(body) : res.statusText);
    const phaseLabel = loc(PHASES.find((p) => p.id === phase)?.label);
    const label = manual ? t('shot.manual', { phase: phaseLabel, n: body.k }) : phaseLabel;
    toast(t('shot.saved', { label }), 'ok', 2000);
  } catch (e) {
    toast(t('shot.failed', { msg: e.message }), 'error');
  } finally {
    el.classList.remove('capturing');
    if (saved && ui.canvas) ui.canvas.set(saved);
    capturing = false;
  }
}

async function downloadZip() {
  try {
    const res = await fetch(`/api/rooms/${store.room.code}/export?lang=${lang.value}`, { method: 'POST', headers: authHeaders() });
    if (!res.ok) throw new Error(errorText(await res.json().catch(() => ({ error: 'badRequest' }))));
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `retro-${store.room.code}.zip` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) {
    toast(t('export.failed', { msg: e.message }), 'error');
  }
}

// ---------- views ----------

const Home = {
  components: { ProfileEditor, LangSwitch },
  setup() {
    const code = ref(new URLSearchParams(location.search).get('code')?.toUpperCase() || '');
    const themeId = ref('speedboat');
    const mode = ref(code.value ? 'join' : 'create');
    const nameOk = computed(() => store.profile.name.trim().length > 0);
    const codeOk = computed(() => /^[A-Z0-9]{6}$/.test(code.value));
    const go = async () => {
      if (!nameOk.value) return toast(t('home.needName'), 'warn');
      store.busy = true;
      if (mode.value === 'create') await createRoom(themeId.value);
      else if (codeOk.value) await joinRoom(code.value);
      else toast(t('home.codeLength'), 'warn');
      store.busy = false;
    };
    return { store, code, themeId, mode, go, THEMES, nameOk, codeOk };
  },
  template: `
  <main class="home">
    <LangSwitch class="home-lang" />
    <div class="hero">
      <div class="hero-emoji">🚤</div>
      <h1>{{ $t('app.name') }}</h1>
      <p>{{ $t('home.tagline') }}</p>
    </div>
    <div class="home-card">
      <div class="tabs">
        <button :class="{ on: mode === 'join' }" @click="mode = 'join'">{{ $t('home.join') }}</button>
        <button :class="{ on: mode === 'create' }" @click="mode = 'create'">{{ $t('home.create') }}</button>
      </div>
      <form @submit.prevent="go">
        <ProfileEditor />
        <label v-if="mode === 'join'" class="field">
          <span>{{ $t('home.code') }}</span>
          <input v-model="code" maxlength="6" class="code-input" placeholder="ABC123" autocapitalize="characters" @input="code = code.toUpperCase().replace(/[^A-Z0-9]/g, '')">
        </label>
        <div v-else class="field">
          <span>{{ $t('home.theme') }}</span>
          <div class="theme-choices">
            <button v-for="t in THEMES" :key="t.id" type="button" class="theme-choice" :class="{ on: themeId === t.id }" @click="themeId = t.id">
              <span class="theme-icon">{{ t.icon }}</span><b>{{ $loc(t.name) }}</b>
              <small>{{ t.zones.map(z => z.icon + ' ' + $loc(z.label)).join(' · ') }}</small>
            </button>
          </div>
        </div>
        <button class="btn primary big" :disabled="store.busy || !store.connected || !nameOk || (mode === 'join' && !codeOk)">
          {{ !store.connected ? $t('home.connecting') : mode === 'create' ? $t('home.createBtn') : $t('home.joinBtn') }}
        </button>
      </form>
    </div>
  </main>`,
};

/** Ice breaker: the host picks the game (word game or "Chaos en ville"). */
const Icebreaker = {
  components: { WordGame, ArenaGame },
  emits: ['finished'],
  setup() {
    const game = computed(() => store.room.icebreaker || 'words');
    const busy = computed(() => store.room.arena?.status === 'playing' || store.room.word?.status === 'playing');
    const choose = (g) => g !== game.value && cmd('icebreaker.set', { game: g });
    return { game, busy, choose, isHost };
  },
  template: `
    <div>
      <div v-if="isHost && !busy" class="tabs game-tabs no-capture">
        <button :class="{ on: game === 'words' }" @click="choose('words')">{{ $t('words.tab') }}</button>
        <button :class="{ on: game === 'arena' }" @click="choose('arena')">{{ $t('arena.tab') }}</button>
      </div>
      <ArenaGame v-if="game === 'arena'" />
      <WordGame v-else @finished="$emit('finished')" />
    </div>`,
};

const Lobby = {
  components: { Avatar },
  setup() {
    const link = computed(() => shareLink());
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(link.value);
        toast(t('room.linkCopied'), 'ok', 1500);
      } catch {
        toast(link.value, 'info', 8000);
      }
    };
    return { store, link, copy, isHost, theme };
  },
  template: `
  <section class="lobby">
    <div class="center-card">
      <div class="big-emoji">{{ theme.icon }}</div>
      <h2>{{ $t('lobby.welcome') }}</h2>
      <p>{{ $t('lobby.share') }}</p>
      <div class="code-big">{{ store.room.code }}</div>
      <div class="row center"><code class="link">{{ link }}</code><button class="btn small" @click="copy">{{ $t('common.copy') }}</button></div>
      <div class="lobby-people">
        <div v-for="p in store.room.participants" :key="p.id" class="lobby-person" :class="{ off: !p.online }">
          <Avatar :p="p" :size="64" ring />
          <span>{{ p.name }}<template v-if="p.id === store.room.hostId"> 👑</template></span>
        </div>
      </div>
      <p v-if="!isHost" class="muted">{{ $t('lobby.wait') }}</p>
      <p v-else class="muted">{{ $t('lobby.hostHint') }}</p>
    </div>
  </section>`,
};

const NextFacilitator = {
  components: { Avatar, SlotMachine },
  setup() {
    const next = computed(() => store.room.next);
    const winner = computed(() => (next.value.winnerId ? person(next.value.winnerId) : null));
    const candidates = computed(() => store.room.participants.filter((p) => p.online && p.id !== store.room.hostId));
    watch(() => next.value.winnerId, (v) => {
      if (!v) return;
      celebrate();
      sound.fanfare();
    });
    return { next, winner, candidates, isHost, spin: () => cmd('next.spin') };
  },
  template: `
  <section class="next-view">
    <h2>{{ $t('next.title') }}</h2>
    <SlotMachine :spin="next.spin" :winner-id="next.winnerId" />
    <div class="row center">
      <button v-if="isHost" class="btn primary big" :disabled="next.spin && !next.winnerId || !candidates.length" @click="spin">{{ $t('next.spin') }}</button>
    </div>
    <transition name="pop">
      <div v-if="winner" class="winner">
        <Avatar :p="winner" :size="96" ring />
        <div><small>{{ $t('next.winner') }}</small><strong>{{ winner.name }}</strong></div>
      </div>
    </transition>
    <p class="muted">{{ $t('next.candidates', { names: candidates.map(p => p.name).join(', ') || $t('common.nobody') }) }}</p>
  </section>`,
};

const End = {
  components: { Avatar, DetailPanel },
  setup() {
    const all = ref(false);
    const rows = computed(() => store.room.cards.map((c, i) => ({ ...c, rank: i + 1, zone: zoneById(store.room.tickets.find((t) => t.id === c.id)?.zone) })));
    const shown = computed(() => (all.value ? rows.value : rows.value.slice(0, 5)));
    const winner = computed(() => (store.room.next.winnerId ? person(store.room.next.winnerId) : null));
    onMounted(celebrate);
    const open = (r) => (ui.detailId = r.id);
    return { store, rows, shown, all, winner, person, downloadZip, open, ui };
  },
  template: `
  <section class="end-view">
    <div class="center-card">
      <div class="big-emoji">🏁</div>
      <h2>{{ $t('end.thanks') }}</h2>
      <p>{{ $t('common.actions', { n: store.room.actions.length }) }} · {{ $t('common.tickets', { n: store.room.tickets.length }) }} · {{ $t('common.shots', { n: store.room.screenshots.length }) }}</p>
      <button class="btn primary big no-capture" @click="downloadZip">{{ $t('end.download') }}</button>
    </div>
    <div class="end-grid">
      <div>
        <h3>{{ $t('end.actionPlan') }}</h3>
        <ul class="action-list">
          <li v-for="a in store.room.actions" :key="a.id" class="action-item">
            <span class="grow">{{ a.text }}</span>
            <span v-if="a.ownerId" class="owner"><Avatar :p="person(a.ownerId)" :size="20" /> {{ person(a.ownerId).name }}</span>
            <span v-if="a.due" class="due">📅 {{ a.due }}</span>
          </li>
        </ul>
        <p v-if="!store.room.actions.length" class="muted">{{ $t('common.noActions') }}</p>
      </div>
      <div>
        <h3>{{ all ? $t('end.topAll') : $t('end.top5') }}</h3>
        <ol class="ranking-list">
          <li v-for="r in shown" :key="r.id" class="rank-row" @click="open(r)">
            <span class="rk">{{ r.rank }}</span>
            <span class="rk-name" :title="r.name">{{ r.zone?.icon }} {{ r.name }}</span>
            <span class="rk-count">🗂 {{ r.ticketIds.length }}</span>
            <span class="rk-pts">{{ r.weight }}<small> pt{{ r.weight > 1 ? 's' : '' }}</small></span>
          </li>
        </ol>
        <button v-if="rows.length > 5" class="link-btn no-capture" @click="all = !all">{{ all ? $t('end.showTop') : $t('end.showAll', { n: rows.length }) }}</button>
        <p v-if="!rows.length" class="muted">{{ $t('common.noRevealed') }}</p>
      </div>
      <div v-if="winner" class="winner small">
        <Avatar :p="winner" :size="56" ring />
        <div><small>{{ $t('end.nextBy') }}</small><strong>{{ winner.name }}</strong></div>
      </div>
    </div>
    <div v-if="ui.detailId" class="overlay no-capture" @pointerdown.self="ui.detailId = null"><div class="detail-modal"><DetailPanel readonly /></div></div>
  </section>`,
};

const RoomView = {
  components: { Avatar, LangSwitch, Icebreaker, WritingView, ExpositionView, SortingView, ActionsView, NextFacilitator, Lobby, End },
  setup() {
    const room = computed(() => store.room);
    // Full-screen stage: canvas steps, and the arena while a game is running.
    const canvasPhase = computed(() => CANVAS_PHASES.includes(room.value.phase) || (room.value.phase === 'icebreaker' && room.value.icebreaker === 'arena' && room.value.arena?.status === 'playing'));
    const muted = ref(sound.muted);
    const toggleSound = () => (muted.value = sound.toggle());
    const phaseIndex = computed(() => PHASES.findIndex((p) => p.id === room.value.phase));
    const phase = computed(() => PHASES[phaseIndex.value]);
    const timerLeft = computed(() => (room.value.timer ? room.value.timer.endsAt - store.now : null));
    // Ding once when the timer reaches zero.
    watch(timerLeft, (left, before) => {
      if (left !== null && before !== null && before > 0 && left <= 0) sound.ding();
    });
    watch(() => room.value.phase, () => (ui.detailId = null, ui.editor = null));
    const showPeople = ref(false);

    async function goTo(id) {
      if (!isHost.value || id === room.value.phase) return;
      // Screenshot of the step we leave, so the archive tells the story.
      if (!['lobby', 'end'].includes(room.value.phase)) await capture(room.value.phase);
      await cmd('phase.set', { phase: id });
    }
    const step = (d) => {
      const p = PHASES[phaseIndex.value + d];
      if (p) goTo(p.id);
    };
    const timer = (min) => cmd('timer.start', { seconds: min * 60 });
    const stopTimer = () => cmd('timer.stop');
    const kick = (p) => confirm(t('room.confirmKick', { name: p.name })) && cmd('participant.kick', { pid: p.id });
    const leave = () => confirm(t('room.confirmLeave')) && leaveRoom();
    const shot = () => capture(room.value.phase, true);
    const copyLink = async () => {
      try {
        await navigator.clipboard.writeText(shareLink());
        toast(t('room.linkCopied'), 'ok', 1500);
      } catch {
        toast(shareLink(), 'info', 8000);
      }
    };
    const onWordFinished = () => {
      celebrate();
      sound.fanfare();
    };

    return { room, PHASES, phase, phaseIndex, isHost, theme, goTo, step, timerLeft, timer, stopTimer, fmtDuration, showPeople, kick, leave, shot, copyLink, onWordFinished, canvasPhase, muted, toggleSound };
  },
  template: `
  <div class="room" :class="['theme-' + theme.id, { 'canvas-room': canvasPhase }]">
    <header class="topbar no-capture">
      <div class="brand">{{ theme.icon }} <span>{{ $t('app.brand') }}</span></div>
      <nav class="stepper">
        <button v-for="(p, i) in PHASES" :key="p.id" class="step" :class="{ on: p.id === room.phase, past: i < phaseIndex, clickable: isHost }"
          :disabled="!isHost" :title="$loc(p.label)" @click="goTo(p.id)">
          <span class="step-icon">{{ p.icon }}</span><span class="step-label">{{ $loc(p.label) }}</span>
        </button>
      </nav>
      <div class="top-right">
        <span v-if="timerLeft !== null" class="timer" :class="{ over: timerLeft <= 0, soon: timerLeft > 0 && timerLeft < 30000 }">
          {{ timerLeft > 0 ? '⏱️ ' + fmtDuration(timerLeft) : $t('room.timeUp') }}
        </span>
        <button class="icon-btn sound-btn" :title="muted ? $t('room.soundOn') : $t('room.soundOff')" @click="toggleSound">{{ muted ? '🔇' : '🔊' }}</button>
        <LangSwitch />
        <button class="code-chip" :title="$t('room.copyLink')" @click="copyLink">#{{ room.code }}</button>
        <button class="people-btn" @click="showPeople = !showPeople" :title="$t('room.people', { n: room.participants.length })">
          <Avatar v-for="p in room.participants.slice(0, 5)" :key="p.id" :p="p" :size="28" />
          <span v-if="room.participants.length > 5" class="more">+{{ room.participants.length - 5 }}</span>
        </button>
      </div>
    </header>

    <div v-if="showPeople" class="people-panel no-capture">
      <div v-for="p in room.participants" :key="p.id" class="people-row">
        <Avatar :p="p" :size="32" />
        <span class="grow">{{ p.name }}<template v-if="p.id === room.hostId"> 👑</template><template v-if="p.id === room.me.id"> {{ $t('room.you') }}</template></span>
        <span class="dot" :class="{ on: p.online }" :title="p.online ? $t('room.online') : $t('room.offline')"></span>
        <button v-if="isHost && p.id !== room.hostId" class="icon-btn" :title="$t('room.remove')" @click="kick(p)">✕</button>
      </div>
      <button class="link-btn" @click="leave">{{ $t('room.leave') }}</button>
    </div>

    <div v-if="isHost" class="hostbar no-capture">
      <button class="btn small" :disabled="phaseIndex === 0" @click="step(-1)">{{ $t('host.prev') }}</button>
      <span class="host-label">{{ $t('host.label') }}</span>
      <span class="grow"></span>
      <span class="muted">{{ $t('host.timer') }}</span>
      <button class="btn small ghost" @click="timer(2)">2 min</button>
      <button class="btn small ghost" @click="timer(5)">5 min</button>
      <button class="btn small ghost" @click="timer(10)">10 min</button>
      <button v-if="room.timer" class="btn small ghost" @click="stopTimer">⏹</button>
      <button class="btn small ghost" :title="$t('host.shot')" @click="shot">📸</button>
      <span class="grow"></span>
      <button class="btn small primary" :disabled="phaseIndex === PHASES.length - 1" @click="step(1)">{{ $t('host.next') }}</button>
    </div>

    <main id="stage" class="stage" :class="{ 'canvas-stage': canvasPhase }">
      <h1 v-if="!canvasPhase" class="phase-title">{{ phase.icon }} {{ $loc(phase.label) }}</h1>
      <Lobby v-if="room.phase === 'lobby'" />
      <Icebreaker v-else-if="room.phase === 'icebreaker'" @finished="onWordFinished" />
      <WritingView v-else-if="room.phase === 'writing'" />
      <ExpositionView v-else-if="room.phase === 'exposition'" />
      <SortingView v-else-if="room.phase === 'sorting'" />
      <ActionsView v-else-if="room.phase === 'actions'" />
      <NextFacilitator v-else-if="room.phase === 'next'" />
      <End v-else-if="room.phase === 'end'" />
    </main>
  </div>`,
};

const Root = {
  components: { Home, RoomView, Toasts },
  setup() {
    onMounted(() => {
      const code = new URLSearchParams(location.search).get('code')?.toUpperCase();
      if (code && /^[A-Z0-9]{6}$/.test(code)) tryResume(code);
    });
    return { store };
  },
  template: `
    <div v-if="!store.connected && store.session" class="offline-banner">{{ $t('room.lost') }}</div>
    <div v-if="store.kicked" class="home"><div class="center-card"><div class="big-emoji">🚪</div><h2>{{ $t('room.kicked') }}</h2>
      <button class="btn" @click="store.kicked = false">{{ $t('room.backHome') }}</button></div></div>
    <RoomView v-else-if="store.room" />
    <div v-else-if="store.session" class="home"><div class="center-card"><div class="big-emoji spin">⏳</div><p>{{ $t('room.joining') }}</p></div></div>
    <Home v-else />
    <Toasts />`,
};

const app = createApp(Root).directive('focus', focusDirective);
// $t and $loc in every template (named with $ so a v-for variable such as `t` never hides them).
app.config.globalProperties.$t = t;
app.config.globalProperties.$loc = loc;
app.mount('#app');
