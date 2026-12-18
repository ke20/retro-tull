// Phase views built on the canvas (writing, exposition, sorting) and the compact action plan.
import { store, ui, cmd, isHost, person, ticketById, zoneById } from './store.js';
import { Avatar } from './ui.js';
import { Wheel } from './draws.js';
import { Canvas, TicketEditor, DetailPanel, cardOf } from './canvas.js';
import { t, lang } from './i18n.js';

const { computed, ref, reactive, watch } = Vue;

export const WritingView = {
  components: { Canvas, TicketEditor, DetailPanel },
  template: `
  <div class="canvas-phase">
    <Canvas :title="$t('writing.title')">
      <DetailPanel />
    </Canvas>
    <TicketEditor />
  </div>`,
};

export const ExpositionView = {
  components: { Avatar, Wheel, Canvas, TicketEditor, DetailPanel },
  setup() {
    const open = ref(true);
    const expo = computed(() => store.room.expo);
    const candidates = computed(() => store.room.participants.filter((p) => p.online && !expo.value.presented.includes(p.id)).map((p) => p.id));
    const current = computed(() => (expo.value.current && !expo.value.spin ? person(expo.value.current) : null));
    const presented = computed(() => expo.value.presented.map(person));
    const spin = () => cmd('expo.spin');
    const reset = () => confirm(t('expo.confirmReset')) && cmd('expo.reset');
    const showMine = () => {
      const ids = store.room.tickets.filter((t) => t.authorId === expo.value.current && t.revealed).map((t) => (t.groupId && ticketById.value[t.groupId] ? t.groupId : t.id));
      ui.canvas?.focusTickets([...new Set(ids)]);
    };
    return { open, expo, candidates, current, presented, spin, reset, showMine, isHost };
  },
  template: `
  <div class="canvas-phase">
    <Canvas :title="$t('expo.title')" :spotlight="current ? current.id : null" :insets="{ left: open ? 300 : 70 }">
      <div class="float-panel" :class="{ closed: !open }" @pointerdown.stop>
        <button class="float-toggle" @click="open = !open">{{ open ? '◀' : '🎡' }}</button>
        <template v-if="open">
          <Wheel :candidates="expo.spin ? expo.spin.candidates : candidates" :spin="expo.spin" />
          <div class="row center">
            <button v-if="isHost" class="btn primary" :disabled="!!expo.spin || !candidates.length" @click="spin">{{ $t('expo.spin') }}</button>
          </div>
          <div v-if="current" class="current-speaker">
            <Avatar :p="current" :size="48" ring />
            <div class="grow"><small>{{ $t('expo.speaking') }}</small><strong>{{ current.name }}</strong></div>
          </div>
          <button v-if="current" class="btn small" @click="showMine">{{ $t('expo.showTickets') }}</button>
          <p v-if="!expo.spin && !candidates.length" class="muted center">{{ $t('expo.allDone') }}</p>
          <div v-if="presented.length" class="presented">
            <small class="muted">{{ $t('expo.done') }}</small>
            <div class="avatars-row"><Avatar v-for="p in presented" :key="p.id" :p="p" :size="26" /></div>
            <button v-if="isHost" class="link-btn" @click="reset">{{ $t('expo.reset') }}</button>
          </div>
          <p class="hint">{{ $t('expo.hint') }}</p>
          <p v-if="isHost" class="hint">{{ $t('expo.hostHint') }}</p>
        </template>
      </div>
      <DetailPanel />
    </Canvas>
    <TicketEditor />
  </div>`,
};

/** Live ranking: groups stay put on the canvas, only this list moves. */
export const Ranking = {
  setup() {
    const prev = reactive({});
    const rows = computed(() => store.room.cards.map((c, i) => ({ ...c, rank: i + 1, zone: zoneById(ticketById.value[c.id]?.zone) })));
    const up = reactive({});
    watch(rows, (list) => {
      for (const r of list) {
        if (prev[r.id] && r.rank < prev[r.id]) {
          up[r.id] = true;
          setTimeout(() => delete up[r.id], 1500);
        }
        prev[r.id] = r.rank;
      }
    }, { immediate: true });
    const open = (r) => {
      ui.detailId = r.id;
      ui.canvas?.focusTickets([r.id]);
    };
    return { rows, up, open, ui };
  },
  template: `
  <aside class="ranking" @pointerdown.stop>
    <h3>{{ $t('ranking.title') }}</h3>
    <transition-group name="list" tag="ol">
      <li v-for="r in rows" :key="r.id" :class="{ up: up[r.id], on: ui.detailId === r.id }" @click="open(r)">
        <span class="rk">{{ r.rank }}</span>
        <span class="rk-name" :title="r.name">{{ r.zone?.icon }} {{ r.name }}</span>
        <span class="rk-count" :title="$t('common.tickets', { n: r.ticketIds.length })">🗂 {{ r.ticketIds.length }}</span>
        <span class="rk-pts">{{ r.weight }}<small> pt{{ r.weight > 1 ? 's' : '' }}</small></span>
        <span v-if="up[r.id]" class="rk-up">▲</span>
      </li>
    </transition-group>
    <p v-if="!rows.length" class="muted">{{ $t('common.noRevealed') }}</p>
  </aside>`,
};

export const SortingView = {
  components: { Canvas, DetailPanel, Ranking },
  setup: () => ({ isHost }),
  template: `
  <div class="canvas-phase">
    <Canvas frozen :title="isHost ? $t('sorting.hostTitle') : $t('sorting.title')" :insets="{ left: 360 }">
      <Ranking />
      <DetailPanel />
    </Canvas>
  </div>`,
};

const emptyForm = () => ({ id: null, text: '', ownerId: null, due: null, ticketId: null });
const fmtDate = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(lang.value, { day: 'numeric', month: 'short' }) : '');

/** Compact ranked rows, expandable, with the host form on the right. */
export const ActionsView = {
  components: { Avatar },
  setup() {
    const form = reactive(emptyForm());
    const expanded = reactive({});
    const rows = computed(() => store.room.cards.map((c, i) => ({ ...cardOf(c.id), rank: i + 1 })));
    const actionsFor = (id) => store.room.actions.filter((a) => a.ticketId === id);
    const free = computed(() => store.room.actions.filter((a) => !a.ticketId || !store.room.cards.some((c) => c.id === a.ticketId)));
    const focusText = () => setTimeout(() => document.getElementById('action-text')?.focus(), 0);
    const prepare = (id) => {
      Object.assign(form, emptyForm(), { ticketId: id });
      focusText();
    };
    const edit = (a) => {
      Object.assign(form, { id: a.id, text: a.text, ownerId: a.ownerId, due: a.due, ticketId: a.ticketId });
      focusText();
    };
    const reset = () => Object.assign(form, emptyForm());
    async function submit() {
      const payload = { text: form.text.trim(), ownerId: form.ownerId || null, due: form.due || null, ticketId: form.ticketId || null };
      if (!payload.text) return;
      const res = form.id ? await cmd('action.update', { id: form.id, ...payload }) : await cmd('action.add', payload);
      if (res.ok) reset();
    }
    const remove = (a) => confirm(t('actions.confirmDelete')) && cmd('action.delete', { id: a.id });
    const short = (t) => (t.length > 60 ? t.slice(0, 57) + '…' : t);
    return { form, expanded, rows, actionsFor, free, prepare, edit, reset, submit, remove, isHost, person, short, fmtDate, store, zoneById };
  },
  template: `
  <section class="actions-view">
    <div class="rows">
      <div v-for="r in rows" :key="r.id" class="row-card" :class="{ selected: form.ticketId === r.id }">
        <div class="row-main" @click="expanded[r.id] = !expanded[r.id]">
          <span class="rk">{{ r.rank }}</span>
          <span class="chev">{{ expanded[r.id] ? '▾' : '▸' }}</span>
          <span class="rk-name">{{ zoneById(r.ticket.zone)?.icon }} {{ r.name }}</span>
          <span class="rk-count">🗂 {{ r.members.length }}</span>
          <span class="rk-pts">{{ r.weight }}<small> pt{{ r.weight > 1 ? 's' : '' }}</small></span>
          <button v-if="isHost" class="btn small" @click.stop="prepare(r.id)">{{ $t('actions.add') }}</button>
        </div>
        <ul v-if="expanded[r.id]" class="row-tickets">
          <li v-for="t in r.members" :key="t.id"><Avatar :p="person(t.authorId)" :size="20" /> {{ t.text }}</li>
        </ul>
        <ul v-if="actionsFor(r.id).length" class="action-list">
          <li v-for="a in actionsFor(r.id)" :key="a.id" class="action-item">
            <span class="grow">🎯 {{ a.text }}</span>
            <span v-if="a.ownerId" class="owner"><Avatar :p="person(a.ownerId)" :size="20" /> {{ person(a.ownerId).name }}</span>
            <span v-if="a.due" class="due">📅 {{ fmtDate(a.due) }}</span>
            <template v-if="isHost"><button class="icon-btn" :title="$t('common.edit')" @click="edit(a)">✎</button><button class="icon-btn" :title="$t('common.delete')" @click="remove(a)">✕</button></template>
          </li>
        </ul>
      </div>
      <p v-if="!rows.length" class="muted">{{ $t('common.noRevealed') }}</p>
    </div>

    <aside class="actions-side">
      <form v-if="isHost" class="action-form" @submit.prevent="submit">
        <h3>{{ form.id ? $t('actions.editTitle') : $t('actions.newTitle') }}</h3>
        <label class="field"><span>{{ $t('actions.text') }}</span>
          <textarea id="action-text" v-model="form.text" rows="3" maxlength="300" :placeholder="$t('actions.placeholder')"></textarea></label>
        <label class="field"><span>{{ $t('actions.owner') }}</span>
          <select v-model="form.ownerId"><option :value="null">{{ $t('actions.noOwner') }}</option>
            <option v-for="p in store.room.participants" :key="p.id" :value="p.id">{{ p.name }}</option></select></label>
        <label class="field"><span>{{ $t('actions.due') }}</span><input type="date" v-model="form.due"></label>
        <label class="field"><span>{{ $t('actions.ticket') }}</span>
          <select v-model="form.ticketId"><option :value="null">{{ $t('actions.noTicket') }}</option>
            <option v-for="r in rows" :key="r.id" :value="r.id">{{ r.rank }}. {{ short(r.name) }} ({{ r.weight }} pts)</option></select></label>
        <div class="row">
          <button class="btn primary" :disabled="!form.text.trim()">{{ form.id ? $t('common.save') : $t('common.add') }}</button>
          <button v-if="form.id || form.text" type="button" class="btn ghost" @click="reset">{{ $t('common.cancel') }}</button>
        </div>
      </form>
      <div class="free-actions">
        <h3>{{ $t('actions.freeTitle') }}</h3>
        <ul class="action-list">
          <li v-for="a in free" :key="a.id" class="action-item">
            <span class="grow">🎯 {{ a.text }}</span>
            <span v-if="a.ownerId" class="owner"><Avatar :p="person(a.ownerId)" :size="20" /> {{ person(a.ownerId).name }}</span>
            <span v-if="a.due" class="due">📅 {{ fmtDate(a.due) }}</span>
            <template v-if="isHost"><button class="icon-btn" :title="$t('common.edit')" @click="edit(a)">✎</button><button class="icon-btn" :title="$t('common.delete')" @click="remove(a)">✕</button></template>
          </li>
        </ul>
        <p v-if="!free.length" class="muted">{{ $t('actions.noneFree') }}</p>
      </div>
      <p v-if="!isHost" class="hint">{{ $t('actions.hostWrites') }}</p>
    </aside>
  </section>`,
};
