import React, { useEffect, useState } from 'react';
import { Footer } from '../components/Footer';
import { Navbar } from '../components/Navbar';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';
import { ShieldCheck, ShieldOff } from 'lucide-react';

/**
 * Public guarantee page. Coverage is claimed ONLY when the server says the
 * levy is active, with the actual percent/cap/window/exclusions. When off,
 * the page says so plainly and promises no coverage.
 */
export function GuaranteePage() {
  const { navigateTo, t } = useApp();
  const [guarantee, setGuarantee] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    ApiService.getGuaranteePublic()
      .then((data) => { if (!cancelled) setGuarantee(data); })
      .catch((err) => { if (!cancelled) setError(err.message || 'Guarantee status could not be loaded.'); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col justify-between">
      <Navbar />
      <main className="flex-1">
        <section className="bg-splash-radial text-white py-14 px-4 sm:px-6 lg:px-8 text-center">
          {guarantee?.active
            ? <ShieldCheck className="w-8 h-8 text-[#16D4C6] mx-auto mb-3" strokeWidth={1.6} />
            : <ShieldOff className="w-8 h-8 text-[#16D4C6] mx-auto mb-3" strokeWidth={1.6} />}
          <h1 className="text-2xl sm:text-4xl font-extrabold font-['Outfit',sans-serif]">{t('guarantee.title')}</h1>
        </section>

        <section className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-4">
          {error && (
            <div role="alert" className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-2xl p-4">
              {error} No guarantee coverage is promised until this status loads.
            </div>
          )}
          {!guarantee && !error && (
            <p className="text-sm text-slate-500 text-center">{t('common.loading')}</p>
          )}
          {guarantee && !guarantee.active && (
            <article className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif]">{guarantee.headline}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{guarantee.summary}</p>
              <p className="text-sm text-slate-600 leading-relaxed">
                If the guarantee is enabled later, the levy will appear as its own line at
                checkout and on your receipt before you pay — jobs without that line have
                no guarantee coverage.
              </p>
            </article>
          )}
          {guarantee?.active && (
            <>
              <article className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
                <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif]">{guarantee.headline}</h2>
                <p className="text-sm text-slate-600 leading-relaxed">{guarantee.summary}</p>
                <dl className="grid grid-cols-3 gap-3 text-center">
                  <div className="bg-[#F4F8F8] rounded-xl p-3">
                    <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t('guarantee.levy')}</dt>
                    <dd className="font-extrabold text-[#0E3B40]">{guarantee.levy_percent}%</dd>
                  </div>
                  <div className="bg-[#F4F8F8] rounded-xl p-3">
                    <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t('guarantee.cap')}</dt>
                    <dd className="font-extrabold text-[#0E3B40]">{formatKobo(guarantee.cap_kobo)}</dd>
                  </div>
                  <div className="bg-[#F4F8F8] rounded-xl p-3">
                    <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t('guarantee.window')}</dt>
                    <dd className="font-extrabold text-[#0E3B40]">{guarantee.claim_window_days} days</dd>
                  </div>
                </dl>
                <p className="text-xs text-slate-500">
                  The levy percent, cap and window that apply to your job are the ones shown
                  at checkout and frozen on your receipt, even if they change later. If a job
                  is refunded in full and no claim was made, the levy is refunded too.
                </p>
              </article>
              <article className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
                <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif]">{t('guarantee.exclusions')}</h2>
                <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-600">
                  {(guarantee.exclusions || []).map((item) => <li key={item}>{item}</li>)}
                </ul>
              </article>
              <article className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-2">
                <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif]">{t('guarantee.howToClaim')}</h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  After the job is completed and escrow has settled, open your guarantee
                  claims, choose the job, describe the loss and upload photo evidence. The
                  artisan can respond, then Artiva reviews and decides with a reason.
                  Approved payouts are sent by manual transfer or credited to your Artiva
                  wallet, and recorded on the claim.
                </p>
              </article>
            </>
          )}
          <button type="button" onClick={() => navigateTo('guarantee_claims')} className="w-full py-3.5 bg-[#147A84] text-white font-bold text-sm rounded-xl btn-press">
            {t('guarantee.myClaims')}
          </button>
          <button type="button" onClick={() => navigateTo('help_center')} className="w-full py-3.5 border border-[#147A84] text-[#147A84] font-bold text-sm rounded-xl btn-press">
            {t('nav.help')}
          </button>
        </section>
      </main>
      <Footer />
    </div>
  );
}
