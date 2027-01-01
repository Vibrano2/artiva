import React, { useState } from 'react';
import { View, Text, Alert, Switch, Image } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C, naira } from '../src/lib/theme';
import { s, Page, Async, Btn, Field, useApi, FeeNote } from '../src/components/ui';
import { t } from '../src/lib/i18n';
import { api, enc, resolvePhotoUrl } from '../src/lib/api';
import { clientTotalKobo } from '../src/lib/rules';
import { useAuth } from '../src/lib/auth';

// Artisan own fixed-price service detail + booking. Only approved
// services of verified artisans are returned by the server.
export default function ArtisanService() {
  const router = useRouter();
  const { id } = useLocalSearchParams<any>();
  const { user } = useAuth();
  const st = useApi(id ? `/api/artisan-services/${enc(id)}` : null);
  const svc = st.data?.data?.service || {};
  const artisan = svc.artisan || {};
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [location, setLocation] = useState('');
  const [city, setCity] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const addOnsKobo = (svc.add_ons || [])
    .filter((a: any) => selected[a.id])
    .reduce((sum: number, a: any) => sum + Number(a.price_delta_kobo || 0), 0);
  const priceKobo = Number(svc.base_price_kobo || 0) + addOnsKobo;
  const totalKobo = clientTotalKobo(priceKobo);
  const levyKobo = totalKobo ? totalKobo - priceKobo - 50000 : 0;

  const book = async () => {
    if (!user) { router.push('/auth'); return; }
    if (!location.trim() || !city.trim()) {
      setErr(t('Enter your city and area or address so the artisan can find you.')); return;
    }
    setBusy(true); setErr('');
    try {
      const r = await api(`/api/artisan-services/${enc(id)}/book`, {
        method: 'POST',
        body: {
          location: { city: city.trim(), area: location.trim() },
          city: city.trim(), notes: notes.trim() || undefined,
          selected_add_ons: Object.keys(selected).filter((k) => selected[k]).map((k) => ({ id: k, quantity: 1 })),
        },
      });
      Alert.alert(t('Booked'), r?.message || t('Booked at the fixed price. Pay through escrow to confirm.'));
      const job = r?.data?.job;
      if (job?.id) router.push({ pathname: '/job', params: { id: job.id } });
      else router.push('/(tabs)/bookings');
    } catch (e: any) { setErr(e.message || t('Booking could not be completed')); }
    setBusy(false);
  };

  return <Page state={st}>
    <Stack.Screen options={{ title: t('Service Details') }} />
    <Async state={st}><>
      <View style={s.card}>
        <Text style={s.h1}>{String(svc.title || t('Service'))}</Text>
        <Text style={s.sub}>{[svc.trade, svc.category].filter(Boolean).join(' · ')}</Text>
        {artisan.name
          ? <Text style={s.sub}>{t('By')} {artisan.name}{artisan.is_verified ? ` · ${t('Verified artisan')}` : ''}</Text>
          : null}
        {svc.description ? <Text style={s.sub}>{String(svc.description)}</Text> : null}
        {(svc.media || []).length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(svc.media || []).map((m: any, i: number) => {
            const uri = resolvePhotoUrl(m.url);
            return uri ? <Image key={m.id || i} source={{ uri }}
              style={{ width: 104, height: 104, borderRadius: 12, backgroundColor: C.tealSoft }} /> : null;
          })}
        </View> : null}
        <View style={s.row}><Ionicons name="time-outline" size={18} color={C.teal} />
          <Text style={s.sub}>{t('Duration')}: {Number(svc.duration_minutes || 120)} {t('minutes')}</Text></View>
        {(svc.cities_served || []).length
          ? <Text style={s.sub}>{t('Cities served')}: {(svc.cities_served || []).join(', ')}</Text> : null}
        {(svc.inclusions || []).length ? <><Text style={s.h2}>{t('What is included')}</Text>
          {(svc.inclusions || []).map((x: string, i: number) => <Text key={i} style={s.sub}>• {x}</Text>)}</> : null}
        {(svc.exclusions || []).length ? <><Text style={s.h2}>{t('Not included')}</Text>
          {(svc.exclusions || []).map((x: string, i: number) => <Text key={i} style={s.sub}>• {x}</Text>)}</> : null}
      </View>
      {(svc.add_ons || []).length ? <View style={s.card}>
        <Text style={s.h2}>{t('Add-ons')}</Text>
        {(svc.add_ons || []).map((a: any) => (
          <View key={a.id} style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[s.sub, { flex: 1 }]}>{a.label}: +{naira(a.price_delta_kobo)}</Text>
            <Switch accessibilityLabel={String(a.label)} value={Boolean(selected[a.id])}
              onValueChange={(v) => setSelected((prev) => ({ ...prev, [a.id]: v }))}
              trackColor={{ false: C.line, true: C.teal }} thumbColor={selected[a.id] ? C.gold : '#fff'} />
          </View>
        ))}
      </View> : null}
      <View style={[s.card, { gap: 6 }]}>
        <Text style={s.h2}>{t('Price breakdown')}</Text>
        <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.sub}>{t('Service price')}</Text><Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{naira(priceKobo)}</Text></View>
        <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.sub}>{t('Platform fee')}</Text><Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>₦500</Text></View>
        <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.sub}>{t('Guarantee levy (1%)')}</Text><Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{naira(levyKobo)}</Text></View>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Total to pay into escrow')}</Text>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark, fontSize: 18 }}>{totalKobo ? naira(totalKobo) : '—'}</Text>
        </View>
      </View>
      <FeeNote />
      <Field label="City" value={city} onChangeText={setCity} placeholder="e.g. Abuja" />
      <Field label="Your area or address" value={location} onChangeText={setLocation} placeholder="Area, street" />
      <Field label="Notes (optional)" value={notes} onChangeText={setNotes} multiline placeholder="Anything the artisan should know" />
      {err ? <Text style={{ color: C.danger }}>{err}</Text> : null}
      <Btn disabled={busy} title={busy ? 'Booking...' : 'Book Now'} onPress={book} />
    </></Async>
  </Page>;
}
