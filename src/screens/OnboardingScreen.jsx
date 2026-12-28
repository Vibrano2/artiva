import React, { useCallback, useRef, useState } from 'react';
import {
  ArrowRight, ChevronRight, HardHat, Lock, Phone, ShieldCheck, Tag, Users,
  Wrench, Hammer, Cog, House,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePhoneAuthStatus } from '../hooks/usePhoneAuthStatus';

export const ONBOARDING_SEEN_KEY = 'artiva_onboarding_seen_v1';

export function markOnboardingSeen() {
  try { window.localStorage.setItem(ONBOARDING_SEEN_KEY, '1'); } catch { /* storage unavailable */ }
}

export function hasSeenOnboarding() {
  try { return window.localStorage.getItem(ONBOARDING_SEEN_KEY) === '1'; } catch { return false; }
}

const TEAL = '#14B8C4';
const GOLD = '#F5B400';

function ToolPattern() {
  const icons = [Wrench, Hammer, Cog, House, Wrench, Cog, Hammer, Wrench];
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.05] text-white">
      {icons.map((Icon, i) => (
        <Icon
          key={i}
          className="absolute"
          style={{
            width: 72, height: 72,
            left: `${(i % 4) * 28 - 4}%`,
            top: `${Math.floor(i / 4) * 55 + 38}%`,
            transform: `rotate(${i * 37 - 40}deg)`,
          }}
        />
      ))}
    </div>
  );
}

function Dots({ active, onSelect, label }) {
  return (
    <div className="flex items-center justify-center gap-2" role="tablist" aria-label={label}>
      {[0, 1, 2].map((i) => (
        <button
          key={i}
          type="button"
          role="tab"
          aria-selected={active === i}
          aria-label={`${label} ${i + 1}`}
          onClick={() => onSelect(i)}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center"
        >
          <span
            className="onboard-dot block rounded-full"
            style={{
              width: active === i ? 26 : 8,
              height: 8,
              backgroundColor: active === i ? TEAL : 'rgba(255,255,255,0.35)',
            }}
          />
        </button>
      ))}
    </div>
  );
}

function NextButton({ onClick, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-bold text-white btn-press"
      style={{ background: 'linear-gradient(90deg,#0b5e6b,#0e7c8c)' }}
    >
      {label} <ArrowRight className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

export function OnboardingScreen({ onFinish }) {
  const { navigateTo, setUserRole, t } = useApp();
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const goTo = (target) => { setDirection(target >= step ? 1 : -1); setStep(target); };
  const [phoneAuthEnabled] = usePhoneAuthStatus();
  const touchX = useRef(null);

  const finish = useCallback((screen, params) => {
    markOnboardingSeen();
    if (onFinish) onFinish(screen, params);
    else if (screen) navigateTo(screen, params);
  }, [navigateTo, onFinish]);

  const next = () => goTo(Math.min(2, step + 1));
  const onTouchStart = (e) => { touchX.current = e.touches[0].clientX; };
  const onTouchEnd = (e) => {
    if (touchX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (dx < -48) next();
    else if (dx > 48) goTo(Math.max(0, step - 1));
  };

  return (
    <div
      className="relative min-h-screen overflow-hidden text-white"
      style={{ background: 'radial-gradient(120% 90% at 50% 0%, #07303a 0%, #04161d 55%, #02090d 100%)' }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <ToolPattern />
      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-md flex-col px-6 pb-10 pt-6">
        <div className="flex justify-end">
          <button type="button" onClick={() => finish('home')} className="min-h-[44px] px-3 py-2 text-sm font-medium text-white/90 hover:text-white">
            {t('onboarding.skip')}
          </button>
        </div>

        {step === 0 && (
          <section key={step} className={`flex flex-1 flex-col items-center justify-center text-center ${direction >= 0 ? 'onboard-next' : 'onboard-prev'}`}>
            <img src="/logo/artiva-mark-dark.png" alt="" className="h-auto w-40" />
            <h1 className="mt-2 font-['Outfit',sans-serif] text-6xl font-extrabold tracking-tight">Artiva</h1>
            <p className="mt-2 text-lg font-semibold" style={{ color: TEAL }}>{t('onboarding.tagline')}</p>
            <div aria-hidden="true" className="mt-6 flex items-center gap-2">
              <span className="h-px w-14" style={{ backgroundColor: GOLD }} />
              {[0, 1, 2].map((i) => (
                <span key={i} className="block h-2 w-2 rounded-full" style={{ backgroundColor: GOLD }} />
              ))}
              <span className="h-px w-14" style={{ backgroundColor: GOLD }} />
            </div>
            <p className="mt-8 text-xl font-bold">{t('onboarding.screen1Title')}</p>
            <p className="mt-1 text-base text-white/80">{t('onboarding.screen1Body')}</p>
            <div className="mt-10">
              <Dots active={step} onSelect={goTo} label={t('onboarding.stepLabel')} />
            </div>
            <div className="mt-8 w-full">
              <NextButton onClick={next} label={t('onboarding.next')} />
            </div>
          </section>
        )}

        {step === 1 && (
          <section key={step} className={`flex flex-1 flex-col ${direction >= 0 ? 'onboard-next' : 'onboard-prev'}`}>
            <h1 className="mt-4 text-center font-['Outfit',sans-serif] text-4xl font-extrabold leading-tight">
              {t('onboarding.screen2TitleA')}<br />
              <span style={{ color: TEAL }}>{t('onboarding.screen2TitleB')}</span>
            </h1>
            <p className="mx-auto mt-4 max-w-xs text-center text-[15px] leading-relaxed text-white/85">
              {t('onboarding.screen2Body')}
            </p>
            <div className="relative mx-auto mt-10 h-56 w-56 min-[400px]:h-64 min-[400px]:w-64">
              <div aria-hidden="true" className="absolute inset-4 rounded-full border border-dashed border-white/40" />
              <img src="/logo/artiva-mark-dark.png" alt="" className="absolute left-1/2 top-1/2 w-28 -translate-x-1/2 -translate-y-1/2" />
              <div className="absolute -left-4 top-6 flex w-20 flex-col items-center text-center">
                <ShieldCheck className="h-7 w-7" style={{ color: TEAL }} aria-hidden="true" />
                <span className="mt-1 text-xs font-medium leading-tight">{t('onboarding.verifiedArtisans')}</span>
              </div>
              <div className="absolute -right-4 top-6 flex w-20 flex-col items-center text-center">
                <Tag className="h-7 w-7" style={{ color: GOLD }} aria-hidden="true" />
                <span className="mt-1 text-xs font-medium leading-tight">{t('onboarding.fairPricing')}</span>
              </div>
              <div className="absolute -bottom-4 left-1/2 flex w-24 -translate-x-1/2 flex-col items-center text-center">
                <Lock className="h-7 w-7" style={{ color: GOLD }} aria-hidden="true" />
                <span className="mt-1 text-xs font-medium leading-tight">{t('onboarding.securePayments')}</span>
              </div>
            </div>
            <div className="mt-12 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3.5">
              <ShieldCheck className="h-8 w-8 shrink-0" style={{ color: TEAL }} aria-hidden="true" />
              <p className="text-sm leading-snug text-white/90">{t('onboarding.safetyCard')}</p>
            </div>
            <div className="mt-auto pt-8">
              <Dots active={step} onSelect={goTo} label={t('onboarding.stepLabel')} />
              <div className="mt-6">
                <NextButton onClick={next} label={t('onboarding.next')} />
              </div>
            </div>
          </section>
        )}

        {step === 2 && (
          <section key={step} className={`flex flex-1 flex-col ${direction >= 0 ? 'onboard-next' : 'onboard-prev'}`}>
            <h1 className="mt-8 text-center font-['Outfit',sans-serif] text-4xl font-extrabold leading-tight">
              {t('onboarding.screen3TitleA')}<br />
              <span style={{ color: TEAL }}>{t('onboarding.screen3TitleB')}</span>
            </h1>
            <p className="mx-auto mt-4 max-w-xs text-center text-[15px] leading-relaxed text-white/85">
              {t('onboarding.screen3Body')}
            </p>
            <button
              type="button"
              onClick={() => { setUserRole('client'); finish('signup'); }}
              className="mt-10 flex w-full items-center gap-4 rounded-3xl px-5 py-5 text-left btn-press"
              style={{ background: 'linear-gradient(90deg,#0b5e6b,#0e7c8c)' }}
            >
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-white/50">
                <Users className="h-7 w-7" aria-hidden="true" />
              </span>
              <span className="flex-1">
                <span className="block text-lg font-bold">{t('onboarding.getStarted')}</span>
                <span className="mt-0.5 block text-sm text-white/85">{t('onboarding.getStartedBody')}</span>
              </span>
              <ChevronRight className="h-6 w-6 shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => { setUserRole('artisan'); finish('artisan_signup'); }}
              className="mt-4 flex w-full items-center gap-4 rounded-3xl border px-5 py-5 text-left btn-press"
              style={{ borderColor: GOLD, backgroundColor: 'rgba(245,180,0,0.04)' }}
            >
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border" style={{ borderColor: GOLD, color: GOLD }}>
                <HardHat className="h-7 w-7" aria-hidden="true" />
              </span>
              <span className="flex-1">
                <span className="block text-lg font-bold" style={{ color: GOLD }}>{t('onboarding.imArtisan')}</span>
                <span className="mt-0.5 block text-sm text-white/85">{t('onboarding.imArtisanBody')}</span>
              </span>
              <ChevronRight className="h-6 w-6 shrink-0" style={{ color: GOLD }} aria-hidden="true" />
            </button>
            <div aria-hidden="true" className="mt-7 flex items-center gap-3 text-sm text-white/70">
              <span className="h-px flex-1 bg-white/20" />
              {t('onboarding.or')}
              <span className="h-px flex-1 bg-white/20" />
            </div>
            <button
              type="button"
              disabled={!phoneAuthEnabled}
              onClick={() => finish('auth', { routeParams: { initialMethod: 'phone' } })}
              className="mx-auto mt-5 flex items-center gap-2.5 rounded-full border border-white/40 px-5 py-3 font-semibold flex-wrap justify-center btn-press disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Phone className="h-5 w-5" aria-hidden="true" />
              {t('onboarding.continuePhone')}
              {!phoneAuthEnabled && (
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold uppercase tracking-wide">
                  {t('auth.comingSoon')}
                </span>
              )}
            </button>
            <div className="mt-auto pt-8">
              <Dots active={step} onSelect={goTo} label={t('onboarding.stepLabel')} />
              <p className="mt-6 text-center text-sm text-white/85">
                {t('auth.already')}{' '}
                <button type="button" onClick={() => finish('login')} className="font-semibold hover:underline" style={{ color: TEAL }}>
                  {t('common.login')}
                </button>
              </p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
