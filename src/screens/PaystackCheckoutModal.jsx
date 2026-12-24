import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Lock, ShieldCheck, Tag, Wallet, X } from 'lucide-react';
import { Header } from '../components/Header';
import { OfflineBanner } from '../components/OfflineBanner';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

export function PaystackCheckoutModal({ job, artisan }) {
  const {
    activeJob,
    activeArtisan,
    activeMatchId,
    setActiveMatchId,
    currentUser,
    navigateTo,
    showToast,
    t,
    formatCurrency,
  } = useApp();
  const targetJob = job || activeJob;
  const targetArtisan = artisan || activeArtisan;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Paystack needs a receipt email; phone-only accounts may not have one.
  // Not required when wallet/promo cover the full amount.
  const [email, setEmail] = useState(currentUser?.email || '');
  const [wallet, setWallet] = useState(null);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(null); // { code, discount_kobo }
  const [promoBusy, setPromoBusy] = useState(false);
  const [useWallet, setUseWallet] = useState(false);
  const [walletAmount, setWalletAmount] = useState(''); // naira, blank = use max
  const [preview, setPreview] = useState(null);
  const [guarantee, setGuarantee] = useState(null);

  const jobValueKobo = Math.round(Number(targetJob?.budget || 0) * 100);
  // Guarantee levy line only when the server says the fund is active;
  // the server preview breakdown is authoritative once loaded.
  const localLevyKobo = guarantee?.active
    ? Math.round((jobValueKobo * guarantee.levy_percent) / 100) : 0;
  const guaranteeLevyKobo = preview?.breakdown?.guaranteeLevyKobo ?? localLevyKobo;
  const grossKobo = jobValueKobo + 50000 + guaranteeLevyKobo;
  const promoDiscountKobo = preview?.breakdown?.promoDiscountKobo
    ?? appliedPromo?.discount_kobo ?? 0;
  const walletAppliedKobo = preview?.breakdown?.walletAppliedKobo ?? 0;
  const cashDueKobo = preview?.cash_due_kobo
    ?? Math.max(grossKobo - promoDiscountKobo - walletAppliedKobo, 0);

  useEffect(() => {
    let cancelled = false;
    ApiService.getGuaranteePublic()
      .then((data) => { if (!cancelled) setGuarantee(data); })
      .catch(() => { if (!cancelled) setGuarantee(null); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    ApiService.getMyWallet()
      .then((data) => { if (!cancelled) setWallet(data); })
      .catch(() => { if (!cancelled) setWallet(null); });
    return () => { cancelled = true; };
  }, []);

  const ensureMatch = useCallback(async () => {
    let matchId = activeMatchId || targetArtisan?.match_id;
    if (!matchId || targetArtisan?.match_status !== 'accepted') {
      const selection = await ApiService.selectArtisan(targetJob.job_id, targetArtisan.uid);
      matchId = selection.match_id;
    }
    if (!matchId) throw new Error('The server did not return a valid match.');
    setActiveMatchId(matchId);
    return matchId;
  }, [activeMatchId, targetArtisan, targetJob, setActiveMatchId]);

  const walletRequest = useCallback(() => {
    if (!useWallet) return {};
    const amount = Number(walletAmount);
    if (walletAmount.trim() !== '' && Number.isFinite(amount) && amount >= 0) {
      return { walletAmountKobo: Math.round(amount * 100) };
    }
    return { useWallet: true };
  }, [useWallet, walletAmount]);

  const refreshPreview = useCallback(async (promoCode) => {
    const matchId = await ensureMatch();
    const data = await ApiService.checkoutPreview({
      matchId,
      promoCode: promoCode || undefined,
      ...walletRequest(),
    });
    setPreview(data);
    if (data?.wallet) {
      setWallet((prev) => ({
        ...(prev || {}),
        available_kobo: data.wallet.available_kobo,
        available_naira: data.wallet.available_naira,
        reserved_kobo: data.wallet.reserved_kobo,
      }));
    }
    return data;
  }, [ensureMatch, walletRequest]);

  const applyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    setPromoBusy(true);
    setError('');
    try {
      const data = await refreshPreview(code);
      setAppliedPromo(data.promo);
      showToast(`Promo applied: −${formatKobo(data.promo.discount_kobo)}`, 'success');
    } catch (promoError) {
      setAppliedPromo(null);
      setError(promoError.message || 'That promo code could not be applied.');
    } finally {
      setPromoBusy(false);
    }
  };

  const removePromo = async () => {
    setAppliedPromo(null);
    setPromoInput('');
    setError('');
    try {
      await refreshPreview(null);
    } catch {
      setPreview(null);
    }
  };

  const toggleWallet = async (checked) => {
    setUseWallet(checked);
    setError('');
    // Preview needs the new toggle value; compute request inline.
    try {
      const matchId = await ensureMatch();
      const amount = Number(walletAmount);
      const request = !checked
        ? {}
        : (walletAmount.trim() !== '' && Number.isFinite(amount) && amount >= 0
          ? { walletAmountKobo: Math.round(amount * 100) }
          : { useWallet: true });
      const data = await ApiService.checkoutPreview({
        matchId,
        promoCode: appliedPromo?.code,
        ...request,
      });
      setPreview(data);
    } catch (previewError) {
      setError(previewError.message || 'Wallet amount could not be applied.');
    }
  };

  const startPayment = async () => {
    setLoading(true);
    setError('');
    try {
      if (!targetJob?.job_id || !targetArtisan?.uid) {
        throw new Error('Choose a valid job and artisan before payment.');
      }
      const matchId = await ensureMatch();
      // Re-preview so the cash-due decision uses fresh server numbers.
      const fresh = await ApiService.checkoutPreview({
        matchId,
        promoCode: appliedPromo?.code,
        ...walletRequest(),
      }).catch(() => preview);
      if (fresh) setPreview(fresh);
      const due = fresh?.cash_due_kobo ?? cashDueKobo;
      if (due > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        throw new Error('Enter a valid email address for your payment receipt.');
      }
      const payment = await ApiService.initializePayment(matchId, email.trim() || undefined, {
        promoCode: appliedPromo?.code,
        ...walletRequest(),
      });
      if (payment.data.funded) {
        showToast('Paid from your wallet/promo — funds held in escrow.', 'success');
        navigateTo('chat_screen', { job: targetJob, artisan: targetArtisan });
        return;
      }
      window.location.assign(payment.data.authorization_url);
    } catch (paymentError) {
      setError(paymentError.message || 'Payment could not be initialized.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8]">
      <Header title={t('checkout.title')} backTo="match_list" />
      <OfflineBanner onRetry={startPayment} />
      <main className="max-w-md mx-auto px-4 py-10">
        <section className="bg-white p-6 rounded-3xl border border-slate-200 shadow-card space-y-5">
          <div className="flex items-center gap-2 text-[#0E3B40]">
            <ShieldCheck className="w-5 h-5 text-[#147A84]" />
            <h1 className="font-extrabold">{t('checkout.title')}</h1>
          </div>

          <div className="bg-[#F4F8F8] rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-3">
              {targetArtisan?.work_photos?.[0] ? (
                <img loading="lazy" decoding="async" src={targetArtisan.work_photos[0]} alt="" className="w-12 h-12 rounded-xl object-cover" />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-slate-200" aria-hidden="true" />
              )}
              <div>
                <p className="font-bold text-sm text-[#0E3B40]">
                  {targetArtisan?.first_name} {targetArtisan?.last_name}
                </p>
                <p className="text-xs text-slate-500">{targetArtisan?.trade || 'Approved artisan'}</p>
              </div>
            </div>
            <div className="border-t border-slate-200 pt-3 text-sm space-y-2">
              <div className="flex justify-between"><span>{t('checkout.jobValue')}</span><span>{formatKobo(jobValueKobo)}</span></div>
              <div className="flex justify-between"><span>{t('checkout.platformFee')}</span><span>₦500</span></div>
              {guaranteeLevyKobo > 0 && (
                <>
                  <div className="flex justify-between">
                    <span>{t('guarantee.levyLine', { percent: preview?.breakdown?.guaranteeLevyPercent ?? guarantee?.levy_percent })}</span>
                    <span>{formatKobo(guaranteeLevyKobo)}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {t('guarantee.checkoutNote', {
                      cap: formatKobo(preview?.breakdown?.guaranteeCapKobo ?? guarantee?.cap_kobo),
                      days: preview?.breakdown?.guaranteeWindowDays ?? guarantee?.claim_window_days,
                    })}{' '}
                    <button type="button" onClick={() => navigateTo('guarantee')} className="font-bold text-[#147A84] underline">
                      {t('guarantee.title')}
                    </button>
                  </p>
                </>
              )}
              {promoDiscountKobo > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Promo {appliedPromo?.code ? `(${appliedPromo.code})` : ''}</span>
                  <span>−{formatKobo(promoDiscountKobo)}</span>
                </div>
              )}
              {walletAppliedKobo > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>{t('checkout.wallet')}</span>
                  <span>−{formatKobo(walletAppliedKobo)}</span>
                </div>
              )}
              <div className="flex justify-between font-extrabold border-t border-slate-200 pt-2">
                <span>{t('checkout.totalDue')}</span>
                <span>{formatKobo(cashDueKobo)}</span>
              </div>
            </div>
          </div>

          {/* Promo code */}
          {appliedPromo ? (
            <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                <Tag className="w-4 h-4" /> {appliedPromo.code}
                <span className="font-semibold">−{formatKobo(appliedPromo.discount_kobo)}</span>
              </span>
              <button
                type="button"
                onClick={removePromo}
                className="flex items-center gap-1 text-xs font-bold text-emerald-800 underline"
              >
                <X className="w-3.5 h-3.5" /> Remove
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <label className="flex-1">
                <span className="sr-only">{t('checkout.promoCode')}</span>
                <input
                  type="text"
                  value={promoInput}
                  onChange={(event) => setPromoInput(event.target.value.toUpperCase())}
                  placeholder={t('checkout.promoCode')}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm uppercase"
                />
              </label>
              <button
                type="button"
                onClick={applyPromo}
                disabled={promoBusy || !promoInput.trim()}
                className="px-4 py-2.5 bg-[#E8F5F6] text-[#0E5C63] text-sm font-extrabold rounded-xl disabled:opacity-50"
              >
                {promoBusy ? t('common.loading') : t('checkout.applyPromo')}
              </button>
            </div>
          )}

          {/* Wallet */}
          <div className="border border-slate-200 rounded-2xl p-4 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="flex items-center gap-2 text-sm font-bold text-[#0E3B40]">
                <Wallet className="w-4 h-4 text-[#147A84]" />
                {t('checkout.wallet')}
                <span className="text-xs font-semibold text-slate-500">
                  {wallet ? `${formatKobo(wallet.available_kobo)} available` : 'Loading…'}
                </span>
              </span>
              <input
                type="checkbox"
                checked={useWallet}
                disabled={!wallet || wallet.available_kobo <= 0}
                onChange={(event) => toggleWallet(event.target.checked)}
                className="w-5 h-5 accent-[#147A84]"
              />
            </label>
            {useWallet && (
              <label className="block text-xs font-bold text-slate-600">
                Amount to use (₦, blank = as much as possible)
                <input
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={walletAmount}
                  onChange={(event) => setWalletAmount(event.target.value)}
                  onBlur={() => refreshPreview(appliedPromo?.code).catch((e) => setError(e.message))}
                  placeholder={wallet ? String(Math.floor(wallet.available_kobo / 100)) : ''}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
            )}
            {wallet?.expiring_soon_kobo > 0 && (
              <p className="text-[11px] text-amber-700 font-semibold">
                {formatKobo(wallet.expiring_soon_kobo)} of your credit expires within 14 days.
              </p>
            )}
          </div>

          <p className="text-xs text-slate-500">
            The server calculates the final amount from the stored job, promo and wallet.
            {cashDueKobo > 0
              ? ' Paystack will display the authoritative card charge before you approve it.'
              : ' No card charge is needed — escrow funds immediately.'}
          </p>

          <label className="block text-xs font-bold text-slate-600">
            Email for payment receipt{cashDueKobo === 0 ? ' (optional)' : ''}
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
            />
          </label>

          {error && (
            <div role="alert" className="flex gap-2 p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            onClick={startPayment}
            disabled={loading || !targetJob?.job_id || !targetArtisan?.uid}
            className="w-full py-4 bg-[#147A84] hover:bg-[#0E5C63] text-white font-extrabold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loading
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : cashDueKobo > 0 ? <Lock className="w-4 h-4" /> : <Check className="w-4 h-4" />}
            <span>
              {loading
                ? 'Processing…'
                : cashDueKobo > 0
                  ? t('checkout.payNow', { amount: formatCurrency(cashDueKobo / 100) })
                  : t('checkout.payWithWallet')}
            </span>
          </button>
        </section>
      </main>
    </div>
  );
}
