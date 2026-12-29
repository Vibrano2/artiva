import en from './locales/en.js';

/**
 * Hand-rolled i18n (no dependency). English is the source locale; every
 * other locale must carry the same core keys (scripts/check-i18n.mjs fails
 * on missing/extra keys). Long-tail screens that have not been migrated to
 * t() yet simply render their existing English copy, see docs/I18N.md for
 * the honest coverage report. Translations need native-speaker review
 * before launch.
 */
export const LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', intlLocale: 'en-NG' },
  { code: 'ha', label: 'Hausa', nativeLabel: 'Hausa', intlLocale: 'ha-NG' },
  { code: 'yo', label: 'Yoruba', nativeLabel: 'Yorùbá', intlLocale: 'yo-NG' },
  { code: 'ig', label: 'Igbo', nativeLabel: 'Igbo', intlLocale: 'ig-NG' },
  // Nigerian Pidgin has no widely supported Intl locale; en-NG formatting
  // (NGN, dates) is the closest correct choice and is documented as such.
  { code: 'pcm', label: 'Nigerian Pidgin', nativeLabel: 'Naijá Pidgin', intlLocale: 'en-NG' },
];

const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
export const LANGUAGE_STORAGE_KEY = 'artiva_language';

// Only English ships in the initial bundle. Other locales load on
// demand so signed-out visitors on slow networks download one language,
// not five.
export const MESSAGES = { en };
const localeLoaders = {
  ha: () => import('./locales/ha.js'),
  yo: () => import('./locales/yo.js'),
  ig: () => import('./locales/ig.js'),
  pcm: () => import('./locales/pcm.js'),
};
const localePromises = {};
export function loadLanguage(code) {
  if (!isSupportedLanguage(code) || MESSAGES[code]) return Promise.resolve(MESSAGES[code] || en);
  if (!localePromises[code]) {
    localePromises[code] = localeLoaders[code]()
      .then((mod) => { MESSAGES[code] = mod.default; return MESSAGES[code]; })
      .catch(() => en);
  }
  return localePromises[code];
}

export function isSupportedLanguage(code) {
  return LANGUAGE_CODES.includes(code);
}

function intlLocaleFor(code) {
  return LANGUAGES.find((l) => l.code === code)?.intlLocale || 'en-NG';
}

/** Initial language: stored choice, then browser language, then English. */
export function detectLanguage(storage, navigatorLanguage) {
  try {
    const stored = storage?.getItem(LANGUAGE_STORAGE_KEY);
    if (isSupportedLanguage(stored)) return stored;
  } catch { /* storage unavailable */ }
  const nav = String(navigatorLanguage || '').toLowerCase();
  const match = LANGUAGE_CODES.find((code) => nav === code || nav.startsWith(`${code}-`));
  return match || 'en';
}

function lookup(messages, key) {
  let node = messages;
  for (const part of String(key).split('.')) {
    if (!node || typeof node !== 'object') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Translate `key` in `language`, falling back to English, then to the key
 * itself (visible in development, never blank). `{name}` placeholders are
 * interpolated from params.
 */
export function translate(language, key, params) {
  const template = lookup(MESSAGES[language], key) ?? lookup(MESSAGES.en, key) ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name) => (
    params[name] === undefined || params[name] === null ? whole : String(params[name])
  ));
}

export function makeTranslator(language) {
  return (key, params) => translate(language, key, params);
}

export function formatCurrency(language, amountNaira) {
  const n = Number(amountNaira);
  if (!Number.isFinite(n)) return '₦-';
  return new Intl.NumberFormat(intlLocaleFor(language), {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function formatNumber(language, value, options) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return new Intl.NumberFormat(intlLocaleFor(language), options).format(n);
}

export function formatDate(language, value, options) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(intlLocaleFor(language), options || {
    day: 'numeric', month: 'short', year: 'numeric',
  }).format(d);
}

export function formatDateTime(language, value) {
  return formatDate(language, value, {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos',
  });
}
