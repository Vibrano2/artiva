import { encodePath, fetchWithAuth } from './apiConfig';

function assertPaystackCheckoutUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.paystack.com') {
    throw new Error('The payment provider returned an invalid checkout URL.');
  }
  return url.toString();
}

export const PaymentService = {
  async initializePayment(matchId, email, { promoCode, walletAmountKobo, useWallet } = {}) {
    if (!matchId) throw new Error('Select a valid artisan match before payment.');
    const response = await fetchWithAuth('/api/payments/initialize', {
      method: 'POST',
      body: JSON.stringify({
        match_id: matchId,
        ...(email ? { email } : {}),
        ...(promoCode ? { promo_code: promoCode } : {}),
        ...(walletAmountKobo !== undefined && walletAmountKobo !== null
          ? { wallet_amount_kobo: walletAmountKobo } : {}),
        ...(useWallet ? { use_wallet: true } : {}),
      }),
    });
    // Zero-cash checkout: wallet/promo covered everything, escrow is already
    // HELD and there is no Paystack URL to open.
    if (response.funded) {
      return {
        success: true,
        message: response.message || 'Payment funded and held in escrow',
        data: {
          funded: true,
          authorization_url: null,
          access_code: null,
          reference: response.reference,
          transaction_id: response.transaction_id,
          escrow_status: response.escrow_status,
          breakdown: response.breakdown,
        },
      };
    }
    return {
      success: true,
      message: response.message || 'Payment initialized successfully',
      data: {
        funded: false,
        authorization_url: assertPaystackCheckoutUrl(response.authorization_url),
        access_code: response.access_code,
        reference: response.reference,
        transaction_id: response.transaction_id,
        breakdown: response.breakdown,
      },
    };
  },

  async verifyPayment(reference) {
    const response = await fetchWithAuth(`/api/payments/verify/${encodePath(reference)}`);
    return { success: true, message: response.message, data: response.data || response };
  },
};
