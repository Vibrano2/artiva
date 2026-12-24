import { fetchWithAuth, encodePath } from './apiConfig';

/**
 * Safety toolkit. Honest scope: SOS alerts the Artiva admin team and the
 * user's own emergency contacts (WhatsApp when configured). Artiva is not
 * connected to police or emergency services — 112 is static info only.
 */
export const SafetyService = {
  async getSafetyCentre() {
    const response = await fetchWithAuth('/api/safety/centre');
    return response.data || null;
  },

  async addEmergencyContact(payload) {
    const response = await fetchWithAuth('/api/safety/emergency-contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return response.data?.contact || null;
  },

  async updateEmergencyContact(id, payload) {
    const response = await fetchWithAuth(`/api/safety/emergency-contacts/${encodePath(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return response.data?.contact || null;
  },

  async deleteEmergencyContact(id) {
    const response = await fetchWithAuth(`/api/safety/emergency-contacts/${encodePath(id)}`, {
      method: 'DELETE',
    });
    return response.data || null;
  },

  async getJobSafety(jobId) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}`);
    return response.data || null;
  },

  async createShareLink(jobId, expiresInHours = 24) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}/share-link`, {
      method: 'POST',
      body: JSON.stringify({ expires_in_hours: expiresInHours }),
    });
    return response.data || null;
  },

  async revokeShareLink(jobId, linkId) {
    const response = await fetchWithAuth(
      `/api/safety/jobs/${encodePath(jobId)}/share-link/${encodePath(linkId)}`,
      { method: 'DELETE' },
    );
    return response.data || null;
  },

  /** Public shared job status — no login, signed expiring link token. */
  async getSharedJobStatus(token) {
    const response = await fetchWithAuth(`/api/safety/shared/${encodePath(token)}`);
    return response.data || null;
  },

  async rotateArrivalCode(jobId) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}/arrival-code/rotate`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || null;
  },

  async confirmArrivalCode(jobId, code) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}/arrival-code/confirm`, {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async triggerSos(jobId, payload = {}) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}/sos`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async cancelSos(incidentId, reason) {
    const response = await fetchWithAuth(`/api/safety/incidents/${encodePath(incidentId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async reportUser(payload) {
    const response = await fetchWithAuth('/api/safety/report', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async blockUser(userId, evidence = {}) {
    const response = await fetchWithAuth('/api/safety/block', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, ...evidence }),
    });
    return response.data || null;
  },

  async unblockUser(userId) {
    const response = await fetchWithAuth(`/api/safety/block/${encodePath(userId)}`, {
      method: 'DELETE',
    });
    return response.data || null;
  },

  async setLocationSharing(jobId, sharing) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}/location/sharing`, {
      method: 'POST',
      body: JSON.stringify({ sharing }),
    });
    return response.data || null;
  },

  async pingLocation(jobId, location) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}/location/ping`, {
      method: 'POST',
      body: JSON.stringify({ location }),
    });
    return response.data || null;
  },

  async getJobLocation(jobId) {
    const response = await fetchWithAuth(`/api/safety/jobs/${encodePath(jobId)}/location`);
    return response.data || null;
  },

  /* Admin safety queue */
  async getAdminSafety() {
    const response = await fetchWithAuth('/api/admin/safety');
    return response.data || null;
  },

  async adminAcknowledgeIncident(id) {
    const response = await fetchWithAuth(`/api/admin/safety/incidents/${encodePath(id)}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminResolveIncident(id, notes) {
    const response = await fetchWithAuth(`/api/admin/safety/incidents/${encodePath(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminAcknowledgeReport(id) {
    const response = await fetchWithAuth(`/api/admin/safety/reports/${encodePath(id)}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminResolveReport(id, notes) {
    const response = await fetchWithAuth(`/api/admin/safety/reports/${encodePath(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminSuspendUser(uid, reason) {
    const response = await fetchWithAuth(`/api/admin/safety/users/${encodePath(uid)}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminUnsuspendUser(uid) {
    const response = await fetchWithAuth(`/api/admin/safety/users/${encodePath(uid)}/unsuspend`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },
};
