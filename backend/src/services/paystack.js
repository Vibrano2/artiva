const axios = require('axios');
const crypto = require('crypto');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

function getSecretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) {
    Logger.warn('PAYSTACK_SECRET_KEY is not configured');
  }
  return key;
}

function paystackClient() {
  const secret = getSecretKey();
  return axios.create({
    baseURL: PAYSTACK_BASE_URL,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json'
    },
    timeout: 15000
  });
}

const PaystackService = {
  /**
   * PRD Section 7.3 & 9.4: Initialize Consolidated Escrow Payment
   * Single Paystack transaction for Job Value + ₦500 match fee
   */
  async initializePayment({ email, amountInKobo, reference, metadata, callbackUrl }) {
    try {
      const client = paystackClient();
      const payload = {
        email,
        amount: Math.round(amountInKobo),
        reference,
        metadata: metadata || {},
        callback_url: callbackUrl || undefined
      };

      const response = await client.post('/transaction/initialize', payload);
      if (!response.data.status) {
        throw new ApiError(400, response.data.message || 'Paystack initialization failed');
      }

      return response.data.data;
    } catch (err) {
      Logger.error('Paystack initializePayment error:', err.response?.data || err.message);
      throw new ApiError(
        err.response?.status || 500,
        err.response?.data?.message || err.message || 'Failed to initialize Paystack transaction'
      );
    }
  },

  /**
   * Verify transaction with Paystack
   */
  async verifyTransaction(reference) {
    try {
      const client = paystackClient();
      const response = await client.get(`/transaction/verify/${encodeURIComponent(reference)}`);
      if (!response.data.status) {
        throw new ApiError(400, response.data.message || 'Paystack verification failed');
      }
      return response.data.data;
    } catch (err) {
      Logger.error('Paystack verifyTransaction error:', err.response?.data || err.message);
      throw new ApiError(
        err.response?.status || 500,
        err.response?.data?.message || err.message || 'Failed to verify Paystack transaction'
      );
    }
  },

  /**
   * Register Bank Account as Paystack Transfer Recipient
   */
  async createTransferRecipient({ type = 'nuban', name, accountNumber, bankCode }) {
    try {
      const client = paystackClient();
      const response = await client.post('/transferrecipient', {
        type,
        name,
        account_number: accountNumber,
        bank_code: bankCode,
        currency: 'NGN'
      });
      if (!response.data.status) {
        throw new ApiError(400, response.data.message || 'Failed to register recipient');
      }
      return response.data.data;
    } catch (err) {
      Logger.error('Paystack createTransferRecipient error:', err.response?.data || err.message);
      throw new ApiError(
        err.response?.status || 500,
        err.response?.data?.message || err.message || 'Failed to create Paystack transfer recipient'
      );
    }
  },

  /**
   * Initiate direct payout to recipient (Artisan labor payout or Supplier proforma)
   */
  async initiateTransfer({ source = 'balance', amountInKobo, recipientCode, reason }) {
    try {
      const client = paystackClient();
      const response = await client.post('/transfer', {
        source,
        amount: Math.round(amountInKobo),
        recipient: recipientCode,
        reason: reason || 'Artiva Escrow Payout'
      });
      if (!response.data.status) {
        throw new ApiError(400, response.data.message || 'Payout transfer failed');
      }
      return response.data.data;
    } catch (err) {
      Logger.error('Paystack initiateTransfer error:', err.response?.data || err.message);
      throw new ApiError(
        err.response?.status || 500,
        err.response?.data?.message || err.message || 'Failed to initiate payout transfer'
      );
    }
  },

  /**
   * Issue refund (for 4-hour non-response or cancelled jobs)
   */
  async refundTransaction({ reference, amountInKobo, merchantNote }) {
    try {
      const client = paystackClient();
      const payload = {
        transaction: reference,
        merchant_note: merchantNote || 'Artiva Escrow Refund'
      };
      if (amountInKobo) {
        payload.amount = Math.round(amountInKobo);
      }

      const response = await client.post('/refund', payload);
      return response.data;
    } catch (err) {
      Logger.error('Paystack refundTransaction error:', err.response?.data || err.message);
      throw new ApiError(
        err.response?.status || 500,
        err.response?.data?.message || err.message || 'Failed to process refund'
      );
    }
  },

  /**
   * Verify HMAC-SHA512 Webhook Signature
   */
  verifyWebhookSignature(rawBody, signatureHeader) {
    const secret = getSecretKey();
    if (!secret || !signatureHeader) return false;
    const hash = crypto
      .createHmac('sha512', secret)
      .update(rawBody)
      .digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(signatureHeader));
    } catch (e) {
      return false;
    }
  }
};

module.exports = { PaystackService };
