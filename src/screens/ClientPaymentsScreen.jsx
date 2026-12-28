import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { ApiService, formatKobo, formatNaira } from '../services';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { Receipt, Printer, ArrowLeft, Wallet, Repeat } from 'lucide-react';
import { RebookSheet } from '../components/RebookSheet';
import { useApp } from '../context/AppContext';

const STATUS_STYLES = {
  paid: 'bg-emerald-100 text-emerald-800',
  split: 'bg-teal-100 text-teal-800',
  held: 'bg-amber-100 text-amber-900',
  releasing: 'bg-sky-100 text-sky-800',
  refunding: 'bg-orange-100 text-orange-800',
  refunded: 'bg-red-100 text-red-800',
  pending: 'bg-slate-100 text-slate-600',
};

const STATUS_LABELS = {
  paid: 'Released to artisan', split: 'Split settled', held: 'Held in escrow',
  releasing: 'Releasing', refunding: 'Refund in progress', refunded: 'Refunded',
  pending: 'Payment pending',
};

const OUTCOME_COPY = {
  released_to_artisan: 'Escrow was released to the artisan after completion was confirmed.',
  split_settled: 'A dispute decision split the held funds between you and the artisan.',
  refunded: 'This payment was refunded to you.',
  held_in_escrow: 'Funds are held in escrow until completion is confirmed or a dispute is decided.',
  releasing: 'Release to the artisan is in progress.',
  refunding: 'Your refund is in progress.',
  pending: 'This checkout has not been confirmed as paid.',
};

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function ReceiptView({ receipt, onBack }) {
  const { navigateTo } = useApp();
  const rows = [
    ['Job budget', formatNaira(receipt.budget)],
    ['Platform fee', formatNaira(receipt.platform_fee)],
  ];
  if (receipt.guarantee_levy?.kobo > 0) {
    rows.push([
      `Guarantee levy${receipt.guarantee?.levy_percent ? ` (${receipt.guarantee.levy_percent}%)` : ''}`,
      formatNaira(receipt.guarantee_levy),
    ]);
  }
  if (receipt.promo_discount?.kobo > 0) {
    rows.push([`Promo discount${receipt.promo_code ? ` (${receipt.promo_code})` : ''}`, `−${formatNaira(receipt.promo_discount)}`]);
  }
  if (receipt.wallet_applied?.kobo > 0) {
    rows.push(['Wallet credit applied', `−${formatNaira(receipt.wallet_applied)}`]);
  }
  if (receipt.promo_discount?.kobo > 0 || receipt.wallet_applied?.kobo > 0) {
    rows.push(['Paid by card', formatNaira(receipt.cash_paid)]);
  }
  rows.push(['Total escrow value', formatNaira(receipt.total_paid)]);
  if (receipt.proforma_disbursed?.kobo > 0) {
    rows.push(['Paid to suppliers (materials)', formatNaira(receipt.proforma_disbursed)]);
  }
  if (receipt.outcome === 'released_to_artisan' || receipt.outcome === 'split_settled') {
    rows.push(['Artisan received', formatNaira(receipt.artisan_net)]);
  }
  if (receipt.refund_amount?.kobo > 0) {
    rows.push(['Refunded to you', formatNaira(receipt.refund_amount)]);
    if (receipt.refund_wallet?.kobo > 0) {
      rows.push(['  of which back to wallet', formatNaira(receipt.refund_wallet)]);
    }
    if (receipt.refund_cash?.kobo > 0) {
      rows.push(['  of which to your card', formatNaira(receipt.refund_cash)]);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between no-print">
        <button onClick={onBack} className="flex items-center gap-1.5 text-xs font-bold text-[#147A84]">
          <ArrowLeft className="w-4 h-4" /> All payments
        </button>
        <button
          onClick={() => window.print()}
          className="px-3 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
        >
          <Printer className="w-3.5 h-3.5" /> Print / Save PDF
        </button>
      </div>

      <div className="print-area bg-white p-6 rounded-3xl border border-slate-200 shadow-card space-y-4">
        <div className="text-center space-y-1">
          <p className="font-extrabold text-lg text-[#0E3B40] font-['Outfit',sans-serif]">Artiva</p>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Payment Receipt</p>
          <p className="text-[11px] text-slate-500 break-all">Receipt no: {receipt.receipt_number}</p>
        </div>

        <div className="text-xs space-y-1.5 text-slate-600 border-t border-dashed border-slate-200 pt-3">
          <div className="flex justify-between gap-3"><span>Client</span><strong className="text-[#0E3B40] text-right">{receipt.client_name || '-'}</strong></div>
          <div className="flex justify-between gap-3"><span>Artisan</span><strong className="text-[#0E3B40] text-right">{receipt.artisan_name || '-'}</strong></div>
          <div className="flex justify-between gap-3"><span>Job</span><strong className="text-[#0E3B40] text-right">{receipt.job?.title || receipt.job?.trade || '-'}</strong></div>
          {receipt.job?.trade && (
            <div className="flex justify-between gap-3"><span>Trade</span><span>{receipt.job.trade}</span></div>
          )}
          <div className="flex justify-between gap-3"><span>Paid</span><span>{formatDate(receipt.dates?.paid_at)}</span></div>
          {receipt.dates?.released_at && (
            <div className="flex justify-between gap-3"><span>Released</span><span>{formatDate(receipt.dates.released_at)}</span></div>
          )}
          {receipt.dates?.refunded_at && (
            <div className="flex justify-between gap-3"><span>Refunded</span><span>{formatDate(receipt.dates.refunded_at)}</span></div>
          )}
        </div>

        <div className="text-xs space-y-1.5 border-t border-dashed border-slate-200 pt-3">
          {rows.map(([label, value], i) => (
            <div key={label} className={`flex justify-between ${label === 'Total paid' ? 'font-extrabold text-[#0E3B40] text-sm' : 'text-slate-600'}`}>
              <span>{label}</span><span>{value}</span>
              {i === -1 ? null : null}
            </div>
          ))}
        </div>

        {receipt.proformas?.length > 0 && (
          <div className="text-xs space-y-1.5 border-t border-dashed border-slate-200 pt-3">
            <p className="font-bold text-[#0E3B40]">Supplier invoices</p>
            {receipt.proformas.map((p) => (
              <div key={p.id} className="flex justify-between text-slate-600">
                <span>{p.supplier_name || 'Supplier'} ({p.status})</span>
                <span>{formatNaira(p.amount)}</span>
              </div>
            ))}
          </div>
        )}

        <p className="text-[11px] text-slate-500 bg-[#F4F8F8] rounded-xl p-3">
          {OUTCOME_COPY[receipt.outcome] || `Escrow status: ${receipt.escrow_status || 'unknown'}.`}
          {receipt.disputed ? ' A dispute is currently open on this job and funds are frozen.' : ''}
        </p>
        {receipt.guarantee && (
          <div className="text-[11px] text-slate-500 bg-[#F4F8F8] rounded-xl p-3 space-y-2 no-print">
            <p>
              Guarantee levy paid for this job: cover up to {formatKobo(receipt.guarantee.cap_kobo)}
              {' '}for eligible damage, incomplete work or theft, claimed within{' '}
              {receipt.guarantee.claim_window_days} days after completion with photo evidence.
              {receipt.guarantee.levy_refunded?.kobo > 0
                ? ` Levy refunded: ${formatNaira(receipt.guarantee.levy_refunded)}.`
                : ''}
            </p>
            <button
              type="button"
              onClick={() => navigateTo('guarantee_claims', { routeParams: { jobId: receipt.job?.id } })}
              className="font-bold text-[#147A84] underline"
            >
              Open or view a guarantee claim for this job
            </button>
          </div>
        )}
        {receipt.references?.transfer && (
          <p className="text-[11px] text-slate-500 break-all">Transfer ref: {receipt.references.transfer}</p>
        )}
      </div>
    </div>
  );
}

export function ClientPaymentsScreen() {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [error, setError] = useState(null);
  const [rebookJob, setRebookJob] = useState(null);

  const load = useCallback(async (page = 1) => {
    if (page === 1) setLoading(true); else setLoadingMore(true);
    setError(null);
    try {
      const data = await ApiService.getMyPayments({ page, limit: 20 });
      setRows((prev) => (page === 1 ? data.rows : [...prev, ...data.rows]));
      setPagination(data.pagination);
    } catch (err) {
      setError(err?.message || 'Payments could not be loaded.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => { load(1); }, [load]);

  const openReceipt = async (jobId) => {
    setReceiptLoading(true);
    setError(null);
    try {
      setReceipt(await ApiService.getPaymentReceipt(jobId));
    } catch (err) {
      setError(err?.message || 'Receipt could not be loaded.');
    } finally {
      setReceiptLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <div className="no-print">
        <Header title="Payments & Receipts" backTo="client_dash" />
      </div>
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4 animate-fade-in">
        {receipt ? (
          <ReceiptView receipt={receipt} onBack={() => setReceipt(null)} />
        ) : loading ? (
          <SkeletonLoader type="list" />
        ) : error && rows.length === 0 ? (
          <div role="alert" className="bg-white p-6 rounded-2xl border border-red-200 text-center text-xs text-red-700 space-y-3">
            <p>Couldn&apos;t load your payments: {error}</p>
            <button onClick={() => load(1)} className="px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">
              Try Again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
            No payments yet. When you pay for a job, the payment and its receipt will appear here.
          </div>
        ) : (
          <>
            <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-[#147A84]" /> Payment History
            </h3>
            <div className="space-y-2.5">
              {rows.map((row) => (
                <div
                  key={row.reference}
                  className="w-full text-left bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-2"
                >
                <button
                  onClick={() => openReceipt(row.job_id)}
                  disabled={receiptLoading}
                  className="w-full text-left space-y-2 disabled:opacity-60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-xs text-[#0E3B40] truncate">
                        {row.job_title || `${row.trade || 'Job'} request`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {[row.artisan_name, formatDate(row.paid_at || row.created_at)].filter(Boolean).join(' • ')}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 text-[11px] font-extrabold rounded-full shrink-0 ${STATUS_STYLES[row.status] || 'bg-slate-100 text-slate-600'}`}>
                      {STATUS_LABELS[row.status] || row.status}
                      {row.disputed ? ' • Disputed' : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 flex items-center gap-1">
                      <Receipt className="w-3.5 h-3.5" /> View receipt
                    </span>
                    <span className="font-extrabold text-[#0E3B40]">{formatNaira(row.total_paid)}</span>
                  </div>
                  {row.refund_amount?.kobo > 0 && (
                    <p className="text-[11px] text-red-700">Refunded to you: {formatNaira(row.refund_amount)}</p>
                  )}
                </button>
                {['paid', 'split'].includes(row.status) && !row.disputed && (
                  <button
                    onClick={() => setRebookJob({
                      job_id: row.job_id,
                      title: row.job_title,
                      trade: row.trade,
                      artisan_name: row.artisan_name,
                      budget: row.budget?.naira,
                      description: row.job_description || '',
                    })}
                    className="w-full py-2 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 btn-press"
                  >
                    <Repeat className="w-3.5 h-3.5" /> Book Again
                  </button>
                )}
                </div>
              ))}
            </div>
            {pagination && pagination.page < pagination.total_pages && (
              <button
                onClick={() => load(pagination.page + 1)}
                disabled={loadingMore}
                className="w-full py-2.5 bg-white border border-slate-200 text-[#147A84] text-xs font-bold rounded-xl disabled:opacity-50"
              >
                {loadingMore ? 'Loading…' : `Load more (${rows.length} of ${pagination.total})`}
              </button>
            )}
            {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
          </>
        )}
      </main>
      {rebookJob && <RebookSheet job={rebookJob} onClose={() => setRebookJob(null)} />}
    </div>
  );
}
