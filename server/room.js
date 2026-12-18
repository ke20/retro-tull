// Room state and rules. All decisions (draws, scores, visibility) happen here, on the server.
import { randomBytes, randomInt } from 'node:crypto';
import { THEMES, REACTIONS, SCENE, POSTIT, ZONE_RECTS, zoneRect } from '../shared/themes.js';
import { LIMITS } from './schemas.js';
import { normalize, isAccepted, drawWord, evaluate, MAX_ATTEMPTS } from './words.js';
import { Arena } from './arena.js';
import { DEFAULT_LANG } from '../shared/i18n.js';

export const WORD_GRACE_MS = 30_000;
export const EXPO_SPIN_MS = 5_000;
export const NEXT_SPIN_MS = 6_000;

const POSITIVE = new Set(REACTIONS.filter((r) => r.points > 0).map((r) => r.id));
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const newId = () => randomBytes(9).toString('base64url');
export const newSecret = () => randomBytes(24).toString('hex');
export const newCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/** A refused action. `message` is a key of shared/i18n.js (without 'err.'); the browser translates it. */
export class RoomError extends Error {
  constructor(key, params = {}) {
    super(key);
    this.params = params;
  }
}

/** Union of two reaction maps ({ reactionId: [pid] }), written into `into`. */
function mergeReactions(into, from) {
  for (const [r, ids] of Object.entries(from || {})) {
    if (!REACTIONS.some((x) => x.id === r)) continue;
    const list = (into[r] ||= []);
    ids.forEach((id) => list.includes(id) || list.push(id));
  }
}
const fail = (key, params) => {
  throw new RoomError(key, params);
};

export class Room {
  /** @param {object} data serialized state (see serialize) */
  constructor(data, onChange) {
    this.s = data;
    this.onChange = onChange;
    this.online = new Map(); // pid -> number of open sockets
    this.timers = new Set();
    this.arenaGame = null; // live "Chaos en ville" simulation (not persisted)
    this.onArena = null; // set by the server: streams arena snapshots to the room
    this.s.icebreaker ||= 'words';
    this.s.arena ||= { status: 'idle', minutes: 5, startedAt: null, endsAt: null, results: null };
    if (this.s.arena.status === 'playing') this.s.arena.status = 'idle'; // the simulation does not survive a restart
    // Tickets saved before the canvas existed get a position.
    for (const t of this.s.tickets) if (typeof t.x !== 'number') Object.assign(t, this.freeSlot(t.zone, t.id));
    this.resumeTimers();
  }

  static create({ code, theme, host }, onChange) {
    const now = Date.now();
    const room = new Room(
      {
        code,
        theme,
        createdAt: now,
        updatedAt: now,
        hostId: host.id,
        phase: 'lobby',
        participants: {},
        timer: null,
        word: { round: 0, used: [], current: null },
        tickets: [],
        expo: { presented: [], current: null, spin: null },
        actions: [],
        next: { spin: null, winnerId: null },
        screenshots: [],
      },
      onChange,
    );
    room.addParticipant(host);
    return room;
  }

  get theme() {
    return THEMES[this.s.theme];
  }

  // ---------- participants ----------

  addParticipant({ id, secret, name, avatar }) {
    const count = Object.values(this.s.participants).filter((p) => !p.kicked).length;
    if (count >= LIMITS.participants) fail('gameFull');
    this.s.participants[id] = { id, secret, name, kicked: false, joinedAt: Date.now(), avatarVersion: 0 };
    this.setAvatar(id, avatar);
  }

  setAvatar(pid, avatar) {
    const p = this.s.participants[pid];
    p.avatarVersion = (p.avatarVersion || 0) + 1;
    if (avatar.kind === 'image') {
      p.avatar = { kind: 'image' };
      p.avatarData = avatar.data;
    } else {
      p.avatar = { kind: 'emoji', emoji: avatar.emoji, color: avatar.color };
      delete p.avatarData;
    }
  }

  /** Own-property lookup: an id like "__proto__" must never reach Object.prototype. */
  participant(id) {
    return Object.hasOwn(this.s.participants, id) ? this.s.participants[id] : undefined;
  }

  checkSecret(pid, secret) {
    const p = this.participant(pid);
    return Boolean(p && !p.kicked && p.secret === secret);
  }

  activeIds() {
    return Object.values(this.s.participants)
      .filter((p) => !p.kicked && (this.online.get(p.id) || 0) > 0)
      .map((p) => p.id);
  }

  setOnline(pid, delta) {
    this.online.set(pid, Math.max(0, (this.online.get(pid) || 0) + delta));
  }

  // ---------- commands ----------

  apply(pid, cmd) {
    const isHost = pid === this.s.hostId;
    const host = () => isHost || fail('hostOnly');
    const s = this.s;

    switch (cmd.type) {
      case 'profile.update':
        s.participants[pid].name = cmd.name;
        this.setAvatar(pid, cmd.avatar);
        break;

      case 'phase.set':
        host();
        if (cmd.phase !== 'icebreaker') this.arenaGame?.finish();
        s.phase = cmd.phase;
        s.timer = null;
        break;

      case 'icebreaker.set':
        host();
        if (this.arenaGame) fail('gameRunning');
        s.icebreaker = cmd.game;
        break;

      case 'arena.start': {
        host();
        if (s.phase !== 'icebreaker' || s.icebreaker !== 'arena') fail('arenaWrongStep');
        if (this.arenaGame) fail('gameRunning');
        const durationMs = cmd.minutes * 60_000;
        this.arenaGame = new Arena({
          durationMs,
          onSnapshot: (snap) => this.onArena?.(snap),
          onEnd: (results) => {
            this.arenaGame = null;
            Object.assign(s.arena, { status: 'done', results, endsAt: Date.now() });
            this.onChange?.();
          },
        });
        for (const id of this.activeIds()) this.arenaGame.addPlayer(id);
        Object.assign(s.arena, { status: 'playing', minutes: cmd.minutes, startedAt: Date.now(), endsAt: Date.now() + durationMs, results: null });
        break;
      }

      case 'arena.stop':
        host();
        this.arenaGame?.finish();
        break;

      case 'timer.start':
        host();
        s.timer = { endsAt: Date.now() + cmd.seconds * 1000, seconds: cmd.seconds };
        break;

      case 'timer.stop':
        host();
        s.timer = null;
        break;

      case 'word.start':
        host();
        this.startWord(cmd.length, cmd.lang);
        break;

      case 'word.guess':
        return this.guess(pid, cmd.word);

      case 'word.end':
        host();
        if (s.word.current?.status === 'playing') this.endWord();
        break;

      case 'ticket.add': {
        if (!['writing', 'exposition'].includes(s.phase)) fail('ticketWrongStep');
        this.checkZone(cmd.zone);
        const mine = s.tickets.filter((t) => t.authorId === pid).length;
        if (mine >= LIMITS.ticketsPerPerson) fail('ticketLimit');
        const id = newId();
        s.tickets.push({
          id,
          authorId: pid,
          zone: cmd.zone,
          text: cmd.text,
          ...this.freeSlot(cmd.zone),
          groupName: null,
          createdAt: Date.now(),
          // A ticket written after its author presented is shown at once.
          revealed: s.expo.presented.includes(pid),
          groupId: null,
          reactions: {},
        });
        return { created: id };
      }

      case 'ticket.update': {
        const t = this.ticket(cmd.id);
        if (t.authorId !== pid) fail('notYourTicket');
        if (t.revealed && cmd.text !== undefined) fail('alreadyRevealed');
        if (cmd.zone !== undefined && cmd.zone !== t.zone) {
          this.checkZone(cmd.zone);
          if (t.revealed) fail('alreadyRevealed');
          t.zone = cmd.zone;
          Object.assign(t, this.freeSlot(cmd.zone, t.id));
        }
        if (cmd.text !== undefined) t.text = cmd.text;
        break;
      }

      case 'ticket.move': {
        if (!['writing', 'exposition'].includes(s.phase)) fail('boardLocked');
        const t = this.ticket(cmd.id);
        if (this.isMember(t)) fail('inGroup');
        const allowed = t.authorId === pid || (isHost && t.revealed);
        if (!allowed) fail('cannotMove');
        const zone = this.zoneAt(cmd.x, cmd.y) || fail('dropInZone');
        Object.assign(t, { x: Math.round(cmd.x), y: Math.round(cmd.y), zone });
        s.tickets.forEach((m) => m.groupId === t.id && (m.zone = zone));
        break;
      }

      case 'group.rename': {
        host();
        const t = this.ticket(cmd.id);
        const root = this.isMember(t) ? this.ticket(t.groupId) : t;
        root.groupName = cmd.name;
        break;
      }

      case 'ticket.delete': {
        const t = this.ticket(cmd.id);
        if (!isHost && (t.authorId !== pid || t.revealed)) fail('cannotDelete');
        if (!this.isMember(t)) this.splitRoot(t, false);
        s.tickets = s.tickets.filter((x) => x.id !== t.id);
        s.actions.forEach((a) => {
          if (a.ticketId === t.id) a.ticketId = null;
        });
        break;
      }

      case 'expo.spin':
        host();
        this.spinExpo();
        break;

      case 'expo.reset':
        host();
        if (s.expo.spin) fail('wheelSpinning');
        s.expo.presented = [];
        s.expo.current = null;
        break;

      case 'react.toggle': {
        if (!['exposition', 'sorting', 'actions'].includes(s.phase)) fail('reactionsClosed');
        let t = this.ticket(cmd.ticketId);
        if (!t.revealed) fail('notRevealed');
        // Votes on a group always land on the pile (its root ticket).
        if (this.isMember(t)) t = this.ticket(t.groupId);
        const list = (t.reactions[cmd.reaction] ||= []);
        const i = list.indexOf(pid);
        if (i >= 0) list.splice(i, 1);
        else list.push(pid);
        break;
      }

      case 'group.merge': {
        host();
        if (cmd.sourceId === cmd.targetId) return;
        const src = this.ticket(cmd.sourceId);
        const dst = this.ticket(cmd.targetId);
        if (!src.revealed || !dst.revealed) fail('groupRevealedOnly');
        const root = this.isMember(dst) ? this.ticket(dst.groupId) : dst;
        const srcRoot = this.isMember(src) ? this.ticket(src.groupId) : src;
        if (root.id === srcRoot.id) return;
        // The whole source pile joins the target pile; its votes are merged.
        const moving = [srcRoot, ...s.tickets.filter((t) => t.groupId === srcRoot.id)];
        for (const t of moving) {
          t.groupId = root.id;
          t.zone = root.zone;
          mergeReactions(root.reactions, t.reactions);
        }
        if (!root.groupName && srcRoot.groupName) root.groupName = srcRoot.groupName;
        srcRoot.groupName = null;
        s.actions.forEach((a) => moving.some((t) => t.id === a.ticketId) && (a.ticketId = root.id));
        break;
      }

      case 'group.split':
        host();
        this.splitOne(this.ticket(cmd.ticketId));
        break;

      case 'action.add':
        host();
        if (s.actions.length >= LIMITS.actions) fail('actionLimit');
        this.checkActionRefs(cmd);
        s.actions.push({ id: newId(), text: cmd.text, ownerId: cmd.ownerId, due: cmd.due, ticketId: cmd.ticketId, createdAt: Date.now() });
        break;

      case 'action.update': {
        host();
        const a = s.actions.find((x) => x.id === cmd.id) || fail('actionNotFound');
        this.checkActionRefs(cmd);
        Object.assign(a, { text: cmd.text, ownerId: cmd.ownerId, due: cmd.due, ticketId: cmd.ticketId });
        break;
      }

      case 'action.delete':
        host();
        s.actions = s.actions.filter((a) => a.id !== cmd.id);
        break;

      case 'next.spin':
        host();
        this.spinNext();
        break;

      case 'participant.kick': {
        host();
        if (cmd.pid === s.hostId) fail('hostCannotLeave');
        const p = this.participant(cmd.pid) || fail('participantNotFound');
        p.kicked = true;
        this.arenaGame?.removePlayer(cmd.pid);
        this.checkWordDone();
        return { kicked: cmd.pid };
      }

      default:
        fail('unknownCommand');
    }
    return null;
  }

  ticket(id) {
    return this.s.tickets.find((t) => t.id === id) || fail('ticketNotFound');
  }

  checkZone(zone) {
    if (!this.theme.zones.some((z) => z.id === zone)) fail('unknownZone');
  }

  checkActionRefs({ ownerId, ticketId }) {
    if (ownerId && !this.participant(ownerId)) fail('unknownOwner');
    if (ticketId) {
      const t = this.ticket(ticketId);
      if (!t.revealed) fail('notRevealed');
    }
  }

  isMember(t) {
    return Boolean(t.groupId && this.s.tickets.some((r) => r.id === t.groupId));
  }

  // Takes one ticket out of its pile and puts it on a free spot of the same zone.
  splitOne(t) {
    if (this.isMember(t)) {
      t.groupId = null;
      Object.assign(t, this.freeSlot(t.zone, t.id));
      return;
    }
    this.splitRoot(t, true);
  }

  // The root leaves its pile: the next member takes its place, name and votes.
  splitRoot(root, relocate) {
    const members = this.s.tickets.filter((x) => x.groupId === root.id);
    if (!members.length) return;
    const [newRoot, ...rest] = members;
    Object.assign(newRoot, { groupId: null, x: root.x, y: root.y, zone: root.zone, groupName: root.groupName });
    mergeReactions(newRoot.reactions, root.reactions);
    rest.forEach((x) => (x.groupId = newRoot.id));
    root.groupName = null;
    this.s.actions.forEach((a) => a.ticketId === root.id && (a.ticketId = newRoot.id));
    if (relocate) Object.assign(root, this.freeSlot(root.zone, root.id));
  }

  // ---------- canvas placement ----------

  /** First free post-it slot of a zone (grid), or a random spot when the zone is full. */
  freeSlot(zoneId, excludeId) {
    const r = zoneRect(this.theme, zoneId) || ZONE_RECTS[0];
    const { w, h, gap, header } = POSTIT;
    const taken = this.s.tickets.filter((t) => t.id !== excludeId && t.zone === zoneId && typeof t.x === 'number' && !this.isMember(t));
    const cols = Math.max(1, Math.floor((r.w - 48 + gap) / (w + gap)));
    for (let i = 0; ; i++) {
      const x = r.x + 24 + (i % cols) * (w + gap);
      const y = r.y + header + Math.floor(i / cols) * (h + gap);
      if (y + h > r.y + r.h - 12) break;
      if (!taken.some((t) => Math.abs(t.x - x) < w && Math.abs(t.y - y) < h)) return { x, y };
    }
    return {
      x: r.x + 24 + randomInt(Math.max(1, r.w - 48 - w)),
      y: r.y + header + randomInt(Math.max(1, r.h - header - h - 12)),
    };
  }

  /** Zone whose rectangle contains the centre of a post-it placed at (x, y). */
  zoneAt(x, y) {
    const cx = x + POSTIT.w / 2;
    const cy = y + POSTIT.h / 2;
    if (cx < 0 || cy < 0 || cx > SCENE.w || cy > SCENE.h) return null;
    const i = ZONE_RECTS.findIndex((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);
    return i >= 0 ? this.theme.zones[i].id : null;
  }

  // ---------- word game ----------

  startWord(length, lang = DEFAULT_LANG) {
    const w = this.s.word;
    if (this.s.phase !== 'icebreaker') fail('wordWrongStep');
    const secret = drawWord(length, new Set(w.used), lang);
    w.used.push(secret);
    w.round += 1;
    w.current = { round: w.round, lang, secret, length: secret.length, startedAt: Date.now(), endsAt: null, status: 'playing', players: {}, ranking: null };
  }

  guess(pid, raw) {
    const cur = this.s.word.current;
    if (!cur || cur.status !== 'playing') fail('noRound');
    const p = (cur.players[pid] ||= { guesses: [], solvedAt: null, failed: false });
    if (p.solvedAt || p.failed) fail('roundDone');
    const word = normalize(raw);
    if (word.length !== cur.length) fail('wordLength', { n: cur.length });
    if (!isAccepted(word, cur.lang)) return { notice: 'unknownWord' };
    const colors = evaluate(word, cur.secret);
    p.guesses.push({ word, colors });
    if (word === cur.secret) {
      p.solvedAt = Date.now();
      if (!cur.endsAt) {
        cur.endsAt = p.solvedAt + WORD_GRACE_MS;
        this.later(WORD_GRACE_MS, () => this.endWord(cur.round));
      }
    } else if (p.guesses.length >= MAX_ATTEMPTS) {
      p.failed = true;
    }
    this.checkWordDone();
    return null;
  }

  checkWordDone() {
    const cur = this.s.word.current;
    if (!cur || cur.status !== 'playing') return;
    const active = this.activeIds();
    if (active.length && active.every((id) => cur.players[id]?.solvedAt || cur.players[id]?.failed)) this.endWord();
  }

  endWord(round) {
    const cur = this.s.word.current;
    if (!cur || cur.status !== 'playing' || (round && cur.round !== round)) return;
    cur.status = 'done';
    cur.endedAt = Date.now();
    cur.ranking = Object.entries(cur.players)
      .filter(([, p]) => p.solvedAt)
      .map(([id, p]) => ({ id, attempts: p.guesses.length, ms: p.solvedAt - cur.startedAt }))
      .sort((a, b) => a.attempts - b.attempts || a.ms - b.ms);
    this.onChange?.();
  }

  // ---------- draws ----------

  spinExpo() {
    const e = this.s.expo;
    if (this.s.phase !== 'exposition') fail('wheelWrongStep');
    if (e.spin) fail('wheelSpinning');
    const candidates = this.activeIds().filter((id) => !e.presented.includes(id));
    if (!candidates.length) fail('everyoneSpoke');
    const winnerId = candidates[randomInt(candidates.length)];
    e.spin = { id: newId(), candidates, winnerId, at: Date.now(), durationMs: EXPO_SPIN_MS };
    e.current = null;
    this.later(EXPO_SPIN_MS, () => this.finishExpoSpin(e.spin?.id));
  }

  finishExpoSpin(spinId) {
    const e = this.s.expo;
    if (!e.spin || e.spin.id !== spinId) return;
    const pid = e.spin.winnerId;
    e.spin = null;
    e.current = pid;
    if (!e.presented.includes(pid)) e.presented.push(pid);
    this.s.tickets.forEach((t) => t.authorId === pid && (t.revealed = true));
    this.onChange?.();
  }

  spinNext() {
    const n = this.s.next;
    if (this.s.phase !== 'next') fail('drawWrongStep');
    if (n.spin && Date.now() < n.spin.at + n.spin.durationMs) fail('machineSpinning');
    const candidates = this.activeIds().filter((id) => id !== this.s.hostId);
    if (!candidates.length) fail('nobodyElse');
    const winnerId = candidates[randomInt(candidates.length)];
    n.spin = { id: newId(), candidates, winnerId, at: Date.now(), durationMs: NEXT_SPIN_MS };
    n.winnerId = null;
    const spinId = n.spin.id;
    this.later(NEXT_SPIN_MS, () => {
      if (n.spin?.id !== spinId) return;
      n.winnerId = winnerId;
      this.onChange?.();
    });
  }

  // ---------- timers ----------

  later(ms, fn) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, Math.max(0, ms));
    this.timers.add(t);
  }

  resumeTimers() {
    const now = Date.now();
    const cur = this.s.word.current;
    if (cur?.status === 'playing' && cur.endsAt) this.later(cur.endsAt - now, () => this.endWord(cur.round));
    const e = this.s.expo;
    if (e.spin) this.later(e.spin.at + e.spin.durationMs - now, () => this.finishExpoSpin(e.spin?.id));
    const n = this.s.next;
    if (n.spin && !n.winnerId) {
      const { id, winnerId } = n.spin;
      this.later(n.spin.at + n.spin.durationMs - now, () => {
        if (n.spin?.id === id) {
          n.winnerId = winnerId;
          this.onChange?.();
        }
      });
    }
  }

  dispose() {
    this.arenaGame?.dispose();
    this.timers.forEach(clearTimeout);
    this.timers.clear();
  }

  // ---------- weights ----------

  /** Cards = group roots with their members, with the weight (distinct people with a positive reaction). */
  cards() {
    const revealed = this.s.tickets.filter((t) => t.revealed);
    const roots = revealed.filter((t) => !t.groupId || !revealed.some((r) => r.id === t.groupId));
    return roots
      .map((root) => {
        const members = [root, ...revealed.filter((t) => t.groupId === root.id && t !== root)];
        const voters = new Set();
        for (const [r, ids] of Object.entries(root.reactions)) if (POSITIVE.has(r)) ids.forEach((i) => voters.add(i));
        return { id: root.id, ticketIds: members.map((t) => t.id), weight: voters.size, name: root.groupName || root.text, named: Boolean(root.groupName) };
      })
      .sort((a, b) => b.weight - a.weight);
  }

  // ---------- projection for one viewer ----------

  view(pid) {
    const s = this.s;
    const done = s.word.current?.status === 'done';
    const cur = s.word.current;
    return {
      serverNow: Date.now(),
      me: { id: pid, isHost: pid === s.hostId },
      code: s.code,
      theme: s.theme,
      hostId: s.hostId,
      phase: s.phase,
      timer: s.timer,
      icebreaker: s.icebreaker,
      arena: s.arena,
      participants: Object.values(s.participants)
        .filter((p) => !p.kicked)
        .map((p) => ({
          id: p.id,
          name: p.name,
          avatar: p.avatar.kind === 'image' ? { kind: 'image', url: `/api/rooms/${s.code}/avatars/${p.id}?v=${p.avatarVersion}` } : p.avatar,
          online: (this.online.get(p.id) || 0) > 0,
        })),
      word: cur && {
        round: cur.round,
        lang: cur.lang || DEFAULT_LANG,
        length: cur.length,
        startedAt: cur.startedAt,
        endsAt: cur.endsAt,
        status: cur.status,
        secret: done ? cur.secret : null,
        ranking: cur.ranking,
        players: Object.fromEntries(
          Object.entries(cur.players).map(([id, p]) => [
            id,
            {
              // Letters stay hidden from the others until the round ends.
              guesses: p.guesses.map((g) => (done || id === pid ? g : { colors: g.colors })),
              solvedAt: p.solvedAt,
              failed: p.failed,
            },
          ]),
        ),
      },
      tickets: s.tickets.map((t) =>
        t.revealed || t.authorId === pid
          ? { id: t.id, authorId: t.authorId, zone: t.zone, x: t.x, y: t.y, text: t.text, revealed: t.revealed, groupId: t.groupId, groupName: t.groupName, reactions: t.reactions }
          : { id: t.id, authorId: t.authorId, zone: t.zone, x: t.x, y: t.y, hidden: true },
      ),
      cards: this.cards(),
      expo: s.expo,
      actions: s.actions,
      next: s.next,
      screenshots: s.screenshots.map(({ n, k, at, phase, manual }) => ({ n, k, at, phase, manual })),
    };
  }

  serialize() {
    return this.s;
  }
}
