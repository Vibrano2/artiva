import React, { useMemo, useState } from 'react';
import * as Location from 'expo-location';
import { View, Text, Platform } from 'react-native';
import Constants from 'expo-constants';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { C, TRADES } from '../src/lib/theme';
import { s, Page, Async, Btn, Chips, Empty } from '../src/components/ui';
import { ArtisanCard } from '../src/components/cards';
import {
  useAllPages, listOf, mappablePeople, regionFor, SectionTitle, NotLive,
} from '../src/components/all-pages-customer';
import { enc } from '../src/lib/api';
import { isDemoItem } from '../src/lib/rules';
import { t } from '../src/lib/i18n';

// Google Maps crashes natively (API key not found) when MapView mounts
// without android.config.googleMaps.apiKey. Never mount it unconfigured.
const googleMapsConfigured=!!(Constants.expoConfig as any)?.android?.config?.googleMaps?.apiKey;

// Map discovery. Pins come only from real coordinates returned by
// /api/all-pages/discovery (falling back to the artisans list). An
// artisan with only city or area text is listed below the map, never
// pinned at a guessed position. No coordinates means an honest empty
// state, not a map centred on an invented place.
export default function MapDiscovery() {
  const router = useRouter();
  const p = useLocalSearchParams<any>();
  const [trade, setTrade] = useState(String(p.trade || 'All'));
  const [origin, setOrigin] = useState<{ lat: number; lng: number } | null>(null);
  const [locationNote, setLocationNote] = useState('');
  const params = new URLSearchParams();
  if (trade !== 'All') params.set('trade', trade);
  if (origin) { params.set('lat', String(origin.lat)); params.set('lng', String(origin.lng)); }
  const query = params.toString() ? `?${params.toString()}` : '';
  const st = useAllPages(
    `/api/all-pages/discovery${query}`,
    `/api/artisans?sort=recommended&limit=50${trade === 'All' ? '' : `&trade=${enc(trade)}`}`);
  const nearby = listOf(st.data, ['nearby']);
  const people = nearby.length ? nearby
    : listOf(st.data, ['artisans', 'items', 'results', 'featured', 'popular', 'recommended']);
  const useMyLocation = async () => {
    setLocationNote('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setLocationNote(t('Location permission was not granted. Nearby needs your position; browse the list below instead.'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setLocationNote(t('Location could not be read on this device.'));
    }
  };
  const pins = useMemo(() => mappablePeople(people), [people]);
  const unpinned = useMemo(
    () => people.filter((a: any) => !pins.some((pin) => pin.item === a)), [people, pins]);
  const open = (a: any) =>
    router.push({ pathname: '/artisan', params: { id: a.uid || a.id } } as any);

  let map: React.ReactNode = null;
  if (pins.length && Platform.OS !== 'web' && googleMapsConfigured) {
    // Required lazily so web bundles never load the native maps module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Maps = require('react-native-maps');
    const MapView = Maps.default;
    const Marker = Maps.Marker;
    map = <View style={{ height: 340, borderRadius: 18, overflow: 'hidden',
      borderWidth: 1, borderColor: C.line }}>
      <MapView style={{ flex: 1 }} initialRegion={regionFor(pins)}
        showsUserLocation={false} showsMyLocationButton={false} toolbarEnabled={false}>
        {pins.map((pin, i) => {
          const a = pin.item;
          const label = a.name || a.displayName || a.fullName || t('Artisan');
          return <Marker key={a.uid || a.id || i}
            coordinate={{ latitude: pin.lat, longitude: pin.lng }}
            title={String(label)}
            description={[a.trade || a.category,
              isDemoItem(a) ? t('DEMO') : ''].filter(Boolean).join(' · ')}
            pinColor={isDemoItem(a) ? C.gold : C.teal}
            onCalloutPress={() => open(a)} />;
        })}
      </MapView>
    </View>;
  }

  return <Page state={st}>
    <Stack.Screen options={{ title: t('Map discovery') }} />
    <Text style={s.h1}>{t('Artisans on the map')}</Text>
    <Text style={s.sub}>
      {t('Pins show only artisans who shared a real location. Artisans without one are listed below, never placed at a guessed spot.')}
    </Text>
    <Chips options={['All', ...TRADES]} value={trade} onChange={setTrade} />
    <Btn ghost title={origin ? 'Location shared for nearby' : 'Use my location for nearby'}
      onPress={useMyLocation} />
    {locationNote ? <Text style={s.sub}>{locationNote}</Text> : null}
    {origin ? <Text style={s.sub}>
      {t('Your position is sent once to rank nearby artisans by distance. Exact artisan locations are never shown.')}
    </Text> : null}
    <Async state={st}>
      {st.notLive ? <NotLive title="Map discovery is not live yet"
        sub="The server endpoint for map discovery is not live yet, so no pins can be shown honestly." />
        : pins.length ? <>
            {Platform.OS === 'web'
              ? <Empty icon="map-outline" title="Map opens in the mobile app"
                  sub="Artisans with a shared location are listed below." />
              : map}
            <Text style={s.sub}>
              {pins.length} {t(pins.length === 1 ? 'artisan with a shared location' : 'artisans with a shared location')}
              {trade !== 'All' ? ` · ${trade}` : ''}
            </Text>
            {pins.map((pin, i) =>
              <ArtisanCard key={pin.item.uid || pin.item.id || i} item={pin.item}
                onPress={() => open(pin.item)} />)}
          </>
        : <Empty icon="map-outline" title="No pins to show honestly"
            sub={origin
              ? 'Nearby artisans are ranked by distance below. Exact artisan locations stay private, so no pins are placed.'
              : 'Share your location to rank nearby artisans, or browse the list below. Pins are only placed from real coordinates the server returns.'} />}
      {unpinned.length ? <View style={{ gap: 10 }}>
        <SectionTitle title="Listed without a pin"
          sub="These artisans have an area or city on file, but no shared coordinates." />
        {unpinned.map((a: any, i: number) =>
          <ArtisanCard key={a.uid || a.id || i} item={a} onPress={() => open(a)} />)}
      </View> : null}
      <Btn ghost title="Search by area instead"
        onPress={() => router.push('/(tabs)/search' as any)} />
    </Async>
  </Page>;
}
