import React, { useState } from 'react';
import { View, Text, Alert, Image, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { C, asList, naira } from '../lib/theme';
import { s, Btn, Field, Chips, Empty, useApi, StatusChip } from './ui';
import { api, apiUpload, apiUploadProgress, enc, resolvePhotoUrl } from '../lib/api';
import { t } from '../lib/i18n';
import { escrowHeld } from '../lib/rules';
import { PayoutPausedNote } from './customer-core';
import { pickDocument } from './batch10';

// Batch 8 sections in mockup colours. Backend enforces every rule;
// money copy stays honest: a refund request moves no money, payouts
// are paused, private documents are never shown publicly.

export function LineItemsList({ items }: any) {
  const list = asList(items);
  if (!list.length) return null;
  return <View style={{ gap: 4 }}>
    <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Price breakdown')}</Text>
    {list.map((i: any, idx: number) => <View key={idx} style={[s.row, { justifyContent: 'space-between' }]}>
      <Text style={[s.sub, { flex: 1 }]}>{String(i.label)}{Number(i.quantity) !== 1 ? ` × ${i.quantity}` : ''}</Text>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{naira(i.line_total_kobo ?? Math.round(Number(i.line_total || 0) * 100))}</Text>
    </View>)}
  </View>;
}

const REFUND_LABELS: Record<string, string> = {
  'Artisan not responding': 'artisan_not_responding',
  'Work not started': 'work_not_started',
  'Work incomplete': 'work_incomplete',
  'Wrong service': 'wrong_service',
  'Duplicate payment': 'duplicate_payment',
  'Other': 'other',
};

export function RefundReceiptSection({ job, jobId, isOwner }: any) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('Work not started');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const reqs = useApi(isOwner && jobId ? `/api/clients/me/payments/${enc(jobId)}/refund-requests` : null);
  if (!isOwner) return null;
  const list = asList(reqs.data?.data?.requests);
  const pending = list.find((r: any) => r.status === 'pending_review');
  const canRequest = escrowHeld(job) && !['completed', 'refunded', 'cancelled'].includes(String(job?.status)) && !pending;
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api(`/api/clients/me/payments/${enc(jobId)}/refund-request`, {
        method: 'POST', body: { reason: REFUND_LABELS[reason], detail: detail.trim() },
      });
      Alert.alert(t('Refund request'), r?.message || t('Refund request sent for Artiva review. No money has moved yet.'));
      setOpen(false); setDetail(''); reqs.reload();
    } catch (e: any) {
      Alert.alert(t('Refund request'), e?.status === 404
        ? t('Refund requests are not live on the server yet. Your held payment stays held.')
        : (e.message || t('Could not send refund request.')));
    }
    setBusy(false);
  };
  return <View style={[s.card, { gap: 10, borderLeftWidth: 5, borderLeftColor: C.gold }]}>
    <Text style={s.h2}>{t('Receipt and refund')}</Text>
    <Btn ghost title="View receipt" onPress={() => router.push({ pathname: '/receipt', params: { jobId } })} />
    {list.map((r: any) => <View key={r.id} style={{ gap: 4 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t('Refund request')}</Text>
        <StatusChip status={r.status} />
      </View>
      {r.review_reason ? <Text style={s.sub}>{String(r.review_reason)}</Text> : null}
      {r.status === 'pending_review'
        ? <Text style={s.sub}>{t('Artiva is reviewing. The held payment stays held and no money has moved yet.')}</Text> : null}
    </View>)}
    {canRequest ? <>
      <PayoutPausedNote />
      <Btn ghost title={open ? 'Hide refund form' : 'Request a refund'} onPress={() => setOpen(!open)} />
      {open ? <View style={{ gap: 10 }}>
        <Text style={s.sub}>{t('Tell Artiva what happened. Artiva reviews both sides before any decision. A request alone does not move money.')}</Text>
        <Chips options={Object.keys(REFUND_LABELS)} value={reason} onChange={setReason} />
        <Field label="What happened?" value={detail} onChangeText={setDetail} multiline
          placeholder="For example: the artisan did not come on the agreed day" />
        <Btn disabled={busy || detail.trim().length < 10} title={busy ? 'Sending...' : 'Send refund request'} onPress={submit} />
      </View> : null}
    </> : null}
  </View>;
}

const STAGE_LABELS: Record<string, string> = {
  'Before': 'before', 'Materials': 'materials', 'In progress': 'in_progress',
  'Work done': 'work_done', 'After': 'after', 'Other': 'other',
};

export function ProgressEvidenceSection({ job, jobId, uid }: any) {
  const [stage, setStage] = useState('In progress');
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const st = useApi(jobId ? `/api/jobs/${enc(jobId)}/progress-evidence` : null);
  const list = asList(st.data?.data?.evidence);
  const active = ['matched', 'in_progress'].includes(String(job?.status));
  const participant = Boolean(uid && (job?.client_id === uid || job?.clientId === uid
    || job?.artisan_id === uid || job?.artisanId === uid));
  if (!participant) return null;
  const add = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Progress photos'), t('Photo permission is needed to add a progress photo.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      await apiUploadProgress(`/api/jobs/${enc(jobId)}/progress-evidence`,
        { uri: a.uri, name: a.fileName || `progress-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg' },
        { stage: STAGE_LABELS[stage], caption: caption.trim() });
      setCaption(''); st.reload();
    } catch (e: any) {
      Alert.alert(t('Progress photos'), e?.status === 404
        ? t('Progress photos are not live on the server yet.')
        : (e.message || t('Could not upload progress photo.')));
    }
    setBusy(false);
  };
  const removeEvidence = (e: any) => Alert.alert(t('Delete progress photo?'),
    t('Only photos you uploaded can be deleted. This cannot be undone.'),
    [{ text: t('Cancel'), style: 'cancel' },
     { text: t('Delete'), style: 'destructive', onPress: async () => {
        try { await api(`/api/jobs/${enc(jobId)}/progress-evidence/${enc(e.id)}`, { method: 'DELETE' }); st.reload(); }
        catch (err: any) { Alert.alert(t('Progress photos'), err.message || t('Could not delete photo.')); }
      } }]);
  return <View style={[s.card, { gap: 10 }]}>
    <Text style={s.h2}>{t('Progress photos')}</Text>
    <Text style={s.sub}>{t('Private to you and the other party on this job. Location data is removed from photos.')}</Text>
    {list.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {list.map((e: any) => {
        const uri = resolvePhotoUrl(e.url);
        return <View key={e.id} style={{ width: 104, gap: 4 }}>
          {uri ? <Image source={{ uri }} style={{ width: 104, height: 104, borderRadius: 12, backgroundColor: C.tealSoft }} /> : null}
          <Text style={s.sub}>{t(String(e.stage || '').replace(/_/g, ' '))}{e.caption ? `: ${e.caption}` : ''}</Text>
          {e.uploaded_by === uid ? <Pressable accessibilityRole="button" onPress={() => removeEvidence(e)}>
            <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Delete')}</Text>
          </Pressable> : null}
        </View>;
      })}
    </View> : <Empty icon="images-outline" title="No progress photos yet" sub="Add before, in-progress and after photos as evidence of the work." />}
    {active ? <>
      <Chips options={Object.keys(STAGE_LABELS)} value={stage} onChange={setStage} />
      <Field label="Caption (optional)" value={caption} onChangeText={setCaption} placeholder="For example: old pipe removed" />
      <Btn ghost disabled={busy} title={busy ? 'Uploading...' : 'Add progress photo'} onPress={add} />
    </> : null}
  </View>;
}

export function QualificationsSection() {
  const st = useApi('/api/artisans/me/qualifications');
  const list = asList(st.data?.data?.qualifications);
  const [title, setTitle] = useState('');
  const [issuer, setIssuer] = useState('');
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!title.trim()) { Alert.alert(t('Qualifications'), t('Give the qualification a title.')); return; }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Qualifications'), t('Photo permission is needed to upload the certificate.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      await apiUploadProgress('/api/artisans/me/qualifications',
        { uri: a.uri, name: a.fileName || `qualification-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg' },
        { title: title.trim(), issuer: issuer.trim(), year: year.trim() });
      Alert.alert(t('Qualifications'), t('Qualification uploaded for Artiva review. The document stays private; only the title shows after approval.'));
      setTitle(''); setIssuer(''); setYear(''); st.reload();
    } catch (e: any) {
      Alert.alert(t('Qualifications'), e?.status === 404
        ? t('Qualification upload is not live on the server yet.')
        : (e.message || t('Could not upload qualification.')));
    }
    setBusy(false);
  };
  const remove = async (id: string) => {
    try { await api(`/api/artisans/me/qualifications/${enc(id)}`, { method: 'DELETE' }); st.reload(); }
    catch (e: any) { Alert.alert(t('Qualifications'), e.message || t('Could not remove qualification.')); }
  };
  return <View style={[s.card, { gap: 10 }]}>
    <Text style={s.h2}>{t('Qualifications')}</Text>
    <Text style={s.sub}>{t('Certificates stay private. Artiva reviews each one; only the title and issuer show on your profile after approval.')}</Text>
    {list.map((q: any) => <View key={q.id} style={{ gap: 4 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1 }}>{String(q.title)}</Text>
        <StatusChip status={q.status} />
      </View>
      <Text style={s.sub}>{[q.issuer, q.year].filter(Boolean).join(' · ')}</Text>
      {q.rejection_reason ? <Text style={{ color: C.danger }}>{String(q.rejection_reason)}</Text> : null}
      <Pressable accessibilityRole="button" onPress={() => remove(q.id)}>
        <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Remove')}</Text>
      </Pressable>
    </View>)}
    <Field label="Qualification title" value={title} onChangeText={setTitle} placeholder="e.g. Plumbing Certificate" />
    <Field label="Issuer (optional)" value={issuer} onChangeText={setIssuer} placeholder="e.g. City and Guilds" />
    <Field label="Year (optional)" value={year} onChangeText={setYear} keyboardType="numeric" placeholder="2020" />
    <Btn ghost disabled={busy} title={busy ? 'Uploading...' : 'Upload certificate photo'} onPress={add} />
    <Btn ghost disabled={busy} title="Upload certificate PDF" onPress={async () => {
      if (!title.trim()) { Alert.alert(t('Qualifications'), t('Give the qualification a title.')); return; }
      const doc = await pickDocument();
      if (!doc) return;
      setBusy(true);
      try {
        await apiUploadProgress('/api/artisans/me/qualifications', doc,
          { title: title.trim(), issuer: issuer.trim(), year: year.trim() });
        Alert.alert(t('Qualifications'), t('Qualification uploaded for Artiva review. The document stays private; only the title shows after approval.'));
        setTitle(''); setIssuer(''); setYear(''); st.reload();
      } catch (e: any) {
        Alert.alert(t('Qualifications'), e?.status === 404
          ? t('Qualification upload is not live on the server yet.')
          : (e.message || t('Could not upload qualification.')));
      }
      setBusy(false);
    }} />
  </View>;
}

export function PortfolioProjectsSection({ pubProfile, onChanged }: any) {
  const portfolio = asList(pubProfile?.portfolio);
  const projects = asList(pubProfile?.portfolio_projects);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState('');
  const startEdit = (pr: any) => {
    setEditingId(pr.id); setTitle(String(pr.title || ''));
    setDescription(String(pr.description || '')); setSelected({});
  };
  const create = async () => {
    if (!title.trim()) { Alert.alert(t('Portfolio projects'), t('Give the project a title.')); return; }
    setBusy(true);
    try {
      await api(editingId ? `/api/public/me/portfolio-projects/${enc(editingId)}` : '/api/public/me/portfolio-projects', {
        method: editingId ? 'PATCH' : 'POST',
        body: {
          title: title.trim(), description: description.trim(),
          // Editing with no photos tapped keeps the project photos.
          ...(editingId && !Object.values(selected).some(Boolean) ? {}
            : { photo_indexes: Object.keys(selected).filter((k) => selected[Number(k)]).map(Number) }),
        },
      });
      setTitle(''); setDescription(''); setSelected({}); setEditingId(''); onChanged?.();
    } catch (e: any) {
      Alert.alert(t('Portfolio projects'), e?.status === 404
        ? t('Portfolio projects are not live on the server yet.')
        : (e.message || t('Could not save project.')));
    }
    setBusy(false);
  };
  const remove = async (id: string) => {
    try { await api(`/api/public/me/portfolio-projects/${enc(id)}`, { method: 'DELETE' }); onChanged?.(); }
    catch (e: any) { Alert.alert(t('Portfolio projects'), e.message || t('Could not remove project.')); }
  };
  return <View style={[s.card, { gap: 10 }]}>
    <Text style={s.h2}>{t('Portfolio projects')}</Text>
    <Text style={s.sub}>{t('Group your work photos into projects with a title and description so clients see finished jobs, not loose photos.')}</Text>
    {projects.map((pr: any) => <View key={pr.id} style={{ gap: 4 }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{String(pr.title)}</Text>
      {pr.description ? <Text style={s.sub}>{String(pr.description)}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {asList(pr.photos).map((ph: any, i: number) => {
          const uri = resolvePhotoUrl(ph.url);
          return uri ? <Image key={i} source={{ uri }} style={{ width: 80, height: 80, borderRadius: 10, backgroundColor: C.tealSoft }} /> : null;
        })}
      </View>
      <View style={[s.row, { gap: 16 }]}>
        <Pressable accessibilityRole="button" onPress={() => startEdit(pr)}>
          <Text style={{ color: C.teal, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Edit project')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => remove(pr.id)}>
          <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Remove project')}</Text>
        </Pressable>
      </View>
    </View>)}
    <Field label="Project title" value={title} onChangeText={setTitle} placeholder="e.g. Bathroom refit, Life Camp" />
    <Field label="Project description" value={description} onChangeText={setDescription} multiline
      placeholder="What you did, materials used, how long it took" />
    {portfolio.length ? <>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t('Tap photos to include in this project')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {portfolio.map((ph: any, i: number) => {
          const uri = resolvePhotoUrl(ph.url);
          const on = Boolean(selected[i]);
          return <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${t('Portfolio photo')} ${i + 1}`}
            onPress={() => setSelected((prev) => ({ ...prev, [i]: !prev[i] }))}
            style={{ borderWidth: 3, borderColor: on ? C.gold : 'transparent', borderRadius: 12 }}>
            {uri ? <Image source={{ uri }} style={{ width: 80, height: 80, borderRadius: 10, backgroundColor: C.tealSoft }} /> : null}
          </Pressable>;
        })}
      </View>
    </> : <Text style={s.sub}>{t('Add work photos first, then group them into a project.')}</Text>}
    <Btn ghost disabled={busy} title={busy ? 'Saving...' : editingId ? 'Save project changes' : 'Add portfolio project'} onPress={create} />
    {editingId ? <Btn ghost title="Cancel editing" onPress={() => { setEditingId(''); setTitle(''); setDescription(''); }} /> : null}
  </View>;
}
