import { auth } from '../config/firebase';
import { consumeTurnstileToken } from '../utils/turnstile';

const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');
const emulatorBaseUrl = import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true'
  ? `http://127.0.0.1:5005/${import.meta.env.VITE_FIREBASE_PROJECT_ID}/us-central1`
  : '';
const BASE_URL = configuredBaseUrl || emulatorBaseUrl;

/** API origin ('' when same-origin); for resolving API-relative media URLs. */
export const API_BASE_URL = BASE_URL;
const REQUEST_TIMEOUT_MS = 20_000;

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function requestUrl(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new Error('API paths must be same-origin relative paths.');
  }
  return `${BASE_URL}${path}`;
}

async function parseResponse(response) {
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!response.ok) throw new ApiError(`Request failed (${response.status})`, response.status);
    throw new ApiError('The server returned an invalid response.', response.status);
  }
  return response.json();
}

// Public-form endpoints that carry a Turnstile token when the widget
// is configured (VITE_TURNSTILE_SITE_KEY). Token is single-use.
const TURNSTILE_PATHS = ['/api/auth/', '/api/support/tickets', '/api/artisans'];

async function rawRequest(path, options, forceRefresh = false) {
  const headers = new Headers(options.headers || {});
  if (!forceRefresh
    && (options.method || 'GET').toUpperCase() === 'POST'
    && TURNSTILE_PATHS.some((prefix) => path.startsWith(prefix))) {
    const turnstileToken = consumeTurnstileToken();
    if (turnstileToken) {
      headers.set('X-Turnstile-Token', turnstileToken);
      if (typeof options.body === 'string') {
        try {
          const parsed = JSON.parse(options.body);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            options = { ...options, body: JSON.stringify({ ...parsed, turnstileToken, turnstile_token: turnstileToken }) };
          }
        } catch { /* non-JSON body: header still carries the token */ }
      }
    }
  }
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body !== undefined && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const user = auth.currentUser;
  if (user) {
    headers.set('Authorization', `Bearer ${await user.getIdToken(forceRefresh)}`);
  } else {
    headers.delete('Authorization');
  }

  // Admin MFA session token (docs/ADMIN_MFA.md), admin API paths only.
  if (/^\/(api\/admin|api\/disputes\/admin|api\/guarantee\/admin|api\/referrals\/admin)\b/.test(path)
    && !path.startsWith('/api/admin/mfa')) {
    try {
      const mfaToken = window.sessionStorage.getItem('artiva_admin_mfa_token');
      if (mfaToken) headers.set('X-Admin-Mfa', mfaToken);
    } catch { /* non-browser */ }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(requestUrl(path), {
      ...options,
      headers,
      credentials: 'same-origin',
      signal: options.signal || controller.signal,
    });
    if (response.status === 401 && user && !forceRefresh) {
      return rawRequest(path, options, true);
    }
    return response;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new ApiError('The request timed out. Please try again.', 408, 'TIMEOUT');
    }
    // fetch() rejects with a raw TypeError ("Failed to fetch") when the
    // network/CORS/DNS fails. Never surface that copy to users.
    if (error instanceof TypeError) {
      throw new ApiError(
        'Could not reach Artiva. Check your connection and try again.',
        0,
        'NETWORK_ERROR'
      );
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function makeRequest(path, options) {
  const response = await rawRequest(path, options);
  let body;
  try {
    body = await parseResponse(response);
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new ApiError('The request timed out. Please try again.', 408, 'TIMEOUT');
    }
    throw error;
  }
  if (!response.ok) {
    if (response.status === 401) {
      // Stale/expired session (e.g. token from an old Firebase project):
      // tell the app once so it can clear the session and send the user
      // to sign in again, instead of surfacing raw backend auth copy.
      try { window.dispatchEvent(new CustomEvent('artiva:auth-expired')); } catch { /* non-browser */ }
      throw new ApiError(
        'Your session has expired. Please sign in again.',
        401,
        body?.code || 'UNAUTHENTICATED'
      );
    }
    if (typeof body?.code === 'string' && body.code.startsWith('MFA_')) {
      // Let the admin MFA gate show enrol / verify / step-up UI.
      try {
        window.dispatchEvent(new CustomEvent('artiva:admin-mfa-required', {
          detail: { code: body.code },
        }));
      } catch { /* non-browser */ }
    }
    throw new ApiError(
      body?.error || body?.message || `Request failed (${response.status})`,
      response.status,
      body?.code
    );
  }
  return body;
}

export async function fetchWithAuth(path, options = {}) {
  return makeRequest(path, options);
}

/**
 * Same auth header, timeout, and one 401 force-refresh retry as
 * fetchWithAuth, but returns the raw Response untouched, for non-JSON
 * payloads such as CSV downloads, where the caller reads the body and
 * response headers itself. HTTP error statuses do not throw here.
 */
export async function fetchRawWithAuth(path, options = {}) {
  return rawRequest(path, options);
}

export function encodePath(value) {
  return encodeURIComponent(String(value));
}

export const apiClient = {
  get: (path) => fetchWithAuth(path),
  post: (path, data) => fetchWithAuth(path, { method: 'POST', body: JSON.stringify(data) }),
  put: (path, data) => fetchWithAuth(path, { method: 'PUT', body: JSON.stringify(data) }),
  patch: (path, data) => fetchWithAuth(path, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (path) => fetchWithAuth(path, { method: 'DELETE' }),
};
