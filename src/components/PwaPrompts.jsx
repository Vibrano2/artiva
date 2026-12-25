import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { applyServiceWorkerUpdate } from '../pwa/registerServiceWorker';

const INSTALL_DISMISSED_KEY = 'artiva_install_dismissed_at';
const INSTALL_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000; // don't nag: 2 weeks

/**
 * PWA prompts: install (beforeinstallprompt, dismissible, snoozed),
 * service-worker update (user-triggered, never silent), and a global
 * offline banner. Offline actions are never queued or faked — screens
 * surface the failure with a retry (see OfflineBanner / errors.offlineAction).
 */
export function PwaPrompts() {
  const { t, currentScreen } = useApp();
  const [installEvent, setInstallEvent] = useState(null);
  const [updateReady, setUpdateReady] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);

  useEffect(() => {
    const onInstall = (event) => {
      event.preventDefault();
      let dismissedAt = 0;
      try { dismissedAt = Number(window.localStorage.getItem(INSTALL_DISMISSED_KEY) || 0); } catch { /* ignore */ }
      if (Date.now() - dismissedAt < INSTALL_SNOOZE_MS) return;
      setInstallEvent(event);
    };
    const onUpdate = () => setUpdateReady(true);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('beforeinstallprompt', onInstall);
    window.addEventListener('artiva:sw-update', onUpdate);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstall);
      window.removeEventListener('artiva:sw-update', onUpdate);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const dismissInstall = () => {
    try { window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now())); } catch { /* ignore */ }
    setInstallEvent(null);
  };

  const install = async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch { /* dismissed */ }
    dismissInstall();
  };

  // Never cover checkout with prompts.
  const inCheckout = currentScreen === 'checkout';

  return (
    <>
      {!online && (
        <div role="status" className="fixed top-0 inset-x-0 z-[70] bg-red-700 text-white px-4 py-2 text-center text-sm font-semibold flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4" aria-hidden="true" />
          <span>{t('common.offlineTitle')} — {t('errors.offlineAction')}</span>
        </div>
      )}

      {!inCheckout && updateReady && (
        <div role="status" className="fixed left-4 right-4 z-[65] max-w-md mx-auto bg-white rounded-2xl border border-slate-200 shadow-xl p-4 flex gap-3" style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
          <RefreshCw className="w-5 h-5 text-[#147A84] flex-shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[#0E3B40]">{t('common.updateTitle')}</p>
            <p className="text-xs text-slate-600 mt-0.5">{t('common.updateBody')}</p>
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                onClick={applyServiceWorkerUpdate}
                className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-lg btn-press"
              >
                {t('common.updateNow')}
              </button>
              <button
                type="button"
                onClick={() => setUpdateReady(false)}
                className="min-h-[44px] px-4 py-2 text-sm font-bold text-slate-600 rounded-lg hover:bg-slate-100 btn-press"
              >
                {t('common.later')}
              </button>
            </div>
          </div>
        </div>
      )}

      {!inCheckout && !updateReady && installEvent && (
        <div role="status" className="fixed left-4 right-4 z-[65] max-w-md mx-auto bg-white rounded-2xl border border-slate-200 shadow-xl p-4 flex gap-3" style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
          <Download className="w-5 h-5 text-[#147A84] flex-shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[#0E3B40]">{t('common.installTitle')}</p>
            <p className="text-xs text-slate-600 mt-0.5">{t('common.installBody')}</p>
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                onClick={install}
                className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-lg btn-press"
              >
                {t('common.install')}
              </button>
              <button
                type="button"
                onClick={dismissInstall}
                className="min-h-[44px] px-4 py-2 text-sm font-bold text-slate-600 rounded-lg hover:bg-slate-100 btn-press"
              >
                {t('common.notNow')}
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label={t('common.dismiss')}
            onClick={dismissInstall}
            className="touch-target text-slate-600 hover:text-slate-800 self-start"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
