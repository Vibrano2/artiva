import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Gift, History, RotateCcw, Wallet } from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

const TYPE_LABELS = {
  credit: 'Credit added',
  refund_credit: 'Refund to wallet',
  debit: 'Used at checkout',
  reservation: 'Reserved for checkout',
  reservation_release: 'Reservation released',
  expire: 'Credit expired',
};

const SOURCE_LABELS = {
  admin_grant: 'Artiva credit',
  referral_reward: 'Referral reward',
  refund: 'Refund',
  checkout: 'Checkout',
};

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function WalletScreen() {
  const { currentUser, t } = useApp();
  const [wallet, setWallet] = useState(null);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async (page = 1) => {
    if (page === 1) setLoading(true); else setLoadingMore(true);
    setError(null);
    try {
      const [walletData, history] = await Promise.all([
        page === 1 ? ApiService.getMyWallet() : Promise.resolve(null),
        ApiService.getWalletHistory({ page, limit: 20 }),
      ]);
      if (walletData) setWallet(walletData);
      setRows((prev) => (page === 1 ? history.rows : [...prev, ...history.rows]));
      setPagination(history.pagination);
    } catch (err) {
      setError(err?.message || 'Wallet could not be loaded.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => { load(1); }, [load]);

  const backTo = currentUser?.role === 'artisan' ? 'artisan_dash' : 'client_dash';

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('dashboard.wallet')} backTo={backTo} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-4">
        {loading ? (
          <SkeletonLoader type="metrics" />
        ) : error ? (
          <div role="alert" className="bg-white p-4 rounded-2xl border border-red-200 text-sm text-red-700 space-y-2">
            <p>{error}</p>
            <button type="button" onClick={() => load(1)} className="px-3 py-1.5 bg-[#147A84] text-white font-bold rounded-xl">
              Try again
            </button>
          </div>
        ) : (
          <>
            <section className="bg-[#0E3B40] text-white p-6 rounded-3xl space-y-1">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-teal-200">
                <Wallet className="w-4 h-4" /> Available credit
              </p>
              <p className="text-3xl font-extrabold font-['Outfit',sans-serif]">
                {formatKobo(wallet?.available_kobo)}
              </p>
              <p className="text-xs text-teal-100">
                Apply it at checkout to reduce what you pay by card.
              </p>
              {wallet?.reserved_kobo > 0 && (
                <p className="text-xs text-amber-200 font-semibold">
                  {formatKobo(wallet.reserved_kobo)} reserved in an open checkout.
                </p>
              )}
              {wallet?.expiring_soon_kobo > 0 && (
                <p className="flex items-center gap-1 text-xs text-amber-200 font-semibold">
                  <Clock className="w-3.5 h-3.5" />
                  {formatKobo(wallet.expiring_soon_kobo)} expires by {formatDate(wallet.next_expiry_at)}.
                </p>
              )}
            </section>

            {wallet?.lots?.length > 0 && (
              <section className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
                <h2 className="flex items-center gap-2 font-bold text-sm text-[#0E3B40]">
                  <Gift className="w-4 h-4 text-[#147A84]" /> Your credits
                </h2>
                {wallet.lots.map((lot) => (
                  <div key={lot.id} className="flex items-center justify-between gap-3 text-sm border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                    <span>
                      <span className="block font-semibold text-[#0E3B40]">
                        {SOURCE_LABELS[lot.source] || lot.reason || 'Credit'}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Expires {formatDate(lot.expires_at)}
                        {lot.reserved_kobo > 0 ? ` · ${formatKobo(lot.reserved_kobo)} reserved` : ''}
                      </span>
                    </span>
                    <span className="font-extrabold text-[#0E3B40]">{formatKobo(lot.available_kobo)}</span>
                  </div>
                ))}
              </section>
            )}

            <section className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
              <h2 className="flex items-center gap-2 font-bold text-sm text-[#0E3B40]">
                <History className="w-4 h-4 text-[#147A84]" /> History
              </h2>
              {rows.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No wallet activity yet. Credits from referrals, refunds or Artiva promotions will appear here.
                </p>
              ) : rows.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-3 text-sm border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                  <span className="min-w-0">
                    <span className="block font-semibold text-[#0E3B40]">
                      {TYPE_LABELS[row.type] || row.type}
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate">
                      {row.reason || SOURCE_LABELS[row.source] || ''} · {formatDate(row.created_at)}
                    </span>
                  </span>
                  <span className={`font-extrabold shrink-0 ${row.signed_kobo > 0 ? 'text-emerald-700' : row.signed_kobo < 0 ? 'text-red-700' : 'text-slate-500'}`}>
                    {row.signed_kobo > 0 ? '+' : row.signed_kobo < 0 ? '−' : ''}{formatKobo(row.amount_kobo)}
                  </span>
                </div>
              ))}
              {pagination && pagination.page < pagination.total_pages && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => load(pagination.page + 1)}
                  className="w-full py-2.5 bg-[#E8F5F6] text-[#0E5C63] text-sm font-extrabold rounded-xl disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" /> {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
