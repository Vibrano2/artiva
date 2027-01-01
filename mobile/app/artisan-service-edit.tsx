import React, { useEffect, useState } from 'react';
import { View, Text, Alert, Image, Pressable } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { C, naira } from '../src/lib/theme';
import { s, Page, Btn, Field, useApi, StatusChip } from '../src/components/ui';
import { t } from '../src/lib/i18n';
import { api, apiUpload, enc, resolvePhotoUrl } from '../src/lib/api';

// Create/edit own fixed-price service in steps: details, price, scope,
// areas. Submitting sends it for Artiva review; it is public only after
// approval. Until the backend deploy lands, saving shows the honest
// server error instead of pretending it published.
export default function ArtisanServiceEdit() {
  const router = useRouter();
  const { id } = useLocalSearchParams<any>();
  const existing = useApi(id ? `/api/artisan-services/${enc(id)}` : null);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<any>({
    title: '', category: '', description: '', base_price: '', duration_minutes: '120',
    inclusions: '', exclusions: '', cities_served: '', areas_served: '', add_ons: '',
  });
  const svc = existing.data?.data?.service;
  const [media, setMedia] = useState<any[]>([]);
  const [mediaLoaded, setMediaLoaded] = useState(false);

  useEffect(() => {
    if (svc && !form.title) {
      setForm({
        title: svc.title || '', category: svc.category || '', description: svc.description || '',
        base_price: svc.base_price ? String(svc.base_price) : '',
        duration_minutes: String(svc.duration_minutes || 120),
        inclusions: (svc.inclusions || []).join('\n'),
        exclusions: (svc.exclusions || []).join('\n'),
        cities_served: (svc.cities_served || []).join(', '),
        areas_served: (svc.areas_served || []).join(', '),
        add_ons: (svc.add_ons || []).map((a: any) => `${a.label} | ${a.price_delta}`).join('\n'),
      });
      if (!mediaLoaded) { setMedia(svc.media || []); setMediaLoaded(true); }
    }
  }, [svc]);

  const set = (k: string) => (v: string) => setForm((f: any) => ({ ...f, [k]: v }));
  const priceKobo = Math.round(Number(form.base_price || 0) * 100);

  const body = (submit: boolean) => ({
    title: form.title.trim(),
    category: form.category.trim() || undefined,
    description: form.description.trim(),
    base_price_kobo: priceKobo,
    duration_minutes: Number(form.duration_minutes || 120),
    inclusions: form.inclusions.split('\n').map((x: string) => x.trim()).filter(Boolean),
    exclusions: form.exclusions.split('\n').map((x: string) => x.trim()).filter(Boolean),
    cities_served: form.cities_served.split(',').map((x: string) => x.trim()).filter(Boolean),
    areas_served: form.areas_served.split(',').map((x: string) => x.trim()).filter(Boolean),
    media_ids: media.map((m: any) => m.id).filter(Boolean),
    add_ons: form.add_ons.split('\n').map((line: string) => {
      const [label, price] = line.split('|').map((x) => x.trim());
      return label ? { label, price_delta: Number(price || 0) } : null;
    }).filter(Boolean),
    submit,
  });

  const addMedia = async () => {
    if (media.length >= 6) { Alert.alert(t('Service photos'), t('A service can have at most 6 photos.')); return; }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Service photos'), t('Photo permission is needed to add service photos.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      const up = await apiUpload('/api/artisan-services/media', {
        uri: a.uri, name: a.fileName || `service-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg',
      });
      setMedia((prev) => [...prev, { id: up?.data?.media_id, url: a.uri }]);
    } catch (e: any) {
      Alert.alert(t('Service photos'), e?.status === 404
        ? t('Service photos are not live on the server yet.')
        : (e.message || t('Could not upload service photo.')));
    }
    setBusy(false);
  };

  const save = async (submit: boolean) => {
    if (!form.title.trim()) { Alert.alert(t('My service'), t('Give your service a title.')); return; }
    if (!Number.isFinite(priceKobo) || priceKobo < 50000) {
      Alert.alert(t('My service'), t('Price must be at least ₦500.')); return;
    }
    if (!form.cities_served.trim()) {
      Alert.alert(t('My service'), t('List the cities you serve. Location is never assigned automatically.')); return;
    }
    setBusy(true);
    try {
      const r = id
        ? await api(`/api/artisan-services/${enc(id)}`, { method: 'PATCH', body: body(submit) })
        : await api('/api/artisan-services', { method: 'POST', body: body(submit) });
      Alert.alert(t('My service'), r?.message || t('Saved'));
      router.back();
    } catch (e: any) {
      Alert.alert(t('My service'), e?.status === 404
        ? t('Own services are not live on the server yet. Your draft was not saved.')
        : (e.message || t('Could not save service.')));
    }
    setBusy(false);
  };

  return <Page>
    <Stack.Screen options={{ title: t(id ? 'Edit my service' : 'Create my service') }} />
    <View style={[s.card, { gap: 6, borderLeftWidth: 6, borderLeftColor: C.gold }]}>
      <Text style={s.h2}>{t('Step')} {step} / 4</Text>
      {svc ? <StatusChip status={svc.status} /> : null}
      <Text style={s.sub}>{t('Your service goes public only after Artiva approval. Editing an approved service sends it back for review.')}</Text>
    </View>

    {step === 1 ? <>
      <Field label="Service title" value={form.title} onChangeText={set('title')} placeholder="e.g. Leak repair visit" />
      <Field label="Category (optional)" value={form.category} onChangeText={set('category')} placeholder="e.g. Plumbing" />
      <Field label="Description" value={form.description} onChangeText={set('description')} multiline placeholder="What the client gets" />
      <Btn title="Next: price" onPress={() => setStep(2)} />
    </> : null}

    {step === 2 ? <>
      <Field label="Fixed price (₦)" value={form.base_price} onChangeText={set('base_price')} keyboardType="numeric" placeholder="e.g. 12000" />
      <Field label="Duration (minutes)" value={form.duration_minutes} onChangeText={set('duration_minutes')} keyboardType="numeric" />
      <Field label="What is included (one per line)" value={form.inclusions} onChangeText={set('inclusions')} multiline />
      <Field label="Not included (one per line)" value={form.exclusions} onChangeText={set('exclusions')} multiline />
      <Field label="Add-ons (one per line: name | price ₦)" value={form.add_ons} onChangeText={set('add_ons')} multiline placeholder="Extra leak point | 7000" />
      {priceKobo >= 50000
        ? <Text style={s.sub}>{t('Client pays')} {naira(priceKobo)} + ₦500 {t('platform fee, plus guarantee levy where it applies. You pay 10% commission (7% with Artiva Pro).')}</Text>
        : null}
      <Btn title="Next: photos" onPress={() => setStep(3)} />
      <Btn ghost title="Back" onPress={() => setStep(1)} />
    </> : null}

    {step === 3 ? <>
      <Text style={s.h2}>{t('Service photos')}</Text>
      <Text style={s.sub}>{t('Add up to 6 photos of this exact service. Photos go public only after Artiva approves the service. Location data is removed.')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {media.map((m: any, i: number) => {
          const uri = resolvePhotoUrl(m.url) || m.url;
          return <View key={m.id || i} style={{ gap: 4 }}>
            {uri ? <Image source={{ uri }} style={{ width: 104, height: 104, borderRadius: 12, backgroundColor: C.tealSoft }} /> : null}
            <Pressable accessibilityRole="button" onPress={() => setMedia((prev) => prev.filter((_, x) => x !== i))}>
              <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Remove')}</Text>
            </Pressable>
          </View>;
        })}
      </View>
      <Btn ghost disabled={busy || media.length >= 6} title={busy ? 'Uploading...' : 'Add service photo'} onPress={addMedia} />
      <Btn title="Next: areas" onPress={() => setStep(4)} />
      <Btn ghost title="Back" onPress={() => setStep(2)} />
    </> : null}

    {step === 4 ? <>
      <Field label="Cities served (separated by commas)" value={form.cities_served} onChangeText={set('cities_served')} placeholder="e.g. Abuja" />
      <Field label="Areas served (separated by commas)" value={form.areas_served} onChangeText={set('areas_served')} placeholder="e.g. Life Camp, Gwarinpa" />
      <Btn title="Submit for Artiva review" disabled={busy} onPress={() => save(true)} />
      <Btn ghost title="Save draft" disabled={busy} onPress={() => save(false)} />
      <Btn ghost title="Back" onPress={() => setStep(3)} />
    </> : null}
  </Page>;
}
