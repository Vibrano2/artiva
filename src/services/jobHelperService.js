import { fetchWithAuth } from './apiConfig';

/**
 * AI job helper (docs/AI_JOB_HELPER.md). Returns a DRAFT only — posting
 * still goes through the normal Post Job form + POST /api/jobs.
 *
 * BYOK: when the user supplies their own AI key it is sent once in a
 * request header over HTTPS. It is never written to local/session
 * storage by this service; the caller keeps it in component state only
 * and can forget it at any time.
 */
export const JobHelperService = {
  async getJobHelperStatus() {
    const response = await fetchWithAuth('/api/job-helper/status');
    return response.data || response;
  },

  async draftJobWithHelper({ description, city, language, byok } = {}) {
    const headers = {};
    if (byok?.apiKey) {
      headers['x-artiva-ai-provider'] = byok.provider || 'openai';
      headers['x-artiva-ai-key'] = byok.apiKey;
      if (byok.model) headers['x-artiva-ai-model'] = byok.model;
    }
    const response = await fetchWithAuth('/api/job-helper/draft', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        description: String(description || '').trim(),
        ...(city ? { city: String(city).trim() } : {}),
        ...(language ? { language } : {}),
      }),
    });
    return response.data || response;
  },
};
