import React, { useState } from 'react';
import { View, Text, Alert, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { C, asList, naira } from '../lib/theme';
import { s, Async, Btn, useApi, StatusChip, DemoBadge } from './ui';
import { t } from '../lib/i18n';

// Batch 10 artisan detail. Every number comes from the server counting
// real records; a rate with no activity shows an honest dash, never a
// made-up percentage.

export function StatGrid({ items }: any) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
    {items.map((x: any, i: number) => <View key={i}
      style={{ flexGrow: 1, flexBasis: '45%', backgroundColor: C.tealSoft, borderRadius: 14, padding: 14, gap: 2 }}>
      <Text style={{ fontSize: 22, fontFamily: 'Outfit-ExtraBold', fontWeight: '800', color: C.ink }}>{String(x.value)}</Text>
      <Text style={s.sub}>{t(x.label)}</Text>
    </View>)}
  </View>;
}

const pct = (v: any) => (v == null ? '—' : `${v}%`);

export function PerformanceSection() {
  const st = useApi('/api/artisans/me/performance');
  const p = st.data?.data?.performance || {};
  return <View style={[s.card, { gap: 12 }]}>
    <View style={[s.row, { justifyContent: 'space-between' }]}>
      <Text style={s.h2}>{t('Your performance')}</Text>
      {p.is_demo ? <DemoBadge item={{ is_demo: true }} /> : null}
    </View>
    <Async state={st}>
      <StatGrid items={[
        { value: p.jobs?.completed ?? 0, label: 'Jobs completed' },
        { value: p.jobs?.active ?? 0, label: 'Active jobs' },
        { value: pct(p.quotes?.win_rate_percent), label: 'Quotes accepted' },
        { value: p.reviews?.count ? `${p.reviews.average} (${p.reviews.count})` : '—', label: 'Average rating' },
        { value: p.profile_views ?? 0, label: 'Profile views' },
        { value: pct(p.completion_rate_percent), label: 'Completion rate' },
      ]} />
      <View style={{ backgroundColor: C.goldSoft, borderRadius: 12, padding: 12, gap: 2 }}>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>
          {t('Held for you')}: {naira(p.money?.held_kobo ?? 0)} · {t('Released')}: {naira(p.money?.released_kobo ?? 0)}
        </Text>
        <Text style={{ color: C.ink }}>{t('Payouts are currently paused. Released money stays in your wallet until bank payouts resume.')}</Text>
      </View>
      {asList(p.services).length ? <>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Service bookings')}</Text>
        {asList(p.services).map((sv: any) => <View key={sv.id} style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{String(sv.title)}</Text>
            <Text style={s.sub}>{sv.bookings} {t('bookings')} · {sv.completed_bookings} {t('completed')}</Text>
          </View>
          <StatusChip status={sv.status} />
        </View>)}
      </> : <Text style={s.sub}>{t('No fixed-price services yet. Add one from My services to get direct bookings.')}</Text>}
      <Text style={s.sub}>{t('Counts come from your real Artiva records. Rates show only when there is real activity to measure.')}</Text>
    </Async>
  </View>;
}

export function OnboardingSection() {
  const st = useApi('/api/artisans/me/onboarding');
  const o = st.data?.data?.onboarding || {};
  return <View style={[s.card, { gap: 10 }]}>
    <View style={[s.row, { justifyContent: 'space-between' }]}>
      <Text style={s.h2}>{t('Getting started checklist')}</Text>
      {o.is_demo ? <DemoBadge item={{ is_demo: true }} /> : null}
    </View>
    <Async state={st}>
      <Text style={s.sub}>{o.steps_done ?? 0}/{o.steps_total ?? 0} {t('done')}
        {o.can_receive_jobs ? ` · ${t('You can receive jobs')}` : ` · ${t('Not receiving jobs yet')}`}</Text>
      {asList(o.steps).map((step: any) => <View key={step.key} style={[s.row, { gap: 10 }]}>
        <Ionicons name={step.done ? 'checkmark-circle' : 'ellipse-outline'} size={22}
          color={step.done ? C.teal : C.muted} />
        <Text style={{ color: C.ink, fontWeight: step.done ? '700' : '400', flex: 1 }}>{t(step.label)}</Text>
      </View>)}
      {o.rejection_reason ? <Text style={{ color: C.danger }}>{String(o.rejection_reason)}</Text> : null}
      {o.additional_info_request ? <Text style={{ color: C.amber }}>{String(o.additional_info_request)}</Text> : null}
      <Text style={s.sub}>{t('Your ID and qualification documents stay private. Clients only see approved titles.')}</Text>
    </Async>
  </View>;
}

export function CalendarConflictsSection() {
  const st = useApi('/api/artisans/me/calendar-conflicts');
  const c = st.data?.data?.calendar || {};
  const conflicts = asList(c.conflicts);
  const clashes = asList(c.blocked_date_clashes);
  if (st.loading || st.err) return null;
  if (!conflicts.length && !clashes.length) return <View style={[s.card, { gap: 4 }]}>
    <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('No schedule conflicts')}</Text>
    <Text style={s.sub}>{c.scheduled_jobs ?? 0} {t('scheduled jobs checked. No overlapping bookings found.')}</Text>
  </View>;
  return <View style={[s.card, { gap: 8, borderTopWidth: 6, borderTopColor: C.gold }]}>
    <Text style={s.h2}>{t('Schedule conflicts')}</Text>
    {conflicts.map((x: any, i: number) => <View key={i} style={{ gap: 2 }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{String(x.job_a?.title)} / {String(x.job_b?.title)}</Text>
      <Text style={s.sub}>{t('These bookings overlap. Reschedule one of them with the client before the day.')}</Text>
      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/job', params: { id: x.job_a?.id } } as any)}>
        <Text style={{ color: C.teal, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Open job')}</Text>
      </Pressable>
    </View>)}
    {clashes.map((x: any, i: number) => <Text key={`b${i}`} style={s.sub}>
      {String(x.title)} · {String(x.date)} · {t('falls on a blocked date')}
    </Text>)}
  </View>;
}

// PDF or photo document pick (qualifications, chat). 5MB guard mirrors
// the backend upload cap; type is checked again by magic bytes server-side.
export async function pickDocument(): Promise<{ uri: string; name: string; type: string } | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    copyToCacheDirectory: true, multiple: false,
  });
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0];
  if (a.size && a.size > 5 * 1024 * 1024) {
    Alert.alert(t('File too large'), t('Choose a file under 5MB.'));
    return null;
  }
  return {
    uri: a.uri,
    name: a.name || `document-${Date.now()}.pdf`,
    type: a.mimeType || 'application/pdf',
  };
}

export function QuizSection({ moduleId, mod, onChanged }: any) {
  const quiz = mod?.quiz || {};
  const questions = asList(quiz.questions);
  const progress = mod?.progress || {};
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  if (!questions.length) return null;
  if (progress.passed) return <View style={[s.card, { gap: 4 }]}>
    <Text style={s.h2}>{t('Quiz passed')}</Text>
    <Text style={s.sub}>{t('Best score')}: {progress.best_score_percent ?? '—'}%</Text>
  </View>;
  const allAnswered = questions.every((q: any) => answers[q.id] !== undefined);
  const submit = async () => {
    setBusy(true);
    try {
      const { api, enc } = require('../lib/api');
      const r = await api(`/api/academy/modules/${enc(moduleId)}/quiz`, {
        method: 'POST',
        body: { answers: questions.map((q: any) => ({ question_id: q.id, selected_index: answers[q.id] })) },
      });
      setResult(r?.data || r);
      onChanged?.();
    } catch (e: any) { Alert.alert(t('Quiz'), e.message || t('Could not submit quiz.')); }
    setBusy(false);
  };
  return <View style={[s.card, { gap: 12 }]}>
    <Text style={s.h2}>{t('Module quiz')}</Text>
    <Text style={s.sub}>{questions.length} {t('questions')} · {t('Pass mark')} {quiz.pass_mark ?? '—'}%
      {progress.attempts ? ` · ${progress.attempts} ${t('attempts')}` : ''}</Text>
    {!progress.can_take_quiz && !result
      ? <Text style={s.sub}>{progress.retry_after
          ? `${t('You can retake after')} ${new Date(progress.retry_after).toLocaleString()}`
          : t('Complete every lesson before taking the quiz.')}</Text>
      : null}
    {questions.map((q: any, qi: number) => <View key={q.id} style={{ gap: 6 }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{qi + 1}. {String(q.prompt || q.question || q.text || '')}</Text>
      {asList(q.options).map((opt: any, oi: number) => {
        const on = answers[q.id] === oi;
        return <Pressable key={oi} accessibilityRole="button"
          onPress={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
          style={{ padding: 12, borderRadius: 12, borderWidth: 1,
            borderColor: on ? C.gold : C.line, backgroundColor: on ? C.goldSoft : '#fff' }}>
          <Text style={{ color: C.ink, fontWeight: on ? '800' : '400' }}>{String(opt)}</Text>
        </Pressable>;
      })}
    </View>)}
    {result ? <View style={{ backgroundColor: result.passed ? C.tealSoft : C.goldSoft, borderRadius: 12, padding: 12 }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>
        {result.passed ? t('Passed') : t('Not passed yet')} · {result.score_percent}%
      </Text>
      {!result.passed ? <Text style={{ color: C.ink }}>{t('Review the lessons and retake after the cooldown.')}</Text> : null}
    </View> : null}
    <Btn disabled={busy || !allAnswered || !progress.can_take_quiz}
      title={busy ? 'Submitting...' : 'Submit quiz'} onPress={submit} />
  </View>;
}
