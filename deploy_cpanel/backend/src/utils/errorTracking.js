'use strict';
/**
 * Error tracking without an SDK dependency (launch checklist item 9).
 *
 * - Always: one structured JSON log line per captured error (request id,
 *   route, status, scrubbed message) so cPanel logs stay greppable.
 * - When SENTRY_DSN is set: also POST a minimal Sentry envelope (event
 *   item) to the DSN's ingest endpoint via fetch. No @sentry/* package.
 * - PII scrubbing: emails, phone numbers, bearer tokens, Paystack-style
 *   secret keys and long digit runs (NIN/bank) are redacted from the
 *   message, stack and context before anything is logged or sent.
 * - captureException never throws and never blocks the response.
 */
const { randomUUID } = require('crypto');
const { Logger } = require('./logger');

let fetchImpl = (...args) => fetch(...args);

const SCRUBBERS = [
  [/\bBearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]'],
  [/\bsk_(live|test)_[A-Za-z0-9]+/g, 'sk_$1_[redacted]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email redacted]'],
  [/\+?\d[\d\s\-()]{8,}\d/g, '[number redacted]'],
  [/\b[A-Za-z0-9_\-]{40,}\b/g, '[token redacted]'],
];

function scrub(value) {
  let out = String(value ?? '');
  for (const [pattern, replacement] of SCRUBBERS) out = out.replace(pattern, replacement);
  return out.slice(0, 4000);
}

/** Parse https://<publicKey>@<host>/<projectId> — returns null if invalid. */
function parseDsn(dsn) {
  try {
    const url = new URL(dsn);
    const publicKey = url.username;
    const projectId = url.pathname.replace(/\//g, '');
    if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
    return {
      publicKey,
      projectId,
      envelopeUrl: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
    };
  } catch {
    return null;
  }
}

function buildEvent(err, context = {}) {
  return {
    event_id: randomUUID().replace(/-/g, ''),
    timestamp: new Date().toISOString(),
    platform: 'node',
    level: 'error',
    environment: process.env.NODE_ENV || 'development',
    server_name: 'artiva-backend',
    message: { formatted: scrub(err?.message || 'Unknown error') },
    exception: {
      values: [{
        type: scrub(err?.name || 'Error').slice(0, 100),
        value: scrub(err?.message || ''),
        stacktrace: { frames: [] },
      }],
    },
    tags: {
      ...(context.route ? { route: scrub(context.route).slice(0, 200) } : {}),
      ...(context.status ? { status: String(context.status) } : {}),
    },
    extra: {
      ...(context.requestId ? { request_id: String(context.requestId).slice(0, 64) } : {}),
      ...(context.method ? { method: String(context.method).slice(0, 10) } : {}),
      stack: scrub(err?.stack || ''),
    },
  };
}

async function sendEnvelope(dsn, event) {
  const header = JSON.stringify({
    event_id: event.event_id,
    sent_at: new Date().toISOString(),
    dsn: process.env.SENTRY_DSN,
  });
  const itemHeader = JSON.stringify({ type: 'event', content_type: 'application/json' });
  const body = `${header}\n${itemHeader}\n${JSON.stringify(event)}\n`;
  const res = await fetchImpl(dsn.envelopeUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=artiva-backend/1.0, sentry_key=${dsn.publicKey}`,
    },
    body,
    signal: AbortSignal.timeout(5000),
  });
  return res.ok;
}

/** Fire-and-forget. Returns a promise (for tests); callers need not await. */
function captureException(err, context = {}) {
  const event = buildEvent(err, context);
  Logger.error(`[error-tracking] ${JSON.stringify({
    event_id: event.event_id, route: context.route || null,
    status: context.status || null, request_id: context.requestId || null,
    message: event.message.formatted,
  })}`);
  const dsn = process.env.SENTRY_DSN ? parseDsn(process.env.SENTRY_DSN) : null;
  if (!dsn) return Promise.resolve({ logged: true, sent: false });
  return sendEnvelope(dsn, event)
    .then((ok) => ({ logged: true, sent: ok }))
    .catch((sendErr) => {
      Logger.warn(`Sentry envelope send failed: ${scrub(sendErr.message)}`);
      return { logged: true, sent: false };
    });
}

module.exports = {
  captureException, scrub, parseDsn, buildEvent,
  _setFetchForTests(fn) { fetchImpl = fn; },
  _resetForTests() { fetchImpl = (...args) => fetch(...args); },
};
