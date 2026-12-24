import { encodePath, fetchWithAuth } from './apiConfig';
import { normalizeJob } from './normalizers';

function messageList(response) {
  const messages = response?.data?.messages || response?.messages || response?.data || [];
  return Array.isArray(messages) ? messages : [];
}

export const ChatService = {
  // onError is optional; when provided, a failed poll is reported as an
  // error instead of being disguised as an empty conversation.
  subscribeToChat(jobId, callback, onError) {
    let active = true;
    let timerId;
    let delivered = false;
    const poll = async () => {
      try {
        const messages = await this.getChatMessages(jobId);
        if (active) callback(messages);
        delivered = true;
      } catch (error) {
        if (active && typeof onError === 'function') {
          onError(error);
        } else if (active && !delivered) {
          callback([]);
        }
      } finally {
        if (active) timerId = setTimeout(poll, 5_000);
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timerId);
    };
  },

  async getChatMessages(jobId) {
    const response = await fetchWithAuth(`/api/chat/job/${encodePath(jobId)}`);
    return messageList(response);
  },

  async sendChatMessage(jobId, content, language) {
    const response = await fetchWithAuth(`/api/chat/job/${encodePath(jobId)}`, {
      method: 'POST',
      body: JSON.stringify({
        content: String(content || '').trim(),
        ...(language ? { language } : {}),
      }),
    });
    return response.data?.message || response.data || response;
  },

  /** Voice note upload. blob: recorded/picked audio; durationSeconds is
   *  measured client-side and re-validated (<=120s, <=5MB, audio MIME
   *  allowlist + container check) on the server. No transcription. */
  async sendVoiceNote(jobId, blob, durationSeconds, language) {
    const form = new FormData();
    const ext = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a' }[
      String(blob.type || '').split(';')[0]
    ] || 'webm';
    form.append('file', blob, `voice-note.${ext}`);
    form.append('duration_seconds', String(durationSeconds));
    if (language) form.append('language', language);
    const response = await fetchWithAuth(`/api/chat/job/${encodePath(jobId)}/voice`, {
      method: 'POST',
      body: form,
    });
    return response.data?.message || response.data || response;
  },

  async deleteChatMessage(jobId, messageId) {
    const response = await fetchWithAuth(
      `/api/chat/job/${encodePath(jobId)}/messages/${encodePath(messageId)}`,
      { method: 'DELETE' },
    );
    return response.data || response;
  },

  /** Provider-backed translation. Rejects 503 TRANSLATION_UNAVAILABLE
   *  when no provider is configured server-side — never fake output. */
  async translateChatMessage(jobId, messageId, targetLanguage) {
    const response = await fetchWithAuth(
      `/api/chat/job/${encodePath(jobId)}/messages/${encodePath(messageId)}/translate`,
      { method: 'POST', body: JSON.stringify({ target_language: targetLanguage }) },
    );
    return response.data?.translation || response.data || response;
  },

  async getChatPreferences(jobId) {
    const response = await fetchWithAuth(`/api/chat/job/${encodePath(jobId)}/preferences`);
    return response.data?.preference || response.data || response;
  },

  async setChatPreferences(jobId, preference) {
    const response = await fetchWithAuth(`/api/chat/job/${encodePath(jobId)}/preferences`, {
      method: 'PUT',
      body: JSON.stringify(preference),
    });
    return response.data?.preference || response.data || response;
  },

  subscribeToTracking(jobId, callback) {
    let active = true;
    let timerId;
    const poll = async () => {
      try {
        const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}`);
        const job = normalizeJob(response.data?.job || response.job || response.data || response);
        if (active) callback({ status: job.tracking_state || 'awaiting_departure', job });
      } catch {
        // Keep the last known status and retry without creating an unhandled rejection.
      } finally {
        if (active) timerId = setTimeout(poll, 10_000);
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timerId);
    };
  },

  async streamGpsLocation() {
    throw new Error('Precise GPS sharing is not enabled for this release.');
  },
};
