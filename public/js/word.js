// Word game (ice breaker): same secret word for everybody, 7 attempts, podium.
import { store, cmd, isHost, person, toast } from './store.js';
import { Avatar } from './ui.js';
import { sound } from './sound.js';
import { t, lang, LANGS } from './i18n.js';

const { computed, ref, watch, onMounted, onBeforeUnmount } = Vue;

const MAX_ATTEMPTS = 7;
// On-screen keyboard: same layout as the player's physical keyboard, whatever the language of the word.
// (Typing on the physical keyboard already works with any layout: the browser gives the letter typed.)
const KEYBOARDS = {
  azerty: ['AZERTYUIOP'.split(''), 'QSDFGHJKLM'.split(''), ['⏎', ...'WXCVBN'.split(''), '⌫']],
  qwerty: ['QWERTYUIOP'.split(''), 'ASDFGHJKL'.split(''), ['⏎', ...'ZXCVBNM'.split(''), '⌫']],
};
// Guess from the browser languages (French speakers in France and Belgium mostly use AZERTY)…
const layout = ref((navigator.languages || [navigator.language]).some((l) => /^fr(-(FR|BE))?$/i.test(l)) ? 'azerty' : 'qwerty');
// …then read the real layout where the browser allows it (Chrome, Edge).
navigator.keyboard?.getLayoutMap?.()
  .then((map) => {
    const q = map.get('KeyQ');
    if (q) layout.value = q === 'a' ? 'azerty' : 'qwerty';
  })
  .catch(() => {});
const RANK = { g: 3, y: 2, n: 1 };
const FLIP_STEP = 300; // ms between two letters
const FLIP_DUR = 500;

export const WordGame = {
  components: { Avatar },
  emits: ['finished'],
  setup(props, { emit }) {
    const typed = ref('');
    const shake = ref(false);
    const length = ref(null);
    const wordLang = ref(lang.value); // language of the secret word, chosen by the host
    const KEY_ROWS = computed(() => KEYBOARDS[layout.value]);
    const animRow = ref(-1); // row being revealed letter by letter
    const locked = ref(false);
    const w = computed(() => store.room.word);
    const myId = computed(() => store.room.me.id);
    const mine = computed(() => w.value?.players[myId.value] || { guesses: [], solvedAt: null, failed: false });
    const finished = computed(() => mine.value.solvedAt || mine.value.failed);
    const playing = computed(() => w.value?.status === 'playing');
    const done = computed(() => w.value?.status === 'done');

    const rows = computed(() => {
      const out = [];
      const len = w.value?.length || 5;
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        const g = mine.value.guesses[i];
        if (g) out.push({ letters: g.word.split(''), colors: g.colors.split(''), state: 'done', anim: i === animRow.value });
        else if (i === mine.value.guesses.length && playing.value && !finished.value)
          out.push({ letters: typed.value.padEnd(len, ' ').split(''), colors: [], state: 'current' });
        else out.push({ letters: Array(len).fill(' '), colors: [], state: 'empty' });
      }
      return out;
    });

    const keyColors = computed(() => {
      const map = {};
      for (const [gi, g] of mine.value.guesses.entries()) {
        if (gi === animRow.value) continue; // the keyboard updates once the flip is over
        g.word.split('').forEach((l, i) => {
          const c = g.colors[i];
          if (!map[l] || RANK[c] > RANK[map[l]]) map[l] = c;
        });
      }
      return map;
    });

    const others = computed(() =>
      store.room.participants
        .filter((p) => p.id !== myId.value)
        .map((p) => ({ p, data: w.value?.players[p.id] || { guesses: [], solvedAt: null, failed: false } })),
    );

    const remaining = computed(() => (w.value?.endsAt ? Math.max(0, w.value.endsAt - store.now) : null));

    const ranking = computed(() =>
      (w.value?.ranking || []).map((r, i) => ({ ...r, rank: i + 1, p: person(r.id) })),
    );
    const losers = computed(() => store.room.participants.filter((p) => w.value?.players[p.id] && !w.value.players[p.id].solvedAt));

    // A new guess: reveal its letters one by one, keyboard locked meanwhile.
    watch(
      () => mine.value.guesses.length,
      (n, before) => {
        if (!(n > (before || 0)) || before === undefined) return;
        const len = mine.value.guesses[n - 1].word.length;
        animRow.value = n - 1;
        locked.value = true;
        for (let j = 0; j < len; j++) setTimeout(() => sound.flip(), j * FLIP_STEP + FLIP_DUR / 2);
        setTimeout(() => {
          animRow.value = -1;
          locked.value = false;
        }, (len - 1) * FLIP_STEP + FLIP_DUR + 50);
      },
    );

    async function press(k) {
      if (!playing.value || finished.value || locked.value) return;
      const len = w.value.length;
      if (k === '⌫' || k === 'Backspace') typed.value = typed.value.slice(0, -1);
      else if (k === '⏎' || k === 'Enter') {
        if (typed.value.length !== len) return bump(t('words.needLetters', { n: len }));
        const res = await cmd('word.guess', { word: typed.value });
        if (res.notice) return bump(t(`err.${res.notice}`));
        if (res.ok) typed.value = '';
      } else if (/^[a-zA-Z]$/.test(k) && typed.value.length < len) typed.value += k.toUpperCase();
    }
    function bump(msg) {
      shake.value = true;
      setTimeout(() => (shake.value = false), 500);
      toast(msg, 'warn', 2000);
    }
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'Enter' || e.key === 'Backspace' || /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        press(e.key);
      }
    }
    onMounted(() => window.addEventListener('keydown', onKey));
    onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
    watch(() => w.value?.round, () => (typed.value = ''));
    watch(done, (v, old) => v && !old && emit('finished'));

    const start = () => cmd('word.start', { length: length.value, lang: wordLang.value });
    const end = () => cmd('word.end');
    const secs = (ms) => (ms / 1000).toFixed(1);

    return { FLIP_STEP, LANGS, wordLang, w, rows, keyColors, KEY_ROWS, press, shake, others, mine, finished, playing, done, remaining, ranking, losers, isHost, start, end, length, secs, MAX_ATTEMPTS };
  },
  template: `
  <section class="word-game">
    <div v-if="!w" class="center-card">
      <div class="big-emoji">🔤</div>
      <h2>{{ $t('words.title') }}</h2>
      <p>{{ $t('words.rules') }}<br>
        <span class="chip g">{{ $t('words.good') }}</span> <span class="chip y">{{ $t('words.misplaced') }}</span> <span class="chip n">{{ $t('words.absent') }}</span></p>
      <p>{{ $t('words.win') }}</p>
      <div v-if="isHost" class="row center">
        <select v-model="wordLang" :aria-label="$t('words.lang')">
          <option v-for="l in LANGS" :key="l" :value="l">{{ $t('lang.' + l) }}</option>
        </select>
        <select v-model="length" :aria-label="$t('words.length')">
          <option :value="null">{{ $t('words.randomLength') }}</option>
          <option v-for="n in [5,6,7,8]" :key="n" :value="n">{{ $t('words.letters', { n }) }}</option>
        </select>
        <button class="btn primary" @click="start">{{ $t('words.start') }}</button>
      </div>
      <p v-else class="muted">{{ $t('words.wait') }}</p>
    </div>

    <div v-else class="word-layout">
      <div class="word-main">
        <div class="word-status">
          <span class="pill">{{ $t('words.round', { round: w.round, n: w.length, lang: $t('lang.' + w.lang) }) }}</span>
          <span v-if="playing && remaining !== null" class="pill hot">{{ $t('words.endsIn', { s: Math.ceil(remaining / 1000) }) }}</span>
          <span v-if="playing && mine.solvedAt" class="pill ok">{{ $t('words.found', { n: mine.guesses.length }) }}</span>
          <span v-if="playing && mine.failed" class="pill ko">{{ $t('words.noTries') }}</span>
          <span v-if="done" class="pill">{{ $t('words.was') }} <b>{{ w.secret }}</b></span>
        </div>

        <div class="grid" :class="{ shake }" :style="{ '--len': w.length }">
          <div v-for="(r, i) in rows" :key="i" class="grid-row" :class="r.state">
            <div v-for="(l, j) in r.letters" :key="j" class="cell" :class="[r.colors[j], { filled: l.trim(), flip: r.anim }]" :style="r.anim ? { animationDelay: (j * FLIP_STEP) + 'ms' } : null">{{ l }}</div>
          </div>
        </div>

        <div v-if="playing && !finished" class="keyboard">
          <div v-for="(row, i) in KEY_ROWS" :key="i" class="kb-row">
            <button v-for="k in row" :key="k" type="button" class="key" :class="[keyColors[k], { wide: k.length > 1 }]" @click="press(k)">{{ k }}</button>
          </div>
        </div>

        <div v-if="done" class="podium-wrap">
          <p v-if="!ranking.length" class="lead">{{ $t('words.nobody') }}</p>
          <div v-else class="podium">
            <div v-for="slot in [2, 1, 3]" :key="slot" class="podium-slot" :class="'p' + slot">
              <template v-if="ranking[slot - 1]">
                <Avatar :p="ranking[slot - 1].p" :size="slot === 1 ? 72 : 56" ring />
                <div class="podium-name">{{ ranking[slot - 1].p.name }}</div>
                <div class="podium-meta">{{ $t('words.tries', { n: ranking[slot - 1].attempts }) }} · {{ secs(ranking[slot - 1].ms) }} s</div>
              </template>
              <div class="podium-step">{{ ['🥇','🥈','🥉'][slot - 1] }}</div>
            </div>
          </div>
          <ol v-if="ranking.length > 3" class="rest" start="4">
            <li v-for="r in ranking.slice(3)" :key="r.id">{{ r.p.name }} — {{ $t('words.tries', { n: r.attempts }) }}, {{ secs(r.ms) }} s</li>
          </ol>
          <p v-if="losers.length" class="muted">{{ $t('words.missed', { names: losers.map(p => p.name).join(', ') }) }}</p>
          <div v-if="isHost" class="row center">
            <select v-model="wordLang" :aria-label="$t('words.lang')">
              <option v-for="l in LANGS" :key="l" :value="l">{{ $t('lang.' + l) }}</option>
            </select>
            <select v-model="length" :aria-label="$t('words.length')">
              <option :value="null">{{ $t('words.randomLength') }}</option>
              <option v-for="n in [5,6,7,8]" :key="n" :value="n">{{ $t('words.letters', { n }) }}</option>
            </select>
            <button class="btn" @click="start">{{ $t('words.again') }}</button>
          </div>
        </div>
        <div v-if="playing && isHost" class="row center">
          <button class="btn ghost small" @click="end">{{ $t('words.stop') }}</button>
        </div>
      </div>

      <aside class="word-side">
        <h3>{{ $t('words.others') }}</h3>
        <div v-for="o in others" :key="o.p.id" class="mini-player" :class="{ solved: o.data.solvedAt, failed: o.data.failed }">
          <div class="mini-head">
            <Avatar :p="o.p" :size="28" />
            <span class="grow">{{ o.p.name }}</span>
            <span v-if="o.data.solvedAt">✅ {{ o.data.guesses.length }}</span>
            <span v-else-if="o.data.failed">😵</span>
            <span v-else class="muted">{{ o.data.guesses.length }}/{{ MAX_ATTEMPTS }}</span>
          </div>
          <div class="mini-grid">
            <div v-for="(g, i) in o.data.guesses" :key="i" class="mini-row">
              <span v-for="(c, j) in g.colors.split('')" :key="j" class="mini-cell" :class="c">{{ done && g.word ? g.word[j] : '' }}</span>
            </div>
          </div>
        </div>
        <p v-if="!others.length" class="muted">{{ $t('words.alone') }}</p>
      </aside>
    </div>
  </section>`,
};
