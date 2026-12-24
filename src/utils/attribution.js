/**
 * UTM first-touch attribution (checklist 30), consent-aware.
 *
 * UTM params on the landing URL are held in memory + sessionStorage
 * only. They are persisted to localStorage (first-touch, never
 * overwritten) and attached to signup/booking payloads ONLY after
 * analytics consent is granted. Rejecting/withdrawing consent (or
 * GPC) deletes the persisted copy and nothing is attached.
 */
import { CONSENT_EVENT, hasAnalyticsConsent } from './consent';

const SESSION_KEY = 'artiva_utm_session';
const PERSIST_KEY = 'artiva_utm_first_touch';
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

let memory = null;

function sanitize(value) {
  const clean = String(value || '').trim().slice(0, 120);
  // Campaign labels only: no emails, URLs or free text with spaces.
  return /^[A-Za-z0-9._\-+]+$/.test(clean) ? clean : null;
}

function readJson(storage, key) {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function persistFirstTouch(data) {
  if (!data) return;
  try {
    if (!window.localStorage.getItem(PERSIST_KEY)) {
      window.localStorage.setItem(PERSIST_KEY, JSON.stringify(data));
    }
  } catch { /* storage unavailable */ }
}

export function captureUtmFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const found = {};
    for (const key of UTM_KEYS) {
      const value = sanitize(params.get(key));
      if (value) found[key] = value;
    }
    if (Object.keys(found).length) {
      memory = { ...found, landing_path: window.location.pathname, captured_at: new Date().toISOString() };
      try { window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(memory)); } catch { /* ignore */ }
    } else if (!memory) {
      memory = readJson(window.sessionStorage, SESSION_KEY);
    }
    if (hasAnalyticsConsent()) persistFirstTouch(memory);
  } catch { /* attribution must never break the app */ }
}

/** Attribution to attach to a payload, or null without consent. */
export function consentedAttribution() {
  if (!hasAnalyticsConsent()) return null;
  const stored = readJson(window.localStorage, PERSIST_KEY);
  if (stored) return stored;
  if (memory) {
    persistFirstTouch(memory);
    return memory;
  }
  return null;
}

export function initAttribution() {
  captureUtmFromUrl();
  window.addEventListener(CONSENT_EVENT, (event) => {
    if (event.detail?.analytics) {
      persistFirstTouch(memory || readJson(window.sessionStorage, SESSION_KEY));
    } else {
      try { window.localStorage.removeItem(PERSIST_KEY); } catch { /* ignore */ }
    }
  });
}
