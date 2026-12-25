import React, { useState } from 'react';
import { Sparkles, X, AlertTriangle, BadgeInfo } from 'lucide-react';
import { ApiService } from '../services';
import { useApp } from '../context/AppContext';

const LANGUAGE_NAMES = {
  en: 'English', ha: 'Hausa', yo: 'Yoruba', ig: 'Igbo', pcm: 'Nigerian Pidgin',
};

/**
 * "Describe your problem" helper sheet (docs/AI_JOB_HELPER.md).
 * Produces a labelled draft (AI or smart suggestion (no AI)) plus
 * fair-price guidance from real settled jobs. It never posts: "Use this
 * draft" only prefills the editable Post Job form via onApply.
 * A BYOK key lives in this component's state only — never storage.
 */
export function JobHelperSheet({ open, onClose, onApply, initialCity = '' }) {
  const { t, language, formatCurrency, formatDate } = useApp();
  const [problem, setProblem] = useState('');
  const [city, setCity] = useState(initialCity);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [showByok, setShowByok] = useState(false);
  const [byok, setByok] = useState({ provider: 'openai', apiKey: '', model: '' });

  const closeSheet = () => {
    // The BYOK key never outlives the sheet.
    setByok((prev) => ({ ...prev, apiKey: '' }));
    onClose();
  };

  if (!open) return null;

  const money = (value) => formatCurrency(value?.naira ?? value ?? 0);

  const handleDraft = async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await ApiService.draftJobWithHelper({
        description: problem,
        city: city.trim() || undefined,
        language,
        byok: byok.apiKey.trim()
          ? { provider: byok.provider, apiKey: byok.apiKey.trim(), model: byok.model.trim() || undefined }
          : undefined,
      });
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const guidance = result?.price_guidance;
  const draft = result?.draft;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-enter p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={t('jobHelper.title')}>
      <div className="bg-white w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#E8F5F6] text-[#147A84] flex items-center justify-center flex-shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0E3B40]">{t('jobHelper.describeProblem')}</h2>
              <p className="text-[11px] text-slate-500 leading-relaxed">{t('jobHelper.subtitle')}</p>
            </div>
          </div>
          <button type="button" onClick={closeSheet} aria-label={t('common.close')} className="p-2 text-slate-500 hover:text-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-semibold rounded-xl">{error}</div>
        )}

        <div>
          <textarea
            value={problem}
            onChange={(e) => setProblem(e.target.value.slice(0, 2000))}
            placeholder={t('jobHelper.placeholder')}
            rows={4}
            className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:ring-2 focus:ring-[#147A84]/20 focus:outline-hidden"
          />
          <p className="text-[11px] text-slate-500 mt-1 text-right">{problem.length}/2000</p>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">
            {t('jobHelper.cityLabel')}
          </label>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value.slice(0, 80))}
            placeholder={t('jobHelper.cityPlaceholder')}
            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
          />
        </div>

        <div className="border border-slate-200 rounded-2xl">
          <button
            type="button"
            onClick={() => setShowByok((v) => !v)}
            aria-expanded={showByok}
            className="w-full text-left px-4 py-3 text-xs font-bold text-[#0E3B40]"
          >
            {t('jobHelper.byokTitle')}
          </button>
          {showByok && (
            <div className="px-4 pb-4 space-y-3">
              <p className="text-[11px] text-slate-500 leading-relaxed">{t('jobHelper.byokHint')}</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">
                  {t('jobHelper.byokProvider')}
                  <select
                    value={byok.provider}
                    onChange={(e) => setByok({ ...byok, provider: e.target.value })}
                    className="mt-1 w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm normal-case tracking-normal text-[#0E3B40]"
                  >
                    <option value="openai">OpenAI</option>
                    <option value="gemini">Gemini</option>
                  </select>
                </label>
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">
                  {t('jobHelper.byokModel')}
                  <input
                    value={byok.model}
                    onChange={(e) => setByok({ ...byok, model: e.target.value })}
                    className="mt-1 w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm normal-case tracking-normal text-[#0E3B40]"
                  />
                </label>
              </div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest">
                {t('jobHelper.byokKey')}
                <input
                  type="password"
                  autoComplete="off"
                  value={byok.apiKey}
                  onChange={(e) => setByok({ ...byok, apiKey: e.target.value })}
                  className="mt-1 w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm normal-case tracking-normal text-[#0E3B40]"
                />
              </label>
              {byok.apiKey && (
                <button
                  type="button"
                  onClick={() => setByok({ provider: 'openai', apiKey: '', model: '' })}
                  className="text-xs font-bold text-red-600"
                >
                  {t('jobHelper.byokForget')}
                </button>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleDraft}
          disabled={loading || problem.trim().length < 10}
          className="w-full py-3.5 bg-[#147A84] hover:bg-[#0E5C63] text-white font-extrabold text-sm rounded-2xl disabled:opacity-50 btn-press"
        >
          {loading ? t('jobHelper.drafting') : t('jobHelper.getDraft')}
        </button>

        {result && draft && (
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full ${
                result.source === 'ai' ? 'bg-[#147A84] text-white' : 'bg-amber-100 text-amber-800'
              }`}>
                {result.source === 'ai' ? t('jobHelper.sourceAi') : t('jobHelper.sourceRule')}
              </span>
              {result.language?.code && (
                <span className="text-[11px] text-slate-500">
                  {t('jobHelper.languageDetected', { language: LANGUAGE_NAMES[result.language.code] || result.language.code })}
                  {result.language.confidence ? ` (${result.language.confidence})` : ''}
                </span>
              )}
            </div>
            {result.ai?.fallback_note && result.source !== 'ai' && (
              <p className="text-[11px] text-slate-500 leading-relaxed">{result.ai.fallback_note}</p>
            )}

            {(result.warnings || []).some((w) => w.code === 'CONTACT_DETAILS_REMOVED') && (
              <div className="flex gap-2 p-3 bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold rounded-xl leading-relaxed">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span>{t('jobHelper.contactWarning')}</span>
              </div>
            )}

            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t('jobHelper.suggestedTrade')}</dt>
                <dd className="font-bold text-[#0E3B40]">{draft.trade || t('jobHelper.noTrade')}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t('jobHelper.draftTitle')}</dt>
                <dd className="text-[#0E3B40]">{draft.title}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t('jobHelper.draftDescription')}</dt>
                <dd className="text-slate-700 leading-relaxed">{draft.description}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t('jobHelper.urgency')}</dt>
                <dd className="text-[#0E3B40]">{draft.urgency}</dd>
              </div>
            </dl>

            {draft.clarifying_questions?.length > 0 && (
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1">{t('jobHelper.questions')}</p>
                <ul className="list-disc pl-5 text-xs text-slate-600 space-y-1">
                  {draft.clarifying_questions.map((q) => <li key={q}>{q}</li>)}
                </ul>
              </div>
            )}

            {guidance && (
              <div className="p-4 bg-[#F4F8F8] border border-slate-200 rounded-2xl space-y-1.5">
                <p className="flex items-center gap-2 text-xs font-extrabold text-[#0E3B40]">
                  <BadgeInfo className="w-4 h-4 text-[#147A84]" />
                  {t('jobHelper.priceTitle')}
                </p>
                {guidance.available ? (
                  <>
                    <p className="text-sm font-bold text-[#0E3B40]">
                      {t('jobHelper.priceMedian', { median: money(guidance.median) })}
                    </p>
                    <p className="text-xs text-slate-600">
                      {t('jobHelper.priceRange', { low: money(guidance.q1), high: money(guidance.q3) })}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {guidance.period
                        ? t('jobHelper.priceSample', {
                          count: guidance.sample_size,
                          from: formatDate(guidance.period.from),
                          to: formatDate(guidance.period.to),
                        })
                        : guidance.note}
                    </p>
                    {guidance.mixed_sources && (
                      <p className="text-[11px] text-slate-500">{guidance.note}</p>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-slate-500 leading-relaxed">{t('jobHelper.priceInsufficient')}</p>
                )}
              </div>
            )}

            <p className="text-[11px] text-slate-500">{t('jobHelper.editNote')}</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { onApply(result); closeSheet(); }}
                className="py-3 bg-[#147A84] hover:bg-[#0E5C63] text-white font-extrabold text-sm rounded-2xl btn-press"
              >
                {t('jobHelper.useDraft')}
              </button>
              <button
                type="button"
                onClick={() => setResult(null)}
                className="py-3 bg-slate-50 border border-slate-200 text-slate-700 font-bold text-sm rounded-2xl btn-press"
              >
                {t('jobHelper.discard')}
              </button>
            </div>
            {guidance?.available && (
              <button
                type="button"
                onClick={() => { onApply(result, { useMedianBudget: true }); closeSheet(); }}
                className="w-full py-2.5 text-xs font-bold text-[#147A84]"
              >
                {t('jobHelper.useMedian')} ({money(guidance.median)})
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
