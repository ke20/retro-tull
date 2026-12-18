import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGS, translate, localize, messageKeys } from '../shared/i18n.js';
import { THEMES, PHASES, REACTIONS } from '../shared/themes.js';
import { isAccepted, drawWord } from '../server/words.js';
import { Room, RoomError, newId, newSecret } from '../server/room.js';
import { summary } from '../server/export.js';

const placeholders = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('every language has the same keys and the same placeholders', () => {
  const [ref, ...others] = LANGS;
  for (const lang of others) {
    assert.deepEqual(messageKeys(lang).sort(), messageKeys(ref).sort(), `keys of ${lang}`);
    for (const key of messageKeys(ref)) {
      const a = translate(ref, key, {});
      const b = translate(lang, key, {});
      assert.deepEqual(placeholders(b), placeholders(a), `placeholders of ${key} in ${lang}`);
    }
  }
});

test('translate fills placeholders and picks the plural form', () => {
  assert.equal(translate('en', 'words.tries', { n: 1 }), '1 try');
  assert.equal(translate('en', 'words.tries', { n: 3 }), '3 tries');
  assert.equal(translate('fr', 'words.tries', { n: 0 }), '0 essai');
  assert.equal(translate('fr', 'err.wordLength', { n: 6 }), 'Le mot doit faire 6 lettres.');
  assert.equal(translate('de', 'room.you'), '(toi)'); // unknown language: French
  assert.equal(translate('en', 'no.such.key'), 'no.such.key');
});

test('themes, steps and reactions have a text in every language', () => {
  const texts = [
    ...Object.values(THEMES).flatMap((th) => [th.name, th.tagline, ...th.zones.flatMap((z) => [z.label, z.hint])]),
    ...PHASES.map((p) => p.label),
    ...REACTIONS.map((r) => r.label),
  ];
  for (const lang of LANGS) for (const v of texts) assert.ok(localize(v, lang), `${JSON.stringify(v)} in ${lang}`);
  assert.equal(localize('Plain', 'en'), 'Plain');
});

test('every error the server can send has a text', () => {
  const sources = ['server/room.js', 'server/index.js'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
  const keys = new Set([...sources.matchAll(/(?:fail|RoomError)\('(\w+)'|error: '(\w+)'|notice: '(\w+)'/g)].map((m) => m[1] || m[2] || m[3]));
  keys.add('noAnswer');
  assert.ok(keys.size > 30);
  for (const key of keys) assert.ok(messageKeys('en').includes(`err.${key}`), `err.${key}`);
});

test('the word game plays in English when the host asks for it', () => {
  assert.ok(isAccepted('GARDEN', 'en'));
  assert.ok(!isAccepted('GARDEN', 'fr'));
  assert.equal(drawWord(6, new Set(), 'en').length, 6);

  const avatar = { kind: 'emoji', emoji: '🐼', color: '#ffd6a5' };
  const host = { id: newId(), secret: newSecret(), name: 'Host', avatar };
  const room = Room.create({ code: 'ABC234', theme: 'rocket', host });
  room.setOnline(host.id, 1);
  room.apply(host.id, { type: 'phase.set', phase: 'icebreaker' });
  room.apply(host.id, { type: 'word.start', length: 5, lang: 'en' });
  assert.equal(room.view(host.id).word.lang, 'en');
  assert.deepEqual(room.apply(host.id, { type: 'word.guess', word: 'MAISO' }), { notice: 'unknownWord' });
  assert.throws(() => room.apply(host.id, { type: 'word.guess', word: 'ABC' }), (e) => e instanceof RoomError && e.message === 'wordLength' && e.params.n === 5);

  room.apply(host.id, { type: 'phase.set', phase: 'end' });
  assert.match(summary(room, 'en'), /## Action plan/);
  assert.match(summary(room, 'fr'), /## Plan d’action/);
});
