import React, { useEffect } from 'react';
import { View, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../src/lib/theme';
import { s, Page, Async, Btn, useApi, StatusChip } from '../src/components/ui';
import { api, enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { fmtDateTime } from '../src/lib/cards';

// Notification detail: opens from the in-app list, marks read on the
// server, and deep-links to the job when the notification carries one.
export default function NotificationDetail() {
  const { id } = useLocalSearchParams<any>();
  const router = useRouter();
  const st = useApi(id ? `/api/notifications/inbox/${enc(id)}` : null);
  const n = st.data?.data?.notification || {};
  useEffect(() => {
    if (id) api(`/api/notifications/inbox/${enc(id)}/read`, { method: 'POST', body: {} }).catch(() => {});
  }, [id]);
  return <Page state={st}><Stack.Screen options={{ title: t('Notification') }} />
    <Async state={st}>
      <View style={[s.card, { gap: 10 }]}>
        <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.gold,
          alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="notifications-outline" size={25} color={C.ink} />
        </View>
        <Text style={s.h2}>{t(String(n.type || 'Update').replace(/_/g, ' '))}</Text>
        <Text style={{ color: C.ink, fontSize: 16, lineHeight: 23 }}>{String(n.message || '')}</Text>
        <Text style={s.sub}>{fmtDateTime(n.created_at)}</Text>
        <StatusChip status={n.read ? 'read' : 'unread'} label={n.read ? t('Read') : t('Unread')} />
        {n.job_id
          ? <Btn title="View job" onPress={() => router.push({ pathname: '/job', params: { id: n.job_id } })} />
          : null}
        <Btn ghost title="Notification preferences" onPress={() => router.push('/notifications')} />
      </View>
    </Async>
  </Page>;
}
