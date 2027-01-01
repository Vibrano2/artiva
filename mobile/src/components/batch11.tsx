import React, { useState } from 'react';
import { View, Text, Alert, Linking } from 'react-native';
import { C, asList, naira } from '../lib/theme';
import { s, Btn, Field, Async, useApi, StatusChip } from './ui';
import { api, enc } from '../lib/api';
import { t } from '../lib/i18n';

// Batch 11: separate top-up payment for additional work after escrow is
// held. The app opens Paystack and then asks the SERVER to verify; it
// never marks anything paid itself. Held main payment is untouched.
export function VariationTopup({ jobId, variation, onChanged }: any) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState('');
  const pay = async () => {
    setBusy(true);
    try {
      const r = await api(`/api/jobs/${enc(jobId)}/variations/${enc(variation.id)}/topup`, {
        method: 'POST', body: email.trim() ? { email: email.trim() } : {},
      });
      const topup = r.data?.topup || {};
      setReference(String(topup.reference || ''));
      if (!topup.authorization_url) throw new Error(t('Payment provider did not return a checkout link. Nothing was charged.'));
      await Linking.openURL(String(topup.authorization_url));
      Alert.alert(t('Finish payment'), t('After paying, tap Check payment. Approval happens only after the server confirms.'));
    } catch (e: any) { Alert.alert(t('Could not start top-up'), e.message); }
    setBusy(false);
  };
  const check = async () => {
    if (!reference) return;
    setBusy(true);
    try {
      const r = await api(`/api/payments/verify/${enc(reference)}`);
      if (String(r.data?.status).toLowerCase() === 'success') {
        Alert.alert(t('Top-up confirmed'), t('The separate top-up is held in escrow and the additional work is approved. Payouts are currently paused.'));
        onChanged?.();
      } else {
        Alert.alert(t('Not confirmed yet'), t('The server has not confirmed this payment yet. Check again before paying again.'));
      }
    } catch (e: any) { Alert.alert(t('Could not check'), e.message); }
    setBusy(false);
  };
  return <View style={{ gap: 8 }}>
    <Text style={s.sub}>{t('Pay this extra amount as a separate top-up. It is held separately and never added silently to the amount already held.')}</Text>
    <Field label="Email for receipt (if asked)" value={email} onChangeText={setEmail}
      autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" />
    <Btn disabled={busy} title={`Pay top-up ${naira(variation.amount_kobo)}`} onPress={pay} />
    {reference ? <Btn ghost disabled={busy} title="Check payment" onPress={check} /> : null}
  </View>;
}

export function TopupsList({ jobId }: any) {
  const st = useApi(jobId ? `/api/jobs/${enc(jobId)}/topups` : null);
  const list = asList(st.data?.data?.topups);
  if (!list.length) return null;
  return <View style={{ gap: 8 }}>
    <Text style={s.h2}>{t('Top-up payments')}</Text>
    <Async state={st}>{list.map((x: any) =>
      <View key={x.reference} style={[s.card, { gap: 4 }]}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{naira(x.amount_kobo)}</Text>
          <StatusChip status={x.escrow_status || x.status} />
        </View>
        <Text style={s.sub}>{t('Separate held top-up for additional work. The original held payment is unchanged.')}</Text>
        <Text selectable style={s.sub}>{String(x.reference)}</Text>
      </View>)}</Async>
  </View>;
}
