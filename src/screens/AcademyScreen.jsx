import React, { useCallback, useEffect, useState } from 'react';
import {
  Award, BookOpen, CheckCircle2, ChevronDown, ChevronUp, Clock,
  ExternalLink, GraduationCap, Landmark, Printer,
} from 'lucide-react';
import { Header } from '../components/Header';
import { OfflineBanner } from '../components/OfflineBanner';
import { OnboardingChecklistCard } from '../components/OnboardingChecklistCard';
import { BankAccountFields, bankFieldsReady } from '../components/BankAccountFields';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

const inputClass = 'w-full p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
const labelClass = 'block text-xs font-bold text-[#0E3B40] mb-1';

/**
 * Artisan Academy: onboarding checklist, core training modules with
 * lessons + server-graded quizzes, bank registration (checklist deep
 * link target) and the printable internal-training certificate.
 * Correct quiz answers are never sent to the client.
 */
export function AcademyScreen() {
  const { showToast, t } = useApp();
  const [data, setData] = useState(null);
  const [certificate, setCertificate] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [openModule, setOpenModule] = useState(null);
  const [openLesson, setOpenLesson] = useState(null);
  const [answers, setAnswers] = useState({});
  const [busy, setBusy] = useState('');
  const [banks, setBanks] = useState([]);
  const [bankForm, setBankForm] = useState({ accountNumber: '', bankCode: '', accountName: '', confirmed: false, otpCode: '' });

  const load = useCallback(async () => {
    try {
      const academy = await ApiService.getAcademy();
      setData(academy);
      setLoadError(null);
      if (academy?.certification?.certified) {
        setCertificate(await ApiService.getAcademyCertificate().catch(() => null));
      } else {
        setCertificate(null);
      }
    } catch (err) {
      setLoadError(err?.message || 'Academy could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const bankItem = data?.checklist?.items?.find((i) => i.id === 'bank_details');
  useEffect(() => {
    if (bankItem && !bankItem.complete && banks.length === 0) {
      ApiService.getBanks().then(setBanks).catch(() => setBanks([]));
    }
  }, [bankItem, banks.length]);

  const run = async (key, fn, success) => {
    setBusy(key);
    try {
      const result = await fn();
      if (success) showToast(success, 'success');
      return result;
    } catch (err) {
      showToast(err?.message || 'Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      setBusy('');
    }
  };

  const completeLesson = async (moduleId, lessonId) => {
    const result = await run(`lesson-${lessonId}`, () => (
      ApiService.completeAcademyLesson(moduleId, lessonId)
    ));
    if (result) await load();
  };

  const submitQuiz = async (mod) => {
    const moduleAnswers = answers[mod.id] || {};
    if (mod.quiz.questions.some((q) => moduleAnswers[q.id] === undefined)) {
      showToast('Answer every question before submitting.', 'error');
      return;
    }
    const result = await run(`quiz-${mod.id}`, () => (
      ApiService.submitAcademyQuiz(mod.id, moduleAnswers)
    ));
    if (result) {
      showToast(result.message || (result.passed ? t('academy.passed') : 'Quiz submitted.'),
        result.passed ? 'success' : 'info');
      await load();
    }
  };

  const registerBank = async () => {
    if (!bankFieldsReady(bankForm)) {
      showToast(t('dashboard.withdrawNameHint'), 'error');
      return;
    }
    const result = await run('bank', () => ApiService.registerBankAccount(
      bankForm.accountNumber, bankForm.bankCode, bankForm.otpCode,
    ));
    if (result) {
      showToast(result.message || 'Bank account registered.', 'success');
      setBankForm({ accountNumber: '', bankCode: '', accountName: '', confirmed: false, otpCode: '' });
      await load();
    }
  };

  const certification = data?.certification;

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('academy.title')} backTo="artisan_dash" />
      <OfflineBanner onRetry={load} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-5 animate-fade-in">
        <div className="bg-[#0E3B40] text-white p-5 rounded-3xl space-y-1.5">
          <h1 className="text-lg font-bold font-['Outfit',sans-serif] flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-[#FAB804]" /> {t('academy.title')}
          </h1>
          <p className="text-xs text-slate-200">{t('academy.subtitle')}</p>
          {certification && (
            <p className="text-xs font-bold">
              {certification.certified
                ? t('academy.certified')
                : t('academy.coreProgress', {
                  passed: certification.core_passed, total: certification.core_total,
                })}
            </p>
          )}
          <p className="text-[11px] text-slate-300">{t('academy.internalNote')}</p>
        </div>

        {loadError && (
          <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center text-xs text-red-700 space-y-3">
            <p>{loadError}</p>
            <button type="button" onClick={load} className="px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">
              {t('errors.tryAgain')}
            </button>
          </div>
        )}

        {!data && !loadError && (
          <div className="flex justify-center py-10">
            <div className="w-9 h-9 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {data && (
          <OnboardingChecklistCard checklist={data.checklist} showAcademyLink={false} />
        )}

        {bankItem && !bankItem.complete && (
          <section className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
            <h2 className="font-bold text-sm text-[#0E3B40] flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#147A84]" /> {t('academy.bankTitle')}
            </h2>
            <p className="text-[11px] text-slate-500">{t('academy.bankNote')}</p>
            <BankAccountFields
              idPrefix="academy-bank"
              banks={banks}
              value={bankForm}
              onChange={setBankForm}
              onSendOtp={async () => {
                const result = await run('bank-otp', () => ApiService.requestBankOtp());
                if (result) showToast(t('dashboard.withdrawBankOtpSend'), 'success');
              }}
              inputClassName={inputClass}
              labelClassName={labelClass}
              labels={{
                accountNumber: t('academy.accountNumber'),
                accountName: t('dashboard.withdrawAccountName'),
                bank: t('dashboard.withdrawBankLabel'),
                searchBank: t('dashboard.withdrawSearchBank'),
                chooseBank: t('dashboard.withdrawSelectBank'),
                namePlaceholder: t('dashboard.withdrawNamePlaceholder'),
                nameHint: t('dashboard.withdrawNameHint'),
                checkingName: t('dashboard.withdrawCheckingName'),
                confirmName: t('dashboard.withdrawConfirmName'),
                nameError: t('dashboard.withdrawNameError'),
                retry: t('dashboard.withdrawRetry'),
                otpCode: t('dashboard.withdrawBankOtpCode'),
                otpHint: t('dashboard.withdrawBankOtpHint'),
                otpSend: t('dashboard.withdrawBankOtpSend'),
              }}
            />
            {banks.length === 0 && (
              <p className="text-[11px] text-amber-700">
                Bank list could not be loaded right now, try again shortly.
              </p>
            )}
            <button
              type="button"
              disabled={busy === 'bank' || !bankFieldsReady(bankForm)}
              onClick={registerBank}
              className="w-full py-3 bg-[#147A84] hover:bg-[#0E5C63] disabled:opacity-60 text-white text-sm font-bold rounded-xl"
            >
              {t('academy.registerBank')}
            </button>
          </section>
        )}

        {certificate && (
          <section className="bg-white p-6 rounded-3xl border-2 border-[#FAB804] shadow-xs space-y-3 text-center print:border-slate-300">
            <Award className="w-10 h-10 text-[#D59F0F] mx-auto" />
            <h2 className="font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">{certificate.title}</h2>
            <p className="text-sm text-slate-600">
              {t('academy.certificateFor')}
            </p>
            <p className="text-xl font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
              {certificate.artisan_name}
            </p>
            {certificate.trade && <p className="text-xs font-semibold text-[#147A84]">{certificate.trade}</p>}
            <ul className="text-left text-xs text-slate-600 space-y-1">
              {certificate.modules.map((mod) => (
                <li key={mod.id} className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="flex-1">{mod.title}</span>
                  <span className="text-slate-500">
                    {mod.passed_at ? new Date(mod.passed_at).toLocaleDateString('en-NG') : ''}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-500">
              {t('academy.certifiedOn', {
                date: certificate.certified_at
                  ? new Date(certificate.certified_at).toLocaleDateString('en-NG') : '-',
              })}
              {' · '}{certificate.reference}
            </p>
            <p className="text-[11px] text-slate-500">{certificate.disclaimer}</p>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-2.5 bg-[#E8F5F6] text-[#0E5C63] text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 print:hidden"
            >
              <Printer className="w-4 h-4" /> {t('academy.printCertificate')}
            </button>
          </section>
        )}

        {data && data.modules.length === 0 && (
          <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
            {t('academy.noModules')}
          </div>
        )}

        {(data?.modules || []).map((mod) => {
          const open = openModule === mod.id;
          const progress = mod.progress || {};
          return (
            <section key={mod.id} className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenModule(open ? null : mod.id)}
                className="w-full p-5 text-left space-y-1.5"
              >
                <span className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#147A84] shrink-0" />
                  <span className="flex-1 font-bold text-sm text-[#0E3B40]">{mod.title}</span>
                  {progress.passed && (
                    <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-extrabold rounded-full">
                      {t('academy.passed')}
                    </span>
                  )}
                  {open ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
                </span>
                <span className="block text-[11px] text-slate-500">{mod.description}</span>
                <span className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                  {mod.core && (
                    <span className="px-2 py-0.5 bg-amber-50 text-amber-900 border border-amber-200 rounded-full">
                      {t('academy.core')}
                    </span>
                  )}
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {t('academy.estimatedMinutes', { minutes: mod.estimated_minutes })}
                  </span>
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full">
                    {t('academy.lessonsProgress', {
                      completed: progress.lessons_completed ?? 0, total: progress.lessons_total ?? 0,
                    })}
                  </span>
                  {progress.best_score_percent != null && (
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full">
                      {t('academy.bestScore', { score: progress.best_score_percent })}
                    </span>
                  )}
                </span>
              </button>

              {open && (
                <div className="px-5 pb-5 space-y-4">
                  {mod.lessons.map((lesson) => {
                    const done = (progress.completed_lesson_ids || []).includes(lesson.id);
                    const lessonOpen = openLesson === `${mod.id}:${lesson.id}`;
                    return (
                      <div key={lesson.id} className="border border-slate-100 rounded-2xl p-4 space-y-2">
                        <button
                          type="button"
                          onClick={() => setOpenLesson(lessonOpen ? null : `${mod.id}:${lesson.id}`)}
                          className="w-full flex items-center gap-2 text-left"
                        >
                          {done
                            ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            : <BookOpen className="w-4 h-4 text-slate-500 shrink-0" />}
                          <span className="flex-1 text-xs font-bold text-[#0E3B40]">{lesson.title}</span>
                          <span className="text-[11px] text-slate-500">
                            {t('academy.estimatedMinutes', { minutes: lesson.estimated_minutes })}
                          </span>
                        </button>
                        {lessonOpen && (
                          <>
                            {lesson.body.split('\n').filter(Boolean).map((para, i) => (
                              <p key={i} className="text-xs leading-relaxed text-slate-600">{para}</p>
                            ))}
                            {lesson.video_url && (
                              <a
                                href={lesson.video_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-bold text-[#147A84] underline"
                              >
                                {t('academy.watchVideo')} <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {!done && (
                              <button
                                type="button"
                                disabled={busy === `lesson-${lesson.id}`}
                                onClick={() => completeLesson(mod.id, lesson.id)}
                                className="w-full py-2.5 bg-[#147A84] disabled:opacity-60 text-white text-xs font-bold rounded-xl"
                              >
                                {t('academy.markComplete')}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}

                  {!progress.passed && mod.quiz.question_count > 0 && (
                    <div className="border border-[#147A84]/30 bg-[#F4F8F8] rounded-2xl p-4 space-y-3">
                      <h3 className="text-xs font-extrabold text-[#0E3B40] uppercase tracking-wide">
                        {t('academy.takeQuiz')} · {t('academy.passMark', { mark: mod.quiz.pass_mark })}
                      </h3>
                      {!progress.lessons_complete && (
                        <p className="text-[11px] text-amber-800">{t('academy.finishLessonsFirst')}</p>
                      )}
                      {progress.retry_after && (
                        <p className="text-[11px] text-amber-800">
                          {t('academy.retryAfter', {
                            time: new Date(progress.retry_after).toLocaleString('en-NG'),
                          })}
                        </p>
                      )}
                      {mod.quiz.questions.map((question, qi) => (
                        <fieldset key={question.id} className="space-y-1.5">
                          <legend className="text-xs font-bold text-[#0E3B40]">
                            {qi + 1}. {question.prompt}
                          </legend>
                          {question.options.map((option, oi) => (
                            <label
                              key={oi}
                              className="flex items-start gap-2 bg-white border border-slate-200 rounded-xl p-2.5 text-xs text-slate-700 cursor-pointer"
                            >
                              <input
                                type="radio"
                                name={`${mod.id}-${question.id}`}
                                className="mt-0.5"
                                checked={(answers[mod.id] || {})[question.id] === oi}
                                onChange={() => setAnswers({
                                  ...answers,
                                  [mod.id]: { ...(answers[mod.id] || {}), [question.id]: oi },
                                })}
                              />
                              <span>{option}</span>
                            </label>
                          ))}
                        </fieldset>
                      ))}
                      <button
                        type="button"
                        disabled={busy === `quiz-${mod.id}` || !progress.lessons_complete
                          || Boolean(progress.retry_after)}
                        onClick={() => submitQuiz(mod)}
                        className="w-full py-3 bg-[#0E3B40] disabled:opacity-50 text-white text-sm font-bold rounded-xl"
                      >
                        {t('academy.submitQuiz')}
                      </button>
                    </div>
                  )}
                  {progress.passed && (
                    <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
                      {t('academy.modulePassed', {
                        score: progress.best_score_percent ?? '-',
                      })}
                    </p>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </main>
    </div>
  );
}
