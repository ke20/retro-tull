// Builds the end-of-session archive: screenshots, a Markdown summary and the raw JSON.
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { THEMES, REACTIONS, PHASES } from '../shared/themes.js';
import { translate, localize, isLang, DEFAULT_LANG } from '../shared/i18n.js';

const md = (s) => String(s ?? '').replace(/([\\`*_{}[\]<>#|])/g, '\\$1');

/** Markdown summary in `lang` (the language of the person who downloads it). */
export function summary(room, lang = DEFAULT_LANG) {
  const t = (key, params) => translate(lang, key, params);
  const L = (v) => localize(v, lang);
  const s = room.s;
  const theme = THEMES[s.theme];
  const name = (id) => room.participant(id)?.name ?? '—';
  const zone = (id) => theme.zones.find((z) => z.id === id);
  const ticketById = Object.fromEntries(s.tickets.map((t) => [t.id, t]));
  const date = new Date(s.createdAt).toLocaleDateString(lang, { dateStyle: 'full' });
  const lines = [];

  lines.push(`# ${t('md.title', { icon: theme.icon, theme: L(theme.name), date })}`, '');
  lines.push(t('md.meta', { code: s.code, host: md(name(s.hostId)) }), '');
  lines.push(`## ${t('md.participants')}`, '');
  Object.values(s.participants)
    .filter((p) => !p.kicked)
    .forEach((p) => lines.push(`- ${md(p.name)}`));

  const rounds = s.word.current ? [s.word.current] : [];
  if (rounds.length && rounds[0].status === 'done') {
    const r = rounds[0];
    lines.push('', `## ${t('md.word', { round: r.round })}`, '', t('md.wordWas', { word: r.secret }), '');
    (r.ranking || []).forEach((x, i) => lines.push(`${i + 1}. ${md(name(x.id))} — ${t('words.tries', { n: x.attempts })}, ${(x.ms / 1000).toFixed(1)} s`));
  }

  lines.push('', `## ${t('md.byWeight')}`, '');
  const cards = room.cards();
  if (!cards.length) lines.push(`_${t('common.noRevealed')}_`);
  for (const c of cards) {
    const [first, ...rest] = c.ticketIds.map((id) => ticketById[id]);
    const z = zone(first.zone);
    if (rest.length) {
      lines.push(`- **${c.weight} pt** · ${z?.icon ?? ''} ${L(z?.label)} · **${md(c.name)}** (${t('common.tickets', { n: c.ticketIds.length })})`);
      [first, ...rest].forEach((t) => lines.push(`  - ${md(t.text)} _(${md(name(t.authorId))})_`));
    } else {
      lines.push(`- **${c.weight} pt** · ${z?.icon ?? ''} ${L(z?.label)} · ${md(first.text)} _(${md(name(first.authorId))})_`);
    }
    const reacts = REACTIONS.map((r) => {
      const n = (first.reactions[r.id] || []).length;
      return n ? `${r.emoji} ${n}` : '';
    }).filter(Boolean);
    if (reacts.length) lines.push(`  - ${t('md.reactions', { list: reacts.join(' · ') })}`);
  }

  const hidden = s.tickets.filter((t) => !t.revealed);
  if (hidden.length) {
    lines.push('', `## ${t('md.notPresented')}`, '');
    hidden.forEach((x) => lines.push(`- ${zone(x.zone)?.icon ?? ''} ${md(x.text)} _(${md(name(x.authorId))})_`));
  }

  lines.push('', `## ${t('md.actionPlan')}`, '');
  if (!s.actions.length) lines.push(`_${t('common.noActions')}_`);
  s.actions.forEach((a) => {
    const linked = a.ticketId && ticketById[a.ticketId];
    const label = linked && (linked.groupName || linked.text);
    const bits = [
      a.ownerId ? t('md.owner', { name: md(name(a.ownerId)) }) : t('md.noOwner'),
      a.due ? t('md.due', { date: a.due }) : null,
      linked ? t('md.ticket', { label: md(label) }) : null,
    ].filter(Boolean);
    lines.push(`- [ ] ${md(a.text)} (${bits.join(' · ')})`);
  });

  lines.push('', `## ${t('md.next')}`, '', s.next.winnerId ? `🎰 **${md(name(s.next.winnerId))}**` : `_${t('md.notDrawn')}_`, '');
  return lines.join('\n');
}

/** Raw data without secrets, avatars or internal fields. */
export function publicData(room) {
  const s = room.s;
  return {
    code: s.code,
    theme: s.theme,
    createdAt: new Date(s.createdAt).toISOString(),
    hostId: s.hostId,
    participants: Object.values(s.participants).map(({ id, name, kicked }) => ({ id, name, kicked })),
    wordGame: s.word.current?.status === 'done' ? { round: s.word.current.round, lang: s.word.current.lang || DEFAULT_LANG, secret: s.word.current.secret, ranking: s.word.current.ranking } : null,
    tickets: s.tickets.map(({ id, authorId, zone, text, revealed, groupId, groupName, reactions }) => ({ id, authorId, zone, text, revealed, groupId, groupName, reactions })),
    cards: room.cards(),
    actions: s.actions,
    nextFacilitatorId: s.next.winnerId,
  };
}

export async function buildZip(room, screensDir, requested) {
  const lang = isLang(requested) ? requested : DEFAULT_LANG;
  const zip = new JSZip();
  const root = zip.folder(`retro-${room.s.code}`);
  root.file('resume.md', summary(room, lang));
  root.file('retro.json', JSON.stringify(publicData(room), null, 2));
  const shots = root.folder('captures');
  const order = (shot) => PHASES.findIndex((p) => p.id === shot.phase) * 1000 + (shot.manual ? 500 : 0) + shot.n;
  const sorted = [...room.s.screenshots].sort((a, b) => order(a) - order(b));
  for (const [i, shot] of sorted.entries()) {
    try {
      const buf = await readFile(join(screensDir, `${shot.n}.png`));
      const phase = localize(PHASES.find((p) => p.id === shot.phase)?.label, lang);
      const label = shot.manual ? translate(lang, 'shot.manual', { phase, n: shot.k || shot.n }) : phase;
      const safe = label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').slice(0, 40);
      shots.file(`${String(i + 1).padStart(2, '0')}-${safe}.png`, buf);
    } catch {
      // Missing file: skip it.
    }
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
