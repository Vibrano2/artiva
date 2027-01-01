import React from 'react';
import { View, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '../src/lib/theme';
import { s, Page, Async, Btn, useApi, StatusChip } from '../src/components/ui';
import { enc } from '../src/lib/api';
import { t, useI18n } from '../src/lib/i18n';

// FAQ article detail from the real help centre endpoint.
export default function HelpArticle() {
  const { id } = useLocalSearchParams<any>();
  const router = useRouter();
  const { lang } = useI18n();
  const st = useApi(id ? `/api/help/articles/${enc(id)}?lang=${enc(lang)}` : null);
  const a = st.data?.data?.article || {};
  return <Page state={st}><Stack.Screen options={{ title: t('Help article') }} />
    <Async state={st}>
      <View style={[s.card, { gap: 10 }]}>
        {a.category ? <StatusChip status="help" label={String(a.category)} /> : null}
        <Text style={s.h1}>{String(a.title || '')}</Text>
        <Text style={{ color: C.ink, fontSize: 15, lineHeight: 23 }}>{String(a.body || '')}</Text>
      </View>
      <Btn ghost title="Still need help? Contact support" onPress={() => router.push('/support')} />
    </Async>
  </Page>;
}
