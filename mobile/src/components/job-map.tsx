import React from 'react';
import { Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { C } from '../lib/theme';
import { validCoords } from '../lib/rules';
import { t } from '../lib/i18n';

// Google Maps crashes natively (API key not found) when MapView mounts
// without android.config.googleMaps.apiKey. Never mount it unconfigured.
const googleMapsConfigured=!!(Constants.expoConfig as any)?.android?.config?.googleMaps?.apiKey;

// Map view for tracking (Batch 6, react-native-maps). Markers only from
// real coordinates: the counterparty's fresh shared location and the job
// destination when the job carries coordinates. No coordinates, no map:
// the tracking panel keeps its honest text state instead. Web renders
// nothing here (open-in-maps link covers it).
export function JobMap({ counterparty, destination, counterpartyLabel }: {
  counterparty: any; destination: any; counterpartyLabel: string;
}) {
  const cp = validCoords(counterparty);
  const dest = validCoords(destination);
  if (Platform.OS === 'web' || !googleMapsConfigured || (!cp && !dest)) return null;
  // Required lazily so web bundles never load the native maps module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Maps = require('react-native-maps');
  const MapView = Maps.default;
  const Marker = Maps.Marker;
  const points = [cp, dest].filter(Boolean) as { lat: number; lng: number }[];
  const lat = points.reduce((a, p) => a + p.lat, 0) / points.length;
  const lng = points.reduce((a, p) => a + p.lng, 0) / points.length;
  const span = points.length > 1
    ? Math.max(0.01, Math.abs(points[0].lat - points[1].lat) * 1.6,
        Math.abs(points[0].lng - points[1].lng) * 1.6)
    : 0.02;
  return (
    <View style={{ height: 220, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: C.line }}>
      <MapView
        style={{ flex: 1 }}
        initialRegion={{ latitude: lat, longitude: lng, latitudeDelta: span, longitudeDelta: span }}
        region={{ latitude: lat, longitude: lng, latitudeDelta: span, longitudeDelta: span }}
        showsUserLocation={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}>
        {cp ? (
          <Marker
            coordinate={{ latitude: cp.lat, longitude: cp.lng }}
            title={counterpartyLabel}
            pinColor={C.teal}
          />
        ) : null}
        {dest ? (
          <Marker
            coordinate={{ latitude: dest.lat, longitude: dest.lng }}
            title={t('Job location')}
            pinColor={C.gold}
          />
        ) : null}
      </MapView>
    </View>
  );
}
