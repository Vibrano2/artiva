import { encodePath, fetchWithAuth } from './apiConfig';
import { consentedAttribution } from '../utils/attribution';

/**
 * Fixed-price service catalogue. Prices are integer kobo from the server;
 * the booking snapshot total is frozen server-side and escrow checkout
 * (promo/wallet) reuses the normal payment flow after an artisan accepts.
 */
export const CatalogueService = {
  async getCatalogue({ trade, category, city, search, sort } = {}) {
    const params = new URLSearchParams();
    if (trade) params.set('trade', trade);
    if (category) params.set('category', category);
    if (city) params.set('city', city);
    if (search) params.set('search', search);
    if (sort) params.set('sort', sort);
    const qs = params.toString();
    const response = await fetchWithAuth(`/api/catalogue${qs ? `?${qs}` : ''}`);
    return response.data?.services || [];
  },

  async getCatalogueService(slug) {
    const response = await fetchWithAuth(`/api/catalogue/${encodePath(slug)}`);
    return response.data?.service || null;
  },

  async bookCatalogueService(serviceId, payload) {
    const response = await fetchWithAuth(`/api/catalogue/${encodePath(serviceId)}/book`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, attribution: consentedAttribution() || undefined }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async getCatalogueInbox() {
    const response = await fetchWithAuth('/api/catalogue/inbox');
    return response.data?.invitations || [];
  },

  async acceptCatalogueBooking(jobId) {
    const response = await fetchWithAuth(`/api/catalogue/jobs/${encodePath(jobId)}/accept`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async declineCatalogueBooking(jobId) {
    const response = await fetchWithAuth(`/api/catalogue/jobs/${encodePath(jobId)}/decline`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || null;
  },

  async closeCatalogueBooking(jobId, action) {
    const response = await fetchWithAuth(`/api/catalogue/jobs/${encodePath(jobId)}/close`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async getCataloguePreferences() {
    const response = await fetchWithAuth('/api/catalogue/preferences');
    return response.data?.preferences || { opt_in: false, opt_out_service_ids: [] };
  },

  async updateCataloguePreferences(payload) {
    const response = await fetchWithAuth('/api/catalogue/preferences', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return { message: response.message, preferences: response.data?.preferences || null };
  },

  /* Admin */
  async getAdminCatalogue() {
    const response = await fetchWithAuth('/api/admin/catalogue?limit=100');
    return response.data?.services || [];
  },

  async createCatalogueService(payload) {
    const response = await fetchWithAuth('/api/admin/catalogue', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, service: response.data?.service || null };
  },

  async updateCatalogueService(id, payload) {
    const response = await fetchWithAuth(`/api/admin/catalogue/${encodePath(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return { message: response.message, service: response.data?.service || null };
  },

  async deleteCatalogueService(id) {
    const response = await fetchWithAuth(`/api/admin/catalogue/${encodePath(id)}`, {
      method: 'DELETE',
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async reorderCatalogue(order) {
    const response = await fetchWithAuth('/api/admin/catalogue/reorder', {
      method: 'POST',
      body: JSON.stringify({ order }),
    });
    return response.data?.services || [];
  },

  async seedCatalogueExamples() {
    const response = await fetchWithAuth('/api/admin/catalogue/seed-examples', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },
};
