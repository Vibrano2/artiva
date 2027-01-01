import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, TRADES, naira, pick } from '../src/lib/theme';
import { s, Page, Btn, Field, Chips, Empty, useApi, StatusChip, ConfirmSheet } from '../src/components/ui';
import { Hero, Section, Gate, NotYet, KV, listOf, objOf, RecordCard, useAction } from '../src/components/all-pages-artisan';
import { api, enc } from '../src/lib/api';
import { parseLineItemsText } from '../src/lib/rules';
import { t } from '../src/lib/i18n';

// AI assistant for customers and artisans, on the all-pages AI
// endpoints. Fail-closed: with no AI provider configured the server
// answers 503 and this screen says so, disables generation, and
// keeps manual drafting. Every draft goes through review, approve
// or edit; the assistant never posts a job or sends a quote itself,
// and quotation prices come only from the artisan own line items.
// Matching explanations are deterministic, computed from real
// records, and labelled as not AI.
export default function AiAssistant() {
  const router = useRouter();
  const params = useLocalSearchParams<any>();
  const [mode, setMode] = useState(params.mode === 'artisan' ? 'Artisan' : 'Customer');
  const [providerOff, setProviderOff] = useState(false);
  const { busy, run } = useAction();

  // A 503 means no provider is configured: fail closed with the
  // not-configured card instead of a generic error alert.
  const aiCall = (key: string, fn: () => Promise<any>) =>
    run(key, fn, undefined, undefined, (e: any) => {
      if (Number(e?.status) === 503 || e?.code === 'AI_NOT_CONFIGURED') {
        setProviderOff(true); return true;
      }
      return false;
    });

  // Customer request draft.
  const [need, setNeed] = useState('');
  const [suggestion, setSuggestion] = useState<any>(null);
  const [guidance, setGuidance] = useState<any>(null);
  const [draft, setDraft] = useState({ title: '', category: '', description: '', budget: '', area: '', city: '' });
  const [step, setStep] = useState<'describe' | 'review'>('describe');
  const [confirmPost, setConfirmPost] = useState(false);

  // Artisan quotation draft.
  const jobId = params.jobId ? String(params.jobId) : '';
  const job = useApi(jobId ? `/api/jobs/${enc(jobId)}` : null);
  const j = objOf(job.data, ['job']);
  const [quote, setQuote] = useState({ price: '', message: '', terms: '', duration: '', items: '' });
  const [quoteStep, setQuoteStep] = useState<'draft' | 'preview' | 'sent'>('draft');
  const [confirmSend, setConfirmSend] = useState(false);

  // Deterministic matching explanation for a job.
  const matching = useApi(jobId ? `/api/all-pages/matching/explanation/${enc(jobId)}` : null);
  const match = objOf(matching.data, []);
  const candidates = Array.isArray(match.top_candidates) ? match.top_candidates : [];

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<any>(null);

  const suggest = async () => {
    {
      const r = await aiCall('suggest', () => api('/api/all-pages/ai/assistant',
        { method: 'POST', body: { message: need.trim(), city: draft.city || undefined } }));
      if (!r) return;
      const d = objOf(r, ['answer_draft', 'draft']);
      setSuggestion(d);
      setGuidance(r.data?.price_guidance || null);
      setDraft({ ...draft, title: String(d.title || ''), category: String(d.trade || ''),
        description: String(d.description || need.trim()) });
      setStep('review');
    }
  };

  const draftQuote = async () => {
    const parsed = parseLineItemsText(quote.items);
    {
      const r = await aiCall('draftquote', () => api('/api/all-pages/ai/quotation-draft', {
        method: 'POST',
        body: { job_id: jobId, notes: quote.message,
          line_items: parsed.items.length ? parsed.items : undefined },
      }));
      if (!r) return;
      const d = objOf(r, ['draft']);
      setQuote({ ...quote,
        message: String(d.description || quote.message),
        price: d.total != null ? String(d.total) : quote.price });
      setGuidance(r.data?.price_guidance || null);
      Alert.alert(t('Draft ready'),
        t('Review every line and price. Nothing has been sent to the client.'));
    }
  };

  const sendQuote = () => {
    if (!jobId) return;
    run('sendquote', () => api(`/api/jobs/${enc(jobId)}/quotes`, {
      method: 'POST',
      body: { price: Number(quote.price),
        message: [quote.message.trim(), quote.terms.trim() ? `${t('Terms')}: ${quote.terms.trim()}` : '']
          .filter(Boolean).join('\n'),
        estimated_duration_minutes: quote.duration ? Number(quote.duration) : undefined },
    }), 'Your quote is sealed. Only the client can compare quotes.', () => setQuoteStep('sent'));
  };

  const ask = async () => {
    {
      const r = await aiCall('ask', () => api('/api/all-pages/ai/assistant',
        { method: 'POST', body: { message: question.trim() } }));
      if (r) setAnswer(objOf(r, ['answer_draft', 'draft']));
    }
  };

  const guidanceCard = guidance ? <View style={[s.card, { backgroundColor: C.tealSoft, borderColor: C.teal }]}>
    <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{t('Price guidance from real completed jobs')}</Text>
    {guidance.note ? <Text style={s.sub}>{String(guidance.note)}</Text> : null}
    <KV rows={[
      ['Trade', guidance.trade || null],
      ['Typical price', guidance.median_naira != null ? naira(Math.round(guidance.median_naira * 100))
        : guidance.median_kobo != null ? naira(guidance.median_kobo) : null],
      ['Jobs sampled', guidance.sample_size ?? guidance.samples ?? null],
    ]} />
    <Text style={s.sub}>{t('Guidance only. The artisan confirms the real price in a sealed quote.')}</Text>
  </View> : null;

  return <Page>
    <Stack.Screen options={{ title: t('AI assistant') }} />
    <Hero eyebrow="AI assistant" title="AI assistant"
      sub="Suggestions and drafts only. You review, edit and approve everything before it is sent. The assistant never sets your price or posts for you." />
    <Chips options={['Customer', 'Artisan']} value={mode} onChange={setMode} />
    {providerOff ? <NotYet title="AI provider not configured"
      sub="No AI provider is configured on this server yet, so generation is off. You can still write and review your own draft below, or post a job and quote the normal way. Nothing was sent to any AI service." /> : null}

    {mode === 'Customer' ? <>
      {step === 'describe' ? <Section title="Describe what you need"
        sub="Plain words are fine, at least a short sentence. The assistant suggests a trade category, then you review the request before anything is posted.">
        <Field label="What needs doing?" value={need} onChangeText={setNeed} multiline
          placeholder="For example: my generator starts then stops after a few minutes" />
        <Field label="City (optional)" value={draft.city}
          onChangeText={(v: string) => setDraft({ ...draft, city: v })} placeholder="For example: Abuja" />
        <Btn title="Suggest a category" disabled={providerOff || need.trim().length < 10 || busy === 'suggest'}
          onPress={suggest} />
        <Btn ghost title="Write the request myself" onPress={() => {
          setDraft({ ...draft, description: need.trim() }); setStep('review');
        }} />
      </Section> : null}

      {step === 'review' ? <Section title="Review your request"
        sub="Edit anything. Approving takes you to the post form with this draft; nothing is posted until you submit there.">
        {suggestion ? <View style={[s.card, { borderColor: C.gold, backgroundColor: C.goldSoft }]}>
          <View style={[s.row, { gap: 8 }]}>
            <Ionicons name="sparkles-outline" size={20} color={C.amber} />
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>
              {suggestion.trade ? `${t('Suggested category')}: ${suggestion.trade}` : t('No category suggested confidently')}
            </Text>
          </View>
          {(Array.isArray(suggestion.alternatives) ? suggestion.alternatives : []).map((a: any, i: number) =>
            <Text key={i} style={s.sub}>- {t('Also possible')}: {String(a.trade || a)}</Text>)}
          {(Array.isArray(suggestion.clarifying_questions) ? suggestion.clarifying_questions : [])
            .map((q: any, i: number) => <Text key={i} style={s.sub}>- {String(q)}</Text>)}
          <Text style={s.sub}>{t('A suggestion is not a diagnosis. The artisan confirms the real fault and price on site.')}</Text>
        </View> : null}
        {guidanceCard}
        <Field label="Job title" value={draft.title}
          onChangeText={(v: string) => setDraft({ ...draft, title: v })} placeholder="Short title" />
        <Text style={s.label}>{t('Trade category')}</Text>
        <Chips options={TRADES} value={draft.category}
          onChange={(v: string) => setDraft({ ...draft, category: v })} />
        <Field label="Description" value={draft.description} multiline
          onChangeText={(v: string) => setDraft({ ...draft, description: v })} />
        <Field label="Budget (NGN, optional)" value={draft.budget} keyboardType="numeric"
          onChangeText={(v: string) => setDraft({ ...draft, budget: v })} placeholder="0" />
        <Field label="Area" value={draft.area}
          onChangeText={(v: string) => setDraft({ ...draft, area: v })} placeholder="For example: Life Camp" />
        <Btn title="Approve draft and continue to post"
          disabled={!draft.category || !draft.description.trim()}
          onPress={() => setConfirmPost(true)} />
        <Btn ghost title="Edit description" onPress={() => setStep('describe')} />
        <ConfirmSheet visible={confirmPost} title="Continue with this draft?"
          body="You finish and submit the job in the post form. No payment is taken now, and artisans reply with sealed quotes."
          confirmLabel="Continue to post" onCancel={() => setConfirmPost(false)}
          onConfirm={() => { setConfirmPost(false); router.push('/post' as any); }} />
      </Section> : null}
    </> : <>
      <Section title="Quotation draft"
        sub="Draft wording with help, price it from your own line items, preview, then send a sealed quote. The client never sees another artisan price.">
        {jobId ? <Gate state={job}>
          <View style={s.card}>
            <Text style={s.h2}>{String(pick(j, ['title', 'trade'], t('Job')))}</Text>
            {j.description ? <Text style={s.sub}>{String(j.description)}</Text> : null}
            {j.budget ? <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>
              {t('Target budget')}: {naira(Math.round(Number(j.budget) * 100))}</Text> : null}
            {j.status ? <StatusChip status={j.status} /> : null}
          </View>
        </Gate> : <View style={{ gap: 10 }}>
          <Empty icon="document-text-outline" title="Open a quote request first"
            sub="Pick a job from your quote inbox, then draft the quotation here." />
          <Btn title="Open quote inbox" onPress={() => router.push('/quote-inbox' as any)} />
        </View>}
        {quoteStep === 'draft' ? <>
          <Field label="Notes for the draft (optional)" value={quote.message} multiline
            onChangeText={(v: string) => setQuote({ ...quote, message: v })}
            placeholder="Tools included, parts you will supply, anything excluded" />
          <Field label="Your line items (one per line: name | quantity | unit price NGN)" value={quote.items}
            multiline onChangeText={(v: string) => setQuote({ ...quote, items: v })}
            placeholder={'Labour | 1 | 7000\nPipe | 2 | 1500'} />
          <Btn ghost title="Draft wording with AI" disabled={providerOff || !jobId || busy === 'draftquote'}
            onPress={draftQuote} />
          {guidanceCard}
          <Field label="Your price (NGN)" value={quote.price} keyboardType="numeric"
            onChangeText={(v: string) => setQuote({ ...quote, price: v })} placeholder="0" />
          <Field label="Terms (validity, exclusions, warranty)" value={quote.terms} multiline
            onChangeText={(v: string) => setQuote({ ...quote, terms: v })}
            placeholder="For example: price valid for 7 days, parts not included" />
          <Field label="Estimated duration (minutes, optional)" value={quote.duration}
            keyboardType="numeric" onChangeText={(v: string) => setQuote({ ...quote, duration: v })} />
          <Text style={s.sub}>{t('Keep phone numbers and links out of your message. Artisans pay 10% commission on earnings (7% with Artiva Pro).')}</Text>
          <Btn title="Preview quotation" disabled={!jobId || !(Number(quote.price) > 0)}
            onPress={() => setQuoteStep('preview')} />
        </> : null}
        {quoteStep === 'preview' ? <>
          <View style={[s.card, { borderTopWidth: 6, borderTopColor: C.gold, gap: 6 }]}>
            <Text style={{ color: C.amber, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Quotation preview')}</Text>
            <Text style={{ fontSize: 30, fontFamily: 'Outfit-ExtraBold', fontWeight: '800', color: C.ink }}>
              {naira(Math.round(Number(quote.price || 0) * 100))}</Text>
            {quote.message ? <Text style={s.sub}>{quote.message}</Text> : null}
            {quote.items ? <Text style={s.sub}>{quote.items}</Text> : null}
            {quote.terms ? <Text style={s.sub}>{t('Terms')}: {quote.terms}</Text> : null}
            {quote.duration ? <Text style={s.sub}>{t('Estimated duration')}: {quote.duration} {t('minutes')}</Text> : null}
            <Text style={s.sub}>{t('Sealed quote. Only the client can compare quotes.')}</Text>
          </View>
          <Btn title="Approve and send quote" disabled={busy === 'sendquote'}
            onPress={() => setConfirmSend(true)} />
          <Btn ghost title="Edit quotation" onPress={() => setQuoteStep('draft')} />
          <ConfirmSheet visible={confirmSend} title="Send this sealed quote?"
            body="The client can accept it or ask for a revision. You can edit or withdraw it while the quote round is open."
            confirmLabel="Send quote" onCancel={() => setConfirmSend(false)}
            onConfirm={() => { setConfirmSend(false); sendQuote(); }} />
        </> : null}
        {quoteStep === 'sent' ? <View style={{ gap: 12 }}>
          <Empty icon="checkmark-circle-outline" title="Quote sent"
            sub="It is sealed. Track it in your quote inbox." />
          <Btn title="Open quote inbox" onPress={() => router.push('/quote-inbox' as any)} />
          <Btn ghost title="Open job" onPress={() => router.push({ pathname: '/job', params: { id: jobId } } as any)} />
        </View> : null}
      </Section>
    </>}

    <Section title="Why these matches?"
      sub="Computed from real profile and job records, not generated by AI. Eligibility is checked before ranking, and only verified artisans are shown as verified.">
      {Array.isArray(match.ranking_factors) ? <View style={s.card}>
        {match.ranking_factors.map((f: any, i: number) =>
          <Text key={i} style={s.sub}>- {String(f)}</Text>)}
      </View> : null}
      {jobId ? <Gate state={matching}>
        {match.eligible_candidate_count != null
          ? <Text style={s.sub}>{t('Eligible candidates')}: {match.eligible_candidate_count}</Text> : null}
        {candidates.length ? candidates.map((c: any, i: number) => <View key={c.artisan?.id || i} style={{ gap: 6 }}>
          <RecordCard item={c.artisan || {}}
            titleKeys={['name', 'displayName', 'trade']}
            subKeys={['trade', 'area', 'city']}
            right={c.score != null ? <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>
              {Math.round(Number(c.score) * 100)}%</Text> : undefined}
            onPress={c.artisan?.id
              ? () => router.push({ pathname: '/artisan', params: { id: c.artisan.id } } as any)
              : undefined} />
          {(Array.isArray(c.factors) ? c.factors : []).map((f: any, k: number) =>
            <Text key={k} style={[s.sub, { paddingLeft: 8 }]}>- {String(f.detail || f.label || '')}</Text>)}
        </View>) : <Empty icon="people-outline" title="No eligible candidates yet"
          sub="Verified, available, trade-matched artisans will be explained here." />}
        {match.note ? <Text style={s.sub}>{String(match.note)}</Text> : null}
      </Gate> : <Text style={s.sub}>{t('Open this screen from a job to see its candidate ranking and the reasons behind it.')}</Text>}
    </Section>

    <Section title="Ask a question"
      sub="General guidance only. For prices, safety and emergencies, talk to a verified artisan or local emergency services.">
      <Field label="Your question" value={question} onChangeText={setQuestion} multiline
        placeholder={mode === 'Customer'
          ? 'For example: what should I check before an electrician visit?'
          : 'For example: how do I write a clear quotation?'} />
      <Btn title="Ask" disabled={providerOff || question.trim().length < 10 || busy === 'ask'} onPress={ask} />
      {answer ? <View style={s.card}>
        {answer.title ? <Text style={s.h2}>{String(answer.title)}</Text> : null}
        <Text style={{ color: C.ink, lineHeight: 21 }}>{String(answer.description || '')}</Text>
        {(Array.isArray(answer.clarifying_questions) ? answer.clarifying_questions : [])
          .map((q: any, i: number) => <Text key={i} style={s.sub}>- {String(q)}</Text>)}
      </View> : null}
      <Btn ghost title="Browse help articles" onPress={() => router.push('/help' as any)} />
    </Section>
  </Page>;
}
