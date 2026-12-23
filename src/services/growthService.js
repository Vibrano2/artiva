import { encodePath, fetchWithAuth } from './apiConfig';
import { normalizeArtisan, normalizeJob } from './normalizers';

export const GrowthService = {
  async getFavorites() {
    const response = await fetchWithAuth('/api/favorites');
    const favorites = response.data?.favorites || [];
    return Array.isArray(favorites)
      ? favorites.map((a) => ({ ...normalizeArtisan(a), is_favorite: true, favorited_at: a.favorited_at }))
      : [];
  },

  async getFavoriteIds() {
    const response = await fetchWithAuth('/api/favorites/ids');
    const ids = response.data?.artisan_ids || [];
    return Array.isArray(ids) ? ids : [];
  },

  async addFavorite(artisanId) {
    const response = await fetchWithAuth(`/api/favorites/${encodePath(artisanId)}`, { method: 'POST' });
    return response.data || { artisan_id: artisanId, is_favorite: true };
  },

  async removeFavorite(artisanId) {
    const response = await fetchWithAuth(`/api/favorites/${encodePath(artisanId)}`, { method: 'DELETE' });
    return response.data || { artisan_id: artisanId, is_favorite: false };
  },

  /**
   * Repeat booking. Throws ApiError with code ARTISAN_UNAVAILABLE (409) and
   * details.can_post_open_job when the artisan can't take it; retry with
   * { open_job: true } to post as an open job.
   */
  async rebookJob(jobId, { budget, description, scheduled_for, duration_minutes, open_job } = {}) {
    const payload = {};
    if (budget !== undefined && budget !== null && budget !== '') payload.budget = Number(budget);
    if (description !== undefined) payload.description = String(description).trim();
    if (scheduled_for) { payload.scheduled_for = scheduled_for; payload.duration_minutes = Number(duration_minutes) || 120; }
    if (open_job) payload.open_job = true;
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/rebook`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = response.data || {};
    return {
      job: normalizeJob(data.job || data),
      match_id: data.match_id || null,
      matched: Boolean(data.matched),
    };
  },

  async getMyReferral() {
    const response = await fetchWithAuth('/api/referrals/me');
    return response.data?.referral || null;
  },
};
