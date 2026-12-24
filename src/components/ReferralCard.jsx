import React, { useCallback, useEffect, useState } from 'react';
import { Gift, Copy, Share2, Check } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService, formatNaira } from '../services';

/**
 * Referral code + share link + tracking counts. Reward copy is honest:
 * an amount is only promised when the server says one is configured
 * (REFERRAL_REWARD_KOBO > 0); otherwise it says tracking only.
 */
export function ReferralCard() {
  const { showToast } = useApp();
  const [referral, setReferral] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReferral(await ApiService.getMyReferral());
    } catch (err) {
      setError(err?.message || 'Referral details could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const shareLink = referral?.share_link?.startsWith('http')
    ? referral.share_link
    : `${window.location.origin}${referral?.share_link || ''}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Copy failed — long-press the link to copy it manually.', 'error');
    }
  };

  const share = async () => {
    const text = 'Book trusted local artisans with protected payments on Artiva.';
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Artiva', text, url: shareLink });
        return;
      } catch {
        // User dismissed the share sheet; fall through to copy.
      }
    }
    copyLink();
  };

  if (loading) {
    return (
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs animate-pulse">
        <div className="h-4 w-40 bg-slate-100 rounded" />
        <div className="h-3 w-64 bg-slate-100 rounded mt-2" />
      </div>
    );
  }

  if (error || !referral) {
    return (
      <div role="alert" className="bg-white p-4 rounded-2xl border border-red-200 text-xs text-red-700 space-y-2">
        <p>Couldn&apos;t load your referral link{error ? `: ${error}` : '.'}</p>
        <button onClick={load} className="px-3 py-1.5 bg-[#147A84] text-white font-bold rounded-xl">Try Again</button>
      </div>
    );
  }

  const rewardConfigured = referral.reward?.configured && referral.reward?.kobo > 0;

  return (
    <section className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
      <div className="flex items-start gap-2.5">
        <span className="p-2 bg-amber-50 rounded-xl"><Gift className="w-4 h-4 text-amber-600" /></span>
        <div>
          <h3 className="font-bold text-xs text-[#0E3B40]">Invite &amp; Earn Referrals</h3>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            {rewardConfigured
              ? `Earn ${formatNaira(referral.reward)} in wallet credit when someone you invite completes their first paid job. It lands in your Artiva wallet automatically.`
              : 'Share Artiva with friends and neighbours. Referrals are tracked — no reward amount is currently offered.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate bg-[#F4F8F8] border border-slate-200 rounded-xl px-3 py-2.5 text-[11px] font-semibold text-[#0E3B40]">
          {shareLink}
        </code>
        <button
          onClick={copyLink}
          aria-label="Copy referral link"
          className="p-2.5 bg-[#E8F5F6] text-[#147A84] rounded-xl btn-press touch-target"
        >
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        </button>
        <button
          onClick={share}
          className="px-3 py-2.5 bg-[#147A84] hover:bg-[#0E5C63] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 btn-press touch-target"
        >
          <Share2 className="w-3.5 h-3.5" /> Share
        </button>
      </div>

      <p className="text-[11px] text-slate-500">
        Your code: <strong className="text-[#0E3B40]">{referral.referral_code}</strong>
        {' • '}{referral.counts?.signed_up || 0} signed up
        {' • '}{referral.counts?.first_job_completed || 0} completed a first job
      </p>
    </section>
  );
}
