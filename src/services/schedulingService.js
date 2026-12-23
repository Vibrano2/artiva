import { encodePath, fetchWithAuth } from './apiConfig';
import { normalizeJob } from './normalizers';

/** Scheduling + recurring plans. All times Africa/Lagos on the server. */
export const SchedulingService = {
  async getAvailability() {
    const response = await fetchWithAuth('/api/artisans/me/availability');
    return response.data?.availability || response.data || { configured: false, weekly: {}, blockedDates: [] };
  },

  async updateAvailability({ weekly, blockedDates }) {
    const response = await fetchWithAuth('/api/artisans/me/availability', {
      method: 'PATCH',
      body: JSON.stringify({ weekly, blocked_dates: blockedDates }),
    });
    return response.data?.availability || response.data;
  },

  async proposeReschedule(jobId, { scheduled_for, duration_minutes }) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/reschedule`, {
      method: 'POST',
      body: JSON.stringify({ scheduled_for, duration_minutes }),
    });
    return normalizeJob(response.data?.job || response.data || {});
  },

  async respondReschedule(jobId, accept) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/reschedule/respond`, {
      method: 'POST',
      body: JSON.stringify({ accept }),
    });
    return normalizeJob(response.data?.job || response.data || {});
  },

  async cancelJob(jobId, reason) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return response.data || response;
  },

  async listRecurringPlans() {
    const response = await fetchWithAuth('/api/recurring-plans');
    const plans = response.data?.plans || [];
    return Array.isArray(plans) ? plans : [];
  },

  async createRecurringPlan(payload) {
    const response = await fetchWithAuth('/api/recurring-plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return response.data?.plan || response.data;
  },

  async recurringPlanAction(planId, action) {
    const response = await fetchWithAuth(`/api/recurring-plans/${encodePath(planId)}/${action}`, {
      method: 'POST',
    });
    return response.data?.plan || response.data;
  },
};

/** "Sat 27 Dec, 10:00 AM" in Africa/Lagos regardless of device timezone. */
export function formatScheduled(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos',
    weekday: 'short', day: 'numeric', month: 'short',
    hour: 'numeric', minute: '2-digit',
  }).format(date);
}
