import { encodePath, fetchWithAuth } from './apiConfig';

/**
 * Guarantee fund. Amounts are integer kobo from the server. The fund is
 * OFF unless the server says the levy is active — the public state is the
 * only source for coverage copy, never assume coverage locally.
 */
export const GuaranteeService = {
  async getGuaranteePublic() {
    const response = await fetchWithAuth('/api/guarantee/public');
    return response.data?.guarantee || null;
  },

  async getGuaranteeEligibility(jobId) {
    const response = await fetchWithAuth(`/api/guarantee/eligibility/${encodePath(jobId)}`);
    return response.data?.eligibility || null;
  },

  async uploadGuaranteeEvidence(jobId, file) {
    if (!(file instanceof File)) throw new Error('Select an evidence photo to upload.');
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetchWithAuth(`/api/guarantee/evidence/${encodePath(jobId)}`, {
      method: 'POST',
      body: formData,
    });
    return response.data?.path || null;
  },

  async createGuaranteeClaim(payload) {
    const response = await fetchWithAuth('/api/guarantee/claims', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, claim: response.data?.claim || null };
  },

  async getMyGuaranteeClaims() {
    const response = await fetchWithAuth('/api/guarantee/claims');
    return response.data?.claims || [];
  },

  async getJobGuaranteeClaims(jobId) {
    const response = await fetchWithAuth(`/api/guarantee/claims/job/${encodePath(jobId)}`);
    return response.data?.claims || [];
  },

  async respondGuaranteeClaim(claimId, payload) {
    const response = await fetchWithAuth(`/api/guarantee/claims/${encodePath(claimId)}/respond`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, claim: response.data?.claim || null };
  },

  async withdrawGuaranteeClaim(claimId) {
    const response = await fetchWithAuth(`/api/guarantee/claims/${encodePath(claimId)}/withdraw`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, claim: response.data?.claim || null };
  },

  /* Admin */
  async getAdminGuaranteeDashboard() {
    const response = await fetchWithAuth('/api/guarantee/admin/dashboard');
    return response.data?.dashboard || null;
  },

  async reviewGuaranteeClaim(claimId) {
    const response = await fetchWithAuth(`/api/guarantee/admin/claims/${encodePath(claimId)}/review`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data?.claim || null;
  },

  async decideGuaranteeClaim(claimId, payload) {
    const response = await fetchWithAuth(`/api/guarantee/admin/claims/${encodePath(claimId)}/decide`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return response.data?.claim || null;
  },

  async payoutGuaranteeClaim(claimId, payload) {
    const response = await fetchWithAuth(`/api/guarantee/admin/claims/${encodePath(claimId)}/payout`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return response.data?.claim || null;
  },

  async adjustGuaranteeFund(payload) {
    const response = await fetchWithAuth('/api/guarantee/admin/adjust', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return response.data || null;
  },
};
