import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, TextInput, Alert, ActivityIndicator, RefreshControl } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, F, asList, pick } from '../src/lib/theme';
import { s, Empty, Btn, PremiumCard } from '../src/components/ui';
import { api, enc } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { useI18n, t } from '../src/lib/i18n';
import { markChatRead } from '../src/lib/conversations';
import { VoiceNotePlayer, VoiceComposer } from '../src/components/voice';
import { AttachmentBubble, SharedMediaPanel } from '../src/components/batch9';
import { pickDocument } from '../src/components/batch10';
import * as ImagePicker from 'expo-image-picker';
import { apiUpload } from '../src/lib/api';
import {
  isMyMessage, messageTimeMs, formatMessageClock, formatVoiceDuration,
  groupMessagesByDay, containsContactDetails,
} from '../src/lib/rules';

// Job chat. Backend truth (docs/CHAT_VOICE_TRANSLATION.md): text + voice
// upload + optional provider translation + typing heartbeat (expiry, no
// presence/online claim) + server read receipts. Voice record/play is
// expo-audio (Batch 6). Contact details are blocked in
// quotes, not in matched job chat: the app warns, it does not fake a block.
export default function Chat() {
  const { jobId } = useLocalSearchParams<any>();
  const router = useRouter();
  const { user } = useAuth();
  const { lang } = useI18n();
  const [job, setJob] = useState<any>(null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [pending, setPending] = useState<any[]>([]);
  const [translation, setTranslation] = useState<any>(null);
  const [translated, setTranslated] = useState<Record<string, string>>({});
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [counterpartTyping, setCounterpartTyping] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [showShared, setShowShared] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const scrollRef = useRef<any>(null);
  const lastTypingSentRef = useRef(0);

  const load = useCallback(async () => {
    if (!jobId) return;
    try {
      const [jobRes, chatRes] = await Promise.all([
        api(`/api/jobs/${enc(jobId)}`).catch(() => null),
        api(`/api/chat/job/${enc(jobId)}?limit=200`),
      ]);
      if (jobRes) setJob(jobRes?.job || jobRes?.data?.job || jobRes?.data || jobRes);
      const list = asList(chatRes?.data?.messages || chatRes?.messages || chatRes);
      setMsgs(list);
      setCounterpartTyping(chatRes?.data?.counterpart_typing === true);
      setErr('');
      // Real read receipts: mark counterpart messages read on open and
      // whenever the poll brings new unread ones.
      if (list.some((m: any) => !isMyMessage(m, user?.uid) && !m.read && !m.deleted)) {
        markChatRead(String(jobId));
      }
    } catch (e: any) { setErr(e.message || t('Could not load')); }
    setLoading(false);
  }, [jobId, user?.uid]);

  // Typing heartbeat: at most every 5s while composing (server expiry
  // 8s), explicit stop when cleared/sent/unmounted. 404 before the chat
  // backend deploys is ignored, nothing is faked locally.
  const sendTyping = useCallback((typing: boolean) => {
    if (!jobId || !user) return;
    api(`/api/chat/job/${enc(jobId)}/typing`, { method: 'POST', body: { typing } })
      .catch(() => {});
  }, [jobId, user?.uid]);
  useEffect(() => {
    if (!text.trim()) {
      if (lastTypingSentRef.current) { sendTyping(false); lastTypingSentRef.current = 0; }
      return;
    }
    const nowMs = Date.now();
    if (nowMs - lastTypingSentRef.current >= 5000) {
      lastTypingSentRef.current = nowMs;
      sendTyping(true);
    }
  }, [text, sendTyping]);
  useEffect(() => () => { if (lastTypingSentRef.current) sendTyping(false); }, [sendTyping]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    if (!user) return;
    api('/api/chat/translation/status')
      .then((r) => setTranslation(r?.data || r))
      .catch(() => setTranslation({ configured: false }));
  }, [user?.uid]);

  const counterpartId = job
    ? ((job.clientId || job.client_id) === user?.uid
      ? (job.artisanId || job.artisan_id)
      : (job.clientId || job.client_id))
    : null;
  const recentIds = msgs.slice(-20).map((m) => m.id).filter(Boolean);

  const sendNow = async (item: any) => {
    setPending((p) => p.map((x) => x.localId === item.localId ? { ...x, state: 'sending' } : x));
    try {
      await api(`/api/chat/job/${enc(jobId)}`, {
        method: 'POST', body: { content: item.text, text: item.text, language: lang },
      });
      setPending((p) => p.filter((x) => x.localId !== item.localId));
      load();
    } catch (e: any) {
      setPending((p) => p.map((x) => x.localId === item.localId
        ? { ...x, state: 'failed', error: e.message } : x));
    }
  };
  const send = () => {
    const body = text.trim();
    if (!body) return;
    const item = { localId: `local-${Date.now()}`, text: body, state: 'sending', created_at: new Date().toISOString() };
    setPending((p) => [...p, item]);
    setText('');
    sendNow(item);
  };

  const deleteMine = (m: any) => {
    Alert.alert(t('Delete this message?'), t('It will be removed for both of you.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Delete'), style: 'destructive', onPress: async () => {
        try { await api(`/api/chat/job/${enc(jobId)}/messages/${enc(m.id)}`, { method: 'DELETE' }); load(); }
        catch (e: any) { Alert.alert(t('Could not delete'), e.message); }
      } },
    ]);
  };

  const translate = async (m: any) => {
    if (translated[m.id]) {
      setShowOriginal((o) => ({ ...o, [m.id]: !o[m.id] }));
      return;
    }
    try {
      const r = await api(`/api/chat/job/${enc(jobId)}/messages/${enc(m.id)}/translate`, {
        method: 'POST', body: { target_language: lang },
      });
      const tr = r?.data?.translation || r?.translation;
      if (tr?.text) setTranslated((x) => ({ ...x, [m.id]: tr.text }));
    } catch (e: any) {
      Alert.alert(t('Translation unavailable'),
        e.status === 503 ? t('Translation is not switched on yet. The original message is shown.') : e.message);
    }
  };

  const report = () => {
    if (!counterpartId) return;
    Alert.alert(t('Report this person?'),
      t('The Artiva team will review this chat. Reporting does not cancel the job.'), [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Report'), onPress: async () => {
          try {
            await api('/api/safety/report', { method: 'POST', body: {
              reported_id: counterpartId, category: 'other',
              description: 'Reported from job chat in the mobile app.',
              job_id: String(jobId), message_ids: recentIds,
            } });
            Alert.alert(t('Report sent'), t('The Artiva team will review it.'));
          } catch (e: any) { Alert.alert(t('Could not report'), e.message); }
        } },
      ]);
  };
  const block = () => {
    if (!counterpartId) return;
    Alert.alert(t('Block this person?'),
      t('Blocking stops future matching and new chats. This job and this chat stay as they are.'), [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Block'), style: 'destructive', onPress: async () => {
          try {
            await api('/api/safety/block', { method: 'POST', body: {
              user_id: counterpartId, job_id: String(jobId), message_ids: recentIds,
            } });
            Alert.alert(t('Blocked'), t('You will not be matched with this person again.'));
          } catch (e: any) { Alert.alert(t('Could not block'), e.message); }
        } },
      ]);
  };

  const attach = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Photo'), t('Photo permission is needed to share a photo in chat.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0]; setAttaching(true);
    try {
      await apiUpload(`/api/chat/job/${enc(jobId)}/attachment`,
        { uri: a.uri, name: a.fileName || `photo-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg' });
      load();
    } catch (e: any) {
      Alert.alert(t('Photo'), e?.status === 404
        ? t('Chat photos are not live on the server yet.') : (e.message || t('Could not send photo.')));
    }
    setAttaching(false);
  };

  const attachDocument = async () => {
    const doc = await pickDocument();
    if (!doc) return;
    setAttaching(true);
    try {
      await apiUpload(`/api/chat/job/${enc(jobId)}/attachment`, doc);
      load();
    } catch (e: any) {
      Alert.alert(t('Attachment'), e?.status === 404
        ? t('Chat attachments are not live on the server yet.') : (e.message || t('Could not send attachment.')));
    }
    setAttaching(false);
  };

  const all = [...msgs, ...pending.map((p) => ({ ...p, senderUid: user?.uid, pending: true }))];
  const groups = groupMessagesByDay(all);
  const translationReady = translation?.configured === true;

  return <View style={{ flex: 1, backgroundColor: C.bg }}>
    <Stack.Screen options={{ title: t('Chat & Messaging') }} />
    {job ? <Pressable accessibilityRole="button" accessibilityLabel={t('View job')}
        style={{ margin: 16, marginBottom: 0, backgroundColor: C.dark, borderRadius: 24, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' }}
        onPress={() => router.push({ pathname: '/job', params: { id: jobId } })}>
        <View style={{ position: 'absolute', right: -34, top: -34, width: 110, height: 110, borderRadius: 55, backgroundColor: C.darkSurface }} />
        <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="briefcase-outline" size={22} color={C.ink} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={[s.row, { gap: 8 }]}>
            <Text style={{ fontFamily: F.headingBold, fontWeight: '700', fontSize: 17, color: '#fff', flexShrink: 1 }} numberOfLines={1}>
              {String(pick(job, ['title', 'trade'], t('Job')))}
            </Text>
          </View>
          <Text style={{ fontFamily: F.body, color: C.onDarkMuted, fontSize: 13 }} numberOfLines={1}>
            {String(job.trade || '')} · {t(String(job.status || 'open'))} · {t('View job')}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={C.gold} />
      </Pressable> : null}

    <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={[s.pad, { paddingBottom: 8 }]}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
      onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}>
      {loading
        ? <View style={{ padding: 40, alignItems: 'center' }}><ActivityIndicator color={C.teal} size="large" /></View>
        : err
          ? <><Empty icon="cloud-offline-outline" title="Could not load" sub={err} /><Btn title="Retry" onPress={load} /></>
          : groups.length
            ? groups.map((g) => <View key={g.label} style={{ gap: 8 }}>
                <View style={{ alignSelf: 'center', backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 5 }}>
                  <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', fontSize: 12 }}>{t(g.label)}</Text>
                </View>
                {g.items.map((m: any, i: number) => {
                  const mine = isMyMessage(m, user?.uid);
                  const body = m.deleted ? t('Message deleted')
                    : translated[m.id] && !showOriginal[m.id] ? translated[m.id]
                    : String(pick(m, ['text', 'content', 'message'], ''));
                  return <View key={m.id || m.localId || i}
                    style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%', gap: 3 }}>
                    <Pressable onLongPress={mine && !m.pending && !m.deleted ? () => deleteMine(m) : undefined}
                      style={{ backgroundColor: mine ? C.teal : '#fff', borderRadius: 18,
                        borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6,
                        paddingVertical: 11, paddingHorizontal: 14,
                        borderWidth: mine ? 0 : 1, borderColor: C.line, opacity: m.pending && m.state === 'sending' ? 0.65 : 1 }}>
                      {m.type === 'voice' && !m.deleted
                        ? <VoiceNotePlayer message={m} mine={mine} />
                        : m.type === 'attachment' && !m.deleted
                        ? <AttachmentBubble message={m} mine={mine} />
                        : <Text style={{ color: mine ? '#fff' : C.ink, fontStyle: m.deleted ? 'italic' : 'normal' }}>{body}</Text>}
                    </Pressable>
                    <Text style={{ color: C.muted, fontSize: 11, alignSelf: mine ? 'flex-end' : 'flex-start' }}>
                      {formatMessageClock(messageTimeMs(m))}
                      {mine ? ` · ${m.pending ? (m.state === 'failed' ? t('Not sent') : t('Sending')) : m.read ? t('Read') : t('Sent')}` : ''}
                      {translated[m.id] && !showOriginal[m.id] ? ` · ${t('Machine translation')}` : ''}
                    </Text>
                    {m.pending && m.state === 'failed'
                      ? <Pressable onPress={() => sendNow(m)}>
                          <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', fontSize: 13 }}>
                            {t('Tap to retry')}{m.error ? `: ${m.error}` : ''}
                          </Text>
                        </Pressable> : null}
                    {!mine && !m.deleted && m.type !== 'voice' && translationReady
                      ? <Pressable onPress={() => translate(m)}>
                          <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', fontSize: 13 }}>
                            {translated[m.id] ? (showOriginal[m.id] ? t('Show translation') : t('Show original')) : t('Translate')}
                          </Text>
                        </Pressable> : null}
                  </View>;
                })}
              </View>)
            : <Empty icon="chatbubbles-outline" title="No messages yet"
                sub="Messages about this job appear here. Keep payment inside Artiva escrow." />}
      <PremiumCard accent="yellow" style={{ gap: 8 }}>
        <Text style={s.sub}>{t('Keep payment inside Artiva. Contact details are blocked in quotes; in this chat, sharing them is your choice and Artiva cannot protect payments made outside escrow.')}</Text>
        {!translationReady && translation
          ? <Text style={s.sub}>{t('Translation is not switched on yet. Messages show in the original language.')}</Text> : null}
        {counterpartId
          ? <View style={[s.row, { marginTop: 4, flexWrap: 'wrap', gap: 8 }]}>
              <Pressable onPress={report}><Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Report')}</Text></Pressable>
              <Pressable onPress={block}><Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Block')}</Text></Pressable>
              <Pressable onPress={() => setShowShared(!showShared)}>
                <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Shared media')}</Text>
              </Pressable>
              <Pressable onPress={() => router.push('/blocked')}>
                <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Blocked users')}</Text>
              </Pressable>
            </View> : null}
        {showShared ? <SharedMediaPanel jobId={String(jobId)} /> : null}
      </PremiumCard>
    </ScrollView>

    {counterpartTyping
      ? <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-SemiBold', fontWeight: '600', paddingHorizontal: 16, paddingTop: 6 }}>
          {t('typing…')}
        </Text> : null}
    {containsContactDetails(text)
      ? <Text style={{ color: C.amber, fontFamily: 'PlusJakartaSans-SemiBold', fontWeight: '600', paddingHorizontal: 16, paddingTop: 6 }}>
          {t('This looks like contact details. Payments outside Artiva escrow are not protected.')}
        </Text> : null}
    <View style={[s.row, { padding: 12, gap: 8, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line, borderTopLeftRadius: 24, borderTopRightRadius: 24, shadowColor: C.tealDeep, shadowOpacity: 0.10, shadowRadius: 14, shadowOffset: { width: 0, height: -4 }, elevation: 6 }]}>
      <VoiceComposer jobId={String(jobId)} lang={lang} onSent={load} onPhaseChange={setVoiceActive} />
      {!voiceActive ? <Pressable disabled={attaching} onPress={attach} accessibilityLabel={t('Attach photo')}
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="image-outline" size={21} color={C.tealDeep} />
      </Pressable> : null}
      {!voiceActive ? <Pressable disabled={attaching} onPress={attachDocument} accessibilityLabel={t('Attach PDF document')}
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="document-attach-outline" size={21} color={C.tealDeep} />
      </Pressable> : null}
      {!voiceActive ? <>
        <TextInput value={text} onChangeText={setText} multiline
          placeholder={t('Type a message...')} placeholderTextColor={C.muted}
          style={[s.input, { flex: 1, maxHeight: 110, borderRadius: 22, backgroundColor: C.bg, paddingHorizontal: 16 }]} />
        <Pressable disabled={!text.trim()} onPress={send} accessibilityLabel={t('Send')}
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: text.trim() ? C.gold : C.line, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="send" size={19} color={C.ink} />
        </Pressable>
      </> : null}
    </View>
  </View>;
}
