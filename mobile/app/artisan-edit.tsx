import React, { useEffect, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { C, TRADES } from '../src/lib/theme';
import { s, Page, Async, Btn, Field, Chips, useApi, MenuRow, ConfirmSheet, DemoBadge } from '../src/components/ui';
import { t } from '../src/lib/i18n';
import { api, apiUpload, enc } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { PortfolioProjectsSection } from '../src/components/batch8';

// Profile edit wired to the real endpoints: PATCH /api/artisans/me,
// PATCH /api/public/me (bio, service areas), avatar upload, pause /
// resume account, and trade-change request (admin approved).
export default function ArtisanEdit() {
  const router = useRouter();
  const A = useAuth();
  const uid = A.user?.uid;
  const me = useApi(uid ? `/api/artisans/${enc(uid)}` : null);
  const pub = useApi('/api/public/me');
  const [form, setForm] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [confirmPause, setConfirmPause] = useState(false);
  const [tradeDraft, setTradeDraft] = useState('');
  const profile = me.data?.data?.profile || me.data?.data || {};
  const pubProfile = pub.data?.data?.profile || pub.data?.data || {};
  const paused = profile.account_paused === true || profile.paused === true;

  useEffect(() => {
    if (!form && me.data && pub.data) {
      const loc = profile.location && typeof profile.location === 'object' ? profile.location : {};
      setForm({
        first_name: profile.first_name || '',
        last_name: profile.last_name || '',
        tagline: profile.tagline || '',
        bio: pubProfile.bio || '',
        skills: (profile.skills || profile.services || []).join(', '),
        hourly_rate: profile.hourly_rate ? String(profile.hourly_rate) : '',
        experience_years: profile.experience_years != null ? String(profile.experience_years) : '',
        city: loc.city || pubProfile.city || '',
        area: loc.area || '',
        service_areas: (pubProfile.service_areas || []).join(', '),
      });
    }
  }, [me.data, pub.data]);

  const set = (k: string) => (v: string) => setForm((f: any) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form) return;
    if (!form.first_name.trim()) { Alert.alert(t('Edit artisan profile'), t('First name is required.')); return; }
    if (!form.city.trim()) { Alert.alert(t('Edit artisan profile'), t('Select your service city. Location is never assigned automatically.')); return; }
    const rate = Number(form.hourly_rate || 0);
    const years = Number(form.experience_years || 0);
    if (!Number.isFinite(rate) || rate < 0) { Alert.alert(t('Edit artisan profile'), t('Hourly rate must be a number.')); return; }
    if (!Number.isFinite(years) || years < 0 || years > 60) { Alert.alert(t('Edit artisan profile'), t('Experience must be between 0 and 60 years.')); return; }
    setBusy(true);
    try {
      await api('/api/artisans/me', { method: 'PATCH', body: {
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        tagline: form.tagline.trim(),
        skills: form.skills.split(',').map((x: string) => x.trim()).filter(Boolean).slice(0, 50),
        hourly_rate: rate,
        experience_years: years,
        location: { city: form.city.trim(), area: form.area.trim() || null },
      } });
      await api('/api/public/me', { method: 'PATCH', body: {
        bio: form.bio.trim(),
        tagline: form.tagline.trim(),
        service_areas: form.service_areas.split(',').map((x: string) => x.trim()).filter(Boolean).slice(0, 10),
      } });
      Alert.alert(t('Edit artisan profile'), t('Profile updated'));
      me.reload(); pub.reload(); A.refresh?.();
    } catch (e: any) { Alert.alert(t('Edit artisan profile'), e.message || t('Could not save profile.')); }
    setBusy(false);
  };

  const uploadPhoto = async () => {
    if (!uid) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Edit artisan profile'), t('Photo permission is needed to upload a work photo.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      await apiUpload(`/api/artisans/${enc(uid)}/photo`, {
        uri: a.uri, name: a.fileName || `work-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg',
      });
      Alert.alert(t('Edit artisan profile'), t('Work photo added to your profile.'));
      me.reload();
    } catch (e: any) { Alert.alert(t('Edit artisan profile'), e.message || t('Could not upload photo.')); }
    setBusy(false);
  };

  const pause = async () => {
    setConfirmPause(false); setBusy(true);
    try {
      const r = await api('/api/artisans/me/pause', { method: 'POST', body: {} });
      Alert.alert(t('Pause account'), r?.message || t('Account paused. Existing jobs continue.'));
      me.reload(); A.refresh?.();
    } catch (e: any) {
      Alert.alert(t('Pause account'), e?.status === 404
        ? t('Pause is not live on the server yet.')
        : (e.message || t('Could not pause.')));
    }
    setBusy(false);
  };

  const resume = async () => {
    setBusy(true);
    try {
      const r = await api('/api/artisans/me/resume', { method: 'POST', body: {} });
      Alert.alert(t('Resume account'), r?.message || t('Account resumed.'));
      me.reload(); A.refresh?.();
    } catch (e: any) { Alert.alert(t('Resume account'), e.message || t('Could not resume.')); }
    setBusy(false);
  };

  const uploadAvatar = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Profile photo'), t('Photo permission is needed to upload your profile photo.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: true, aspect: [1, 1] });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      await apiUpload('/api/artisans/me/avatar', {
        uri: a.uri, name: a.fileName || `avatar-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg',
      });
      Alert.alert(t('Profile photo'), t('Profile photo updated.'));
      me.reload(); A.refresh?.();
    } catch (e: any) {
      Alert.alert(t('Profile photo'), e?.status === 404
        ? t('Profile photo upload is not live on the server yet.')
        : (e.message || t('Could not upload profile photo.')));
    }
    setBusy(false);
  };

  const requestTrade = async () => {
    if (!tradeDraft.trim()) { Alert.alert(t('Trade'), t('Enter the trade you want to change to.')); return; }
    setBusy(true);
    try {
      const r = await api('/api/artisans/me/trade-change-request', {
        method: 'POST', body: { requested_trade: tradeDraft.trim() },
      });
      Alert.alert(t('Trade'), r?.message || t('Trade change requested.'));
      setTradeDraft(''); me.reload();
    } catch (e: any) {
      Alert.alert(t('Trade'), e?.status === 404
        ? t('Trade change requests are not live on the server yet.')
        : (e.message || t('Could not request trade change.')));
    }
    setBusy(false);
  };

  return <Page state={me}>
    <Stack.Screen options={{ title: t('Edit artisan profile') }} />
    <Async state={me}>
      <View style={[s.card, { gap: 6 }]}>
        <Text style={s.h2}>{profile.name || t('Artisan profile')}</Text>
        <DemoBadge item={profile} />
        <Text style={s.sub}>{t('Trade')}: {profile.trade || '—'}</Text>
        {profile.trade_change_request
          ? <Text style={s.sub}>{t('Trade change to')} {profile.trade_change_request.requested_trade} {t('is waiting for Artiva approval.')}</Text>
          : <Text style={s.sub}>{t('Trade changes need Artiva approval. Your current trade stays until approved.')}</Text>}
        {paused ? <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Account paused. You are hidden from new jobs and bookings.')}</Text> : null}
      </View>
      {form ? <>
        <Field label="First name" value={form.first_name} onChangeText={set('first_name')} />
        <Field label="Last name" value={form.last_name} onChangeText={set('last_name')} />
        <Field label="Tagline" value={form.tagline} onChangeText={set('tagline')} placeholder="e.g. Fast, tidy plumbing in Abuja" />
        <Field label="Bio" value={form.bio} onChangeText={set('bio')} multiline placeholder="Tell clients about your work" />
        <Field label="Skills (separated by commas)" value={form.skills} onChangeText={set('skills')} placeholder="Leak repair, Water heaters" />
        <Field label="Hourly rate (₦)" value={form.hourly_rate} onChangeText={set('hourly_rate')} keyboardType="numeric" placeholder="0" />
        <Field label="Experience (years)" value={form.experience_years} onChangeText={set('experience_years')} keyboardType="numeric" placeholder="0" />
        <Field label="Service city" value={form.city} onChangeText={set('city')} placeholder="e.g. Abuja" />
        <Field label="Service area" value={form.area} onChangeText={set('area')} placeholder="e.g. Life Camp" />
        <Field label="Other service areas (separated by commas, max 10)" value={form.service_areas} onChangeText={set('service_areas')} placeholder="Gwarinpa, Wuse" />
        <Btn title="Save profile" disabled={busy} onPress={save} />
      </> : null}
      <Btn ghost title="Add work photo" disabled={busy} onPress={uploadPhoto} />
      <PortfolioProjectsSection pubProfile={pubProfile} onChanged={() => { pub.reload(); me.reload(); }} />
      <Btn ghost title="Upload profile photo" disabled={busy} onPress={uploadAvatar} />
      <Text style={s.sub}>{t('Your profile photo shows on your public profile. Work photos show your jobs.')}</Text>
      <Field label="Request trade change to" value={tradeDraft} onChangeText={setTradeDraft} placeholder="e.g. Electricians" />
      <Btn ghost title="Request trade change" disabled={busy} onPress={requestTrade} />
      <MenuRow icon="eye-outline" title="Preview public profile" sub="See what clients see"
        onPress={() => uid && router.push({ pathname: '/artisan', params: { id: uid } })} />
      <MenuRow icon="calendar-outline" title="Working hours" sub="Weekly hours and blocked dates"
        onPress={() => router.push('/calendar')} />
      <MenuRow icon="images-outline" title="Portfolio and services"
        onPress={() => router.push('/my-services')} />
      {paused
        ? <Btn title="Resume account" disabled={busy} onPress={resume} />
        : <Btn ghost title="Pause account" disabled={busy} onPress={() => setConfirmPause(true)} />}
      <Text style={s.sub}>{t('Pausing hides you from matching, quotes, catalogue and bookings. Active jobs continue. This is separate from availability.')}</Text>
    </Async>
    <ConfirmSheet visible={confirmPause} title="Pause account?"
      body="You will be hidden from matching, quotes, catalogue and bookings until you resume. Active jobs continue."
      confirmLabel="Pause" destructive
      onCancel={() => setConfirmPause(false)} onConfirm={pause} />
  </Page>;
}
