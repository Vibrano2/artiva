import React, { useMemo, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { C, naira } from '../src/lib/theme';
import { s, Page, Async, Btn, Chips, Empty, FeeNote, MenuRow, StatusChip } from '../src/components/ui';
import {
  useAllPages, unwrap, listOf, PaymentRow, DetailRows, SectionTitle,
  NotLive, paymentAmountKobo, paymentStatus, isPendingPayment, isRefundPayment,
} from '../src/components/all-pages-customer';
import { api, enc } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { t } from '../src/lib/i18n';

const METHODS = ['Card', 'Bank Transfer', 'Mobile Money', 'Wallet'];
const TABS = ['All payments', 'Pending', 'Refunds', 'Methods', 'Protection'];

// Payment history, detail, preferred method, pending and refund status,
// and payment protection. Records come from /api/all-pages/payments,
// falling back to wallet history. A preferred method is only reported
// saved when the server accepts it; a 404 says so plainly.
export default function PaymentHistory() {
  const router = useRouter();
  const p = useLocalSearchParams<any>();
  const { user } = useAuth();
  const [tab, setTab] = useState('All payments');
  const [selectedId, setSelectedId] = useState(String(p.id || ''));
  const [method, setMethod] = useState('');
  const [savingMethod, setSavingMethod] = useState(false);
  const st = useAllPages(
    user ? '/api/all-pages/payments' : null,
    user ? '/api/wallet/me/history?limit=50' : null);
  const detailSt = useAllPages(
    user && selectedId ? `/api/all-pages/payments/${enc(selectedId)}` : null, null);
  const root = unwrap(st.data);
  const payments = listOf(st.data, ['payments', 'rows', 'transactions', 'items']);
  const pending = useMemo(() => {
    const server = listOf(st.data, ['pending', 'pending_payments']);
    return server.length ? server : payments.filter(isPendingPayment);
  }, [st.data, payments]);
  const refunds = useMemo(() => {
    const server = listOf(st.data, ['refunds', 'refund_requests']);
    return server.length ? server : payments.filter(isRefundPayment);
  }, [st.data, payments]);
  const serverMethods = listOf(st.data, ['methods', 'payment_methods'])
    .map((m: any) => (typeof m === 'string' ? m : m?.label || m?.name || m?.type))
    .filter(Boolean);
  const protection = root.protection || {};
  const selected = useMemo(() => {
    const fromDetail = unwrap(detailSt.data).payment || unwrap(detailSt.data);
    if (detailSt.data && (fromDetail?.id || fromDetail?.reference)) return fromDetail;
    return payments.find((x: any) => String(x.id || x.reference) === selectedId) || null;
  }, [detailSt.data, payments, selectedId]);
  const currentMethod = method || root.preferred_method || root.preferredMethod || '';

  if (!user) return <Page>
    <Stack.Screen options={{ title: t('Payment history') }} />
    <Empty icon="lock-closed-outline" title="Sign in to see payments"
      sub="Payment history is private to your account." />
    <Btn title="Sign in" onPress={() => router.push('/auth' as any)} />
  </Page>;

  const saveMethod = async (value: string) => {
    setMethod(value); setSavingMethod(true);
    try {
      await api('/api/all-pages/payments/method-preference', { method: 'POST', body: { method: value } });
      Alert.alert(t('Payment methods'), t('Preferred method saved. You can still choose another method at checkout.'));
      st.reload();
    } catch (e: any) {
      Alert.alert(t('Payment methods'), e?.status === 404
        ? t('Saving a preferred method is not live on the server yet. Your choice applies to this visit only and nothing was charged.')
        : (e.message || t('Could not save your preferred method.')));
    }
    setSavingMethod(false);
  };

  const listForTab = tab === 'Pending' ? pending : tab === 'Refunds' ? refunds : payments;
  const emptyForTab: Record<string, [string, string]> = {
    'All payments': ['No payments yet', 'Payments you make for jobs will show here with their real status.'],
    Pending: ['No pending payments', 'Nothing is waiting on confirmation or held for an open job right now.'],
    Refunds: ['No refunds', 'Refund requests and their status will show here if one is ever opened.'],
  };

  return <Page state={st}>
    <Stack.Screen options={{ title: t('Payment history') }} />
    <Text style={s.h1}>{t('Payments')}</Text>
    <Text style={s.sub}>
      {t('Every record below comes from the server. Success is only shown after server confirmation.')}
    </Text>
    <Chips options={TABS} value={tab} onChange={setTab} />
    <Async state={st}>
      {st.notLive ? <NotLive title="Payment history is not live yet"
        sub="The server has no payment history endpoint live yet, so no records are shown." /> : null}

      {['All payments', 'Pending', 'Refunds'].includes(tab) ? <View style={{ gap: 10 }}>
        {listForTab.length ? listForTab.map((x: any, i: number) =>
          <PaymentRow key={x.id || x.reference || i} item={x}
            selected={String(x.id || x.reference) === selectedId}
            onPress={() => setSelectedId(String(x.id || x.reference || ''))} />)
          : <Empty icon="receipt-outline" title={emptyForTab[tab][0]} sub={emptyForTab[tab][1]} />}
        {tab === 'Pending' && pending.length ? <View style={[s.card, { backgroundColor: C.goldSoft }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Pending means not finished')}</Text>
          <Text style={{ color: C.ink, lineHeight: 20 }}>
            {t('A pending payment is either waiting for provider confirmation or held safely for an open job. Do not pay again for the same job until its status settles.')}
          </Text>
        </View> : null}
        {tab === 'Refunds' && refunds.length ? <Text style={s.sub}>
          {t('Refund status updates come from the server and the payment provider. A refund is complete only when its status says so.')}
        </Text> : null}
      </View> : null}

      {selected && ['All payments', 'Pending', 'Refunds'].includes(tab) ? <View style={{ gap: 10 }}>
        <SectionTitle title="Payment detail" />
        <View style={{ backgroundColor: C.dark, borderRadius: 24, padding: 22, gap: 8,
          borderLeftWidth: 6, borderLeftColor: C.gold }}>
          <Text style={{ color: C.gold, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Amount')}</Text>
          <Text style={{ color: C.onDark, fontSize: 32, fontFamily: 'Outfit-ExtraBold', fontWeight: '800' }}>
            {paymentAmountKobo(selected) != null ? naira(paymentAmountKobo(selected)) : t('Not shown')}
          </Text>
          {paymentStatus(selected) ? <StatusChip status={paymentStatus(selected)} /> : null}
        </View>
        <DetailRows rows={[
          ['Reference', selected.reference || selected.id],
          ['Method', selected.method || selected.channel || selected.payment_method],
          ['Job', selected.job_title || selected.job_id],
          ['Platform fee', selected.platform_fee_kobo != null ? naira(selected.platform_fee_kobo) : null],
          ['Guarantee levy', selected.guarantee_levy_kobo != null ? naira(selected.guarantee_levy_kobo) : null],
          ['Refund status', selected.refund_status],
          ['Date', (selected.created_at || selected.createdAt)
            ? new Date(selected.created_at || selected.createdAt).toLocaleString() : null],
          ['Note', selected.note || selected.description],
        ]} />
        {detailSt.notLive ? <Text style={s.sub}>
          {t('Full payment detail is not live on the server yet. The summary above is from your payment list.')}
        </Text> : null}
        {selected.job_id ? <Btn ghost title="Open job"
          onPress={() => router.push({ pathname: '/job', params: { id: selected.job_id } } as any)} /> : null}
        {selected.job_id ? <Btn ghost title="View receipt"
          onPress={() => router.push({ pathname: '/receipt', params: { jobId: selected.job_id } } as any)} /> : null}
      </View> : null}

      {tab === 'Methods' ? <View style={{ gap: 10 }}>
        <SectionTitle title="Preferred payment method"
          sub="Checkout still lets you choose. Artiva never sees or stores your card details." />
        <Chips options={serverMethods.length ? serverMethods : METHODS}
          value={currentMethod} onChange={saveMethod} />
        {savingMethod ? <Text style={s.sub}>{t('Saving...')}</Text> : null}
        {currentMethod ? <Text style={s.sub}>
          {t('Current preference')}: {String(currentMethod)}
        </Text> : <Text style={s.sub}>{t('No preferred method saved yet.')}</Text>}
        <MenuRow icon="wallet-outline" title="Wallet credit"
          sub="Balance, deposits and bank account"
          onPress={() => router.push('/wallet' as any)} />
        <FeeNote />
      </View> : null}

      {tab === 'Protection' ? <View style={{ gap: 10 }}>
        <SectionTitle title="Payment protection" />
        <View style={[s.card, { backgroundColor: C.tealSoft, borderColor: C.teal, gap: 8 }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{t('Held until the job is done')}</Text>
          <Text style={s.sub}>
            {protection.summary || t('Your payment is held safely and released to the artisan only after completion, or after a dispute decision.')}
          </Text>
          <Text style={s.sub}>
            {t('The 1% guarantee levy funds the guarantee fund. Eligible claims up to ₦50,000 within 30 days are reviewed; approval is not automatic.')}
          </Text>
        </View>
        <DetailRows rows={[
          ['Held now', protection.held_kobo != null ? naira(protection.held_kobo) : null],
          ['Open claims', protection.open_claims],
          ['Guarantee status', protection.status],
        ]} />
        <MenuRow icon="shield-checkmark-outline" title="Artiva Guarantee"
          sub="What is covered and how claims are reviewed"
          onPress={() => router.push('/guarantee' as any)} />
        <MenuRow icon="alert-circle-outline" title="Open a dispute"
          sub="For a job that went wrong"
          onPress={() => router.push('/dispute' as any)} />
        <FeeNote />
      </View> : null}
    </Async>
  </Page>;
}
