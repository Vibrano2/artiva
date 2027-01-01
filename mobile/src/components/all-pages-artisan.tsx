import React, { useCallback, useState } from 'react';
import { View, Text, Pressable, Switch, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, naira, pick, asList } from '../lib/theme';
import { s, Btn, Empty, SkeletonList, StatusChip } from './ui';
import { t } from '../lib/i18n';

// Shared pieces for the all-pages artisan, business and AI screens.
// Mockup palette only (theme C): deep teal ground, white cards, brand
// yellow #F5B700 accent. No gradients. Server data only: nothing here
// invents balances, points, prices, scores or statuses. Endpoints that
// are not live yet answer 404 and render a calm not-available card
// instead of an error, and failed actions say nothing was changed.

export const is404 = (state: any) =>
  Number(state?.errObj?.status) === 404 || /\b404\b/.test(String(state?.err || ''));

export function NotYet({ title, sub }: any) {
  return <View style={[s.card, { backgroundColor: C.goldSoft, borderColor: C.gold, gap: 4 }]}>
    <View style={[s.row, { gap: 8 }]}>
      <Ionicons name="time-outline" size={20} color={C.amber} />
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>{t(title || 'Not available yet')}</Text>
    </View>
    <Text style={{ color: C.ink, lineHeight: 20 }}>
      {t(sub || 'This part is not live on the server yet. Nothing has been charged or changed. Check back soon.')}
    </Text>
  </View>;
}

// Loading, graceful 404, other errors with retry, then children.
export function Gate({ state, notYetTitle, notYetSub, children }: any) {
  if (!state) return children;
  if (state.loading && !state.data) return <SkeletonList rows={3} />;
  if (state.err && !state.data) {
    if (is404(state)) return <NotYet title={notYetTitle} sub={notYetSub} />;
    return <View style={{ gap: 12 }}>
      <Empty icon="cloud-offline-outline" title="Could not load" sub={String(state.err)} />
      <Btn title="Retry" onPress={state.reload} />
    </View>;
  }
  return children;
}

export function Hero({ eyebrow, title, sub, children }: any) {
  return <View style={{ backgroundColor: C.dark, borderRadius: 24, padding: 22, gap: 8,
    borderLeftWidth: 6, borderLeftColor: C.gold }}>
    {eyebrow ? <Text style={{ color: C.gold, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t(eyebrow)}</Text> : null}
    <Text style={{ color: C.onDark, fontSize: 28, fontFamily: 'Outfit-ExtraBold', fontWeight: '800' }}>{typeof title === 'string' ? t(title) : title}</Text>
    {sub ? <Text style={{ color: C.onDarkMuted, lineHeight: 20 }}>{t(sub)}</Text> : null}
    {children}
  </View>;
}

export function Section({ title, sub, children }: any) {
  return <View style={{ gap: 10 }}>
    <Text style={s.h2}>{t(title)}</Text>
    {sub ? <Text style={s.sub}>{t(sub)}</Text> : null}
    {children}
  </View>;
}

export function KV({ rows }: { rows: [string, any][] }) {
  const shown = rows.filter(([, v]) => v != null && v !== '');
  if (!shown.length) return null;
  return <View style={[s.card, { gap: 10 }]}>
    {shown.map(([label, v]) => <View key={label} style={[s.row, { justifyContent: 'space-between', gap: 12 }]}>
      <Text style={s.sub}>{t(label)}</Text>
      <Text selectable style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1, textAlign: 'right' }}>{String(v)}</Text>
    </View>)}
  </View>;
}

// First array found under any of the given keys, at data or data.data.
export function listOf(data: any, keys: string[] = []): any[] {
  const roots = [data?.data, data];
  for (const root of roots) {
    if (Array.isArray(root)) return root;
    for (const k of keys) if (Array.isArray(root?.[k])) return root[k];
  }
  return asList(data?.data || data);
}

export function objOf(data: any, keys: string[] = []): any {
  for (const k of keys) {
    if (data?.data?.[k] && typeof data.data[k] === 'object') return data.data[k];
    if (data?.[k] && typeof data[k] === 'object' && !Array.isArray(data[k])) return data[k];
  }
  return data?.data || data || {};
}

// Money from server fields only. Kobo fields win; plain naira fields
// are converted for display. Returns null when the server sent none.
export function moneyOf(item: any): string | null {
  const kobo = item?.amount_kobo ?? item?.price_kobo ?? item?.total_kobo ?? item?.balance_kobo
    ?? item?.earnings_kobo ?? item?.released_kobo ?? item?.pending_kobo;
  if (kobo != null && Number.isFinite(Number(kobo))) return naira(kobo);
  const plain = item?.amount ?? item?.price ?? item?.total;
  if (plain != null && Number.isFinite(Number(plain))) return naira(Math.round(Number(plain) * 100));
  return null;
}

export const fmtDate = (v: any) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('en-NG',
    { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};
export const fmtDay = (v: any) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-NG',
    { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
};

// Generic server record card: title, description, status, money, date.
export function RecordCard({ item, onPress, titleKeys, subKeys, right }: any) {
  const title = pick(item, titleKeys || ['title', 'name', 'label', 'subject', 'trade', 'category', 'reference', 'type'], t('Record'));
  const sub = pick(item, subKeys || ['description', 'subtitle', 'note', 'message', 'reason', 'city', 'area'], '');
  const money = moneyOf(item);
  const when = item?.created_at || item?.date || item?.starts_at || item?.scheduled_for || item?.expires_at;
  return <Pressable accessibilityRole={onPress ? 'button' : undefined}
    accessibilityLabel={String(title)} onPress={onPress} style={[s.card, { gap: 4 }]}>
    <View style={[s.row, { justifyContent: 'space-between', gap: 10 }]}>
      <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>{String(title)}</Text>
      {right || (money ? <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{money}</Text> : null)}
    </View>
    {sub ? <Text style={s.sub}>{String(sub)}</Text> : null}
    <View style={[s.row, { gap: 8, flexWrap: 'wrap' }]}>
      {item?.status ? <StatusChip status={item.status} /> : null}
      {when ? <Text style={s.sub}>{fmtDate(when)}</Text> : null}
      {onPress ? <Ionicons name="chevron-forward" size={16} color={C.muted} /> : null}
    </View>
  </Pressable>;
}

export function ToggleRow({ label, sub, value, onChange }: any) {
  return <View style={[s.row, { justifyContent: 'space-between', gap: 12 }]}>
    <View style={{ flex: 1 }}>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t(label)}</Text>
      {sub ? <Text style={s.sub}>{t(sub)}</Text> : null}
    </View>
    <Switch accessibilityLabel={t(label)} value={!!value} onValueChange={onChange}
      trackColor={{ false: C.line, true: C.teal }} thumbColor={value ? C.gold : '#fff'} />
  </View>;
}

// Single-choice radio rows (accounts, members, plans, reasons).
export function SelectList({ options, value, onChange, emptyText }: any) {
  if (!options?.length) return emptyText ? <Text style={s.sub}>{t(emptyText)}</Text> : null;
  return <View style={{ gap: 8 }}>
    {options.map((o: any) => {
      const on = String(value) === String(o.value);
      return <Pressable key={String(o.value)} accessibilityRole="radio"
        accessibilityLabel={t(String(o.label))} accessibilityState={{ selected: on }}
        onPress={() => onChange(o.value)}
        style={[s.card, s.row, { gap: 10, borderColor: on ? C.gold : C.line,
          backgroundColor: on ? C.goldSoft : C.card }]}>
        <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20}
          color={on ? C.tealDark : C.muted} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t(String(o.label))}</Text>
          {o.sub ? <Text style={s.sub}>{t(String(o.sub))}</Text> : null}
        </View>
        {o.right ? <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{o.right}</Text> : null}
      </Pressable>;
    })}
  </View>;
}

// Busy-aware action runner. A 404 means the feature is not live yet:
// say so plainly and confirm nothing was changed or charged.
export function useAction() {
  const [busy, setBusy] = useState('');
  const run = useCallback(async (key: string, fn: () => Promise<any>,
    success?: string, onDone?: (r: any) => void, onError?: (e: any) => boolean) => {
    setBusy(key);
    try {
      const r = await fn();
      if (success) Alert.alert(t('Done'), t(success));
      onDone?.(r);
      return r;
    } catch (e: any) {
      if (onError?.(e)) return null;
      if (Number(e?.status) === 404) {
        Alert.alert(t('Not available yet'),
          t('This part is not live on the server yet. Nothing was changed and nothing was charged.'));
      } else {
        Alert.alert(t('Could not complete'), e?.message || t('Please try again.'));
      }
      return null;
    } finally { setBusy(''); }
  }, []);
  return { busy, run };
}

export const confirm = (title: string, body: string, onConfirm: () => void,
  confirmLabel = 'Confirm') => Alert.alert(t(title), t(body), [
  { text: t('Cancel'), style: 'cancel' },
  { text: t(confirmLabel), onPress: onConfirm },
]);
