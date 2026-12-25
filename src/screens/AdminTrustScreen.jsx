import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, RefreshCw, Search, ShieldCheck, TrendingUp, Trophy, X,
} from 'lucide-react';
import { Header } from '../components/Header';
import { TierChip, TIER_OPTIONS } from '../components/TrustBadges';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Admin trust management: tier distribution, near-promotion/demotion
 * lists, artisan list with detail panel for background-check attestation
 * and manual tier override (reason + expiry, audit-logged server-side).
 * Override detail is internal — clients and artisans never see it.
 */

const inputClass = 'w-full p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
const labelClass = 'block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1';

function ArtisanRow({ row, onSelect, extra }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(row.artisan_id)}
      className="w-full bg-white rounded-2xl border border-slate-200/80 p-3.5 text-left btn-press shadow-xs"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-sm font-bold text-[#0E3B40] truncate">{row.name}</span>
          <span className="block text-[11px] font-semibold text-slate-500">
            {row.trade}
            {row.stats ? ` • ${row.stats.completed_jobs} jobs • ${row.stats.rating ?? '—'} rating • ${row.stats.review_count} reviews` : ' • not computed yet'}
          </span>
        </span>
        <TierChip tier={row.tier} label={row.tier_label} />
      </span>
      {(row.computed_tier && row.computed_tier !== row.tier) && (
        <span className="block text-[11px] font-bold text-amber-700 mt-1">
          Computed tier: {row.computed_tier} (override active — internal only)
        </span>
      )}
      {row.background_check?.active && (
        <span className="block text-[11px] font-semibold text-emerald-700 mt-0.5">
          Background check recorded, valid until {String(row.background_check.expires_at || '').slice(0, 10)}
        </span>
      )}
      {extra}
    </button>
  );
}

export function AdminTrustScreen() {
  const { showToast } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [tier, setTier] = useState('All');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bgForm, setBgForm] = useState({ check_type: '', checked_at: '', provider_note: '', expiry_months: 12 });
  const [overrideForm, setOverrideForm] = useState({ tier: 'trusted', reason: '', duration_days: 90 });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setData(await ApiService.getAdminTrust({ tier, search: search.trim() || undefined }));
    } catch (err) {
      setLoadError(err?.message || 'Trust data could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [tier, search]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 300);
    return () => clearTimeout(timer);
  }, [load]);

  const openDetail = async (uid) => {
    setDetailLoading(true);
    try {
      setDetail(await ApiService.getAdminTrustDetail(uid));
    } catch (err) {
      showToast(err?.message || 'Artisan trust detail could not be loaded.', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const act = async (fn, successFallback) => {
    setBusy(true);
    try {
      const result = await fn();
      showToast(result.message || successFallback, 'success');
      if (detail?.artisan_id) await openDetail(detail.artisan_id);
      await load();
    } catch (err) {
      showToast(err?.message || 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const trust = detail?.trust;

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Trust tiers" backTo="admin_dash" />
      <main className="max-w-md mx-auto px-4 py-5 space-y-5">
        <div>
          <h1 className="text-xl font-bold text-[#0E3B40] flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#147A84]" /> Trust tiers &amp; badges
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Computed from completed jobs, ratings and disputes. Background checks
            and overrides are admin attestations — recorded with reason and expiry,
            never shown as a provider integration.
          </p>
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-16">
            <div className="w-10 h-10 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError ? (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 text-center space-y-3">
            <p className="text-sm text-slate-600">{loadError}</p>
            <button type="button" onClick={load} className="px-5 py-2.5 rounded-xl bg-[#147A84] text-white text-xs font-bold btn-press">
              Try again
            </button>
          </div>
        ) : data && (
          <>
            <section className="grid grid-cols-3 gap-2">
              {(data.distribution_labels || []).map((row) => (
                <div key={row.tier} className="bg-white rounded-2xl border border-slate-200/80 p-3 text-center">
                  <p className="text-lg font-extrabold text-[#0E3B40]">{row.count}</p>
                  <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{row.label}</p>
                </div>
              ))}
              <div className="bg-white rounded-2xl border border-slate-200/80 p-3 text-center">
                <p className="text-lg font-extrabold text-[#0E3B40]">{data.total_artisans}</p>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total artisans</p>
              </div>
            </section>

            {data.near_promotion?.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#0E3B40] flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-emerald-600" /> Near promotion ({data.near_promotion.length})
                </h2>
                {data.near_promotion.map((row) => (
                  <ArtisanRow
                    key={row.artisan_id}
                    row={row}
                    onSelect={openDetail}
                    extra={(
                      <span className="block text-[11px] text-slate-500 mt-1">
                        Close to {row.next_tier_label}: {row.unmet.map((u) => u.label).join(', ')}
                      </span>
                    )}
                  />
                ))}
              </section>
            )}

            {data.near_demotion?.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#0E3B40] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" /> Near demotion / expiring ({data.near_demotion.length})
                </h2>
                {data.near_demotion.map((row) => (
                  <ArtisanRow
                    key={row.artisan_id}
                    row={row}
                    onSelect={openDetail}
                    extra={row.risks.map((risk) => (
                      <span key={risk} className="block text-[11px] text-amber-700 mt-0.5">{risk}</span>
                    ))}
                  />
                ))}
              </section>
            )}

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-[#0E3B40]">All artisans ({data.artisans_total})</h2>
              <div className="flex gap-2">
                <label className="flex-1 flex items-center gap-2 bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5">
                  <Search className="w-4 h-4 text-slate-500" />
                  <input
                    value={search} onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or trade"
                    className="flex-1 bg-transparent text-sm font-semibold text-[#0E3B40] focus:outline-hidden"
                  />
                </label>
                <select
                  value={tier} onChange={(e) => setTier(e.target.value)}
                  aria-label="Trust tier filter"
                  className="p-2.5 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:outline-hidden"
                >
                  {TIER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                  <option value="unverified">Unverified</option>
                </select>
              </div>
              {data.artisans?.length ? data.artisans.map((row) => (
                <ArtisanRow key={row.artisan_id} row={row} onSelect={openDetail} />
              )) : (
                <p className="text-sm text-slate-500 bg-white rounded-2xl border border-slate-200/80 p-5 text-center">
                  No artisans match this filter.
                </p>
              )}
            </section>
          </>
        )}

        {(detail || detailLoading) && (
          <div className="fixed inset-0 z-40 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-[#F4F8F8] w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#0E3B40]">{detail?.name || 'Loading…'}</h2>
                  <p className="text-xs font-semibold text-slate-500">{detail?.trade}</p>
                </div>
                <button
                  type="button" onClick={() => setDetail(null)} aria-label="Close"
                  className="p-2 rounded-full bg-white border border-slate-200 btn-press"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {detailLoading && !detail ? (
                <div className="flex justify-center py-10">
                  <div className="w-8 h-8 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
                </div>
              ) : detail && trust && (
                <>
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Displayed tier</span>
                      <TierChip tier={trust.tier} label={trust.tier_label} />
                    </div>
                    <p className="text-xs text-slate-600">
                      Computed tier: <strong>{trust.computed_tier_label}</strong>
                      {trust.override_active ? ' • override active (internal only)' : ''}
                    </p>
                    <p className="text-xs text-slate-600">
                      {trust.stats.completed_jobs} jobs • {trust.stats.rating ?? '—'} rating
                      ({trust.stats.review_count} reviews) • dispute rate {((trust.stats.dispute_rate || 0) * 100).toFixed(1)}%
                      • {trust.stats.favorites_count} favourites • {trust.stats.repeat_bookings} repeat bookings
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(trust.earned_badges || []).map((badge) => (
                        <span key={badge.id} title={badge.criteria} className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                          {badge.label}
                        </span>
                      ))}
                      {!trust.earned_badges?.length && (
                        <span className="text-[11px] text-slate-500 font-semibold">No badges earned yet</span>
                      )}
                    </div>
                    <button
                      type="button" disabled={busy}
                      onClick={() => act(() => ApiService.recomputeTrust(detail.artisan_id), 'Recomputed')}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#147A84] underline disabled:opacity-40"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Recompute now
                    </button>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                    <h3 className="text-sm font-bold text-[#0E3B40] flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#147A84]" /> Background check attestation
                    </h3>
                    {detail.background_check ? (
                      <p className="text-xs text-slate-600">
                        {detail.background_check.check_type} • checked {String(detail.background_check.checked_at || '').slice(0, 10)}
                        • valid until {String(detail.background_check.expires_at || '').slice(0, 10)}
                        {detail.background_check.active ? ' • active' : detail.background_check.revoked_at ? ' • revoked' : ' • expired'}
                        {detail.background_check.provider_note
                          ? <span className="block mt-1">Provider note (internal): {detail.background_check.provider_note}</span> : null}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">No background check recorded.</p>
                    )}
                    <div>
                      <label className={labelClass} htmlFor="bg-check-type">Check type</label>
                      <input
                        id="bg-check-type" className={inputClass} value={bgForm.check_type}
                        onChange={(e) => setBgForm({ ...bgForm, check_type: e.target.value })}
                        placeholder="e.g. NIN + guarantor + address visit"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelClass} htmlFor="bg-checked-at">Checked on</label>
                        <input
                          id="bg-checked-at" type="date" className={inputClass} value={bgForm.checked_at}
                          onChange={(e) => setBgForm({ ...bgForm, checked_at: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className={labelClass} htmlFor="bg-expiry">Valid (months)</label>
                        <input
                          id="bg-expiry" type="number" min="1" max="60" className={inputClass}
                          value={bgForm.expiry_months}
                          onChange={(e) => setBgForm({ ...bgForm, expiry_months: e.target.value })}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass} htmlFor="bg-note">Provider note (internal only)</label>
                      <input
                        id="bg-note" className={inputClass} value={bgForm.provider_note}
                        onChange={(e) => setBgForm({ ...bgForm, provider_note: e.target.value })}
                        placeholder="Who checked, reference, etc."
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button" disabled={busy || !bgForm.check_type.trim()}
                        onClick={() => act(() => ApiService.grantBackgroundCheck(detail.artisan_id, {
                          check_type: bgForm.check_type.trim(),
                          checked_at: bgForm.checked_at || undefined,
                          provider_note: bgForm.provider_note.trim(),
                          expiry_months: Number(bgForm.expiry_months) || 12,
                        }), 'Background check recorded')}
                        className="flex-1 py-2.5 rounded-xl bg-[#147A84] text-white text-xs font-bold btn-press disabled:opacity-40"
                      >
                        Record check
                      </button>
                      {detail.background_check?.active && (
                        <button
                          type="button" disabled={busy}
                          onClick={() => {
                            const reason = window.prompt('Reason for revoking this background check?');
                            if (reason) act(() => ApiService.revokeBackgroundCheck(detail.artisan_id, reason), 'Revoked');
                          }}
                          className="flex-1 py-2.5 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-bold btn-press disabled:opacity-40"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                    <h3 className="text-sm font-bold text-[#0E3B40]">Manual tier override (internal)</h3>
                    {detail.tier_override ? (
                      <p className="text-xs text-slate-600">
                        {detail.tier_override.tier_label} until {String(detail.tier_override.expires_at || '').slice(0, 10)}
                        {detail.tier_override.active ? ' • active' : ' • expired'}
                        <span className="block mt-1">Reason: {detail.tier_override.reason}</span>
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">No override. The computed tier is displayed.</p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelClass} htmlFor="override-tier">Tier</label>
                        <select
                          id="override-tier" className={inputClass} value={overrideForm.tier}
                          onChange={(e) => setOverrideForm({ ...overrideForm, tier: e.target.value })}
                        >
                          {TIER_OPTIONS.filter((o) => o.value !== 'All').map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelClass} htmlFor="override-days">Duration (days)</label>
                        <input
                          id="override-days" type="number" min="1" max="730" className={inputClass}
                          value={overrideForm.duration_days}
                          onChange={(e) => setOverrideForm({ ...overrideForm, duration_days: e.target.value })}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass} htmlFor="override-reason">Reason (required, internal)</label>
                      <input
                        id="override-reason" className={inputClass} value={overrideForm.reason}
                        onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })}
                        placeholder="Why is this override justified?"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button" disabled={busy || !overrideForm.reason.trim()}
                        onClick={() => act(() => ApiService.setTierOverride(detail.artisan_id, {
                          tier: overrideForm.tier,
                          reason: overrideForm.reason.trim(),
                          duration_days: Number(overrideForm.duration_days) || 90,
                        }), 'Override set')}
                        className="flex-1 py-2.5 rounded-xl bg-[#0E3B40] text-white text-xs font-bold btn-press disabled:opacity-40"
                      >
                        Set override
                      </button>
                      {detail.tier_override && (
                        <button
                          type="button" disabled={busy}
                          onClick={() => act(() => ApiService.clearTierOverride(detail.artisan_id, 'Cleared by admin'), 'Override cleared')}
                          className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold btn-press disabled:opacity-40"
                        >
                          Clear override
                        </button>
                      )}
                    </div>
                  </div>

                  {(trust.history?.length > 0 || detail.audit_log?.length > 0) && (
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2">
                      <h3 className="text-sm font-bold text-[#0E3B40]">History &amp; audit</h3>
                      {(trust.history || []).slice().reverse().map((entry, i) => (
                        <p key={`h-${i}`} className="text-[11px] text-slate-600">
                          {String(entry.at || '').slice(0, 10)} • {entry.from || '—'} → {entry.to} ({entry.reason})
                        </p>
                      ))}
                      {(detail.audit_log || []).map((entry) => (
                        <p key={entry.id} className="text-[11px] text-slate-500">
                          {String(entry.created_at || '').slice(0, 10)} • {entry.action}
                          {entry.reason ? ` — ${entry.reason}` : ''}
                        </p>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
