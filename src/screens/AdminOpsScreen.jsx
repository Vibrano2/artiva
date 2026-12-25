import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileText,
  ListChecks,
  Lock,
  MessageCircleWarning,
  RefreshCw,
  RotateCcw,
  Scale,
  Siren,
  Flag,
  UserCheck,
} from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatNaira } from '../services';

const humanize = (value) => String(value || '—').replaceAll('_', ' ');

function shortId(id) {
  if (id === null || id === undefined || id === '') return null;
  const text = String(id);
  return text.length > 12 ? `${text.slice(0, 8)}…` : text;
}

function ageLabel(hours) {
  const value = Number(hours);
  if (!Number.isFinite(value)) return null;
  if (value < 1) return `${Math.max(1, Math.round(value * 60))}m old`;
  if (value < 48) return `${value.toLocaleString('en-NG', { maximumFractionDigits: 1 })}h old`;
  return `${(value / 24).toLocaleString('en-NG', { maximumFractionDigits: 1 })}d old`;
}

function dateTimeLabel(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function IdLine({ entries }) {
  const parts = entries
    .map(([label, id]) => (shortId(id) ? `${label} ${shortId(id)}` : null))
    .filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="text-[11px] text-slate-500 break-all">{parts.join(' · ')}</p>;
}

function Chip({ children, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-600',
    amber: 'bg-amber-100 text-amber-900',
    red: 'bg-red-100 text-red-800',
    teal: 'bg-[#E8F5F6] text-[#147A84]',
  };
  return (
    <span className={`px-2 py-0.5 text-[11px] font-extrabold rounded-full capitalize shrink-0 ${tones[tone] || tones.slate}`}>
      {children}
    </span>
  );
}

function ItemCard({ title, subtitle, amountNaira, chips, children }) {
  return (
    <article className="border border-slate-200/80 rounded-2xl p-3.5 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-bold text-xs text-[#0E3B40] truncate">{title}</p>
          {subtitle ? <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p> : null}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          {amountNaira !== undefined && amountNaira !== null && (
            <strong className="text-xs text-[#0E3B40]">{formatNaira({ naira: amountNaira })}</strong>
          )}
          <div className="flex gap-1 flex-wrap justify-end">{chips}</div>
        </div>
      </div>
      {children}
    </article>
  );
}

function ErrorNote({ error }) {
  if (!error) return null;
  return (
    <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded-xl px-2.5 py-2 break-words">
      {error}
    </p>
  );
}

function QueueSection({
  id, icon: Icon, title, description, queue, linkLabel, onLink, emptyText, children,
}) {
  const count = Number(queue?.count || 0);
  const items = Array.isArray(queue?.items) ? queue.items : [];
  return (
    <section id={id} className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3 scroll-mt-20">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${count > 0 ? 'text-amber-600' : 'text-[#147A84]'}`} />
          <div className="min-w-0">
            <h2 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-2 flex-wrap">
              {title}
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                count > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-50 text-emerald-700'
              }`}>
                {count}
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">{description}</p>
          </div>
        </div>
        {linkLabel && onLink && (
          <button type="button" onClick={onLink}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-bold bg-[#E8F5F6] text-[#147A84] shrink-0">
            {linkLabel} <ArrowRight className="w-3 h-3" />
          </button>
        )}
      </div>
      {count === 0 || items.length === 0 ? (
        <p className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 rounded-xl px-3 py-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {emptyText || 'All clear — nothing waiting here.'}
        </p>
      ) : (
        <div className="space-y-2.5">
          {children}
          {items.length < count && (
            <p className="text-[11px] text-slate-500 text-center">
              Showing {items.length} of {count} — oldest first.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function AdminOpsScreen() {
  const { navigateTo, showToast } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryingKey, setRetryingKey] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await ApiService.getOps());
    } catch (err) {
      setError(err?.message || 'Ops queues could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleRetry = async (retry) => {
    if (!retry) return;
    const target = retry.dispute_id
      ? `dispute ${shortId(retry.dispute_id)}`
      : retry.proforma_id
        ? `proforma ${shortId(retry.proforma_id)}`
        : `job ${shortId(retry.job_id)}`;
    const confirmed = window.confirm(
      `Retry the ${humanize(retry.type)} for ${target}?\n\n`
      + 'This resumes the original operation — it is designed to be safe against double-paying.'
    );
    if (!confirmed) return;
    setRetryingKey(JSON.stringify(retry));
    try {
      const result = await ApiService.retryOps(retry);
      showToast(result?.message || `Retry submitted for ${target}.`, 'success');
      await load();
    } catch (err) {
      showToast(err?.message || 'Retry failed.', 'error');
    } finally {
      setRetryingKey(null);
    }
  };

  const retryButton = (retry) => {
    const key = JSON.stringify(retry);
    const busy = retryingKey === key;
    return (
      <button type="button" disabled={retryingKey !== null} onClick={() => void handleRetry(retry)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50">
        <RotateCcw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy ? 'Retrying…' : `Retry ${humanize(retry.type)}`}
      </button>
    );
  };

  const queues = data?.queues || {};
  const counts = data?.summary?.counts || {};
  const summaryChips = [
    ['ops-stuck-escrows', 'Stuck escrows', counts.stuck_escrows],
    ['ops-failed-executions', 'Failed executions', counts.failed_executions],
    ['ops-open-disputes', 'Open disputes', counts.open_disputes],
    ['ops-pending-verifications', 'Verifications', counts.pending_verifications],
    ['ops-pending-proformas', 'Proformas', counts.pending_proformas],
    ['ops-unpaid-recurring', 'Recurring expiring', counts.unpaid_recurring_expiring],
    ['ops-quote-rounds', 'Quote rounds expiring', counts.quote_rounds_expiring_no_quotes],
    ['ops-safety-incidents', 'Open SOS', counts.safety_incidents_open],
    ['ops-safety-reports', 'Safety reports', counts.safety_reports_open],
    ['ops-failed-whatsapp', 'Failed WhatsApp', counts.failed_whatsapp],
  ];

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Ops queues" backTo="admin_dash" />
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-5">
        <div className="bg-slate-900 text-white p-6 rounded-3xl space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <ListChecks className="w-8 h-8 text-emerald-400 shrink-0" />
              <div>
                <h1 className="text-xl font-bold font-['Outfit',sans-serif]">Ops queues</h1>
                <p className="text-xs text-slate-300">
                  {data
                    ? `${Number(data.summary?.total_actionable || 0)} item(s) need attention`
                      + (data.generated_at ? ` · updated ${dateTimeLabel(data.generated_at) || ''}` : '')
                    : 'Everything stuck, failed, or about to expire — oldest first.'}
                </p>
              </div>
            </div>
            <button type="button" disabled={loading} onClick={() => void load()}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold bg-white/10 text-white disabled:opacity-50 shrink-0">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          {data && (
            <div className="flex flex-wrap gap-1.5">
              {summaryChips.map(([anchor, label, count]) => (
                <button key={anchor} type="button"
                  onClick={() => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth' })}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    Number(count || 0) > 0 ? 'bg-amber-400/20 text-amber-200' : 'bg-white/10 text-slate-300'
                  }`}>
                  {label}: {Number(count || 0)}
                </button>
              ))}
            </div>
          )}
        </div>

        {loading && !data ? (
          <SkeletonLoader type="card" count={3} />
        ) : error && !data ? (
          <div role="alert" className="bg-white p-6 rounded-3xl border border-red-200 text-center text-xs text-red-700 space-y-3">
            <p>Couldn&apos;t load the ops queues: {error}</p>
            <button type="button" onClick={() => void load()}
              className="px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">
              Try again
            </button>
          </div>
        ) : data ? (
          <div className={loading ? 'opacity-60 pointer-events-none space-y-5' : 'space-y-5'}>
            {error && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl p-3">
                Refresh failed: {error} Showing the last loaded queues.
              </p>
            )}
            {data.data_quality?.truncated_any && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <p>
                  Some queues hit the query limit
                  {data.data_quality.query_limit ? ` (${data.data_quality.query_limit} records)` : ''}
                  {' '}— counts may be higher than shown. Work the oldest items first, then refresh.
                </p>
              </div>
            )}

            <QueueSection
              id="ops-stuck-escrows" icon={Lock} title="Stuck escrows"
              description="Funds held longer than expected, or in a state that needs a nudge."
              queue={queues.stuck_escrows}
            >
              {(queues.stuck_escrows?.items || []).map((item, i) => (
                <ItemCard key={item.job_id || i}
                  title={item.title || `${humanize(item.trade)} job`}
                  subtitle={[humanize(item.trade), ageLabel(item.age_hours),
                    item.held_since ? `held since ${dateTimeLabel(item.held_since)}` : null]
                    .filter(Boolean).join(' · ')}
                  amountNaira={item.amount_naira}
                  chips={(
                    <>
                      <Chip tone="amber">{humanize(item.escrow_status)}</Chip>
                      <Chip>{humanize(item.status)}</Chip>
                    </>
                  )}
                >
                  {(item.reasons || []).length > 0 && (
                    <ul className="text-[11px] text-amber-900 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 space-y-0.5 list-disc list-inside">
                      {item.reasons.map((reason, j) => <li key={j}>{reason}</li>)}
                    </ul>
                  )}
                  <IdLine entries={[
                    ['Job', item.job_id], ['Ref', item.payment_reference],
                    ['Client', item.client_id], ['Artisan', item.artisan_id],
                  ]} />
                  {item.retry ? retryButton(item.retry) : (
                    <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      No safe automatic retry — manual check needed.
                    </p>
                  )}
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-failed-executions" icon={AlertTriangle} title="Failed executions"
              description="Releases, refunds, dispute decisions, or proforma payouts that errored mid-flight."
              queue={queues.failed_executions}
            >
              {(queues.failed_executions?.items || []).map((item, i) => (
                <ItemCard key={`${item.kind}-${item.job_id || item.dispute_id || item.proforma_id || i}`}
                  title={item.title || `${humanize(item.trade)} job`}
                  subtitle={[humanize(item.trade),
                    item.since ? `failing since ${dateTimeLabel(item.since)}` : null]
                    .filter(Boolean).join(' · ')}
                  amountNaira={item.amount_naira}
                  chips={<Chip tone="red">{humanize(item.kind)} failed</Chip>}
                >
                  <ErrorNote error={item.error} />
                  <IdLine entries={[
                    ['Job', item.job_id], ['Dispute', item.dispute_id],
                    ['Proforma', item.proforma_id], ['Ref', item.payment_reference],
                  ]} />
                  {item.retry && retryButton(item.retry)}
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-open-disputes" icon={Scale} title="Open disputes"
              description="Frozen funds awaiting a decision, oldest first."
              queue={queues.open_disputes}
              linkLabel="Dispute queue" onLink={() => navigateTo('admin_disputes')}
              emptyText="All clear — no open disputes."
            >
              {(queues.open_disputes?.items || []).map((item, i) => (
                <ItemCard key={item.dispute_id || i}
                  title={item.title || `${humanize(item.trade)} job`}
                  subtitle={[humanize(item.category), humanize(item.trade), ageLabel(item.age_hours),
                    item.created_at ? `opened ${dateTimeLabel(item.created_at)}` : null]
                    .filter(Boolean).join(' · ')}
                  chips={<Chip tone={item.execution_error ? 'red' : 'amber'}>{humanize(item.status)}</Chip>}
                >
                  <ErrorNote error={item.execution_error} />
                  <IdLine entries={[
                    ['Dispute', item.dispute_id], ['Job', item.job_id],
                    ['Client', item.client_id], ['Artisan', item.artisan_id],
                  ]} />
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-pending-verifications" icon={UserCheck} title="Pending verifications"
              description="Artisans waiting on identity review, oldest first."
              queue={queues.pending_verifications}
              linkLabel="Verification queue" onLink={() => navigateTo('admin_queue')}
              emptyText="All clear — no artisans waiting for verification."
            >
              {(queues.pending_verifications?.items || []).map((item, i) => (
                <ItemCard key={item.artisan_id || i}
                  title={item.name || 'Artisan'}
                  subtitle={[humanize(item.trade), ageLabel(item.age_hours),
                    item.created_at ? `applied ${dateTimeLabel(item.created_at)}` : null]
                    .filter(Boolean).join(' · ')}
                >
                  <IdLine entries={[['Artisan', item.artisan_id]]} />
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-pending-proformas" icon={FileText} title="Pending proformas"
              description="Supplier invoices awaiting approval or payout."
              queue={queues.pending_proformas}
              linkLabel="Proforma queue" onLink={() => navigateTo('admin_proforma')}
              emptyText="All clear — no proformas pending."
            >
              {(queues.pending_proformas?.items || []).map((item, i) => (
                <ItemCard key={item.proforma_id || i}
                  title={item.supplier_name || 'Supplier proforma'}
                  subtitle={[ageLabel(item.age_hours),
                    item.created_at ? `submitted ${dateTimeLabel(item.created_at)}` : null]
                    .filter(Boolean).join(' · ')}
                  amountNaira={item.amount_naira}
                  chips={(
                    <>
                      {item.stale && <Chip tone="red">stale</Chip>}
                      <Chip tone="amber">{humanize(item.status)}</Chip>
                    </>
                  )}
                >
                  <ErrorNote error={item.last_error} />
                  <IdLine entries={[['Proforma', item.proforma_id], ['Job', item.job_id]]} />
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-unpaid-recurring" icon={CalendarClock} title="Unpaid recurring visits expiring"
              description="Scheduled recurring jobs whose payment deadline is near or passed."
              queue={queues.unpaid_recurring_expiring}
              emptyText="All clear — no unpaid recurring visits expiring."
            >
              {(queues.unpaid_recurring_expiring?.items || []).map((item, i) => (
                <ItemCard key={item.job_id || i}
                  title={item.title || `${humanize(item.trade)} visit`}
                  subtitle={[humanize(item.trade),
                    item.scheduled_for ? `scheduled ${dateTimeLabel(item.scheduled_for)}` : null,
                    item.payment_deadline ? `pay by ${dateTimeLabel(item.payment_deadline)}` : null]
                    .filter(Boolean).join(' · ')}
                  amountNaira={item.budget_naira}
                  chips={item.overdue ? <Chip tone="red">overdue</Chip> : <Chip tone="amber">expiring</Chip>}
                >
                  <IdLine entries={[
                    ['Job', item.job_id], ['Plan', item.recurring_plan_id],
                    ['Client', item.client_id], ['Artisan', item.artisan_id],
                  ]} />
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-quote-rounds" icon={ClipboardList} title="Quote rounds expiring with no quotes"
              description="Open quote rounds near deadline that no artisan has answered yet."
              queue={queues.quote_rounds_expiring_no_quotes}
              emptyText="All clear — every open quote round has interest or time."
            >
              {(queues.quote_rounds_expiring_no_quotes?.items || []).map((item, i) => (
                <ItemCard key={item.job_id || i}
                  title={item.title || `${humanize(item.trade)} job`}
                  subtitle={[humanize(item.trade),
                    item.quote_deadline ? `quotes close ${dateTimeLabel(item.quote_deadline)}` : null]
                    .filter(Boolean).join(' · ')}
                  amountNaira={item.budget_naira}
                  chips={item.overdue ? <Chip tone="red">overdue</Chip> : <Chip tone="amber">expiring</Chip>}
                >
                  <IdLine entries={[['Job', item.job_id], ['Client', item.client_id]]} />
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-safety-incidents" icon={Siren} title="Open SOS incidents"
              description="Safety incidents awaiting admin action, oldest first. Artiva alerts admins + emergency contacts only — no police integration."
              queue={queues.safety_incidents_open}
              emptyText="All clear — no open SOS incidents."
              linkLabel="Safety queue" onLink={() => navigateTo('admin_safety')}
            >
              {(queues.safety_incidents_open?.items || []).map((item, i) => (
                <ItemCard key={item.incident_id || i}
                  title={`${humanize(item.trade)} SOS`}
                  subtitle={[item.area, ageLabel(item.age_hours),
                    item.created_at ? `triggered ${dateTimeLabel(item.created_at)}` : null]
                    .filter(Boolean).join(' · ')}
                  chips={<Chip tone="red">{humanize(item.status)}</Chip>}
                >
                  <IdLine entries={[
                    ['Incident', item.incident_id], ['Job', item.job_id],
                    ['Triggered by', item.triggerer_id],
                  ]} />
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-safety-reports" icon={Flag} title="Open safety reports"
              description="User reports awaiting review, oldest first."
              queue={queues.safety_reports_open}
              emptyText="All clear — no open safety reports."
              linkLabel="Safety queue" onLink={() => navigateTo('admin_safety')}
            >
              {(queues.safety_reports_open?.items || []).map((item, i) => (
                <ItemCard key={item.report_id || i}
                  title={`${humanize(item.category)} report`}
                  subtitle={[ageLabel(item.age_hours),
                    item.created_at ? `reported ${dateTimeLabel(item.created_at)}` : null]
                    .filter(Boolean).join(' · ')}
                  chips={<Chip tone="amber">{humanize(item.status)}</Chip>}
                >
                  <IdLine entries={[
                    ['Report', item.report_id], ['Job', item.job_id],
                    ['Reported', item.reported_id],
                  ]} />
                </ItemCard>
              ))}
            </QueueSection>

            <QueueSection
              id="ops-failed-whatsapp" icon={MessageCircleWarning} title="Failed WhatsApp messages"
              description="Notifications that could not be delivered. Phone numbers are masked."
              queue={queues.failed_whatsapp}
              emptyText="All clear — no failed WhatsApp messages."
            >
              {Object.keys(queues.failed_whatsapp?.by_event || {}).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(queues.failed_whatsapp.by_event).map(([event, count]) => (
                    <Chip key={event} tone="amber">{humanize(event)}: {count}</Chip>
                  ))}
                  {Object.entries(queues.failed_whatsapp.status_counts || {}).map(([status, count]) => (
                    <Chip key={status}>{humanize(status)}: {count}</Chip>
                  ))}
                </div>
              )}
              {(queues.failed_whatsapp?.items || []).map((item, i) => (
                <ItemCard key={item.id || i}
                  title={humanize(item.event)}
                  subtitle={[
                    item.phone_last4 ? `phone •••${item.phone_last4}` : null,
                    item.created_at ? `queued ${dateTimeLabel(item.created_at)}` : null,
                    item.updated_at ? `last tried ${dateTimeLabel(item.updated_at)}` : null,
                  ].filter(Boolean).join(' · ')}
                  chips={<Chip tone="red">failed</Chip>}
                >
                  <ErrorNote error={item.error} />
                  <IdLine entries={[
                    ['Message', item.id], ['Recipient', item.recipient_uid], ['Job', item.job_id],
                  ]} />
                </ItemCard>
              ))}
            </QueueSection>
          </div>
        ) : null}
      </main>
    </div>
  );
}
