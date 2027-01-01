import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, asList, pick } from '../src/lib/theme';
import { s, Page, Btn, Field, Chips, Empty, useApi, StatusChip, ConfirmSheet } from '../src/components/ui';
import { Hero, Section, Gate, KV, listOf, objOf, RecordCard, useAction, fmtDate } from '../src/components/all-pages-artisan';
import { api, enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { calendarEvents, groupEventsByDate, lagosDateKey, weekKeys, monthGrid, addDaysKey } from '../src/lib/artisan';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// Dedicated calendar detail: day, week and month views over real
// scheduled jobs and recurring plans, appointment detail, blocked
// date ranges and holidays on /api/all-pages/calendar/*, conflict
// resolution by rescheduling in the job screen, and calendar
// settings through the real availability endpoint. Blocks and
// holidays stop matching for those days on the server.
export default function CalendarDetail() {
  const router = useRouter();
  const params = useLocalSearchParams<any>();
  const today = lagosDateKey(new Date().toISOString()) || '2027-01-01';
  const [view, setView] = useState(['Day', 'Week', 'Month'].includes(String(params.view)) ? String(params.view) : 'Day');
  const [selected, setSelected] = useState(params.date ? String(params.date).slice(0, 10) : today);
  const [cursor, setCursor] = useState(selected.slice(0, 7));
  const [openEvent, setOpenEvent] = useState<any>(null);
  const { busy, run } = useAction();

  const jobs = useApi('/api/jobs');
  const plans = useApi('/api/recurring-plans');
  const conflicts = useApi('/api/artisans/me/calendar-conflicts');
  const blocks = useApi('/api/all-pages/calendar/block-ranges');
  const holidays = useApi('/api/all-pages/calendar/holidays');
  const settings = useApi('/api/artisans/me/availability');
  const apptId = params.appointmentId || params.jobId;
  const appt = useApi(apptId ? `/api/jobs/${enc(String(apptId))}` : null);
  const apptJob = objOf(appt.data, ['job']);

  const events = useMemo(() => calendarEvents(
    asList(jobs.data?.data?.jobs || jobs.data?.data || jobs.data),
    asList(plans.data?.data?.plans || plans.data?.data || plans.data),
  ), [jobs.data, plans.data]);
  const byDate = useMemo(() => groupEventsByDate(events), [events]);
  const [cy, cm] = cursor.split('-').map(Number);
  const blockList = listOf(blocks.data, ['block_ranges', 'blocks', 'items']);
  const holidayList = listOf(holidays.data, ['holidays', 'items']);
  const conflictList = listOf(conflicts.data, ['conflicts', 'items']);
  const blockedKeys = new Set(blockList.flatMap((b: any) => [String(b.start_date || '').slice(0,10), String(b.end_date || '').slice(0,10)]));
  const holidayKeys = new Set(holidayList.flatMap((h: any) => [String(h.start_date || h.date || '').slice(0,10), String(h.end_date || '').slice(0,10)]));

  const [block, setBlock] = useState({ title: '', start_date: selected, end_date: selected, note: '' });
  const [holiday, setHoliday] = useState({ name: '', start_date: selected, end_date: selected });
  const [deleteBlock, setDeleteBlock] = useState<any>(null);
  const [deleteHoliday, setDeleteHoliday] = useState<any>(null);

  const moveMonth = (delta: number) => {
    const d = new Date(Date.UTC(cy, cm - 1 + delta, 1));
    setCursor(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };
  const dayCell = (key: string | null) => {
    if (!key) return <View style={{ flex: 1, aspectRatio: 1 }} />;
    const has = (byDate[key] || []).length;
    const isSel = key === selected;
    const isOff = blockedKeys.has(key) || holidayKeys.has(key);
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={key}
      onPress={() => { setSelected(key); setBlock({ ...block, start_date: key, end_date: key }); setHoliday({ ...holiday, start_date: key, end_date: key }); }}
      style={{ flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 12,
        backgroundColor: isSel ? C.teal : isOff ? C.goldSoft : 'transparent',
        borderWidth: key === today ? 2 : 0, borderColor: C.gold }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: isSel ? '#fff' : C.ink }}>{Number(key.slice(8))}</Text>
      {has ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: isSel ? C.gold : C.teal }} /> : null}
    </Pressable>;
  };
  const eventCard = (e: any) => <View key={e.id} style={{ gap: 8 }}>
    <Pressable accessibilityRole="button" style={s.card}
      onPress={() => setOpenEvent(openEvent?.id === e.id ? null : e)}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1 }}>{e.title}</Text>
        <StatusChip status={e.status} />
      </View>
      <Text style={s.sub}>{[e.kind === 'recurring' ? t('Recurring visit') : t('Job'), e.date, e.time]
        .filter(Boolean).join(' - ')}</Text>
    </Pressable>
    {openEvent?.id === e.id ? <View style={[s.card, { gap: 8 }]}>
      <Text style={s.h2}>{t('Appointment detail')}</Text>
      <KV rows={[
        ['Title', e.title], ['Date', e.date], ['Time', e.time || null],
        ['Type', e.kind === 'recurring' ? t('Recurring visit') : t('Job')],
        ['Status', e.status ? String(e.status).replace(/_/g, ' ') : null],
      ]} />
      {e.kind === 'job' && e.jobId ? <>
        <Btn title="Open job" onPress={() => router.push({ pathname: '/job', params: { id: e.jobId } } as any)} />
        <Btn ghost title="Chat" onPress={() => router.push({ pathname: '/chat', params: { jobId: e.jobId } } as any)} />
        <Btn ghost title="Reschedule in job screen"
          onPress={() => router.push({ pathname: '/job', params: { id: e.jobId } } as any)} />
      </> : <Btn ghost title="Open recurring plans" onPress={() => router.push('/recurring' as any)} />}
    </View> : null}
  </View>;

  const notYet = {
    notYetTitle: 'Calendar tools are not live yet',
    notYetSub: 'This calendar section has not launched on the server yet. Your scheduled jobs above are real and unchanged.',
  };

  return <Page state={jobs}>
    <Stack.Screen options={{ title: t('Calendar detail') }} />
    <Hero eyebrow="Calendar" title="Your schedule"
      sub="Day, week and month views of real bookings. Times are Africa/Lagos. Gold days are blocked or holidays." />
    <Chips options={['Day', 'Week', 'Month']} value={view} onChange={setView} />

    {apptId ? <Gate state={appt}>
      <View style={[s.card, { borderTopWidth: 6, borderTopColor: C.gold, gap: 6 }]}>
        <Text style={s.h2}>{String(pick(apptJob, ['title', 'trade'], t('Appointment')))}</Text>
        {apptJob.scheduled_for ? <Text style={s.sub}>{fmtDate(apptJob.scheduled_for)}</Text> : null}
        {apptJob.status ? <StatusChip status={apptJob.status} /> : null}
        <Btn ghost title="Open job" onPress={() => router.push({ pathname: '/job', params: { id: apptId } } as any)} />
      </View>
    </Gate> : null}

    {view === 'Month' ? <View style={s.card}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Pressable accessibilityLabel={t('Previous month')} onPress={() => moveMonth(-1)}>
          <Ionicons name="chevron-back" size={22} color={C.teal} /></Pressable>
        <Text style={s.h2}>{t(MONTH_NAMES[cm - 1])} {cy}</Text>
        <Pressable accessibilityLabel={t('Next month')} onPress={() => moveMonth(1)}>
          <Ionicons name="chevron-forward" size={22} color={C.teal} /></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>{DAY_NAMES.map((d) =>
        <Text key={d} style={{ flex: 1, textAlign: 'center', color: C.muted, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', fontSize: 12 }}>{t(d)}</Text>)}</View>
      {monthGrid(cy, cm).map((row, i) =>
        <View key={i} style={{ flexDirection: 'row' }}>{row.map((k, j) =>
          <React.Fragment key={j}>{dayCell(k)}</React.Fragment>)}</View>)}
    </View> : null}

    {view === 'Week' ? <View style={s.card}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Pressable accessibilityLabel={t('Previous week')} onPress={() => setSelected(addDaysKey(selected, -7))}>
          <Ionicons name="chevron-back" size={22} color={C.teal} /></Pressable>
        <Text style={s.h2}>{weekKeys(selected)[0]} {t('to')} {weekKeys(selected)[6]}</Text>
        <Pressable accessibilityLabel={t('Next week')} onPress={() => setSelected(addDaysKey(selected, 7))}>
          <Ionicons name="chevron-forward" size={22} color={C.teal} /></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>{weekKeys(selected).map((k) => dayCell(k))}</View>
    </View> : null}

    {view === 'Day' ? <View style={[s.row, { justifyContent: 'space-between' }]}>
      <Pressable accessibilityLabel={t('Previous day')} onPress={() => setSelected(addDaysKey(selected, -1))}>
        <Ionicons name="chevron-back" size={24} color={C.teal} /></Pressable>
      <Text style={s.h2}>{selected}</Text>
      <Pressable accessibilityLabel={t('Next day')} onPress={() => setSelected(addDaysKey(selected, 1))}>
        <Ionicons name="chevron-forward" size={24} color={C.teal} /></Pressable>
    </View> : null}

    <Section title={view === 'Week' ? 'Appointments this week' : 'Appointments'}
      sub={view === 'Week' ? undefined : selected}>
      <Gate state={jobs}>
        {(view === 'Week' ? weekKeys(selected).flatMap((k) => byDate[k] || []) : byDate[selected] || []).length
          ? (view === 'Week' ? weekKeys(selected).flatMap((k) => byDate[k] || []) : byDate[selected] || []).map(eventCard)
          : <Empty icon="calendar-outline" title="No appointments"
              sub="Scheduled jobs and recurring visits will appear here." />}
      </Gate>
    </Section>

    <Section title="Schedule conflicts"
      sub="Overlapping bookings the server found. Resolve each one by rescheduling in the job screen, where the client approves the new time.">
      <Gate state={conflicts}>
        {conflictList.length ? conflictList.map((c: any, i: number) =>
          <View key={c.id || i} style={[s.card, { gap: 8, borderColor: C.gold }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>
              {String(c.title || c.message || t('Overlapping bookings'))}</Text>
            {c.description || c.detail ? <Text style={s.sub}>{String(c.description || c.detail)}</Text> : null}
            {(Array.isArray(c.jobs) ? c.jobs : []).map((jb: any, k: number) =>
              <Text key={k} style={s.sub}>- {String(jb.title || jb.trade || jb.id)}
                {jb.scheduled_for ? ` - ${fmtDate(jb.scheduled_for)}` : ''}</Text>)}
            {(Array.isArray(c.jobs) ? c.jobs : []).map((jb: any, k: number) =>
              <Btn key={k} ghost title="Open job to reschedule"
                onPress={() => router.push({ pathname: '/job', params: { id: jb.id || jb.job_id } } as any)} />)}
            <Text style={s.sub}>{t('Resolve by rescheduling one booking in its job screen. The client approves the new time there, and paid escrow is never cancelled silently.')}</Text>
          </View>)
          : <Empty icon="checkmark-circle-outline" title="No conflicts"
              sub="Your bookings do not overlap." />}
      </Gate>
    </Section>

    <Section title="Block time ranges"
      sub="Block a date range so matching stops for those days. Existing bookings are not cancelled by a block.">
      <Gate state={blocks} {...notYet}>
        {blockList.length ? blockList.map((b: any) => <View key={b.id} style={{ gap: 8 }}>
          <RecordCard item={b} titleKeys={['title']}
            subKeys={['note']}
            right={<Text style={s.sub}>{b.start_date}{b.end_date && b.end_date !== b.start_date ? ` ${t('to')} ${b.end_date}` : ''}</Text>} />
          <Btn ghost title="Remove block" onPress={() => setDeleteBlock(b)} />
        </View>) : <Text style={s.sub}>{t('No blocked ranges.')}</Text>}
      </Gate>
      <Field label="Block title" value={block.title}
        onChangeText={(v: string) => setBlock({ ...block, title: v })}
        placeholder="For example: Family event" />
      <View style={[s.row, { gap: 10 }]}>
        <View style={{ flex: 1 }}><Field label="From date (YYYY-MM-DD)" value={block.start_date}
          autoCapitalize="none" onChangeText={(v: string) => setBlock({ ...block, start_date: v })}
          placeholder="2027-01-15" /></View>
        <View style={{ flex: 1 }}><Field label="To date (YYYY-MM-DD)" value={block.end_date}
          autoCapitalize="none" onChangeText={(v: string) => setBlock({ ...block, end_date: v })}
          placeholder="2027-01-16" /></View>
      </View>
      <Field label="Note (optional)" value={block.note}
        onChangeText={(v: string) => setBlock({ ...block, note: v })} />
      <Btn title="Block these dates" disabled={!block.start_date || busy === 'block'}
        onPress={() => run('block', () => api('/api/all-pages/calendar/block-ranges', { method: 'POST',
          body: { title: block.title.trim() || undefined, start_date: block.start_date,
            end_date: block.end_date || block.start_date, note: block.note.trim() || undefined } }),
          'Dates blocked. Matching stops for those days.', () => blocks.reload())} />
    </Section>

    <Section title="Holidays"
      sub="Days you are closed. These are holidays you add yourself; Artiva does not publish an official public holiday list here, so no dates are invented.">
      <Gate state={holidays} {...notYet}>
        {holidayList.length ? holidayList.map((h: any) => <View key={h.id} style={{ gap: 8 }}>
          <RecordCard item={h} titleKeys={['title']} subKeys={['note']}
            right={<Text style={s.sub}>{h.start_date || h.date}{h.end_date && h.end_date !== h.start_date ? ` ${t('to')} ${h.end_date}` : ''}</Text>} />
          <Btn ghost title="Remove holiday" onPress={() => setDeleteHoliday(h)} />
        </View>) : <Text style={s.sub}>{t('No holidays set.')}</Text>}
      </Gate>
      <Field label="Holiday name" value={holiday.name}
        onChangeText={(v: string) => setHoliday({ ...holiday, name: v })}
        placeholder="For example: New Year break" />
      <View style={[s.row, { gap: 10 }]}>
        <View style={{ flex: 1 }}><Field label="From date (YYYY-MM-DD)" value={holiday.start_date}
          autoCapitalize="none" onChangeText={(v: string) => setHoliday({ ...holiday, start_date: v })}
          placeholder="2027-01-01" /></View>
        <View style={{ flex: 1 }}><Field label="To date (YYYY-MM-DD)" value={holiday.end_date}
          autoCapitalize="none" onChangeText={(v: string) => setHoliday({ ...holiday, end_date: v })}
          placeholder="2027-01-02" /></View>
      </View>
      <Btn title="Add holiday" disabled={!holiday.start_date || busy === 'holiday'}
        onPress={() => run('holiday', () => api('/api/all-pages/calendar/holidays', { method: 'POST',
          body: { title: holiday.name.trim() || undefined, start_date: holiday.start_date,
            end_date: holiday.end_date || holiday.start_date } }),
          'Holiday added. Matching stops for those days.',
          () => { setHoliday({ ...holiday, name: '' }); holidays.reload(); })} />
    </Section>

    <Section title="Calendar settings"
      sub="Working hours and blocked dates are saved in the calendar tab and honoured by matching.">
      <Gate state={settings}>
        {(() => { const a = objOf(settings.data, ['availability']);
          const blockedDates = a.blockedDates || a.blocked_dates || [];
          return <KV rows={[
            ['Timezone', 'Africa/Lagos'],
            ['Working hours set', a.configured != null ? (a.configured ? t('Yes') : t('Not yet')) : null],
            ['Blocked dates', Array.isArray(blockedDates) && blockedDates.length ? blockedDates.join(', ') : null],
          ]} />; })()}
      </Gate>
      <Btn title="Working hours and blocked dates"
        onPress={() => router.push('/calendar' as any)} />
      <Btn ghost title="Notification settings" onPress={() => router.push('/settings' as any)} />
    </Section>

    <ConfirmSheet visible={!!deleteBlock} title="Remove this block?"
      body="Matching will be able to book you on these dates again."
      confirmLabel="Remove block" destructive onCancel={() => setDeleteBlock(null)}
      onConfirm={() => { const b = deleteBlock; setDeleteBlock(null);
        if (b) run('delblock', () => api(`/api/all-pages/calendar/block-ranges/${enc(b.id)}`,
          { method: 'DELETE' }), 'Block removed.', () => blocks.reload()); }} />
    <ConfirmSheet visible={!!deleteHoliday} title="Remove this holiday?"
      body="Customers will be able to book you on this day again."
      confirmLabel="Remove holiday" destructive onCancel={() => setDeleteHoliday(null)}
      onConfirm={() => { const h = deleteHoliday; setDeleteHoliday(null);
        if (h) run('delholiday', () => api(`/api/all-pages/calendar/holidays/${enc(h.id)}`,
          { method: 'DELETE' }), 'Holiday removed.', () => holidays.reload()); }} />
  </Page>;
}
