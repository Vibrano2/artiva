const express = require('express');
const router = express.Router();
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { EscrowService } = require('../services/escrow');
const { PaystackService } = require('../services/paystack');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/**
 * PRD Section 7.3 & 9.4: Initialize Single Consolidated Checkout
 */
router.post('/initialize', requireAuth, asyncHandler(async (req, res) => {
  const { jobId, email } = req.body;
  if (!jobId) throw new ApiError(400, 'jobId is required');

  const receiptEmail = email || req.user.email || 'customer@myartiva.app';
  const result = await EscrowService.initializeEscrow({
    jobId,
    clientUid: req.user.uid,
    email: receiptEmail
  });

  return res.json({
    success: true,
    message: 'Payment initialized successfully',
    data: result
  });
}));

/**
 * PRD Section 9.4: Verify Payment
 */
router.get('/verify/:reference', requireAuth, asyncHandler(async (req, res) => {
  const { reference } = req.params;
  const paystackData = await PaystackService.verifyTransaction(reference);

  let paymentResult = null;
  if (paystackData.status === 'success') {
    paymentResult = await EscrowService.markPaymentPaid(reference, paystackData);
  }

  return res.json({
    success: true,
    message: 'Transaction verified',
    data: {
      status: paystackData.status,
      reference: paystackData.reference,
      amount: paystackData.amount / 100,
      currency: paystackData.currency,
      escrowStatus: paymentResult?.escrowStatus || 'pending'
    }
  });
}));

/**
 * Release Escrow Payout (Client only)
 */
router.post('/release', requireAuth, asyncHandler(async (req, res) => {
  const { jobId } = req.body;
  if (!jobId) throw new ApiError(400, 'jobId is required');

  const result = await EscrowService.releaseEscrowPayout(jobId, req.user.uid);
  return res.json(result);
}));

/**
 * PRD Section 9.4: Refund Payment (Platform / Admin only)
 */
router.post('/refund', requireAdmin, asyncHandler(async (req, res) => {
  const { jobId, reason = 'admin_discretion' } = req.body;
  if (!jobId) throw new ApiError(400, 'jobId is required');

  const result = await EscrowService.refundPayment(jobId, reason);
  return res.json(result);
}));

/**
 * PRD Section 7.3 & 9.4: Paystack Webhook Handler
 * Verified via HMAC-SHA512 header 'x-paystack-signature'
 */
router.post('/webhook', asyncHandler(async (req, res) => {
  const signature = req.headers['x-paystack-signature'];
  const rawBody = req.rawBody ? req.rawBody.toString() : JSON.stringify(req.body);

  const isValid = PaystackService.verifyWebhookSignature(rawBody, signature);
  if (!isValid && process.env.NODE_ENV === 'production') {
    Logger.warn('Invalid Paystack webhook signature rejected');
    return res.status(401).send('Invalid signature');
  }

  const event = req.body;
  Logger.info(`Paystack webhook received: ${event?.event}`);

  if (event?.event === 'charge.success') {
    const reference = event.data?.reference;
    if (reference) {
      try {
        await EscrowService.markPaymentPaid(reference, event.data);
      } catch (err) {
        Logger.error(`Error processing webhook charge.success for ref ${reference}:`, err);
      }
    }
  }

  return res.status(200).send('Webhook processed');
}));

module.exports = router;
