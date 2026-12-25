import React from 'react';
import { useApp } from '../context/AppContext';
import { WifiOff, RefreshCw } from 'lucide-react';

export function OfflineBanner({ onRetry }) {
  const { isOffline, setIsOffline, showToast, t } = useApp();

  if (!isOffline) return null;

  const handleRetry = () => {
    if (navigator.onLine === false) {
      // Honest: still offline, nothing was submitted or queued.
      showToast(t('errors.offlineAction'), 'error');
      return;
    }
    setIsOffline(false);
    showToast(t('common.onlineBack'), 'success');
    if (onRetry) onRetry();
  };

  return (
    <div className="bg-red-600 text-white px-4 py-3 shadow-md animate-slide-up">
      <div className="max-w-md mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <WifiOff className="w-5 h-5 flex-shrink-0 animate-pulse" />
          <div>
            <p className="text-xs font-bold leading-tight uppercase tracking-wider text-red-100">
              {t('common.offlineTitle')}
            </p>
            <p className="text-xs text-white/90">
              {t('common.offlineBody')}
            </p>
          </div>
        </div>

        <button
          onClick={handleRetry}
          className="min-h-[44px] px-4 py-1.5 bg-white text-red-700 text-sm font-bold rounded-lg hover:bg-red-50 flex items-center gap-1.5 transition-all btn-press shadow-xs flex-shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {t('common.retry')}
        </button>
      </div>
    </div>
  );
}
