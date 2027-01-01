import React, { useState } from 'react';
import { View, Text, Switch, Alert, Pressable, Image, Modal } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { C, asList, naira } from '../src/lib/theme';
import { s, Page, Async, Empty, Btn, useApi, StatusChip, ConfirmSheet, MenuRow } from '../src/components/ui';
import { ServiceCard } from '../src/components/cards';
import { t } from '../src/lib/i18n';
import { api, apiUpload, enc, resolvePhotoUrl } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';

// Own fixed-price services (pending Artiva approval before public)
// plus admin catalogue opt-in, per-service opt-outs, booking
// invitations, and portfolio photos. If the own-services backend is
// not deployed yet the section says so honestly (404 fallback).
export default function MyServices() {
  const router = useRouter();
  const A = useAuth();
  const prefs = useApi('/api/catalogue/preferences');
  const catalogue = useApi('/api/catalogue?limit=100');
  const inbox = useApi('/api/catalogue/inbox');
  const pub = useApi('/api/public/me');
  const own = useApi('/api/artisan-services/mine');
  const [busy, setBusy] = useState('');
  const [confirmOff, setConfirmOff] = useState(false);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);

  const p = prefs.data?.data?.preferences || {};
  const optIn = p.opt_in === true;
  const optOuts: string[] = Array.isArray(p.opt_out_service_ids) ? p.opt_out_service_ids : [];
  const services = asList(catalogue.data?.data?.services || catalogue.data?.data || catalogue.data);
  const invitations = asList(inbox.data?.data?.invitations || inbox.data?.data || inbox.data);
  const portfolio = pub.data?.data?.profile?.portfolio || pub.data?.data?.portfolio || [];
  const portfolioMax = pub.data?.data?.profile?.portfolio_max || pub.data?.data?.portfolio_max || 12;
  const ownServices = asList(own.data?.data?.services || own.data?.data || own.data);
  const ownUnavailable = own.errObj?.status === 404;

  const savePrefs = async (body: any, key: string) => {
    setBusy(key);
    try {
      const r = await api('/api/catalogue/preferences', { method: 'PATCH', body });
      if (r?.message) Alert.alert(t('My services'), r.message);
      prefs.reload();
    } catch (e: any) { Alert.alert(t('My services'), e.message || t('Could not save.')); }
    setBusy('');
  };

  const toggleService = (svc: any, on: boolean) => {
    const id = String(svc.slug || svc.id || '');
    if (!id) return;
    const next = on ? optOuts.filter((x) => x !== id) : [...new Set([...optOuts, id])];
    savePrefs({ opt_out_service_ids: next }, 'svc' + id);
  };

  const actInvitation = async (inv: any, action: 'accept' | 'decline') => {
    const jobId = inv.job_id || inv.job?.id || inv.id;
    setBusy(action + jobId);
    try {
      const r = await api(`/api/catalogue/jobs/${enc(jobId)}/${action}`, { method: 'POST', body: {} });
      Alert.alert(t('My services'), r?.message || t('Done'));
      inbox.reload();
      if (action === 'accept') router.push({ pathname: '/job', params: { id: jobId } });
    } catch (e: any) { Alert.alert(t('My services'), e.message || t('Could not complete.')); }
    setBusy('');
  };

  const addPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Portfolio'), t('Photo permission is needed to add portfolio photos.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setBusy('photo');
    try {
      await apiUpload('/api/public/me/portfolio', {
        uri: a.uri,
        name: a.fileName || `portfolio-${Date.now()}.jpg`,
        type: a.mimeType || 'image/jpeg',
      });
      pub.reload();
    } catch (e: any) { Alert.alert(t('Portfolio'), e.message || t('Could not upload photo.')); }
    setBusy('');
  };

  const removePhoto = async () => {
    if (deleteIndex === null) return;
    setBusy('del');
    try {
      await api(`/api/public/me/portfolio/${deleteIndex}`, { method: 'DELETE' });
      pub.reload();
    } catch (e: any) { Alert.alert(t('Portfolio'), e.message || t('Could not remove photo.')); }
    setBusy(''); setDeleteIndex(null);
  };

  return <Page state={prefs}>
    <Stack.Screen options={{ title: t('My services') }} />
    <View style={[s.card, { gap: 8 }]}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.h2}>{t('Fixed-price catalogue bookings')}</Text>
          <Text style={s.sub}>{optIn
            ? t('You receive fixed-price booking invitations in your trade.')
            : t('Catalogue bookings are off. You will not receive new fixed-price invitations.')}</Text>
        </View>
        <Switch accessibilityLabel={t('Fixed-price catalogue bookings')} value={optIn}
          disabled={!!busy}
          onValueChange={(v) => v ? savePrefs({ opt_in: true }, 'optin') : setConfirmOff(true)}
          trackColor={{ false: C.line, true: C.teal }} thumbColor={optIn ? C.gold : '#fff'} />
      </View>
      <Text style={s.sub}>{t('Catalogue services and prices are set by Artiva. Your own services below are set by you and approved by Artiva before they go public.')}</Text>
    </View>

    <Text style={s.h2}>{t('My own services')} ({ownServices.length})</Text>
    {ownUnavailable
      ? <View style={s.card}><Text style={s.sub}>{t('Own services are not live on the server yet. They will appear here after the next backend update.')}</Text></View>
      : <Async state={own}>
        {ownServices.length ? ownServices.map((svc: any) => (
          <View key={svc.id} style={s.card}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1 }}>{svc.title}</Text>
              <StatusChip status={svc.status} />
            </View>
            <Text style={s.sub}>{[svc.trade, (svc.cities_served || []).join(', ')].filter(Boolean).join(' · ')}</Text>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{naira(svc.base_price_kobo)}</Text>
            {svc.status === 'rejected' && svc.rejection_reason
              ? <Text style={{ color: C.danger }}>{t('Not approved')}: {svc.rejection_reason}</Text> : null}
            {svc.status === 'pending_review'
              ? <Text style={s.sub}>{t('Waiting for Artiva approval. Not public yet.')}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><Btn ghost title="Edit" disabled={!!busy}
                onPress={() => router.push({ pathname: '/artisan-service-edit', params: { id: svc.id } })} /></View>
              {svc.status !== 'deactivated'
                ? <View style={{ flex: 1 }}><Btn ghost title="Deactivate" disabled={!!busy} onPress={async () => {
                    setBusy('off' + svc.id);
                    try { await api(`/api/artisan-services/${enc(svc.id)}/deactivate`, { method: 'POST', body: {} }); own.reload(); }
                    catch (e: any) { Alert.alert(t('My services'), e.message || t('Could not deactivate.')); }
                    setBusy('');
                  }} /></View> : null}
            </View>
          </View>
        )) : <Empty icon="construct-outline" title="No own services yet" sub="Create a fixed-price service in your trade. Artiva approves it before clients can book." />}
      </Async>}
    <Btn title="Create my service" disabled={!!busy} onPress={() => router.push('/artisan-service-edit')} />

    <Text style={s.h2}>{t('Booking invitations')} ({invitations.length})</Text>
    <Async state={inbox}>
      {invitations.length ? invitations.map((inv: any, i: number) => (
        <View key={inv.id || i} style={s.card}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1 }}>{inv.service_title || inv.title || inv.job?.title || t('Catalogue booking')}</Text>
            <StatusChip status={inv.status} />
          </View>
          <Text style={s.sub}>{[inv.trade || inv.job?.trade, inv.city || inv.job?.location?.city].filter(Boolean).join(' · ')}</Text>
          {(inv.price_kobo || inv.job?.budget) ? <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{naira(inv.price_kobo ?? Math.round(Number(inv.job.budget) * 100))}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Btn title="Accept booking" disabled={!!busy} onPress={() => actInvitation(inv, 'accept')} /></View>
            <View style={{ flex: 1 }}><Btn ghost title="Decline" disabled={!!busy} onPress={() => actInvitation(inv, 'decline')} /></View>
          </View>
        </View>
      )) : <Empty icon="construct-outline" title="No service requests yet" sub="Fixed-price invitations in your trade will appear here." />}
    </Async>

    <Text style={s.h2}>{t('Catalogue services')}</Text>
    <Text style={s.sub}>{t('Turn a service off to stop invitations for it. Prices are the real catalogue prices.')}</Text>
    <Async state={catalogue}>
      {services.length ? services.map((svc: any, i: number) => {
        const id = String(svc.slug || svc.id || '');
        const on = !optOuts.includes(id);
        return <View key={id || i} style={{ gap: 6 }}>
          <ServiceCard item={svc} onPress={() => router.push({ pathname: '/service', params: { id: svc.id || svc.slug } })} />
          <View style={[s.row, { justifyContent: 'space-between', paddingHorizontal: 4 }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-SemiBold', fontWeight: '600', color: C.ink }}>{on ? t('Receiving invitations') : t('Invitations off for this service')}</Text>
            <Switch accessibilityLabel={String(svc.title || svc.name || id)} value={on} disabled={!!busy || !optIn}
              onValueChange={(v) => toggleService(svc, v)}
              trackColor={{ false: C.line, true: C.teal }} thumbColor={on ? C.gold : '#fff'} />
          </View>
        </View>;
      }) : <Empty icon="construct-outline" title="No catalogue services yet" />}
    </Async>

    <Text style={s.h2}>{t('Portfolio')} ({portfolio.length}/{portfolioMax})</Text>
    <Async state={pub}>
      {portfolio.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {portfolio.map((ph: any, i: number) => {
          const url = resolvePhotoUrl(ph.url || ph);
          return <View key={i} style={{ width: '31%' }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('Portfolio photo')} ${i + 1}`}
              onPress={() => url && setViewer(url)}>
              {url ? <Image source={{ uri: url }} style={{ width: '100%', aspectRatio: 1, borderRadius: 14 }} />
                : <View style={{ width: '100%', aspectRatio: 1, borderRadius: 14, backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="image-outline" size={28} color={C.teal} /></View>}
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setDeleteIndex(ph.index ?? i)} style={{ paddingVertical: 6, alignItems: 'center' }}>
              <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', fontSize: 12 }}>{t('Remove')}</Text>
            </Pressable>
          </View>;
        })}
      </View> : <Empty icon="images-outline" title="No portfolio photos yet" sub="Add photos of your real work so clients can see it." />}
    </Async>
    <Btn title="Add portfolio photo" disabled={!!busy || portfolio.length >= portfolioMax} onPress={addPhoto} />
    {portfolio.length >= portfolioMax ? <Text style={s.sub}>{t('Portfolio is full. Remove a photo to add another.')}</Text> : null}
    <MenuRow icon="create-outline" title="Edit artisan profile" onPress={() => router.push('/artisan-edit')} />

    <ConfirmSheet visible={confirmOff} title="Turn off catalogue bookings?"
      body="You will not receive new fixed-price invitations. Existing bookings are not affected."
      confirmLabel="Turn off" destructive
      onCancel={() => setConfirmOff(false)}
      onConfirm={() => { setConfirmOff(false); savePrefs({ opt_in: false }, 'optin'); }} />
    <ConfirmSheet visible={deleteIndex !== null} title="Remove this portfolio photo?"
      body="Clients will no longer see it on your profile."
      confirmLabel="Remove" destructive
      onCancel={() => setDeleteIndex(null)} onConfirm={removePhoto} />
    <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
      <Pressable style={{ flex: 1, backgroundColor: C.darker, alignItems: 'center', justifyContent: 'center' }} onPress={() => setViewer(null)}>
        {viewer ? <Image source={{ uri: viewer }} style={{ width: '100%', height: '80%' }} resizeMode="contain" /> : null}
        <Text style={{ color: C.onDark, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', marginTop: 12 }}>{t('Tap to close')}</Text>
      </Pressable>
    </Modal>
  </Page>;
}
