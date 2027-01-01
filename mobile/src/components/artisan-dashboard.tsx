import React, { useEffect, useState } from 'react';
import { View, Text, Switch, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { C, naira, asList } from '../lib/theme';
import { s, Page, Async, useApi, MenuRow, FeeNote, StatusChip, DemoBadge } from './ui';
import { t } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { api, enc } from '../lib/api';
import { loadInbox } from '../lib/conversations';
import { dashboardCounts, ratingSummary, verificationState } from '../lib/artisan';

function Stat({ label, value }: { label: string; value: string }) {
  return <View style={[s.card, { flex: 1, alignItems: 'center' }]}>
    <Text style={{ fontSize: 22, fontFamily: 'Outfit-ExtraBold', fontWeight: '800', color: C.ink }}>{value}</Text>
    <Text style={[s.sub, { textAlign: 'center' }]}>{t(label)}</Text>
  </View>;
}

const VERIFY_COPY: Record<string, string> = {
  approved: 'Verified artisan',
  pending: 'Verification pending. You cannot receive jobs until Artiva approves your profile.',
  rejected: 'Verification was not approved. Open Verification status for next steps.',
  additional_info: 'Artiva needs more information to finish your verification.',
  demo: 'Demo listing for testing. Not a verified artisan.',
  unknown: 'Verification status unavailable.',
};

export default function ArtisanDashboard() {
  const router = useRouter();
  const A = useAuth();
  const uid = A.user?.uid;
  const earnings = useApi('/api/artisans/me/earnings');
  const trust = useApi('/api/artisans/me/trust');
  const inbox = useApi('/api/quotes/inbox');
  const jobs = useApi('/api/jobs');
  const me = useApi(uid ? `/api/artisans/${enc(uid)}` : null);
  const pub = useApi('/api/public/me');
  const reviews = useApi(uid ? `/api/artisans/${enc(uid)}/reviews` : null);
  const [unread, setUnread] = useState(0);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (uid) loadInbox(uid).then((r) => setUnread(r.totalUnread)).catch(() => {}); }, [uid]);
  const profile = me.data?.data?.profile || me.data?.data || {};
  useEffect(() => {
    if (available === null && profile && typeof profile.is_available === 'boolean') setAvailable(profile.is_available);
  }, [profile?.is_available]);

  const e = earnings.data?.data?.earnings || earnings.data?.data || {};
  const invitations = asList(inbox.data?.data?.invitations || inbox.data?.data || inbox.data);
  const myJobs = asList(jobs.data?.data?.jobs || jobs.data?.data || jobs.data);
  const counts = dashboardCounts(myJobs, invitations);
  const rating = ratingSummary(asList(reviews.data?.data?.reviews || reviews.data?.data || reviews.data));
  const verify = verificationState(profile);
  const views = pub.data?.data?.profile?.stats?.views ?? pub.data?.data?.stats?.views;
  const heldKobo = e.held_in_escrow?.kobo;
  const releasedKobo = e.total_earned?.kobo;

  const toggleAvailable = async (v: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await api('/api/artisans/me', { method: 'PATCH', body: { is_available: v } });
      setAvailable(v);
    } catch (err: any) {
      Alert.alert(t('Availability'), err.message || t('Could not update availability.'));
    }
    setBusy(false);
  };

  return <Page state={earnings}>
    <View style={{ backgroundColor: C.teal, borderRadius: 18, padding: 20, gap: 4, borderLeftWidth: 6, borderLeftColor: C.gold }}>
      <Text style={{ color: C.onDarkMuted }}>{t('Released earnings')}</Text>
      <Text style={{ color: '#fff', fontSize: 30, fontFamily: 'Outfit-ExtraBold', fontWeight: '800' }}>{earnings.loading ? '…' : naira(releasedKobo ?? 0)}</Text>
      <Text style={{ color: C.onDarkMuted }}>{t('Held in escrow')}: {heldKobo != null ? naira(heldKobo) : '—'}</Text>
      <Text style={{ color: C.onDarkMuted }}>{t('This month')}: {naira(e.earned_this_month?.kobo ?? 0)}</Text>
      <Text style={{ color: C.onDarkMuted }}>{t('Real earnings only, from released escrow.')}</Text>
    </View>

    <View style={[s.card, { gap: 8 }]}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.h2}>{t('Verification')}</Text>
        <StatusChip status={verify} />
      </View>
      <DemoBadge item={profile} />
      <Text style={s.sub}>{t(VERIFY_COPY[verify])}</Text>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t('Available for jobs')}</Text>
          <Text style={s.sub}>{available ? t('Clients can match you to new jobs.') : t('You will not receive new job matches.')}</Text>
        </View>
        <Switch
          accessibilityLabel={t('Available for jobs')}
          value={!!available}
          disabled={busy || available === null || verify === 'pending' || verify === 'rejected'}
          onValueChange={toggleAvailable}
          trackColor={{ false: C.line, true: C.teal }}
          thumbColor={available ? C.gold : '#fff'}
        />
      </View>
    </View>

    <View style={s.row}>
      <Stat label="New requests" value={inbox.loading ? '…' : String(counts.newRequests)} />
      <Stat label="Active jobs" value={jobs.loading ? '…' : String(counts.activeJobs)} />
      <Stat label="Completed jobs" value={jobs.loading ? '…' : String(counts.completedJobs)} />
    </View>
    <View style={s.row}>
      <Stat label="Rating" value={reviews.loading ? '…' : rating.average != null ? `${rating.average} (${rating.count})` : t('No reviews yet')} />
      <Stat label="Profile views" value={pub.loading ? '…' : views != null ? String(views) : '—'} />
      <Stat label="Trust tier" value={String(trust.data?.data?.trust?.tier || trust.data?.data?.tier || '—')} />
    </View>

    <MenuRow icon="chatbubbles-outline" title="Messages" sub="Chats for your matched jobs" badge={unread} onPress={() => router.push('/messages')} />
    <MenuRow icon="briefcase-outline" title="Jobs" sub="Quote requests and active jobs" onPress={() => router.push('/jobs')} />
    <MenuRow icon="calendar-outline" title="Calendar" sub="Scheduled jobs, working hours, blocked dates" onPress={() => router.push('/calendar')} />
    <MenuRow icon="construct-outline" title="My services" sub="Catalogue bookings, opt-in and portfolio" onPress={() => router.push('/my-services')} />
    <MenuRow icon="create-outline" title="Edit artisan profile" onPress={() => router.push('/artisan-edit')} />
    <MenuRow icon="shield-checkmark-outline" title="Verification status" onPress={() => router.push('/artisan-verification')} />
    <MenuRow icon="star-outline" title="My reviews" onPress={() => router.push('/artisan-reviews')} />
    <MenuRow icon="stats-chart-outline" title="Performance" sub="Real counts, checklist and conflicts" onPress={() => router.push('/artisan-performance')} />
    <MenuRow icon="wallet-outline" title="Wallet" sub="Withdrawable credit, bank account and payouts" onPress={() => router.push('/wallet')} />
    <MenuRow icon="school-outline" title="Academy" onPress={() => router.push('/academy')} />
    <MenuRow icon="ribbon-outline" title="Artiva Pro" onPress={() => router.push('/pro')} />
    <FeeNote />
    <Async state={trust}><Text style={s.sub}>{t('Trust tier')}: {String(trust.data?.data?.trust?.tier || trust.data?.data?.tier || '—')}</Text></Async>
  </Page>;
}
