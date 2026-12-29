import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, Building2, Clock, Gift, History, Info, Landmark, Lock, RotateCcw, Wallet } from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo, formatNaira } from '../services';

const TYPE_LABELS = {
  credit: 'Credit added',
  refund_credit: 'Refund to wallet',
  debit: 'Used at checkout',
  reservation: 'Reserved for checkout',
  reservation_release: 'Reservation released',
  expire: 'Credit expired',
  withdrawal: 'Withdrawal paid',
  withdrawal_reservation: 'Withdrawal requested',
  withdrawal_release: 'Withdrawal credit returned',
};

const SOURCE_LABELS = {
  admin_grant: 'Artiva credit (spend-only)',
  referral_reward: 'Referral reward',
  refund: 'Refund',
  guarantee_claim: 'Guarantee claim',
  checkout: 'Checkout',
  withdrawal: 'Withdrawal',
};

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function WalletScreen() {
  const { currentUser, showToast, t } = useApp();
  const [wallet, setWallet] = useState(null);
  const [earnings, setEarnings] = useState(null);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [amount, setAmount] = useState('');
  const [bankForm, setBankForm] = useState({ accountNumber: '', bankCode: '' });
  const [busy, setBusy] = useState(false);
  const isArtisan = currentUser?.role === 'artisan';

  const load = useCallback(async (page = 1) => {
    if (page === 1) setLoading(true); else setLoadingMore(true);
    setError(null);
    try {
      const [walletData, history, earningsData] = await Promise.all([
        page === 1 ? ApiService.getMyWallet() : Promise.resolve(null),
        ApiService.getWalletHistory({ page, limit: 20 }),
        page === 1 && isArtisan ? ApiService.getMyEarnings().catch(() => null) : Promise.resolve(null),
      ]);
      if (walletData) setWallet(walletData);
      if (earningsData) setEarnings(earningsData);
      setRows((prev) => (page === 1 ? history.rows : [...prev, ...history.rows]));
      setPagination(history.pagination);
    } catch (err) {
      setError(err?.message || t('dashboard.walletLoadError'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [isArtisan, t]);

  useEffect(() => { load(1); }, [load]);

  const backTo = isArtisan ? 'artisan_dash' : 'client_dash';
  const bank = wallet?.bank;
  const withdrawable = wallet?.withdrawable_kobo || 0;

  const statusLabel = (status) => ({
    pending_approval: t('dashboard.withdrawStatusPending'),
    paid: t('dashboard.withdrawStatusPaid'),
    approved_test_no_transfer: t('dashboard.withdrawStatusTest'),
    rejected: t('dashboard.withdrawStatusRejected'),
    failed: t('dashboard.withdrawStatusFailed'),
    transfer_pending: t('dashboard.withdrawStatusTransferPending'),
  }[status] || status);

  const saveBank = async () => {
    setBusy(true);
    try {
      await ApiService.registerWalletBank(bankForm);
      showToast(t('dashboard.withdrawBank'), 'success');
      await load(1);
    } catch (err) {
      showToast(err?.message || t('dashboard.walletLoadError'), 'error');
    } finally { setBusy(false); }
  };

  const requestWithdraw = async () => {
    const naira = Number(amount);
    if (!Number.isFinite(naira) || naira <= 0) {
      showToast(t('dashboard.withdrawAmount'), 'error');
      return;
    }
    setBusy(true);
    try {
      await ApiService.requestWithdrawal({
        amountKobo: Math.round(naira * 100),
        idempotencyKey: `${Date.now()}-${Math.round(naira * 100)}`,
      });
      setAmount('');
      showToast(t('dashboard.withdrawPending'), 'success');
      await load(1);
    } catch (err) {
      showToast(err?.message || t('dashboard.walletLoadError'), 'error');
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('dashboard.walletCredit')} backTo={backTo} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-4 motion-stagger">
        {loading ? (
          <SkeletonLoader type="metrics" />
        ) : error ? (
          <div role="alert" className="bg-white p-4 rounded-2xl border border-red-200 text-sm text-red-700 space-y-2">
            <p>{error}</p>
            <button type="button" onClick={() => load(1)} className="btn-primary">
              {t('dashboard.walletTryAgain')}
            </button>
          </div>
        ) : (
          <>
            <section className="bg-[#0E3B40] text-white p-6 rounded-[2rem] shadow-card space-y-4 border-l-8 border-l-[#F5B700]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#F5B700]">
                    <Wallet className="w-4 h-4" /> {t('dashboard.walletAvailableCredit')}
                  </p>
                  <p className="text-4xl font-extrabold font-['Outfit',sans-serif] mt-1">
                    {formatKobo(wallet?.available_kobo)}
                  </p>
                  <p className="text-xs text-teal-100 mt-1">{t('dashboard.walletApplyCheckout')}</p>
                </div>
                <span className="p-3 bg-[#F5B700] rounded-2xl shrink-0">
                  <Wallet className="w-6 h-6 text-[#0E3B40]" />
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white/10 rounded-2xl p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-teal-200">{t('dashboard.withdrawableCredit')}</p>
                  <p className="text-lg font-extrabold">{formatKobo(withdrawable)}</p>
                </div>
                <div className="bg-white/10 rounded-2xl p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-teal-200">{t('dashboard.spendOnlyCredit')}</p>
                  <p className="text-lg font-extrabold">{formatKobo(wallet?.spend_only_kobo)}</p>
                </div>
              </div>
              {wallet?.reserved_kobo > 0 && (
                <p className="text-xs text-amber-200 font-semibold">
                  {t('dashboard.walletReserved', { amount: formatKobo(wallet.reserved_kobo) })}
                </p>
              )}
              {wallet?.expiring_soon_kobo > 0 && (
                <p className="flex items-center gap-1 text-xs text-amber-200 font-semibold">
                  <Clock className="w-3.5 h-3.5" />
                  {t('dashboard.walletExpiresBy', {
                    amount: formatKobo(wallet.expiring_soon_kobo),
                    date: formatDate(wallet.next_expiry_at),
                  })}
                </p>
              )}
            </section>

            {isArtisan && earnings && (
              <section className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-card space-y-3">
                <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                  <Landmark className="w-5 h-5 text-[#147A84]" /> {t('dashboard.earnings')}
                </h2>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-amber-50 rounded-2xl p-3">
                    <Lock className="w-4 h-4 mx-auto text-amber-700" />
                    <p className="text-[11px] font-bold text-amber-900 mt-1">{t('dashboard.heldInEscrow')}</p>
                    <p className="font-extrabold text-[#0E3B40]">{formatNaira(earnings.held_in_escrow)}</p>
                  </div>
                  <div className="bg-sky-50 rounded-2xl p-3">
                    <Clock className="w-4 h-4 mx-auto text-sky-700" />
                    <p className="text-[11px] font-bold text-sky-900 mt-1">{t('dashboard.pendingPayout')}</p>
                    <p className="font-extrabold text-[#0E3B40]">{formatNaira(earnings.pending_execution)}</p>
                  </div>
                  <div className="bg-emerald-50 rounded-2xl p-3">
                    <ArrowDownToLine className="w-4 h-4 mx-auto text-emerald-700" />
                    <p className="text-[11px] font-bold text-emerald-900 mt-1">{t('dashboard.releasedTotal')}</p>
                    <p className="font-extrabold text-[#0E3B40]">{formatNaira(earnings.total_earned)}</p>
                  </div>
                </div>
                <p className="text-xs text-slate-600">{t('dashboard.earningsAutoPayout')}</p>
                {bank && (
                  <p className="text-xs font-semibold text-[#0E3B40]">
                    {t('dashboard.withdrawBank')}: {bank.account_name || ''} ••••{bank.account_number_last4}
                  </p>
                )}
              </section>
            )}

            <section className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-card space-y-3">
              <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                <ArrowDownToLine className="w-5 h-5 text-[#147A84]" /> {t('dashboard.withdraw')}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">{t('dashboard.withdrawRules')}</p>
              <p className="flex gap-2 text-xs font-semibold text-[#0E5C63] bg-[#E8F5F6] rounded-2xl p-3">
                <Info className="w-4 h-4 shrink-0" /> {t('dashboard.walletNoFunding')}
              </p>
              {bank?.bank_verified ? (
                <>
                  <p className="flex items-center gap-2 text-sm font-semibold text-[#0E3B40]">
                    <Building2 className="w-4 h-4 text-[#147A84]" />
                    {bank.account_name || t('dashboard.withdrawBank')} ••••{bank.account_number_last4}
                  </p>
                  <label className="field-label" htmlFor="withdraw-amount">{t('dashboard.withdrawAmount')}</label>
                  <input
                    id="withdraw-amount"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="input-field"
                  />
                  <button
                    type="button"
                    disabled={busy || withdrawable <= 0}
                    onClick={requestWithdraw}
                    className="btn-primary w-full disabled:opacity-50"
                  >
                    {t('dashboard.withdrawRequest')} ({formatKobo(withdrawable)})
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-600">{t('dashboard.withdrawNoBank')}</p>
                  <label className="field-label" htmlFor="bank-account">{t('dashboard.withdrawBankAccountNumber')}</label>
                  <input
                    id="bank-account"
                    inputMode="numeric"
                    maxLength={10}
                    value={bankForm.accountNumber}
                    onChange={(e) => setBankForm((p) => ({ ...p, accountNumber: e.target.value.replace(/\D/g, '') }))}
                    className="input-field"
                  />
                  <label className="field-label" htmlFor="bank-code">{t('dashboard.withdrawBankCode')}</label>
                  <input
                    id="bank-code"
                    inputMode="numeric"
                    value={bankForm.bankCode}
                    onChange={(e) => setBankForm((p) => ({ ...p, bankCode: e.target.value.trim() }))}
                    className="input-field"
                  />
                  <button type="button" disabled={busy} onClick={saveBank} className="btn-primary w-full disabled:opacity-50">
                    {t('dashboard.withdrawSaveBank')}
                  </button>
                </>
              )}
              <p className="text-[11px] text-slate-500">{t('dashboard.withdrawTestMode')}</p>
              {wallet?.withdrawals?.length > 0 && (
                <div className="space-y-2 pt-1">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">{t('dashboard.withdrawHistory')}</h3>
                  {wallet.withdrawals.map((w) => (
                    <div key={w.id} className="flex items-center justify-between gap-3 text-sm border-t border-slate-100 pt-2">
                      <span>
                        <span className="block font-semibold text-[#0E3B40]">{formatKobo(w.amount_kobo)}</span>
                        <span className="block text-[11px] text-slate-500">{formatDate(w.created_at)} · ••••{w.bank?.account_number_last4 || ''}</span>
                      </span>
                      <span className="text-xs font-bold text-[#147A84] text-right">{statusLabel(w.status)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-card space-y-1">
              <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                <Gift className="w-5 h-5 text-[#147A84]" /> {t('dashboard.walletSourcesTitle')}
              </h2>
              <p className="text-xs text-slate-700 leading-relaxed">{t('dashboard.walletSourcesBody')}</p>
            </section>

            {wallet?.lots?.length > 0 && (
              <section className="card-surface p-5 space-y-2">
                <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                  <Gift className="w-5 h-5 text-[#147A84]" /> {t('dashboard.walletYourCredits')}
                </h2>
                {wallet.lots.map((lot) => (
                  <div key={lot.id} className="flex items-center justify-between gap-3 text-sm border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                    <span>
                      <span className="block font-semibold text-[#0E3B40]">
                        {SOURCE_LABELS[lot.source] || lot.reason || 'Credit'}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        {lot.withdrawable ? t('dashboard.withdrawableCredit') : t('dashboard.spendOnlyCredit')}
                        {' · '}{t('dashboard.walletExpires', { date: formatDate(lot.expires_at) })}
                        {lot.reserved_kobo > 0 ? ` · ${formatKobo(lot.reserved_kobo)} reserved` : ''}
                      </span>
                    </span>
                    <span className="font-extrabold text-[#0E3B40]">{formatKobo(lot.available_kobo)}</span>
                  </div>
                ))}
              </section>
            )}

            <section className="card-surface p-5 space-y-2">
              <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                <History className="w-5 h-5 text-[#147A84]" /> {t('dashboard.walletHistory')}
              </h2>
              {rows.length === 0 ? (
                <p className="text-sm text-slate-500">{t('dashboard.walletEmpty')}</p>
              ) : rows.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-3 text-sm border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                  <span className="min-w-0">
                    <span className="block font-semibold text-[#0E3B40]">{TYPE_LABELS[row.type] || row.type}</span>
                    <span className="block text-[11px] text-slate-500 truncate">
                      {row.reason || SOURCE_LABELS[row.source] || ''} · {formatDate(row.created_at)}
                    </span>
                  </span>
                  <span className={`font-extrabold shrink-0 ${row.signed_kobo > 0 ? 'text-emerald-700' : row.signed_kobo < 0 ? 'text-red-700' : 'text-slate-500'}`}>
                    {row.signed_kobo > 0 ? '+' : row.signed_kobo < 0 ? '-' : ''}{formatKobo(row.amount_kobo)}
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
                  <RotateCcw className="w-4 h-4" /> {loadingMore ? t('common.loading') : t('dashboard.walletLoadMore')}
                </button>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
