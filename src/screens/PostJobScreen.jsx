import React, { useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService, ALL_TRADES, TARGET_LOCATIONS, normalizeTrade } from '../services';
import { OfflineBanner } from '../components/OfflineBanner';
import { Wrench, MapPin, ArrowRight, Zap, FileText, Sparkles } from 'lucide-react';
import { JobHelperSheet } from '../components/JobHelperSheet';
import { ScheduleFields, schedulePayload } from '../components/ScheduleFields';
import { OrgBookingPicker, orgPickerInitial } from '../components/OrgBookingPicker';

export function PostJobScreen({ initialTrade }) {
  const { navigateTo, showToast, t, routeParams } = useApp();

  const [trade, setTrade] = useState(() => normalizeTrade(initialTrade) || 'Plumbers');

  // The selected trade is forwarded through navigation (Find Artisans /
  // dashboard / match list); honour it even if this screen was already open.
  useEffect(() => {
    const forwarded = normalizeTrade(initialTrade);
    if (forwarded) setTrade(forwarded);
  }, [initialTrade]);
  const [location, setLocation] = useState(TARGET_LOCATIONS[0]);
  const [urgency, setUrgency] = useState('Today');
  const [schedule, setSchedule] = useState({ mode: 'asap', scheduledFor: '', durationMinutes: 120 });
  const [mode, setMode] = useState('match');
  const [quoteDeadlineHours, setQuoteDeadlineHours] = useState(24);
  const [description, setDescription] = useState('');
  const [title, setTitle] = useState('');
  // Job helper sheet (docs/AI_JOB_HELPER.md): drafts only, never posts.
  // Opened from the entry card below or via Home ("Describe your problem").
  const [helperOpen, setHelperOpen] = useState(() => Boolean(routeParams?.helper));
  useEffect(() => {
    if (routeParams?.helper) setHelperOpen(true);
  }, [routeParams?.helper]);
  const applyHelperDraft = (result, { useMedianBudget = false } = {}) => {
    const draft = result?.draft || {};
    const suggestedTrade = normalizeTrade(draft.trade);
    if (suggestedTrade) setTrade(suggestedTrade);
    if (draft.title) setTitle(String(draft.title).slice(0, 100));
    if (draft.description) setDescription(String(draft.description));
    if (['Today', 'This Week', 'Flexible'].includes(draft.urgency)) {
      setUrgency(draft.urgency);
      setSchedule((prev) => ({ ...prev, mode: 'asap' }));
    }
    // Budget is only ever filled from the real settled-job median, and
    // only when the user explicitly taps "Use median as my budget".
    const median = result?.price_guidance?.available
      ? Number(result.price_guidance.median?.naira) : NaN;
    if (useMedianBudget && Number.isFinite(median) && median > 0) {
      setBudget(String(Math.round(median)));
    }
    showToast(t('jobHelper.editNote'), 'info');
  };
  const [budget, setBudget] = useState('');
  const [orgBooking, setOrgBooking] = useState(() => orgPickerInitial(routeParams));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const trades = ALL_TRADES;

  const handleSubmitJob = async (e) => {
    e?.preventDefault?.();
    if (!description.trim() || description.length < 5) {
      setError('Please enter a short description of what needs repair.');
      return;
    }
    if (!budget || isNaN(Number(budget)) || Number(budget) <= 0) {
      setError(mode === 'quotes' ? 'Please enter your target budget (₦).' : 'Please enter an estimated job value (₦).');
      return;
    }

    if (schedule.mode === 'scheduled' && !schedule.scheduledFor) {
      setError('Pick a date and time, or choose "As soon as possible".');
      return;
    }
    if (orgBooking?.org_id && !orgBooking.property_id) {
      setError('Select the property this job is for, or book as personal.');
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const res = await ApiService.postJob({
        trade,
        ...(title.trim() ? { title: title.trim() } : {}),
        location,
        urgency,
        description,
        budget: Number(budget),
        mode,
        ...(mode === 'quotes' ? { quote_deadline_hours: quoteDeadlineHours } : {}),
        ...(orgBooking?.org_id ? { org_id: orgBooking.org_id, property_id: orgBooking.property_id } : {}),
        ...schedulePayload(schedule),
      });

      setLoading(false);
      if (res.approval_required) {
        showToast(res.message || 'Approval requested. No job has been created yet.', 'info');
        navigateTo('organizations');
        return;
      }
      if (mode === 'quotes') {
        const invited = res.invited_count;
        showToast(
          invited != null
            ? `Quote request posted, ${invited} artisan${invited === 1 ? '' : 's'} invited to quote.`
            : 'Quote request posted, artisans are being invited to quote.',
          'success'
        );
        navigateTo('client_quotes', { job: res.job });
      } else {
        showToast('Job request posted successfully!', 'success');
        navigateTo('match_list', { job: res.job });
      }
    } catch (err) {
      setLoading(false);
      setError(err.message);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('postJob.title')} backTo="client_dash" />
      <OfflineBanner onRetry={() => {}} />

      <main className="max-w-md md:max-w-2xl mx-auto px-4 py-6">
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-card animate-fade-in space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-2xl bg-[#E8F5F6] text-[#147A84] flex items-center justify-center flex-shrink-0">
              <Wrench className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h1 className="text-lg font-bold font-['Outfit',sans-serif] text-[#0E3B40]">
                {t('postJob.title')}
              </h1>
              <p className="text-xs text-slate-600">
                {t('postJob.subtitle')}
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-semibold rounded-xl">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={() => setHelperOpen(true)}
            className="w-full text-left p-4 bg-[#E8F5F6] border border-[#147A84]/30 rounded-2xl flex items-start gap-3 btn-press"
          >
            <Sparkles className="w-5 h-5 text-[#147A84] flex-shrink-0 mt-0.5" />
            <span>
              <span className="block text-sm font-extrabold text-[#0E3B40]">{t('jobHelper.describeProblem')}</span>
              <span className="block text-xs text-slate-600 leading-relaxed mt-0.5">{t('jobHelper.entryHint')}</span>
            </span>
          </button>

          <form onSubmit={handleSubmitJob} className="space-y-5">
            <div>
              <label className="block text-xs font-bold text-[#0E3B40] uppercase tracking-wider mb-2">
                1. How Do You Want To Hire?
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('match')}
                  aria-pressed={mode === 'match'}
                  className={`py-3 px-2 rounded-2xl text-xs font-bold transition-all border flex flex-col items-center gap-1 ${
                    mode === 'match'
                      ? 'bg-[#147A84] text-white border-[#147A84] shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Zap className="w-4 h-4" />
                  {t('postJob.getMatched')}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('quotes')}
                  aria-pressed={mode === 'quotes'}
                  className={`py-3 px-2 rounded-2xl text-xs font-bold transition-all border flex flex-col items-center gap-1 ${
                    mode === 'quotes'
                      ? 'bg-[#147A84] text-white border-[#147A84] shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  {t('postJob.getQuotes')}
                </button>
              </div>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                {mode === 'quotes'
                  ? 'Up to 5 artisans are invited to send sealed quotes, they never see each other\'s prices. You compare and pick one. Your budget is a target: quotes can come in from 10% to 300% of it, and you only pay the quote you accept (plus the ₦500 platform fee and 1% guarantee levy) into escrow.'
                  : 'We rank available artisans for your job right away and you pick one at your stated job value.'}
              </p>
              {mode === 'quotes' && (
                <div className="mt-3">
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-widest mb-1.5">
                    Quotes close after
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[6, 12, 24, 48].map((hours) => (
                      <button
                        key={hours}
                        type="button"
                        onClick={() => setQuoteDeadlineHours(hours)}
                        aria-pressed={quoteDeadlineHours === hours}
                        className={`py-2.5 px-2 rounded-xl text-xs font-bold transition-all border ${
                          quoteDeadlineHours === hours
                            ? 'bg-[#147A84] text-white border-[#147A84] shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {hours} hrs
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0E3B40] uppercase tracking-wider mb-2">
                2. {t('postJob.trade')}
              </label>
              <select
                value={trade}
                onChange={(e) => setTrade(e.target.value)}
                className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:ring-2 focus:ring-[#147A84]/20 focus:outline-hidden"
              >
                {trades.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <OrgBookingPicker value={orgBooking} onChange={setOrgBooking} />

            {!orgBooking?.org_id && (
            <div>
              <label className="block text-xs font-bold text-[#0E3B40] uppercase tracking-wider mb-2">
                3. {t('postJob.location')}
              </label>
              <div className="relative">
                <select
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full p-3.5 pl-10 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-[#0E3B40] focus:border-[#147A84] focus:ring-2 focus:ring-[#147A84]/20 focus:outline-hidden"
                >
                  {TARGET_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
                <MapPin className="w-4 h-4 text-[#147A84] absolute left-3.5 top-4 pointer-events-none" />
              </div>
            </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#0E3B40] uppercase tracking-wider mb-2">
                4. {t('postJob.when')}
              </label>
              <div className="mb-3">
                <ScheduleFields value={schedule} onChange={setSchedule} />
              </div>
              {schedule.mode === 'asap' && (
              <div className="grid grid-cols-3 gap-2">
                {['Today', 'This Week', 'Flexible'].map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUrgency(u)}
                    className={`py-2.5 px-2 rounded-xl text-xs font-bold transition-all border ${
                      urgency === u
                        ? 'bg-[#147A84] text-white border-[#147A84] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0E3B40] uppercase tracking-wider mb-2">
                5. {t('postJob.budget')}
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-3.5 text-sm font-bold text-slate-600">₦</span>
                <input
                  type="number"
                  min="1"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="e.g. 15000"
                  className="w-full p-3.5 pl-8 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:ring-2 focus:ring-[#147A84]/20 focus:outline-hidden"
                  required
                />
              </div>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                {mode === 'quotes'
                  ? 'Artisans quote against this target (10%–300% of it). You pay only the quote you accept, plus the ₦500 platform fee and 1% guarantee levy, into escrow.'
                  : 'The server locks this job value when payment is initialized. Completion submits the artisan payout.'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0E3B40] uppercase tracking-wider mb-2">
                {t('jobHelper.draftTitle')}
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, 100))}
                placeholder={t('jobHelper.draftTitle')}
                className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:ring-2 focus:ring-[#147A84]/20 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0E3B40] uppercase tracking-wider mb-2">
                6. {t('postJob.description')}
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('postJob.descriptionPlaceholder')}
                rows={3}
                className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:ring-2 focus:ring-[#147A84]/20 focus:outline-hidden"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="min-h-[44px] w-full py-4 bg-[#147A84] hover:bg-[#0E5C63] text-white font-extrabold text-base rounded-2xl flex items-center justify-center gap-2 shadow-xs transition-all btn-press touch-target disabled:opacity-50"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <span>{mode === 'quotes' ? t('postJob.getQuotes') : t('postJob.submit')}</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </form>
        </div>
      </main>
      <JobHelperSheet
        open={helperOpen}
        onClose={() => setHelperOpen(false)}
        onApply={applyHelperDraft}
        initialCity="Abuja"
      />
    </div>
  );
}
