import { encodePath, fetchWithAuth } from './apiConfig';

/**
 * Wallet credits + promo codes. All amounts are integer kobo from the
 * server; the server breakdown is authoritative at checkout.
 */
export const WalletService = {
  async getMyWallet() {
    const response = await fetchWithAuth('/api/wallet/me');
    return response.data || null;
  },

  async getWalletHistory({ page = 1, limit = 20 } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    const response = await fetchWithAuth(`/api/wallet/me/history?${params.toString()}`);
    return response.data || { rows: [], pagination: { page, limit, total: 0, total_pages: 1 } };
  },

  /** Validate promo/wallet against a payable job; claims nothing. */
  async checkoutPreview({ jobId, matchId, promoCode, walletAmountKobo, useWallet } = {}) {
    const response = await fetchWithAuth('/api/wallet/checkout-preview', {
      method: 'POST',
      body: JSON.stringify({
        ...(jobId ? { job_id: jobId } : {}),
        ...(matchId ? { match_id: matchId } : {}),
        ...(promoCode ? { promo_code: promoCode } : {}),
        ...(walletAmountKobo !== undefined && walletAmountKobo !== null
          ? { wallet_amount_kobo: walletAmountKobo } : {}),
        ...(useWallet ? { use_wallet: true } : {}),
      }),
    });
    return response.data || null;
  },

  async validatePromo({ jobId, matchId, promoCode, walletAmountKobo, useWallet } = {}) {
    const response = await fetchWithAuth('/api/promos/validate', {
      method: 'POST',
      body: JSON.stringify({
        ...(jobId ? { job_id: jobId } : {}),
        ...(matchId ? { match_id: matchId } : {}),
        promo_code: promoCode,
        ...(walletAmountKobo !== undefined && walletAmountKobo !== null
          ? { wallet_amount_kobo: walletAmountKobo } : {}),
        ...(useWallet ? { use_wallet: true } : {}),
      }),
    });
    return response.data || null;
  },

  async registerWalletBank({ accountNumber, bankCode, otpCode } = {}) {
    const response = await fetchWithAuth('/api/wallet/me/bank-account', {
      method: 'POST',
      body: JSON.stringify({
        account_number: accountNumber, bank_code: bankCode,
        ...(otpCode ? { otp_code: otpCode } : {}),
      }),
    });
    return response.data?.bank || null;
  },

  async requestWalletBankOtp() {
    const response = await fetchWithAuth('/api/wallet/me/bank-account/otp', { method: 'POST' });
    return response.data || null;
  },

  async initializeWalletDeposit({ amountKobo, idempotencyKey, email } = {}) {
    const response = await fetchWithAuth('/api/wallet/me/deposits', {
      method: 'POST',
      body: JSON.stringify({
        amount_kobo: amountKobo,
        ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
        ...(email ? { email } : {}),
      }),
    });
    return response.data?.deposit || null;
  },

  async verifyWalletDeposit(reference) {
    const response = await fetchWithAuth(`/api/wallet/me/deposits/${encodeURIComponent(reference)}/verify`);
    return response.data || null;
  },

  async requestWithdrawal({ amountKobo, idempotencyKey } = {}) {
    const response = await fetchWithAuth('/api/wallet/me/withdrawals', {
      method: 'POST',
      body: JSON.stringify({
        amount_kobo: amountKobo,
        ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      }),
    });
    return response.data?.withdrawal || null;
  },

  /* Admin */
  async getAdminWithdrawals(status) {
    const params = status ? `?status=${encodeURIComponent(status)}` : '';
    const response = await fetchWithAuth(`/api/admin/wallet/withdrawals${params}`);
    return response.data?.withdrawals || [];
  },

  async decideWithdrawal(id, approve, reason) {
    const response = await fetchWithAuth(
      `/api/admin/wallet/withdrawals/${encodePath(id)}/${approve ? 'approve' : 'reject'}`,
      { method: 'POST', body: JSON.stringify({ reason: reason || undefined }) },
    );
    return response.data?.withdrawal || null;
  },

  async getAdminPromos() {
    const response = await fetchWithAuth('/api/admin/promos');
    return response.data?.promos || [];
  },

  async createPromo(payload) {
    const response = await fetchWithAuth('/api/admin/promos', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return response.data?.promo || null;
  },

  async updatePromo(code, payload) {
    const response = await fetchWithAuth(`/api/admin/promos/${encodePath(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return response.data?.promo || null;
  },

  async grantWalletCredit({ uid, amountKobo, reason, expiryDays } = {}) {
    const response = await fetchWithAuth('/api/admin/wallet/grant', {
      method: 'POST',
      body: JSON.stringify({
        uid,
        amount_kobo: amountKobo,
        reason,
        ...(expiryDays ? { expiry_days: expiryDays } : {}),
      }),
    });
    return response.data || null;
  },
};

/** Format integer kobo as ₦. */
export function formatKobo(kobo) {
  const naira = Number(kobo || 0) / 100;
  return `₦${naira.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(naira) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
