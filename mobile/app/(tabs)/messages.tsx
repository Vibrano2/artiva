import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { C } from '../../src/lib/theme';
import { s, Page, Empty, Btn, Field, Chips, HeroPanel, StatPill, PremiumCard, AvatarRing } from '../../src/components/ui';
import { useAuth } from '../../src/lib/auth';
import { loadInbox, InboxResult } from '../../src/lib/conversations';
import { Conversation, filterConversations, formatChatListTime } from '../../src/lib/rules';
import { t } from '../../src/lib/i18n';

// Messages list from GET /api/chat/conversations (server unread), with a
// derived-inbox fallback until that backend deploys
// (src/lib/conversations.ts).
export default function Messages() {
  const router = useRouter();
  const { user } = useAuth();
  const [inbox, setInbox] = useState<InboxResult | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');

  const load = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setErr('');
    try { setInbox(await loadInbox(user.uid)); }
    catch (e: any) { setErr(e.message || t('Could not load')); }
    setLoading(false);
  }, [user?.uid]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!user) return <Page><Stack.Screen options={{ title: t('Messages') }} />
    <View style={{ marginTop: 8 }}>
      <HeroPanel title="Messages"
        sub="Chats for your matched jobs, with payment kept inside Artiva."
        style={{ paddingBottom: 42 }} />
    </View>
    <View style={[s.card, { marginTop: -22, marginHorizontal: 8, gap: 12, borderTopWidth: 6, borderTopColor: C.gold }]}>
      <Empty icon="chatbubbles-outline" title="Sign in to see messages" />
      <Btn variant="yellow" title="Log in" onPress={() => router.push('/auth')} />
    </View>
  </Page>;

  const nameOf = (c: Conversation) =>
    c.counterpartName ||
    (c.counterpartId && inbox?.names[c.counterpartId]) ||
    (c.counterpartRole === 'artisan'
      ? `${t('Artisan')}${c.job?.trade ? ' · ' + c.job.trade : ''}`
      : t('Client'));
  const list = inbox
    ? filterConversations(inbox.conversations, query, filter === 'Unread' ? 'unread' : 'all', nameOf)
    : [];

  return <Page state={{ reload: load }}>
    <Stack.Screen options={{ title: t('Messages') }} />
    <View style={{ marginTop: 8 }}>
      <HeroPanel title="Messages"
        sub="Chats for your matched jobs. Keep payment inside Artiva so it stays protected."
        style={{ paddingBottom: 46 }}>
        <View style={[s.row, { gap: 10, flexWrap: 'wrap' }]}>
          <StatPill icon="chatbubbles-outline" label="Conversations" value={String(inbox?.conversations.length ?? 0)} />
          <StatPill icon="mail-unread-outline" label="Unread" value={String(inbox?.totalUnread ?? 0)} tone="yellow" />
        </View>
      </HeroPanel>
    </View>
    <View style={{ marginTop: -26, marginHorizontal: 8, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10, shadowColor: C.tealDeep, shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 }}>
      <Field value={query} onChangeText={setQuery} placeholder="Search name, job or message" />
      <Chips options={['All', 'Unread']} value={filter} onChange={setFilter} />
    </View>
    {loading && !inbox
      ? <View style={{ padding: 40, alignItems: 'center' }}><ActivityIndicator color={C.teal} size="large" /></View>
      : err
        ? <><Empty icon="cloud-offline-outline" title="Could not load" sub={err} /><Btn title="Retry" onPress={load} /></>
        : list.length
          ? list.map((c) => <PremiumCard key={c.jobId} accent={c.unread ? 'yellow' : undefined}
              accessibilityLabel={nameOf(c)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
              onPress={() => router.push({ pathname: '/chat', params: { jobId: c.jobId } })}>
              <AvatarRing name={nameOf(c)} size={52} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={[s.row, { gap: 8 }]}>
                  <Text style={{ fontWeight: c.unread ? '800' : '700', color: C.ink, flexShrink: 1 }} numberOfLines={1}>{nameOf(c)}</Text>
                </View>
                <Text style={[s.sub, { fontSize: 13 }]} numberOfLines={1}>
                  {String(c.job?.title || c.job?.trade || t('Job'))} · {t(String(c.job?.status || 'open'))}
                </Text>
                <Text style={{ color: c.counterpartTyping ? C.tealDark : c.unread ? C.ink : C.muted, fontWeight: c.unread || c.counterpartTyping ? '700' : '400', fontSize: 14 }} numberOfLines={1}>
                  {c.counterpartTyping ? t('typing…') : c.preview || t('No messages yet. Say hello.')}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Text style={{ color: C.muted, fontSize: 12 }}>{formatChatListTime(c.lastMs)}</Text>
                {c.unread > 0
                  ? <View style={{ backgroundColor: C.gold, borderRadius: 999, minWidth: 24, height: 24, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: C.ink, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', fontSize: 12 }}>{c.unread > 99 ? '99+' : c.unread}</Text>
                    </View>
                  : null}
              </View>
            </PremiumCard>)
          : <Empty icon="chatbubbles-outline"
              title={filter === 'Unread' ? 'No unread messages' : query ? 'No conversations match your search' : 'No conversations yet'}
              sub={filter === 'All' && !query ? 'When a job is matched, your chat with the other person appears here.' : undefined} />}
    {inbox?.truncated
      ? <Text style={s.sub}>{t('Showing your most recent conversations.')}</Text> : null}
  </Page>;
}
