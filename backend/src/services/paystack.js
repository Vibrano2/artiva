const axios = require('axios');
const crypto = require('crypto');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const fb = require('../config/firebase');

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

function getSecretKey() { return String(process.env.PAYSTACK_SECRET_KEY || '').trim(); }
function getWebhookSecret() { return String(process.env.PAYSTACK_WEBHOOK_SECRET || '').trim() || getSecretKey(); }
function hasKey() { return Boolean(getSecretKey()); }
/** True only with live keys (sk_live_/rk_live_). Demo checkout is blocked
 * in live mode so demo data can never take real money. */
function isLiveMode() { return /^(sk|rk)_live_/.test(getSecretKey()); }

function requireKey() {
  const key = getSecretKey();
  if (!key) throw new ApiError(503, 'Payments are not configured on this server (PAYSTACK_SECRET_KEY missing).', 'PAYSTACK_NOT_CONFIGURED');
  return key;
}

function client() {
  return axios.create({
    baseURL: PAYSTACK_BASE_URL,
    headers: { Authorization: `Bearer ${requireKey()}`, 'Content-Type': 'application/json' },
    timeout: 15000,
  });
}

async function call(fn, label) {
  try {
    const response = await fn(client());
    if (response.data && response.data.status === false) {
      const rejected = new ApiError(400, response.data.message || `${label} failed`, 'PAYSTACK_ERROR');
      rejected.paystackDefinitive = true;
      throw rejected;
    }
    return response.data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    Logger.error(`Paystack ${label} error: ${err.response?.data?.message || err.message}`);
    const wrapped = new ApiError(err.response?.status || 502, err.response?.data?.message || err.message || `${label} failed`, 'PAYSTACK_ERROR');
    // Definitive = Paystack answered with a 4xx rejection: the operation
    // definitely did not happen, retry is safe. No response (timeout /
    // network) or 5xx is AMBIGUOUS: it may have been processed, so money
    // callers must reconcile before ever retrying (double-refund guard).
    wrapped.paystackDefinitive = Boolean(err.response) && err.response.status < 500;
    wrapped.paystackAmbiguous = !wrapped.paystackDefinitive;
    throw wrapped;
  }
}

const PaystackService = {
  hasKey, isLiveMode,

  async initializePayment({ email, amountInKobo, reference, metadata, callbackUrl, plan }) {
    const data = await call((c) => c.post('/transaction/initialize', {
      email, amount: Math.round(amountInKobo), reference, currency: 'NGN',
      metadata: metadata || {}, callback_url: callbackUrl || undefined,
      // Artiva Pro only: a Paystack plan code turns the checkout into an
      // auto-renewing subscription. Absent = one-period checkout.
      ...(plan ? { plan } : {}),
    }), 'initializePayment');
    return data.data;
  },

  async verifyTransaction(reference) {
    const data = await call((c) => c.get(`/transaction/verify/${encodeURIComponent(reference)}`), 'verifyTransaction');
    return data.data;
  },

  async listBanks() {
    const data = await call((c) => c.get('/bank', { params: { country: 'nigeria', currency: 'NGN', perPage: 1000 } }), 'listBanks');
    return (data.data || []).map((b) => ({ name: b.name, code: b.code, slug: b.slug || null }));
  },

  async resolveAccount({ accountNumber, bankCode }) {
    const data = await call((c) => c.get('/bank/resolve', {
      params: { account_number: accountNumber, bank_code: bankCode },
    }), 'resolveAccount');
    return data.data; // { account_number, account_name, bank_id }
  },

  async createTransferRecipient({ type = 'nuban', name, accountNumber, bankCode }) {
    const data = await call((c) => c.post('/transferrecipient', {
      type, name, account_number: accountNumber, bank_code: bankCode, currency: 'NGN',
    }), 'createTransferRecipient');
    return data.data;
  },

  /** Deterministic reference makes retries idempotent at Paystack. */
  async initiateTransfer({ source = 'balance', amountInKobo, recipientCode, reason, reference }) {
    // Central incident backstop: no new Paystack transfer leaves
    // while PAYOUTS_PAUSED=true, whichever payout path called.
    require('./payoutPause').assertPayoutsNotPaused();
    try {
      const data = await call((c) => c.post('/transfer', {
        source, amount: Math.round(amountInKobo), recipient: recipientCode,
        reason: reason || 'Artiva escrow payout', reference,
      }), 'initiateTransfer');
      return data.data;
    } catch (err) {
      // Same reference already used: a previous attempt reached Paystack. Verify instead of double-paying.
      if (reference && /reference/i.test(err.message) && /(duplicate|exist|already|used)/i.test(err.message)) {
        const existing = await PaystackService.verifyTransfer(reference).catch(() => null);
        if (existing && ['success', 'pending', 'processing'].includes(existing.status)) return existing;
      }
      throw err;
    }
  },

  async verifyTransfer(reference) {
    const data = await call((c) => c.get(`/transfer/verify/${encodeURIComponent(reference)}`), 'verifyTransfer');
    return data.data;
  },

  /** Paystack refunds have no caller-supplied idempotency reference; use refundOnce. */
  async refundTransaction({ reference, amountInKobo, merchantNote }) {
    const payload = { transaction: reference, merchant_note: merchantNote || 'Artiva escrow refund' };
    if (amountInKobo) payload.amount = Math.round(amountInKobo);
    return call((c) => c.post('/refund', payload), 'refundTransaction');
  },

  async listRefunds() {
    const data = await call((c) => c.get('/refund', { params: { perPage: 100 } }), 'listRefunds');
    return data.data || [];
  },

  /**
   * Idempotent refund: deterministic claim doc refundClaims/{claimKey}
   * is transactionally claimed BEFORE calling Paystack (which has no
   * idempotency key). Sent claims never re-send. Ambiguous outcomes
   * (timeout/5xx after possible processing) reconcile against the
   * Paystack refund list and fail closed (REFUND_AMBIGUOUS) rather than
   * risk a double refund. Definitive 4xx rejections release the claim.
   */
  async refundOnce({ claimKey, reference, amountInKobo = null, merchantNote }) {
    const claimRef = fb.db.collection('refundClaims').doc(claimKey);
    const amount = amountInKobo ? Math.round(amountInKobo) : null;
    let action = null;
    await fb.db.runTransaction(async (tx) => {
      const snap = await tx.get(claimRef);
      const claim = snap.exists ? snap.data() : null;
      if (claim && (claim.reference !== reference
        || (claim.amountKobo || null) !== amount)) {
        throw new ApiError(409, 'This refund claim was used for a different refund.', 'REFUND_CLAIM_CONFLICT');
      }
      if (claim && claim.status === 'sent') { action = { alreadySent: true, claim }; return; }
      if (claim && claim.status === 'ambiguous') { action = { reconcile: true, claim }; return; }
      if (claim && claim.status === 'claimed') {
        const claimedAt = claim.claimedAtMs || 0;
        if (Date.now() - claimedAt < 2 * 60 * 1000) {
          throw new ApiError(409, 'This refund is already being processed. Wait and retry; it will not be sent twice.', 'REFUND_IN_PROGRESS');
        }
        action = { reconcile: true, claim }; return; // stale claim: outcome unknown
      }
      tx.set(claimRef, {
        claimKey, reference, amountInKobo: amount, merchantNote: merchantNote || null,
        status: 'claimed', claimedAtMs: Date.now(),
        attempts: Number(claim?.attempts || 0) + 1,
        createdAt: claim?.createdAt || fb.FieldValue.serverTimestamp(),
        updatedAt: fb.FieldValue.serverTimestamp(),
      }, { merge: true });
      action = { send: true };
    });
    if (action.alreadySent) return { alreadySent: true, refundId: action.claim.refundId || null };
    if (action.reconcile) {
      const found = await PaystackService._findExistingRefund(reference, amount).catch(() => null);
      if (found) {
        await claimRef.update({
          status: 'sent', refundId: found.id || null, reconciled: true,
          updatedAt: fb.FieldValue.serverTimestamp(),
        }).catch(() => {});
        return { alreadySent: true, reconciled: true, refundId: found.id || null };
      }
      await claimRef.update({ status: 'ambiguous', updatedAt: fb.FieldValue.serverTimestamp() }).catch(() => {});
      throw new ApiError(502,
        'Refund outcome is unconfirmed at Paystack and no matching refund was found yet. It has NOT been re-sent, to avoid a double refund. Retry later to reconcile, or check the Paystack dashboard.',
        'REFUND_AMBIGUOUS');
    }
    try {
      const result = await PaystackService.refundTransaction({
        reference, amountInKobo: amount || undefined, merchantNote,
      });
      await claimRef.update({
        status: 'sent', refundId: result?.data?.id || null,
        updatedAt: fb.FieldValue.serverTimestamp(),
      }).catch(() => {});
      return { sent: true, refundId: result?.data?.id || null };
    } catch (err) {
      if (err.paystackDefinitive) {
        await claimRef.update({
          status: 'failed', lastError: err.message,
          updatedAt: fb.FieldValue.serverTimestamp(),
        }).catch(() => {});
        throw err;
      }
      await claimRef.update({
        status: 'ambiguous', lastError: err.message,
        updatedAt: fb.FieldValue.serverTimestamp(),
      }).catch(() => {});
      const ambiguous = new ApiError(502,
        'Refund outcome is unconfirmed at Paystack. It has NOT been re-sent, to avoid a double refund. Retry to reconcile.',
        'REFUND_AMBIGUOUS');
      ambiguous.cause = err;
      throw ambiguous;
    }
  },

  async _findExistingRefund(reference, amountInKobo) {
    const refunds = await PaystackService.listRefunds();
    return refunds.find((r) => {
      const txRef = r.transaction?.reference || r.transaction_reference || null;
      const matchesRef = txRef === reference;
      const matchesAmount = !amountInKobo || Number(r.amount) === Number(amountInKobo);
      const live = !['failed', 'reversed'].includes(String(r.status || '').toLowerCase());
      return matchesRef && matchesAmount && live;
    }) || null;
  },

  /** Disable a Paystack plan subscription (Artiva Pro auto-renewal). */
  async disableSubscription({ code, token }) {
    const data = await call((c) => c.post('/subscription/disable', { code, token }), 'disableSubscription');
    return data.data;
  },

  /** Always enforced; fail closed when the secret is missing. */
  verifyWebhookSignature(rawBody, signatureHeader) {
    if (!signatureHeader || !rawBody) return false;
    // Paystack Legacy webhooks sign with the API secret key; newer
    // webhook secrets sign with whsec. Accept either configured server
    // secret, timing-safe, fail closed when neither matches.
    const secrets = [...new Set([getWebhookSecret(), getSecretKey()].filter(Boolean))];
    const provided = Buffer.from(String(signatureHeader));
    return secrets.some((secret) => {
      const hash = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
      const expected = Buffer.from(hash);
      return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
    });
  },
};

module.exports = { PaystackService };
