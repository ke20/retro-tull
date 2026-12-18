// Small shared components.
import { store, cmd, person, isHost, zoneById, REACTIONS, AVATARS, AVATAR_COLORS, toast } from './store.js';
import { t, lang, setLang, LANGS } from './i18n.js';

const { computed, ref } = Vue;

export const Avatar = {
  props: { p: Object, size: { type: Number, default: 40 }, ring: Boolean },
  template: `
    <span class="avatar" :class="{ ring, offline: p && p.online === false }" :style="{ width: size + 'px', height: size + 'px', fontSize: size * 0.58 + 'px', background: bg }" :title="p && p.name">
      <img v-if="p && p.avatar && p.avatar.kind === 'image'" :src="p.avatar.url" alt="" draggable="false">
      <span v-else>{{ p && p.avatar ? p.avatar.emoji : '👻' }}</span>
    </span>`,
  computed: {
    bg() {
      return this.p?.avatar?.kind === 'emoji' ? this.p.avatar.color : '#ddd';
    },
  },
};

/** Name + avatar picker + photo upload (cropped and resized to 128 px in the browser). */
export const ProfileEditor = {
  components: { Avatar },
  setup() {
    const profile = store.profile;
    const fileInput = ref(null);
    const preview = computed(() => ({
      name: profile.name,
      avatar: profile.avatar.kind === 'image' ? { kind: 'image', url: profile.avatar.data } : profile.avatar,
    }));
    function pick(emoji) {
      profile.avatar = { kind: 'emoji', emoji, color: profile.avatar.color || AVATAR_COLORS[0] };
    }
    function color(c) {
      if (profile.avatar.kind === 'emoji') profile.avatar = { ...profile.avatar, color: c };
    }
    async function upload(e) {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!/^image\/(png|jpeg|webp|gif|heic|heif)$/.test(file.type)) return toast(t('profile.badImage'), 'error');
      try {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.src = url;
        await img.decode();
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 128;
        canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 128, 128);
        URL.revokeObjectURL(url);
        profile.avatar = { kind: 'image', data: canvas.toDataURL('image/jpeg', 0.85) };
      } catch {
        toast(t('profile.unreadable'), 'error');
      }
    }
    return { profile, preview, AVATARS, AVATAR_COLORS, pick, color, upload, fileInput };
  },
  template: `
    <div class="profile-editor">
      <div class="profile-head">
        <Avatar :p="preview" :size="72" ring />
        <label class="field grow">
          <span>{{ $t('profile.name') }}</span>
          <input v-model="profile.name" maxlength="24" :placeholder="$t('profile.placeholder')" autocomplete="nickname">
        </label>
      </div>
      <div class="avatar-grid">
        <button v-for="a in AVATARS" :key="a" type="button" class="avatar-choice" :class="{ on: profile.avatar.kind === 'emoji' && profile.avatar.emoji === a }" @click="pick(a)">{{ a }}</button>
        <button type="button" class="avatar-choice upload" :title="$t('profile.photo')" @click="fileInput.click()">📷</button>
        <input ref="fileInput" type="file" accept="image/*" hidden @change="upload">
      </div>
      <div v-if="profile.avatar.kind === 'emoji'" class="color-row">
        <button v-for="c in AVATAR_COLORS" :key="c" type="button" class="swatch" :class="{ on: profile.avatar.color === c }" :style="{ background: c }" @click="color(c)" :aria-label="$t('profile.color', { c })"></button>
      </div>
    </div>`,
};

export const Reactions = {
  props: { ticket: Object },
  setup(props) {
    const counts = computed(() =>
      REACTIONS.map((r) => {
        const ids = props.ticket.reactions?.[r.id] || [];
        return { ...r, count: ids.length, mine: ids.includes(store.room.me.id), who: ids.map((i) => person(i).name).join(', ') };
      }),
    );
    const open = computed(() => ['exposition', 'sorting', 'actions'].includes(store.room.phase));
    const toggle = (r) => open.value && cmd('react.toggle', { ticketId: props.ticket.id, reaction: r.id });
    return { counts, toggle, open };
  },
  template: `
    <div class="reactions">
      <button v-for="r in counts" :key="r.id" type="button" class="reaction" :class="{ mine: r.mine, has: r.count, positive: r.points }" :disabled="!open"
        :title="$loc(r.label) + (r.who ? ' — ' + r.who : '')" @click.stop="toggle(r)">
        <span>{{ r.emoji }}</span><b v-if="r.count">{{ r.count }}</b>
      </button>
    </div>`,
};

/** A revealed or own ticket. Hidden tickets of others are rendered by the board as card backs. */
export const TicketCard = {
  components: { Avatar, Reactions },
  props: { ticket: Object, members: { type: Array, default: () => [] }, weight: { type: Number, default: null }, showZone: Boolean, compact: Boolean },
  setup(props) {
    const editing = ref(false);
    const draft = ref('');
    const mine = computed(() => props.ticket.authorId === store.room.me.id);
    const canEdit = computed(() => mine.value && !props.ticket.revealed);
    const canDelete = computed(() => (mine.value && !props.ticket.revealed) || isHost.value);
    const draggable = computed(
      () => (canEdit.value && ['writing', 'exposition'].includes(store.room.phase)) || (isHost.value && props.ticket.revealed && ['exposition', 'sorting', 'actions'].includes(store.room.phase)),
    );
    const zone = computed(() => zoneById(props.ticket.zone));
    function startEdit() {
      if (!canEdit.value) return;
      draft.value = props.ticket.text;
      editing.value = true;
    }
    async function save() {
      const text = draft.value.trim();
      editing.value = false;
      if (text && text !== props.ticket.text) await cmd('ticket.update', { id: props.ticket.id, text });
    }
    async function remove() {
      if (confirm(t('canvas.confirmDelete'))) await cmd('ticket.delete', { id: props.ticket.id });
    }
    function dragStart(e) {
      e.dataTransfer.setData('text/x-ticket', props.ticket.id);
      e.dataTransfer.effectAllowed = 'move';
    }
    function drop(e) {
      const id = e.dataTransfer.getData('text/x-ticket');
      if (!id || id === props.ticket.id) return;
      if (isHost.value && props.ticket.revealed && store.room.tickets.find((t) => t.id === id)?.revealed) {
        e.stopPropagation();
        cmd('group.merge', { sourceId: id, targetId: props.ticket.id });
      }
    }
    const split = (t) => cmd('group.split', { ticketId: t.id });
    return { editing, draft, mine, canEdit, canDelete, draggable, zone, startEdit, save, remove, dragStart, drop, split, person, isHost };
  },
  template: `
    <article class="ticket" :class="['zone-' + ticket.zone, { mine, unrevealed: !ticket.revealed, compact, grouped: members.length }]"
      :draggable="draggable && !editing" @dragstart="dragStart" @dragover.prevent @drop="drop">
      <header class="ticket-head">
        <Avatar :p="person(ticket.authorId)" :size="24" />
        <span class="ticket-author">{{ person(ticket.authorId).name }}</span>
        <span v-if="showZone && zone" class="ticket-zone">{{ zone.icon }} {{ $loc(zone.label) }}</span>
        <span v-if="weight !== null" class="weight" :title="$t('ticket.agree', { n: weight })">{{ weight }} pt{{ weight > 1 ? 's' : '' }}</span>
        <span v-if="!ticket.revealed" class="badge-private" :title="$t('canvas.private')">🔒</span>
        <button v-if="canDelete" type="button" class="icon-btn" :title="$t('common.delete')" @click.stop="remove">✕</button>
      </header>
      <textarea v-if="editing" v-model="draft" class="ticket-edit" maxlength="280" @keydown.enter.exact.prevent="save" @keydown.esc="editing = false" @blur="save" v-focus></textarea>
      <p v-else class="ticket-text" :class="{ editable: canEdit }" @dblclick="startEdit" :title="canEdit ? $t('ticket.dblclick') : ''">{{ ticket.text }}</p>
      <Reactions v-if="ticket.revealed" :ticket="ticket" />
      <div v-if="members.length" class="members">
        <div v-for="m in members" :key="m.id" class="member">
          <header class="ticket-head">
            <Avatar :p="person(m.authorId)" :size="20" />
            <span class="ticket-author">{{ person(m.authorId).name }}</span>
            <button v-if="isHost" type="button" class="link-btn" :title="$t('ticket.takeOut')" @click.stop="split(m)">{{ $t('ticket.detach') }}</button>
          </header>
          <p class="ticket-text">{{ m.text }}</p>
          <Reactions :ticket="m" />
        </div>
      </div>
    </article>`,
};

/** FR / EN switch: changes the interface language of this browser only. */
export const LangSwitch = {
  setup: () => ({ lang, setLang, LANGS }),
  template: `
    <div class="lang-switch" role="group" :aria-label="$t('lang.switch')">
      <button v-for="l in LANGS" :key="l" type="button" :class="{ on: lang === l }" :title="$t('lang.' + l)" :aria-pressed="lang === l" @click="setLang(l)">{{ l.toUpperCase() }}</button>
    </div>`,
};

export const Toasts = {
  setup: () => ({ store }),
  template: `
    <div class="toasts" aria-live="polite">
      <transition-group name="toast">
        <div v-for="t in store.toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
      </transition-group>
    </div>`,
};

export const focusDirective = {
  mounted: (el) => el.focus(),
};

export function fmtDuration(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
