import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, Switch, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, asList } from '../lib/theme';
import { s, Page, Async, Empty, Btn, Field, Chips, useApi, StatusChip } from './ui';
import { t } from '../lib/i18n';
import { api } from '../lib/api';
import { CalendarConflictsSection } from './batch10';
import {
  calendarEvents, groupEventsByDate, lagosDateKey, weekKeys, monthGrid,
  addDaysKey, validateAvailability, availabilityPayload, daysFromAvailability, DayWindow,
} from '../lib/artisan';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Calendar from real scheduled jobs + recurring plans, plus working
// hours and blocked dates saved through the availability endpoint.
// The backend rejects conflicting bookings with 409; that message is
// shown as-is, never hidden.
export default function ArtisanCalendar() {
  const router = useRouter();
  const jobs = useApi('/api/jobs');
  const plans = useApi('/api/recurring-plans');
  const avail = useApi('/api/artisans/me/availability');
  const today = lagosDateKey(new Date().toISOString()) || '2027-01-01';
  const [view, setView] = useState('Month');
  const [selected, setSelected] = useState(today);
  const [cursor, setCursor] = useState(today.slice(0, 7)); // YYYY-MM
  const [days, setDays] = useState<DayWindow[]>(() => daysFromAvailability(null));
  const [blocked, setBlocked] = useState<string[]>([]);
  const [newBlocked, setNewBlocked] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadedAvail, setLoadedAvail] = useState(false);

  useEffect(() => {
    const a = avail.data?.data?.availability || avail.data?.data;
    if (a && !loadedAvail) {
      setDays(daysFromAvailability(a));
      setBlocked(Array.isArray(a.blockedDates) ? a.blockedDates : (a.blocked_dates || []));
      setLoadedAvail(true);
    }
  }, [avail.data]);

  const events = useMemo(() => calendarEvents(
    asList(jobs.data?.data?.jobs || jobs.data?.data || jobs.data),
    asList(plans.data?.data?.plans || plans.data?.data || plans.data),
  ), [jobs.data, plans.data]);
  const byDate = useMemo(() => groupEventsByDate(events), [events]);
  const [cy, cm] = cursor.split('-').map(Number);

  const moveMonth = (delta: number) => {
    const d = new Date(Date.UTC(cy, cm - 1 + delta, 1));
    setCursor(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const dayCell = (key: string | null) => {
    if (!key) return <View style={{ flex: 1, aspectRatio: 1 }} />;
    const has = (byDate[key] || []).length;
    const isSel = key === selected;
    const isBlocked = blocked.includes(key);
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={key}
      onPress={() => { setSelected(key); }}
      style={{ flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 12,
        backgroundColor: isSel ? C.teal : isBlocked ? C.goldSoft : 'transparent',
        borderWidth: key === today ? 2 : 0, borderColor: C.gold }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: isSel ? '#fff' : C.ink }}>{Number(key.slice(8))}</Text>
      {has ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: isSel ? C.gold : C.teal }} /> : null}
    </Pressable>;
  };

  const selectedEvents = byDate[selected] || [];
  const saveAvailability = async () => {
    const problem = validateAvailability(days, blocked);
    if (problem) { Alert.alert(t('Working hours'), t(problem)); return; }
    setBusy(true);
    try {
      await api('/api/artisans/me/availability', { method: 'PATCH', body: availabilityPayload(days, blocked) });
      Alert.alert(t('Working hours'), t('Availability schedule updated'));
      avail.reload();
    } catch (e: any) {
      Alert.alert(t('Working hours'), e?.status === 409
        ? `${t('Schedule conflict')}: ${e.message}`
        : (e.message || t('Could not save working hours.')));
    }
    setBusy(false);
  };

  return <Page state={jobs}>
    <Text style={[s.h1, { marginTop: 8 }]}>{t('Calendar')}</Text>
    <CalendarConflictsSection />
    <Chips options={['Month', 'Week', 'Day']} value={view} onChange={setView} />

    {view === 'Month' ? <View style={s.card}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Pressable accessibilityLabel={t('Previous month')} onPress={() => moveMonth(-1)}><Ionicons name="chevron-back" size={22} color={C.teal} /></Pressable>
        <Text style={s.h2}>{t(MONTH_NAMES[cm - 1])} {cy}</Text>
        <Pressable accessibilityLabel={t('Next month')} onPress={() => moveMonth(1)}><Ionicons name="chevron-forward" size={22} color={C.teal} /></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>{DAY_NAMES.map((d) => <Text key={d} style={{ flex: 1, textAlign: 'center', color: C.muted, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', fontSize: 12 }}>{t(d)}</Text>)}</View>
      {monthGrid(cy, cm).map((row, i) => <View key={i} style={{ flexDirection: 'row' }}>{row.map((k, j) => <React.Fragment key={j}>{dayCell(k)}</React.Fragment>)}</View>)}
      <Text style={s.sub}>{t('Gold days are blocked dates. Dots mark scheduled jobs.')}</Text>
    </View> : null}

    {view === 'Week' ? <View style={s.card}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Pressable accessibilityLabel={t('Previous week')} onPress={() => setSelected(addDaysKey(selected, -7))}><Ionicons name="chevron-back" size={22} color={C.teal} /></Pressable>
        <Text style={s.h2}>{weekKeys(selected)[0]} – {weekKeys(selected)[6]}</Text>
        <Pressable accessibilityLabel={t('Next week')} onPress={() => setSelected(addDaysKey(selected, 7))}><Ionicons name="chevron-forward" size={22} color={C.teal} /></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>{weekKeys(selected).map((k) => dayCell(k))}</View>
    </View> : null}

    <Text style={s.h2}>{selected}{blocked.includes(selected) ? ` · ${t('Blocked date')}` : ''}</Text>
    <Async state={jobs}>
      {selectedEvents.length ? selectedEvents.map((e) => (
        <Pressable key={e.id} accessibilityRole="button" style={s.card}
          onPress={() => e.kind === 'job' && e.jobId
            ? router.push({ pathname: '/job', params: { id: e.jobId } })
            : router.push('/recurring')}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1 }}>{e.title}</Text>
            <StatusChip status={e.status} />
          </View>
          <Text style={s.sub}>{[e.kind === 'recurring' ? t('Recurring visit') : t('Job'), e.time].filter(Boolean).join(' · ')}</Text>
        </Pressable>
      )) : <Empty icon="calendar-outline" title="No appointments this day" sub="Scheduled jobs and recurring visits will appear here." />}
    </Async>

    <View style={[s.card, { gap: 10 }]}>
      <Text style={s.h2}>{t('Working hours')}</Text>
      <Text style={s.sub}>{t('Jobs outside these hours cannot be booked with you. Times are Africa/Lagos.')}</Text>
      {days.map((d, i) => (
        <View key={i} style={[s.row, { gap: 8 }]}>
          <Text style={{ width: 38, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t(DAY_NAMES[i])}</Text>
          <Switch accessibilityLabel={`${t(DAY_NAMES[i])} ${t('working')}`} value={d.enabled}
            onValueChange={(v) => setDays(days.map((x, j) => (j === i ? { ...x, enabled: v } : x)))}
            trackColor={{ false: C.line, true: C.teal }} thumbColor={d.enabled ? C.gold : '#fff'} />
          <View style={{ flex: 1 }}><Field value={d.start} editable={d.enabled} placeholder="08:00"
            onChangeText={(v: string) => setDays(days.map((x, j) => (j === i ? { ...x, start: v } : x)))} /></View>
          <Text style={s.sub}>–</Text>
          <View style={{ flex: 1 }}><Field value={d.end} editable={d.enabled} placeholder="18:00"
            onChangeText={(v: string) => setDays(days.map((x, j) => (j === i ? { ...x, end: v } : x)))} /></View>
        </View>
      ))}
      <Text style={s.h2}>{t('Blocked dates')}</Text>
      {blocked.length ? blocked.map((b) => (
        <View key={b} style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-SemiBold', fontWeight: '600', color: C.ink }}>{b}</Text>
          <Pressable accessibilityRole="button" onPress={() => setBlocked(blocked.filter((x) => x !== b))}>
            <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Remove')}</Text>
          </Pressable>
        </View>
      )) : <Text style={s.sub}>{t('No blocked dates.')}</Text>}
      <Field label="Add blocked date (YYYY-MM-DD)" value={newBlocked} onChangeText={setNewBlocked} placeholder="2027-01-15" />
      <Btn ghost title="Add blocked date" disabled={!newBlocked.trim()}
        onPress={() => { setBlocked([...new Set([...blocked, newBlocked.trim()])].sort()); setNewBlocked(''); }} />
      <Btn title="Save working hours" disabled={busy} onPress={saveAvailability} />
    </View>
  </Page>;
}
