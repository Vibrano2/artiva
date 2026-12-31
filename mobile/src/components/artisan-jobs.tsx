import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { C, asList } from '../lib/theme';
import { s, Page, Async, Empty, useApi, MenuRow } from './ui';
import { BookingCard } from './cards';
import { t } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { loadInbox } from '../lib/conversations';
import { dashboardCounts } from '../lib/artisan';

// Artisan Jobs tab: sealed quote requests plus matched/active/completed
// jobs from the real API. Quote submission stays in Quote inbox.
export default function ArtisanJobs() {
  const router = useRouter();
  const A = useAuth();
  const jobs = useApi('/api/jobs');
  const inbox = useApi('/api/quotes/inbox');
  const [unread, setUnread] = useState(0);
  useEffect(() => { if (A.user?.uid) loadInbox(A.user.uid).then((r) => setUnread(r.totalUnread)).catch(() => {}); }, [A.user?.uid]);

  const myJobs = asList(jobs.data?.data?.jobs || jobs.data?.data || jobs.data);
  const invitations = asList(inbox.data?.data?.invitations || inbox.data?.data || inbox.data);
  const counts = dashboardCounts(myJobs, invitations);
  const active = myJobs.filter((j: any) => !['completed', 'cancelled'].includes(String(j.status || '').toLowerCase()));
  const done = myJobs.filter((j: any) => String(j.status || '').toLowerCase() === 'completed');

  return <Page state={jobs}>
    <Text style={[s.h1, { marginTop: 8 }]}>{t('Jobs')}</Text>
    <MenuRow icon="document-text-outline" title="Quote inbox"
      sub={`${counts.newRequests} ${t('new requests')}`}
      onPress={() => router.push('/quote-inbox')} />
    <MenuRow icon="chatbubbles-outline" title="Messages" sub="Chats for your matched jobs" badge={unread}
      onPress={() => router.push('/messages')} />
    <MenuRow icon="calendar-outline" title="Calendar" sub="Scheduled jobs and working hours"
      onPress={() => router.push('/calendar')} />

    <Text style={s.h2}>{t('Active jobs')} ({active.length})</Text>
    <Async state={jobs}>
      {active.length
        ? active.map((j: any, i: number) => <BookingCard key={j.id || i} item={j}
            onPress={() => router.push({ pathname: '/job', params: { id: j.id } })} />)
        : <Empty icon="briefcase-outline" title="No active jobs" sub="Matched jobs will appear here." />}
    </Async>

    <Text style={s.h2}>{t('Completed jobs')} ({done.length})</Text>
    {done.length
      ? done.map((j: any, i: number) => <BookingCard key={j.id || i} item={j}
          onPress={() => router.push({ pathname: '/job', params: { id: j.id } })} />)
      : <View style={s.card}><Text style={s.sub}>{t('Completed jobs will appear here.')}</Text></View>}
    <Text style={[s.sub, { color: C.muted }]}>{t('Quote requests are invite-only. Artiva sends them to verified artisans in the trade.')}</Text>
  </Page>;
}
