import { fetchWithAuth, encodePath } from './apiConfig';

/**
 * Artisan Academy + onboarding checklist. All artisan endpoints are
 * own-only on the server; quiz payloads never contain correct answers.
 * Admin CRUD/stats require an admin account (server-enforced).
 */
export const AcademyService = {
  async getAcademyChecklist() {
    const response = await fetchWithAuth('/api/academy/checklist');
    return response.data?.checklist || null;
  },

  async getAcademy() {
    const response = await fetchWithAuth('/api/academy');
    return response.data || null;
  },

  async completeAcademyLesson(moduleId, lessonId) {
    const response = await fetchWithAuth(
      `/api/academy/modules/${encodePath(moduleId)}/lessons/${encodePath(lessonId)}/complete`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    return response.data || null;
  },

  async submitAcademyQuiz(moduleId, answers) {
    const response = await fetchWithAuth(
      `/api/academy/modules/${encodePath(moduleId)}/quiz`,
      { method: 'POST', body: JSON.stringify({ answers }) },
    );
    return { message: response.message, ...(response.data || {}) };
  },

  async getAcademyCertificate() {
    const response = await fetchWithAuth('/api/academy/certificate');
    return response.data?.certificate || null;
  },

  /** Register payout bank account (existing artisan endpoint, name-checked server-side). */
  async registerBankAccount(accountNumber, bankCode, otpCode) {
    const response = await fetchWithAuth('/api/artisans/bank-account', {
      method: 'POST',
      body: JSON.stringify({
        account_number: accountNumber, bank_code: bankCode,
        ...(otpCode ? { otp_code: otpCode } : {}),
      }),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async requestBankOtp() {
    const response = await fetchWithAuth('/api/artisans/bank-account/otp', { method: 'POST' });
    return response.data || null;
  },

  /* Admin academy manager + stats. */
  async getAdminAcademyModules() {
    const response = await fetchWithAuth('/api/admin/academy/modules');
    return response.data?.modules || [];
  },

  async getAdminAcademyStats() {
    const response = await fetchWithAuth('/api/admin/academy/stats');
    return response.data?.stats || null;
  },

  async adminSeedAcademy() {
    const response = await fetchWithAuth('/api/admin/academy/seed', {
      method: 'POST', body: JSON.stringify({}),
    });
    return { message: response.message, ...(response.data || {}) };
  },

  async adminCreateAcademyModule(payload) {
    const response = await fetchWithAuth('/api/admin/academy/modules', {
      method: 'POST', body: JSON.stringify(payload),
    });
    return { message: response.message, module: response.data?.module || null };
  },

  async adminUpdateAcademyModule(moduleId, payload) {
    const response = await fetchWithAuth(`/api/admin/academy/modules/${encodePath(moduleId)}`, {
      method: 'PATCH', body: JSON.stringify(payload),
    });
    return { message: response.message, module: response.data?.module || null };
  },

  async adminDeleteAcademyModule(moduleId) {
    const response = await fetchWithAuth(`/api/admin/academy/modules/${encodePath(moduleId)}`, {
      method: 'DELETE',
    });
    return response.data || null;
  },

  async adminSaveAcademyLesson(moduleId, lessonId, payload) {
    const path = lessonId
      ? `/api/admin/academy/modules/${encodePath(moduleId)}/lessons/${encodePath(lessonId)}`
      : `/api/admin/academy/modules/${encodePath(moduleId)}/lessons`;
    const response = await fetchWithAuth(path, {
      method: lessonId ? 'PATCH' : 'POST', body: JSON.stringify(payload),
    });
    return { message: response.message, module: response.data?.module || null };
  },

  async adminDeleteAcademyLesson(moduleId, lessonId) {
    const response = await fetchWithAuth(
      `/api/admin/academy/modules/${encodePath(moduleId)}/lessons/${encodePath(lessonId)}`,
      { method: 'DELETE' },
    );
    return response.data?.module || null;
  },

  async adminSaveAcademyQuestion(moduleId, questionId, payload) {
    const path = questionId
      ? `/api/admin/academy/modules/${encodePath(moduleId)}/questions/${encodePath(questionId)}`
      : `/api/admin/academy/modules/${encodePath(moduleId)}/questions`;
    const response = await fetchWithAuth(path, {
      method: questionId ? 'PATCH' : 'POST', body: JSON.stringify(payload),
    });
    return { message: response.message, question: response.data?.question || null };
  },

  async adminDeleteAcademyQuestion(moduleId, questionId) {
    const response = await fetchWithAuth(
      `/api/admin/academy/modules/${encodePath(moduleId)}/questions/${encodePath(questionId)}`,
      { method: 'DELETE' },
    );
    return response.data || null;
  },
};
