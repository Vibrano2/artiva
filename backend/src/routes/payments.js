const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth, requireRole } = require('../middleware/auth');
const { EscrowService } = require('../services/escrow');
const { PaystackService } = require('../services/paystack');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { hasAdminRole } = require('../utils/helpers');
const { paymentLimiter, resolveLimiter } = require('../middleware/security');
const isAdminUser = (u) => hasAdminRole(u, 'finance', 'disputes');

/** Frontend sends { match_id }; response fields are top-level per paymentService. */
router.post('/initialize', requireAuth, paymentLimiter, asyncHandler(async (req, res) => {
  const matchId = req.body.match_id || req.body.matchId;
  const jobId = req.body.job_id || req.body.jobId;
  if (!matchId && !jobId) throw new ApiError(400, 'match_id is required');
  let email = req.body.email || req.user.email;
  if (!email) {
    const userSnap = await fb.db.collection('users').doc(req.user.uid).get();
    email = userSnap.exists ? userSnap.data().email : null;
  }
  const result = await EscrowService.initializeEscrow({
    matchId, jobId, clientUid: req.user.uid, email,
    promoCode: req.body.promo_code || req.body.promoCode || null,
    walletAmountKobo: req.body.wallet_amount_kobo ?? req.body.walletAmountKobo ?? null,
    useWallet: Boolean(req.body.use_wallet ?? req.body.useWallet),
  });
  return res.json({
    success: true,
    message: result.funded
      ? 'Payment funded from wallet/promo and held in escrow'
      : 'Payment initialized successfully',
    authorization_url: result.authorization_url,
    access_code: result.access_code,
    reference: result.reference,
    transaction_id: result.transaction_id,
    funded: Boolean(result.funded),
    escrow_status: result.escrow_status || null,
    breakdown: result.breakdown,
    data: result,
  });
}));

router.get('/banks', requireAuth, asyncHandler(async (req, res) => {
  const banks = await PaystackService.listBanks();
  return res.json({ success: true, data: { banks } });
}));

router.post('/resolve-account', requireAuth, resolveLimiter, asyncHandler(async (req, res) => {
  const accountNumber = String(req.body.account_number || req.body.accountNumber || '').trim();
  const bankCode = String(req.body.bank_code || req.body.bankCode || '').trim();
  if (!/^\d{10}$/.test(accountNumber)) throw new ApiError(400, 'account_number must be 10 digits');
  if (!bankCode) throw new ApiError(400, 'Select your bank');
  // Account-name resolve for the Nigeria bank form (account number,
  // account name, bank): any signed-in user adding a withdrawal or
  // payout bank may resolve, rate-limited above (10/hr). Saving a bank
  // re-resolves server-side, so a typed name is never trusted.
  const resolved = await PaystackService.resolveAccount({ accountNumber, bankCode });
  return res.json({
    success: true,
    data: { account_name: resolved.account_name, account_number: resolved.account_number, bank_id: resolved.bank_id ?? null },
  });
}));

/** Ownership-checked verify: only the paying client, assigned artisan, or admin. */
router.get('/verify/:reference', requireAuth, asyncHandler(async (req, res) => {
  const { reference } = req.params;
  if (String(reference).startsWith('artiva_topup_')) {
    const Batch11 = require('../services/batch11');
    const topup = await Batch11.verifyVariationTopup(reference, req.user.uid);
    return res.json({
      success: true, message: 'Top-up verified by the server',
      data: { status: topup.verified_status, reference, topup, job_id: topup.job_id, escrow_status: topup.escrow_status },
    });
  }
  const paySnap = await fb.db.collection('payments').doc(reference).get();
  if (!paySnap.exists) throw new ApiError(404, 'Payment reference not found', 'PAYMENT_NOT_FOUND');
  const payment = paySnap.data();
  if (payment.clientId !== req.user.uid && payment.artisanId !== req.user.uid && !isAdminUser(req.user)) {
    throw new ApiError(403, 'You do not have access to this payment.', 'PERMISSION_DENIED');
  }
  const funding = EscrowService.fundingOf(payment);
  if (funding.cashDueKobo === 0) {
    // Wallet/promo-funded checkout: no Paystack transaction exists.
    const marked = await EscrowService.confirmZeroCashCheckout(reference);
    return res.json({
      success: true, message: 'Transaction verified',
      data: {
        status: 'success',
        reference,
        amount: 0,
        currency: 'NGN',
        escrow_status: marked.escrowStatus, escrowStatus: marked.escrowStatus,
        job_id: payment.jobId,
        funding_source: payment.fundingSource || 'wallet',
        wallet_applied_kobo: funding.walletAppliedKobo,
        promo_discount_kobo: funding.promoDiscountKobo,
      },
    });
  }
  const paystackData = await PaystackService.verifyTransaction(reference);
  let escrowStatus = payment.escrowStatus;
  if (paystackData.status === 'success') {
    const marked = await EscrowService.markPaymentPaid(reference, paystackData);
    escrowStatus = marked.escrowStatus;
  }
  return res.json({
    success: true, message: 'Transaction verified',
    data: {
      status: paystackData.status,
      reference: paystackData.reference,
      amount: paystackData.amount / 100,
      currency: paystackData.currency,
      escrow_status: escrowStatus, escrowStatus,
      job_id: payment.jobId,
    },
  });
}));

router.post('/release', requireAuth, asyncHandler(async (req, res) => {
  const jobId = req.body.job_id || req.body.jobId;
  if (!jobId) throw new ApiError(400, 'job_id is required');
  const result = await EscrowService.releaseEscrowPayout(jobId, { uid: req.user.uid, isAdmin: hasAdminRole(req.user, 'finance') });
  return res.json({ success: true, data: result, ...result });
}));

router.post('/refund', requireRole('finance'), asyncHandler(async (req, res) => {
  const jobId = req.body.job_id || req.body.jobId;
  if (!jobId) throw new ApiError(400, 'job_id is required');
  const result = await EscrowService.refundPayment(jobId, req.body.reason || 'admin_discretion', req.user.uid);
  return res.json({ success: true, data: result, ...result });
}));


/**
 * Webhook failure semantics (P2 audit): retryable processing failures
 * return 500 so Paystack retries; only definitive rejections ack 200.
 * Previously every failure acked 200 and the event was lost.
 */
const DEFINITIVE_WEBHOOK_CODES = new Set([
  'AMOUNT_MISMATCH', 'CURRENCY_MISMATCH', 'REFERENCE_MISMATCH',
  'PAYMENT_NOT_SUCCESSFUL', 'PRO_PAYMENT_NOT_PAYABLE', 'PAYMENT_NOT_PAYABLE',
  'JOB_NOT_PAYABLE', 'UNKNOWN_TRANSFER_REFERENCE',
]);
function webhookFailure(res, event, err) {
  const retryable = !DEFINITIVE_WEBHOOK_CODES.has(err.code);
  Logger.error(`Webhook ${event?.event} not applied (${retryable ? 'retryable' : 'definitive'}): ${err.message}`);
  return res.status(retryable ? 500 : 200).json({
    received: true, processed: false, retryable, error: err.code || 'PROCESSING_ERROR',
  });
}
function webhookResult(res, result) {
  // processed:false for a matchable-later reason (record not written
  // yet / artisan not matched) is retryable; unknown references ack.
  const retryable = result.processed === false
    && !['UNKNOWN_TRANSFER_REFERENCE', 'ignored'].includes(result.reason || result.error);
  return res.status(retryable ? 500 : 200).json({
    received: true, processed: result.processed !== false, retryable, ...result,
  });
}

/** Webhook signature is ALWAYS verified (fail closed without the secret). */
router.post('/webhook', asyncHandler(async (req, res) => {
  const signature = req.headers['x-paystack-signature'];
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  if (!PaystackService.verifyWebhookSignature(rawBody, signature)) {
    Logger.warn('Invalid Paystack webhook signature rejected');
    require('../services/securityDetection').captureWebhookSignatureFailure(req, 'paystack');
    return res.status(401).json({ success: false, error: 'Invalid signature' });
  }
  const event = req.body;
  // Transfer outcomes settle (or revert) pending payouts: escrow
  // release, proforma disbursement, dispute payout. Idempotent.
  if (['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(event?.event)) {
    try {
      const { WalletService } = require('../services/wallet');
      const walletResult = await WalletService.handleWithdrawalTransferEvent(event);
      if (walletResult.handled) return webhookResult(res, walletResult);
      const result = await EscrowService.handleTransferEvent(event);
      return webhookResult(res, result);
    } catch (err) {
      return webhookFailure(res, event, err);
    }
  }
  // Chargeback / refund lifecycle: freeze + record, never ignore.
  try {
    const { handleLifecycleEvent } = require('../services/paystackLifecycle');
    const lifecycleResult = await handleLifecycleEvent(event);
    if (lifecycleResult.handled) return webhookResult(res, lifecycleResult);
  } catch (err) {
    return webhookFailure(res, event, err);
  }
  // Artiva Pro events share this canonical Paystack webhook: Pro charges
  // (artiva_pro_* references / metadata) and subscription lifecycle events
  // are applied by the Pro service, never as escrow payments.
  const ArtivaPro = require('../services/artivaPro');
  try {
    const proResult = await ArtivaPro.handleWebhookEvent(event, rawBody);
    if (proResult.handled) return webhookResult(res, proResult);
  } catch (err) {
    return webhookFailure(res, event, err);
  }
  // Materials orders share this webhook: materials_* references fund the
  // separate materials escrow, never the job escrow.
  const Materials = require('../services/materials');
  try {
    const materialsResult = await Materials.handleWebhookEvent(event);
    if (materialsResult.handled) return webhookResult(res, materialsResult);
  } catch (err) {
    return webhookFailure(res, event, err);
  }
  // Wallet deposits share this webhook: wallet_deposit_* references
  // credit the wallet exactly once, never a job escrow.
  try {
    const { WalletService } = require('../services/wallet');
    const depositResult = await WalletService.handleDepositWebhookEvent(event);
    if (depositResult.handled) return webhookResult(res, depositResult);
  } catch (err) {
    return webhookFailure(res, event, err);
  }
  try {
    const Batch11 = require('../services/batch11');
    const topupResult = await Batch11.handleTopupWebhookEvent(event);
    if (topupResult.handled) return webhookResult(res, topupResult);
  } catch (err) {
    return webhookFailure(res, event, err);
  }
  if (event?.event === 'charge.success' && event.data?.reference) {
    try {
      await EscrowService.markPaymentPaid(event.data.reference, event.data);
    } catch (err) {
      return webhookFailure(res, event, err);
    }
  }
  return res.status(200).json({ received: true, processed: true });
}));

module.exports = router;
