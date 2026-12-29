import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Clock, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

/**
 * Prominent wallet credit card for client and artisan dashboards.
 * Credit only: referrals, refunds and promotions. There is no
 * card or bank transfer funding, and the copy says so plainly.
 * Balance is the real API value; loading and error states never
 * show a made up amount.
 */
export function WalletCreditCard({ variant = 'card' } = {}) {
  const { navigateTo, t } = useApp();
  const [wallet, setWallet] = useState(null);
  const [state, setState] = useState('loading');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const data = await ApiService.getMyWallet();
      setWallet(data);
      setState(data ? 'ready' : 'error');
    } catch {
      setWallet(null);
      setState('error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (variant === 'hero') {
    return (
      <button
        type="button"
        onClick={() => (state === 'error' ? load() : navigateTo('wallet'))}
        className="w-full bg-white/10 hover:bg-white/15 text-white p-3.5 rounded-2xl flex items-center justify-between gap-3 text-left btn-press border border-white/15"
        aria-label={t('dashboard.walletCredit')}
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className="p-2.5 bg-[#F5B700] rounded-xl shrink-0"><Wallet className="w-5 h-5 text-[#0E3B40]" /></span>
          <span className="min-w-0">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-[#F5B700]">{t('dashboard.walletCredit')}</span>
            <span className="block text-xl font-extrabold font-['Outfit',sans-serif] leading-tight">
              {state === 'loading' ? t('dashboard.walletLoadingBalance') : state === 'error' ? t('dashboard.walletBalanceUnavailable') : formatKobo(wallet?.available_kobo)}
            </span>
          </span>
        </span>
        <ChevronRight className="w-5 h-5 shrink-0 text-[#F5B700]" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => (state === 'error' ? load() : navigateTo('wallet'))}
      className="w-full bg-[#0E3B40] text-white p-6 rounded-[2rem] shadow-card border border-white/10 border-l-8 border-l-[#F5B700] flex items-center justify-between gap-3 text-left btn-press"
      aria-label={t('dashboard.walletCredit')}
    >
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#F5B700]">
          <Wallet className="w-4 h-4" /> {t('dashboard.walletCredit')}
        </span>
        <span className="block text-4xl font-extrabold font-['Outfit',sans-serif] mt-1">
          {state === 'loading'
            ? t('dashboard.walletLoadingBalance')
            : state === 'error'
              ? t('dashboard.walletBalanceUnavailable')
              : formatKobo(wallet?.available_kobo)}
        </span>
        <span className="block text-xs text-teal-100 mt-1">
          {t('dashboard.walletCreditSub')}
        </span>
        {state === 'ready' && wallet?.expiring_soon_kobo > 0 && (
          <span className="flex items-center gap-1 text-xs text-amber-200 font-semibold mt-1">
            <Clock className="w-3.5 h-3.5" />
            {t('dashboard.walletExpiringSoon', { amount: formatKobo(wallet.expiring_soon_kobo) })}
          </span>
        )}
      </span>
      <ChevronRight className="w-5 h-5 shrink-0 text-teal-200" />
    </button>
  );
}
