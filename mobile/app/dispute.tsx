import React, { useState } from 'react';
import { View, Text, Alert, Image } from 'react-native';
import { useLocalSearchParams, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, asList } from '../src/lib/theme';
import { s, Page, Async, Empty, Btn, Field, Chips, useApi, StatusChip } from '../src/components/ui';
import { api, apiUpload, enc, resolvePhotoUrl } from '../src/lib/api';
import * as ImagePicker from 'expo-image-picker';
import { t } from '../src/lib/i18n';
import { fmtDateTime } from '../src/lib/cards';

// Dispute detail: status, timeline from the server audit trail,
// responses from both sides, evidence photos, resolution outcome and
// the respond/withdraw actions. Money stays frozen while open; the
// decision and amounts shown are the server record, never local math.
export default function Dispute() {
  const params = useLocalSearchParams<any>(); const [jobInput,setJobInput]=useState(''); const jobId = params.jobId || jobInput.trim() || undefined;
  const [reason, setReason] = useState('Incomplete work');
  const [detail, setDetail] = useState('');
  const [response, setResponse] = useState('');
  const [busy, setBusy] = useState(false);
  const [evidencePaths, setEvidencePaths] = useState<string[]>([]);
  const st = useApi(jobId ? `/api/disputes/job/${enc(jobId)}` : null,[jobId]);
  const list = asList(st.data?.data?.disputes || st.data);
  const d = list[0] || null;
  const open = d && !['resolved', 'rejected', 'withdrawn', 'closed'].includes(String(d.status || ''));

  const act = async (fn: () => Promise<any>, done: string) => {
    setBusy(true);
    try { await fn(); Alert.alert(t('Dispute'), done); setDetail(''); setResponse(''); setEvidencePaths([]); st.reload(); }
    catch (e: any) { Alert.alert(t('Dispute'), e.message); }
    setBusy(false);
  };
  const addEvidence = async () => {
    if (evidencePaths.length >= 5) { Alert.alert(t('Dispute'), t('You can attach up to 5 evidence photos.')); return; }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Dispute'), t('Photo permission is needed to add evidence.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0]; setBusy(true);
    try {
      const up = await apiUpload(`/api/disputes/evidence/${enc(jobId)}`,
        { uri: a.uri, name: a.fileName || `evidence-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg' });
      const path = up?.data?.path || up?.path;
      if (!path) throw new Error(t('Evidence upload did not return a file. Try again.'));
      setEvidencePaths((prev) => [...prev, path]);
    } catch (e: any) { Alert.alert(t('Dispute'), e.message || t('Could not upload evidence.')); }
    setBusy(false);
  };
  const submit = () => act(
    () => api('/api/disputes', { method: 'POST', body: {
      jobId,
      reason_category: ({ 'Incomplete work': 'work_not_done', 'Poor quality': 'work_quality',
        'Artisan did not show': 'artisan_no_show', 'Price disagreement': 'price_disagreement',
        Other: 'other' } as any)[reason] || 'other',
      description: detail, evidence_paths: evidencePaths,
    } }),
    t('Dispute submitted. Payment stays held while Artiva reviews.'));

  const timeline = [
    ...(d?.created_at ? [{ label: t('Dispute opened'), at: d.created_at }] : []),
    ...asList(d?.responses).map((r: any) => ({
      label: `${t('Response from')} ${t(String(r.role || 'participant'))}`, at: r.at, body: r.message,
    })),
    ...asList(d?.audit).map((a: any) => ({
      label: t(String(a.action || a.event || 'Update').replace(/_/g, ' ')), at: a.at || a.created_at,
    })),
    ...(d?.resolved_at ? [{ label: t('Dispute resolved'), at: d.resolved_at }] : []),
  ].filter((x: any) => x.at || x.body);

  return <Page state={st}><Stack.Screen options={{ title: t('Dispute') }} />
    {!d ? <>
      <Text style={s.h2}>{t('Raise a Dispute')}</Text>
      {!params.jobId?<Field label="Job ID" value={jobInput} onChangeText={setJobInput} placeholder="Job ID from Bookings"/>:null}
      <Text style={s.sub}>{t('Payment stays held while Artiva reviews. Tell us what happened and add evidence photos from the job screen if you have them.')}</Text>
      <Chips options={['Incomplete work', 'Poor quality', 'Artisan did not show', 'Price disagreement', 'Other']}
        value={reason} onChange={setReason} />
      <Field label="What happened?" value={detail} onChangeText={setDetail} multiline
        placeholder="Describe the issue" />
      <Btn ghost title={evidencePaths.length ? `Evidence attached (${evidencePaths.length}/5)` : 'Attach evidence photo'}
        disabled={busy} onPress={addEvidence} />
      <Btn title="Submit Dispute" disabled={busy || !jobId || detail.trim().length < 10} onPress={submit} />
    </> : null}
    <Text style={s.h2}>{t('Dispute Details')}</Text>
    <Async state={st}>
      {d ? <View style={{ gap: 12 }}>
        <View style={[s.card, { gap: 8 }]}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flexShrink: 1 }}>
              {t(String(d.reason_category || 'Dispute').replace(/_/g, ' '))}
            </Text>
            <StatusChip status={d.status} />
          </View>
          <Text style={s.sub}>{String(d.description || '')}</Text>
          <Text style={s.sub}>{t('Opened')} {fmtDateTime(d.created_at)}</Text>
          {open
            ? <Text style={{ color: C.amber, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>
                {t('Payment is held and cannot be released or refunded until this dispute is decided.')}
              </Text> : null}
        </View>

        {d.decision ? <View style={{ backgroundColor: C.teal, borderRadius: 18, padding: 18, gap: 6,
          borderLeftWidth: 6, borderLeftColor: C.gold }}>
          <Text style={{ color: C.gold, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '900' }}>{t('Resolution')}</Text>
          <Text style={{ color: '#fff', fontSize: 16, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>
            {t(String(d.decision.outcome || d.decision.type || 'Decided').replace(/_/g, ' '))}
          </Text>
          {d.decision.reason
            ? <Text style={{ color: C.onDarkMuted }}>{String(d.decision.reason)}</Text> : null}
          {d.resolved_at
            ? <Text style={{ color: C.onDarkMuted }}>{fmtDateTime(d.resolved_at)}</Text> : null}
        </View> : null}

        <Text style={s.h2}>{t('Timeline')}</Text>
        <View style={[s.card, { gap: 12 }]}>
          {timeline.length ? timeline.map((x: any, i: number) => <View key={i} style={[s.row, { gap: 10, alignItems: 'flex-start' }]}>
            <Ionicons name="ellipse" size={10} color={C.gold} style={{ marginTop: 5 }} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{String(x.label)}</Text>
              {x.body ? <Text style={s.sub}>{String(x.body)}</Text> : null}
              {x.at ? <Text style={s.sub}>{fmtDateTime(x.at)}</Text> : null}
            </View>
          </View>) : <Text style={s.sub}>{t('Updates will appear here.')}</Text>}
        </View>

        {asList(d.evidence).length ? <>
          <Text style={s.h2}>{t('Evidence')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {asList(d.evidence).map((e: any) => {
              const url = resolvePhotoUrl(e.url);
              return url
                ? <Image key={e.index} source={{ uri: url }}
                    style={{ width: 104, height: 104, borderRadius: 12 }}
                    accessibilityLabel={t('Dispute evidence photo')} />
                : null;
            })}
          </View>
        </> : null}

        {open ? <View style={[s.card, { gap: 10 }]}>
          <Text style={s.h2}>{t('Your response')}</Text>
          <Text style={s.sub}>{t('Both sides can respond. The Artiva team reads everything before deciding.')}</Text>
          <Field label="Response" value={response} onChangeText={setResponse} multiline
            placeholder="Explain your side" />
          <Btn ghost title={evidencePaths.length ? `Evidence attached (${evidencePaths.length}/5)` : 'Attach evidence photo'}
            disabled={busy} onPress={addEvidence} />
          <Btn title="Send response" disabled={busy || response.trim().length < 10}
            onPress={() => act(() => api(`/api/disputes/${enc(d.id)}/respond`,
              { method: 'POST', body: { message: response.trim(), evidence_paths: evidencePaths } }), t('Response recorded.'))} />
          <Btn ghost title="Withdraw dispute" disabled={busy}
            onPress={() => Alert.alert(t('Withdraw dispute?'),
              t('Payment will be unfrozen and follow the normal job outcome.'),
              [{ text: t('Cancel'), style: 'cancel' },
               { text: t('Withdraw'), style: 'destructive',
                 onPress: () => act(() => api(`/api/disputes/${enc(d.id)}/withdraw`,
                   { method: 'POST', body: {} }), t('Dispute withdrawn.')) }])} />
        </View> : null}
      </View> : <Empty title="No dispute on this job" />}
    </Async>
  </Page>;
}
