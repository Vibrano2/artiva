import React, { useState } from 'react';
import { X, Repeat, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { ScheduleFields, schedulePayload } from './ScheduleFields';

/**
 * Repeat-booking confirm/edit sheet. Prefilled from the completed job;
 * budget/description/schedule are editable. If the artisan is unavailable
 * the server 409s and the sheet offers posting as an open job instead.
 * The new job pays through the normal escrow checkout — nothing is charged here.
 */
export function RebookSheet({ job, onClose }) {
  const { navigateTo, showToast } = useApp();
  const [budget, setBudget] = useState(job?.budget ?? job?.job_value ?? '');
  const [description, setDescription] = useState(job?.description || '');
  const [schedule, setSchedule] = useState({ mode: 'asap', scheduledFor: '', durationMinutes: 120 });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [unavailable, setUnavailable] = useState(null);

  if (!job) return null;
  const jobId = job.job_id || job.id;

  const submit = async (openJob = false) => {
    const amount = Number(budget);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a valid budget for the repeat job.');
      return;
    }
    if (!description.trim()) {
      setError('Describe the work needed.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await ApiService.rebookJob(jobId, {
        budget: amount,
        description: description.trim(),
        ...schedulePayload(schedule),
        open_job: openJob,
      });
      showToast(
        result.matched
          ? 'Rebooked with the same artisan. Complete payment to hold funds in escrow.'
          : 'Posted as an open job. Artisans can now be matched.',
        'success',
      );
      onClose();
      navigateTo(result.matched ? 'chat_screen' : 'match_list', { job: result.job });
    } catch (err) {
      if (err?.code === 'ARTISAN_UNAVAILABLE') {
        setUnavailable(err.message || 'This artisan is currently unavailable.');
      } else {
        setError(err?.message || 'Rebooking failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-enter flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Rebook this job">
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[92vh] overflow-y-auto sheet-enter">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-extrabold text-[#0E3B40] font-['Outfit',sans-serif] flex items-center gap-1.5">
              <Repeat className="w-4 h-4 text-[#147A84]" /> Book Again
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {job.trade || 'Job'}{job.artisan_name ? ` with ${job.artisan_name}` : ''} — same artisan, new job, fresh escrow payment.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-2 rounded-full bg-slate-100 text-slate-500 btn-press">
            <X className="w-4 h-4" />
          </button>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Description</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-[#0E3B40] focus:border-[#147A84] focus:ring-4 focus:ring-[#147A84]/10 outline-hidden"
          />
        </label>

        <div className="grid grid-cols-1 gap-3">
          <label className="block space-y-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Budget (₦)</span>
            <input
              type="number"
              min="1"
              inputMode="numeric"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:ring-4 focus:ring-[#147A84]/10 outline-hidden"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">When</span>
          <ScheduleFields value={schedule} onChange={setSchedule} />
        </div>

        {unavailable && (
          <div role="alert" className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-900 space-y-2.5">
            <p className="flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{unavailable}</span>
            </p>
            <button
              onClick={() => submit(true)}
              disabled={submitting}
              className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl disabled:opacity-50 btn-press"
            >
              {submitting ? 'Posting…' : 'Post as Open Job Instead'}
            </button>
          </div>
        )}

        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}

        <button
          onClick={() => submit(false)}
          disabled={submitting}
          className="w-full py-3.5 bg-[#147A84] hover:bg-[#0E5C63] text-white text-sm font-extrabold rounded-2xl disabled:opacity-50 btn-press touch-target"
        >
          {submitting ? 'Rebooking…' : 'Confirm Rebooking'}
        </button>
        <p className="text-[11px] text-slate-500 text-center">
          No charge yet — you pay through escrow checkout after rebooking.
        </p>
      </div>
    </div>
  );
}
