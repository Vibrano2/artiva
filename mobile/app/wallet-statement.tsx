import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { C, asList, naira } from '../src/lib/theme';
import { s, Page, Btn, Field, Chips, Empty, useApi, StatusChip, ConfirmSheet, FeeNote } from '../src/components/ui';
import { Hero, Section, Gate, KV, listOf, objOf, RecordCard, SelectList, useAction } from '../src/components/all-pages-artisan';
import { api } from '../src/lib/api';
import { t } from '../src/lib/i18n';

// Wallet statement, earnings and the withdrawal flow: account
// select, review, submitted, status and history. Statement rows and
// totals come from /api/all-pages/wallet/statement (the wallet
// ledger); period totals are summed from the listed rows and
// labelled that way. Payouts are currently
// paused, so a submitted withdrawal stays pending and no money
// reaches a bank until payouts resume.
export default function WalletStatement() {
  const router = useRouter();
  const wallet = useApi('/api/wallet/me');
  const hist = useApi('/api/all-pages/wallet/statement');
  const earnings = useApi('/api/artisans/me/earnings');
  const { busy, run } = useAction();

  const w = objOf(wallet.data, ['wallet']);
  const rows = listOf(hist.data, ['entries', 'rows']);
  const serverTotals = objOf(hist.data, []).totals || {};
  const e = objOf(earnings.data, ['earnings']);
  const bank = w.bank;
  const accountOptions = [
    ...(bank?.bank_verified ? [{
      value: 'saved',
      label: `${bank.account_name || t('Saved bank account')}${bank.bank_name ? ` - ${bank.bank_name}` : ''}`,
      sub: bank.account_number_last4 ? `••••${bank.account_number_last4}` : '',
    }] : []),
  ];

  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [period, setPeriod] = useState('All');
  const [month, setMonth] = useState(thisMonth);
  const shown = useMemo(() => rows.filter((r: any) => {
    if (period === 'All') return true;
    const key = String(r.created_at || r.date || '').slice(0, 7);
    if (period === 'This month') return key === thisMonth;
    if (period === 'Chosen month') return key === month;
    return true;
  }), [rows, period, month, thisMonth]);
  const totals = useMemo(() => {
    let credit = 0; let debit = 0;
    shown.forEach((r: any) => {
      if (r.signed_kobo != null) {
        if (Number(r.signed_kobo) < 0) debit += Math.abs(Number(r.signed_kobo));
        else credit += Number(r.signed_kobo);
        return;
      }
      const amt = Number(r.amount_kobo ?? 0);
      const type = String(r.type || r.direction || '').toLowerCase();
      if (amt < 0 || /debit|withdraw|payment|commission|fee/.test(type)) debit += Math.abs(amt);
      else credit += Math.abs(amt);
    });
    return { credit, debit, count: shown.length };
  }, [shown]);

  const [step, setStep] = useState<'form' | 'review' | 'submitted'>('form');
  const [account, setAccount] = useState('saved');
  const [amount, setAmount] = useState('');
  const [submitted, setSubmitted] = useState<any>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const amountKobo = Math.round(Number(amount || 0) * 100);
  const withdrawable = Number(w.withdrawable_kobo ?? 0);
  const chosenAccount = accountOptions.find((o: any) => o.value === account);

  const submit = () => run('withdraw', async () => {
    const r = await api('/api/wallet/me/withdrawals', { method: 'POST', body: {
      amount_kobo: amountKobo,
      account_id: account !== 'saved' ? account : undefined,
      idempotency_key: `${Date.now()}-${amountKobo}`,
    } });
    setSubmitted(objOf(r, ['withdrawal']));
    setStep('submitted');
    wallet.reload(); hist.reload();
    return r;
  });

  return <Page state={wallet}>
    <Stack.Screen options={{ title: t('Wallet statement') }} />
    <Hero eyebrow="Wallet" title="Statement and earnings"
      sub="Real wallet records only. Refund, referral and guarantee credit can be withdrawn after admin approval. Promo credit is spend-only." />

    <Gate state={wallet}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {[['Wallet credit', w.available_kobo], ['Withdrawable', w.withdrawable_kobo],
          ['Spend-only', w.spend_only_kobo]].map(([label, v]: any) =>
          <View key={label} style={[s.card, { flex: 1, gap: 2 }]}>
            <Text style={{ color: C.amber, fontSize: 11, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t(label)}</Text>
            <Text style={{ fontSize: 17, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>
              {v != null ? naira(v) : t('Unavailable')}</Text>
          </View>)}
      </View>
    </Gate>

    <Section title="Earnings" sub="Released escrow from completed jobs.">
      <Gate state={earnings} notYetTitle="Earnings not available"
        notYetSub="Earnings are shown for artisan accounts. Customers can use the statement below.">
        <KV rows={[
          ['Released earnings', e.released_kobo != null ? naira(e.released_kobo) : null],
          ['Pending release', e.pending_kobo != null ? naira(e.pending_kobo) : null],
          ['Commission paid', e.commission_kobo != null ? naira(e.commission_kobo) : null],
          ['Completed jobs', e.completed_jobs ?? null],
        ]} />
        {e.released_kobo == null && e.pending_kobo == null
          ? <Text style={s.sub}>{t('No earnings returned by the server yet.')}</Text> : null}
      </Gate>
    </Section>

    <Section title="Statement">
      <Chips options={['All', 'This month', 'Chosen month']} value={period} onChange={setPeriod} />
      {period === 'Chosen month'
        ? <Field label="Month (YYYY-MM)" value={month} onChangeText={setMonth}
            autoCapitalize="none" placeholder="2027-01" /> : null}
      <View style={[s.card, { gap: 4 }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Totals from the rows listed below')}</Text>
        <Text style={s.sub}>{t('Money in')}: {naira(totals.credit)} - {t('Money out')}: {naira(totals.debit)} - {totals.count} {t('rows')}</Text>
        <Text style={s.sub}>{t('Older rows beyond the loaded history are not included in these totals.')}</Text>
      </View>
      <Gate state={hist}>
        {shown.length ? shown.map((r: any, i: number) =>
          <Pressable key={r.id || i} accessibilityRole="button"
            onPress={() => r.id && router.push({ pathname: '/wallet-detail',
              params: { type: 'transaction', id: r.id } } as any)}>
            <RecordCard item={r} titleKeys={['reason', 'description', 'type', 'source', 'reference']} />
          </Pressable>)
          : <Empty icon="receipt-outline" title="No rows in this period"
              sub="Wallet activity for the chosen period will appear here." />}
      </Gate>
      {serverTotals.entry_count != null
        ? <Text style={s.sub}>{t('Server statement')}: {serverTotals.entry_count} {t('entries')}, {t('net')} {naira(serverTotals.net_kobo ?? 0)}.</Text> : null}
      <Btn ghost title="Refresh statement" onPress={() => hist.reload()} />
    </Section>

    <Section title="Withdraw" sub="Choose an account, review, then submit.">
      <View style={[s.card, { backgroundColor: C.goldSoft, gap: 4 }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Payouts are currently paused')}</Text>
        <Text style={{ color: C.ink }}>{t('Bank payouts cannot be sent yet while our payment account is being upgraded. You can still request a withdrawal and it will stay pending, but no money will reach your bank until payouts resume. Your balance stays safe in your wallet.')}</Text>
      </View>

      {step === 'form' ? <>
        <Text style={s.label}>{t('Withdrawal account')}</Text>
        {accountOptions.length
          ? <SelectList options={accountOptions} value={account} onChange={setAccount} />
          : <View style={{ gap: 10 }}>
              <Empty icon="card-outline" title="No verified bank account"
                sub="Add and verify your bank account in the wallet first, then withdraw here." />
              <Btn title="Open wallet" onPress={() => router.push('/wallet' as any)} />
            </View>}
        <Field label="Amount to withdraw (NGN)" value={amount} onChangeText={setAmount}
          keyboardType="decimal-pad" placeholder="0" />
        <Text style={s.sub}>{t('Withdrawable now')}: {naira(withdrawable)}</Text>
        {amountKobo > withdrawable && amountKobo > 0
          ? <Text style={{ color: C.danger }}>{t('That is more than your withdrawable credit.')}</Text> : null}
        <Btn title="Review withdrawal"
          disabled={!accountOptions.length || !(amountKobo > 0) || amountKobo > withdrawable}
          onPress={() => setStep('review')} />
      </> : null}

      {step === 'review' ? <>
        <KV rows={[
          ['Amount', naira(amountKobo)],
          ['Account', chosenAccount ? `${chosenAccount.label}${chosenAccount.sub ? ` - ${chosenAccount.sub}` : ''}` : null],
          ['Withdrawable before', naira(withdrawable)],
          ['Withdrawable after', naira(withdrawable - amountKobo)],
          ['Payout timing', t('Pending approval, then paid when bank payouts resume')],
        ]} />
        <Btn title="Submit withdrawal" disabled={busy === 'withdraw'}
          onPress={() => setConfirmSubmit(true)} />
        <Btn ghost title="Edit amount or account" onPress={() => setStep('form')} />
        <ConfirmSheet visible={confirmSubmit} title="Submit this withdrawal?"
          body="It stays pending for admin approval, and bank payouts are currently paused, so no money reaches your bank yet."
          confirmLabel="Submit withdrawal" onCancel={() => setConfirmSubmit(false)}
          onConfirm={() => { setConfirmSubmit(false); submit(); }} />
      </> : null}

      {step === 'submitted' ? <View style={{ gap: 12 }}>
        <Empty icon="checkmark-circle-outline" title="Withdrawal submitted"
          sub="It is pending approval. Track its status below and in your wallet." />
        {submitted ? <KV rows={[
          ['Amount', submitted.amount_kobo != null ? naira(submitted.amount_kobo) : naira(amountKobo)],
          ['Status', submitted.status ? String(submitted.status).replace(/_/g, ' ') : 'pending'],
          ['Reference', submitted.reference || null],
        ]} /> : null}
        <Btn ghost title="Make another request" onPress={() => { setStep('form'); setAmount(''); }} />
      </View> : null}
    </Section>

    <Section title="Withdrawal status and history">
      <Gate state={wallet}>
        {(w.withdrawals || []).length ? (w.withdrawals || []).map((x: any) =>
          <Pressable key={x.id} accessibilityRole="button"
            onPress={() => router.push({ pathname: '/wallet-detail',
              params: { type: 'withdrawal', id: x.id } } as any)}
            style={[s.card, s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{naira(x.amount_kobo)}</Text>
            <StatusChip status={x.status} />
          </Pressable>)
          : <Empty icon="wallet-outline" title="No withdrawals yet"
              sub="Submitted withdrawals and their status will appear here." />}
      </Gate>
    </Section>
    <FeeNote />
    <Btn ghost title="Back to wallet" onPress={() => router.push('/wallet' as any)} />
  </Page>;
}
