import React, { useState } from 'react';
import { CalendarClock, Repeat } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService, formatScheduled } from '../services';

/**
 * Upcoming scheduled jobs (calendar-lite): sorted by slot, with reschedule
 * propose/accept/decline and pre-payment cancel. Times shown Africa/Lagos.
 */
export function UpcomingJobs({ jobs, onChanged }) {
  const { currentUser, navigateTo, showToast } = useApp();
  const [proposingId, setProposingId] = useState(null);
  const [newTime, setNewTime] = useState('');
  const [busyId, setBusyId] = useState(null);

  const upcoming = (jobs || [])
    .filter((j) => j.scheduled_for && new Date(j.scheduled_for) > new Date(Date.now() - 60 * 60 * 1000)
      && ['open', 'matched', 'in_progress'].includes(j.status))
    .sort((a, b) => new Date(a.scheduled_for) - new Date(b.scheduled_for));
  if (upcoming.length === 0) return null;

  const act = async (job, fn, success) => {
    setBusyId(job.job_id);
    try {
      await fn();
      showToast(success, 'success');
      setProposingId(null);
      setNewTime('');
      onChanged?.();
    } catch (err) {
      showToast(err?.message || 'Something went wrong. Please try again.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2.5">
      <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
        <CalendarClock className="w-4 h-4 text-[#147A84]" /> Upcoming Scheduled Jobs
      </h3>
      {upcoming.map((job) => {
        const proposal = job.reschedule_proposal;
        const proposalPending = proposal?.status === 'pending';
        const iProposed = proposalPending && proposal.proposed_by === currentUser?.uid;
        const unpaid = ['unfunded', 'pending'].includes(job.escrow_status || 'unfunded');
        return (
          <div key={job.job_id} className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
            <button
              type="button"
              className="w-full text-left"
              onClick={() => navigateTo('chat_screen', { job })}
            >
              <span className="block font-bold text-xs text-[#0E3B40]">
                {job.trade} {job.recurring_plan_id && <span className="text-[#147A84]">· recurring visit</span>}
              </span>
              <span className="block text-[11px] text-slate-500">
                {formatScheduled(job.scheduled_for)} (Africa/Lagos)
                {job.duration_minutes ? ` · ~${job.duration_minutes} mins` : ''}
                {' · '}{unpaid ? 'payment not yet held' : 'payment held in escrow'}
              </span>
              {job.recurring_plan_id && unpaid && job.payment_deadline && (
                <span className="block text-[11px] font-semibold text-amber-700">
                  Pay by {formatScheduled(job.payment_deadline)} or this visit auto-cancels. Payment is per visit — never auto-charged.
                </span>
              )}
            </button>

            {proposalPending && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-900 space-y-2">
                <p>
                  {iProposed ? 'You proposed' : 'New time proposed'}: <strong>{formatScheduled(proposal.proposed_for)}</strong>
                  {iProposed ? ' — waiting for the other party.' : ''}
                </p>
                {!iProposed && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === job.job_id}
                      onClick={() => act(job, () => ApiService.respondReschedule(job.job_id, true), 'Job rescheduled.')}
                      className="flex-1 py-2 bg-emerald-600 text-white font-bold rounded-lg disabled:opacity-50 btn-press"
                    >
                      Accept new time
                    </button>
                    <button
                      type="button"
                      disabled={busyId === job.job_id}
                      onClick={() => act(job, () => ApiService.respondReschedule(job.job_id, false), 'Reschedule declined; original time stands.')}
                      className="flex-1 py-2 bg-white border border-amber-300 text-amber-900 font-bold rounded-lg disabled:opacity-50 btn-press"
                    >
                      Decline
                    </button>
                  </div>
                )}
              </div>
            )}

            {proposingId === job.job_id ? (
              <div className="flex gap-2">
                <input
                  type="datetime-local"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
                />
                <button
                  type="button"
                  disabled={!newTime || busyId === job.job_id}
                  onClick={() => act(
                    job,
                    () => ApiService.proposeReschedule(job.job_id, {
                      scheduled_for: new Date(newTime).toISOString(),
                      duration_minutes: job.duration_minutes || 120,
                    }),
                    'Reschedule proposed — the other party must accept.',
                  )}
                  className="px-3 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50 btn-press"
                >
                  Propose
                </button>
                <button
                  type="button"
                  onClick={() => setProposingId(null)}
                  className="px-3 py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl btn-press"
                >
                  Back
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setProposingId(job.job_id)}
                  className="flex-1 py-2 bg-slate-50 border border-slate-200 text-[#0E3B40] text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 btn-press"
                >
                  <Repeat className="w-3.5 h-3.5" /> Reschedule
                </button>
                {unpaid && (
                  <button
                    type="button"
                    disabled={busyId === job.job_id}
                    onClick={() => act(job, () => ApiService.cancelJob(job.job_id), 'Job cancelled. No funds were held.')}
                    className="flex-1 py-2 bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold rounded-lg disabled:opacity-50 btn-press"
                  >
                    Cancel (free, unpaid)
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
