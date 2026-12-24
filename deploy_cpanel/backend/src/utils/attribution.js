'use strict';
/**
 * UTM / campaign attribution (launch checklist item 30).
 *
 * The frontend may send first-touch UTM parameters on signup and booking
 * payloads, either flat (utm_source, ...) or nested under `attribution`
 * or `utm`. Values are validated/sanitized here and stored ONCE
 * (first-touch immutable): a later payload can never overwrite the
 * attribution captured at account creation. Anything malformed is dropped
 * silently — attribution must never break signup or a booking.
 */

const UTM_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
// Campaign tags only: letters, digits and a few separators. No URLs, no
// whitespace tricks, no markup — these strings end up in admin reports.
const SAFE_VALUE = /^[A-Za-z0-9][A-Za-z0-9._+\- ]{0,99}$/;

function sanitizeValue(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, 100);
  if (!trimmed || !SAFE_VALUE.test(trimmed)) return null;
  return trimmed;
}

/** Extract a sanitized attribution object from a request body, or null. */
function sanitizeAttribution(body) {
  if (!body || typeof body !== 'object') return null;
  const sources = [body, body.attribution, body.utm].filter(
    (s) => s && typeof s === 'object' && !Array.isArray(s),
  );
  const out = {};
  for (const field of UTM_FIELDS) {
    for (const source of sources) {
      const value = sanitizeValue(source[field]);
      if (value) { out[field] = value; break; }
    }
  }
  // Landing page path (path only, never a full URL with query secrets).
  for (const source of sources) {
    const landing = source.landing_page || source.landingPage;
    if (typeof landing === 'string' && /^\/[A-Za-z0-9\-._~/%]{0,199}$/.test(landing.trim())) {
      out.landing_page = landing.trim();
      break;
    }
  }
  return Object.keys(out).length ? out : null;
}

/**
 * First-touch merge: returns the attribution to store, or null when there
 * is nothing new to store (existing attribution wins, always).
 */
function firstTouchAttribution(existing, body, capturedAt = new Date()) {
  if (existing && typeof existing === 'object' && Object.keys(existing).length) return null;
  const incoming = sanitizeAttribution(body);
  if (!incoming) return null;
  return { ...incoming, captured_at: capturedAt.toISOString() };
}

module.exports = { UTM_FIELDS, sanitizeAttribution, firstTouchAttribution };
