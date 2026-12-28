import React, { useEffect, useRef, useState } from 'react';
import {
  OPEN_CONSENT_EVENT, effectiveConsent, gpcEnabled, readConsent, saveConsent,
} from '../utils/consent';
import { useApp } from '../context/AppContext';

/**
 * Consent banner (checklist 24/25): shown only when no choice is
 * stored and GPC is not signalling opt-out. Accept / Reject / Manage
 * (per-category toggles). Reopenable any time via the footer's
 * "Privacy choices" button (OPEN_CONSENT_EVENT) to withdraw.
 * No non-essential tracking runs before an explicit accept.
 */
export function ConsentBanner({ suppressed = false }) {
  const { navigateTo } = useApp();
  const [visible, setVisible] = useState(false);
  const [managing, setManaging] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const bannerRef = useRef(null);

  // Reserve space at the page bottom while the banner is up so it
  // never covers page CTAs/footer links on small screens.
  const shown = visible && !suppressed;
  useEffect(() => {
    if (!shown) return undefined;
    const apply = () => {
      const h = bannerRef.current?.offsetHeight || 0;
      document.body.style.paddingBottom = h ? `${h + 8}px` : '';
    };
    apply();
    window.addEventListener('resize', apply);
    return () => {
      window.removeEventListener('resize', apply);
      document.body.style.paddingBottom = '';
    };
  }, [shown, managing]);

  useEffect(() => {
    const stored = readConsent();
    if (!stored && !gpcEnabled()) setVisible(true);
    const open = () => {
      const current = effectiveConsent();
      setAnalytics(current?.analytics === true);
      setMarketing(current?.marketing === true);
      setManaging(true);
      setVisible(true);
    };
    window.addEventListener(OPEN_CONSENT_EVENT, open);
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, open);
  }, []);

  // Suppressed during first-visit onboarding: the banner covered the
  // onboarding Next button on phones. It appears right after.
  if (!shown) return null;

  const decide = (choice, source) => {
    saveConsent({ ...choice, source });
    setVisible(false);
    setManaging(false);
  };

  const buttonClass = 'min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[13px] sm:text-sm font-bold btn-press';

  return (
    <div
      ref={bannerRef}
      role="region"
      aria-label="Privacy and cookie choices"
      className="fixed bottom-0 inset-x-0 z-[70] p-3 sm:p-4"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="max-w-3xl mx-auto bg-white text-[#0E3B40] rounded-2xl border border-slate-200 shadow-2xl p-3.5 sm:p-5 space-y-2.5 sm:space-y-3">
        <p className="text-[13px] sm:text-sm leading-snug sm:leading-relaxed">
          We use essential storage to run Artiva. With your permission we also use
          analytics to understand how the marketplace is used. No analytics or
          marketing tracking runs unless you accept.
          {gpcEnabled() && (
            <span className="block mt-1 font-semibold">
              Your browser is sending a Global Privacy Control signal, so tracking
              is off unless you explicitly turn it on here.
            </span>
          )}
        </p>

        {managing && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold">Manage choices</legend>
            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-sm">Essential (always on, sign-in, security, your choices)</span>
              <input type="checkbox" checked disabled aria-label="Essential storage, always on" className="w-5 h-5" />
            </label>
            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-sm">Analytics (usage measurement, campaign attribution)</span>
              <input
                type="checkbox"
                checked={analytics}
                onChange={(e) => setAnalytics(e.target.checked)}
                aria-label="Allow analytics"
                className="w-5 h-5 accent-[#147A84]"
              />
            </label>
            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-sm">Marketing (none currently used; off unless you allow it)</span>
              <input
                type="checkbox"
                checked={marketing}
                onChange={(e) => setMarketing(e.target.checked)}
                aria-label="Allow marketing"
                className="w-5 h-5 accent-[#147A84]"
              />
            </label>
          </fieldset>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`${buttonClass} bg-[#147A84] text-white hover:bg-[#0E5C63]`}
            onClick={() => decide({ analytics: true, marketing: true }, 'accept_all')}
          >
            Accept all
          </button>
          <button
            type="button"
            className={`${buttonClass} bg-white border border-slate-300 hover:bg-slate-50`}
            onClick={() => decide({ analytics: false, marketing: false }, 'reject_all')}
          >
            Reject non-essential
          </button>
          {managing ? (
            <button
              type="button"
              className={`${buttonClass} bg-[#0E3B40] text-white hover:bg-[#0B3033]`}
              onClick={() => decide({ analytics, marketing }, 'manage')}
            >
              Save choices
            </button>
          ) : (
            <button
              type="button"
              className={`${buttonClass} bg-white border border-slate-300 hover:bg-slate-50`}
              onClick={() => setManaging(true)}
              aria-expanded={managing}
            >
              Manage
            </button>
          )}
          <a
            href="/privacy"
            onClick={(e) => { e.preventDefault(); navigateTo('privacy'); }}
            className={`${buttonClass} inline-flex items-center text-[#0E5C63] underline`}
          >
            Privacy policy
          </a>
        </div>
      </div>
    </div>
  );
}
