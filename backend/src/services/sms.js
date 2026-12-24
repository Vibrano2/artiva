'use strict';
/**
 * Outbound SMS adapters for phone-OTP sign-in (docs/OTP_SMS.md).
 *
 * Provider selected by SMS_PROVIDER env:
 * - termii   Nigeria-first (Termii). TERMII_API_KEY required,
 *            TERMII_SENDER_ID optional (default 'Artiva'; must be an
 *            approved sender ID on the Termii account).
 * - kyasms   KYA SMS. KYA_SMS_API_KEY required, KYA_SMS_SENDER_ID
 *            optional (default 'Artiva').
 * - generic  POST {to, message} JSON to SMS_WEBHOOK_URL, with optional
 *            Authorization: Bearer SMS_WEBHOOK_TOKEN. For any other
 *            provider behind a small relay the owner controls.
 *
 * Fail closed: unconfigured (no/unknown provider, or its required env
 * missing) -> sendSms throws 503 SMS_NOT_CONFIGURED and nothing is sent
 * or claimed sent. Provider/network failure -> 502 SMS_SEND_FAILED with
 * a generic message (provider detail is logged server-side only).
 *
 * Logging rule: never log the message body (it contains the OTP code)
 * or the full phone number — last 4 digits only.
 */
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const TIMEOUT_MS = 10000;
const TERMII_URL = 'https://api.ng.termii.com/api/sms/send';
const KYA_URL = 'https://route.kyasms.com/api/v3/sms/send';

let fetchImpl = (...args) => fetch(...args);

function provider() {
  return String(process.env.SMS_PROVIDER || '').trim().toLowerCase() || null;
}

function config() {
  switch (provider()) {
    case 'termii':
      return {
        provider: 'termii',
        apiKey: process.env.TERMII_API_KEY || '',
        senderId: process.env.TERMII_SENDER_ID || 'Artiva',
      };
    case 'kyasms':
      return {
        provider: 'kyasms',
        apiKey: process.env.KYA_SMS_API_KEY || '',
        senderId: process.env.KYA_SMS_SENDER_ID || 'Artiva',
      };
    case 'generic':
      return {
        provider: 'generic',
        webhookUrl: process.env.SMS_WEBHOOK_URL || '',
        webhookToken: process.env.SMS_WEBHOOK_TOKEN || '',
      };
    default:
      return { provider: provider() };
  }
}

function isConfigured() {
  const c = config();
  if (c.provider === 'termii' || c.provider === 'kyasms') return Boolean(c.apiKey);
  if (c.provider === 'generic') return Boolean(c.webhookUrl);
  return false;
}

const digitsOnly = (phone) => String(phone || '').replace(/\D/g, '');
const last4 = (phone) => digitsOnly(phone).slice(-4);

async function postJson(url, headers, payload) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.json().catch(() => null);
  return { res, body };
}

async function sendTermii(c, to, message) {
  const { res, body } = await postJson(TERMII_URL, {}, {
    api_key: c.apiKey,
    to: digitsOnly(to),
    from: c.senderId,
    sms: message,
    type: 'plain',
    channel: 'generic',
  });
  // Termii answers {code: 'ok', message_id, ...} on success; some error
  // shapes still arrive with HTTP 200, so a present non-'ok' code fails.
  if (!res.ok || (body && body.code !== undefined && String(body.code).toLowerCase() !== 'ok')) {
    throw new Error(`Termii HTTP ${res.status} code=${body?.code ?? 'n/a'}`);
  }
  return { providerMessageId: body?.message_id || null };
}

async function sendKya(c, to, message) {
  const { res, body } = await postJson(KYA_URL, {
    APIKEY: c.apiKey,
    'User-Agent': 'Artiva/1.0 (+https://myartiva.app)',
  }, {
    from: c.senderId,
    to: [digitsOnly(to)],
    type: 'text',
    message,
  });
  const data = body?.data;
  const hasData = Array.isArray(data) ? data.length > 0 : Boolean(data);
  if (!res.ok || String(body?.reason || '').toLowerCase() !== 'success' || !hasData) {
    throw new Error(`KYA SMS HTTP ${res.status} reason=${body?.reason ?? 'n/a'}`);
  }
  const first = Array.isArray(data) ? data[0] : data;
  return { providerMessageId: first?.id || first?.messageId || null };
}

async function sendGeneric(c, to, message) {
  const headers = c.webhookToken ? { Authorization: `Bearer ${c.webhookToken}` } : {};
  const { res, body } = await postJson(c.webhookUrl, headers, { to, message });
  if (!res.ok) throw new Error(`SMS webhook HTTP ${res.status}`);
  return { providerMessageId: body?.id || body?.messageId || null };
}

/**
 * Send one SMS. `to` is E.164 (+234...). Resolves {provider,
 * providerMessageId}; throws ApiError 503 SMS_NOT_CONFIGURED /
 * 502 SMS_SEND_FAILED.
 */
async function sendSms({ to, message }) {
  const c = config();
  if (!isConfigured()) {
    throw new ApiError(503, 'SMS sign-in is not available right now.', 'SMS_NOT_CONFIGURED');
  }
  try {
    let result;
    if (c.provider === 'termii') result = await sendTermii(c, to, message);
    else if (c.provider === 'kyasms') result = await sendKya(c, to, message);
    else result = await sendGeneric(c, to, message);
    Logger.info(`SMS sent via ${c.provider} to ...${last4(to)}`);
    return { provider: c.provider, ...result };
  } catch (err) {
    // Provider detail (status/reason only — never body, code or full
    // number) stays in server logs; the client gets a generic failure.
    Logger.warn(`SMS send via ${c.provider} to ...${last4(to)} failed: ${err.message}`);
    throw new ApiError(502, 'We could not send the SMS code. Please try again shortly.', 'SMS_SEND_FAILED');
  }
}

module.exports = {
  isConfigured,
  provider,
  sendSms,
  _setFetchForTests(fn) { fetchImpl = fn; },
  _resetForTests() { fetchImpl = (...args) => fetch(...args); },
};
