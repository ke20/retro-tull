// Word game dictionaries and scoring, one per language.
// - answers: curated common words (server/words/<lang>.txt), the secret word is drawn from here.
// - accepted: every word of 5 to 8 letters of the language (an-array-of-*-words), valid guesses.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import { DEFAULT_LANG } from '../shared/i18n.js';

export const MIN_LEN = 5;
export const MAX_LEN = 8;
export const MAX_ATTEMPTS = 7;

/** Uppercase, strip accents, expand ligatures. Returns '' when the word holds anything but letters. */
export function normalize(word) {
  const s = String(word)
    .trim()
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return /^[A-Z]+$/.test(s) ? s : '';
}

const require = createRequire(import.meta.url);
const SOURCES = {
  fr: 'an-array-of-french-words/index.json',
  en: 'an-array-of-english-words/index.json',
};

function load(lang) {
  const accepted = new Set();
  for (const w of require(SOURCES[lang])) {
    const n = normalize(w);
    if (n.length >= MIN_LEN && n.length <= MAX_LEN) accepted.add(n);
  }
  const byLen = new Map();
  for (let l = MIN_LEN; l <= MAX_LEN; l++) byLen.set(l, []);
  const seen = new Set();
  for (const line of readFileSync(new URL(`./words/${lang}.txt`, import.meta.url), 'utf8').split(/\r?\n/)) {
    const n = normalize(line);
    if (!n || n.length < MIN_LEN || n.length > MAX_LEN || seen.has(n)) continue;
    seen.add(n);
    accepted.add(n);
    byLen.get(n.length).push(n);
  }
  return { accepted, byLen, answers: seen.size };
}

const DICTS = Object.fromEntries(Object.keys(SOURCES).map((lang) => [lang, load(lang)]));
export const WORD_LANGS = Object.keys(DICTS);
const dict = (lang) => DICTS[lang] || DICTS[DEFAULT_LANG];

export const stats = Object.fromEntries(
  Object.entries(DICTS).map(([lang, d]) => [lang, { accepted: d.accepted.size, answers: d.answers, byLength: Object.fromEntries([...d.byLen].map(([l, a]) => [l, a.length])) }]),
);

export function isAccepted(word, lang = DEFAULT_LANG) {
  return dict(lang).accepted.has(word);
}

/** Draws a secret word. `length` null = random length. Avoids words in `used` while possible. */
export function drawWord(length, used, lang = DEFAULT_LANG) {
  const byLen = dict(lang).byLen;
  const lengths = [...byLen.keys()].filter((l) => byLen.get(l).length > 0);
  const len = length && lengths.includes(length) ? length : lengths[randomInt(lengths.length)];
  const pool = byLen.get(len);
  const fresh = pool.filter((w) => !used.has(w));
  const from = fresh.length ? fresh : pool;
  return from[randomInt(from.length)];
}

/**
 * Colors for a guess, handling repeated letters like the classic game:
 * 'g' = right letter right place, 'y' = in the word elsewhere, 'n' = absent.
 */
export function evaluate(guess, secret) {
  const res = Array(secret.length).fill('n');
  const left = {};
  for (let i = 0; i < secret.length; i++) {
    if (guess[i] === secret[i]) res[i] = 'g';
    else left[secret[i]] = (left[secret[i]] || 0) + 1;
  }
  for (let i = 0; i < secret.length; i++) {
    if (res[i] === 'g') continue;
    if (left[guess[i]] > 0) {
      res[i] = 'y';
      left[guess[i]]--;
    }
  }
  return res.join('');
}
