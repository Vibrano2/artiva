import React, { useEffect, useState } from 'react';
import { View, Text, Image, Pressable, Alert, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C, asList } from '../lib/theme';
import { s, Btn, Chips, Field, Empty, StatusChip, useApi, Async } from './ui';
import { api, enc, resolvePhotoUrl } from '../lib/api';
import { t } from '../lib/i18n';
import { fmtDateTime } from '../lib/cards';

// Batch 9 detail components. Mockup colours only: deep teal, primary
// teal, brand yellow, white cards. All data is real API data; private
// files render only from short-lived signed URLs the backend returns.

export function AttachmentBubble({ message, mine }: any) {
  const att = message?.attachment || {};
  const url = resolvePhotoUrl(att.url);
  if (att.kind === 'photo' && url) {
    return <View style={{ gap: 6 }}>
      <Image source={{ uri: url }} style={{ width: 210, height: 160, borderRadius: 12 }}
        accessibilityLabel={t('Shared photo')} />
      {message.content
        ? <Text style={{ color: mine ? '#fff' : C.ink }}>{String(message.content)}</Text> : null}
    </View>;
  }
  return <Pressable disabled={!url} onPress={() => url && Linking.openURL(url)}
    style={[s.row, { gap: 8 }]}>
    <Ionicons name="document-attach-outline" size={22} color={mine ? C.gold : C.tealDeep} />
    <View style={{ flexShrink: 1 }}>
      <Text style={{ color: mine ? '#fff' : C.ink, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }} numberOfLines={1}>
        {String(att.file_name || t('Attachment'))}
      </Text>
      <Text style={{ color: mine ? C.onDarkMuted : C.muted, fontSize: 12 }}>
        {att.size_bytes ? `${Math.max(1, Math.round(att.size_bytes / 1024))} KB · ` : ''}{t('Tap to open')}
      </Text>
      {message.content
        ? <Text style={{ color: mine ? '#fff' : C.ink }}>{String(message.content)}</Text> : null}
    </View>
  </Pressable>;
}

export function SharedMediaPanel({ jobId }: { jobId: string }) {
  const st = useApi(jobId ? `/api/chat/job/${enc(jobId)}/shared-media` : null);
  const media = asList(st.data?.data?.media || st.data?.data || st.data);
  return <View style={[s.card, { gap: 10 }]}>
    <Text style={s.h2}>{t('Shared media')}</Text>
    <Text style={s.sub}>{t('Photos, files and voice notes shared in this chat. Only you two can see them.')}</Text>
    <Async state={st}>
      {media.length
        ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {media.map((m: any) => {
              const url = resolvePhotoUrl(m.attachment?.url);
              if (m.type === 'attachment' && m.attachment?.kind === 'photo' && url) {
                return <Image key={m.id} source={{ uri: url }}
                  style={{ width: 96, height: 96, borderRadius: 12 }}
                  accessibilityLabel={t('Shared photo')} />;
              }
              return <View key={m.id} style={{ width: 96, height: 96, borderRadius: 12,
                backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 6 }}>
                <Ionicons name={m.type === 'voice' ? 'mic-outline' : 'document-outline'}
                  size={26} color={C.tealDeep} />
                <Text style={{ color: C.tealDark, fontSize: 11, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', textAlign: 'center' }}>
                  {m.type === 'voice' ? t('Voice note') : String(m.attachment?.file_name || t('File'))}
                </Text>
              </View>;
            })}
          </View>
        : <Empty icon="images-outline" title="Nothing shared yet"
            sub="Photos, files and voice notes you share will appear here." />}
    </Async>
  </View>;
}

export function BlockedUsersPanel() {
  const st = useApi('/api/safety/blocks');
  const [busy, setBusy] = useState('');
  const blocks = asList(st.data?.data?.blocked_users || st.data?.data || st.data);
  const unblock = (b: any) => {
    Alert.alert(t('Unblock this person?'),
      t('They can be matched with you again and start new chats.'),
      [{ text: t('Cancel'), style: 'cancel' },
       { text: t('Unblock'), onPress: async () => {
          setBusy(b.blocked_id);
          try {
            await api(`/api/safety/block/${enc(b.blocked_id)}`, { method: 'DELETE' });
            st.reload();
          } catch (e: any) { Alert.alert(t('Blocked users'), e.message); }
          setBusy('');
        } }]);
  };
  return <View style={{ gap: 10 }}>
    <Text style={s.sub}>{t('Blocked people cannot be matched with you or start new chats. Existing jobs are not affected.')}</Text>
    <Async state={st}>
      {blocks.length
        ? blocks.map((b: any) => <View key={b.blocked_id} style={[s.card, s.row, { gap: 10 }]}>
            <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: C.tealSoft,
              alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="person-outline" size={21} color={C.tealDeep} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{String(b.name || t('Artiva user'))}</Text>
              <Text style={s.sub}>
                {[b.trade, b.blocked_at ? `${t('Blocked')} ${fmtDateTime(b.blocked_at)}` : '']
                  .filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Btn ghost title="Unblock" disabled={busy === b.blocked_id} onPress={() => unblock(b)} />
          </View>)
        : <Empty icon="ban-outline" title="No blocked users"
            sub="People you block in chat will appear here." />}
    </Async>
  </View>;
}

const CATEGORIES: Array<[string, string]> = [
  ['messages', 'Messages'], ['quotes', 'Quotes'], ['job_updates', 'Job updates'],
  ['payments', 'Payments'], ['support', 'Support replies'],
];

export function NotificationCategories() {
  const [cats, setCats] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  useEffect(() => {
    api('/api/notifications/preferences')
      .then((r) => setCats(r?.data?.categories || {}))
      .catch(() => setNote(t('Notification categories are not live on the server yet.')));
  }, []);
  const toggle = async (key: string, v: string) => {
    const next = { ...cats, [key]: v === 'On' };
    setCats(next);
    try {
      const r = await api('/api/notifications/preferences/categories',
        { method: 'PATCH', body: { categories: { [key]: v === 'On' } } });
      setCats(r?.data?.categories || next);
    } catch (e: any) {
      setCats(cats);
      Alert.alert(t('Notification preferences'), e?.status === 404
        ? t('Notification categories are not live on the server yet.') : e.message);
    }
  };
  return <View style={[s.card, { gap: 10 }]}>
    <Text style={s.h2}>{t('Notification preferences')}</Text>
    <Text style={s.sub}>{t('Choose which alerts can reach your device. In-app notifications always arrive.')}</Text>
    {note ? <Text style={s.sub}>{note}</Text> : null}
    {CATEGORIES.map(([key, label]) => <View key={key} style={{ gap: 4 }}>
      <Text style={s.label}>{t(label)}</Text>
      <Chips options={['On', 'Off']} value={cats[key] === false ? 'Off' : 'On'}
        onChange={(v: string) => toggle(key, v)} />
    </View>)}
  </View>;
}

export function PrivacySecurityPanel() {
  const router = useRouter();
  const [privacy, setPrivacy] = useState<any>(null);
  const [security, setSecurity] = useState<any>(null);
  useEffect(() => {
    api('/api/auth/me/privacy').then((r) => setPrivacy(r?.data?.privacy)).catch(() => {});
    api('/api/auth/me/security').then((r) => setSecurity(r?.data?.security)).catch(() => {});
  }, []);
  const toggle = async (key: string, v: string) => {
    const next = { ...privacy, [key]: v === 'On' };
    setPrivacy(next);
    try {
      const r = await api('/api/auth/me/privacy', { method: 'PATCH', body: { [key]: v === 'On' } });
      setPrivacy(r?.data?.privacy || next);
    } catch (e: any) {
      setPrivacy(privacy);
      Alert.alert(t('Privacy'), e?.status === 404
        ? t('Privacy settings are not live on the server yet.') : e.message);
    }
  };
  const rows: Array<[string, string]> = [
    ['profile_visible', 'Show my profile'],
    ['show_completed_jobs', 'Show completed jobs count'],
    ['marketing_messages', 'Marketing messages'],
  ];
  return <View style={{ gap: 12 }}>
    <Text style={s.h2}>{t('Security')}</Text>
    <View style={[s.card, { gap: 6 }]}>
      <Text style={s.sub}>{t('Sign-in is by phone code only. There is no password to change.')}</Text>
      {security ? <>
        <Text style={s.sub}>{t('Phone verified')}: {security.phone_verified ? t('Yes') : t('No')}</Text>
        <Text style={s.sub}>{t('Account paused')}: {security.account_paused ? t('Yes') : t('No')}</Text>
      </> : <Text style={s.sub}>{t('Security details load from your account.')}</Text>}
      <Btn ghost title="Blocked users" onPress={() => router.push('/blocked')} />
    </View>
    <Text style={s.h2}>{t('Privacy')}</Text>
    <View style={[s.card, { gap: 10 }]}>
      <Text style={s.sub}>{t('Your phone, email, bank details and ID are never shown publicly.')}</Text>
      {rows.map(([key, label]) => <View key={key} style={{ gap: 4 }}>
        <Text style={s.label}>{t(label)}</Text>
        <Chips options={['On', 'Off']}
          value={privacy?.[key] ? 'On' : 'Off'}
          onChange={(v: string) => toggle(key, v)} />
      </View>)}
    </View>
  </View>;
}

export function DeleteAccountPanel() {
  const [state, setState] = useState<any>(null);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api('/api/auth/me/delete-request')
    .then((r) => setState(r?.data?.deletion))
    .catch(() => setState({ status: 'unavailable' }));
  useEffect(() => { load(); }, []);
  const request = async () => {
    setBusy(true);
    try {
      const r = await api('/api/auth/me/delete-request',
        { method: 'POST', body: { confirm: confirm.trim() } });
      setState(r?.data?.deletion); setConfirm('');
      Alert.alert(t('Delete account'),
        t('Deletion is scheduled after a 30-day grace period. You can cancel before then.'));
    } catch (e: any) {
      const blockers = e?.details?.blockers || [];
      Alert.alert(t('Delete account'), blockers.length
        ? blockers.map((b: any) => t(b.message)).join('\n')
        : (e?.status === 404 ? t('Account deletion requests are not live on the server yet.') : e.message));
      load();
    }
    setBusy(false);
  };
  const cancel = async () => {
    setBusy(true);
    try {
      await api('/api/auth/me/delete-request/cancel', { method: 'POST', body: {} });
      load();
      Alert.alert(t('Delete account'), t('Account deletion cancelled.'));
    } catch (e: any) { Alert.alert(t('Delete account'), e.message); }
    setBusy(false);
  };
  return <View style={{ gap: 10 }}>
    <Text style={s.h2}>{t('Delete account')}</Text>
    <View style={[s.card, { gap: 10, borderColor: C.danger }]}>
      {state?.status === 'pending_grace' ? <>
        <StatusChip status="pending" label={t('Deletion scheduled')} />
        <Text style={s.sub}>
          {t('Your account will be deleted after')} {fmtDateTime(state.scheduled_for)}.
          {' '}{t('You can cancel before then.')}
        </Text>
        <Btn title="Cancel deletion" disabled={busy} onPress={cancel} />
      </> : <>
        <Text style={s.sub}>
          {t('Deletion starts a 30-day grace period. It is blocked while you have active jobs, held money, an open dispute or a wallet balance.')}
        </Text>
        {(state?.blockers || []).map((b: any) =>
          <Text key={b.code} style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>• {t(b.message)}</Text>)}
        <Field label="Type DELETE to confirm" value={confirm} onChangeText={setConfirm}
          placeholder="DELETE" autoCapitalize="characters" />
        <Btn title="Request account deletion" disabled={busy || confirm.trim().toUpperCase() !== 'DELETE'}
          onPress={request} />
      </>}
    </View>
  </View>;
}
