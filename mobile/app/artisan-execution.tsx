import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, asList, naira, pick } from '../src/lib/theme';
import { s, Page, Btn, Field, Chips, Empty, useApi, StatusChip, ConfirmSheet } from '../src/components/ui';
import { Hero, Section, Gate, KV, listOf, objOf, RecordCard, ToggleRow, useAction, confirm, fmtDate } from '../src/components/all-pages-artisan';
import { api, enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';

// Artisan job execution end to end: request confirmations with
// accept or reject reason, quotation terms, preview, send and sent
// state, my quotations and detail, accepted bookings, preparation,
// start, in-progress, submit work, awaiting confirmation and cancel
// with reason. Quotes stay sealed through the existing quote
// endpoints; the full job and quote screens stay one tap away.
const TABS = ['Requests', 'Quote', 'My quotations', 'Booking', 'Progress'];

export default function ArtisanExecution() {
  const router = useRouter();
  const params = useLocalSearchParams<any>();
  const [tab, setTab] = useState(TABS.includes(String(params.tab)) ? String(params.tab) : 'Requests');
  const [jobId, setJobId] = useState(params.jobId ? String(params.jobId) : '');
  const { busy, run } = useAction();

  const inbox = useApi('/api/quotes/inbox');
  const invitations = listOf(inbox.data, ['invitations', 'items']);
  const job = useApi(jobId ? `/api/jobs/${enc(jobId)}` : null);
  const j = objOf(job.data, ['job']);
  const status = String(j.status || '').toLowerCase();

  const [rejectFor, setRejectFor] = useState<any>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [acceptedLocal, setAcceptedLocal] = useState<Record<string, boolean>>({});
  const [quote, setQuote] = useState({ price: '', message: '', terms: '', duration: '', earliest: '' });
  const [quoteStep, setQuoteStep] = useState<'terms' | 'preview' | 'sent'>('terms');
  const [confirmSend, setConfirmSend] = useState(false);
  const [openQuote, setOpenQuote] = useState<any>(null);
  const [prep, setPrep] = useState({ tools: false, materials: false, address: false, time: false, chat: false });
  const [submitNote, setSubmitNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  const myQuotes = invitations.filter((inv: any) => inv.my_quote);
  const accepted = invitations.filter((inv: any) =>
    String(inv.my_quote?.status || '').toLowerCase() === 'accepted'
    || String(inv.status || '').toLowerCase() === 'accepted');

  // Accepting here confirms you will quote and opens the quotation
  // form. The server records your sealed quote when you send it.
  const acceptRequest = (inv: any) => {
    setAcceptedLocal({ ...acceptedLocal, [inv.id]: true });
    setJobId(String(inv.job?.id || inv.job_id || ''));
    setTab('Quote');
  };

  const rejectRequest = (inv: any) => run('reject' + inv.id,
    () => api(`/api/all-pages/artisan/requests/${enc(inv.id)}/reject`,
      { method: 'POST', body: { reason: rejectReason.trim() } }),
    'Request declined. The client can invite another artisan.',
    () => { setRejectFor(null); setRejectReason(''); inbox.reload(); });

  const sendQuote = (mine: boolean) => run('sendquote', () => api(
    `/api/jobs/${enc(jobId)}/quotes${mine ? '/mine' : ''}`,
    { method: mine ? 'PATCH' : 'POST', body: {
      price: Number(quote.price),
      message: [quote.message.trim(), quote.terms.trim() ? `${t('Terms')}: ${quote.terms.trim()}` : '']
        .filter(Boolean).join('\n'),
      estimated_duration_minutes: quote.duration ? Number(quote.duration) : undefined,
      earliest_availability: quote.earliest ? new Date(quote.earliest).toISOString() : undefined,
    } }),
    'Your quote is sealed. Only the client can compare quotes.',
    () => { setQuoteStep('sent'); inbox.reload(); });

  const jobCard = jobId ? <Gate state={job}>
    <View style={[s.card, { gap: 4 }]}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={[s.h2, { flex: 1 }]}>{String(pick(j, ['title', 'trade'], t('Job')))}</Text>
      </View>
      {j.description ? <Text style={s.sub}>{String(j.description)}</Text> : null}
      {j.budget ? <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>
        {t('Target budget')}: {naira(Math.round(Number(j.budget) * 100))}</Text> : null}
      {j.scheduled_for ? <Text style={s.sub}>{t('Scheduled')}: {fmtDate(j.scheduled_for)}</Text> : null}
      {j.status ? <StatusChip status={j.status} /> : null}
      {j.escrow_status ? <StatusChip status={j.escrow_status}
        label={`${t('Escrow')}: ${String(j.escrow_status).replace(/_/g, ' ')}`} /> : null}
    </View>
  </Gate> : null;

  const pickJob = <View style={{ gap: 10 }}>
    <Field label="Job ID" value={jobId} onChangeText={setJobId} autoCapitalize="none"
      placeholder="Paste a job ID, or pick a request first" />
    <Btn ghost title="Open quote inbox" onPress={() => router.push('/quote-inbox' as any)} />
  </View>;

  return <Page state={inbox}>
    <Stack.Screen options={{ title: t('Job execution') }} />
    <Hero eyebrow="Artisan" title="Job steps"
      sub="Confirm requests, send sealed quotations, prepare, start, and submit finished work for the client to confirm." />
    <Chips options={TABS} value={tab} onChange={setTab} />

    {tab === 'Requests' ? <Section title="Quote requests"
      sub="Accept to quote, or decline with a reason so the client can invite someone else. Quotes are sealed.">
      <Gate state={inbox}>
        {invitations.length ? invitations.map((inv: any) => {
          const jb = inv.job || {};
          const mine = inv.my_quote?.status === 'active' ? inv.my_quote : null;
          return <View key={inv.id || inv.job_id} style={[s.card, { gap: 8 }]}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.h2, { flex: 1 }]}>{String(pick(jb, ['title', 'trade'], t('Job')))}</Text>
            </View>
            {jb.description ? <Text style={s.sub}>{String(jb.description)}</Text> : null}
            {jb.budget ? <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>
              {t('Target budget')}: {naira(Math.round(Number(jb.budget) * 100))}</Text> : null}
            <StatusChip status={inv.quote_status || inv.status} />
            {mine ? <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.tealDark }}>
              {t('Your quote')}: {naira(mine.price_kobo ?? Number(mine.price || 0) * 100)}</Text> : null}
            {acceptedLocal[inv.id] ? <Text style={{ color: C.green, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>
              {t('Accepted. Send your sealed quote in the Quote tab.')}</Text> : null}
            <View style={[s.row, { gap: 10 }]}>
              <View style={{ flex: 1 }}><Btn title={mine ? 'Edit quote' : 'Accept and quote'}
                onPress={() => mine || acceptedLocal[inv.id]
                  ? (setJobId(String(jb.id || inv.job_id || '')), setTab('Quote'))
                  : acceptRequest(inv)} /></View>
              <View style={{ flex: 1 }}><Btn ghost title="Decline"
                onPress={() => setRejectFor(inv)} /></View>
            </View>
            <Btn ghost title="Open full quote screen"
              onPress={() => router.push('/quote-inbox' as any)} />
          </View>;
        }) : <Empty icon="document-text-outline" title="No quote requests yet"
          sub="When a client invites you to quote, the job appears here." />}
      </Gate>
      {rejectFor ? <View style={[s.card, { gap: 10, borderColor: C.gold }]}>
        <Text style={s.h2}>{t('Decline this request')}</Text>
        <Field label="Reason for declining" value={rejectReason} onChangeText={setRejectReason}
          multiline placeholder="For example: fully booked this week, or outside my area" />
        <Btn title="Send decline" disabled={!rejectReason.trim() || busy === 'reject' + rejectFor.id}
          onPress={() => rejectRequest(rejectFor)} />
        <Btn ghost title="Keep request" onPress={() => setRejectFor(null)} />
      </View> : null}
    </Section> : null}

    {tab === 'Quote' ? <Section title="Quotation"
      sub="Set your price and terms, preview exactly what the client sees, then send.">
      {pickJob}{jobCard}
      {quoteStep === 'terms' ? <>
        <Field label="Your price (NGN)" value={quote.price} keyboardType="numeric"
          onChangeText={(v: string) => setQuote({ ...quote, price: v })} placeholder="0" />
        <Field label="How you will do the work" value={quote.message} multiline
          onChangeText={(v: string) => setQuote({ ...quote, message: v })}
          placeholder="Method, tools included, parts you supply" />
        <Field label="Quotation terms" value={quote.terms} multiline
          onChangeText={(v: string) => setQuote({ ...quote, terms: v })}
          placeholder="Validity, exclusions, warranty, payment on completion" />
        <Field label="Estimated duration (minutes, optional)" value={quote.duration}
          keyboardType="numeric" onChangeText={(v: string) => setQuote({ ...quote, duration: v })} />
        <Field label="Earliest availability (optional, YYYY-MM-DDTHH:MM)" value={quote.earliest}
          autoCapitalize="none" onChangeText={(v: string) => setQuote({ ...quote, earliest: v })}
          placeholder="2027-01-05T09:00" />
        <Text style={s.sub}>{t('Keep phone numbers and links out of your message. Artisans pay 10% commission on earnings (7% with Artiva Pro).')}</Text>
        <Btn title="Preview quotation" disabled={!jobId || !(Number(quote.price) > 0) || !quote.message.trim()}
          onPress={() => setQuoteStep('preview')} />
        <Btn ghost title="Draft with AI assistant"
          onPress={() => router.push({ pathname: '/ai-assistant',
            params: { mode: 'artisan', jobId } } as any)} />
      </> : null}
      {quoteStep === 'preview' ? <>
        <View style={[s.card, { borderTopWidth: 6, borderTopColor: C.gold, gap: 6 }]}>
          <Text style={{ color: C.amber, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Quotation preview')}</Text>
          <Text style={{ fontSize: 30, fontFamily: 'Outfit-ExtraBold', fontWeight: '800', color: C.ink }}>
            {naira(Math.round(Number(quote.price || 0) * 100))}</Text>
          <Text style={s.sub}>{quote.message}</Text>
          {quote.terms ? <Text style={s.sub}>{t('Terms')}: {quote.terms}</Text> : null}
          {quote.duration ? <Text style={s.sub}>{t('Estimated duration')}: {quote.duration} {t('minutes')}</Text> : null}
          {quote.earliest ? <Text style={s.sub}>{t('Earliest availability')}: {quote.earliest}</Text> : null}
          <Text style={s.sub}>{t('Sealed quote. Only the client can compare quotes.')}</Text>
        </View>
        <Btn title="Send sealed quote" disabled={busy === 'sendquote'}
          onPress={() => setConfirmSend(true)} />
        <Btn ghost title="Edit quotation" onPress={() => setQuoteStep('terms')} />
        <ConfirmSheet visible={confirmSend} title="Send this sealed quote?"
          body="The client can accept it or ask for a revision. You can edit or withdraw it while the quote round is open."
          confirmLabel="Send quote" onCancel={() => setConfirmSend(false)}
          onConfirm={() => { setConfirmSend(false);
            const mine = invitations.some((inv: any) =>
              String(inv.job?.id || inv.job_id) === jobId && inv.my_quote?.status === 'active');
            sendQuote(mine); }} />
      </> : null}
      {quoteStep === 'sent' ? <View style={{ gap: 12 }}>
        <Empty icon="checkmark-circle-outline" title="Quote sent"
          sub="It is sealed. You will be notified if the client accepts or asks for a revision." />
        <Btn title="See my quotations" onPress={() => setTab('My quotations')} />
        <Btn ghost title="Open job" onPress={() => router.push({ pathname: '/job', params: { id: jobId } } as any)} />
      </View> : null}
    </Section> : null}

    {tab === 'My quotations' ? <Section title="My quotations"
      sub="Only your own quotes. Accepted quotes become bookings.">
      <Gate state={inbox}>
        {accepted.length ? <>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.green }}>{t('Accepted')}</Text>
          {accepted.map((inv: any) => <RecordCard key={inv.id} item={inv.job || inv}
            titleKeys={['title', 'trade']}
            right={<StatusChip status="accepted" label={t('Accepted')} />}
            onPress={() => { setJobId(String(inv.job?.id || inv.job_id || '')); setTab('Booking'); }} />)}
        </> : null}
        {myQuotes.length ? myQuotes.map((inv: any) => {
          const q = inv.my_quote;
          return <View key={inv.id} style={{ gap: 8 }}>
            <RecordCard item={inv.job || inv} titleKeys={['title', 'trade']}
              right={<Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>
                {naira(q.price_kobo ?? Number(q.price || 0) * 100)}</Text>}
              onPress={() => setOpenQuote(openQuote?.id === inv.id ? null : inv)} />
            {openQuote?.id === inv.id ? <View style={[s.card, { gap: 8 }]}>
              <Text style={s.h2}>{t('Quotation detail')}</Text>
              <KV rows={[
                ['Your price', naira(q.price_kobo ?? Number(q.price || 0) * 100)],
                ['Status', q.status ? String(q.status).replace(/_/g, ' ') : null],
                ['Message', q.message || null],
                ['Duration', q.estimated_duration_minutes ? `${q.estimated_duration_minutes} ${t('minutes')}` : null],
                ['Earliest availability', q.earliest_availability ? fmtDate(q.earliest_availability) : null],
                ['Revisions', q.revision_count ?? null],
              ]} />
              {(q.revision_requests || []).map((r: any, i: number) =>
                <Text key={i} style={[s.sub, { borderLeftWidth: 3, borderLeftColor: C.gold, paddingLeft: 8 }]}>
                  {t('Client asked for a revision')}: {String(r.note)}</Text>)}
              <Btn ghost title="Edit this quote" onPress={() => {
                setJobId(String(inv.job?.id || inv.job_id || ''));
                setQuote({ price: q.price ? String(q.price) : '', message: q.message || '',
                  terms: '', duration: q.estimated_duration_minutes ? String(q.estimated_duration_minutes) : '',
                  earliest: '' });
                setQuoteStep('terms'); setTab('Quote'); }} />
              <Btn ghost title="Withdraw quote" disabled={busy === 'withdraw'}
                onPress={() => confirm('Withdraw your quote?',
                  'You can send a new quote while the round is still open.',
                  () => run('withdraw', () => api(
                    `/api/jobs/${enc(inv.job?.id || inv.job_id)}/quotes/mine`, { method: 'DELETE' }),
                    'Quote withdrawn.', () => inbox.reload()))} />
              <Btn ghost title="Open job" onPress={() => router.push(
                { pathname: '/job', params: { id: inv.job?.id || inv.job_id } } as any)} />
            </View> : null}
          </View>;
        }) : <Empty icon="document-text-outline" title="No quotations sent yet"
          sub="Quotes you send will appear here with their status." />}
      </Gate>
    </Section> : null}

    {tab === 'Booking' ? <Section title="Booking detail and preparation">
      {pickJob}{jobCard}
      {jobId ? <>
        <KV rows={[
          ['Scheduled', j.scheduled_for ? fmtDate(j.scheduled_for) : null],
          ['Location', j.location && typeof j.location === 'object'
            ? [j.location.address, j.location.area, j.location.city].filter(Boolean).join(', ')
            : (j.location || null)],
          ['Status', j.status ? String(j.status).replace(/_/g, ' ') : null],
          ['Escrow', j.escrow_status ? String(j.escrow_status).replace(/_/g, ' ') : null],
        ]} />
        <Text style={s.h2}>{t('Preparation checklist')}</Text>
        <View style={[s.card, { gap: 14 }]}>
          <ToggleRow label="Tools packed" value={prep.tools}
            onChange={(v: boolean) => setPrep({ ...prep, tools: v })} />
          <ToggleRow label="Materials ready" value={prep.materials}
            onChange={(v: boolean) => setPrep({ ...prep, materials: v })} />
          <ToggleRow label="Address confirmed" value={prep.address}
            onChange={(v: boolean) => setPrep({ ...prep, address: v })} />
          <ToggleRow label="Time confirmed with client" value={prep.time}
            onChange={(v: boolean) => setPrep({ ...prep, time: v })} />
          <ToggleRow label="Client messaged" value={prep.chat}
            onChange={(v: boolean) => setPrep({ ...prep, chat: v })} />
        </View>
        <Text style={s.sub}>{t('This checklist is on your phone only. It does not change the booking.')}</Text>
        <Btn ghost title="Chat with client"
          onPress={() => router.push({ pathname: '/chat', params: { jobId } } as any)} />
        <Btn title="Go to progress" onPress={() => setTab('Progress')} />
      </> : <Empty icon="briefcase-outline" title="Pick an accepted booking"
        sub="Accepted quotations open here with preparation steps." />}
    </Section> : null}

    {tab === 'Progress' ? <Section title="Start, work, submit">
      {pickJob}{jobCard}
      {jobId ? <>
        <View style={[s.card, { gap: 10 }]}>
          {[
            ['Booked', ['matched', 'accepted', 'in_progress', 'completed'].includes(status)],
            ['On the way or arrived', ['en_route', 'arrived', 'in_progress', 'completed'].includes(status)],
            ['Work in progress', ['in_progress', 'completed'].includes(status)],
            ['Awaiting client confirmation', status === 'awaiting_confirmation' || submitted],
            ['Completed', status === 'completed'],
          ].map(([label, done]: any) => <View key={label} style={[s.row, { gap: 8 }]}>
            <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={20}
              color={done ? C.green : C.muted} />
            <Text style={{ fontWeight: done ? '800' : '600', color: C.ink }}>{t(label)}</Text>
          </View>)}
        </View>
        <Btn title="Start trip to client" disabled={busy === 'start'}
          onPress={() => confirm('Start this job?', 'The client will be told you are on the way.',
            () => run('start', () => api(`/api/jobs/${enc(jobId)}/tracking/start`,
              { method: 'POST', body: {} }),
              'The client has been told you are on the way.', () => job.reload()))} />
        <Btn ghost title="Mark arrived" disabled={busy === 'arrive'}
          onPress={() => run('arrive', () => api(`/api/jobs/${enc(jobId)}/tracking/arrive`,
            { method: 'POST', body: {} }), 'Arrival recorded.', () => job.reload())} />
        <Text style={s.sub}>{t('Arrival code, live tracking, progress photos and completion PIN live in the full job screen.')}</Text>
        <Btn ghost title="Open full job screen"
          onPress={() => router.push({ pathname: '/job', params: { id: jobId } } as any)} />

        <Text style={s.h2}>{t('Submit finished work')}</Text>
        <Field label="Completion note" value={submitNote} onChangeText={setSubmitNote} multiline
          placeholder="What was done, parts used, anything the client should check" />
        <Btn title="Submit for client confirmation" disabled={busy === 'submit' || submitted}
          onPress={() => confirm('Submit finished work?',
            'The client checks the work and confirms completion. Held payment is released only after they confirm, and bank payouts are currently paused.',
            () => run('submit', () => api(`/api/all-pages/artisan/jobs/${enc(jobId)}/submit`,
              { method: 'POST', body: { note: submitNote.trim() || undefined } }),
              'Submitted. Awaiting client confirmation.',
              () => { setSubmitted(true); job.reload(); }))} />
        {submitted || status === 'awaiting_confirmation'
          ? <View style={[s.card, { backgroundColor: C.goldSoft, borderColor: C.gold }]}>
              <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Awaiting client confirmation')}</Text>
              <Text style={{ color: C.ink }}>{t('The client confirms completion in their app. If they report a problem, respond in chat and keep evidence photos in the job screen.')}</Text>
            </View> : null}

        <Text style={s.h2}>{t('Cancel this job')}</Text>
        <Field label="Reason for cancelling" value={cancelReason} onChangeText={setCancelReason}
          multiline placeholder="For example: emergency, cannot attend today" />
        <Btn ghost title="Cancel job" disabled={!cancelReason.trim() || busy === 'cancel'}
          onPress={() => setConfirmCancel(true)} />
        <ConfirmSheet visible={confirmCancel} title="Cancel this job?"
          body="The client will be told with your reason. If payment is already held in escrow, the server may refuse and direct you to support so the held money is handled safely."
          confirmLabel="Cancel job" destructive onCancel={() => setConfirmCancel(false)}
          onConfirm={() => { setConfirmCancel(false);
            run('cancel', () => api(`/api/jobs/${enc(jobId)}/cancel`,
              { method: 'POST', body: { reason: cancelReason.trim() } }),
              'Job cancelled.', () => job.reload()); }} />
      </> : <Empty icon="construct-outline" title="Pick a booking first"
        sub="Progress controls open for an accepted job." />}
    </Section> : null}
  </Page>;
}
