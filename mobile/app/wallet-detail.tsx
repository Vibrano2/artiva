import React from 'react';
import { View, Text } from 'react-native';
import { Stack, useLocalSearchParams, router } from 'expo-router';
import { C, naira } from '../src/lib/theme';
import { s, Page, Async, Btn, useApi, StatusChip } from '../src/components/ui';
import { enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';

// Wallet transaction / withdrawal detail from the server record.
// Payouts-paused warning is always shown for withdrawals.
export default function WalletDetail() {
  const { type, id } = useLocalSearchParams<any>();
  const isWithdrawal = type === 'withdrawal';
  const st = useApi(id
    ? `/api/wallet/me/${isWithdrawal ? 'withdrawals' : 'transactions'}/${enc(String(id))}`
    : null);
  const d = (isWithdrawal ? st.data?.data?.withdrawal : st.data?.data?.transaction) || {};
  const rows: [string, any][] = [
    ['Amount', d.amount_kobo != null ? naira(d.amount_kobo) : null],
    ['Type', d.type ? String(d.type).replace(/_/g, ' ') : null],
    ['Bank', d.bank_name],
    ['Account', d.account_number_last4 ? `••••${d.account_number_last4}` : null],
    ['Reference', d.reference],
    ['Balance after', d.balance_after_kobo != null ? naira(d.balance_after_kobo) : null],
    ['Note', d.note || d.review_reason],
    ['Date', d.created_at ? new Date(d.created_at).toLocaleString() : null],
  ];
  return <Page state={st}>
    <Stack.Screen options={{ title: t(isWithdrawal ? 'Withdrawal detail' : 'Transaction detail') }} />
    <Async state={st}>
      <View style={{ backgroundColor: C.dark, borderRadius: 24, padding: 22, gap: 8,
        borderLeftWidth: 6, borderLeftColor: C.gold }}>
        <Text style={{ color: C.gold, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>
          {t(isWithdrawal ? 'Withdrawal' : 'Transaction')}
        </Text>
        <Text style={{ color: '#fff', fontSize: 34, fontFamily: 'Outfit-ExtraBold', fontWeight: '800' }}>
          {d.amount_kobo != null ? naira(d.amount_kobo) : '—'}
        </Text>
        {d.status ? <StatusChip status={d.status} /> : null}
      </View>
      {isWithdrawal ? <View style={[s.card, { backgroundColor: C.goldSoft, gap: 4 }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Payouts are currently paused')}</Text>
        <Text style={{ color: C.ink }}>
          {t('Bank payouts cannot be sent yet while our payment account is being upgraded. Approved withdrawals stay pending and no money reaches your bank until payouts resume.')}
        </Text>
      </View> : null}
      <View style={[s.card, { gap: 10 }]}>
        {rows.filter(([, v]) => v != null && v !== '').map(([label, v]) =>
          <View key={label} style={[s.row, { justifyContent: 'space-between', gap: 12 }]}>
            <Text style={s.sub}>{t(label)}</Text>
            <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1, textAlign: 'right' }}>{String(v)}</Text>
          </View>)}
      </View>
      {d.job_id ? <Btn ghost title="Open job"
        onPress={() => router.push({ pathname: '/job', params: { id: d.job_id } } as any)} /> : null}
      <Btn ghost title="Back to wallet" onPress={() => router.push('/wallet' as any)} />
    </Async>
  </Page>;
}
