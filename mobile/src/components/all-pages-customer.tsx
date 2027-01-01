import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, pick, naira, asList } from '../lib/theme';
import { s, StatusChip, MetaRow, Empty } from './ui';
import { ArtisanCard, ServiceCard } from './cards';
import { api, resolvePhotoUrl } from '../lib/api';
import { validCoords } from '../lib/rules';
import { t } from '../lib/i18n';

// Shared pieces for the all-pages customer screens (Explore, Category,
// Map discovery, Media viewer, Payment history, Account setup, Legal).
//
// Backend contract (parent wires the server side):
//   GET /api/all-pages/discovery
//     -> data { categories, featured, recommended, nearby, popular,
//               recently_viewed, suggestions }
//   GET /api/all-pages/discovery?trade=:name (category detail reuses it;
//     categories carry subcategories, rails are trade filtered)
//   GET /api/all-pages/discovery?trade=&q=
//     -> data { artisans } where each artisan may carry real coordinates
//        (lat/lng or location.lat/lng). No coordinates, no pin.
//   GET /api/all-pages/payments
//     -> data { payments, methods, pending, refunds, protection }
//   GET /api/all-pages/payments/:id -> data { payment }
//   POST /api/all-pages/payments/method-preference { method }
//   GET /api/all-pages/legal
//     -> data { terms, privacy, about, security, version, updated_at }
//   GET /api/all-pages/account-setup -> data { country, markets, profile }
//
// Every screen degrades honestly: a 404 from /api/all-pages/* falls back
// to the existing live endpoints where one exists, and otherwise shows a
// plain not-live-yet state. Nothing here invents listings, prices,
// counts, coordinates or payment records.

export type FallbackState = {
  data: any; err: string; errObj: any; loading: boolean;
  reload: () => Promise<void>; source: 'all-pages' | 'fallback' | null;
  notLive: boolean;
};

// Try the all-pages endpoint first; on 404 use the existing endpoint.
// A non-404 error is surfaced as-is so real failures stay visible.
export function useAllPages(primary: string | null, fallback: string | null): FallbackState {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [errObj, setErrObj] = useState<any>(null);
  const [loading, setLoading] = useState(!!primary);
  const [source, setSource] = useState<'all-pages' | 'fallback' | null>(null);
  const [notLive, setNotLive] = useState(false);
  const load = useCallback(async () => {
    if (!primary) return;
    setLoading(true); setErr(''); setNotLive(false);
    try {
      setData(await api(primary)); setSource('all-pages'); setErrObj(null);
    } catch (e: any) {
      if (e?.status === 404 && fallback) {
        try {
          setData(await api(fallback)); setSource('fallback'); setErrObj(null);
        } catch (e2: any) {
          if (e2?.status === 404) { setData(null); setNotLive(true); setErr(''); setErrObj(e2); }
          else { setErr(e2.message || t('Could not load')); setErrObj(e2); }
        }
      } else if (e?.status === 404) {
        setData(null); setNotLive(true); setErr(''); setErrObj(e);
      } else {
        setErr(e.message || t('Could not load')); setErrObj(e);
      }
    }
    setLoading(false);
  }, [primary, fallback]);
  useEffect(() => { load(); }, [load]);
  return { data, err, errObj, loading, reload: load, source, notLive };
}

export const unwrap = (d: any) => d?.data ?? d ?? {};
export const listOf = (d: any, keys: string[] = []): any[] => {
  const root = unwrap(d);
  for (const k of keys) if (Array.isArray(root?.[k])) return root[k];
  return asList(root);
};

export function NotLive({ title, sub }: { title?: string; sub?: string }) {
  return <Empty icon="construct-outline"
    title={title || 'Not live on the server yet'}
    sub={sub || 'This page is ready in the app, but the server endpoint behind it is not live yet. Nothing is shown here until real data is available.'} />;
}

export function SectionTitle({ title, sub }: { title: string; sub?: string }) {
  return <View style={{ gap: 2, marginTop: 8 }}>
    <Text style={s.h2}>{t(title)}</Text>
    {sub ? <Text style={s.sub}>{t(sub)}</Text> : null}
  </View>;
}

// One horizontal-feeling section of artisans or services. Empty stays
// empty: no filler cards are ever invented to fill a rail.
export function PeopleSection({ title, sub, items, kind, onOpen, emptyTitle, emptySub }: any) {
  const list = Array.isArray(items) ? items : [];
  return <View style={{ gap: 10 }}>
    <SectionTitle title={title} sub={sub} />
    {list.length ? list.map((x: any, i: number) => kind === 'service'
      ? <ServiceCard key={x.id || x.slug || i} item={x} onPress={onOpen ? () => onOpen(x) : undefined} />
      : <ArtisanCard key={x.uid || x.id || i} item={x} onPress={onOpen ? () => onOpen(x) : undefined} />)
      : <Empty icon="people-outline" title={emptyTitle || 'Nothing here yet'}
          sub={emptySub || 'When real listings are available, they will show here.'} />}
  </View>;
}

const CATEGORY_ICONS: [RegExp, string][] = [
  [/electric/i, 'flash-outline'], [/plumb|borehole/i, 'water-outline'],
  [/carpent|wood/i, 'hammer-outline'], [/ac |air|generator/i, 'snow-outline'],
  [/weld|aluminium|metal/i, 'construct-outline'], [/til|pop|paint/i, 'color-palette-outline'],
  [/mechanic|car/i, 'car-outline'], [/clean|laundry/i, 'sparkles-outline'],
  [/mov/i, 'cube-outline'], [/garden/i, 'leaf-outline'],
  [/cctv|security/i, 'videocam-outline'], [/barber|hair|makeup|beauty/i, 'cut-outline'],
  [/tailor|fashion/i, 'shirt-outline'], [/tutor|teach/i, 'school-outline'],
  [/nurse|care|health/i, 'medkit-outline'], [/photo|event/i, 'camera-outline'],
];
export function categoryIcon(name: string): string {
  for (const [re, icon] of CATEGORY_ICONS) if (re.test(name || '')) return icon;
  return 'grid-outline';
}

export function CategoryTile({ item, onPress }: any) {
  const name = typeof item === 'string' ? item
    : pick(item, ['name', 'title', 'trade', 'category', 'label'], 'Category');
  const count = typeof item === 'object'
    ? (item.artisan_count ?? item.artisans_count ?? item.count ?? item.total) : null;
  const img = typeof item === 'object'
    ? resolvePhotoUrl(pick(item, ['image_url', 'imageUrl', 'image', 'photoUrl'], '')) : null;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={String(name)}
    style={[s.card, { flexBasis: '47%', flexGrow: 1, minHeight: 104, justifyContent: 'space-between' }]}>
    {img
      ? <Image source={{ uri: img }} accessibilityLabel={String(name)}
          style={{ width: '100%', height: 56, borderRadius: 10, backgroundColor: C.tealSoft }} />
      : <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: C.tealSoft,
          alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={categoryIcon(String(name)) as any} size={21} color={C.tealDark} />
        </View>}
    <View style={{ gap: 2 }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{String(name)}</Text>
      {count != null && Number.isFinite(Number(count))
        ? <Text style={s.sub}>{Number(count)} {t('listed')}</Text> : null}
    </View>
  </Pressable>;
}

/* ---------------- Recent searches (device local only) ---------------- */

const RECENT_KEY = 'artiva_recent_searches_v1';
export function useRecentSearches() {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY).then((v) => {
      try { const a = JSON.parse(v || '[]'); if (Array.isArray(a)) setRecent(a.filter((x) => typeof x === 'string')); }
      catch { setRecent([]); }
    }).catch(() => {});
  }, []);
  const remember = useCallback((q: string) => {
    const term = q.trim(); if (!term) return;
    setRecent((prev) => {
      const next = [term, ...prev.filter((x) => x.toLowerCase() !== term.toLowerCase())].slice(0, 8);
      AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    setRecent([]); AsyncStorage.removeItem(RECENT_KEY).catch(() => {});
  }, []);
  return { recent, remember, clear };
}

/* ---------------- Payments ---------------- */

export function paymentAmountKobo(p: any): number | null {
  const v = p?.amount_kobo ?? p?.amountKobo ?? p?.total_kobo ?? p?.charged_kobo;
  if (v != null && Number.isFinite(Number(v))) return Number(v);
  const nairaAmt = p?.amount_naira ?? p?.amountNaira;
  if (nairaAmt != null && Number.isFinite(Number(nairaAmt))) return Math.round(Number(nairaAmt) * 100);
  return null;
}
export function paymentStatus(p: any): string {
  return String(p?.status || p?.payment_status || p?.state || '').toLowerCase();
}
export const isPendingPayment = (p: any) =>
  ['pending', 'processing', 'awaiting', 'held', 'escrow', 'in_escrow'].includes(paymentStatus(p));
export const isRefundPayment = (p: any) =>
  paymentStatus(p).includes('refund') || p?.type === 'refund' || p?.kind === 'refund';

export function PaymentRow({ item, onPress, selected }: any) {
  const amount = paymentAmountKobo(item);
  const title = pick(item, ['title', 'job_title', 'description', 'type', 'kind'], 'Payment');
  const ref = pick(item, ['reference', 'ref', 'id'], '');
  const when = item?.created_at || item?.createdAt || item?.paid_at || item?.date;
  const method = pick(item, ['method', 'channel', 'payment_method'], '');
  return <Pressable onPress={onPress} accessibilityRole="button"
    accessibilityLabel={`${t('Payment')} ${String(title)}`}
    style={[s.card, { gap: 6 }, selected && { borderColor: C.teal, borderWidth: 2 }]}>
    <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>
        {String(title).replace(/_/g, ' ')}
      </Text>
      {amount != null
        ? <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '900', color: C.tealDeep }}>{naira(amount)}</Text>
        : <Text style={s.sub}>{t('Amount not shown')}</Text>}
    </View>
    <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
      {paymentStatus(item) ? <StatusChip status={paymentStatus(item)} /> : null}
    </View>
    <MetaRow icon="card-outline" text={method ? String(method).replace(/_/g, ' ') : ''} />
    <MetaRow icon="receipt-outline" text={ref ? `${t('Reference')} ${ref}` : ''} />
    <MetaRow icon="calendar-outline"
      text={when ? new Date(when).toLocaleString() : ''} />
  </Pressable>;
}

export function DetailRows({ rows }: { rows: [string, any][] }) {
  const shown = rows.filter(([, v]) => v != null && v !== '');
  if (!shown.length) return null;
  return <View style={[s.card, { gap: 10 }]}>
    {shown.map(([label, v]) => <View key={label}
      style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }]}>
      <Text style={s.sub}>{t(label)}</Text>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1, textAlign: 'right' }}>{String(v)}</Text>
    </View>)}
  </View>;
}

/* ---------------- Map helpers ---------------- */

// Only records with real coordinates become pins. City or area text is
// never turned into a guessed position.
export function mappablePeople(items: any[]): { item: any; lat: number; lng: number }[] {
  const out: { item: any; lat: number; lng: number }[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    const c = validCoords(item) || validCoords(item?.location)
      || validCoords(item?.coordinates) || validCoords(item?.geo);
    if (c) out.push({ item, lat: c.lat, lng: c.lng });
  }
  return out;
}

export function regionFor(points: { lat: number; lng: number }[]) {
  const lat = points.reduce((a, p) => a + p.lat, 0) / points.length;
  const lng = points.reduce((a, p) => a + p.lng, 0) / points.length;
  const latSpan = Math.max(0.02, (Math.max(...points.map((p) => p.lat))
    - Math.min(...points.map((p) => p.lat))) * 1.5);
  const lngSpan = Math.max(0.02, (Math.max(...points.map((p) => p.lng))
    - Math.min(...points.map((p) => p.lng))) * 1.5);
  return { latitude: lat, longitude: lng, latitudeDelta: latSpan, longitudeDelta: lngSpan };
}
