import { apiClient, encodePath } from './apiConfig';

/**
 * Email campaigns (admin, finance/support scopes; docs/EMAIL_CAMPAIGNS.md).
 * The server enforces consent + suppression on every recipient; this
 * client only composes, previews, test-sends (to the admin's own inbox),
 * queues, and processes batches.
 */
export const EmailCampaignService = {
  async listEmailCampaigns() {
    const res = await apiClient.get('/api/admin/email-campaigns');
    return res.data || { campaigns: [], smtpConfigured: false, ratePerMinute: null };
  },

  async createEmailCampaign({ subject, bodyText, segment }) {
    const res = await apiClient.post('/api/admin/email-campaigns', { subject, bodyText, segment });
    return res.data;
  },

  async updateEmailCampaign(id, { subject, bodyText, segment }) {
    const res = await apiClient.patch(`/api/admin/email-campaigns/${encodePath(id)}`, {
      subject, bodyText, segment,
    });
    return res.data;
  },

  async previewEmailCampaign(id) {
    const res = await apiClient.get(`/api/admin/email-campaigns/${encodePath(id)}/preview`);
    return res.data;
  },

  async emailCampaignAudience(segment) {
    const res = await apiClient.get(`/api/admin/email-campaigns/audience/${encodePath(segment)}`);
    return res.data;
  },

  async testSendEmailCampaign(id) {
    const res = await apiClient.post(`/api/admin/email-campaigns/${encodePath(id)}/test-send`, {});
    return res.data;
  },

  async queueEmailCampaign(id) {
    const res = await apiClient.post(`/api/admin/email-campaigns/${encodePath(id)}/queue`, {});
    return res.data;
  },

  async processEmailCampaign(id) {
    const res = await apiClient.post(`/api/admin/email-campaigns/${encodePath(id)}/process`, {});
    return res.data;
  },

  /** Public unsubscribe link target (signed token from the email). */
  async unsubscribeMarketing(token) {
    const res = await apiClient.post('/api/notifications/unsubscribe', { token });
    return res;
  },
};
