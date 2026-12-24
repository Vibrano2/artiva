import { fetchWithAuth, encodePath } from './apiConfig';

/**
 * Trust tiers + badges. Own view recomputes fresh on the server; admin
 * endpoints cover distribution, near-promotion/demotion lists,
 * background-check attestation and tier overrides (reason + expiry).
 */
export const TrustService = {
  async getMyTrust() {
    const response = await fetchWithAuth('/api/artisans/me/trust');
    return response.data?.trust || null;
  },

  async getAdminTrust({ tier, search, limit } = {}) {
    const params = new URLSearchParams();
    if (tier && tier !== 'All') params.set('tier', tier);
    if (search) params.set('search', search);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    const response = await fetchWithAuth(`/api/admin/trust${qs ? `?${qs}` : ''}`);
    return response.data || null;
  },

  async getAdminTrustDetail(uid) {
    const response = await fetchWithAuth(`/api/admin/trust/${encodePath(uid)}`);
    return response.data || null;
  },

  async recomputeTrust(uid) {
    const response = await fetchWithAuth(`/api/admin/trust/${encodePath(uid)}/recompute`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, trust: response.data?.trust || null };
  },

  async grantBackgroundCheck(uid, payload) {
    const response = await fetchWithAuth(`/api/admin/trust/${encodePath(uid)}/background-check`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async revokeBackgroundCheck(uid, reason) {
    const response = await fetchWithAuth(`/api/admin/trust/${encodePath(uid)}/background-check/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async setTierOverride(uid, payload) {
    const response = await fetchWithAuth(`/api/admin/trust/${encodePath(uid)}/tier-override`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async clearTierOverride(uid, reason) {
    const response = await fetchWithAuth(`/api/admin/trust/${encodePath(uid)}/tier-override`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
    });
    return { message: response.message, ...(response.data || {}) };
  },
};
