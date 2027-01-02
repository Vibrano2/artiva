// Admin MFA client (docs/ADMIN_MFA.md). The MFA session token lives in
// sessionStorage only: it dies with the tab and is bound server-side
// to this Firebase login, so a new sign-in always needs a fresh code.
import { fetchWithAuth } from './apiConfig';

const TOKEN_KEY = 'artiva_admin_mfa_token';

export function getAdminMfaToken() {
  try { return window.sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function setAdminMfaToken(token) {
  try {
    if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
    else window.sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable: gate will ask again */ }
}
export function clearAdminMfaToken() { setAdminMfaToken(null); }

const post = async (path, body) => {
  const response = await fetchWithAuth(path, {
    method: 'POST',
    body: JSON.stringify(body || {}),
  });
  if (response?.data?.mfa_token) setAdminMfaToken(response.data.mfa_token);
  return response?.data;
};

export const AdminMfaService = {
  async status() {
    const response = await fetchWithAuth('/api/admin/mfa/status');
    return response?.data;
  },
  startEnrolment: (code) => post('/api/admin/mfa/enrol/start', code ? { code } : {}),
  confirmEnrolment: (code) => post('/api/admin/mfa/enrol/confirm', { code }),
  verify: (code) => post('/api/admin/mfa/verify', { code }),
  regenerateRecoveryCodes: (code) => post('/api/admin/mfa/recovery/regenerate', { code }),
  resetMfa: (uid, code) => post('/api/admin/mfa/reset', { uid, code }),
  async logoutAll() {
    const response = await fetchWithAuth('/api/auth/logout-all', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    clearAdminMfaToken();
    return response?.data;
  },
};
