import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  Briefcase,
  Calculator,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Download,
  FileText,
  Landmark,
  Link2,
  Lock,
  Minus,
  Percent,
  RefreshCw,
  Repeat,
  RotateCcw,
  Scale,
  Share2,
  Tag,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatNaira } from '../services';

// Dates are Lagos calendar dates sent as YYYY-MM-DD. Presets are computed
// from the admin's local date (Africa/Lagos for our admins); the backend
// buckets the series in Africa/Lagos either way.
function toYmd(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function presetRange(days) {
  const to = new Date();
  const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - (days - 1));
  return { from: toYmd(from), to: toYmd(to) };
}

function shortDate(ymd) {
  if (!ymd) return '—';
  const d = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? ymd
    : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

const fmtInt = (n) => Number(n || 0).toLocaleString('en-NG');
const fmtPercent = (n) => `${Number(n || 0).toLocaleString('en-NG', { maximumFractionDigits: 1 })}%`;
const compactNaira = (n) => `₦${new Intl.NumberFormat('en-NG', {
  notation: 'compact',
  maximumFractionDigits: 1,
}).format(Number(n || 0))}`;
const humanize = (value) => String(value || '—').replaceAll('_', ' ');

/**
 * Change vs the previous period. `invert` marks metrics where up is bad
 * (refunds, disputes, cancellations). A null delta means the previous
 * period was zero — "new" when there is current activity, else "—".
 */
function DeltaChip({ deltaPercent, currentValue = 0, invert = false, points = false }) {
  if (deltaPercent === null || deltaPercent === undefined || !Number.isFinite(Number(deltaPercent))) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-500">
        {Number(currentValue) > 0 ? 'new vs prev' : '— vs prev'}
      </span>
    );
  }
  const delta = Number(deltaPercent);
  const flat = delta === 0;
  const good = invert ? delta < 0 : delta > 0;
  const Icon = flat ? Minus : delta > 0 ? TrendingUp : TrendingDown;
  const tone = flat
    ? 'bg-slate-100 text-slate-500'
    : good
      ? 'bg-emerald-50 text-emerald-700'
      : 'bg-red-50 text-red-700';
  const magnitude = Math.abs(delta).toLocaleString('en-NG', { maximumFractionDigits: 1 });
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${tone}`}>
      <Icon className="w-3 h-3" />
      {magnitude}{points ? ' pts' : '%'} vs prev
    </span>
  );
}

function KpiCard({ icon: Icon, label, value, sub, delta }) {
  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5 min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
        <Icon className="w-3.5 h-3.5 text-[#147A84] shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      <p className="text-lg sm:text-xl font-extrabold text-[#0E3B40] font-['Outfit',sans-serif] break-words">{value}</p>
      {sub ? <p className="text-[11px] text-slate-500 leading-snug">{sub}</p> : null}
      {delta}
    </div>
  );
}

function SectionCard({ title, sub, children }) {
  return (
    <section className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
      <div>
        <h2 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif]">{title}</h2>
        {sub ? <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p> : null}
      </div>
      {children}
    </section>
  );
}

function LegendDot({ color, label }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

/** Two-line (GMV + revenue) SVG chart with a soft area under GMV. */
function MoneyLineChart({ series }) {
  const width = 720;
  const height = 240;
  const pad = { top: 14, right: 12, bottom: 26, left: 62 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(0, ...series.flatMap((d) => [Number(d.gmv_naira || 0), Number(d.revenue_naira || 0)]));
  const x = (i) => pad.left + (series.length <= 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
  const y = (v) => pad.top + innerH - (max > 0 ? (Number(v || 0) / max) * innerH : 0);
  const line = (key) => series.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
  const area = series.length > 1
    ? `${line('gmv_naira')} L${x(series.length - 1).toFixed(1)},${(pad.top + innerH).toFixed(1)} L${x(0).toFixed(1)},${(pad.top + innerH).toFixed(1)} Z`
    : null;
  const midIndex = Math.floor((series.length - 1) / 2);

  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2">
        <LegendDot color="#147A84" label="GMV (job value paid)" />
        <LegendDot color="#F59E0B" label="Platform revenue" />
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img"
        aria-label="Daily GMV and platform revenue over the selected period">
        {[0, 0.5, 1].map((fraction) => {
          const gy = pad.top + innerH * (1 - fraction);
          return (
            <g key={fraction}>
              <line x1={pad.left} x2={width - pad.right} y1={gy} y2={gy}
                stroke="#E2E8F0" strokeWidth="1" strokeDasharray={fraction === 0 ? '' : '4 4'} />
              <text x={pad.left - 8} y={gy + 4} textAnchor="end" fontSize="11" fill="#64748B">
                {compactNaira(max * fraction)}
              </text>
            </g>
          );
        })}
        {area && <path d={area} fill="#147A84" opacity="0.12" />}
        {series.length > 1 && (
          <>
            <path d={line('gmv_naira')} fill="none" stroke="#147A84" strokeWidth="2.5" strokeLinejoin="round" />
            <path d={line('revenue_naira')} fill="none" stroke="#F59E0B" strokeWidth="2.5" strokeLinejoin="round" />
          </>
        )}
        {series.length === 1 && (
          <>
            <circle cx={x(0)} cy={y(series[0].gmv_naira)} r="5" fill="#147A84" />
            <circle cx={x(0)} cy={y(series[0].revenue_naira)} r="5" fill="#F59E0B" />
          </>
        )}
        {series.length > 0 && (
          <>
            <text x={pad.left} y={height - 6} fontSize="11" fill="#64748B">{shortDate(series[0].date)}</text>
            {series.length > 2 && (
              <text x={x(midIndex)} y={height - 6} textAnchor="middle" fontSize="11" fill="#64748B">
                {shortDate(series[midIndex].date)}
              </text>
            )}
            {series.length > 1 && (
              <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize="11" fill="#64748B">
                {shortDate(series[series.length - 1].date)}
              </text>
            )}
          </>
        )}
      </svg>
    </div>
  );
}

/** Grouped bars: jobs posted vs completed. Weekly buckets past 31 days. */
function JobsBarChart({ series }) {
  const weekly = series.length > 31;
  const buckets = useMemo(() => {
    if (!weekly) {
      return series.map((d) => ({
        label: shortDate(d.date),
        posted: Number(d.jobs_posted || 0),
        completed: Number(d.jobs_completed || 0),
      }));
    }
    const out = [];
    for (let i = 0; i < series.length; i += 7) {
      const chunk = series.slice(i, i + 7);
      out.push({
        label: `Wk of ${shortDate(chunk[0].date)}`,
        posted: chunk.reduce((sum, d) => sum + Number(d.jobs_posted || 0), 0),
        completed: chunk.reduce((sum, d) => sum + Number(d.jobs_completed || 0), 0),
      });
    }
    return out;
  }, [series, weekly]);

  const width = 720;
  const height = 220;
  const pad = { top: 16, right: 12, bottom: 26, left: 40 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(0, ...buckets.flatMap((b) => [b.posted, b.completed]));
  const groupW = buckets.length > 0 ? innerW / buckets.length : innerW;
  const barW = Math.min(26, groupW * 0.36);
  const barH = (v) => (max > 0 ? (v / max) * innerH : 0);
  const midIndex = Math.floor((buckets.length - 1) / 2);

  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2">
        <LegendDot color="#147A84" label="Jobs posted" />
        <LegendDot color="#34D399" label="Jobs completed" />
        {weekly && <span className="text-[11px] text-slate-500">Aggregated by week for readability</span>}
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img"
        aria-label="Jobs posted versus jobs completed over the selected period">
        {[0, 0.5, 1].map((fraction) => {
          const gy = pad.top + innerH * (1 - fraction);
          return (
            <g key={fraction}>
              <line x1={pad.left} x2={width - pad.right} y1={gy} y2={gy}
                stroke="#E2E8F0" strokeWidth="1" strokeDasharray={fraction === 0 ? '' : '4 4'} />
              <text x={pad.left - 8} y={gy + 4} textAnchor="end" fontSize="11" fill="#64748B">
                {fmtInt(Math.round(max * fraction))}
              </text>
            </g>
          );
        })}
        {buckets.map((bucket, i) => {
          const cx = pad.left + groupW * i + groupW / 2;
          const base = pad.top + innerH;
          return (
            <g key={`${bucket.label}-${i}`}>
              <rect x={cx - barW - 1} y={base - barH(bucket.posted)} width={barW}
                height={barH(bucket.posted)} rx="2" fill="#147A84" />
              <rect x={cx + 1} y={base - barH(bucket.completed)} width={barW}
                height={barH(bucket.completed)} rx="2" fill="#34D399" />
              {buckets.length <= 14 && bucket.posted > 0 && (
                <text x={cx - barW / 2 - 1} y={base - barH(bucket.posted) - 4}
                  textAnchor="middle" fontSize="10" fill="#0E3B40">{bucket.posted}</text>
              )}
              {buckets.length <= 14 && bucket.completed > 0 && (
                <text x={cx + barW / 2 + 1} y={base - barH(bucket.completed) - 4}
                  textAnchor="middle" fontSize="10" fill="#0E3B40">{bucket.completed}</text>
              )}
            </g>
          );
        })}
        {buckets.length > 0 && (
          <>
            <text x={pad.left} y={height - 6} fontSize="11" fill="#64748B">{buckets[0].label}</text>
            {buckets.length > 2 && (
              <text x={pad.left + groupW * midIndex + groupW / 2} y={height - 6}
                textAnchor="middle" fontSize="11" fill="#64748B">{buckets[midIndex].label}</text>
            )}
            {buckets.length > 1 && (
              <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize="11" fill="#64748B">
                {buckets[buckets.length - 1].label}
              </text>
            )}
          </>
        )}
      </svg>
    </div>
  );
}

function BreakdownTable({ columns, rows, emptyText }) {
  if (!rows || rows.length === 0) {
    return <p className="text-xs text-slate-500 text-center py-3">{emptyText}</p>;
  }
  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <table className="w-full text-sm min-w-[420px]">
        <thead>
          <tr className="text-left text-slate-500 uppercase tracking-wide text-[11px]">
            {columns.map((col) => (
              <th key={col.key} className={`py-1.5 pr-3 font-bold ${col.align === 'right' ? 'text-right' : ''}`}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.key ?? i} className="border-t border-slate-100">
              {columns.map((col) => (
                <td key={col.key}
                  className={`py-2 pr-3 ${col.align === 'right' ? 'text-right' : ''} ${col.strong ? 'font-bold text-[#0E3B40]' : 'text-slate-600'}`}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PRESETS = [7, 30, 90];
const EXPORT_TYPES = [
  ['jobs', 'Jobs CSV'],
  ['payments', 'Payments CSV'],
  ['payouts', 'Payouts CSV'],
];

export function AdminAnalyticsScreen() {
  const { showToast } = useApp();
  const [preset, setPreset] = useState(30);
  const [range, setRange] = useState(() => presetRange(30));
  const [customFrom, setCustomFrom] = useState(range.from);
  const [customTo, setCustomTo] = useState(range.to);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(null);

  const load = useCallback(async (nextRange) => {
    setLoading(true);
    setError(null);
    try {
      setData(await ApiService.getAnalytics(nextRange));
    } catch (err) {
      setError(err?.message || 'Analytics could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(presetRange(30)); }, [load]);

  const applyPreset = (days) => {
    const next = presetRange(days);
    setPreset(days);
    setRange(next);
    setCustomFrom(next.from);
    setCustomTo(next.to);
    void load(next);
  };

  const applyCustom = () => {
    if (!customFrom || !customTo) {
      showToast('Pick both a start and an end date.', 'error');
      return;
    }
    if (customFrom > customTo) {
      showToast('The start date must be on or before the end date.', 'error');
      return;
    }
    const next = { from: customFrom, to: customTo };
    setPreset('custom');
    setRange(next);
    void load(next);
  };

  const downloadCsv = async (type) => {
    setDownloading(type);
    try {
      const { blob, truncated, rowCount, filename } = await ApiService.downloadAnalyticsCsv(type, range);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (truncated) {
        showToast(
          `Export downloaded but truncated${rowCount !== null ? ` at ${fmtInt(rowCount)} rows` : ''} — narrow the date range for the rest.`,
          'info'
        );
      } else {
        showToast(`Export downloaded${rowCount !== null ? ` (${fmtInt(rowCount)} rows)` : ''}.`, 'success');
      }
    } catch (err) {
      showToast(err?.message || 'Export failed.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const kpis = data?.kpis || {};
  const series = useMemo(() => (Array.isArray(data?.series) ? data.series : []), [data]);
  const allZero = series.length === 0 || series.every(
    (d) => !Number(d.gmv_naira) && !Number(d.revenue_naira) && !Number(d.jobs_posted) && !Number(d.jobs_completed)
  );
  const quality = data?.data_quality || {};
  const showQualityBanner = Number(quality.incomplete_records || 0) > 0 || quality.truncated_any;
  const definitions = data?.definitions && typeof data.definitions === 'object'
    ? Object.entries(data.definitions).filter(([, text]) => typeof text === 'string' && text.trim())
    : [];
  const disputeOutcomes = kpis.disputes?.outcomes || {};

  const moneyDelta = (kpi, invert = false) => (
    <DeltaChip deltaPercent={kpi?.delta_percent} currentValue={kpi?.naira} invert={invert} />
  );
  const countDelta = (kpi, invert = false) => (
    <DeltaChip deltaPercent={kpi?.delta_percent} currentValue={kpi?.value} invert={invert} />
  );

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Analytics" backTo="admin_dash" />
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-[#147A84]" />
          <div>
            <h1 className="text-lg font-bold text-[#0E3B40] font-['Outfit',sans-serif]">Platform analytics</h1>
            <p className="text-[11px] text-slate-500">
              {data?.range
                ? `${shortDate(data.range.from)} – ${shortDate(data.range.to)} (${data.range.days} days, ${data.range.timezone || 'Africa/Lagos'})`
                  + (data.range.previous ? ` · vs ${shortDate(data.range.previous.from)} – ${shortDate(data.range.previous.to)}` : '')
                : 'Money and activity for the selected period, vs the period before it.'}
            </p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((days) => (
              <button key={days} type="button" disabled={loading} onClick={() => applyPreset(days)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold disabled:opacity-50 ${
                  preset === days ? 'bg-[#147A84] text-white' : 'bg-slate-50 text-slate-600 border border-slate-200'
                }`}>
                Last {days} days
              </button>
            ))}
            <button type="button" disabled={loading} onClick={() => void load(range)}
              className="ml-auto inline-flex items-center gap-1.5 min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold bg-[#E8F5F6] text-[#147A84] disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[11px] font-bold text-slate-500">
              From
              <input type="date" value={customFrom} max={customTo || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="mt-1 block bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-sm text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden" />
            </label>
            <label className="text-[11px] font-bold text-slate-500">
              To
              <input type="date" value={customTo} min={customFrom || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
                className="mt-1 block bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-sm text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden" />
            </label>
            <button type="button" disabled={loading} onClick={applyCustom}
              className={`px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-50 ${
                preset === 'custom' ? 'bg-[#0E3B40] text-white' : 'bg-[#147A84] text-white'
              }`}>
              Apply range
            </button>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            {EXPORT_TYPES.map(([type, label]) => (
              <button key={type} type="button" disabled={downloading !== null}
                onClick={() => void downloadCsv(type)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold bg-white border border-slate-200 text-[#0E3B40] disabled:opacity-50">
                <Download className="w-3.5 h-3.5 text-[#147A84]" />
                {downloading === type ? 'Preparing…' : label}
              </button>
            ))}
            <span className="text-[11px] text-slate-500 self-center">Exports use the selected range.</span>
          </div>
        </div>

        {loading && !data ? (
          <>
            <SkeletonLoader type="metrics" />
            <SkeletonLoader type="card" count={2} />
          </>
        ) : error && !data ? (
          <div role="alert" className="bg-white p-6 rounded-3xl border border-red-200 text-center text-xs text-red-700 space-y-3">
            <p>Couldn&apos;t load analytics: {error}</p>
            <button type="button" onClick={() => void load(range)}
              className="px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">
              Try again
            </button>
          </div>
        ) : data ? (
          <div className={loading ? 'opacity-60 pointer-events-none space-y-5' : 'space-y-5'}>
            {error && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl p-3">
                Refresh failed: {error} Showing the last loaded figures.
              </p>
            )}

            {showQualityBanner && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Data quality
                </p>
                {Number(quality.incomplete_records || 0) > 0 && (
                  <p>
                    {fmtInt(quality.incomplete_records)} record(s) are missing amounts and are excluded
                    from money totals.
                  </p>
                )}
                {quality.truncated_any && (
                  <p>
                    Some figures hit the query limit{quality.query_limit ? ` (${fmtInt(quality.query_limit)} records)` : ''}
                    {' '}and may be understated — narrow the date range.
                  </p>
                )}
                {(quality.notes || []).map((note, i) => <p key={i}>{note}</p>)}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              <KpiCard icon={DollarSign} label="GMV" value={formatNaira(kpis.gmv)}
                sub={`${fmtInt(kpis.gmv?.count)} paid job(s)`} delta={moneyDelta(kpis.gmv)} />
              <KpiCard icon={Landmark} label="Platform revenue" value={formatNaira(kpis.platform_revenue)}
                sub={`Fees ${formatNaira(kpis.platform_revenue?.fees)} + commission ${formatNaira(kpis.platform_revenue?.commission)} − promo ${formatNaira(kpis.platform_revenue?.promo_discounts)}`}
                delta={moneyDelta(kpis.platform_revenue)} />
              <KpiCard icon={Tag} label="Promo discounts" value={formatNaira(kpis.promo_discounts)}
                sub={`${fmtInt(kpis.promo_discounts?.count)} settled job(s) discounted`}
                delta={moneyDelta(kpis.promo_discounts, true)} />
              <KpiCard icon={Wallet} label="Wallet liability" value={formatNaira(kpis.wallet_liability_current)}
                sub="Credit outstanding now (available + reserved)" />
              <KpiCard icon={Wallet} label="Wallet issued" value={formatNaira(kpis.wallet_credits_issued)}
                sub={`${fmtInt(kpis.wallet_credits_issued?.count)} grant(s)/reward(s)`}
                delta={moneyDelta(kpis.wallet_credits_issued)} />
              <KpiCard icon={Wallet} label="Wallet redeemed" value={formatNaira(kpis.wallet_credits_redeemed)}
                sub={`${fmtInt(kpis.wallet_credits_redeemed?.count)} checkout(s)`}
                delta={moneyDelta(kpis.wallet_credits_redeemed)} />
              <KpiCard icon={Wallet} label="Wallet expired" value={formatNaira(kpis.wallet_credits_expired)}
                sub={`${fmtInt(kpis.wallet_credits_expired?.count)} lot(s) expired`}
                delta={moneyDelta(kpis.wallet_credits_expired, true)} />
              <KpiCard icon={Lock} label="Escrow held now" value={formatNaira(kpis.escrow_held_current)}
                sub={`${fmtInt(kpis.escrow_held_current?.count)} job(s) currently held`} />
              <KpiCard icon={Wallet} label="Payouts released" value={formatNaira(kpis.payouts_released)}
                sub={`${fmtInt(kpis.payouts_released?.count)} payout(s)`} delta={moneyDelta(kpis.payouts_released)} />
              <KpiCard icon={RotateCcw} label="Refunds" value={formatNaira(kpis.refunds)}
                sub={`${fmtInt(kpis.refunds?.count)} refund(s)`} delta={moneyDelta(kpis.refunds, true)} />
              <KpiCard icon={FileText} label="Proforma disbursed" value={formatNaira(kpis.proforma_disbursed)}
                sub={`${fmtInt(kpis.proforma_disbursed?.count)} supplier payment(s)`}
                delta={moneyDelta(kpis.proforma_disbursed)} />
              <KpiCard icon={Calculator} label="Avg job value" value={formatNaira(kpis.avg_job_value)}
                sub="Per paid job" delta={moneyDelta(kpis.avg_job_value)} />
              <KpiCard icon={Briefcase} label="Jobs posted" value={fmtInt(kpis.jobs_posted?.value)}
                delta={countDelta(kpis.jobs_posted)} />
              <KpiCard icon={Link2} label="Jobs matched" value={fmtInt(kpis.jobs_matched?.value)}
                delta={countDelta(kpis.jobs_matched)} />
              <KpiCard icon={CheckCircle2} label="Jobs completed" value={fmtInt(kpis.jobs_completed?.value)}
                delta={countDelta(kpis.jobs_completed)} />
              <KpiCard icon={XCircle} label="Jobs cancelled" value={fmtInt(kpis.jobs_cancelled?.value)}
                delta={countDelta(kpis.jobs_cancelled, true)} />
              <KpiCard icon={ClipboardList} label="Quote rounds" value={fmtInt(kpis.quote_rounds?.value)}
                delta={countDelta(kpis.quote_rounds)} />
              <KpiCard icon={Percent} label="Quote accept rate" value={fmtPercent(kpis.quote_accept_rate?.value)}
                sub={`${fmtInt(kpis.quote_accept_rate?.numerator)} of ${fmtInt(kpis.quote_accept_rate?.denominator)} quotes accepted`}
                delta={(
                  <DeltaChip deltaPercent={kpis.quote_accept_rate?.delta_points}
                    currentValue={kpis.quote_accept_rate?.value} points />
                )} />
              <KpiCard icon={Tag} label="Catalogue bookings" value={fmtInt(kpis.catalogue_bookings?.value)}
                sub={`Accepted ${fmtInt(kpis.catalogue_outcomes?.accepted)}, expired ${fmtInt(kpis.catalogue_outcomes?.expired)}, converted ${fmtInt(kpis.catalogue_outcomes?.converted)}, cancelled ${fmtInt(kpis.catalogue_outcomes?.cancelled)}`}
                delta={countDelta(kpis.catalogue_bookings)} />
              <KpiCard icon={Percent} label="Catalogue accept rate" value={fmtPercent(kpis.catalogue_accept_rate?.value)}
                sub={`${fmtInt(kpis.catalogue_accept_rate?.numerator)} of ${fmtInt(kpis.catalogue_accept_rate?.denominator)} bookings accepted`}
                delta={(
                  <DeltaChip deltaPercent={kpis.catalogue_accept_rate?.delta_points}
                    currentValue={kpis.catalogue_accept_rate?.value} points />
                )} />
              <KpiCard icon={Tag} label="Catalogue GMV" value={formatNaira(kpis.catalogue_gmv)}
                sub={`${fmtInt(kpis.catalogue_gmv?.count)} paid catalogue job(s)`}
                delta={moneyDelta(kpis.catalogue_gmv)} />
              <KpiCard icon={Tag} label="Catalogue revenue" value={formatNaira(kpis.catalogue_revenue)}
                sub={`${fmtInt(kpis.catalogue_revenue?.count)} settled catalogue job(s)`}
                delta={moneyDelta(kpis.catalogue_revenue)} />
              <KpiCard icon={Scale} label="Disputes" value={fmtInt(kpis.disputes?.value)}
                sub={`${Number(kpis.disputes?.rate_per_100_paid_jobs || 0).toLocaleString('en-NG', { maximumFractionDigits: 1 })} per 100 paid jobs`
                  + ` · released ${fmtInt(disputeOutcomes.resolved_release)}, refunded ${fmtInt(disputeOutcomes.resolved_refund)},`
                  + ` split ${fmtInt(disputeOutcomes.resolved_split)}, rejected ${fmtInt(disputeOutcomes.rejected)},`
                  + ` withdrawn ${fmtInt(disputeOutcomes.withdrawn)}`}
                delta={countDelta(kpis.disputes, true)} />
              <KpiCard icon={UserPlus} label="New clients" value={fmtInt(kpis.new_clients?.value)}
                delta={countDelta(kpis.new_clients)} />
              <KpiCard icon={Users} label="New artisans" value={fmtInt(kpis.new_artisans?.value)}
                delta={countDelta(kpis.new_artisans)} />
              <KpiCard icon={BadgeCheck} label="Verified artisans" value={fmtInt(kpis.verified_artisans?.value)}
                sub={`${fmtInt(kpis.verified_artisans?.verified_in_period)} verified in period`} />
              <KpiCard icon={Repeat} label="Repeat booking rate" value={fmtPercent(kpis.repeat_booking_rate?.value)}
                sub={`${fmtInt(kpis.repeat_booking_rate?.numerator)} of ${fmtInt(kpis.repeat_booking_rate?.denominator)} clients rebooked`}
                delta={(
                  <DeltaChip deltaPercent={kpis.repeat_booking_rate?.delta_points}
                    currentValue={kpis.repeat_booking_rate?.value} points />
                )} />
              <KpiCard icon={Share2} label="Referral signups" value={fmtInt(kpis.referral_signups?.value)}
                delta={countDelta(kpis.referral_signups)} />
              <KpiCard icon={Share2} label="Referrals qualified" value={fmtInt(kpis.referral_qualified?.value)}
                delta={countDelta(kpis.referral_qualified)} />
              <KpiCard icon={BadgeCheck} label="Trust tiers" value={fmtInt(
                (kpis.trust_tier_distribution?.trusted || 0)
                + (kpis.trust_tier_distribution?.top_pro || 0)
                + (kpis.trust_tier_distribution?.elite || 0))}
                sub={`Trusted ${fmtInt(kpis.trust_tier_distribution?.trusted)}, Top Pro ${fmtInt(kpis.trust_tier_distribution?.top_pro)}, Elite ${fmtInt(kpis.trust_tier_distribution?.elite)}, Verified ${fmtInt(kpis.trust_tier_distribution?.verified)}, Unverified ${fmtInt(kpis.trust_tier_distribution?.unverified)}`} />
            </div>

            {data.current && (
              <p className="text-[11px] text-slate-500 px-1">
                Right now: {fmtInt(data.current.users?.total)} users
                {' '}({fmtInt(data.current.users?.clients)} clients, {fmtInt(data.current.users?.artisans)} artisans,
                {' '}{fmtInt(data.current.users?.verified_artisans)} verified)
                {' '}· {fmtInt(data.current.open_disputes)} open dispute(s)
              </p>
            )}

            {allZero ? (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-2">
                <BarChart3 className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-bold text-[#0E3B40]">No activity in this period yet</p>
                <p className="text-xs text-slate-500">
                  No paid jobs or posted jobs between {shortDate(range.from)} and {shortDate(range.to)}.
                  Try a wider range.
                </p>
              </div>
            ) : (
              <>
                <SectionCard title="GMV vs platform revenue" sub="Per day, Africa/Lagos">
                  <MoneyLineChart series={series} />
                </SectionCard>
                <SectionCard title="Jobs posted vs completed"
                  sub={series.length > 31 ? 'Per week, Africa/Lagos' : 'Per day, Africa/Lagos'}>
                  <JobsBarChart series={series} />
                </SectionCard>
              </>
            )}

            <div className="grid sm:grid-cols-2 gap-5">
              <SectionCard title="Top catalogue services" sub="Fixed-price bookings in this period">
                <BreakdownTable
                  emptyText="No catalogue bookings in this period."
                  rows={(data.breakdowns?.by_catalogue_service || []).map((row) => ({ ...row, key: row.service_id }))}
                  columns={[
                    { key: 'title', label: 'Service', strong: true, render: (r) => r.title },
                    { key: 'bookings', label: 'Bookings', align: 'right', render: (r) => fmtInt(r.bookings) },
                    { key: 'accepted', label: 'Accepted', align: 'right', render: (r) => fmtInt(r.accepted) },
                    { key: 'completed', label: 'Done', align: 'right', render: (r) => fmtInt(r.completed) },
                    { key: 'gmv', label: 'GMV', align: 'right', render: (r) => formatNaira({ naira: r.gmv_naira }) },
                    { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => formatNaira({ naira: r.revenue_naira }) },
                  ]}
                />
              </SectionCard>
              <SectionCard title="By trade">
                <BreakdownTable
                  emptyText="No jobs by trade in this period."
                  rows={(data.breakdowns?.by_trade || []).map((row) => ({ ...row, key: row.trade }))}
                  columns={[
                    { key: 'trade', label: 'Trade', strong: true, render: (r) => humanize(r.trade) },
                    { key: 'jobs', label: 'Jobs', align: 'right', render: (r) => fmtInt(r.jobs_posted) },
                    { key: 'completed', label: 'Done', align: 'right', render: (r) => fmtInt(r.completed) },
                    { key: 'gmv', label: 'GMV', align: 'right', render: (r) => formatNaira({ naira: r.gmv_naira }) },
                    { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => formatNaira({ naira: r.revenue_naira }) },
                  ]}
                />
              </SectionCard>
              <SectionCard title="By city / area">
                <BreakdownTable
                  emptyText="No jobs by area in this period."
                  rows={(data.breakdowns?.by_city_area || []).map((row, i) => ({
                    ...row, key: `${row.city_area || ''}-${row.city || ''}-${i}`,
                  }))}
                  columns={[
                    {
                      key: 'area', label: 'Area', strong: true,
                      render: (r) => [r.city_area, r.city].filter(Boolean).join(', ') || '—',
                    },
                    { key: 'jobs', label: 'Jobs', align: 'right', render: (r) => fmtInt(r.jobs_posted) },
                    { key: 'completed', label: 'Done', align: 'right', render: (r) => fmtInt(r.completed) },
                    { key: 'gmv', label: 'GMV', align: 'right', render: (r) => formatNaira({ naira: r.gmv_naira }) },
                    { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => formatNaira({ naira: r.revenue_naira }) },
                  ]}
                />
              </SectionCard>
              <SectionCard title="Jobs by status" sub="Jobs posted in this period">
                <BreakdownTable
                  emptyText="No jobs posted in this period."
                  rows={(data.breakdowns?.by_job_status || []).map((row) => ({ ...row, key: row.status }))}
                  columns={[
                    { key: 'status', label: 'Status', strong: true, render: (r) => humanize(r.status) },
                    { key: 'count', label: 'Jobs', align: 'right', render: (r) => fmtInt(r.count) },
                  ]}
                />
              </SectionCard>
              <SectionCard title="Payments by outcome">
                <BreakdownTable
                  emptyText="No payments in this period."
                  rows={(data.breakdowns?.by_payment_outcome || []).map((row) => ({ ...row, key: row.outcome }))}
                  columns={[
                    { key: 'outcome', label: 'Outcome', strong: true, render: (r) => humanize(r.outcome) },
                    { key: 'count', label: 'Count', align: 'right', render: (r) => fmtInt(r.count) },
                    { key: 'amount', label: 'Amount', align: 'right', render: (r) => formatNaira({ naira: r.amount_naira }) },
                  ]}
                />
              </SectionCard>
            </div>

            <div className="text-[11px] text-slate-500 space-y-1 px-1">
              {definitions.length > 0 ? (
                definitions.map(([key, text]) => (
                  <p key={key}><strong className="capitalize">{humanize(key)}:</strong> {text}</p>
                ))
              ) : (
                <>
                  <p>GMV is the job value clients paid into escrow in the period.</p>
                  <p>
                    Platform revenue is the match fees plus commission actually kept — counted when funds
                    are released to the artisan or split by a dispute decision, not while held or refunded.
                  </p>
                  <p>Escrow held now is the gross amount currently held, across all periods.</p>
                </>
              )}
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
