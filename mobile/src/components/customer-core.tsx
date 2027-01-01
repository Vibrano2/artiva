import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, asList, naira } from '../lib/theme';
import { s, Btn, Field, Chips, Empty, Async, useApi, StatusChip, MetaRow, ConfirmSheet, FeeNote } from './ui';
import { QuoteCard } from './cards';
import { api, enc } from '../lib/api';
import { t } from '../lib/i18n';
import { clientTotalKobo, sortQuotes, QuoteSort, jobEditState, escrowHeld } from '../lib/rules';
import { fmtDateTime } from '../lib/cards';
import { NativeDateButton, NativeTimeButton } from './date-field';
import { LineItemsList } from './batch8';
import { VariationTopup, TopupsList } from './batch11';

// Customer core detail sections (Batch 7), in mockup colours. Every action
// is backend-enforced; these forms only collect input and show the result.
// Money copy: budget + flat ₦500 + 1% guarantee levy capped at ₦50,000;
// artisan commission 10% (7% Pro). Payment success is backend-confirmed.

export function PayoutPausedNote() {
  return <View style={{ backgroundColor: C.goldSoft, borderRadius: 12, padding: 12, gap: 4 }}>
    <Text style={{ color: C.ink, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Payouts are currently paused')}</Text>
    <Text style={{ color: C.ink }}>{t('Bank payouts cannot be sent yet while our payment account is being upgraded. Money held in escrow stays held and safe until payouts resume.')}</Text>
  </View>;
}

async function run(fn: () => Promise<any>, ok: string, onChanged?: () => void) {
  try {
    const r = await fn();
    Alert.alert(t('Saved'), r?.message || t(ok));
    onChanged?.();
    return r;
  } catch (e: any) {
    Alert.alert(t('Could not complete'), e.message);
    return null;
  }
}

/* ---------------- Request edit ---------------- */

export function JobEditSection({ job, jobId, uid, onChanged }: any) {
  const state = jobEditState(job, uid);
  const [open, setOpen] = useState(false);
  const loc = job?.location_details || job?.location || {};
  const [title, setTitle] = useState(String(job?.title || ''));
  const [description, setDescription] = useState(String(job?.description || ''));
  const [budget, setBudget] = useState(String(job?.budget || ''));
  const [address, setAddress] = useState(String(loc?.address || ''));
  const [area, setArea] = useState(String(loc?.area || ''));
  const [city, setCity] = useState(String(loc?.city || ''));
  const [busy, setBusy] = useState(false);
  if (!state.editable) return null;
  const save = async () => {
    setBusy(true);
    const body: any = { title, description, location: { address, area, city } };
    if (state.budgetEditable) body.budget = Number(budget);
    const r = await run(() => api(`/api/jobs/${enc(jobId)}`, { method: 'PATCH', body }),
      'Request updated', onChanged);
    if (r) setOpen(false);
    setBusy(false);
  };
  return <View style={{ gap: 10 }}>
    <Btn ghost title={open ? 'Hide edit form' : 'Edit request'} onPress={() => setOpen(!open)} />
    {open ? <View style={[s.card, { gap: 12 }]}>
      <Text style={s.h2}>{t('Edit request')}</Text>
      <Text style={s.sub}>{t('You can edit this request until payment starts. Changes are recorded and the artisan is told.')}</Text>
      <Field label="Title" value={title} onChangeText={setTitle} />
      <Field label="Description" value={description} onChangeText={setDescription} multiline />
      {state.budgetEditable
        ? <Field label="Budget (₦)" value={budget} onChangeText={setBudget} keyboardType="numeric" />
        : <Text style={s.sub}>{t('The agreed price is locked. Agree any change as additional work below.')}</Text>}
      <Field label="Street address" value={address} onChangeText={setAddress} placeholder="Street and house number, shared after matching" />
      <Field label="Area" value={area} onChangeText={setArea} />
      <Field label="City" value={city} onChangeText={setCity} />
      <Btn disabled={busy} title={busy ? 'Saving...' : 'Save changes'} onPress={save} />
    </View> : null}
    {Array.isArray(job?.edit_history) && job.edit_history.length
      ? <Text style={s.sub}>{t('Request edited')} {job.edit_history.length} {t('time(s). Changes are recorded, never hidden.')}</Text>
      : null}
  </View>;
}

/* ---------------- Quote compare + revision discussion ---------------- */

export function QuoteCompareSection({ job, jobId, quotes, isOwner, onChanged }: any) {
  const [sort, setSort] = useState<QuoteSort>('Lowest price');
  const [noteFor, setNoteFor] = useState<string>('');
  const [note, setNote] = useState('');
  const [accepting, setAccepting] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const sorted = sortQuotes(quotes || [], sort);
  const roundOpen = job?.quote_status === 'open';
  const snapshot = job?.accepted_quote_snapshot;
  return <View style={{ gap: 10 }}>
    <Text style={s.h2}>{t('Compare quotes')}</Text>
    {snapshot ? <View style={[s.card, { borderLeftWidth: 5, borderLeftColor: C.gold, gap: 6 }]}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Accepted quote (kept as agreed)')}</Text>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '900', color: C.tealDeep, fontSize: 18 }}>{naira(snapshot.price_kobo)}</Text>
      {snapshot.message ? <Text style={s.sub}>{String(snapshot.message)}</Text> : null}
      <LineItemsList items={snapshot.line_items} />
      <Text style={s.sub}>{t('Later additional work is recorded separately and never overwrites this quote.')}</Text>
    </View> : null}
    {sorted.length ? <>
      <Chips options={['Lowest price', 'Top rated', 'Fastest', 'Earliest available']} value={sort} onChange={setSort} />
      <FeeNote />
      {sorted.map((q: any) => {
        const total = clientTotalKobo(q.price_kobo);
        return <QuoteCard key={q.id} item={q} budgetKobo={job?.budget ? Math.round(Number(job.budget) * 100) : null}>
          <View style={{ gap: 8 }}>
            <LineItemsList items={q.line_items} />
            {total != null ? <MetaRow icon="cash-outline" strong
              text={`${t('You pay about')} ${naira(total)} ${t('including the ₦500 fee and 1% levy (capped at ₦50,000). Checkout confirms the exact total.')}`} /> : null}
            {q.earliest_availability ? <MetaRow icon="calendar-outline"
              text={`${t('Earliest available')}: ${fmtDateTime(q.earliest_availability)}`} /> : null}
            {Number(q.revision_count) > 1
              ? <Text style={s.sub}>{t('Revised')} {q.revision_count - 1} {t('time(s). Earlier prices stay on record:')} {(q.revisions || []).map((r: any) => naira(r.price_kobo)).join(' → ')}</Text>
              : null}
            {(q.revision_requests || []).map((r: any, i: number) =>
              <Text key={i} style={[s.sub, { borderLeftWidth: 3, borderLeftColor: C.gold, paddingLeft: 8 }]}>
                {t('You asked')}: {String(r.note)}</Text>)}
            {isOwner && roundOpen && q.status === 'active' ? <>
              <Btn title="Accept Quote" onPress={() => setAccepting(q)} />
              <Btn ghost title={noteFor === q.id ? 'Hide revision request' : 'Request revision'}
                onPress={() => setNoteFor(noteFor === q.id ? '' : q.id)} />
              {noteFor === q.id ? <View style={{ gap: 10 }}>
                <Field label="What should change?" value={note} onChangeText={setNote} multiline
                  placeholder="For example: include materials, or can you start earlier?" />
                <Text style={s.sub}>{t('Keep phone numbers and links out of your note. The artisan answers by updating their quote.')}</Text>
                <Btn disabled={busy || note.trim().length < 3} title="Send revision request" onPress={async () => {
                  setBusy(true);
                  const r = await run(() => api(`/api/jobs/${enc(jobId)}/quotes/${enc(q.id)}/request-revision`,
                    { method: 'POST', body: { note: note.trim() } }), 'Revision requested', onChanged);
                  if (r) { setNote(''); setNoteFor(''); }
                  setBusy(false);
                }} />
              </View> : null}
            </> : null}
          </View>
        </QuoteCard>;
      })}
    </> : <Empty title="No quotes yet" sub="Sealed quotes from artisans will appear here." />}
    <ConfirmSheet visible={!!accepting} title="Accept this quote?"
      body={accepting ? `${t('Agreed price')} ${naira(accepting.price_kobo)}. ${t('You then pay the agreed price plus the ₦500 fee and 1% levy (capped at ₦50,000) into escrow. Payment is only confirmed by the server after checkout.')}` : ''}
      confirmLabel="Accept Quote" onCancel={() => setAccepting(null)}
      onConfirm={async () => {
        const q = accepting; setAccepting(null); setBusy(true);
        await run(() => api(`/api/jobs/${enc(jobId)}/quotes/${enc(q.id)}/accept`, { method: 'POST', body: {} }),
          'Quote accepted', onChanged);
        setBusy(false);
      }} />
  </View>;
}

/* ---------------- Reschedule + cancel detail ---------------- */

export function BookingChangeSection({ job, jobId, uid, onChanged }: any) {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [busy, setBusy] = useState(false);
  const proposal = job?.reschedule_proposal;
  const mine = proposal && proposal.proposed_by === uid;
  const active = ['open', 'matched', 'in_progress'].includes(String(job?.status));
  if (!active) return null;
  return <View style={[s.card, { gap: 12 }]}>
    <Text style={s.h2}>{t('Reschedule booking')}</Text>
    {job?.scheduled_for ? <MetaRow icon="calendar-outline"
      text={`${t('Booked for')} ${fmtDateTime(job.scheduled_for)}`} /> : null}
    {proposal?.status === 'pending' ? <View style={{ gap: 8 }}>
      <Text style={s.sub}>{mine
        ? t('You proposed a new time. The other party must accept it before the booking moves.')
        : t('A new time was proposed for this booking. The original time stands until you accept.')}</Text>
      <MetaRow icon="time-outline" strong text={`${t('Proposed')}: ${fmtDateTime(proposal.proposed_for)}`} />
      {!mine ? <View style={s.row}>
        <View style={{ flex: 1 }}><Btn disabled={busy} title="Accept new time" onPress={async () => {
          setBusy(true);
          await run(() => api(`/api/jobs/${enc(jobId)}/reschedule/respond`, { method: 'POST', body: { accept: true } }),
            'Job rescheduled', onChanged);
          setBusy(false);
        }} /></View>
        <View style={{ flex: 1 }}><Btn ghost disabled={busy} title="Decline" onPress={async () => {
          setBusy(true);
          await run(() => api(`/api/jobs/${enc(jobId)}/reschedule/respond`, { method: 'POST', body: { accept: false } }),
            'Reschedule declined', onChanged);
          setBusy(false);
        }} /></View>
      </View> : null}
    </View> : <View style={{ gap: 10 }}>
      <Text style={s.sub}>{t('Propose a new date and time (Africa/Lagos). The booking only moves when the other party accepts.')}</Text>
      <Field label="New date (YYYY-MM-DD)" value={date} onChangeText={setDate} placeholder="2027-01-05" autoCapitalize="none" />
      <NativeDateButton value={date} onChange={setDate} />
      <Field label="New time (HH:MM)" value={time} onChangeText={setTime} placeholder="10:00" autoCapitalize="none" />
      <NativeTimeButton value={time} onChange={setTime} />
      <Btn disabled={busy || !date} title="Propose new time" onPress={async () => {
        setBusy(true);
        await run(() => api(`/api/jobs/${enc(jobId)}/reschedule`,
          { method: 'POST', body: { scheduled_date: date, scheduled_time: time } }),
          'Reschedule proposed', onChanged);
        setBusy(false);
      }} />
    </View>}
  </View>;
}

/* ---------------- Additional work approval ---------------- */

export function VariationsSection({ job, jobId, uid, onChanged }: any) {
  const st = useApi(jobId ? `/api/jobs/${enc(jobId)}/variations` : null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const isClient = uid && (job?.client_id === uid || job?.clientId === uid);
  const isArtisan = uid && (job?.artisan_id === uid || job?.artisanId === uid);
  const active = ['matched', 'in_progress'].includes(String(job?.status));
  const list = asList(st.data?.data?.variations || st.data);
  if (!active && !list.length) return null;
  const held = escrowHeld(job);
  return <View style={{ gap: 10 }}>
    <Text style={s.h2}>{t('Additional work')}</Text>
    <Text style={s.sub}>{t('Extra work is agreed here first. Nothing is charged unless the client approves, and the accepted quote stays as agreed.')}</Text>
    {held ? <View style={{ backgroundColor: C.goldSoft, borderRadius: 12, padding: 12 }}>
      <Text style={{ color: C.ink }}>{t('Payment for this job is already held in escrow, so additional work needs a separate top-up payment before it can be approved. It cannot be added silently to the held amount.')}</Text>
    </View> : null}
    <Async state={st}>{list.length ? list.map((v: any) =>
      <View key={v.id} style={[s.card, { gap: 8 }]}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>{String(v.title)}</Text>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '900', color: C.tealDeep }}>{naira(v.amount_kobo)}</Text>
        </View>
        <Text style={s.sub}>{String(v.description)}</Text>
        <StatusChip status={v.status} />
        <Text style={s.sub}>{t(String(v.payment_status || '').replace(/_/g, ' '))}</Text>
        {isClient && v.status === 'pending' && held
          ? <><VariationTopup jobId={jobId} variation={v} onChanged={() => { st.reload(); onChanged?.(); }} />
            <Btn ghost disabled={busy} title="Decline" onPress={async () => {
              setBusy(true);
              await run(() => api(`/api/jobs/${enc(jobId)}/variations/${enc(v.id)}/respond`,
                { method: 'POST', body: { accept: false } }), 'Additional work declined', () => { st.reload(); onChanged?.(); });
              setBusy(false);
            }} /></> : null}
        {isClient && v.status === 'pending' && !held ? <View style={s.row}>
          <View style={{ flex: 1 }}><Btn disabled={busy} title="Approve additional work" onPress={async () => {
            setBusy(true);
            await run(() => api(`/api/jobs/${enc(jobId)}/variations/${enc(v.id)}/respond`,
              { method: 'POST', body: { accept: true } }), 'Additional work approved', () => { st.reload(); onChanged?.(); });
            setBusy(false);
          }} /></View>
          <View style={{ flex: 1 }}><Btn ghost disabled={busy} title="Decline" onPress={async () => {
            setBusy(true);
            await run(() => api(`/api/jobs/${enc(jobId)}/variations/${enc(v.id)}/respond`,
              { method: 'POST', body: { accept: false } }), 'Additional work declined', () => { st.reload(); onChanged?.(); });
            setBusy(false);
          }} /></View>
        </View> : null}
      </View>)
      : <Empty icon="construct-outline" title="No additional work proposed" />}</Async>
    <TopupsList jobId={jobId} />
    {isArtisan && active ? <View style={[s.card, { gap: 12 }]}>
      <Text style={s.h2}>{t('Propose additional work')}</Text>
      <Field label="Title" value={title} onChangeText={setTitle} placeholder="Extra sockets" />
      <Field label="What is the extra work?" value={description} onChangeText={setDescription} multiline />
      <Field label="Extra amount (₦)" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="5000" />
      <Btn disabled={busy || !title || !description || !Number(amount)} title="Send for client approval" onPress={async () => {
        setBusy(true);
        const r = await run(() => api(`/api/jobs/${enc(jobId)}/variations`,
          { method: 'POST', body: { title, description, amount: Number(amount) } }),
          'Additional work proposed', () => { st.reload(); onChanged?.(); });
        if (r) { setTitle(''); setDescription(''); setAmount(''); }
        setBusy(false);
      }} />
    </View> : null}
  </View>;
}

/* ---------------- Completion PIN + report incomplete ---------------- */

const INCOMPLETE_LABELS: Record<string, string> = {
  'Work not started': 'not_started',
  'Work partly done': 'partly_done',
  'Poor quality': 'poor_quality',
  'Artisan left': 'artisan_left',
  'Other': 'other',
};

export function CompletionSection({ job, jobId, uid, onChanged }: any) {
  const [pin, setPin] = useState('');
  const [enterPin, setEnterPin] = useState('');
  const [reason, setReason] = useState('Work partly done');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const isClient = uid && (job?.client_id === uid || job?.clientId === uid);
  const isArtisan = uid && (job?.artisan_id === uid || job?.artisanId === uid);
  const active = ['matched', 'in_progress'].includes(String(job?.status));
  if (!active) return null;
  const held = escrowHeld(job);
  return <View style={{ gap: 10 }}>
    <Text style={s.h2}>{t('Completion')}</Text>
    <PayoutPausedNote />
    {job?.incomplete_report ? <View style={[s.card, { borderLeftWidth: 5, borderLeftColor: C.danger, gap: 6 }]}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Reported incomplete')}</Text>
      <Text style={s.sub}>{t(String(job.incomplete_report.reason || '').replace(/_/g, ' '))}
        {job.incomplete_report.detail ? `: ${job.incomplete_report.detail}` : ''}</Text>
      <Text style={s.sub}>{t('Payment stays held in escrow while you agree the next step, or open a dispute.')}</Text>
    </View> : null}
    {isClient ? <View style={[s.card, { gap: 12 }]}>
      <Text style={s.h2}>{t('Completion PIN')}</Text>
      <Text style={s.sub}>{held
        ? t('Create a PIN and give it to the artisan only when you are satisfied the work is complete. Entering it releases the held payment.')
        : t('A completion PIN can be created after payment is held in escrow.')}</Text>
      {pin ? <View style={{ backgroundColor: C.darker, borderRadius: 14, padding: 16, alignItems: 'center', gap: 4 }}>
        <Text style={{ color: C.gold, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', fontSize: 12 }}>{t('YOUR COMPLETION PIN')}</Text>
        <Text selectable style={{ color: '#fff', fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '900', fontSize: 34, letterSpacing: 6 }}>{pin}</Text>
        <Text style={{ color: C.onDarkMuted, textAlign: 'center' }}>{t('Shown once. It expires in 24 hours. Creating a new PIN cancels this one.')}</Text>
      </View> : null}
      <Btn disabled={busy || !held} title={pin ? 'Create a new PIN' : 'Create completion PIN'} onPress={async () => {
        setBusy(true);
        try {
          const r = await api(`/api/jobs/${enc(jobId)}/completion-pin`, { method: 'POST', body: {} });
          setPin(String(r?.data?.pin || ''));
          onChanged?.();
        } catch (e: any) { Alert.alert(t('Could not complete'), e.message); }
        setBusy(false);
      }} />
      <Text style={s.h2}>{t('Work not complete?')}</Text>
      <Chips options={Object.keys(INCOMPLETE_LABELS)} value={reason} onChange={setReason} />
      <Field label="Tell us what is missing (optional)" value={detail} onChangeText={setDetail} multiline />
      <Btn ghost disabled={busy} title="Report incomplete" onPress={async () => {
        setBusy(true);
        await run(() => api(`/api/jobs/${enc(jobId)}/report-incomplete`,
          { method: 'POST', body: { reason: INCOMPLETE_LABELS[reason], detail } }),
          'Reported incomplete', onChanged);
        setBusy(false);
      }} />
    </View> : null}
    {isArtisan ? <View style={[s.card, { gap: 12 }]}>
      <Text style={s.h2}>{t('Confirm with client PIN')}</Text>
      <Text style={s.sub}>{t('Ask the client for the completion PIN only when the work is done. Entering it confirms completion and releases the held payment.')}</Text>
      <Field label="6 digit PIN" value={enterPin}
        onChangeText={(v: string) => setEnterPin(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad" maxLength={6} placeholder="123456" />
      <Btn disabled={busy || enterPin.length !== 6} title="Confirm completion with PIN" onPress={async () => {
        setBusy(true);
        await run(() => api(`/api/jobs/${enc(jobId)}/completion-pin/confirm`,
          { method: 'POST', body: { pin: enterPin } }), 'Completion confirmed', onChanged);
        setBusy(false);
      }} />
      <View style={[s.row, { gap: 8 }]}>
        <Ionicons name="shield-checkmark-outline" size={18} color={C.teal} />
        <Text style={[s.sub, { flex: 1 }]}>{t('Never ask for the PIN before the client is satisfied. Wrong attempts lock the PIN.')}</Text>
      </View>
    </View> : null}
  </View>;
}
