import { fetchWithAuth, encodePath } from './apiConfig';

/**
 * Support tickets + help centre. Guests create tickets with a contact
 * email/phone and get a private signed ticket link; signed-in users see
 * their own tickets. Help articles are public (published only).
 */
export const SupportService = {
  async getHelpArticles({ search = '', category = '', lang = 'en' } = {}) {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if (lang) params.set('lang', lang);
    const response = await fetchWithAuth(`/api/help/articles?${params.toString()}`);
    return response.data?.articles || [];
  },

  async getHelpArticle(slug, lang = 'en') {
    const response = await fetchWithAuth(
      `/api/help/articles/${encodePath(slug)}?lang=${encodeURIComponent(lang)}`,
    );
    return response.data?.article || null;
  },

  async getHelpCategories(lang = 'en') {
    const response = await fetchWithAuth(`/api/help/categories?lang=${encodeURIComponent(lang)}`);
    return response.data?.categories || [];
  },

  async createSupportTicket(payload) {
    const response = await fetchWithAuth('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async getMySupportTickets() {
    const response = await fetchWithAuth('/api/support/tickets');
    return response.data?.tickets || [];
  },

  async getSupportTicket(id) {
    const response = await fetchWithAuth(`/api/support/tickets/${encodePath(id)}`);
    return response.data || null;
  },

  async replySupportTicket(id, message) {
    const response = await fetchWithAuth(`/api/support/tickets/${encodePath(id)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    return response.data || null;
  },

  async closeSupportTicket(id) {
    const response = await fetchWithAuth(`/api/support/tickets/${encodePath(id)}/close`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || null;
  },

  async reopenSupportTicket(id) {
    const response = await fetchWithAuth(`/api/support/tickets/${encodePath(id)}/reopen`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || null;
  },

  /* Guest signed-link thread. */
  async getGuestTicket(token) {
    const response = await fetchWithAuth(`/api/support/guest/${encodePath(token)}`);
    return response.data || null;
  },

  async replyGuestTicket(token, message) {
    const response = await fetchWithAuth(`/api/support/guest/${encodePath(token)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    return response.data || null;
  },

  async closeGuestTicket(token) {
    const response = await fetchWithAuth(`/api/support/guest/${encodePath(token)}/close`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || null;
  },

  async reopenGuestTicket(token) {
    const response = await fetchWithAuth(`/api/support/guest/${encodePath(token)}/reopen`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return response.data || null;
  },

  /* Admin queue + article manager. */
  async getAdminSupportQueue(filters = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    const response = await fetchWithAuth(`/api/admin/support?${params.toString()}`);
    return response.data || { tickets: [], counts: {} };
  },

  async getAdminSupportTicket(id) {
    const response = await fetchWithAuth(`/api/admin/support/${encodePath(id)}`);
    return response.data || null;
  },

  async adminReplySupportTicket(id, message) {
    const response = await fetchWithAuth(`/api/admin/support/${encodePath(id)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminNoteSupportTicket(id, message) {
    const response = await fetchWithAuth(`/api/admin/support/${encodePath(id)}/note`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    return response.data || null;
  },

  async adminUpdateSupportTicket(id, payload) {
    const response = await fetchWithAuth(`/api/admin/support/${encodePath(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return response.data || null;
  },

  async getAdminHelpArticles() {
    const response = await fetchWithAuth('/api/admin/help/articles');
    return response.data?.articles || [];
  },

  async adminSeedHelpArticles() {
    const response = await fetchWithAuth('/api/admin/help/seed', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminCreateHelpArticle(payload) {
    const response = await fetchWithAuth('/api/admin/help/articles', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, article: response.data?.article || null };
  },

  async adminUpdateHelpArticle(slug, payload) {
    const response = await fetchWithAuth(`/api/admin/help/articles/${encodePath(slug)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return { message: response.message, article: response.data?.article || null };
  },

  async adminDeleteHelpArticle(slug) {
    const response = await fetchWithAuth(`/api/admin/help/articles/${encodePath(slug)}`, {
      method: 'DELETE',
    });
    return response.data || null;
  },
};
