import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { C, naira } from '../src/lib/theme';
import { s, Page, Btn, Field, Chips, Empty, useApi, StatusChip, ConfirmSheet } from '../src/components/ui';
import { Hero, Section, Gate, KV, listOf, objOf, RecordCard, SelectList, ToggleRow, useAction, confirm, fmtDate } from '../src/components/all-pages-artisan';
import { api, enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';

// Team and business tools for an organisation (orgId param), on the
// all-pages business endpoints: team calendar, assign and reassign
// with reason, team availability, business services and locations.
// Permissions, settings, performance, earnings and transactions use
// the existing organisation endpoints. The server enforces roles on
// every request; assignment is blocked once escrow is held or a
// quote is accepted, and that message is shown as-is.
const TABS = ['Calendar', 'Assign', 'Availability', 'Services', 'Locations',
  'Permissions', 'Settings', 'Performance', 'Earnings', 'Transactions'];
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Team() {
  const router = useRouter();
  const params = useLocalSearchParams<any>();
  const [tab, setTab] = useState(TABS.includes(String(params.tab)) ? String(params.tab) : 'Calendar');
  const [orgId, setOrgId] = useState(params.orgId ? String(params.orgId) : '');
  const orgs = useApi(orgId ? null : '/api/organizations/mine');
  const orgList = listOf(orgs.data, ['organizations', 'items']);
  const base = orgId ? `/api/all-pages/business/${enc(orgId)}` : null;
  const { busy, run } = useAction();

  const calendar = useApi(base && (tab === 'Calendar' || tab === 'Assign') ? `${base}/team-calendar` : null);
  const members = useApi(orgId ? `/api/organizations/${enc(orgId)}/team` : null);
  const availability = useApi(base && tab === 'Availability' ? `${base}/availability` : null);
  const services = useApi(base && tab === 'Services' ? `${base}/services` : null);
  const locations = useApi(base && tab === 'Locations' ? `${base}/locations` : null);
  const org = useApi(orgId && (tab === 'Permissions' || tab === 'Settings') ? `/api/organizations/${enc(orgId)}` : null);
  const analytics = useApi(orgId && tab === 'Performance' ? `/api/organizations/${enc(orgId)}/analytics` : null);
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const statement = useApi(orgId && (tab === 'Earnings' || tab === 'Transactions')
    ? `/api/organizations/${enc(orgId)}/statement?month=${month}` : null);

  const cal = objOf(calendar.data, []);
  const events = Array.isArray(cal.events) ? cal.events : [];
  const unscheduled = Array.isArray(cal.unscheduled_jobs) ? cal.unscheduled_jobs : [];
  const teamList = Array.isArray(cal.team) ? cal.team : [];
  const memberList = listOf(members.data, ['members', 'team', 'items']);
  const memberOptions = (teamList.length ? teamList : memberList).map((m: any) => ({
    value: String(m.uid || m.id || ''),
    label: String(m.name || m.displayName || m.email || t('Team member')),
    sub: String(m.role || ''),
  })).filter((o: any) => o.value);
  const memberName = (uid: any) =>
    memberOptions.find((o: any) => o.value === String(uid))?.label || '';

  const [jobId, setJobId] = useState(params.jobId ? String(params.jobId) : '');
  const [assignee, setAssignee] = useState('');
  const [openJob, setOpenJob] = useState<any>(null);
  const [reassignTo, setReassignTo] = useState('');
  const [reassignReason, setReassignReason] = useState('');

  const [service, setService] = useState<any>({ id: '', name: '', trade: '', price: '', duration: '', description: '' });
  const [location, setLocation] = useState<any>({ id: '', name: '', address: '', area: '', city: '', is_primary: false });
  const serviceList = listOf(services.data, ['services', 'items']);
  const locationList = listOf(locations.data, ['locations', 'items']);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  // Own organisation availability editor (weekly windows + blocked dates).
  const availList = listOf(availability.data, ['availability', 'items']);
  const [days, setDays] = useState(DAY_KEYS.map(() => ({ enabled: false, start: '08:00', end: '18:00' })));
  const [blocked, setBlocked] = useState<string[]>([]);
  const [newBlocked, setNewBlocked] = useState('');
  const [availSeeded, setAvailSeeded] = useState(false);
  useEffect(() => {
    if (availability.data && !availSeeded) {
      const mine = availList.find((a: any) => a.configured) || availList[0];
      if (mine?.weekly) {
        setDays(DAY_KEYS.map((k) => {
          const w = Array.isArray(mine.weekly[k]) ? mine.weekly[k][0] : mine.weekly[k];
          return w ? { enabled: true, start: w.start || '08:00', end: w.end || '18:00' }
            : { enabled: false, start: '08:00', end: '18:00' };
        }));
      }
      if (Array.isArray(mine?.blocked_dates)) setBlocked(mine.blocked_dates);
      setAvailSeeded(true);
    }
  }, [availability.data]);

  if (!orgId) return <Page state={orgs}>
    <Stack.Screen options={{ title: t('Team and business') }} />
    <Hero eyebrow="Team" title="Choose your business"
      sub="Team calendar, assignments, availability, services, locations, permissions and earnings for your organisation." />
    <Gate state={orgs}>
      {orgList.length ? <SelectList value={orgId} onChange={(v: string) => setOrgId(v)}
        options={orgList.map((o: any) => ({ value: String(o.id), label: String(o.name || t('Organisation')),
          sub: [o.type, o.city].filter(Boolean).join(' - ') }))} />
        : <View style={{ gap: 12 }}>
            <Empty icon="people-outline" title="No organisation yet"
              sub="Create an organisation first, then manage its team here." />
            <Btn title="My organisations" onPress={() => router.push('/organizations' as any)} />
          </View>}
    </Gate>
  </Page>;

  const jobRow = (jb: any, assigned: boolean) => <View key={jb.id || jb.job_id} style={{ gap: 8 }}>
    <RecordCard item={jb} titleKeys={['title', 'trade']}
      subKeys={['trade', 'area', 'city']}
      right={jb.starts_at ? <Text style={s.sub}>{fmtDate(jb.starts_at)}</Text> : undefined}
      onPress={() => setOpenJob(openJob?.id === (jb.id || jb.job_id) ? null : jb)} />
    {openJob && (openJob.id || openJob.job_id) === (jb.id || jb.job_id) ? <View style={[s.card, { gap: 8 }]}>
      <Text style={s.h2}>{t('Team job detail')}</Text>
      <KV rows={[
        ['Job', jb.title || jb.trade || null],
        ['Assigned to', memberName(jb.artisan_id) || null],
        ['Status', jb.status ? String(jb.status).replace(/_/g, ' ') : null],
        ['Starts', jb.starts_at ? fmtDate(jb.starts_at) : null],
        ['Ends', jb.ends_at ? fmtDate(jb.ends_at) : null],
      ]} />
      <Btn ghost title="Open job"
        onPress={() => router.push({ pathname: '/job', params: { id: jb.job_id || jb.id } } as any)} />
      <Text style={s.label}>{t(assigned ? 'Reassign to' : 'Assign to')}</Text>
      <SelectList options={memberOptions} value={reassignTo} onChange={setReassignTo}
        emptyText="No team members found." />
      {assigned ? <Field label="Reason for reassigning (required, recorded on the job)"
        value={reassignReason} onChangeText={setReassignReason} multiline
        placeholder="For example: first artisan is unavailable" /> : null}
      <Btn title={assigned ? 'Reassign job' : 'Assign job'}
        disabled={!reassignTo || (assigned && !reassignReason.trim()) || busy === 'assignjob'}
        onPress={() => confirm(assigned ? 'Reassign this job?' : 'Assign this job?',
          'The server checks the member is a verified, available artisan and free for the slot. Assignment is blocked once payment is held in escrow or a quote is accepted.',
          () => run('assignjob', () => api(`${base}/${assigned ? 'reassign' : 'assign'}`, {
            method: 'POST',
            body: { job_id: jb.job_id || jb.id, artisan_id: reassignTo,
              reason: assigned ? reassignReason.trim() : undefined },
          }), assigned ? 'Job reassigned.' : 'Job assigned.',
          () => { setReassignReason(''); calendar.reload(); }))} />
    </View> : null}
  </View>;

  const orgData = objOf(org.data, ['organization', 'org']);
  const stmt = objOf(statement.data, ['statement']);
  const stmtRows = listOf(statement.data, ['rows', 'entries', 'transactions', 'items', 'jobs']);
  const perf = objOf(analytics.data, ['analytics', 'summary']);

  return <Page>
    <Stack.Screen options={{ title: t('Team and business') }} />
    <Hero eyebrow="Team and business" title="Run your team"
      sub="Calendar, assignments, availability, services, locations, permissions, performance and earnings in one place." />
    <Chips options={TABS} value={tab} onChange={setTab} />
    {cal.my_role ? <Text style={s.sub}>{t('Your role')}: {String(cal.my_role)}</Text> : null}

    {tab === 'Calendar' ? <Gate state={calendar}>
      <Section title="Team calendar" sub="Scheduled team jobs for the next two weeks, Africa/Lagos.">
        {teamList.length ? <View style={[s.card, { gap: 6 }]}>
          {teamList.map((m: any) => <View key={m.uid} style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{String(m.name || t('Team member'))}</Text>
            <Text style={s.sub}>{m.assigned_event_count ?? 0} {t('scheduled')}</Text>
          </View>)}
        </View> : null}
        {events.length ? events.map((e: any) => jobRow(e, !!e.artisan_id))
          : <Empty icon="calendar-outline" title="Nothing scheduled"
              sub="Team jobs will appear here once they are booked." />}
      </Section>
      <Section title="Unscheduled jobs">
        {unscheduled.length ? unscheduled.map((jb: any) => jobRow(jb, !!jb.artisan_id))
          : <Text style={s.sub}>{t('No unscheduled open jobs.')}</Text>}
      </Section>
      <Btn ghost title="My calendar" onPress={() => router.push('/calendar-detail' as any)} />
    </Gate> : null}

    {tab === 'Assign' ? <View style={{ gap: 12 }}>
      <Section title="Assign a team job"
        sub="The assignee must be an active member with a verified, available artisan profile, free for the slot.">
        <Field label="Job ID" value={jobId} onChangeText={setJobId} autoCapitalize="none"
          placeholder="Paste the organisation job ID" />
        <SelectList options={memberOptions} value={assignee} onChange={setAssignee}
          emptyText="No team members found for this organisation yet." />
        <Btn title="Assign job" disabled={!jobId.trim() || !assignee || busy === 'assign'}
          onPress={() => confirm('Assign this job?',
            'The team member will be notified. Assignment is blocked once payment is held in escrow or a quote is accepted.',
            () => run('assign', () => api(`${base}/assign`, { method: 'POST',
              body: { job_id: jobId.trim(), artisan_id: assignee } }),
              'Job assigned.', () => calendar.reload()))} />
      </Section>
      <Section title="Scheduled and unscheduled jobs"
        sub="Tap a job for detail, assign or reassign with a reason.">
        <Gate state={calendar}>
          {[...events, ...unscheduled].length
            ? [...events, ...unscheduled].map((jb: any) => jobRow(jb, !!jb.artisan_id))
            : <Empty icon="people-outline" title="No team jobs yet"
                sub="Organisation jobs will appear here for assignment." />}
        </Gate>
      </Section>
    </View> : null}

    {tab === 'Availability' ? <Gate state={availability}>
      <Section title="Team availability"
        sub="Organisation availability guides team scheduling. It does not change a member public Artiva availability.">
        {availList.length ? availList.map((a: any, i: number) =>
          <View key={a.member_uid || i} style={[s.card, { gap: 4 }]}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>
                {memberName(a.member_uid) || t('Team member')}</Text>
              <StatusChip status={a.configured ? 'active' : 'pending'}
                label={a.configured ? t('Configured') : t('Not set')} />
            </View>
            {a.source ? <Text style={s.sub}>{t('Source')}: {String(a.source).replace(/_/g, ' ')}</Text> : null}
            {Array.isArray(a.blocked_dates) && a.blocked_dates.length
              ? <Text style={s.sub}>{t('Blocked dates')}: {a.blocked_dates.join(', ')}</Text> : null}
          </View>)
          : <Empty icon="time-outline" title="No availability returned"
              sub="Team availability will appear here once members set working hours." />}
      </Section>
      <Section title="My organisation availability"
        sub="Weekly windows and blocked dates for team scheduling.">
        {days.map((d, i) => <View key={i} style={[s.row, { gap: 8 }]}>
          <Text style={{ width: 38, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t(DAY_LABELS[i])}</Text>
          <View style={{ flex: 1 }}>
            <ToggleRow label="Working" value={d.enabled}
              onChange={(v: boolean) => setDays(days.map((x, j) => j === i ? { ...x, enabled: v } : x))} />
          </View>
          <View style={{ width: 84 }}><Field value={d.start} editable={d.enabled} placeholder="08:00"
            onChangeText={(v: string) => setDays(days.map((x, j) => j === i ? { ...x, start: v } : x))} /></View>
          <View style={{ width: 84 }}><Field value={d.end} editable={d.enabled} placeholder="18:00"
            onChangeText={(v: string) => setDays(days.map((x, j) => j === i ? { ...x, end: v } : x))} /></View>
        </View>)}
        <Text style={s.h2}>{t('Blocked dates')}</Text>
        {blocked.length ? blocked.map((b) => <View key={b} style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-SemiBold', fontWeight: '600', color: C.ink }}>{b}</Text>
          <Btn ghost title="Remove" onPress={() => setBlocked(blocked.filter((x) => x !== b))} />
        </View>) : <Text style={s.sub}>{t('No blocked dates.')}</Text>}
        <Field label="Add blocked date (YYYY-MM-DD)" value={newBlocked} onChangeText={setNewBlocked}
          autoCapitalize="none" placeholder="2027-01-15" />
        <Btn ghost title="Add blocked date" disabled={!newBlocked.trim()}
          onPress={() => { setBlocked([...new Set([...blocked, newBlocked.trim()])].sort()); setNewBlocked(''); }} />
        <Btn title="Save my availability" disabled={busy === 'avail'}
          onPress={() => run('avail', () => api(`${base}/availability`, { method: 'PUT', body: {
            weekly: Object.fromEntries(DAY_KEYS.map((k, i) => [k,
              days[i].enabled ? [{ start: days[i].start, end: days[i].end }] : []])),
            blocked_dates: blocked,
          } }), 'Organisation availability saved.', () => availability.reload())} />
      </Section>
    </Gate> : null}

    {tab === 'Services' ? <View style={{ gap: 12 }}>
      <Section title="Business services"
        sub="Services your business offers. Price can be left empty for price on quotation.">
        <Gate state={services}>
          {serviceList.length ? serviceList.map((sv: any) => <View key={sv.id} style={{ gap: 8 }}>
            <RecordCard item={sv} subKeys={['trade', 'description', 'price_note']}
              onPress={() => setService({ id: sv.id, name: sv.name || '', trade: sv.trade || '',
                price: sv.price != null ? String(sv.price) : '',
                duration: sv.duration_minutes != null ? String(sv.duration_minutes) : '',
                description: sv.description || '' })} />
            <Btn ghost title="Archive service" onPress={() => setDeleteTarget({ kind: 'service', item: sv })} />
          </View>) : <Empty icon="construct-outline" title="No business services yet"
            sub="Add your first service below." />}
        </Gate>
      </Section>
      <Section title={service.id ? 'Edit service' : 'Add a service'}>
        <Field label="Service name" value={service.name}
          onChangeText={(v: string) => setService({ ...service, name: v })}
          placeholder="For example: Full house wiring" />
        <Field label="Trade" value={service.trade}
          onChangeText={(v: string) => setService({ ...service, trade: v })}
          placeholder="For example: Electricians" />
        <Field label="Price (NGN, empty for price on quotation)" value={service.price}
          keyboardType="numeric" onChangeText={(v: string) => setService({ ...service, price: v })} />
        <Field label="Duration (minutes, 15 to 1440, optional)" value={service.duration}
          keyboardType="numeric" onChangeText={(v: string) => setService({ ...service, duration: v })} />
        <Field label="Description (optional)" value={service.description} multiline
          onChangeText={(v: string) => setService({ ...service, description: v })} />
        <Btn title={service.id ? 'Save service' : 'Add service'}
          disabled={!service.name.trim() || !service.trade.trim() || busy === 'service'}
          onPress={() => run('service', () => api(
            service.id ? `${base}/services/${enc(service.id)}` : `${base}/services`,
            { method: service.id ? 'PATCH' : 'POST', body: {
              name: service.name.trim(), trade: service.trade.trim(),
              price_kobo: service.price ? Math.round(Number(service.price) * 100) : null,
              duration_minutes: service.duration ? Number(service.duration) : null,
              description: service.description.trim() || undefined } }),
            'Service saved.', () => {
              setService({ id: '', name: '', trade: '', price: '', duration: '', description: '' });
              services.reload(); })} />
        {service.id ? <Btn ghost title="Cancel editing"
          onPress={() => setService({ id: '', name: '', trade: '', price: '', duration: '', description: '' })} /> : null}
      </Section>
    </View> : null}

    {tab === 'Locations' ? <View style={{ gap: 12 }}>
      <Section title="Business locations" sub="Branches and service areas customers can book.">
        <Gate state={locations}>
          {locationList.length ? locationList.map((l: any) => <View key={l.id} style={{ gap: 8 }}>
            <RecordCard item={l} subKeys={['address', 'area', 'city']}
              right={l.is_primary ? <StatusChip status="active" label={t('Primary')} /> : undefined}
              onPress={() => setLocation({ id: l.id, name: l.name || '', address: l.address || '',
                area: l.area || '', city: l.city || '', is_primary: l.is_primary === true })} />
            <Btn ghost title="Archive location" onPress={() => setDeleteTarget({ kind: 'location', item: l })} />
          </View>) : <Empty icon="location-outline" title="No locations yet"
            sub="Add your first branch or service area below." />}
        </Gate>
      </Section>
      <Section title={location.id ? 'Edit location' : 'Add a location'}>
        <Field label="Location name" value={location.name}
          onChangeText={(v: string) => setLocation({ ...location, name: v })}
          placeholder="For example: Life Camp branch" />
        <Field label="Address" value={location.address}
          onChangeText={(v: string) => setLocation({ ...location, address: v })} />
        <Field label="Area" value={location.area}
          onChangeText={(v: string) => setLocation({ ...location, area: v })} />
        <Field label="City (required)" value={location.city}
          onChangeText={(v: string) => setLocation({ ...location, city: v })}
          placeholder="For example: Abuja" />
        <View style={s.card}>
          <ToggleRow label="Primary location" value={location.is_primary}
            onChange={(v: boolean) => setLocation({ ...location, is_primary: v })} />
        </View>
        <Btn title={location.id ? 'Save location' : 'Add location'}
          disabled={!location.name.trim() || !location.city.trim() || busy === 'location'}
          onPress={() => run('location', () => api(
            location.id ? `${base}/locations/${enc(location.id)}` : `${base}/locations`,
            { method: location.id ? 'PATCH' : 'POST', body: {
              name: location.name.trim(), address: location.address.trim() || undefined,
              area: location.area.trim() || undefined, city: location.city.trim(),
              is_primary: location.is_primary } }),
            'Location saved.', () => {
              setLocation({ id: '', name: '', address: '', area: '', city: '', is_primary: false });
              locations.reload(); })} />
        {location.id ? <Btn ghost title="Cancel editing"
          onPress={() => setLocation({ id: '', name: '', address: '', area: '', city: '', is_primary: false })} /> : null}
      </Section>
    </View> : null}

    {tab === 'Permissions' ? <Gate state={org}>
      <Section title="Team permissions"
        sub="Roles are enforced by the server on every request. Owners and admins manage members and roles in the organisation screen.">
        <KV rows={[
          ['Organisation', orgData.name || null],
          ['Your role', cal.my_role || orgData.my_role || orgData.role || null],
          ['Members', memberList.length || null],
        ]} />
        {memberList.length ? memberList.map((m: any) =>
          <RecordCard key={m.uid || m.id} item={m}
            titleKeys={['name', 'displayName', 'email']}
            right={m.role ? <StatusChip status={m.role} label={String(m.role)} /> : undefined} />)
          : <Text style={s.sub}>{t('No members returned.')}</Text>}
        <Btn title="Manage members and roles"
          onPress={() => router.push({ pathname: '/organization', params: { id: orgId } } as any)} />
      </Section>
    </Gate> : null}

    {tab === 'Settings' ? <Gate state={org}>
      <Section title="Business settings">
        <KV rows={[
          ['Organisation', orgData.name || null],
          ['Type', orgData.type || null],
          ['City', orgData.city || null],
          ['Contact email', orgData.contact_email || orgData.contactEmail || null],
          ['Contact phone', orgData.contact_phone || orgData.contactPhone || null],
          ['Status', orgData.status ? String(orgData.status).replace(/_/g, ' ') : null],
        ]} />
        <Text style={s.sub}>{t('Name, contact details, properties, approvals and invites are managed in the organisation screen, with the same server permissions.')}</Text>
        <Btn title="Open organisation settings"
          onPress={() => router.push({ pathname: '/organization', params: { id: orgId } } as any)} />
        <Btn ghost title="Subscriptions" onPress={() => router.push('/subscriptions' as any)} />
      </Section>
    </Gate> : null}

    {tab === 'Performance' ? <Gate state={analytics}>
      <Section title="Team performance" sub="Real organisation activity from the server.">
        <KV rows={[
          ['Total jobs', perf.total_jobs ?? perf.jobs_total ?? perf.jobs ?? null],
          ['Completed jobs', perf.completed_jobs ?? perf.completed ?? null],
          ['Active jobs', perf.active_jobs ?? perf.active ?? null],
          ['Average rating', perf.average_rating ?? perf.rating ?? null],
          ['Members', perf.members ?? perf.member_count ?? null],
        ]} />
        {listOf(analytics.data, ['members', 'items', 'by_member']).map((m: any, i: number) =>
          <RecordCard key={m.uid || m.id || i} item={m} />)}
        {perf.total_jobs == null && perf.completed_jobs == null
          && !listOf(analytics.data, ['members', 'items', 'by_member']).length
          ? <Empty icon="stats-chart-outline" title="No performance data yet"
              sub="Completed team jobs will build this record." /> : null}
      </Section>
    </Gate> : null}

    {tab === 'Earnings' ? <Gate state={statement}>
      <Section title="Business earnings" sub={`Statement month ${month}. Released amounts only are withdrawable, and bank payouts are currently paused.`}>
        <KV rows={[
          ['Total', stmt.total_kobo != null ? naira(stmt.total_kobo)
            : stmt.total != null ? naira(Math.round(Number(stmt.total) * 100)) : null],
          ['Released', stmt.released_kobo != null ? naira(stmt.released_kobo) : null],
          ['Pending', stmt.pending_kobo != null ? naira(stmt.pending_kobo) : null],
          ['Commission', stmt.commission_kobo != null ? naira(stmt.commission_kobo) : null],
          ['Jobs in statement', stmtRows.length || null],
        ]} />
        {stmtRows.slice(0, 20).map((r: any, i: number) =>
          <RecordCard key={r.id || i} item={r} />)}
        {!stmtRows.length ? <Empty icon="wallet-outline" title="No earnings this month"
          sub="Organisation job payments will appear in the monthly statement." /> : null}
      </Section>
      <Btn ghost title="Wallet and statement" onPress={() => router.push('/wallet-statement' as any)} />
    </Gate> : null}

    {tab === 'Transactions' ? <Gate state={statement}>
      <Section title="Business transactions" sub={`Statement month ${month}.`}>
        {stmtRows.length ? stmtRows.map((r: any, i: number) =>
          <RecordCard key={r.id || i} item={r}
            onPress={r.job_id || r.id ? () => router.push(
              { pathname: '/job', params: { id: r.job_id || r.id } } as any) : undefined} />)
          : <Empty icon="receipt-outline" title="No transactions this month"
              sub="Payments, commission and payouts for the business will appear here." />}
      </Section>
      <Btn ghost title="Full organisation statement"
        onPress={() => router.push({ pathname: '/organization', params: { id: orgId } } as any)} />
    </Gate> : null}

    <ConfirmSheet visible={!!deleteTarget}
      title={deleteTarget?.kind === 'service' ? 'Archive this service?' : 'Archive this location?'}
      body="Customers will no longer see it. Existing jobs keep their history."
      confirmLabel="Archive" destructive onCancel={() => setDeleteTarget(null)}
      onConfirm={() => { const target = deleteTarget; setDeleteTarget(null); if (!target) return;
        run('delete', () => api(`${base}/${target.kind === 'service' ? 'services' : 'locations'}/${enc(target.item.id)}`,
          { method: 'DELETE' }), 'Archived.',
          () => { services.reload(); locations.reload(); }); }} />
  </Page>;
}
