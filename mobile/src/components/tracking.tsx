import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Alert, Linking, Share, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { JobMap } from './job-map';
import { C, pick } from '../lib/theme';
import { s, Btn, Field, useApi } from './ui';
import { api, enc, API } from '../lib/api';
import { useAuth } from '../lib/auth';
import { t } from '../lib/i18n';
import {
  trackingView, jobDestination, etaEstimate, isFreshLocation,
  formatDistanceKm, mapsUrl, validCoords,
} from '../lib/rules';

// Live Job Tracking (mockup screen 19): exact five-step stepper plus
// honest extras from the real safety backend. Arrival code is shown to
// the client only once escrow is HELD (backend decides, code is null
// otherwise). Live location shows only fresh, consented coordinates;
// distance/ETA are straight-line estimates from real coordinates and
// labelled as such. Map (react-native-maps) shows only real coordinates.
// Sharing ON (Batch 6): consent first, foreground permission only (no
// background location), throttled pings while this screen is open on an
// active job, stopped on unmount / job end / Stop button.
function fmtWhen(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('en-NG', {
    weekday: 'short', day: 'numeric', month: 'short',
    hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos',
  });
}

export function TrackingPanel({ job, jobId, onChanged }: { job: any; jobId: string; onChanged?: () => void }) {
  const router = useRouter();
  const { user } = useAuth();
  const safety = useApi(jobId ? `/api/safety/jobs/${enc(jobId)}` : null);
  const artisanId = job?.artisanId || job?.artisan_id;
  const artisan = useApi(artisanId ? `/api/artisans/${enc(artisanId)}` : null);
  const [busy, setBusy] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [sharing, setSharing] = useState(false);
  const watchRef = useRef<any>(null);
  const lastPingRef = useRef(0);

  const sd = safety.data?.data || safety.data || {};
  const role = sd.role || (user && job?.clientId === user.uid ? 'client'
    : user && artisanId === user.uid ? 'artisan' : null);
  const view = trackingView(job, sd);
  const a = artisan.data?.data?.artisan || artisan.data?.artisan || artisan.data?.data || artisan.data || {};
  const artisanName = pick(a, ['name', 'displayName', 'fullName'], '');
  const scheduled = job?.scheduled_for || job?.scheduledFor;
  const loc = sd.location || {};
  const counterLoc = loc.counterparty_location;
  const fresh = isFreshLocation(counterLoc);
  const dest = jobDestination(job);
  const eta = fresh ? etaEstimate(counterLoc, dest) : null;
  const active = ['matched', 'in_progress'].includes(String(job?.status || '').toLowerCase());
  const links = (Array.isArray(sd.share_links) ? sd.share_links : [])
    .filter((l: any) => !l.revoked && !l.expired);

  const run = async (key: string, fn: () => Promise<any>, okMsg?: string) => {
    setBusy(key);
    try {
      const res = await fn();
      safety.reload(); onChanged?.();
      if (okMsg) Alert.alert(t('Done'), t(okMsg));
      return res;
    } catch (e: any) {
      Alert.alert(t('Could not complete'), e?.message || t('Please try again.'));
      return null;
    } finally { setBusy(''); }
  };

  const stopWatch = () => {
    try { watchRef.current?.remove(); } catch { /* already gone */ }
    watchRef.current = null;
  };
  const startWatch = async () => {
    stopWatch();
    watchRef.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 20000, distanceInterval: 25 },
      (pos) => {
        const nowMs = Date.now();
        if (nowMs - lastPingRef.current < 20000) return;
        lastPingRef.current = nowMs;
        api(`/api/safety/jobs/${enc(jobId)}/location/ping`, {
          method: 'POST',
          body: { location: { lat: pos.coords.latitude, lng: pos.coords.longitude } },
        }).then(() => safety.reload()).catch(() => {});
      },
    );
  };
  const turnSharingOn = () => {
    Alert.alert(t('Share your location for this job?'),
      t('Only the other person on this job sees it, only while the job is active. It stops when you tap Stop, leave this screen, or the job ends. Artiva never tracks you in the background.'),
      [
        { text: t('Not now'), style: 'cancel' },
        { text: t('Share location'), onPress: async () => {
          const perm = await Location.requestForegroundPermissionsAsync();
          if (!perm.granted) {
            Alert.alert(t('Location permission'),
              t('Location permission is off for Artiva. You can allow it in your phone settings. The job continues without live location.'));
            return;
          }
          const res = await run('locon', () => api(`/api/safety/jobs/${enc(jobId)}/location/sharing`,
            { method: 'POST', body: { sharing: true } }));
          if (res) { setSharing(true); startWatch().catch(() => {}); }
        } },
      ]);
  };
  const turnSharingOff = async () => {
    stopWatch(); setSharing(false);
    await run('locoff', () => api(`/api/safety/jobs/${enc(jobId)}/location/sharing`,
      { method: 'POST', body: { sharing: false } }), 'Location sharing stopped.');
  };
  // Resume the watch if sharing was already on; stop everything when the
  // job ends or the screen unmounts (server window also expires it).
  const mySharing = sharing || loc.my_sharing === true;
  useEffect(() => {
    if (mySharing && active && !watchRef.current) {
      Location.getForegroundPermissionsAsync()
        .then((p) => { if (p.granted) startWatch().catch(() => {}); })
        .catch(() => {});
    }
    if (!active) stopWatch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mySharing, active]);
  useEffect(() => () => stopWatch(), []);

  return (
    <View style={{ gap: 12 }}>
      <Text style={s.h2}>{t('Live Job Tracking')}</Text>

      {artisanId ? (
        <View style={[s.card, s.row]}>
          <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="person-outline" size={24} color={C.tealDark} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={[s.row, { gap: 8 }]}>
              <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>
                {artisanName || t('Your artisan')}
              </Text>
            </View>
            <Text style={s.sub}>{String(pick(a, ['trade', 'category'], job?.trade || ''))}</Text>
            {scheduled
              ? <Text style={s.sub}>{t('Scheduled')}: {fmtWhen(scheduled)}</Text>
              : <Text style={s.sub}>{t('As soon as possible')}</Text>}
          </View>
          <Pressable onPress={() => router.push({ pathname: '/chat', params: { jobId } })}>
            <Ionicons name="chatbubbles-outline" size={26} color={C.teal} />
          </Pressable>
        </View>
      ) : (
        <View style={s.card}>
          <Text style={s.sub}>{t('No artisan matched yet. Tracking starts once an artisan is matched.')}</Text>
          {scheduled ? <Text style={s.sub}>{t('Scheduled')}: {fmtWhen(scheduled)}</Text> : null}
        </View>
      )}

      <View style={s.card}>
        {view.steps.map((step, i) => (
          <View key={step.label} style={[s.row, { alignItems: 'flex-start', paddingVertical: 5 }]}>
            <View style={{ alignItems: 'center', width: 22 }}>
              <Ionicons
                name={step.state === 'done' ? 'checkmark-circle' : step.state === 'current' ? 'radio-button-on' : 'radio-button-off'}
                size={20}
                color={step.state === 'todo' ? C.muted : C.teal}
              />
              {i < view.steps.length - 1
                ? <View style={{ width: 2, height: 18, backgroundColor: step.state === 'done' ? C.teal : C.line }} />
                : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{
                color: step.state === 'todo' ? C.muted : C.ink,
                fontWeight: step.state === 'current' ? '800' : '600',
              }}>{t(step.label)}</Text>
              {step.at ? <Text style={s.sub}>{fmtWhen(step.at)}</Text> : null}
            </View>
          </View>
        ))}
        {view.cancelled ? <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('This job was cancelled.')}</Text> : null}
        {view.disputed ? <Text style={{ color: C.amber, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('This job is in dispute. Payment stays protected while it is reviewed.')}</Text> : null}
      </View>

      {/* Arrival code: client sees it only when escrow is HELD. */}
      {role === 'client' && sd.arrival?.code ? (
        <View style={[s.card, { borderColor: C.gold, borderWidth: 1.5, alignItems: 'center' }]}>
          <Text style={s.label}>{t('Arrival code')}</Text>
          <Text style={{ fontSize: 36, fontFamily: 'Outfit-ExtraBold', fontWeight: '900', letterSpacing: 8, color: C.ink }}>{sd.arrival.code}</Text>
          <Text style={[s.sub, { textAlign: 'center' }]}>
            {t('Show this code to the artisan only when they have arrived. They enter it to confirm arrival.')}
          </Text>
          <Btn ghost title="Get a new code" disabled={busy === 'rotate'}
            onPress={() => run('rotate', () => api(`/api/safety/jobs/${enc(jobId)}/arrival-code/rotate`, { method: 'POST', body: {} }))} />
        </View>
      ) : null}
      {role === 'client' && active && !sd.arrival?.code && !sd.arrival?.confirmed ? (
        <View style={s.card}>
          <Text style={s.sub}>{t('Your arrival code appears here once payment is held in escrow.')}</Text>
        </View>
      ) : null}

      {/* Artisan actions: real tracking transitions + arrival code entry. */}
      {role === 'artisan' && active ? (
        <View style={{ gap: 10 }}>
          {view.currentIndex < 1 ? (
            <Btn title="I am on my way" disabled={busy === 'route'}
              onPress={() => run('route', () => api(`/api/jobs/${enc(jobId)}/tracking/start`, { method: 'POST', body: {} }), 'The client has been told you are on the way.')} />
          ) : null}
          {view.currentIndex >= 1 && view.currentIndex < 2 ? (
            <>
              <Field label="Arrival code from the client" value={codeInput}
                onChangeText={(v: string) => setCodeInput(v.replace(/\D/g, '').slice(0, 4))}
                keyboardType="number-pad" placeholder="4-digit code" />
              <Btn title="Confirm arrival with code" disabled={busy === 'arrive' || codeInput.length !== 4}
                onPress={() => run('arrive', () => api(`/api/safety/jobs/${enc(jobId)}/arrival-code/confirm`, { method: 'POST', body: { code: codeInput } }), 'Arrival confirmed.')} />
              <Btn ghost title="Mark arrived without code" disabled={busy === 'arrive2'}
                onPress={() => run('arrive2', () => api(`/api/jobs/${enc(jobId)}/tracking/arrive`, { method: 'POST', body: {} }), 'Arrival recorded.')} />
            </>
          ) : null}
        </View>
      ) : null}

      {/* Live location: fresh consented coordinates only, never a fake pin. */}
      <View style={s.card}>
        <View style={s.row}>
          <Ionicons name="location-outline" size={20} color={C.teal} />
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Live location')}</Text>
        </View>
        {fresh ? (
          <>
            <Text style={s.sub}>
              {role === 'client' ? t('Your artisan is sharing their location for this job.') : t('The client is sharing their location for this job.')}
              {' '}{t('Updated')} {fmtWhen(counterLoc.at)}.
            </Text>
            {eta ? (
              <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>
                {t('About')} {formatDistanceKm(eta.km)} {t('away')} · {t('estimated')} {eta.minutes} {t('min')}
              </Text>
            ) : (
              <Text style={s.sub}>{t('Distance is not shown because the job address has no map coordinates.')}</Text>
            )}
            {eta ? <Text style={s.sub}>{t('Straight-line estimate, not a routed journey time.')}</Text> : null}
            <JobMap counterparty={counterLoc} destination={dest}
              counterpartyLabel={role === 'client' ? t('Your artisan') : t('Client')} />
            <Btn ghost title="Open in maps"
              onPress={() => { const c = validCoords(counterLoc); if (c) Linking.openURL(mapsUrl(c)).catch(() => {}); }} />
          </>
        ) : (
          <Text style={s.sub}>
            {loc.counterparty_sharing
              ? t('Location sharing is on, but no fresh location has arrived yet.')
              : t("Live location not shared yet. Sharing is always the other person's choice, only during this job.")}
          </Text>
        )}
        <Text style={s.sub}>
          {mySharing
            ? t('You are sharing your location for this job. It expires after the job ends.')
            : t('You are not sharing your location. Sharing is your choice, only during this job.')}
        </Text>
        {active && role ? (mySharing ? (
          <Btn ghost title="Stop sharing my location" disabled={busy === 'locoff'} onPress={turnSharingOff} />
        ) : (
          <Btn title="Share my location" disabled={busy === 'locon'} onPress={turnSharingOn} />
        )) : null}
      </View>

      {/* Share job status with a trusted person. */}
      {role ? (
        <View style={s.card}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Share job status')}</Text>
          <Text style={s.sub}>{t('A trusted person can see the job status, trade, time and area. Never your exact address, phone number or amounts. The link expires and you can revoke it.')}</Text>
          {shareUrl ? <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-SemiBold', fontWeight: '600' }} selectable>{shareUrl}</Text> : null}
          <Btn ghost title="Create share link" disabled={busy === 'share'}
            onPress={async () => {
              const res = await run('share', () => api(`/api/safety/jobs/${enc(jobId)}/share-link`, { method: 'POST', body: {} }));
              const url = res?.data?.url || res?.url;
              if (url) {
                const full = url.startsWith('http') ? url : API.replace('api.', '') + url;
                setShareUrl(full);
                Share.share({ message: full }).catch(() => {});
              }
            }} />
          {links.map((l: any) => (
            <View key={l.link_id} style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={s.sub}>{t('Link expires')} {fmtWhen(l.expires_at)} · {l.view_count || 0} {t('views')}</Text>
              <Pressable disabled={busy === 'revoke'}
                onPress={() => run('revoke', () => api(`/api/safety/jobs/${enc(jobId)}/share-link/${enc(l.link_id)}`, { method: 'DELETE' }), 'Share link revoked.')}>
                <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Revoke')}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {/* SOS: honest scope, no police claim. */}
      {role && active ? (
        <View style={[s.card, { borderColor: C.danger }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.danger }}>{t('Need help on this job?')}</Text>
          <Text style={s.sub}>{t('SOS alerts the Artiva admin team and your emergency contacts. Artiva is not connected to police or emergency services. In immediate danger, call 112.')}</Text>
          {sd.open_incident ? (
            <>
              <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t('Your SOS is open. The admin team has been alerted.')}</Text>
              <Btn ghost title="Cancel SOS (false alarm)" disabled={busy === 'soscancel'}
                onPress={() => run('soscancel', () => api(`/api/safety/incidents/${enc(sd.open_incident.id)}/cancel`, { method: 'POST', body: {} }), 'SOS cancelled.')} />
            </>
          ) : (
            <Pressable disabled={busy === 'sos'}
              onPress={() => Alert.alert(t('Send SOS?'), t('This alerts the Artiva admin team and your emergency contacts. In immediate danger, call 112.'), [
                { text: t('Not now'), style: 'cancel' },
                { text: t('Send SOS'), style: 'destructive', onPress: () => run('sos', () => api(`/api/safety/jobs/${enc(jobId)}/sos`, { method: 'POST', body: {} }), 'SOS sent to the Artiva admin team and your emergency contacts.') },
              ])}
              style={{ backgroundColor: C.danger, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: '#fff', fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', fontSize: 16 }}>{t('SOS')}</Text>
            </Pressable>
          )}
          <Btn ghost title="Call 112" onPress={() => Linking.openURL('tel:112').catch(() => {})} />
        </View>
      ) : null}

      {safety.err ? (
        <Text style={s.sub}>{t('Tracking safety details could not load. Pull to retry.')}</Text>
      ) : null}
    </View>
  );
}
