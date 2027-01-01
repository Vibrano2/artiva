import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, asList } from '../src/lib/theme';
import { s, Page, Async, Btn, useApi, StatusChip } from '../src/components/ui';
import { api, enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { QuizSection } from '../src/components/batch10';

// Academy module detail: lessons with real completion state and the
// mark-complete action. Quiz stays server-graded in the academy flow.
export default function AcademyModule() {
  const { id } = useLocalSearchParams<any>();
  const st = useApi('/api/academy');
  const modules = asList(st.data?.data?.modules || st.data?.data || st.data);
  const mod = modules.find((m: any) => String(m.id) === String(id)) || {};
  const lessons = asList(mod.lessons);
  const doneIds: string[] = mod.progress?.completed_lesson_ids || [];
  const [busy, setBusy] = useState('');
  const complete = async (lesson: any) => {
    setBusy(lesson.id);
    try {
      await api(`/api/academy/modules/${enc(id)}/lessons/${enc(lesson.id)}/complete`,
        { method: 'POST', body: {} });
      st.reload();
    } catch (e: any) { Alert.alert(t('Artisan Academy'), e.message); }
    setBusy('');
  };
  return <Page state={st}><Stack.Screen options={{ title: t('Academy module') }} />
    <Async state={st}>
      <View style={{ backgroundColor: C.teal, borderRadius: 18, padding: 20, gap: 6,
        borderLeftWidth: 6, borderLeftColor: C.gold }}>
        <Text style={{ color: '#fff', fontSize: 22, fontFamily: 'Outfit-ExtraBold', fontWeight: '800' }}>{String(mod.title || mod.name || '')}</Text>
        {mod.description ? <Text style={{ color: C.onDarkMuted }}>{String(mod.description)}</Text> : null}
        <Text style={{ color: C.gold, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>
          {mod.progress?.lessons_completed ?? doneIds.length}/{mod.progress?.lessons_total ?? lessons.length} {t('lessons complete')}
          {mod.progress?.passed ? ` · ${t('Passed')}` : ''}
        </Text>
      </View>
      <QuizSection moduleId={id} mod={mod} onChanged={() => st.reload()} />
      {lessons.length ? lessons.map((l: any, i: number) => {
        const done = doneIds.includes(l.id) || l.completed === true;
        return <View key={l.id || i} style={[s.card, { gap: 8 }]}>
          <View style={[s.row, { gap: 10 }]}>
            <Ionicons name={done ? 'checkmark-circle' : 'book-outline'} size={24}
              color={done ? C.teal : C.muted} />
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>{String(l.title || `${t('Lesson')} ${i + 1}`)}</Text>
            {done ? <StatusChip status="completed" label={t('Done')} /> : null}
          </View>
          {l.body || l.content
            ? <Text style={s.sub}>{String(l.body || l.content)}</Text> : null}
          {!done
            ? <Btn ghost title="Mark lesson complete" disabled={busy === l.id}
                onPress={() => complete(l)} /> : null}
        </View>;
      }) : <Text style={s.sub}>{t('Lessons for this module will appear here.')}</Text>}
    </Async>
  </Page>;
}
