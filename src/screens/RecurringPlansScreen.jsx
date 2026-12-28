import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatScheduled } from '../services';
import { Repeat, Pause, Play, SkipForward, X, Check, Plus } from 'lucide-react';
import { OrgBookingPicker, orgPickerInitial } from '../components/OrgBookingPicker';

const CADENCE_LABEL = { weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly' };
const STATUS_LABEL = {
  pending_artisan: 'Waiting for artisan to accept',
  active: 'Active',
  paused: 'Paused',
  cancelled: 'Cancelled',
  declined: 'Declined by artisan',
  completed: 'Completed',
};

/**
 * Recurring plans: the visit job is created automatically ahead of each
 * occurrence, but payment is still per visit through escrow, the client
 * is never auto-charged, and an unpaid visit auto-cancels at its deadline.
 */
export function RecurringPlansScreen() {
  const { currentUser, navigateTo, showToast, t, routeParams } = useApp();
  const isClient = currentUser?.role !== 'artisan';
  const [plans, setPlans] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [orgBooking, setOrgBooking] = useState(() => orgPickerInitial(routeParams));
  const [form, setForm] = useState({
    source: '', cadence: 'weekly', startDate: '', timeLocal: '10:00',
    durationMinutes: 120, budget: '', description: '', endDate: '', maxOccurrences: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [planList, jobList] = await Promise.all([
        ApiService.listRecurringPlans(),
        ApiService.getJobs().catch(() => []),
      ]);
      setPlans(planList);
      setJobs(jobList);
      if (isClient) setFavorites(await ApiService.getFavorites().catch(() => []));
    } catch (err) {
      setError(err?.message || 'Recurring plans could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [isClient]);

  useEffect(() => { load(); }, [load]);

  const completedJobs = jobs.filter((j) => j.status === 'completed' && j.artisan_id);
  const unpaidOccurrences = jobs.filter(
    (j) => j.recurring_plan_id && ['open', 'matched'].includes(j.status)
      && ['unfunded', 'pending'].includes(j.escrow_status || 'unfunded'),
  );

  const act = async (planId, action, success) => {
    setBusyId(planId);
    try {
      await ApiService.recurringPlanAction(planId, action);
      showToast(success, 'success');
      await load();
    } catch (err) {
      showToast(err?.message || 'Action failed. Please try again.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const create = async (e) => {
    e.preventDefault();
    const [kind, id] = String(form.source).split(':');
    if (!kind || !id) { showToast('Choose a favorite artisan or a completed job first.', 'error'); return; }
    const sourceJob = kind === 'job' ? completedJobs.find((j) => j.job_id === id) : null;
    const artisanId = kind === 'job' ? sourceJob?.artisan_id : id;
    setBusyId('create');
    try {
      if (orgBooking?.org_id && !orgBooking.property_id) {
        showToast('Select the property this plan is for, or book as personal.', 'error');
        return;
      }
      const result = await ApiService.createRecurringPlan({
        artisan_id: artisanId,
        source_job_id: kind === 'job' ? id : undefined,
        trade: sourceJob?.trade,
        description: form.description.trim() || sourceJob?.description,
        budget: form.budget ? Number(form.budget) : sourceJob?.budget,
        location: sourceJob?.location_details,
        cadence: form.cadence,
        start_date: form.startDate,
        time_local: form.timeLocal,
        duration_minutes: Number(form.durationMinutes),
        end_date: form.endDate || undefined,
        max_occurrences: form.maxOccurrences ? Number(form.maxOccurrences) : undefined,
        ...(orgBooking?.org_id ? { org_id: orgBooking.org_id, property_id: orgBooking.property_id } : {}),
      });
      if (result?.approval_required) {
        showToast('Approval requested. No recurring plan has been created yet.', 'info');
        setShowCreate(false);
        navigateTo('organizations');
        return;
      }
      showToast('Recurring plan proposed. The artisan must accept it before visits are created.', 'success');
      setShowCreate(false);
      await load();
    } catch (err) {
      showToast(err?.message || 'Could not create the plan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const inputCls = 'w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
  const labelCls = 'block text-xs font-bold text-slate-600 uppercase tracking-widest mb-1.5';

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('dashboard.recurring')} backTo={isClient ? 'client_dash' : 'artisan_dash'} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4 animate-fade-in">
        <div className="bg-[#E8F5F6] border border-[#147A84]/20 rounded-2xl p-3.5 text-xs text-[#0E3B40]">
          <strong>How it works:</strong> each visit is booked automatically ahead of time, but
          payment is still <strong>per visit</strong> through escrow, you are never auto-charged.
          An unpaid visit auto-cancels at its payment deadline and the plan continues.
        </div>

        {isClient && unpaidOccurrences.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif]">Visits waiting for payment</h3>
            {unpaidOccurrences.map((job) => (
              <div key={job.job_id} className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-2">
                <p className="text-xs text-amber-900">
                  <strong>{job.trade}</strong> · {formatScheduled(job.scheduled_for)} (Africa/Lagos)
                  {job.payment_deadline && <> · pay by <strong>{formatScheduled(job.payment_deadline)}</strong></>}
                </p>
                <button
                  type="button"
                  onClick={() => navigateTo('chat_screen', { job })}
                  className="w-full py-2.5 bg-[#147A84] text-white text-xs font-extrabold rounded-xl btn-press"
                >
                  Open visit & pay through escrow
                </button>
              </div>
            ))}
          </div>
        )}

        {isClient && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="w-full py-3 bg-[#147A84] hover:bg-[#0E5C63] text-white text-xs font-extrabold rounded-2xl flex items-center justify-center gap-1.5 btn-press"
          >
            <Plus className="w-4 h-4" /> {showCreate ? 'Close' : 'New Recurring Plan'}
          </button>
        )}

        {isClient && showCreate && (
          <form onSubmit={create} className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
            <OrgBookingPicker value={orgBooking} onChange={setOrgBooking} />
            <div>
              <label className={labelCls}>Artisan (favorite or past job)</label>
              <select
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                className={inputCls}
                required
              >
                <option value="">Choose…</option>
                {favorites.map((a) => (
                  <option key={`fav-${a.uid}`} value={`favorite:${a.uid}`}>{a.name}, {a.trade} (favorite)</option>
                ))}
                {completedJobs.map((j) => (
                  <option key={`job-${j.job_id}`} value={`job:${j.job_id}`}>{j.trade} job, ₦{Number(j.budget).toLocaleString()} (completed)</option>
                ))}
              </select>
              {favorites.length === 0 && completedJobs.length === 0 && (
                <p className="text-[11px] text-slate-500 mt-1">Favorite an artisan or complete a job first, then set up a recurring plan with them.</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Cadence</label>
                <select value={form.cadence} onChange={(e) => setForm({ ...form, cadence: e.target.value })} className={inputCls}>
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Every 2 weeks</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Duration</label>
                <select value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })} className={inputCls}>
                  {[30, 60, 90, 120, 180, 240, 360, 480].map((m) => (
                    <option key={m} value={m}>{m < 60 ? `${m} mins` : `${m / 60} hr${m > 60 ? 's' : ''}`}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>First visit date</label>
                <input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Time (Africa/Lagos)</label>
                <input type="time" required value={form.timeLocal} onChange={(e) => setForm({ ...form, timeLocal: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Budget per visit (₦)</label>
                <input type="number" min="1" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} placeholder="From past job if blank" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Max visits (optional)</label>
                <input type="number" min="1" max="260" value={form.maxOccurrences} onChange={(e) => setForm({ ...form, maxOccurrences: e.target.value })} className={inputCls} />
              </div>
            </div>
            <div>
              <label className={labelCls}>What needs doing each visit</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="e.g. Full house cleaning, 3-bed flat"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>End date (optional)</label>
              <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className={inputCls} />
            </div>
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="w-full py-3 bg-[#147A84] text-white text-xs font-extrabold rounded-xl disabled:opacity-50 btn-press"
            >
              {busyId === 'create' ? 'Proposing…' : 'Propose Plan to Artisan'}
            </button>
          </form>
        )}

        {loading ? (
          <SkeletonLoader type="card" count={2} />
        ) : error ? (
          <div role="alert" className="bg-white p-6 rounded-2xl border border-red-200 text-center text-xs text-red-700 space-y-3">
            <p>Couldn&apos;t load recurring plans: {error}</p>
            <button type="button" onClick={load} className="px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">Try Again</button>
          </div>
        ) : plans.length === 0 ? (
          <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-3">
            <Repeat className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="font-bold text-[#0E3B40]">No recurring plans yet</h4>
            <p className="text-xs text-slate-500">
              {isClient
                ? 'Set up weekly cleaning, generator servicing and more with an artisan you trust.'
                : 'When a client proposes a recurring plan with you, it will appear here to accept.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {plans.map((plan) => (
              <div key={plan.id} className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-sm text-[#0E3B40]">{plan.title || plan.trade}</p>
                    <p className="text-[11px] text-slate-500">
                      {CADENCE_LABEL[plan.cadence] || plan.cadence} · {plan.time_local} (Africa/Lagos) · ₦{Number(plan.budget).toLocaleString()}/visit
                    </p>
                  </div>
                  <span className="px-2 py-1 bg-[#E8F5F6] text-[#0E5C63] text-[11px] font-bold rounded-full shrink-0">
                    {STATUS_LABEL[plan.status] || plan.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  {plan.generated_count} visit{plan.generated_count === 1 ? '' : 's'} created
                  {plan.next_occurrence_at && <> · next: <strong>{formatScheduled(plan.next_occurrence_at)}</strong></>}
                  {plan.max_occurrences && <> · max {plan.max_occurrences}</>}
                  {plan.end_date && <> · ends {plan.end_date}</>}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {!isClient && plan.status === 'pending_artisan' && (
                    <>
                      <button type="button" disabled={busyId === plan.id} onClick={() => act(plan.id, 'accept', 'Plan accepted. Visits will be created automatically.')} className="flex-1 py-2 bg-emerald-600 text-white text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 disabled:opacity-50 btn-press">
                        <Check className="w-3.5 h-3.5" /> Accept plan
                      </button>
                      <button type="button" disabled={busyId === plan.id} onClick={() => act(plan.id, 'decline', 'Plan declined.')} className="flex-1 py-2 bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold rounded-lg disabled:opacity-50 btn-press">
                        Decline
                      </button>
                    </>
                  )}
                  {isClient && plan.status === 'active' && (
                    <>
                      <button type="button" disabled={busyId === plan.id} onClick={() => act(plan.id, 'pause', 'Plan paused.')} className="flex-1 py-2 bg-slate-50 border border-slate-200 text-[#0E3B40] text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 disabled:opacity-50 btn-press">
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </button>
                      <button type="button" disabled={busyId === plan.id} onClick={() => act(plan.id, 'skip-next', 'Next visit skipped.')} className="flex-1 py-2 bg-slate-50 border border-slate-200 text-[#0E3B40] text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 disabled:opacity-50 btn-press">
                        <SkipForward className="w-3.5 h-3.5" /> Skip next
                      </button>
                    </>
                  )}
                  {isClient && plan.status === 'paused' && (
                    <button type="button" disabled={busyId === plan.id} onClick={() => act(plan.id, 'resume', 'Plan resumed.')} className="flex-1 py-2 bg-emerald-600 text-white text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 disabled:opacity-50 btn-press">
                      <Play className="w-3.5 h-3.5" /> Resume
                    </button>
                  )}
                  {['pending_artisan', 'active', 'paused'].includes(plan.status) && (
                    <button type="button" disabled={busyId === plan.id} onClick={() => act(plan.id, 'cancel', 'Plan cancelled. Paid visits are unaffected.')} className="flex-1 py-2 bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 disabled:opacity-50 btn-press">
                      <X className="w-3.5 h-3.5" /> Cancel plan
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
