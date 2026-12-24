import { API_BASE_URL, encodePath, fetchWithAuth } from './apiConfig';
import { consentedAttribution } from '../utils/attribution';

/**
 * Public artisan profiles + SEO data. Public endpoints need no login;
 * the editor endpoints act on the signed-in artisan's own profile.
 * Portfolio photo URLs from the API are relative to the API origin.
 */
export function resolveApiUrl(url) {
  if (!url) return null;
  if (/^https?:\/\//.test(url)) return url;
  return `${API_BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export const PublicProfileService = {
  async getPublicArtisans({ trade, city, search, tier, sort, page } = {}) {
    const params = new URLSearchParams();
    if (trade) params.set('trade', trade);
    if (city) params.set('city', city);
    if (search) params.set('search', search);
    if (tier && tier !== 'All') params.set('tier', tier);
    if (sort) params.set('sort', sort);
    if (page) params.set('page', String(page));
    const qs = params.toString();
    const response = await fetchWithAuth(`/api/public/artisans${qs ? `?${qs}` : ''}`);
    return response.data || { artisans: [], total: 0, page: 1, total_pages: 1 };
  },

  async getPublicProfile(slug) {
    const response = await fetchWithAuth(`/api/public/artisans/${encodePath(slug)}`);
    return response.data?.profile || null;
  },

  async bookFromProfile(slug, payload) {
    const response = await fetchWithAuth(`/api/public/artisans/${encodePath(slug)}/book`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, attribution: consentedAttribution() || undefined }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async getServiceLanding(trade, city) {
    const response = await fetchWithAuth(
      `/api/public/services/${encodePath(trade)}/${encodePath(city)}`,
    );
    return response.data?.landing || null;
  },

  /* Own editor */
  async getMyPublicProfile() {
    const response = await fetchWithAuth('/api/public/me');
    return response.data?.profile || null;
  },

  async updateMyPublicProfile(payload) {
    const response = await fetchWithAuth('/api/public/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return { message: response.message, profile: response.data?.profile || null };
  },

  async uploadPortfolioPhoto(file) {
    const form = new FormData();
    form.append('file', file);
    const response = await fetchWithAuth('/api/public/me/portfolio', {
      method: 'POST',
      body: form,
    });
    return { message: response.message, profile: response.data?.profile || null };
  },

  async deletePortfolioPhoto(index) {
    const response = await fetchWithAuth(`/api/public/me/portfolio/${encodePath(index)}`, {
      method: 'DELETE',
    });
    return { message: response.message, profile: response.data?.profile || null };
  },

  async reorderPortfolio(order) {
    const response = await fetchWithAuth('/api/public/me/portfolio/order', {
      method: 'PATCH',
      body: JSON.stringify({ order }),
    });
    return { message: response.message, profile: response.data?.profile || null };
  },
};
