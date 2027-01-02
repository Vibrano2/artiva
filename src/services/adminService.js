import { ApiError, encodePath, fetchRawWithAuth, fetchWithAuth } from './apiConfig';
import { normalizeArtisan, normalizeProforma } from './normalizers';

function rangeParams({ from, to } = {}) {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return params;
}

function filenameFromContentDisposition(header) {
  if (!header) return null;
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // Fall through to the plain filename below.
    }
  }
  const match = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return match ? match[1].trim() : null;
}

export const AdminService = {
  request(endpoint, options = {}) {
    const path = endpoint.startsWith('/api/') ? endpoint : `/api${endpoint}`;
    return fetchWithAuth(path, options);
  },

  async getAdminStats() {
    const response = await fetchWithAuth('/api/admin/analytics');
    const value = response.data || response;
    // Prefer the analytics dashboard shape (current/kpis); fall back to the
    // legacy users/jobs/revenue shape if an older backend answers.
    const jobsByStatus = value.current?.jobs_by_status;
    return {
      success: true,
      data: {
        total_artisans: Number(value.current?.users?.artisans ?? value.users?.artisans ?? 0),
        active_jobs: jobsByStatus
          ? Number(jobsByStatus.open || 0)
            + Number(jobsByStatus.matched || 0)
            + Number(jobsByStatus.in_progress || 0)
          : Number(value.jobs?.open || 0)
            + Number(value.jobs?.matched || 0)
            + Number(value.jobs?.in_progress || 0),
        completed_jobs: Number(jobsByStatus?.completed ?? value.jobs?.completed ?? 0),
        total_escrow_held: Number(
          value.kpis?.escrow_held_current?.naira ?? value.revenue?.total_held ?? 0
        ),
        revenue: Number(
          value.kpis?.platform_revenue?.naira
            ?? (Number(value.revenue?.total_commission || 0) + Number(value.total_match_fees || 0))
        ),
      },
    };
  },

  /** Full analytics payload for a Lagos-date range (YYYY-MM-DD, inclusive). */
  async getAnalytics({ from, to } = {}) {
    const params = rangeParams({ from, to });
    const query = params.toString();
    const response = await fetchWithAuth(`/api/admin/analytics${query ? `?${query}` : ''}`);
    return response.data || response;
  },

  /** Actionable ops queues (stuck escrows, failed executions, etc.). */
  async getOps() {
    const response = await fetchWithAuth('/api/admin/ops');
    return response.data || response;
  },

  /**
   * Retry one queued operation. `retry` is the object the ops payload
   * handed us, e.g. { type: 'release', job_id }, sent as-is.
   */
  async retryOps(retry) {
    const response = await fetchWithAuth('/api/admin/ops/retry', {
      method: 'POST',
      body: JSON.stringify(retry),
    });
    return response.data !== undefined ? response.data : response;
  },

  /**
   * Download an analytics CSV export ('jobs' | 'payments' | 'payouts').
   * Returns { blob, truncated, rowCount, filename } for the caller to save.
   */
  async downloadAnalyticsCsv(type, { from, to } = {}) {
    const params = rangeParams({ from, to });
    params.set('type', type);
    const response = await fetchRawWithAuth(`/api/admin/analytics/export.csv?${params.toString()}`);
    if (!response.ok) {
      let body = null;
      try {
        body = await response.json();
      } catch {
        // Non-JSON error body; the status alone will have to do.
      }
      throw new ApiError(
        body?.error || body?.message || `Export failed (${response.status})`,
        response.status,
        body?.code
      );
    }
    const blob = await response.blob();
    const rowCountHeader = response.headers.get('x-export-row-count');
    return {
      blob,
      truncated: response.headers.get('x-export-truncated') === 'true',
      rowCount: rowCountHeader === null ? null : Number(rowCountHeader),
      filename: filenameFromContentDisposition(response.headers.get('content-disposition'))
        || `artiva-${type}${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`,
    };
  },

  async getArtisanVerificationQueue() {
    const response = await fetchWithAuth('/api/admin/verification-queue?limit=100');
    const artisans = response.data?.artisans || response.artisans || [];
    return Array.isArray(artisans)
      ? artisans.map((artisan) => normalizeArtisan({
          ...artisan,
          nin: artisan.verification?.nin || '',
          id_document_url: artisan.verification?.id_document_url || '',
          registration_method: artisan.verification?.registration_method || artisan.registration_method || 'standard',
          phone: artisan.phone || '',
          bank_verified: artisan.verification?.bank_verified === true,
        }))
      : [];
  },

  getAdminQueue() {
    return this.getArtisanVerificationQueue();
  },

  async verifyArtisan(uid, verified = true, reason = '', attestation = null) {
    const path = verified
      ? `/api/admin/verify/${encodePath(uid)}`
      : `/api/admin/reject/${encodePath(uid)}`;
    const response = await fetchWithAuth(path, {
      method: 'POST',
      body: JSON.stringify(verified ? { ...(attestation ? { attestation } : {}) } : { reason: String(reason || '').trim() }),
    });
    return response.data || response;
  },

  rejectArtisan(uid, reason) {
    return this.verifyArtisan(uid, false, reason);
  },

  async getAdminProformaQueue() {
    const response = await fetchWithAuth('/api/admin/proforma-queue');
    const queue = response.data?.queue || response.queue || [];
    return Array.isArray(queue) ? queue.map(normalizeProforma) : [];
  },

  async approveProforma(id, details = {}) {
    const response = await fetchWithAuth(`/api/admin/proforma/${encodePath(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        supplier_recipient_code: String(details.supplier_recipient_code || '').trim(),
        ...(details.notes ? { notes: String(details.notes).trim() } : {}),
      }),
    });
    return { success: true, message: response.message, data: response.data || response };
  },

  async rejectProforma(id, reason) {
    const response = await fetchWithAuth(`/api/admin/proforma/${encodePath(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason: String(reason || '').trim() }),
    });
    return { success: true, message: response.message, data: response.data || response };
  },

  async getAdminFlags() {
    const response = await fetchWithAuth('/api/admin/flags');
    const flags = Array.isArray(response.data) ? response.data : (response.data?.artisans || []);
    return flags.map(normalizeArtisan);
  },

  async addArtisan() {
    throw new Error('Artisans must create and verify their own authenticated accounts.');
  },

  async listAdmins() {
    const response = await fetchWithAuth('/api/admin/admins');
    return response.data || { admins: [], invites: [] };
  },

  async assignAdminRoles({ uid, email, roles }) {
    const response = await fetchWithAuth('/api/admin/admins', {
      method: 'POST', body: JSON.stringify({ uid, email, roles }),
    });
    return response.data;
  },

  async revokeAdmin(uid) {
    const response = await fetchWithAuth(`/api/admin/admins/${encodePath(uid)}`, { method: 'DELETE' });
    return response.data;
  },

  /** Security detection status + recent alerts (super admin only). */
  async getSecurityDetection() {
    const response = await fetchWithAuth('/api/admin/security/detection');
    return response.data;
  },

  /**
   * Unlock a locked-out account (super admin only, fresh MFA
   * step-up enforced server-side; the MFA gate prompts when needed).
   * The identifier is hashed server-side and never stored plain.
   */
  async unlockAccount(kind, identifier) {
    const response = await fetchWithAuth('/api/admin/security/unlock', {
      method: 'POST', body: JSON.stringify({ kind, identifier }),
    });
    return response.data;
  },

  async resolveDispute(id, decision) {
    const { DisputeService } = await import('./disputeService');
    return DisputeService.decideDispute(id, decision);
  },
};
