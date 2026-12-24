'use strict';
/**
 * Server-side conversion events (launch checklist items 28-29).
 *
 * Env-gated and consent-gated; nothing is sent by default and no event is
 * ever fabricated:
 * - Meta Conversions API: implemented (hashed identifiers, event_id
 *   dedupe against the browser pixel). Sends only when META_PIXEL_ID and
 *   META_CAPI_ACCESS_TOKEN are set AND the caller passes consent: true
 *   (the user's marketing/ads consent). Otherwise returns
 *   { sent: false, reason } without any network call.
 * - Google Ads Enhanced Conversions: payload builder only. Uploading
 *   requires a Google Ads developer token + OAuth2 refresh token +
 *   customer/conversion-action IDs and the google-ads-api client (or raw
 *   REST with OAuth refresh handling). That is an owner provisioning
 *   step, so sendGoogleEnhancedConversion honestly reports
 *   'not_configured' / 'blocked_oauth_provisioning' instead of faking a
 *   send. See docs/LAUNCH_SECURITY.md.
 *
 * Callers must supply a stable event_id shared with the browser-side
 * pixel/gtag event for the same action, or dedupe cannot work.
 */
const crypto = require('crypto');
const { Logger } = require('../utils/logger');

let fetchImpl = (...args) => fetch(...args);

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function hashEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  return normalized ? sha256(normalized) : null;
}

function hashPhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`; // NG local -> intl
  return digits ? sha256(digits) : null;
}

function metaConfigured() {
  return Boolean(process.env.META_PIXEL_ID && process.env.META_CAPI_ACCESS_TOKEN);
}

function googleConfigured() {
  return Boolean(
    process.env.GOOGLE_ADS_CUSTOMER_ID
    && process.env.GOOGLE_ADS_CONVERSION_ACTION_ID
    && process.env.GOOGLE_ADS_DEVELOPER_TOKEN
    && process.env.GOOGLE_ADS_REFRESH_TOKEN,
  );
}

/** Build the Meta CAPI payload (pure; exported for tests/review). */
function buildMetaEvent({ eventName, eventId, email, phone, valueKobo, currency = 'NGN', eventSourceUrl, clientIp, userAgent, fbp, fbc }) {
  const userData = {};
  const em = hashEmail(email); if (em) userData.em = [em];
  const ph = hashPhone(phone); if (ph) userData.ph = [ph];
  if (clientIp) userData.client_ip_address = String(clientIp);
  if (userAgent) userData.client_user_agent = String(userAgent).slice(0, 512);
  if (fbp) userData.fbp = String(fbp).slice(0, 256);
  if (fbc) userData.fbc = String(fbc).slice(0, 256);
  return {
    event_name: String(eventName),
    event_time: Math.floor(Date.now() / 1000),
    event_id: String(eventId),
    action_source: 'website',
    ...(eventSourceUrl ? { event_source_url: String(eventSourceUrl).slice(0, 1024) } : {}),
    user_data: userData,
    ...(Number.isFinite(valueKobo)
      ? { custom_data: { currency, value: Math.round(valueKobo) / 100 } }
      : {}),
  };
}

async function sendMetaConversion({ consent, ...eventInput }) {
  if (consent !== true) return { sent: false, reason: 'no_consent' };
  if (!metaConfigured()) return { sent: false, reason: 'not_configured' };
  if (!eventInput.eventName || !eventInput.eventId) {
    return { sent: false, reason: 'missing_event_name_or_id' };
  }
  const version = process.env.META_GRAPH_API_VERSION || 'v21.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(process.env.META_PIXEL_ID)}/events`;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [buildMetaEvent(eventInput)],
        access_token: process.env.META_CAPI_ACCESS_TOKEN,
        ...(process.env.META_CAPI_TEST_EVENT_CODE
          ? { test_event_code: process.env.META_CAPI_TEST_EVENT_CODE } : {}),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      Logger.warn(`Meta CAPI send failed with HTTP ${res.status}`);
      return { sent: false, reason: `http_${res.status}` };
    }
    return { sent: true, reason: null };
  } catch (err) {
    Logger.warn(`Meta CAPI send error: ${err.message}`);
    return { sent: false, reason: 'network_error' };
  }
}

/** Build the Google Enhanced Conversions payload (pure; no send path yet). */
function buildGoogleConversion({ eventId, email, phone, valueKobo, currency = 'NGN', conversionDateTime }) {
  const identifiers = [];
  const em = hashEmail(email); if (em) identifiers.push({ hashedEmail: em });
  const ph = hashPhone(phone); if (ph) identifiers.push({ hashedPhoneNumber: ph });
  return {
    conversionAction: `customers/${process.env.GOOGLE_ADS_CUSTOMER_ID || '<customer_id>'}/conversionActions/${process.env.GOOGLE_ADS_CONVERSION_ACTION_ID || '<conversion_action_id>'}`,
    orderId: String(eventId || ''),
    conversionDateTime: conversionDateTime || new Date().toISOString().replace('T', ' ').slice(0, 19) + '+00:00',
    ...(Number.isFinite(valueKobo) ? { conversionValue: Math.round(valueKobo) / 100, currencyCode: currency } : {}),
    userIdentifiers: identifiers,
  };
}

async function sendGoogleEnhancedConversion({ consent, ...eventInput }) {
  if (consent !== true) return { sent: false, reason: 'no_consent' };
  if (!googleConfigured()) return { sent: false, reason: 'not_configured' };
  // Configured but deliberately not sending: the upload needs OAuth2
  // access-token refresh + developer-token approval against the Google
  // Ads API. Until the owner provisions those and this is wired/tested
  // against a test customer, report blocked rather than fake success.
  Logger.warn('Google Enhanced Conversions configured but upload path not yet provisioned; event not sent.');
  return { sent: false, reason: 'blocked_oauth_provisioning', payload: buildGoogleConversion(eventInput) };
}

module.exports = {
  hashEmail, hashPhone, metaConfigured, googleConfigured,
  buildMetaEvent, sendMetaConversion,
  buildGoogleConversion, sendGoogleEnhancedConversion,
  _setFetchForTests(fn) { fetchImpl = fn; },
  _resetForTests() { fetchImpl = (...args) => fetch(...args); },
};
