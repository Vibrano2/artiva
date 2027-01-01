import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { C, asList } from '../src/lib/theme';
import { s, Page, Async, Btn, Field, useApi, StatusChip } from '../src/components/ui';
import { api, enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { fmtDateTime } from '../src/lib/cards';

// Support ticket detail: full thread, reply, close and reopen.
export default function TicketDetail() {
  const { id } = useLocalSearchParams<any>();
  const st = useApi(id ? `/api/support/tickets/${enc(id)}` : null);
  const ticket = st.data?.data?.ticket || {};
  const messages = asList(st.data?.data?.messages);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<any>, done: string) => {
    setBusy(true);
    try { await fn(); Alert.alert(t('Support'), done); setReply(''); st.reload(); }
    catch (e: any) { Alert.alert(t('Support'), e.message); }
    setBusy(false);
  };
  const closed = ['closed', 'resolved'].includes(String(ticket.status || ''));
  return <Page state={st}><Stack.Screen options={{ title: t('Support ticket') }} />
    <Async state={st}>
      <View style={[s.card, { gap: 6 }]}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flexShrink: 1 }}>{String(ticket.subject || '')}</Text>
          <StatusChip status={ticket.status} />
        </View>
        <Text style={s.sub}>
          {[ticket.reference, ticket.category, fmtDateTime(ticket.created_at)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {messages.map((m: any) => {
        const mine = m.author_type !== 'admin';
        return <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%', gap: 3 }}>
          <View style={{ backgroundColor: mine ? C.teal : '#fff', borderRadius: 16, padding: 12,
            borderWidth: mine ? 0 : 1, borderColor: C.line }}>
            <Text style={{ color: mine ? C.gold : C.tealDeep, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', fontSize: 12 }}>
              {mine ? t('You') : t('Artiva support')}
            </Text>
            <Text style={{ color: mine ? '#fff' : C.ink }}>{String(m.body || '')}</Text>
          </View>
          <Text style={{ color: C.muted, fontSize: 11 }}>{fmtDateTime(m.created_at)}</Text>
        </View>;
      })}
      {!closed ? <View style={[s.card, { gap: 10 }]}>
        <Field label="Reply to support" value={reply} onChangeText={setReply} multiline
          placeholder="Add more detail for the support team" />
        <Btn title="Send reply" disabled={busy || !reply.trim()}
          onPress={() => act(() => api(`/api/support/tickets/${enc(id)}/reply`,
            { method: 'POST', body: { message: reply.trim() } }), t('Reply sent.'))} />
        <Btn ghost title="Close ticket" disabled={busy}
          onPress={() => act(() => api(`/api/support/tickets/${enc(id)}/close`,
            { method: 'POST', body: {} }), t('Ticket closed.'))} />
      </View> : <Btn ghost title="Reopen ticket" disabled={busy}
        onPress={() => act(() => api(`/api/support/tickets/${enc(id)}/reopen`,
          { method: 'POST', body: {} }), t('Ticket reopened.'))} />}
    </Async>
  </Page>;
}
