import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, Lock, ShieldCheck, Trophy } from 'lucide-react';
import { ApiService } from '../services';
import { TierChip } from './TrustBadges';

/**
 * Artisan's own trust tier progress: current tier, real numbers against
 * the next tier's criteria checklist, and badges earned/locked with how
 * each is earned. All figures come from the server recompute.
 */

function formatCriterion(row) {
  if (row.format === 'percent_below') {
    const current = row.current == null ? '—' : `${(row.current * 100).toFixed(1)}%`;
    return `${current} (must stay below ${(row.required * 100).toFixed(0)}%)`;
  }
  if (row.format === 'at_most') {
    return `${row.current ?? 'no data yet'} / at most ${row.required}`;
  }
  return `${row.current ?? 0} / ${row.required}`;
}

export function TrustProgress() {
  const [trust, setTrust] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTrust(await ApiService.getMyTrust());
    } catch (err) {
      setError(err?.message || 'Trust tier could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex justify-center py-6">
          <div className="w-8 h-8 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }
  if (error || !trust) {
    return (
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-2">
        <h3 className="font-bold text-sm text-[#0E3B40] flex items-center gap-2">
          <Trophy className="w-4 h-4 text-[#147A84]" /> Trust tier
        </h3>
        <p className="text-xs text-slate-500">{error || 'Trust tier is unavailable right now.'}</p>
        <button type="button" onClick={load} className="text-xs font-bold text-[#147A84] underline">
          Try again
        </button>
      </div>
    );
  }

  const stats = trust.stats || {};
  const earned = (trust.badges || []).filter((b) => b.earned);
  const locked = (trust.badges || []).filter((b) => !b.earned);

  return (
    <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-sm text-[#0E3B40] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#147A84]" /> Trust tier
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Earned from your completed jobs, ratings and dispute record.
            Higher tiers rank higher in matching.
          </p>
        </div>
        <TierChip tier={trust.tier} label={trust.tier_label} />
      </div>

      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          [stats.completed_jobs ?? 0, 'Jobs done'],
          [stats.rating ?? '—', 'Rating'],
          [stats.review_count ?? 0, 'Reviews'],
          [`${((stats.dispute_rate || 0) * 100).toFixed(1)}%`, 'Disputes'],
        ].map(([value, label]) => (
          <div key={label} className="bg-slate-50 rounded-2xl py-2.5 px-1">
            <p className="text-sm font-extrabold text-[#0E3B40]">{value}</p>
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{label}</p>
          </div>
        ))}
      </div>

      {trust.tier === 'unverified' ? (
        <p className="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-2xl p-3">
          Your identity has not been approved yet. Once an Artiva admin approves
          your documents you become <strong>Verified</strong> and can earn higher tiers.
        </p>
      ) : trust.next_tier ? (
        <div className="space-y-2">
          <p className="text-xs font-bold text-[#0E3B40]">
            Next tier: {trust.next_tier.label}
          </p>
          <ul className="space-y-1.5">
            {trust.next_tier.criteria.map((row) => (
              <li key={row.id} className="flex items-center gap-2 text-xs">
                {row.met
                  ? <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  : <Circle className="w-4 h-4 text-slate-300 flex-shrink-0" />}
                <span className={row.met ? 'text-slate-500' : 'text-slate-700 font-semibold'}>
                  {row.label}
                </span>
                <span className="ml-auto font-bold text-[#0E3B40]">{formatCriterion(row)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-slate-600 bg-purple-50 border border-purple-200 rounded-2xl p-3">
          You hold the highest tier. Keep your rating high and disputes low to stay Elite —
          tiers move down automatically if criteria stop being met.
        </p>
      )}

      <div className="space-y-2">
        <p className="text-xs font-bold text-[#0E3B40] flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#147A84]" /> Badges
        </p>
        {earned.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {earned.map((badge) => (
              <span
                key={badge.id}
                title={badge.criteria}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold"
              >
                <CheckCircle2 className="w-3 h-3" /> {badge.label}
              </span>
            ))}
          </div>
        )}
        {locked.length > 0 && (
          <ul className="space-y-1.5">
            {locked.map((badge) => (
              <li key={badge.id} className="flex items-start gap-2 text-[11px] text-slate-500">
                <Lock className="w-3.5 h-3.5 text-slate-300 flex-shrink-0 mt-0.5" />
                <span><strong className="text-slate-700">{badge.label}:</strong> {badge.criteria}</span>
              </li>
            ))}
          </ul>
        )}
        {trust.background_check?.active && (
          <p className="text-[11px] text-slate-500">
            Background check recorded by an Artiva admin
            {trust.background_check.checked_at
              ? ` on ${String(trust.background_check.checked_at).slice(0, 10)}` : ''}
            {trust.background_check.expires_at
              ? `, valid until ${String(trust.background_check.expires_at).slice(0, 10)}` : ''}.
          </p>
        )}
      </div>
    </div>
  );
}
