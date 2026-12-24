import { encodePath, fetchRawWithAuth, fetchWithAuth } from './apiConfig';

/**
 * B2B property-manager accounts. Booking for a property goes through the
 * normal booking endpoints with org_id + property_id; over-limit bookings
 * return approval_required (202) and create no job until approved and
 * completed via completeApprovedBooking below.
 */
export const OrganizationService = {
  async getMyOrganizations() {
    const response = await fetchWithAuth('/api/organizations/mine');
    return response.data?.organisations || [];
  },

  async createOrganization(payload) {
    const response = await fetchWithAuth('/api/organizations', {
      method: 'POST', body: JSON.stringify(payload),
    });
    return { message: response.message, organisation: response.data?.organisation || null };
  },

  async getOrganization(orgId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}`);
    return response.data?.organisation || null;
  },

  async updateOrganization(orgId, payload) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}`, {
      method: 'PATCH', body: JSON.stringify(payload),
    });
    return { message: response.message, organisation: response.data?.organisation || null };
  },

  async getOrgTeam(orgId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/team`);
    return response.data || { members: [], invites: [] };
  },

  async inviteToOrganization(orgId, payload) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/invites`, {
      method: 'POST', body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async revokeOrgInvite(orgId, inviteId) {
    const response = await fetchWithAuth(
      `/api/organizations/${encodePath(orgId)}/invites/${encodePath(inviteId)}`,
      { method: 'DELETE' },
    );
    return response.data || null;
  },

  async getOrgInvitePreview(token) {
    const response = await fetchWithAuth(`/api/organizations/invites/${encodePath(token)}`);
    return response.data?.invite || null;
  },

  async acceptOrgInvite(token) {
    const response = await fetchWithAuth(`/api/organizations/invites/${encodePath(token)}/accept`, {
      method: 'POST', body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async updateOrgMember(orgId, uid, payload) {
    const response = await fetchWithAuth(
      `/api/organizations/${encodePath(orgId)}/members/${encodePath(uid)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
    return { message: response.message, member: response.data?.member || null };
  },

  async removeOrgMember(orgId, uid) {
    const response = await fetchWithAuth(
      `/api/organizations/${encodePath(orgId)}/members/${encodePath(uid)}`,
      { method: 'DELETE' },
    );
    return { message: response.message, ...(response.data || {}) };
  },

  async transferOrgOwnership(orgId, newOwnerUid) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/transfer-ownership`, {
      method: 'POST', body: JSON.stringify({ new_owner_uid: newOwnerUid }),
    });
    return { message: response.message, organisation: response.data?.organisation || null };
  },

  async getOrgAudit(orgId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/audit`);
    return response.data?.entries || [];
  },

  async getOrgProperties(orgId, includeArchived = false) {
    const qs = includeArchived ? '?include_archived=true' : '';
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/properties${qs}`);
    return response.data?.properties || [];
  },

  async createOrgProperty(orgId, payload) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/properties`, {
      method: 'POST', body: JSON.stringify(payload),
    });
    return { message: response.message, property: response.data?.property || null };
  },

  async updateOrgProperty(orgId, propertyId, payload) {
    const response = await fetchWithAuth(
      `/api/organizations/${encodePath(orgId)}/properties/${encodePath(propertyId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
    return { message: response.message, property: response.data?.property || null };
  },

  async archiveOrgProperty(orgId, propertyId) {
    const response = await fetchWithAuth(
      `/api/organizations/${encodePath(orgId)}/properties/${encodePath(propertyId)}`,
      { method: 'DELETE' },
    );
    return { message: response.message, property: response.data?.property || null };
  },

  async getOrgJobs(orgId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/jobs`);
    return response.data?.jobs || [];
  },

  async getOrgApprovals(orgId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/approvals`);
    return response.data?.approvals || [];
  },

  async decideOrgApproval(orgId, approvalId, approve, reason = '') {
    const response = await fetchWithAuth(
      `/api/organizations/${encodePath(orgId)}/approvals/${encodePath(approvalId)}/${approve ? 'approve' : 'reject'}`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
    return { message: response.message, approval: response.data?.approval || null };
  },

  /**
   * Complete an approved over-limit booking by resubmitting its stored
   * payload with the approval id, through the mode's normal endpoint.
   */
  async completeApprovedBooking(approval) {
    const payload = { ...(approval.payload || {}), approval_request_id: approval.id };
    let path;
    switch (approval.mode) {
      case 'catalogue':
        path = `/api/catalogue/${encodePath(payload.catalogue_service_id)}/book`;
        break;
      case 'direct':
        path = `/api/public/artisans/${encodePath(payload.artisan_slug)}/book`;
        break;
      case 'recurring':
        path = '/api/recurring-plans';
        break;
      case 'quote_accept':
        path = `/api/jobs/${encodePath(payload.job_id)}/quotes/${encodePath(payload.quote_id)}/accept`;
        break;
      case 'select_artisan':
        path = `/api/jobs/${encodePath(payload.job_id)}/select-artisan`;
        break;
      default:
        path = payload.rebook_job_id
          ? `/api/jobs/${encodePath(payload.rebook_job_id)}/rebook`
          : '/api/jobs';
    }
    const response = await fetchWithAuth(path, {
      method: 'POST', body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async getOrgPool(orgId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/pool`);
    return response.data?.artisans || [];
  },

  async addToOrgPool(orgId, artisanId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/pool`, {
      method: 'POST', body: JSON.stringify({ artisan_id: artisanId }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async removeFromOrgPool(orgId, artisanId) {
    const response = await fetchWithAuth(
      `/api/organizations/${encodePath(orgId)}/pool/${encodePath(artisanId)}`,
      { method: 'DELETE' },
    );
    return { message: response.message, ...(response.data || {}) };
  },

  async getOrgStatement(orgId, month) {
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/statement${qs}`);
    return response.data?.statement || null;
  },

  async downloadOrgStatementCsv(orgId, month) {
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';
    const response = await fetchRawWithAuth(`/api/organizations/${encodePath(orgId)}/statement.csv${qs}`);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || body.message || `CSV export failed (${response.status})`);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `artiva-statement-${month || 'current'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  async getOrgAnalytics(orgId) {
    const response = await fetchWithAuth(`/api/organizations/${encodePath(orgId)}/analytics`);
    return response.data?.analytics || null;
  },
};
