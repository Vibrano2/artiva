import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { ApiService, formatNaira } from '../services';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { Lock, DollarSign, Clock, TrendingUp, FileText, Wallet } from 'lucide-react';

const STATUS_STYLES = {
  paid: 'bg-emerald-100 text-emerald-800',
  split: 'bg-teal-100 text-teal-800',
  held: 'bg-amber-100 text-amber-900',
  releasing: 'bg-sky-100 text-sky-800',
  refunding: 'bg-orange-100 text-orange-800',
  refunded: 'bg-red-100 text-red-800',
  disbursed: 'bg-emerald-100 text-emerald-800',
  pending: 'bg-slate-100 text-slate-600',
  processing: 'bg-sky-100 text-sky-800',
  rejected: 'bg-red-100 text-red-800',
};

const STATUS_LABELS = {
  paid: 'Paid', split: 'Split settled', held: 'Held in escrow',
  releasing: 'Releasing', refunding: 'Refunding', refunded: 'Refunded',
  disbursed: 'Paid to supplier', pending: 'Pending', processing: 'Processing',
  rejected: 'Rejected',
};

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function SummaryCard({ icon: Icon, label, value, sub, className }) {
  return (
    <div className={`p-4 rounded-2xl border shadow-xs space-y-1 ${className}`}>
      <div className="flex items-center gap-1 text-xs font-bold uppercase">
        <Icon className="w-3.5 h-3.5" />
        <span>{label}</span>
      </div>
      <p className="text-xl font-extrabold font-['Outfit',sans-serif]">{value}</p>
      {sub ? <p className="text-[11px] font-medium opacity-80">{sub}</p> : null}
    </div>
  );
}

export function ArtisanEarningsScreen() {
  const [earnings, setEarnings] = useState(null);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async (type, page = 1) => {
    if (page === 1) setLoading(true); else setLoadingMore(true);
    setError(null);
    try {
      const [summary, payouts] = await Promise.all([
        page === 1 ? ApiService.getMyEarnings() : Promise.resolve(null),
        ApiService.getMyPayouts({ page, limit: 20, type }),
      ]);
      if (summary) setEarnings(summary);
      setRows((prev) => (page === 1 ? payouts.rows : [...prev, ...payouts.rows]));
      setPagination(payouts.pagination);
    } catch (err) {
      setError(err?.message || 'Earnings could not be loaded.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => { load(filter, 1); }, [filter, load]);

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Earnings & Payouts" backTo="artisan_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-5 animate-fade-in">
        {loading && !earnings ? (
          <SkeletonLoader type="metrics" />
        ) : error && !earnings ? (
          <div role="alert" className="bg-white p-6 rounded-2xl border border-red-200 text-center text-xs text-red-700 space-y-3">
            <p>Couldn&apos;t load your earnings: {error}</p>
            <button onClick={() => load(filter, 1)} className="px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">
              Try Again
            </button>
          </div>
        ) : earnings ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <SummaryCard
                icon={DollarSign} label="Total Earned" value={formatNaira(earnings.total_earned)}
                sub={`${earnings.completed_jobs} completed jobs`}
                className="bg-emerald-50 border-emerald-200/80 text-emerald-950"
              />
              <SummaryCard
                icon={Lock} label="Held in Escrow" value={formatNaira(earnings.held_in_escrow)}
                sub="Your share, releases on confirmation"
                className="bg-amber-50 border-amber-200/80 text-amber-950"
              />
              <SummaryCard
                icon={Clock} label="Pending Payout" value={formatNaira(earnings.pending_execution)}
                sub="Release or dispute decision in progress"
                className="bg-sky-50 border-sky-200/80 text-sky-950"
              />
              <SummaryCard
                icon={TrendingUp} label="This Month" value={formatNaira(earnings.earned_this_month)}
                sub={`Last month: ${formatNaira(earnings.earned_last_month)}`}
                className="bg-white border-slate-200/80 text-[#0E3B40]"
              />
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs text-xs space-y-1.5 text-slate-600">
              <div className="flex justify-between"><span>Paid to suppliers (proforma)</span><strong className="text-[#0E3B40]">{formatNaira(earnings.proforma_disbursed)}</strong></div>
              <p className="text-slate-500">Artiva commission is 10% of the job budget (7% on Artiva Pro), deducted from your payout. The client separately pays a ₦500 platform fee and a 1% guarantee levy. Artiva Pro is ₦4,900 per 30 days.</p>
              <div className="flex justify-between"><span>Commission deducted (earned jobs)</span><strong className="text-[#0E3B40]">{formatNaira(earnings.commission_deducted)}</strong></div>
              {earnings.incomplete_records > 0 && (
                <p className="text-amber-700">
                  {earnings.incomplete_records} older record(s) are missing amounts and are excluded from these totals.
                </p>
              )}
            </div>
          </>
        ) : null}

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-[#147A84]" /> Payout History
            </h3>
            <div className="flex gap-1">
              {[['all', 'All'], ['payout', 'Payouts'], ['proforma', 'Suppliers']].map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setFilter(value)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${filter === value ? 'bg-[#147A84] text-white' : 'bg-white text-slate-500 border border-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <SkeletonLoader type="list" />
          ) : rows.length === 0 ? (
            <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
              No payouts yet. When a client pays into escrow and confirms completion, your payout will appear here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {rows.map((row) => (
                <div key={`${row.type}-${row.id}`} className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-xs text-[#0E3B40] truncate">
                        {row.type === 'proforma'
                          ? `Supplier: ${row.supplier_name || 'Proforma'}`
                          : row.job_title || `${row.trade || 'Job'} request`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {row.type === 'proforma'
                          ? (row.job_title || row.trade || 'Job')
                          : [row.trade, row.client_first_name ? `Client: ${row.client_first_name}` : null].filter(Boolean).join(' • ')}
                        {' • '}{formatDate(row.released_at || row.disbursed_at || row.held_at || row.created_at)}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 text-[11px] font-extrabold rounded-full shrink-0 ${STATUS_STYLES[row.status] || 'bg-slate-100 text-slate-600'}`}>
                      {STATUS_LABELS[row.status] || row.status}
                      {row.disputed ? ' • Disputed' : ''}
                    </span>
                  </div>

                  {row.type === 'proforma' ? (
                    <div className="flex justify-between text-xs text-slate-600">
                      <span className="flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Materials disbursement</span>
                      <strong className="text-[#0E3B40]">{formatNaira(row.amount)}</strong>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600 space-y-1">
                      <div className="flex justify-between"><span>Job value</span><span>{formatNaira(row.gross_job_value)}</span></div>
                      <div className="flex justify-between"><span>Commission</span><span>−{formatNaira(row.commission)}</span></div>
                      {row.proforma_disbursed?.kobo > 0 && (
                        <div className="flex justify-between"><span>Paid to suppliers</span><span>−{formatNaira(row.proforma_disbursed)}</span></div>
                      )}
                      <div className="flex justify-between font-bold text-[#0E3B40] pt-1 border-t border-slate-100">
                        <span>{['paid', 'split'].includes(row.status) ? 'Net paid to you' : row.status === 'refunded' ? 'Refunded to client' : 'Your share'}</span>
                        <span>{formatNaira(['paid', 'split'].includes(row.status) ? row.net_paid : row.status === 'refunded' ? row.client_refund : row.net_expected)}</span>
                      </div>
                    </div>
                  )}
                  {row.transfer_reference && (
                    <p className="text-[11px] text-slate-500 break-all">Ref: {row.transfer_reference}</p>
                  )}
                </div>
              ))}

              {pagination && pagination.page < pagination.total_pages && (
                <button
                  onClick={() => load(filter, pagination.page + 1)}
                  disabled={loadingMore}
                  className="w-full py-2.5 bg-white border border-slate-200 text-[#147A84] text-xs font-bold rounded-xl disabled:opacity-50"
                >
                  {loadingMore ? 'Loading…' : `Load more (${rows.length} of ${pagination.total})`}
                </button>
              )}
            </div>
          )}
          {error && earnings && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </div>
      </main>
    </div>
  );
}
