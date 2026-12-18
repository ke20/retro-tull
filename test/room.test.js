import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, normalize, isAccepted, drawWord } from '../server/words.js';
import { Room, RoomError, newId, newSecret } from '../server/room.js';
import { commandSchema, joinSchema } from '../server/schemas.js';

const avatar = { kind: 'emoji', emoji: '🐼', color: '#ffd6a5' };

function setup(n = 3) {
  const host = { id: newId(), secret: newSecret(), name: 'Host', avatar };
  const room = Room.create({ code: 'ABC234', theme: 'speedboat', host });
  room.setOnline(host.id, 1);
  const others = [];
  for (let i = 1; i < n; i++) {
    const p = { id: newId(), secret: newSecret(), name: `P${i}`, avatar };
    room.addParticipant(p);
    room.setOnline(p.id, 1);
    others.push(p.id);
  }
  return { room, host: host.id, others };
}

test('evaluate handles repeated letters', () => {
  assert.equal(evaluate('ALLEE', 'BALLE'), 'yygng');
  assert.equal(evaluate('BALLE', 'BALLE'), 'ggggg');
  assert.equal(evaluate('LLLLL', 'BALLE'), 'nnggn');
  assert.equal(evaluate('EBALL', 'BALLE'), 'yyygy');
});

test('normalize strips accents and rejects non letters', () => {
  assert.equal(normalize('Fenêtre'), 'FENETRE');
  assert.equal(normalize('cœur'), 'COEUR');
  assert.equal(normalize('porte-clé'), '');
  assert.ok(isAccepted('MAISON'));
  assert.ok(!isAccepted('ZZZZZ'));
  const w = drawWord(7, new Set());
  assert.equal(w.length, 7);
});

test('non-host cannot drive the room', () => {
  const { room, others } = setup();
  assert.throws(() => room.apply(others[0], { type: 'phase.set', phase: 'writing' }), RoomError);
  assert.throws(() => room.apply(others[0], { type: 'participant.kick', pid: others[1] }), RoomError);
});

test('tickets stay private until their author presents', async () => {
  const { room, host, others } = setup();
  room.apply(host, { type: 'phase.set', phase: 'writing' });
  room.apply(others[0], { type: 'ticket.add', zone: 'wind', text: 'secret idea' });
  const seenByOther = room.view(others[1]).tickets[0];
  assert.equal(seenByOther.hidden, true);
  assert.equal(seenByOther.text, undefined);
  assert.equal(room.view(others[0]).tickets[0].text, 'secret idea');
  assert.throws(() => room.apply(others[1], { type: 'ticket.delete', id: seenByOther.id }), RoomError);
});

test('secret word never leaks before the round ends', () => {
  const { room, host, others } = setup();
  room.apply(host, { type: 'phase.set', phase: 'icebreaker' });
  room.apply(host, { type: 'word.start', length: 5 });
  const secret = room.s.word.current.secret;
  assert.equal(room.view(others[0]).word.secret, null);
  room.apply(others[0], { type: 'word.guess', word: 'TABLE' });
  const otherView = room.view(others[1]).word.players[others[0]];
  assert.equal(otherView.guesses[0].word, undefined);
  room.apply(host, { type: 'word.end' });
  assert.equal(room.view(others[1]).word.secret, secret);
  room.dispose();
});

test('weight counts one point per person on positive reactions', () => {
  const { room, host, others } = setup();
  room.apply(host, { type: 'phase.set', phase: 'writing' });
  room.apply(others[0], { type: 'ticket.add', zone: 'wind', text: 'A' });
  room.apply(host, { type: 'phase.set', phase: 'exposition' });
  room.s.tickets.forEach((t) => (t.revealed = true));
  const id = room.s.tickets[0].id;
  room.apply(others[1], { type: 'react.toggle', ticketId: id, reaction: 'thumb' });
  room.apply(others[1], { type: 'react.toggle', ticketId: id, reaction: 'heart' });
  room.apply(host, { type: 'react.toggle', ticketId: id, reaction: 'laugh' });
  assert.equal(room.cards()[0].weight, 1);
});

test('schemas reject unexpected payloads', () => {
  assert.equal(commandSchema.safeParse({ type: 'phase.set', phase: '__proto__' }).success, false);
  assert.equal(commandSchema.safeParse({ type: 'ticket.add', zone: 'wind', text: '' }).success, false);
  assert.equal(commandSchema.safeParse({ type: 'eval', code: '1' }).success, false);
  const svg = { kind: 'image', data: 'data:image/svg+xml;base64,PHN2Zz4=' };
  assert.equal(joinSchema.safeParse({ code: 'ABC234', name: 'x', avatar: svg }).success, false);
  const long = commandSchema.parse({ type: 'ticket.add', zone: 'wind', text: 'a'.repeat(500) });
  assert.equal(long.text.length, 280);
});

test('ids like __proto__ never reach Object.prototype', () => {
  const { room, host } = setup();
  assert.throws(() => room.apply(host, { type: 'participant.kick', pid: '__proto__' }), RoomError);
  assert.throws(() => room.apply(host, { type: 'action.add', text: 'x', ownerId: '__proto__', due: null, ticketId: null }), RoomError);
  assert.equal(({}).kicked, undefined);
  assert.equal(room.checkSecret('__proto__', 'x'), false);
});

test('canvas: tickets get a free slot, move between zones, and piles merge votes', () => {
  const { room, host, others } = setup();
  room.apply(host, { type: 'phase.set', phase: 'writing' });
  const a = room.apply(others[0], { type: 'ticket.add', zone: 'wind', text: 'A' }).created;
  const b = room.apply(others[0], { type: 'ticket.add', zone: 'wind', text: 'B' }).created;
  const ta = room.s.tickets.find((t) => t.id === a);
  const tb = room.s.tickets.find((t) => t.id === b);
  assert.notDeepEqual([ta.x, ta.y], [tb.x, tb.y]);
  // Move B into the bottom-right zone (rocks).
  room.apply(others[0], { type: 'ticket.move', id: b, x: 1500, y: 1000 });
  assert.equal(tb.zone, 'rocks');
  assert.throws(() => room.apply(others[0], { type: 'ticket.move', id: b, x: 1150, y: 700 }), RoomError);
  assert.throws(() => room.apply(others[1], { type: 'ticket.move', id: a, x: 200, y: 200 }), RoomError);
  room.apply(host, { type: 'phase.set', phase: 'exposition' });
  room.s.tickets.forEach((t) => (t.revealed = true));
  room.apply(others[1], { type: 'react.toggle', ticketId: b, reaction: 'thumb' });
  room.apply(host, { type: 'group.merge', sourceId: b, targetId: a });
  room.apply(host, { type: 'react.toggle', ticketId: b, reaction: 'heart' });
  const card = room.cards().find((c) => c.id === a);
  assert.equal(card.ticketIds.length, 2);
  assert.equal(card.weight, 2);
  room.apply(host, { type: 'group.rename', id: b, name: 'Mon groupe' });
  assert.equal(room.cards().find((c) => c.id === a).name, 'Mon groupe');
  room.apply(host, { type: 'group.split', ticketId: a });
  assert.equal(room.cards().length, 2);
  assert.equal(tb.groupName, 'Mon groupe');
});

test('arena: KOs are counted, results are ranked, the game ends', async () => {
  const { Arena } = await import('../server/arena.js');
  let ended = null;
  const arena = new Arena({ durationMs: 60_000, onSnapshot: () => {}, onEnd: (r) => (ended = r) });
  const a = arena.addPlayer('a');
  const b = arena.addPlayer('b');
  const now = Date.now() + 5000; // past the spawn protection
  arena.damage(b, 3, a, 'pistol', now);
  assert.equal(a.kos, 1);
  assert.equal(b.deaths, 1);
  assert.equal(b.alive, false);
  const snap = arena.snapshot();
  assert.equal(snap.players.length, 2);
  assert.equal(snap.feed.at(-1).k, 'a');
  arena.finish();
  assert.deepEqual(ended.map((r) => r.id), ['a', 'b']);
});

test('arena: only the host starts it, at the ice breaker step', () => {
  const { room, host, others } = setup();
  room.apply(host, { type: 'phase.set', phase: 'icebreaker' });
  assert.throws(() => room.apply(host, { type: 'arena.start', minutes: 1 }), RoomError);
  room.apply(host, { type: 'icebreaker.set', game: 'arena' });
  assert.throws(() => room.apply(others[0], { type: 'arena.start', minutes: 1 }), RoomError);
  room.apply(host, { type: 'arena.start', minutes: 1 });
  assert.equal(room.s.arena.status, 'playing');
  assert.equal(room.arenaGame.players.size, 3);
  room.apply(host, { type: 'arena.stop' });
  assert.equal(room.s.arena.status, 'done');
  room.dispose();
});

test('arena: traffic and pedestrians live in the snapshot, peds can be knocked down', async () => {
  const { Arena } = await import('../server/arena.js');
  const arena = new Arena({ durationMs: 60_000, onSnapshot: () => {}, onEnd: () => {} });
  arena.addPlayer('a');
  arena.updateCity(0.05, Date.now());
  const snap = arena.snapshot();
  assert.ok(snap.cars.length >= 10);
  assert.ok(snap.peds.length >= 20);
  const ped = arena.peds[0];
  arena.pedDown(ped, null, Date.now());
  assert.equal(arena.snapshot().peds.length, snap.peds.length - 1);
  arena.dispose();
});
