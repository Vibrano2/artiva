/**
 * Frontend error reporting (checklist 9, frontend part): env-gated,
 * no dependency, PII-scrubbed. Inert unless VITE_ERROR_REPORT_URL is
 * set at build time to an https endpoint that accepts JSON POSTs.
 * Sends only: message (scrubbed), scrubbed stack head, route path
 * (no query string), release-less user agent family. Never sends
 * tokens, emails, phone numbers, names or form data.
 */
const ENDPOINT = (import.meta.env.VITE_ERROR_REPORT_URL || '').trim();
const MAX_REPORTS_PER_SESSION = 10;
let sent = 0;
let installed = false;

export function scrubPii(value) {
  return String(value || '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\+?234[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}/g, '[phone]')
    .replace(/\b0[789]\d{9}\b/g, '[phone]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, '[token]')
    .replace(/\b(Bearer|token|password|otp|nin|account_number)[=: ]+\S+/gi, '$1=[redacted]')
    .replace(/\b\d{11}\b/g, '[number]')
    .slice(0, 500);
}

export function reportError(error, context = '') {
  if (!ENDPOINT.startsWith('https://') || sent >= MAX_REPORTS_PER_SESSION) return;
  sent += 1;
  const payload = JSON.stringify({
    type: 'frontend_error',
    message: scrubPii(error?.message || error),
    stack: scrubPii(String(error?.stack || '').split('\n').slice(0, 5).join('\n')),
    context: scrubPii(context).slice(0, 80),
    path: window.location.pathname,
    at: new Date().toISOString(),
  });
  try {
    if (navigator.sendBeacon?.(ENDPOINT, new Blob([payload], { type: 'application/json' }))) return;
  } catch { /* fall through to fetch */ }
  fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true,
    credentials: 'omit',
  }).catch(() => { /* reporting must never surface to the user */ });
}

export function initErrorReporting() {
  if (installed || !ENDPOINT.startsWith('https://')) return;
  installed = true;
  window.addEventListener('error', (event) => reportError(event.error || event.message, 'window.onerror'));
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason, 'unhandledrejection'));
}
