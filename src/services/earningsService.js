import { encodePath, fetchWithAuth } from './apiConfig';

/** Format a { kobo, naira } money object (or plain naira number) as ₦. */
export function formatNaira(money) {
  const naira = money && typeof money === 'object' ? Number(money.naira) : Number(money);
  if (!Number.isFinite(naira)) return '₦—';
  return `₦${naira.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(naira) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export const EarningsService = {
  async getMyEarnings() {
    const response = await fetchWithAuth('/api/artisans/me/earnings');
    return response.data?.earnings || null;
  },

  async getMyPayouts({ page = 1, limit = 20, type = 'all' } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit), type });
    const response = await fetchWithAuth(`/api/artisans/me/payouts?${params.toString()}`);
    return response.data || { rows: [], pagination: { page, limit, total: 0, total_pages: 1 } };
  },

  async getMyPayments({ page = 1, limit = 20 } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    const response = await fetchWithAuth(`/api/clients/me/payments?${params.toString()}`);
    return response.data || { rows: [], pagination: { page, limit, total: 0, total_pages: 1 } };
  },

  async getPaymentReceipt(jobId) {
    const response = await fetchWithAuth(`/api/clients/me/payments/${encodePath(jobId)}/receipt`);
    return response.data?.receipt || null;
  },
};
