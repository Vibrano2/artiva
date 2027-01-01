import React, { useState } from 'react';
import { View, Text, Linking, Alert } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, naira } from '../src/lib/theme';
import { s, Page, Btn, Chips, Empty, useApi, StatusChip, ConfirmSheet, FeeNote } from '../src/components/ui';
import { Hero, Section, Gate, KV, listOf, objOf, RecordCard, useAction, fmtDay } from '../src/components/all-pages-artisan';
import { api } from '../src/lib/api';
import { t } from '../src/lib/i18n';

// Subscription plans, checkout entry and management. Plans and the
// current subscription come from /api/all-pages/subscriptions;
// checkout uses the existing Artiva Pro Paystack endpoint and
// cancellation posts to /api/all-pages/subscriptions/cancel. Price
// is server-set: when the server has not set one, none is shown and
// checkout stays closed. The app never marks a subscription paid.
export default function Subscriptions() {
  const router = useRouter();
  const [tab, setTab] = useState('Plans');
  const subs = useApi('/api/all-pages/subscriptions');
  const history = useApi(tab === 'Manage' ? '/api/all-pages/payments/history?limit=20' : null);
  const { busy, run } = useAction();
  const [confirmCancel, setConfirmCancel] = useState(false);

  const d = objOf(subs.data, []);
  const plans = Array.isArray(d.plans) ? d.plans : [];
  const current = d.current || null;
  const manage = d.manage || {};
  const pro = plans.find((p: any) => p.id === 'pro');
  const entitled = current?.entitled === true
    || ['active', 'pro'].includes(String(current?.status || '').toLowerCase());
  const payments = listOf(history.data, ['payments', 'items']);

  const buyPro = () => run('pro', async () => {
    const r = await api('/api/pro/checkout', { method: 'POST', body: {} });
    const url = r?.data?.authorization_url || r?.data?.authorizationUrl || r?.data?.url
      || r?.authorization_url || r?.authorizationUrl || r?.url;
    if (!url) throw new Error(t('Checkout did not return a payment link. Nothing was charged.'));
    await Linking.openURL(String(url));
    Alert.alert(t('Finish payment'),
      t('After paying, come back here. Your subscription starts only after the server confirms the payment.'));
  });

  const cancel = () => run('cancel',
    () => api('/api/all-pages/subscriptions/cancel', { method: 'POST', body: {} }),
    'Artiva Pro will end at the period end. Benefits continue until then.',
    () => subs.reload());

  return <Page state={subs}>
    <Stack.Screen options={{ title: t('Subscriptions') }} />
    <Hero eyebrow="Subscriptions" title="Artiva Pro"
      sub="Compare plans, start checkout, and manage renewal. Payment is confirmed by the server, never by this screen." />
    <Chips options={['Plans', 'Manage']} value={tab} onChange={setTab} />

    <Gate state={subs} notYetTitle="Subscriptions are not live yet"
      notYetSub="Subscription plans have not launched on the server yet, and no payment is being taken. Your normal artisan profile is unaffected.">
      {tab === 'Plans' ? <>
        {plans.length ? plans.map((p: any) => {
          const isPro = p.id === 'pro';
          const canBuy = isPro && p.subscribe_enabled === true && p.price_kobo != null;
          return <View key={p.id} style={[s.card, { gap: 8 },
            isPro && { borderTopWidth: 6, borderTopColor: C.gold }]}>
            <View style={[s.row, { justifyContent: 'space-between', gap: 10 }]}>
              <Text style={s.h2}>{String(p.name || t('Plan'))}</Text>
              {isPro && entitled ? <StatusChip status="active" label={t('Active')} /> : null}
            </View>
            {p.price_kobo != null
              ? <Text style={{ fontSize: 26, fontFamily: 'Outfit-ExtraBold', fontWeight: '800', color: C.ink }}>
                  {naira(p.price_kobo)}
                  {p.period_days ? <Text style={s.sub}> / {p.period_days} {t('days')}</Text> : null}</Text>
              : <Text style={s.sub}>{t('Price not set yet. No price is shown until Artiva sets one and payments are configured.')}</Text>}
            {p.commission_percent != null
              ? <Text style={s.sub}>{t('Commission on earnings')}: {p.commission_percent}%</Text> : null}
            {(Array.isArray(p.benefits) ? p.benefits : []).map((b: any, i: number) =>
              <View key={i} style={[s.row, { gap: 8 }]}>
                <Ionicons name="checkmark-circle" size={17} color={C.teal} />
                <Text style={[s.sub, { flex: 1 }]}>{String(b)}</Text>
              </View>)}
            {isPro ? <>
              {p.unavailable_reason && !canBuy
                ? <Text style={s.sub}>{String(p.unavailable_reason)}</Text> : null}
              <Btn title={entitled ? 'Renew Artiva Pro with Paystack' : 'Subscribe with Paystack'}
                disabled={!canBuy || busy === 'pro'} onPress={buyPro} />
              {!canBuy ? <Text style={s.sub}>{t('Checkout opens when the server enables subscriptions.')}</Text> : null}
            </> : null}
          </View>;
        }) : <Empty icon="card-outline" title="No plans offered"
          sub="When plans open, their price and benefits will be listed here." />}
        <FeeNote />
      </> : <>
        <Section title="Your subscription"
          sub="Cancelling stops renewal at the period end. Benefits continue until then.">
          {current ? <View style={[s.card, { gap: 8 }]}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Artiva Pro')}</Text>
              <StatusChip status={entitled ? 'active' : 'inactive'}
                label={entitled ? t('Active') : t('Not active')} />
            </View>
            <KV rows={[
              ['Status', current.status ? String(current.status).replace(/_/g, ' ') : null],
              ['Current period ends', current.current_period_end || current.expires_at
                ? fmtDay(current.current_period_end || current.expires_at) : null],
              ['Ends at period end', current.cancel_at_period_end != null
                ? (current.cancel_at_period_end ? t('Yes, cancellation recorded') : t('No')) : null],
              ['Auto renew', pro?.auto_renew != null ? (pro.auto_renew ? t('On') : t('Off')) : null],
            ]} />
            {manage.note ? <Text style={s.sub}>{String(manage.note)}</Text> : null}
            {manage.can_cancel ? <Btn ghost title="Cancel at period end" disabled={busy === 'cancel'}
              onPress={() => setConfirmCancel(true)} /> : null}
            <Btn title={entitled ? 'Renew with Paystack' : 'Subscribe with Paystack'}
              disabled={pro?.subscribe_enabled !== true || pro?.price_kobo == null || busy === 'pro'}
              onPress={buyPro} />
          </View> : <Empty icon="card-outline" title="No subscription"
            sub="Subscribe from the Plans tab when checkout is open." />}
        </Section>
        <Section title="Payment history">
          <Gate state={history} notYetTitle="Payment history not available yet">
            {payments.length ? payments.map((p: any) =>
              <RecordCard key={p.id || p.reference} item={p}
                titleKeys={['reference', 'status']}
                subKeys={['escrow_status', 'role']} />)
              : <Empty icon="receipt-outline" title="No payments yet"
                  sub="Confirmed payments will be listed here." />}
          </Gate>
        </Section>
        <KV rows={[
          ['Payment provider', 'Paystack'],
          ['Refunds', t('Handled by support under the refund policy. Cancelling does not refund a period already used.')],
        ]} />
        <Btn ghost title="Contact support" onPress={() => router.push('/support' as any)} />
      </>}
    </Gate>

    <ConfirmSheet visible={confirmCancel} title="Cancel Artiva Pro at period end?"
      body="Benefits continue until the end of the paid period. No further charge will be made."
      confirmLabel="Cancel at period end" destructive onCancel={() => setConfirmCancel(false)}
      onConfirm={() => { setConfirmCancel(false); cancel(); }} />
  </Page>;
}
