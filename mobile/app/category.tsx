import React, { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { C } from '../src/lib/theme';
import { s, Page, Async, Btn, Chips, MenuRow } from '../src/components/ui';
import {
  useAllPages, unwrap, listOf, PeopleSection, SectionTitle, NotLive,
} from '../src/components/all-pages-customer';
import { enc } from '../src/lib/api';
import { t } from '../src/lib/i18n';

// Category detail: subcategories, artisans in the trade and fixed price
// services. /api/all-pages/discovery?trade= first, live artisans list as
// fallback. Subcategory filtering only narrows real records already
// returned; it never invents listings.
export default function Category() {
  const router = useRouter();
  const p = useLocalSearchParams<any>();
  const id = String(p.id || p.name || p.trade || '');
  const name = String(p.name || p.trade || p.id || 'Category');
  const [sub, setSub] = useState('All');
  const st = useAllPages(
    id ? `/api/all-pages/discovery?trade=${enc(name)}` : null,
    id ? `/api/artisans?trade=${enc(name)}&sort=recommended&limit=30` : null);
  const artisansSt = useAllPages(
    id ? `/api/artisans?trade=${enc(name)}&sort=recommended&limit=30` : null, null);
  const root = unwrap(st.data);
  const category = root.category
    || listOf(st.data, ['categories']).find((c: any) =>
      String(c.slug || '').toLowerCase() === id.toLowerCase()
      || String(c.name || '').toLowerCase() === name.toLowerCase())
    || {};
  const title = category.name || category.title || name;
  const description = category.description || root.description || '';

  const subcategories = useMemo(() => {
    const own = Array.isArray(category.subcategories) ? category.subcategories : [];
    const list = (own.length ? own
      : listOf(st.data, ['subcategories', 'sub_categories', 'children'])
        .filter((x: any) => !x?.category
          || String(x.category).toLowerCase() === name.toLowerCase()))
      .map((x: any) => (typeof x === 'string' ? x : x?.name || x?.title || x?.label))
      .filter(Boolean);
    return list;
  }, [st.data, category, name]);

  const artisans = useMemo(() => {
    const seen = new Set<string>();
    const list = [...listOf(artisansSt.data, ['artisans', 'items']),
      ...listOf(st.data, ['featured', 'popular', 'recommended', 'artisans'])]
      .filter((a: any) => { const k = String(a.uid || a.id || '');
        if (!k || seen.has(k)) return !!k ? false : true; seen.add(k); return true; });
    if (sub === 'All') return list;
    return list.filter((a: any) => {
      const fields = [a.subcategory, a.sub_category, a.specialty, a.trade, a.category,
        ...(Array.isArray(a.skills) ? a.skills : []),
        ...(Array.isArray(a.services) ? a.services.map((x: any) => x?.title || x) : [])];
      return fields.some((f) => String(f || '').toLowerCase() === sub.toLowerCase());
    });
  }, [st.data, artisansSt.data, sub]);
  const services = listOf(st.data, ['services', 'catalogue', 'fixed_price_services']);

  return <Page state={st}>
    <Stack.Screen options={{ title: t(String(title)) }} />
    <View style={{ backgroundColor: C.dark, borderRadius: 24, padding: 22, gap: 8,
      borderLeftWidth: 6, borderLeftColor: C.gold }}>
      <Text style={{ color: C.gold, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Category')}</Text>
      <Text style={{ color: C.onDark, fontSize: 28, fontFamily: 'Outfit-ExtraBold', fontWeight: '800' }}>{String(title)}</Text>
      {description
        ? <Text style={{ color: C.onDarkMuted, lineHeight: 20 }}>{String(description)}</Text>
        : <Text style={{ color: C.onDarkMuted, lineHeight: 20 }}>
            {t('Verified artisans, sealed quotes and payment held until the job is done.')}
          </Text>}
    </View>

    {!id ? <NotLive title="No category selected"
      sub="Open Explore and tap a category to see its artisans and services." /> : null}

    <Async state={st}>
      {st.notLive ? <NotLive title="This category is not live yet"
        sub="The server has no listing data for this category yet. Post a job and artisans will send sealed quotes." /> : null}

      {subcategories.length ? <View style={{ gap: 8 }}>
        <SectionTitle title="Subcategories" />
        <Chips options={['All', ...subcategories]} value={sub} onChange={setSub} />
      </View> : null}

      <PeopleSection title="Artisans" items={artisans}
        sub={sub === 'All' ? undefined : undefined}
        onOpen={(a: any) => router.push({ pathname: '/artisan', params: { id: a.uid || a.id } } as any)}
        emptyTitle={sub === 'All' ? 'No artisans listed in this category yet' : 'No artisans in this subcategory yet'}
        emptySub="Post a job describing the work and artisans will send sealed quotes." />

      {services.length ? <PeopleSection title="Fixed price services" kind="service"
        items={services}
        onOpen={(x: any) => (x.slug || x.id)
          ? router.push({ pathname: '/service', params: { id: x.slug || x.id } } as any)
          : undefined}
        emptyTitle="No fixed price services yet" /> : null}

      <MenuRow icon="map-outline" title="See this trade on the map"
        sub="Pins only where artisans shared a real location"
        onPress={() => router.push({ pathname: '/map-discovery', params: { trade: title } } as any)} />
      <Btn title="Post a job in this category"
        onPress={() => router.push('/(tabs)/post' as any)} />
      <Btn ghost title="Back to Explore" onPress={() => router.push('/explore' as any)} />
    </Async>
  </Page>;
}
