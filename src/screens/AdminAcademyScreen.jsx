import React, { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

const inputClass = 'w-full p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
const labelClass = 'block text-xs font-bold text-[#0E3B40] mb-1';
const CATEGORIES = ['safety', 'quality', 'money', 'growth', 'trust', 'general'];

const emptyModule = {
  title: '', category: 'general', description: '', core: false,
  published: false, order: 0, pass_mark: 70, estimated_minutes: 0,
};
const emptyLesson = {
  title: '', body: '', video_url: '', order: 0, estimated_minutes: 5, published: true,
};
const emptyQuestion = {
  prompt: '', options: ['', '', ''], correct_index: 0, order: 0, published: true,
};

/**
 * Admin Academy manager: completion stats, core seed, module/lesson/
 * question CRUD. Correct answers are visible here only (admin route).
 * Publishing a new core module lapses the Academy Certified badge until
 * artisans pass it, the server syncs badges and notifies artisans.
 */
export function AdminAcademyScreen() {
  const { showToast } = useApp();
  const [stats, setStats] = useState(null);
  const [modules, setModules] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [moduleForm, setModuleForm] = useState(null); // null | 'new' fields | editing fields
  const [editingModuleId, setEditingModuleId] = useState(null);
  const [lessonForm, setLessonForm] = useState(null);
  const [editingLessonId, setEditingLessonId] = useState(null);
  const [questionForm, setQuestionForm] = useState(null);
  const [editingQuestionId, setEditingQuestionId] = useState(null);
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [statsData, moduleData] = await Promise.all([
        ApiService.getAdminAcademyStats(),
        ApiService.getAdminAcademyModules(),
      ]);
      setStats(statsData);
      setModules(moduleData);
    } catch (err) {
      setLoadError(err?.message || 'Academy admin could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { void load(); }, [load]);

  const run = async (key, fn, success) => {
    setBusy(key);
    try {
      const result = await fn();
      if (success) showToast(success, 'success');
      await load();
      return result;
    } catch (err) {
      showToast(err?.message || 'Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      setBusy('');
    }
  };

  const selected = modules.find((m) => m.id === selectedId) || null;

  const saveModule = async () => {
    const payload = {
      ...moduleForm,
      order: Number(moduleForm.order) || 0,
      pass_mark: Number(moduleForm.pass_mark) || 70,
      estimated_minutes: Number(moduleForm.estimated_minutes) || 0,
    };
    const result = await run('module', () => (editingModuleId
      ? ApiService.adminUpdateAcademyModule(editingModuleId, payload)
      : ApiService.adminCreateAcademyModule(payload)), 'Module saved.');
    if (result) { setModuleForm(null); setEditingModuleId(null); }
  };

  const saveLesson = async () => {
    const payload = {
      ...lessonForm,
      order: Number(lessonForm.order) || 0,
      estimated_minutes: Number(lessonForm.estimated_minutes) || 5,
      video_url: lessonForm.video_url.trim() || undefined,
    };
    const result = await run('lesson', () => ApiService.adminSaveAcademyLesson(
      selectedId, editingLessonId, payload,
    ), 'Lesson saved.');
    if (result) { setLessonForm(null); setEditingLessonId(null); }
  };

  const saveQuestion = async () => {
    const payload = {
      prompt: questionForm.prompt,
      options: questionForm.options.map((o) => o.trim()).filter(Boolean),
      correct_index: Number(questionForm.correct_index) || 0,
      order: Number(questionForm.order) || 0,
      published: questionForm.published,
    };
    const result = await run('question', () => ApiService.adminSaveAcademyQuestion(
      selectedId, editingQuestionId, payload,
    ), 'Question saved.');
    if (result) { setQuestionForm(null); setEditingQuestionId(null); }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Artisan Academy" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5">
        {loadError && (
          <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center space-y-3">
            <p className="text-sm font-bold text-red-700">{loadError}</p>
            <button type="button" onClick={load} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
          </div>
        )}
        {loading && <p className="text-sm text-slate-600">Loading…</p>}
        <div className="bg-slate-900 text-white p-6 rounded-3xl flex items-center gap-3">
          <GraduationCap className="w-8 h-8 text-amber-400" />
          <div>
            <h1 className="text-xl font-bold">Artisan Academy</h1>
            <p className="text-xs text-slate-300">
              Internal training modules, quizzes and certification. Publishing a new
              core module pauses the Academy Certified badge until artisans pass it.
            </p>
          </div>
        </div>

        {stats && (
          <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-3">
            <h2 className="font-bold text-sm text-[#0E3B40]">Completion stats</h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                [stats.enrolled, 'Enrolled'],
                [stats.certified, 'Certified'],
                [`${stats.certification_rate ?? '-'}%`, 'Cert. rate'],
                [stats.attempts, 'Quiz attempts'],
                [`${stats.pass_rate ?? '-'}%`, 'Pass rate'],
                [`${stats.core_modules}/${stats.modules_published}`, 'Core / published'],
              ].map(([value, label]) => (
                <div key={label} className="bg-slate-50 rounded-2xl py-2.5 px-1">
                  <p className="text-sm font-extrabold text-[#0E3B40]">{value}</p>
                  <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">{label}</p>
                </div>
              ))}
            </div>
            <ul className="divide-y divide-slate-100 text-xs">
              {(stats.per_module || []).map((row) => (
                <li key={row.module_id} className="py-2 flex items-center gap-2">
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-[#0E3B40] truncate">{row.title}</span>
                    <span className="text-slate-600">
                      {row.core ? 'Core · ' : ''}{row.enrolled} started · {row.completed} passed
                    </span>
                  </span>
                  <span className="font-bold text-slate-600">
                    {row.pass_rate == null ? '-' : `${row.pass_rate}% pass`}
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={busy === 'seed'}
              onClick={() => run('seed', () => ApiService.adminSeedAcademy(), 'Core modules seeded.')}
              className="w-full py-2.5 bg-[#E8F5F6] disabled:opacity-60 text-[#0E5C63] text-xs font-bold rounded-xl flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Seed core modules (never overwrites edits)
            </button>
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm text-[#0E3B40]">Modules</h2>
            <button
              type="button"
              onClick={() => { setModuleForm({ ...emptyModule }); setEditingModuleId(null); }}
              className="px-3 py-1.5 bg-[#147A84] text-white text-xs font-bold rounded-xl flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> New module
            </button>
          </div>
          {!loading && !loadError && modules.length === 0 && (
            <p className="bg-white p-5 rounded-2xl border border-slate-200 text-xs text-slate-600 text-center">
              No modules yet. Seed the core modules or create one.
            </p>
          )}
          {modules.map((mod) => (
            <div key={mod.id} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => setSelectedId(selectedId === mod.id ? null : mod.id)}
                className="w-full text-left"
              >
                <span className="block font-bold text-sm text-[#0E3B40]">{mod.title}</span>
                <span className="block text-xs text-slate-600">
                  {mod.category} · order {mod.order} · pass mark {mod.pass_mark}%
                  {mod.core ? ' · CORE' : ''} · {mod.published ? 'Published' : 'Draft'}
                  {' · '}{mod.lessons.length} lessons · {mod.questions.length} questions
                </span>
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingModuleId(mod.id);
                    setModuleForm({
                      title: mod.title, category: mod.category, description: mod.description || '',
                      core: mod.core, published: mod.published, order: mod.order,
                      pass_mark: mod.pass_mark, estimated_minutes: mod.estimated_minutes,
                    });
                  }}
                  className="px-3 py-1.5 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busy === `del-${mod.id}`}
                  onClick={() => {
                    if (window.confirm(`Delete module "${mod.title}" and its questions?`)) {
                      void run(`del-${mod.id}`, () => ApiService.adminDeleteAcademyModule(mod.id), 'Module deleted.');
                    }
                  }}
                  className="px-3 py-1.5 bg-red-50 text-red-700 text-xs font-bold rounded-lg flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            </div>
          ))}
        </section>

        {moduleForm && (
          <section className="bg-white p-5 rounded-3xl border border-[#147A84]/40 space-y-3">
            <h2 className="font-bold text-sm text-[#0E3B40]">
              {editingModuleId ? 'Edit module' : 'New module'}
            </h2>
            <div>
              <label className={labelClass} htmlFor="mod-title">Title</label>
              <input id="mod-title" className={inputClass} value={moduleForm.title}
                onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })} />
            </div>
            <div>
              <label className={labelClass} htmlFor="mod-desc">Description</label>
              <textarea id="mod-desc" className={inputClass} rows={2} value={moduleForm.description}
                onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass} htmlFor="mod-cat">Category</label>
                <select id="mod-cat" className={inputClass} value={moduleForm.category}
                  onChange={(e) => setModuleForm({ ...moduleForm, category: e.target.value })}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="mod-order">Order</label>
                <input id="mod-order" type="number" className={inputClass} value={moduleForm.order}
                  onChange={(e) => setModuleForm({ ...moduleForm, order: e.target.value })} />
              </div>
              <div>
                <label className={labelClass} htmlFor="mod-pass">Pass mark %</label>
                <input id="mod-pass" type="number" min={1} max={100} className={inputClass}
                  value={moduleForm.pass_mark}
                  onChange={(e) => setModuleForm({ ...moduleForm, pass_mark: e.target.value })} />
              </div>
              <div>
                <label className={labelClass} htmlFor="mod-mins">Est. minutes (0 = sum lessons)</label>
                <input id="mod-mins" type="number" min={0} className={inputClass}
                  value={moduleForm.estimated_minutes}
                  onChange={(e) => setModuleForm({ ...moduleForm, estimated_minutes: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-[#0E3B40]">
              <input type="checkbox" checked={moduleForm.core}
                onChange={(e) => setModuleForm({ ...moduleForm, core: e.target.checked })} />
              Core module (required for Academy Certified)
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-[#0E3B40]">
              <input type="checkbox" checked={moduleForm.published}
                onChange={(e) => setModuleForm({ ...moduleForm, published: e.target.checked })} />
              Published (visible to artisans)
            </label>
            {moduleForm.core && moduleForm.published && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                Publishing a core module pauses every certified artisan&apos;s badge
                until they pass it. They are notified in-app.
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" disabled={busy === 'module'} onClick={saveModule}
                className="min-h-[44px] flex-1 py-3 bg-[#147A84] disabled:opacity-60 text-white text-sm font-bold rounded-xl">
                Save module
              </button>
              <button type="button" onClick={() => { setModuleForm(null); setEditingModuleId(null); }}
                className="px-4 py-3 bg-slate-100 text-slate-700 text-sm font-bold rounded-xl">
                Cancel
              </button>
            </div>
          </section>
        )}

        {selected && (
          <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-4">
            <h2 className="font-bold text-sm text-[#0E3B40]">{selected.title}, lessons &amp; quiz</h2>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">Lessons</h3>
                <button type="button"
                  onClick={() => { setLessonForm({ ...emptyLesson }); setEditingLessonId(null); }}
                  className="px-2.5 py-1 bg-[#E8F5F6] text-[#0E5C63] text-xs font-bold rounded-lg">
                  + Lesson
                </button>
              </div>
              {selected.lessons.map((lesson) => (
                <div key={lesson.id} className="flex items-center gap-2 text-xs border border-slate-100 rounded-xl p-2.5">
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-[#0E3B40] truncate">{lesson.title}</span>
                    <span className="text-slate-600">
                      order {lesson.order} · {lesson.estimated_minutes} min
                      {lesson.published ? '' : ' · draft'}{lesson.video_url ? ' · video' : ''}
                    </span>
                  </span>
                  <button type="button" className="min-h-[44px] font-bold text-[#147A84]"
                    onClick={() => {
                      setEditingLessonId(lesson.id);
                      setLessonForm({
                        title: lesson.title, body: lesson.body, video_url: lesson.video_url || '',
                        order: lesson.order, estimated_minutes: lesson.estimated_minutes,
                        published: lesson.published,
                      });
                    }}>
                    Edit
                  </button>
                  <button type="button" className="min-h-[44px] font-bold text-red-600"
                    onClick={() => void run(`lesson-del-${lesson.id}`,
                      () => ApiService.adminDeleteAcademyLesson(selected.id, lesson.id), 'Lesson deleted.')}>
                    Delete
                  </button>
                </div>
              ))}
            </div>

            {lessonForm && (
              <div className="border border-[#147A84]/40 rounded-2xl p-4 space-y-3">
                <div>
                  <label className={labelClass} htmlFor="lesson-title">Lesson title</label>
                  <input id="lesson-title" className={inputClass} value={lessonForm.title}
                    onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="lesson-body">Body text</label>
                  <textarea id="lesson-body" className={inputClass} rows={6} value={lessonForm.body}
                    onChange={(e) => setLessonForm({ ...lessonForm, body: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="lesson-video">Video URL (external, https, optional)</label>
                  <input id="lesson-video" className={inputClass} value={lessonForm.video_url}
                    placeholder="https://…"
                    onChange={(e) => setLessonForm({ ...lessonForm, video_url: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass} htmlFor="lesson-order">Order</label>
                    <input id="lesson-order" type="number" className={inputClass} value={lessonForm.order}
                      onChange={(e) => setLessonForm({ ...lessonForm, order: e.target.value })} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="lesson-mins">Est. minutes</label>
                    <input id="lesson-mins" type="number" min={1} className={inputClass}
                      value={lessonForm.estimated_minutes}
                      onChange={(e) => setLessonForm({ ...lessonForm, estimated_minutes: e.target.value })} />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-[#0E3B40]">
                  <input type="checkbox" checked={lessonForm.published}
                    onChange={(e) => setLessonForm({ ...lessonForm, published: e.target.checked })} />
                  Published
                </label>
                <div className="flex gap-2">
                  <button type="button" disabled={busy === 'lesson'} onClick={saveLesson}
                    className="min-h-[44px] flex-1 py-2.5 bg-[#147A84] disabled:opacity-60 text-white text-xs font-bold rounded-xl">
                    Save lesson
                  </button>
                  <button type="button" onClick={() => { setLessonForm(null); setEditingLessonId(null); }}
                    className="px-4 py-2.5 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl">
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Quiz questions (answers admin-only)
                </h3>
                <button type="button"
                  onClick={() => { setQuestionForm({ ...emptyQuestion, options: ['', '', ''] }); setEditingQuestionId(null); }}
                  className="px-2.5 py-1 bg-[#E8F5F6] text-[#0E5C63] text-xs font-bold rounded-lg">
                  + Question
                </button>
              </div>
              {selected.questions.map((question) => (
                <div key={question.id} className="text-xs border border-slate-100 rounded-xl p-2.5 space-y-1">
                  <p className="font-bold text-[#0E3B40]">{question.prompt}</p>
                  <p className="text-slate-600">
                    Correct: {question.options[question.correct_index] || '-'}
                    {question.published ? '' : ' · draft'}
                  </p>
                  <div className="flex gap-3">
                    <button type="button" className="min-h-[44px] font-bold text-[#147A84]"
                      onClick={() => {
                        setEditingQuestionId(question.id);
                        setQuestionForm({
                          prompt: question.prompt, options: [...question.options],
                          correct_index: question.correct_index, order: question.order,
                          published: question.published,
                        });
                      }}>
                      Edit
                    </button>
                    <button type="button" className="min-h-[44px] font-bold text-red-600"
                      onClick={() => void run(`q-del-${question.id}`,
                        () => ApiService.adminDeleteAcademyQuestion(selected.id, question.id), 'Question deleted.')}>
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {questionForm && (
              <div className="border border-[#147A84]/40 rounded-2xl p-4 space-y-3">
                <div>
                  <label className={labelClass} htmlFor="q-prompt">Question</label>
                  <textarea id="q-prompt" className={inputClass} rows={2} value={questionForm.prompt}
                    onChange={(e) => setQuestionForm({ ...questionForm, prompt: e.target.value })} />
                </div>
                {questionForm.options.map((option, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="q-correct"
                      aria-label={`Option ${i + 1} is correct`}
                      checked={Number(questionForm.correct_index) === i}
                      onChange={() => setQuestionForm({ ...questionForm, correct_index: i })}
                    />
                    <input
                      className={inputClass}
                      value={option}
                      placeholder={`Option ${i + 1}${Number(questionForm.correct_index) === i ? ' (correct)' : ''}`}
                      onChange={(e) => {
                        const options = [...questionForm.options];
                        options[i] = e.target.value;
                        setQuestionForm({ ...questionForm, options });
                      }}
                    />
                  </div>
                ))}
                <p className="text-xs text-slate-600">
                  Select the radio button beside the correct option. Artisans never see it.
                </p>
                <div className="flex gap-2">
                  <button type="button"
                    onClick={() => setQuestionForm({
                      ...questionForm, options: [...questionForm.options, ''],
                    })}
                    className="px-3 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg">
                    + Option
                  </button>
                  <label className="flex items-center gap-2 text-xs font-bold text-[#0E3B40]">
                    <input type="checkbox" checked={questionForm.published}
                      onChange={(e) => setQuestionForm({ ...questionForm, published: e.target.checked })} />
                    Published
                  </label>
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={busy === 'question'} onClick={saveQuestion}
                    className="min-h-[44px] flex-1 py-2.5 bg-[#147A84] disabled:opacity-60 text-white text-xs font-bold rounded-xl">
                    Save question
                  </button>
                  <button type="button" onClick={() => { setQuestionForm(null); setEditingQuestionId(null); }}
                    className="px-4 py-2.5 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl">
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
