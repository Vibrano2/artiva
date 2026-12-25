import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronRight, Circle, GraduationCap, ListChecks } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Onboarding checklist card: every item is computed server-side from real
 * state (profile, ID verification, bank registration, availability,
 * catalogue decision, public profile, first completed job, trust tier).
 * Tapping an item follows its deep link. Academy progress links through
 * to the Academy screen.
 */
export function OnboardingChecklistCard({ checklist: provided = null, showAcademyLink = true }) {
  const { navigateTo, t } = useApp();
  const [checklist, setChecklist] = useState(provided);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setChecklist(await ApiService.getAcademyChecklist());
      setError(null);
    } catch (err) {
      setError(err?.message || 'Checklist could not be loaded.');
    }
  }, []);

  useEffect(() => {
    if (provided) { setChecklist(provided); return; }
    void load();
  }, [provided, load]);

  if (!checklist) {
    return (
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-2">
        <h3 className="font-bold text-sm text-[#0E3B40] flex items-center gap-2">
          <ListChecks className="w-4 h-4 text-[#147A84]" /> {t('academy.onboarding')}
        </h3>
        {error ? (
          <>
            <p className="text-xs text-slate-500">{error}</p>
            <button type="button" onClick={load} className="text-xs font-bold text-[#147A84] underline">
              {t('errors.tryAgain')}
            </button>
          </>
        ) : (
          <div className="flex justify-center py-4">
            <div className="w-7 h-7 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </div>
    );
  }

  const percent = checklist.progress_percent ?? 0;
  return (
    <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-sm text-[#0E3B40] flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-[#147A84]" /> {t('academy.onboarding')}
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {t('academy.onboardingProgress', {
              completed: checklist.completed, total: checklist.total, percent,
            })}
          </p>
        </div>
        <span className="text-lg font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">{percent}%</span>
      </div>
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden" aria-hidden="true">
        <div className="stepper-bar h-full bg-[#147A84] rounded-full" style={{ width: `${percent}%` }} />
      </div>
      {percent === 100 && (
        <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
          {t('academy.checklistComplete')}
        </p>
      )}
      <ul className="divide-y divide-slate-100">
        {(checklist.items || []).map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => item.deep_link?.screen && navigateTo(item.deep_link.screen)}
              className="w-full py-2.5 flex items-start gap-2.5 text-left"
            >
              {item.complete
                ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                : <Circle className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />}
              <span className="flex-1 min-w-0">
                <span className={`block text-xs font-bold ${item.complete ? 'text-slate-500' : 'text-[#0E3B40]'}`}>
                  {item.label}
                </span>
                <span className="block text-[11px] text-slate-500">{item.detail}</span>
              </span>
              {!item.complete && <ChevronRight className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />}
            </button>
          </li>
        ))}
      </ul>
      {showAcademyLink && (
        <button
          type="button"
          onClick={() => navigateTo('artisan_academy')}
          className="w-full py-2.5 bg-[#E8F5F6] text-[#0E5C63] text-xs font-bold rounded-xl flex items-center justify-center gap-1.5"
        >
          <GraduationCap className="w-4 h-4" /> {t('academy.title')}
        </button>
      )}
    </div>
  );
}
