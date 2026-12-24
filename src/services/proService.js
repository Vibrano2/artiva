import { fetchWithAuth, encodePath } from './apiConfig';

/**
 * Artiva Pro artisan subscriptions (docs/ARTIVA_PRO.md). The state
 * endpoint always answers — including when Pro is not configured yet —
 * so the UI shows honest "not yet available" copy instead of a price
 * that was never decided.
 */
export const ProService = {
  async getProState() {
    const response = await fetchWithAuth('/api/pro/state');
    return response.data || null;
  },

  async startProCheckout() {
    const response = await fetchWithAuth('/api/pro/checkout', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || {};
  },

  async verifyProCheckout(reference) {
    const response = await fetchWithAuth(`/api/pro/verify/${encodePath(reference)}`);
    return response.data || null;
  },

  async cancelPro() {
    const response = await fetchWithAuth('/api/pro/cancel', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || null;
  },

  async getProProfileAnalytics() {
    const response = await fetchWithAuth('/api/pro/profile-analytics');
    return response.data || null;
  },

  async getAdminProSubscriptions({ status = '', search = '' } = {}) {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (search) params.set('search', search);
    const response = await fetchWithAuth(`/api/admin/pro-subscriptions?${params.toString()}`);
    return response.data || { subscriptions: [], counts: {}, config: null };
  },

  async grantPro(uid, { reason, days } = {}) {
    const response = await fetchWithAuth(
      `/api/admin/pro-subscriptions/${encodePath(uid)}/grant`,
      { method: 'POST', body: JSON.stringify({ reason, days }) },
    );
    return response.data || null;
  },

  async revokePro(uid, { reason } = {}) {
    const response = await fetchWithAuth(
      `/api/admin/pro-subscriptions/${encodePath(uid)}/revoke`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
    return response.data || null;
  },
};
