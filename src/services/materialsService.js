import { encodePath, fetchWithAuth } from './apiConfig';

/**
 * Materials + supplier orders. Amounts are integer kobo from the server.
 * The order total is paid into a separate materials escrow (wallet allowed,
 * promo codes do not apply); fulfilment is admin-managed with the supplier
 * contacted manually — no automatic supplier payment exists.
 */
export const MaterialsService = {
  async getMaterialItems({ search, category, trade, supplierId, city, stockStatus, sort } = {}) {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if (trade) params.set('trade', trade);
    if (supplierId) params.set('supplier_id', supplierId);
    if (city) params.set('city', city);
    if (stockStatus) params.set('stock_status', stockStatus);
    if (sort) params.set('sort', sort);
    const qs = params.toString();
    const response = await fetchWithAuth(`/api/materials/items${qs ? `?${qs}` : ''}`);
    return response.data?.items || [];
  },

  async getMaterialSuppliers() {
    const response = await fetchWithAuth('/api/materials/suppliers?limit=100');
    return response.data?.suppliers || [];
  },

  async createMaterialsOrder(payload) {
    const response = await fetchWithAuth('/api/materials/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, order: response.data?.order || null };
  },

  async getMyMaterialsOrders({ jobId, status } = {}) {
    const params = new URLSearchParams();
    if (jobId) params.set('job_id', jobId);
    if (status) params.set('status', status);
    const qs = params.toString();
    const response = await fetchWithAuth(`/api/materials/orders${qs ? `?${qs}` : ''}`);
    return response.data?.orders || [];
  },

  async getJobMaterialsOrders(jobId) {
    const response = await fetchWithAuth(`/api/materials/orders/job/${encodePath(jobId)}`);
    return response.data?.orders || [];
  },

  async approvePayMaterialsOrder(orderId, payload = {}) {
    const response = await fetchWithAuth(`/api/materials/orders/${encodePath(orderId)}/approve-pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      message: response.message,
      funded: response.funded === true,
      reference: response.reference || null,
      authorizationUrl: response.authorization_url || null,
      order: response.data?.order || null,
    };
  },

  async rejectMaterialsOrder(orderId, reason) {
    const response = await fetchWithAuth(`/api/materials/orders/${encodePath(orderId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || '' }),
    });
    return { message: response.message, order: response.data?.order || null };
  },

  async cancelMaterialsOrder(orderId, payload = {}) {
    const response = await fetchWithAuth(`/api/materials/orders/${encodePath(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, order: response.data?.order || null };
  },

  async confirmMaterialsDelivery(orderId, payload = {}) {
    const response = await fetchWithAuth(
      `/api/materials/orders/${encodePath(orderId)}/confirm-delivery`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
    return { message: response.message, order: response.data?.order || null };
  },

  async uploadMaterialsDeliveryProof(orderId, file) {
    if (!(file instanceof File)) throw new Error('Select a delivery photo to upload.');
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetchWithAuth(
      `/api/materials/orders/${encodePath(orderId)}/delivery-proof`,
      { method: 'POST', body: formData },
    );
    return { message: response.message, order: response.data?.order || null, path: response.data?.path || null };
  },

  async verifyMaterialsPayment(reference) {
    const response = await fetchWithAuth(
      `/api/materials/payments/${encodePath(reference)}/verify`,
    );
    return response.data || null;
  },

  /* Admin */
  async getAdminMaterialSuppliers() {
    const response = await fetchWithAuth('/api/admin/materials/suppliers?limit=100');
    return response.data?.suppliers || [];
  },

  async createMaterialSupplier(payload) {
    const response = await fetchWithAuth('/api/admin/materials/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, supplier: response.data?.supplier || null };
  },

  async updateMaterialSupplier(id, payload) {
    const response = await fetchWithAuth(`/api/admin/materials/suppliers/${encodePath(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return { message: response.message, supplier: response.data?.supplier || null };
  },

  async deleteMaterialSupplier(id) {
    const response = await fetchWithAuth(`/api/admin/materials/suppliers/${encodePath(id)}`, {
      method: 'DELETE',
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async getAdminMaterialItems() {
    const response = await fetchWithAuth('/api/admin/materials/items?limit=100');
    return response.data?.items || [];
  },

  async createMaterialItem(payload) {
    const response = await fetchWithAuth('/api/admin/materials/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, item: response.data?.item || null };
  },

  async updateMaterialItem(id, payload) {
    const response = await fetchWithAuth(`/api/admin/materials/items/${encodePath(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return { message: response.message, item: response.data?.item || null };
  },

  async deleteMaterialItem(id) {
    const response = await fetchWithAuth(`/api/admin/materials/items/${encodePath(id)}`, {
      method: 'DELETE',
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async seedMaterialsExamples() {
    const response = await fetchWithAuth('/api/admin/materials/seed-examples', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async getAdminMaterialsOrders({ status } = {}) {
    const params = new URLSearchParams({ limit: '100' });
    if (status) params.set('status', status);
    const response = await fetchWithAuth(`/api/admin/materials/orders?${params.toString()}`);
    return response.data?.orders || [];
  },

  async advanceMaterialsOrder(orderId, payload) {
    const response = await fetchWithAuth(`/api/admin/materials/orders/${encodePath(orderId)}/advance`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, order: response.data?.order || null };
  },

  async recordMaterialsPayout(orderId, payload) {
    const response = await fetchWithAuth(`/api/admin/materials/orders/${encodePath(orderId)}/payouts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminCancelMaterialsOrder(orderId, payload) {
    const response = await fetchWithAuth(`/api/admin/materials/orders/${encodePath(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { message: response.message, order: response.data?.order || null };
  },

  async getMaterialsAnalytics() {
    const response = await fetchWithAuth('/api/admin/materials/analytics');
    return response.data || null;
  },
};
