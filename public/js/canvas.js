// Infinite canvas: themed decor, zones, post-its, pan / zoom, drag and drop, ticket editor, detail panel.
import { store, ui, cmd, isHost, person, theme, ticketById, zoneById, markLanding, REACTIONS } from './store.js';
import { SCENE, POSTIT, ZONE_RECTS } from '/shared/themes.js';
import { Avatar } from './ui.js';
import { decorSVG } from './decor.js';
import { sound } from './sound.js';
import { t } from './i18n.js';

const { computed, ref, reactive, watch, onMounted, onBeforeUnmount, nextTick, markRaw } = Vue;

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const ZOOM_KEY = IS_MAC ? '⌘ Cmd' : 'Ctrl';
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 3;

// Camera survives phase changes (the canvas is re-mounted on each canvas phase).
const cam = reactive({ x: 0, y: 0, s: 0.5, ready: false });

/** Card data for a revealed root: members, weight, name. */
export function cardOf(rootId) {
  const c = store.room.cards.find((x) => x.id === rootId);
  if (!c) return null;
  return { ...c, ticket: ticketById.value[c.id], members: c.ticketIds.map((id) => ticketById.value[id]) };
}

export const Canvas = {
  components: { Avatar },
  // insets: screen space covered by floating panels, kept free when framing the board.
  props: { frozen: Boolean, spotlight: String, title: String, insets: { type: Object, default: () => ({}) } },
  setup(props) {
    const viewport = ref(null);
    const animate = ref(false);
    const hint = ref(false);
    const drag = ref(null); // { id, sx, sy, ox, oy, x, y, moved, canMove }
    const pan = ref(null);
    const overrides = reactive({}); // id -> { x, y } until the server confirms a move
    const myId = computed(() => store.room.me.id);
    const phase = computed(() => store.room.phase);
    const canWrite = computed(() => !props.frozen && ['writing', 'exposition'].includes(phase.value));
    const zones = computed(() => theme.value.zones.map((z, i) => ({ ...z, rect: ZONE_RECTS[i] })));
    const decor = computed(() => decorSVG(theme.value.id));

    const items = computed(() => {
      const byId = ticketById.value;
      const cards = Object.fromEntries(store.room.cards.map((c) => [c.id, c]));
      const out = [];
      for (const t of store.room.tickets) {
        if (t.hidden) out.push({ kind: 'back', t });
        else if (!t.revealed) out.push({ kind: 'own', t });
        else if (cards[t.id]) {
          const c = cards[t.id];
          const members = c.ticketIds.map((id) => byId[id]);
          out.push({ kind: 'card', t, members, weight: c.weight, name: c.name, named: c.named, authors: new Set(members.map((m) => m.authorId)) });
        }
      }
      return out;
    });

    const counters = computed(() =>
      store.room.participants.map((p) => ({ p, n: store.room.tickets.filter((t) => t.authorId === p.id && !t.revealed).length })).filter((c) => c.n > 0),
    );

    const pos = (item) => {
      if (drag.value?.id === item.t.id && drag.value.moved && drag.value.canMove) return { x: drag.value.x, y: drag.value.y };
      return overrides[item.t.id] || { x: item.t.x, y: item.t.y };
    };
    const canMove = (item) =>
      canWrite.value && item.kind !== 'back' && (item.t.authorId === myId.value || (isHost.value && item.kind === 'card'));
    // In the sorting step the board is frozen, but the host can still build piles.
    const canGroup = (item) => isHost.value && item.kind === 'card' && ['exposition', 'sorting'].includes(phase.value);
    const grabbable = (item) => canMove(item) || canGroup(item);
    const sheets = (item) => (item.kind === 'card' && item.members.length > 1 ? item.members.slice(1, 4) : []);
    const canDelete = (item) => !props.frozen && ((item.kind === 'own' && item.t.authorId === myId.value) || (isHost.value && item.kind === 'card' && item.members.length === 1));
    const dimmed = (item) => Boolean(props.spotlight) && !(item.kind === 'card' ? item.authors.has(props.spotlight) : item.t.authorId === props.spotlight);
    const lit = (item) => Boolean(props.spotlight) && item.kind === 'card' && item.authors.has(props.spotlight);

    // ---------- camera ----------
    const worldStyle = computed(() => ({
      // Hovered post-its grow more when the board is zoomed out, so they stay readable.
      '--hover': Math.min(3.2, Math.max(1.5, 1.05 / cam.s)).toFixed(2),
      transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`,
      transition: animate.value ? 'transform .5s cubic-bezier(.2,.7,.2,1)' : 'none',
    }));
    const gridStyle = computed(() => {
      const g = 32 * cam.s;
      return { backgroundSize: `${g}px ${g}px`, backgroundPosition: `${cam.x}px ${cam.y}px` };
    });
    function setAnimated(on) {
      animate.value = on;
      if (on) setTimeout(() => (animate.value = false), 520);
    }
    function zoomAt(factor, cx, cy) {
      const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.s * factor));
      cam.x = cx - ((cx - cam.x) * s) / cam.s;
      cam.y = cy - ((cy - cam.y) * s) / cam.s;
      cam.s = s;
    }
    function fitRect(r, anim = true, maxZoom = MAX_ZOOM, extra = {}) {
      const el = viewport.value;
      if (!el) return;
      const ins = { top: 64, left: 16, right: 16, bottom: 64, ...props.insets, ...extra };
      const vw = Math.max(200, el.clientWidth - ins.left - ins.right);
      const vh = Math.max(200, el.clientHeight - ins.top - ins.bottom);
      cam.s = Math.min(maxZoom, Math.min(vw / r.w, vh / r.h) * 0.96);
      cam.x = ins.left + vw / 2 - (r.x + r.w / 2) * cam.s;
      cam.y = ins.top + vh / 2 - (r.y + r.h / 2) * cam.s;
      cam.ready = true;
      setAnimated(anim);
    }
    const fitAll = (anim = true) => fitRect({ x: 0, y: 0, w: SCENE.w, h: SCENE.h }, anim);
    function focusTickets(ids) {
      const ts = ids.map((id) => ticketById.value[id]).filter((t) => t && typeof t.x === 'number');
      if (!ts.length) return;
      const x0 = Math.min(...ts.map((t) => t.x));
      const y0 = Math.min(...ts.map((t) => t.y));
      const x1 = Math.max(...ts.map((t) => t.x + POSTIT.w));
      const y1 = Math.max(...ts.map((t) => t.y + POSTIT.h));
      fitRect({ x: x0 - 120, y: y0 - 120, w: x1 - x0 + 240, h: y1 - y0 + 240 }, true, 1.3, ui.detailId ? { right: 390 } : {});
    }
    const zoomBtn = (f) => {
      const el = viewport.value;
      zoomAt(f, el.clientWidth / 2, el.clientHeight / 2);
      setAnimated(true);
    };

    let hintTimer;
    function onWheel(e) {
      e.preventDefault();
      if (!(e.metaKey || e.ctrlKey)) {
        hint.value = true;
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => (hint.value = false), 1300);
        return;
      }
      const r = viewport.value.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomAt(Math.exp(-Math.max(-30, Math.min(30, dy)) * 0.008), e.clientX - r.left, e.clientY - r.top);
    }

    // ---------- pointer: pan the background, drag post-its ----------
    function onDown(e) {
      if (e.button !== 0) return;
      const el = e.target.closest('.postit');
      if (el && !e.target.closest('button')) {
        const item = items.value.find((i) => i.t.id === el.dataset.id);
        if (!item) return;
        const p = pos(item);
        drag.value = { id: item.t.id, item, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, x: p.x, y: p.y, moved: false, canMove: grabbable(item), groupOnly: !canMove(item) };
      } else if (!e.target.closest('button, .zone-add, .canvas-ui')) {
        pan.value = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
      } else return;
      viewport.value.setPointerCapture(e.pointerId);
    }
    function onMove(e) {
      if (pan.value) {
        cam.x = pan.value.cx + e.clientX - pan.value.sx;
        cam.y = pan.value.cy + e.clientY - pan.value.sy;
      } else if (drag.value) {
        const d = drag.value;
        const dx = (e.clientX - d.sx) / cam.s;
        const dy = (e.clientY - d.sy) / cam.s;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) d.moved = true;
        d.x = d.ox + dx;
        d.y = d.oy + dy;
      }
    }
    async function onUp(e) {
      if (pan.value) {
        pan.value = null;
        return;
      }
      const d = drag.value;
      if (!d) return;
      drag.value = null;
      if (!d.moved) return clickItem(d.item);
      if (!d.canMove) return;
      // Dropped on another revealed post-it: the host builds a pile.
      const under = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.classList?.contains('postit') && n.dataset.id !== d.id);
      const target = under && items.value.find((i) => i.t.id === under.dataset.id);
      if (isHost.value && d.item.kind === 'card' && target?.kind === 'card') {
        sound.pop();
        return cmd('group.merge', { sourceId: d.id, targetId: target.t.id });
      }
      if (d.groupOnly) return; // frozen board: not dropped on a pile, the ticket goes back to its place
      overrides[d.id] = { x: d.x, y: d.y };
      const res = await cmd('ticket.move', { id: d.id, x: d.x, y: d.y });
      if (res.error) delete overrides[d.id];
      else overrides[d.id].ack = true;
    }
    // Drop local positions once the server state includes the move.
    watch(
      () => store.room,
      () => Object.keys(overrides).forEach((id) => overrides[id].ack && delete overrides[id]),
    );

    function clickItem(item) {
      if (item.kind === 'own' && !props.frozen) ui.editor = { mode: 'edit', id: item.t.id };
      else if (item.kind === 'card') ui.detailId = item.t.id;
    }
    const react = (item, r) => cmd('react.toggle', { ticketId: item.t.id, reaction: r.id });
    const reactionsOf = (item) =>
      REACTIONS.map((r) => ({ ...r, ids: item.t.reactions?.[r.id] || [] })).map((r) => ({ ...r, count: r.ids.length, mine: r.ids.includes(myId.value) }));
    async function remove(item) {
      if (confirm(t('canvas.confirmDelete'))) await cmd('ticket.delete', { id: item.t.id });
    }
    const newTicket = (zone) => (ui.editor = { mode: 'new', zone: zone.id });

    onMounted(() => {
      viewport.value.addEventListener('wheel', onWheel, { passive: false });
      // Each canvas step has its own floating panels: frame the whole board for it.
      nextTick(() => fitAll(false));
      ui.canvas = markRaw({
        fitAll,
        focusTickets,
        get: () => ({ x: cam.x, y: cam.y, s: cam.s }),
        set: (c) => Object.assign(cam, c),
      });
    });
    onBeforeUnmount(() => {
      viewport.value?.removeEventListener('wheel', onWheel);
      ui.canvas = null;
    });

    return {
      viewport, worldStyle, gridStyle, decor, zones, items, counters, pos, canMove, grabbable, sheets, canDelete, dimmed, lit, onDown, onMove, onUp, drag, pan,
      zoomBtn, fitAll, fitRect, hint, ZOOM_KEY, cam, canWrite, newTicket, react, reactionsOf, remove, person, ui, POSTIT, isHost, store,
    };
  },
  template: `
  <div class="canvas" ref="viewport" :class="{ panning: !!pan, dragging: drag && drag.moved }" :style="gridStyle"
    @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
    <div class="world" :style="worldStyle">
      <div class="decor-wrap" v-html="decor"></div>
      <div v-for="z in zones" :key="z.id" class="czone" :class="'zone-' + z.id" :style="{ left: z.rect.x + 'px', top: z.rect.y + 'px', width: z.rect.w + 'px', height: z.rect.h + 'px' }">
        <div class="czone-label">
          <span class="czone-icon">{{ z.icon }}</span><b>{{ $loc(z.label) }}</b><small>{{ $loc(z.hint) }}</small>
          <button v-if="canWrite" type="button" class="zone-add" @click.stop="newTicket(z)">{{ $t('canvas.addTicket') }}</button>
        </div>
      </div>
      <div v-for="item in items" :key="item.t.id" class="postit" :data-id="item.t.id"
        :class="['k-' + item.kind, 'zone-' + item.t.zone, {
          movable: grabbable(item), lifted: drag && drag.id === item.t.id && drag.moved && drag.canMove,
          pile: item.kind === 'card' && item.members.length > 1, dim: dimmed(item), lit: lit(item),
          'flip-in': ui.flipping[item.t.id], land: ui.landing[item.t.id], frozen }]"
        :style="{ left: pos(item).x + 'px', top: pos(item).y + 'px', '--c': person(item.t.authorId).avatar.color || '#ffe8a3' }">
        <span v-for="(m, i) in sheets(item)" :key="m.id" class="sheet" :style="{ '--i': i + 1, '--sc': person(m.authorId).avatar.color || '#ffe8a3' }"></span>
        <div v-if="item.kind === 'back'" class="face back-face"><Avatar :p="person(item.t.authorId)" :size="40" /></div>
        <div v-else class="face">
          <div class="pi-head">
            <template v-if="sheets(item).length">
              <span class="pi-avatars"><Avatar v-for="m in item.members.slice(0, 4)" :key="m.id" :p="person(m.authorId)" :size="18" /></span>
            </template>
            <template v-else>
              <Avatar :p="person(item.t.authorId)" :size="18" />
              <span class="pi-author">{{ person(item.t.authorId).name }}</span>
            </template>
            <span v-if="item.kind === 'own'" class="pi-lock" :title="$t('canvas.private')">🔒</span>
            <span v-if="item.kind === 'card'" class="pi-pts">{{ item.weight }} pt{{ item.weight > 1 ? 's' : '' }}</span>
          </div>
          <div class="pi-text" :class="{ named: item.kind === 'card' && item.named }">{{ item.kind === 'card' ? item.name : item.t.text }}</div>
          <div v-if="item.kind === 'card'" class="pi-react">
            <span v-for="r in reactionsOf(item).filter(r => r.count)" :key="r.id" :class="{ mine: r.mine }">{{ r.emoji }}{{ r.count }}</span>
          </div>
        </div>
        <span v-if="sheets(item).length" class="pile-count" :title="$t('canvas.pile', { n: item.members.length })">🗂 {{ item.members.length }}</span>
        <template v-if="item.kind !== 'back'">
          <div v-if="item.kind === 'card' && ['exposition','sorting','actions'].includes(store.room.phase)" class="pi-bar">
            <button v-for="r in reactionsOf(item)" :key="r.id" type="button" :class="{ mine: r.mine }" :title="$loc(r.label)" @click.stop="react(item, r)">{{ r.emoji }}</button>
          </div>
          <button v-if="canDelete(item)" type="button" class="pi-del" :title="$t('common.delete')" @click.stop="remove(item)">✕</button>
        </template>
      </div>
    </div>

    <div class="canvas-ui no-capture">
      <div class="cam-tools">
        <button type="button" @click="zoomBtn(0.8)" :title="$t('canvas.zoomOut')">−</button>
        <span class="zoom-val">{{ Math.round(cam.s * 100) }} %</span>
        <button type="button" @click="zoomBtn(1.25)" :title="$t('canvas.zoomIn')">＋</button>
        <button type="button" @click="fitAll()" :title="$t('canvas.showAll')">⌂</button>
        <button v-for="z in zones" :key="z.id" type="button" class="zone-jump" :title="$loc(z.label)" @click="fitRect(z.rect)">{{ z.icon }}</button>
      </div>
      <div class="cam-help">{{ $t('canvas.help', { key: ZOOM_KEY }) }}</div>
    </div>
    <div v-if="title || counters.length" class="canvas-top">
      <span v-if="title" class="canvas-title">{{ title }}</span>
      <span v-if="counters.length" class="counters"><span class="muted">{{ $t('canvas.hidden') }}</span>
        <span v-for="c in counters" :key="c.p.id" class="counter"><Avatar :p="c.p" :size="20" /> {{ c.n }}</span></span>
    </div>
    <div class="canvas-hint" :class="{ on: hint }">{{ $t('canvas.zoomHint', { key: ZOOM_KEY }) }}</div>
    <slot />
  </div>`,
};

/** Big post-it to write or edit a ticket. */
export const TicketEditor = {
  setup() {
    const text = ref('');
    const zone = ref(null);
    const busy = ref(false);
    const area = ref(null);
    const editing = computed(() => ui.editor?.mode === 'edit' ? ticketById.value[ui.editor.id] : null);
    watch(
      () => ui.editor,
      (e) => {
        if (!e) return;
        text.value = e.mode === 'edit' ? editing.value?.text || '' : '';
        zone.value = e.mode === 'edit' ? editing.value?.zone : e.zone;
        nextTick(() => area.value?.focus());
      },
      { immediate: true },
    );
    const close = () => (ui.editor = null);
    async function save() {
      const t = text.value.trim();
      if (!t || busy.value) return;
      busy.value = true;
      if (ui.editor.mode === 'new') {
        const res = await cmd('ticket.add', { zone: zone.value, text: t });
        if (res.ok) {
          markLanding(res.id);
          sound.pop();
          close();
        }
      } else {
        const res = await cmd('ticket.update', { id: ui.editor.id, text: t, ...(zone.value !== editing.value.zone ? { zone: zone.value } : {}) });
        if (res.ok) close();
      }
      busy.value = false;
    }
    async function remove() {
      if (!confirm(t('canvas.confirmDelete'))) return;
      const res = await cmd('ticket.delete', { id: ui.editor.id });
      if (res.ok) close();
    }
    const color = computed(() => person(store.room.me.id).avatar.color || '#ffe8a3');
    return { ui, text, zone, theme, save, close, remove, area, busy, color, zoneById };
  },
  template: `
  <div v-if="ui.editor" class="overlay no-capture" @pointerdown.self="close">
    <form class="big-postit" :class="'zone-' + zone" :style="{ '--c': color }" @submit.prevent="save">
      <div class="big-zones">
        <button v-for="z in theme.zones" :key="z.id" type="button" class="chip-zone" :class="{ on: zone === z.id }" @click="zone = z.id">{{ z.icon }} {{ $loc(z.label) }}</button>
      </div>
      <textarea ref="area" v-model="text" maxlength="280" :placeholder="$t('editor.placeholder')" @keydown.enter.exact.prevent="save" @keydown.esc="close"></textarea>
      <div class="big-foot">
        <small class="muted">{{ $t('editor.help', { n: text.length }) }}</small>
        <span class="grow"></span>
        <button v-if="ui.editor.mode === 'edit'" type="button" class="btn ghost small" @click="remove">{{ $t('editor.delete') }}</button>
        <button type="button" class="btn ghost small" @click="close">{{ $t('common.cancel') }}</button>
        <button class="btn primary small" :disabled="!text.trim() || busy">{{ ui.editor.mode === 'new' ? $t('editor.stick') : $t('common.save') }}</button>
      </div>
    </form>
  </div>`,
};

/** Side panel with a ticket or a pile: name, votes, tickets, host tools. */
export const DetailPanel = {
  components: { Avatar },
  props: { readonly: Boolean },
  setup(props) {
    const card = computed(() => (ui.detailId ? cardOf(ui.detailId) || cardOf(ticketById.value[ui.detailId]?.groupId) : null));
    const name = ref('');
    const renaming = ref(false);
    watch(card, (c) => {
      if (!c) renaming.value = false;
      name.value = c?.named ? c.name : '';
    });
    const myId = computed(() => store.room.me.id);
    const reactions = computed(() =>
      REACTIONS.map((r) => {
        const ids = card.value?.ticket.reactions?.[r.id] || [];
        return { ...r, count: ids.length, mine: ids.includes(myId.value), who: ids.map((i) => person(i).name).join(', ') };
      }),
    );
    const canReact = computed(() => !props.readonly && ['exposition', 'sorting', 'actions'].includes(store.room.phase));
    const react = (r) => canReact.value && cmd('react.toggle', { ticketId: card.value.id, reaction: r.id });
    async function rename() {
      await cmd('group.rename', { id: card.value.id, name: name.value.trim() || null });
      renaming.value = false;
    }
    const split = (t) => cmd('group.split', { ticketId: t.id });
    const actions = computed(() => store.room.actions.filter((a) => card.value && a.ticketId === card.value.id));
    const close = () => (ui.detailId = null);
    const focus = () => ui.canvas?.focusTickets([card.value.id]);
    return { card, name, renaming, rename, reactions, react, canReact, split, isHost, person, zoneById, close, actions, focus, ui };
  },
  template: `
  <transition name="slide">
    <aside v-if="card" class="detail no-capture" @pointerdown.stop>
      <header class="detail-head">
        <span class="detail-zone">{{ zoneById(card.ticket.zone)?.icon }} {{ $loc(zoneById(card.ticket.zone)?.label) }}</span>
        <span class="grow"></span>
        <button v-if="ui.canvas" class="icon-btn" :title="$t('detail.focus')" @click="focus">🔍</button>
        <button class="icon-btn" :title="$t('common.close')" @click="close">✕</button>
      </header>
      <div v-if="card.members.length > 1 || card.named" class="detail-name">
        <template v-if="renaming">
          <input v-model="name" maxlength="80" :placeholder="$t('detail.groupName')" @keydown.enter="rename" @keydown.esc="renaming = false" v-focus>
          <button class="btn small primary" @click="rename">OK</button>
        </template>
        <template v-else>
          <h3>{{ card.name }}</h3>
          <button v-if="isHost && !readonly" class="link-btn" @click="renaming = true">{{ $t('detail.rename') }}</button>
        </template>
      </div>
      <div class="detail-stats"><b>{{ card.weight }} pt{{ card.weight > 1 ? 's' : '' }}</b> · {{ $t('common.tickets', { n: card.members.length }) }}</div>
      <div class="reactions big">
        <button v-for="r in reactions" :key="r.id" type="button" class="reaction" :class="{ mine: r.mine, has: r.count }" :disabled="!canReact" :title="$loc(r.label) + (r.who ? ' — ' + r.who : '')" @click="react(r)">
          <span>{{ r.emoji }}</span><b v-if="r.count">{{ r.count }}</b>
        </button>
      </div>
      <ul class="detail-list">
        <li v-for="t in card.members" :key="t.id" class="detail-item" :class="'zone-' + t.zone">
          <div class="ticket-head"><Avatar :p="person(t.authorId)" :size="22" /><span class="ticket-author">{{ person(t.authorId).name }}</span>
            <button v-if="isHost && !readonly && card.members.length > 1" class="link-btn" @click="split(t)">{{ $t('ticket.detach') }}</button></div>
          <p>{{ t.text }}</p>
        </li>
      </ul>
      <div v-if="actions.length" class="detail-actions">
        <h4>{{ $t('detail.actions') }}</h4>
        <div v-for="a in actions" :key="a.id" class="action-item"><span class="grow">{{ a.text }}</span>
          <span v-if="a.ownerId" class="owner"><Avatar :p="person(a.ownerId)" :size="18" /> {{ person(a.ownerId).name }}</span></div>
      </div>
    </aside>
  </transition>`,
};
