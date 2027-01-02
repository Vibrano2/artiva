'use strict';
/**
 * Robase webhook endpoint: POST /api/webhooks/robase
 * (docs/OTP_SMS.md, https://robase.dev/agents.md §8).
 *
 * Mounted in server.js BEFORE the JSON parser with express.raw, so the
 * signature is checked over the exact bytes Robase sent. Fail closed:
 * 503 when ROBASE_WEBHOOK_SECRET is unset, 401 on a bad
 * X-Robase-Signature, 400 on unparseable JSON. Verified events ack
 * 200 {received:true} fast; storage failures answer 500 so Robase
 * retries (its dedupe claim is rolled back in the service).
 */
const RobaseWebhook = require('../services/robaseWebhook');
const { Logger } = require('../utils/logger');

async function robaseWebhookHandler(req, res) {
  if (!RobaseWebhook.isConfigured()) {
    return res.status(503).json({ success: false, error: 'Webhook not configured' });
  }
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : (req.rawBody || Buffer.alloc(0));
  if (!RobaseWebhook.verifySignature(rawBody, req.headers['x-robase-signature'])) {
    Logger.warn('Invalid Robase webhook signature rejected');
    require('../services/securityDetection').captureWebhookSignatureFailure(req, 'robase');
    return res.status(401).json({ success: false, error: 'Invalid signature' });
  }
  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ success: false, error: 'Invalid JSON' });
  }
  if (!payload || typeof payload.event !== 'string' || !payload.event) {
    return res.status(400).json({ success: false, error: 'Missing event' });
  }
  try {
    const result = await RobaseWebhook.handleEvent(payload);
    return res.status(200).json({ received: true, duplicate: result.duplicate });
  } catch (err) {
    Logger.error(`Robase webhook processing failed (${payload.event}): ${err.message}`);
    return res.status(500).json({ success: false, error: 'Processing failed' });
  }
}

module.exports = { robaseWebhookHandler };
