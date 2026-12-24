import React, { useEffect, useRef } from 'react';
import { TURNSTILE_SITE_KEY, setTurnstileToken } from '../utils/turnstile';

let scriptPromise = null;

function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => { scriptPromise = null; reject(new Error('Turnstile failed to load')); };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

/**
 * Cloudflare Turnstile widget, env-gated (checklist 5): renders
 * nothing unless VITE_TURNSTILE_SITE_KEY is set at build time. The
 * token is held in utils/turnstile and attached by apiConfig as the
 * `turnstileToken` field + X-Turnstile-Token header on public-form
 * POSTs. Backend must verify it (secret key server-side only).
 */
export function Turnstile({ action = 'public_form' }) {
  const containerRef = useRef(null);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !containerRef.current) return undefined;
    let widgetId = null;
    let cancelled = false;
    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          callback: (token) => setTurnstileToken(token),
          'expired-callback': () => setTurnstileToken(null),
          'error-callback': () => setTurnstileToken(null),
        });
      })
      .catch(() => setTurnstileToken(null));
    return () => {
      cancelled = true;
      setTurnstileToken(null);
      if (widgetId !== null && window.turnstile) {
        try { window.turnstile.remove(widgetId); } catch { /* already gone */ }
      }
    };
  }, [action]);

  if (!TURNSTILE_SITE_KEY) return null;
  return <div ref={containerRef} aria-label="Security check" className="min-h-[65px]" />;
}
