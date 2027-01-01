const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { WalletService } = require('../services/wallet');
const { EscrowService } = require('../services/escrow');
const { ApiError, asyncHandler } = require('../utils/errors');
const { paymentLimiter, resolveLimiter, otpLimiter } = require('../middleware/security');
const fb = require('../config/firebase');

/** Own wallet: derived balance (available/reserved), lots, expiry. */
router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const wallet = await WalletService.getWallet(req.user.uid);
  return res.json({ success: true, data: wallet });
}));

/** Own wallet ledger history, newest first. */
router.get('/me/history', requireAuth, asyncHandler(async (req, res) => {
  const history = await WalletService.getHistory(req.user.uid, req.query);
  return res.json({ success: true, data: history });
}));

/**
 * Checkout preview: validate a promo code and/or wallet amount against a
 * payable job and return the exact breakdown. Claims nothing, the promo
 * hold and wallet reservation happen at payment initialization.
 * Body: { job_id|match_id, promo_code?, wallet_amount_kobo?, use_wallet? }
 */
router.post('/checkout-preview', requireAuth, asyncHandler(async (req, res) => {
  const matchId = req.body.match_id || req.body.matchId;
  const jobId = req.body.job_id || req.body.jobId;
  if (!matchId && !jobId) throw new ApiError(400, 'job_id or match_id is required');
  const preview = await EscrowService.previewCheckout({
    matchId,
    jobId,
    clientUid: req.user.uid,
    promoCode: req.body.promo_code || req.body.promoCode || null,
    walletAmountKobo: req.body.wallet_amount_kobo ?? req.body.walletAmountKobo ?? null,
    useWallet: Boolean(req.body.use_wallet ?? req.body.useWallet),
  });
  return res.json({ success: true, data: preview });
}));


/** Register verified withdrawal bank account (Paystack resolved). */
router.post('/me/bank-account/otp', requireAuth, otpLimiter, asyncHandler(async (req, res) => {
  const { requestBankChangeOtp } = require('../services/bankStepUp');
  const data = await requestBankChangeOtp(req.user);
  return res.json({ success: true, message: 'Code sent to your phone', data });
}));

router.post('/me/bank-account', requireAuth, resolveLimiter, asyncHandler(async (req, res) => {
  const bank = await WalletService.registerBank(
    req.user.uid, req.body.bank_details || req.body, req.user,
  );
  return res.json({ success: true, message: 'Bank account verified', data: { bank } });
}));

/**
 * Request withdrawal of withdrawable credit (refund/referral/guarantee).
 * Promo/admin credit is spend-only. Admin finance approves; test mode
 * approval sends no real transfer. Body: { amount_kobo, idempotency_key? }
 */
router.post('/me/withdrawals', requireAuth, paymentLimiter, asyncHandler(async (req, res) => {
  let amountKobo = req.body.amount_kobo ?? req.body.amountKobo;
  if (amountKobo === undefined || amountKobo === null) {
    const naira = Number(req.body.amount_naira ?? req.body.amountNaira);
    if (!Number.isFinite(naira) || naira <= 0) throw new ApiError(400, 'amount_kobo must be positive');
    amountKobo = Math.round(naira * 100);
  }
  const withdrawal = await WalletService.requestWithdrawal(req.user.uid, {
    amountKobo: Number(amountKobo),
    idempotencyKey: req.body.idempotency_key || req.body.idempotencyKey || null,
  });
  return res.status(201).json({ success: true, message: 'Withdrawal requested', data: { withdrawal } });
}));

router.get('/me/withdrawals', requireAuth, asyncHandler(async (req, res) => {
  const withdrawals = await WalletService.listWithdrawals(req.user.uid);
  return res.json({ success: true, count: withdrawals.length, data: { withdrawals } });
}));

/* Batch 10: own transaction / withdrawal detail. */
router.get('/me/transactions/:id', requireAuth, asyncHandler(async (req, res) => {
  const Batch10 = require('../services/batch10');
  return res.json({ success: true, data: { transaction: await Batch10.walletTransaction(req.user.uid, req.params.id) } });
}));
router.get('/me/withdrawals/:id', requireAuth, asyncHandler(async (req, res) => {
  const Batch10 = require('../services/batch10');
  return res.json({ success: true, data: { withdrawal: await Batch10.withdrawalDetail(req.user.uid, req.params.id) } });
}));

/**
 * Fund wallet deposit: Paystack checkout, credited by webhook/verify
 * exactly once. Body: { amount_kobo | amount_naira, idempotency_key? }
 * Minimum NGN 100, no Artiva fee added.
 */
router.post('/me/deposits', requireAuth, paymentLimiter, asyncHandler(async (req, res) => {
  let amountKobo = req.body.amount_kobo ?? req.body.amountKobo;
  if (amountKobo === undefined || amountKobo === null) {
    const naira = Number(req.body.amount_naira ?? req.body.amountNaira);
    if (!Number.isFinite(naira) || naira <= 0) throw new ApiError(400, 'amount_kobo must be positive');
    amountKobo = Math.round(naira * 100);
  }
  let email = String(req.body.email || req.body.receipt_email || '').trim().toLowerCase() || req.user.email;
  const userRef = fb.db.collection('users').doc(req.user.uid);
  if (!email) {
    const userSnap = await userRef.get();
    email = userSnap.exists ? (userSnap.data().receiptEmail || userSnap.data().email) : null;
  }
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    await userRef.set({ receiptEmail: email }, { merge: true });
  }
  const deposit = await WalletService.initializeDeposit(req.user.uid, {
    amountKobo: Number(amountKobo),
    email,
    idempotencyKey: req.body.idempotency_key || req.body.idempotencyKey || null,
  });
  return res.status(201).json({ success: true, message: 'Wallet deposit initialized', data: { deposit } });
}));

router.get('/me/deposits/:reference/verify', requireAuth, asyncHandler(async (req, res) => {
  const result = await WalletService.verifyDeposit(req.user.uid, req.params.reference);
  return res.json({ success: true, data: result });
}));

module.exports = router;
