import React from 'react';
import { View, Text, Share } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, naira } from '../src/lib/theme';
import { s, Page, Async, Empty, Btn, useApi, StatusChip } from '../src/components/ui';
import { enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { fmtDateTime } from '../src/lib/cards';

// Receipt from the server record only. Amounts are backend-frozen;
// nothing is recomputed or invented on the phone.
function Row({ label, money, strong }: any) {
  const kobo = money && typeof money === 'object' ? money.kobo : null;
  if (kobo == null || Number(kobo) === 0) return null;
  return <View style={[s.row, { justifyContent: 'space-between' }]}>
    <Text style={[s.sub, { flex: 1 }]}>{t(label)}</Text>
    <Text style={{ fontWeight: strong ? '900' : '700', color: strong ? C.tealDeep : C.ink, fontSize: strong ? 18 : 15 }}>
      {naira(kobo)}
    </Text>
  </View>;
}

export default function Receipt() {
  const { jobId } = useLocalSearchParams<any>();
  const st = useApi(jobId ? `/api/clients/me/payments/${enc(jobId)}/receipt` : null);
  const r = st.data?.data?.receipt;
  const share = async () => {
    if (!r) return;
    const lines = [
      `Artiva receipt ${r.receipt_number || ''}`,
      r.job?.title ? `Job: ${r.job.title}` : null,
      r.artisan_name ? `Artisan: ${r.artisan_name}` : null,
      `Total paid: ${naira(r.total_paid?.kobo)}`,
      `Status: ${String(r.outcome || r.escrow_status || '').replace(/_/g, ' ')}`,
      r.dates?.paid_at ? `Paid: ${fmtDateTime(r.dates.paid_at)}` : null,
    ].filter(Boolean).join('\n');
    try { await Share.share({ title: t('Artiva receipt'), message: lines }); } catch { /* user cancelled */ }
  };
  return <Page state={st}>
    <Stack.Screen options={{ title: t('Receipt') }} />
    <Async state={st}>
      {!r ? <Empty icon="receipt-outline" title="No receipt yet"
        sub="A receipt appears after the server confirms your payment for this job." />
      : <>
        <View style={[s.card, { alignItems: 'center', gap: 6, paddingVertical: 24, borderTopWidth: 6, borderTopColor: C.gold }]}>
          <Ionicons name="receipt-outline" size={44} color={C.teal} />
          <Text style={s.h1}>{naira(r.total_paid?.kobo)}</Text>
          <Text style={s.sub}>{t('Receipt')} {String(r.receipt_number || '')}</Text>
          <StatusChip status={r.outcome || r.escrow_status} />
          {r.dates?.paid_at ? <Text style={s.sub}>{t('Paid')} {fmtDateTime(r.dates.paid_at)}</Text> : null}
        </View>
        <View style={[s.card, { gap: 8 }]}>
          {r.job?.title ? <Text style={s.h2}>{String(r.job.title)}</Text> : null}
          {r.artisan_name ? <Text style={s.sub}>{t('Artisan')}: {String(r.artisan_name)}</Text> : null}
          {r.client_name ? <Text style={s.sub}>{t('Client')}: {String(r.client_name)}</Text> : null}
          <Row label="Agreed job price" money={r.budget} />
          <Row label="Platform fee" money={r.platform_fee} />
          <Row label="Guarantee levy (1%)" money={r.guarantee_levy} />
          <Row label="Promo discount" money={r.promo_discount} />
          <Row label="Wallet applied" money={r.wallet_applied} />
          <Row label="Cash paid" money={r.cash_paid} />
          <Row label="Total paid" money={r.total_paid} strong />
          <Row label="Artisan commission" money={r.commission} />
          <Row label="Materials disbursed" money={r.proforma_disbursed} />
          <Row label="Refund amount" money={r.refund_amount} />
          <Row label="Refund to card" money={r.refund_cash} />
          <Row label="Refund to wallet" money={r.refund_wallet} />
          {r.dates?.released_at ? <Text style={s.sub}>{t('Released')} {fmtDateTime(r.dates.released_at)}</Text> : null}
          {r.dates?.refunded_at ? <Text style={s.sub}>{t('Refunded')} {fmtDateTime(r.dates.refunded_at)}</Text> : null}
          {r.disputed ? <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>
            {t('A dispute is open on this job. Funds stay frozen until the decision.')}</Text> : null}
          <Text style={s.sub}>{t('Bank payouts are currently paused while our payment account is being upgraded. Released money may stay pending until payouts resume.')}</Text>
        </View>
        <Btn ghost title="Share receipt" onPress={share} />
      </>}
    </Async>
  </Page>;
}
