/**
 * Cloudflare Turnstile token holder (checklist 5, frontend part).
 * The widget (components/Turnstile.jsx) is env-gated on
 * VITE_TURNSTILE_SITE_KEY; when unset nothing renders and no token
 * is sent. Tokens are single-use: apiConfig consumes the token on
 * the next public-form POST and clears it.
 */
export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();

let currentToken = null;

export function setTurnstileToken(token) {
  currentToken = token || null;
}

export function peekTurnstileToken() {
  return currentToken;
}

export function consumeTurnstileToken() {
  const token = currentToken;
  currentToken = null;
  return token;
}
