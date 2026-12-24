/**
 * Consent + Global Privacy Control (checklist 24/25/26).
 *
 * Defaults: NO non-essential tracking. Firebase Analytics and any
 * gtag/GA (env-gated, VITE_GA_MEASUREMENT_ID) stay off until the user
 * explicitly accepts analytics. Consent Mode v2 defaults are all
 * "denied" and are pushed before gtag.js is ever loaded; they are
 * updated on accept/reject/withdraw.
 *
 * GPC (navigator.globalPrivacyControl === true) is honoured as an
 * opt-out: analytics/marketing are denied and the banner is not
 * shown. A user may still make an explicit, informed choice via
 * "Privacy choices" (footer) — that explicit choice is recorded with
 * gpcOverride so the signal is not silently ignored either way.
 */
export const CONSENT_STORAGE_KEY = 'artiva_consent_v1';
export const CONSENT_EVENT = 'artiva:consent-changed';
export const OPEN_CONSENT_EVENT = 'artiva:open-consent';

export function gpcEnabled() {
  return typeof navigator !== 'undefined' && navigator.globalPrivacyControl === true;
}

export function readConsent() {
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.analytics !== 'boolean') return null;
    return {
      analytics: parsed.analytics,
      marketing: parsed.marketing === true,
      ts: parsed.ts || null,
      version: parsed.version || 1,
      source: parsed.source || 'banner',
      gpcOverride: parsed.gpcOverride === true,
    };
  } catch {
    return null;
  }
}

/** Effective consent after applying GPC. null = no choice made yet. */
export function effectiveConsent() {
  const stored = readConsent();
  if (gpcEnabled() && !stored?.gpcOverride) {
    return { analytics: false, marketing: false, source: 'gpc', gpc: true };
  }
  return stored;
}

export function hasAnalyticsConsent() {
  return effectiveConsent()?.analytics === true;
}

export function saveConsent({ analytics, marketing = false, source = 'banner' }) {
  const record = {
    analytics: analytics === true,
    marketing: marketing === true,
    ts: new Date().toISOString(),
    version: 1,
    source,
    // An explicit choice made while GPC is on is an informed override.
    gpcOverride: gpcEnabled(),
  };
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
  } catch { /* storage unavailable: choice applies to this session only */ }
  applyConsentMode(record);
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: record }));
  return record;
}

export function withdrawConsent() {
  return saveConsent({ analytics: false, marketing: false, source: 'withdraw' });
}

/* ---------------- Google Consent Mode v2 (env-gated) ---------------- */

let consentDefaultsPushed = false;
let gtagLoaded = false;

function consentModeState(record) {
  const granted = (v) => (v ? 'granted' : 'denied');
  return {
    ad_storage: granted(record?.marketing),
    ad_user_data: granted(record?.marketing),
    ad_personalization: granted(record?.marketing),
    analytics_storage: granted(record?.analytics),
    functionality_storage: 'granted',
    security_storage: 'granted',
  };
}

export function applyConsentMode(record) {
  if (typeof window === 'undefined') return;
  const effective = record || effectiveConsent();
  window.dataLayer = window.dataLayer || [];
  if (!consentDefaultsPushed) {
    consentDefaultsPushed = true;
    // Defaults are ALWAYS denied, pushed before any gtag load, even if
    // a previous grant exists; the update below then applies it.
    window.dataLayer.push(['consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      functionality_storage: 'granted',
      security_storage: 'granted',
      wait_for_update: 500,
    }]);
  }
  window.dataLayer.push(['consent', 'update', consentModeState(effective)]);
  loadGtagIfConfigured();
}

/**
 * Load gtag.js only when a real measurement ID is configured at build
 * time. No ID = no script, no fake GA. Consent defaults (denied) are
 * already in dataLayer before this runs.
 */
function loadGtagIfConfigured() {
  const measurementId = (import.meta.env.VITE_GA_MEASUREMENT_ID || '').trim();
  if (!measurementId || gtagLoaded || typeof document === 'undefined') return;
  gtagLoaded = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(script);
  window.gtag('js', new Date());
  window.gtag('config', measurementId, { anonymize_ip: true });
}

/** Call once at startup: defaults denied, then stored/GPC state. */
export function initConsent() {
  applyConsentMode(effectiveConsent());
}
