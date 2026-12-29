process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { PaystackService } = require('../src/services/paystack');

test('Paystack webhook uses whsec secret when configured, API key otherwise', () => {
  const raw = Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: 'ref1' } }));
  const whsecSig = crypto.createHmac('sha512', 'whsec_unit_test_only').update(raw).digest('hex');
  const apiSig = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex');
  process.env.PAYSTACK_WEBHOOK_SECRET = 'whsec_unit_test_only';
  try {
    assert.equal(PaystackService.verifyWebhookSignature(raw, whsecSig), true);
    assert.equal(PaystackService.verifyWebhookSignature(raw, apiSig), false);
  } finally { delete process.env.PAYSTACK_WEBHOOK_SECRET; }
  assert.equal(PaystackService.verifyWebhookSignature(raw, apiSig), true);
});
