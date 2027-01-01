import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { C } from '../src/lib/theme';
import { s, Page, Async, Btn, Field, useApi } from '../src/components/ui';
import { api, enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { fmtDate, starsText } from '../src/lib/cards';

// Review detail + report. Reviews come only from completed paid jobs;
// reporting queues the review for the Artiva team, it does not hide it.
export default function ReviewDetail() {
  const { artisanId, id } = useLocalSearchParams<any>();
  const st = useApi(artisanId && id ? `/api/artisans/${enc(artisanId)}/reviews/${enc(id)}` : null);
  const r = st.data?.data?.review || {};
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const report = async () => {
    setBusy(true);
    try {
      const res = await api(`/api/artisans/${enc(artisanId)}/reviews/${enc(id)}/report`,
        { method: 'POST', body: { description: detail.trim() } });
      Alert.alert(t('Report review'), res?.message || t('Report sent.'));
      setDetail('');
    } catch (e: any) {
      Alert.alert(t('Report review'), e?.status === 404
        ? t('Review reporting is not live on the server yet.') : e.message);
    }
    setBusy(false);
  };
  return <Page state={st}><Stack.Screen options={{ title: t('Review') }} />
    <Async state={st}>
      <View style={{ backgroundColor: C.teal, borderRadius: 18, padding: 20, gap: 6,
        borderLeftWidth: 6, borderLeftColor: C.gold }}>
        <Text style={{ color: C.gold, fontSize: 24 }}>{starsText(Number(r.rating) || 0)}</Text>
        <Text style={{ color: '#fff', fontSize: 16, lineHeight: 23 }}>{String(r.review || '')}</Text>
        <Text style={{ color: C.onDarkMuted }}>{fmtDate(r.created_at)} · {t('From a completed, paid job')}</Text>
      </View>
      {r.artisan_response?.text
        ? <View style={[s.card, { gap: 6 }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Artisan response')}</Text>
            <Text style={s.sub}>{String(r.artisan_response.text)}</Text>
          </View> : null}
      <View style={[s.card, { gap: 10 }]}>
        <Text style={s.h2}>{t('Report this review')}</Text>
        <Text style={s.sub}>{t('Tell Artiva what is wrong. The review stays visible while the team checks.')}</Text>
        <Field label="What is wrong?" value={detail} onChangeText={setDetail} multiline
          placeholder="For example: this review is about a different job" />
        <Btn ghost title="Send report" disabled={busy || detail.trim().length < 10} onPress={report} />
      </View>
    </Async>
  </Page>;
}
