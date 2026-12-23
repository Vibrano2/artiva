import { encodePath, fetchWithAuth } from './apiConfig';
import { apiFileUrl } from './normalizers';

export const DISPUTE_CATEGORIES = [
  ['work_not_done', 'Work not done'],
  ['work_quality', 'Poor work quality'],
  ['artisan_no_show', 'Artisan did not show up'],
  ['client_unresponsive', 'Client unresponsive'],
  ['price_disagreement', 'Price disagreement'],
  ['materials_disagreement', 'Materials disagreement'],
  ['safety_concern', 'Safety concern'],
  ['other', 'Other'],
];

function normalizeDispute(d) {
  if (!d) return null;
  return {
    ...d,
    evidence: (d.evidence || []).map((e) => ({ ...e, url: apiFileUrl(e.url) })),
  };
}

export const DisputeService = {
  async uploadEvidence(jobId, file) {
    if (!(file instanceof File)) throw new Error('Select a photo to upload.');
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetchWithAuth(`/api/disputes/evidence/${encodePath(jobId)}`, {
      method: 'POST',
      body: formData,
    });
    return response.data?.path;
  },

  async openDispute(jobId, { reasonCategory, description, evidencePaths = [] }) {
    const response = await fetchWithAuth('/api/disputes', {
      method: 'POST',
      body: JSON.stringify({
        job_id: jobId,
        reason_category: reasonCategory,
        description: String(description || '').trim(),
        evidence_paths: evidencePaths,
      }),
    });
    return normalizeDispute(response.data?.dispute);
  },

  async getDisputesForJob(jobId) {
    const response = await fetchWithAuth(`/api/disputes/job/${encodePath(jobId)}`);
    return (response.data?.disputes || []).map(normalizeDispute);
  },

  async getMyDisputes() {
    const response = await fetchWithAuth('/api/disputes');
    return (response.data?.disputes || []).map(normalizeDispute);
  },

  async respondToDispute(id, { message, evidencePaths = [] }) {
    const response = await fetchWithAuth(`/api/disputes/${encodePath(id)}/respond`, {
      method: 'POST',
      body: JSON.stringify({ message: String(message || '').trim(), evidence_paths: evidencePaths }),
    });
    return normalizeDispute(response.data?.dispute);
  },

  async withdrawDispute(id) {
    const response = await fetchWithAuth(`/api/disputes/${encodePath(id)}/withdraw`, { method: 'POST' });
    return normalizeDispute(response.data?.dispute);
  },

  async getAdminDisputeQueue() {
    const response = await fetchWithAuth('/api/disputes/admin/queue');
    return (response.data?.queue || []).map(normalizeDispute);
  },

  async reviewDispute(id) {
    const response = await fetchWithAuth(`/api/disputes/${encodePath(id)}/review`, { method: 'POST' });
    return normalizeDispute(response.data?.dispute);
  },

  async rejectDispute(id, reason) {
    const response = await fetchWithAuth(`/api/disputes/${encodePath(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason: String(reason || '').trim() }),
    });
    return normalizeDispute(response.data?.dispute);
  },

  /** outcome: release | refund | split (split needs artisanAmount or artisanPercent). */
  async decideDispute(id, { outcome, reason, artisanAmount, artisanPercent }) {
    const body = { outcome, reason: String(reason || '').trim() };
    if (artisanAmount !== undefined && artisanAmount !== null && artisanAmount !== '') {
      body.artisan_amount = Number(artisanAmount);
    }
    if (artisanPercent !== undefined && artisanPercent !== null && artisanPercent !== '') {
      body.artisan_percent = Number(artisanPercent);
    }
    const response = await fetchWithAuth(`/api/disputes/${encodePath(id)}/decide`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return normalizeDispute(response.data?.dispute);
  },
};
