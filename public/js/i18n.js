// Interface language of this browser: detected from the browser, changed with the FR / EN button, kept in localStorage.
// Each person picks their own language; the texts live in shared/i18n.js.
import { LANGS, DEFAULT_LANG, translate, localize, isLang } from '/shared/i18n.js';

const { ref, watchEffect } = Vue;
const KEY = 'retro.lang';

function detect() {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* private mode */
  }
  const browser = (navigator.languages || [navigator.language]).map((l) => String(l).slice(0, 2).toLowerCase());
  return browser.find(isLang) || (browser.length ? 'en' : DEFAULT_LANG);
}

export const lang = ref(detect());
export { LANGS };

export function setLang(l) {
  if (!isLang(l)) return;
  lang.value = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* private mode */
  }
}

/** Reads lang.value, so templates and computed values update when the language changes. */
export const t = (key, params) => translate(lang.value, key, params);
export const loc = (value) => localize(value, lang.value);
/** Text of an error sent by the server: { error: key, params }. */
export const errorText = (res) => t(`err.${res.error}`, res.params);

watchEffect(() => {
  document.documentElement.lang = lang.value;
  document.title = t('app.name');
});
