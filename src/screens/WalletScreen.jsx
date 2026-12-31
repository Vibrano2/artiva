import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowDownToLine, ArrowUpRight, Building2, Clock, Gift, History, Landmark, Lock, Plus, RotateCcw, ShieldCheck, Sparkles, Wallet, Wrench, Zap } from 'lucide-react';
import { Header } from '../components/Header';
import { BankAccountFields, bankFieldsReady } from '../components/BankAccountFields';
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
  deposit: 'Wallet deposit',
};

const SOURCE_LABELS = {
  admin_grant: 'Artiva credit (spend-only)',
  referral_reward: 'Referral reward',
  refund: 'Refund',
  guarantee_claim: 'Guarantee claim',
  deposit: 'Wallet deposit',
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
  const { currentUser, routeParams, showToast, t } = useApp();
  const [wallet, setWallet] = useState(null);
  const [earnings, setEarnings] = useState(null);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [amount, setAmount] = useState('');
  const [fundAmount, setFundAmount] = useState('');
  const [fundEmail, setFundEmail] = useState('');
  const [fundBusy, setFundBusy] = useState(false);
  const [bankForm, setBankForm] = useState({ accountNumber: '', bankCode: '', accountName: '', confirmed: false, otpCode: '' });
  const [banks, setBanks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [editingBank, setEditingBank] = useState(false);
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
  useEffect(() => { if (currentUser?.email) setFundEmail((prev) => prev || currentUser.email); }, [currentUser?.email]);
  useEffect(() => { ApiService.getBanks().then(setBanks).catch(() => setBanks([])); }, []);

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
      setEditingBank(false);
      setBankForm({ accountNumber: '', bankCode: '', accountName: '', confirmed: false, otpCode: '' });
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

  const fundWallet = async () => {
    const naira = Number(fundAmount);
    const minKobo = wallet?.deposit?.min_kobo || 10000;
    if (!Number.isFinite(naira) || Math.round(naira * 100) < minKobo) {
      showToast(t('dashboard.fundMin', { amount: formatKobo(minKobo) }), 'error');
      return;
    }
    const receiptEmail = fundEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receiptEmail)) {
      showToast(t('dashboard.fundEmailError'), 'error');
      document.getElementById('fund-email')?.focus();
      return;
    }
    setFundBusy(true);
    try {
      const deposit = await ApiService.initializeWalletDeposit({
        amountKobo: Math.round(naira * 100),
        idempotencyKey: `${Date.now()}-${Math.round(naira * 100)}`,
        email: receiptEmail,
      });
      if (deposit?.authorization_url) {
        window.location.assign(deposit.authorization_url);
        return;
      }
      showToast(t('dashboard.walletLoadError'), 'error');
    } catch (err) {
      showToast(err?.message || t('dashboard.walletLoadError'), 'error');
    } finally { setFundBusy(false); }
  };

  // Fund/Withdraw scroll within this screen. They must not be hash
  // anchors: a hash navigation can reload the SPA in some mobile
  // browsers/WebViews, re-booting it on whatever pathname is in the
  // address bar (owner bug 2026-12-29: Fund landed on the catalogue).
  const scrollToSection = (id, focusId) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (focusId) {
      window.setTimeout(() => document.getElementById(focusId)?.focus({ preventScroll: true }), 450);
    }
  };

  // Arriving with a section target (dashboard Fund tap, or a legacy
  // /wallet#fund-wallet link) opens that section directly once loaded.
  useEffect(() => {
    if (loading || error) return;
    const hashSection = window.location.hash === '#fund-wallet'
      ? 'fund'
      : window.location.hash === '#withdraw-wallet' ? 'withdraw' : null;
    const section = routeParams?.section || hashSection;
    if (hashSection) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    }
    if (section === 'fund') scrollToSection('fund-wallet', 'fund-amount');
    else if (section === 'withdraw') scrollToSection('withdraw-wallet');
  }, [loading, error, routeParams?.section]);

  const depositStatusLabel = (status) => ({
    pending: t('dashboard.depositPending'),
    success: t('dashboard.depositSuccess'),
    failed: t('dashboard.depositFailed'),
  }[status] || status);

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
            <section className="bg-[#0E3B40] text-white p-6 rounded-[2rem] shadow-card space-y-4 relative overflow-hidden border border-white/10">
              <div aria-hidden="true" className="absolute -top-12 -right-12 w-44 h-44 bg-[#147A84] rounded-full pointer-events-none" />
              <div aria-hidden="true" className="absolute top-28 -right-6 w-20 h-20 bg-[#F5B700]/30 rounded-full pointer-events-none" />
              <div aria-hidden="true" className="absolute -bottom-14 left-20 w-32 h-32 bg-white/10 rounded-full pointer-events-none" />
              <div aria-hidden="true" className="absolute right-5 top-24 hidden sm:flex gap-2 pointer-events-none">
                <span className="p-2 bg-white/10 rounded-xl"><Wrench className="w-4 h-4 text-[#F5B700]" /></span>
                <span className="p-2 bg-white/10 rounded-xl"><Zap className="w-4 h-4 text-[#F5B700]" /></span>
                <span className="p-2 bg-white/10 rounded-xl"><ShieldCheck className="w-4 h-4 text-[#F5B700]" /></span>
              </div>
              <div className="relative flex items-start justify-between gap-3">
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
              <div className="relative grid grid-cols-2 gap-3">
                <div className="bg-white/10 rounded-2xl p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-teal-200">{t('dashboard.withdrawableCredit')}</p>
                  <p className="text-lg font-extrabold">{formatKobo(withdrawable)}</p>
                </div>
                <div className="bg-white/10 rounded-2xl p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-teal-200">{t('dashboard.spendOnlyCredit')}</p>
                  <p className="text-lg font-extrabold">{formatKobo(wallet?.spend_only_kobo)}</p>
                </div>
              </div>
              <div className="relative flex gap-2">
                <button type="button" onClick={() => scrollToSection('fund-wallet', 'fund-amount')} className="flex-1 min-h-[48px] px-4 py-3 bg-[#F5B700] hover:bg-[#FFC61A] text-[#0E3B40] font-extrabold text-sm rounded-2xl flex items-center justify-center gap-2 btn-press">
                  <Plus className="w-4 h-4 stroke-[3]" /> {t('dashboard.fundWallet')}
                </button>
                <button type="button" onClick={() => scrollToSection('withdraw-wallet')} className="flex-1 min-h-[48px] px-4 py-3 bg-white hover:bg-teal-50 text-[#0E3B40] font-extrabold text-sm rounded-2xl flex items-center justify-center gap-2 btn-press">
                  <ArrowUpRight className="w-4 h-4" /> {t('dashboard.withdraw')}
                </button>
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
                    {bank.account_name || t('dashboard.withdrawBank')}{bank.bank_name ? ` · ${bank.bank_name}` : ''} ••••{bank.account_number_last4}
                  </p>
                )}
              </section>
            )}

            <section id="fund-wallet" className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-card space-y-3 border-t-8 border-t-[#F5B700] scroll-mt-24">
              <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                <span className="p-2 bg-[#F5B700] rounded-xl"><Plus className="w-5 h-5 text-[#0E3B40]" /></span>
                {t('dashboard.fundWallet')}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">{t('dashboard.fundRules')}</p>
              <p className="text-[11px] font-bold text-[#147A84]">{t('dashboard.fundQuick')}</p>
              <div className="flex flex-wrap gap-2">
                {[1000, 5000, 10000, 20000, 50000].map((n) => (
                  <button key={n} type="button" onClick={() => setFundAmount(String(n))}
                    aria-pressed={fundAmount === String(n)}
                    className={`min-h-[44px] px-3.5 py-2 rounded-full text-xs font-extrabold btn-press border ${fundAmount === String(n) ? 'bg-[#F5B700] text-[#0E3B40] border-[#F5B700]' : 'bg-[#E8F5F6] text-[#0E5C63] border-teal-100'}`}>
                    {formatKobo(n * 100)}
                  </button>
                ))}
              </div>
              <label className="field-label" htmlFor="fund-email">{t('dashboard.fundReceiptEmail')}</label>
              <input id="fund-email" type="email" autoComplete="email" value={fundEmail}
                onChange={(e) => setFundEmail(e.target.value)}
                placeholder="you@example.com" className="input-field" />
              <p className="text-[11px] text-slate-500">{t('dashboard.fundReceiptEmailHint')}</p>
              <label className="field-label" htmlFor="fund-amount">{t('dashboard.fundAmount')}</label>
              <input id="fund-amount" inputMode="decimal" value={fundAmount}
                onChange={(e) => setFundAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder="0" className="input-field" />
              <button type="button" disabled={fundBusy} onClick={fundWallet}
                className="btn-brand-yellow w-full disabled:opacity-50 font-extrabold">
                {fundBusy ? t('common.loading') : t('dashboard.fundNow')}
              </button>
              {wallet?.deposit?.test_mode && (
                <p className="text-[11px] text-slate-500">{t('dashboard.fundTestMode')}</p>
              )}
              {wallet?.deposits?.length > 0 && (
                <div className="space-y-2 pt-1">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">{t('dashboard.depositHistory')}</h3>
                  {wallet.deposits.slice(0, 5).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 text-sm border-t border-slate-100 pt-2">
                      <span className="flex items-center gap-2">
                        <span className="p-2 bg-[#FFF3CC] rounded-xl"><ArrowDownLeft className="w-4 h-4 text-[#8A6500]" /></span>
                        <span>
                          <span className="block font-semibold text-[#0E3B40]">{formatKobo(d.amount_kobo)}</span>
                          <span className="block text-[11px] text-slate-500">{formatDate(d.created_at)}{d.test_mode ? ' · Test' : ''}</span>
                        </span>
                      </span>
                      <span className="text-xs font-bold text-[#147A84]">{depositStatusLabel(d.status)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section id="withdraw-wallet" className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-card space-y-3 scroll-mt-24">
              <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                <ArrowDownToLine className="w-5 h-5 text-[#147A84]" /> {t('dashboard.withdraw')}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">{t('dashboard.withdrawRules')}</p>
              {bank?.bank_verified && !editingBank ? (
                <>
                  <p className="flex items-center gap-2 text-sm font-semibold text-[#0E3B40]">
                    <Building2 className="w-4 h-4 text-[#147A84]" />
                    {bank.account_name || t('dashboard.withdrawBank')}{bank.bank_name ? ` · ${bank.bank_name}` : ''} ••••{bank.account_number_last4}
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
                  <button type="button" onClick={() => setEditingBank(true)} className="btn-secondary w-full">
                    {t('dashboard.withdrawChangeBank')}
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-600">{t('dashboard.withdrawNoBank')}</p>
                  <BankAccountFields
                    idPrefix="wallet-bank"
                    banks={banks}
                    value={bankForm}
                    onChange={setBankForm}
                    onSendOtp={async () => {
                      try {
                        await ApiService.requestWalletBankOtp();
                        showToast(t('dashboard.withdrawBankOtpSend'), 'success');
                      } catch (err) {
                        showToast(err?.message || t('dashboard.walletLoadError'), 'error');
                      }
                    }}
                    labels={{
                      accountNumber: t('dashboard.withdrawBankAccountNumber'),
                      accountName: t('dashboard.withdrawAccountName'),
                      bank: t('dashboard.withdrawBankLabel'),
                      searchBank: t('dashboard.withdrawSearchBank'),
                      chooseBank: t('dashboard.withdrawSelectBank'),
                      namePlaceholder: t('dashboard.withdrawNamePlaceholder'),
                      nameHint: t('dashboard.withdrawNameHint'),
                      checkingName: t('dashboard.withdrawCheckingName'),
                      confirmName: t('dashboard.withdrawConfirmName'),
                      nameError: t('dashboard.withdrawNameError'),
                      retry: t('dashboard.withdrawRetry'),
                      otpCode: t('dashboard.withdrawBankOtpCode'),
                      otpHint: t('dashboard.withdrawBankOtpHint'),
                      otpSend: t('dashboard.withdrawBankOtpSend'),
                    }}
                  />
                  <button type="button" disabled={busy || !bankFieldsReady(bankForm)} onClick={saveBank} className="btn-primary w-full disabled:opacity-50">
                    {t('dashboard.withdrawSaveBank')}
                  </button>
                  {bank?.bank_verified && (
                    <button type="button" onClick={() => setEditingBank(false)} className="btn-secondary w-full">
                      {t('common.cancel')}
                    </button>
                  )}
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
                <div className="text-center py-6 space-y-2">
                  <span className="inline-flex p-4 bg-[#FFF3CC] rounded-full"><Sparkles className="w-7 h-7 text-[#8A6500]" /></span>
                  <p className="text-sm font-bold text-[#0E3B40]">{t('dashboard.walletEmpty')}</p>
                  <button type="button" onClick={() => scrollToSection('fund-wallet', 'fund-amount')} className="inline-flex btn-brand-yellow font-extrabold">{t('dashboard.fundWallet')}</button>
                </div>
              ) : rows.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-3 text-sm border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                  <span className={`p-2.5 rounded-xl shrink-0 ${row.signed_kobo > 0 ? 'bg-emerald-50' : row.signed_kobo < 0 ? 'bg-red-50' : 'bg-slate-100'}`}>
                    {row.signed_kobo > 0
                      ? <ArrowDownLeft className="w-4 h-4 text-emerald-700" />
                      : <ArrowUpRight className="w-4 h-4 text-slate-600" />}
                  </span>
                  <span className="min-w-0 flex-1">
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
