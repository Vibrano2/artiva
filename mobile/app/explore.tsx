import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import {BrandIcon} from '../src/components/brand-icons';
import { C, F, TRADES } from '../src/lib/theme';
import { s, Page, Async, Btn, Field, MenuRow, Chips, HeroPanel, SectionHead } from '../src/components/ui';
import {
  useAllPages, unwrap, listOf, PeopleSection, CategoryTile,
  useRecentSearches, NotLive,
} from '../src/components/all-pages-customer';
import { useAuth } from '../src/lib/auth';
import { t } from '../src/lib/i18n';

// Explore: every category, plus featured, recommended, nearby, popular
// and recently viewed rails. Data comes from /api/all-pages/discovery,
// falling back to the live artisans list. Rails with no real records
// stay honestly empty. Recent searches are kept on this device only.
export default function Explore() {
  const router = useRouter();
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const { recent, remember, clear } = useRecentSearches();
  const st = useAllPages('/api/all-pages/discovery', '/api/artisans?sort=recommended&limit=30');
  const recentSt = useAllPages(
    user ? null : null,
    user ? '/api/clients/me/recently-viewed' : null);
  const root = unwrap(st.data);
  const fromAllPages = st.source === 'all-pages';

  const categories = useMemo(() => {
    const list = listOf(st.data, ['categories', 'trades']);
    return list.length ? list : TRADES;
  }, [st.data]);
  const rail = (keys: string[]) => (fromAllPages ? listOf(st.data, keys) : []);
  const featured = rail(['featured', 'featured_artisans']);
  const recommended = fromAllPages
    ? rail(['recommended', 'recommended_artisans'])
    : listOf(st.data, ['artisans']);
  const nearby = rail(['nearby', 'nearby_artisans']);
  const popular = rail(['popular', 'popular_artisans', 'popular_services']);
  const viewed = fromAllPages && rail(['recently_viewed', 'recentlyViewed']).length
    ? rail(['recently_viewed', 'recentlyViewed'])
    : listOf(recentSt.data, ['artisans', 'recently_viewed', 'items']);

  const suggestions = useMemo(() => {
    const server = listOf(st.data, ['suggestions', 'search_suggestions'])
      .map((x: any) => (typeof x === 'string' ? x : x?.label || x?.name || x?.query))
      .filter(Boolean);
    const pool = server.length ? server : TRADES;
    const term = q.trim().toLowerCase();
    return (term ? pool.filter((x: string) => x.toLowerCase().includes(term)) : pool).slice(0, 8);
  }, [st.data, q]);

  const openArtisan = (a: any) =>
    router.push({ pathname: '/artisan', params: { id: a.uid || a.id } } as any);
  const openCategory = (c: any) => {
    const name = typeof c === 'string' ? c : (c.name || c.title || c.trade || c.slug || c.id);
    router.push({ pathname: '/category', params: { id: c?.slug || c?.id || name, name } } as any);
  };
  const search = (term: string) => {
    const value = term.trim(); if (!value) return;
    remember(value);
    router.push({ pathname: '/(tabs)/search', params: { trade: value } } as any);
  };

  return <Page state={st}>
    <Stack.Screen options={{ title: t('Explore') }} />
    <View style={{ marginTop: 8 }}>
      <HeroPanel logo title="Explore every trade"
        sub="Browse every trade, then hire with payment held safely until the job is done."
        style={{ paddingBottom: 46 }} />
    </View>
    <View style={{ marginTop: -26, marginHorizontal: 8, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10, shadowColor: C.tealDeep, shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 }}>
      <Field value={q} onChangeText={setQ} returnKeyType="search"
        onSubmitEditing={() => search(q)}
        placeholder="Search a trade or service, e.g. Plumber" />
      {q.trim() ? <Btn variant="yellow" title="Search" onPress={() => search(q)} /> : null}
    </View>

    {suggestions.length ? <View style={{ gap: 8 }}>
      <SectionHead title="Suggestions" />
      <Chips options={suggestions} value="" onChange={(v: string) => { setQ(v); search(v); }} />
    </View> : null}

    {recent.length ? <View style={{ gap: 8 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={[s.row, { gap: 8 }]}>
          <Text style={s.h2}>{t('Recent searches')}</Text>
          <View style={{ backgroundColor: C.gold, borderRadius: 999, minWidth: 24, height: 24, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.ink, fontFamily: F.extra, fontWeight: '800', fontSize: 12 }}>{recent.length}</Text>
          </View>
        </View>
        <Pressable onPress={clear} accessibilityRole="button" accessibilityLabel={t('Clear recent searches')}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
          <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>{t('Clear')}</Text>
        </Pressable>
      </View>
      <Text style={s.sub}>{t('Saved on this device only.')}</Text>
      {recent.map((term) => <Pressable key={term} onPress={() => search(term)}
        accessibilityRole="button" accessibilityLabel={term}
        style={[s.card, s.row, { minHeight: 52 }]}>
        <BrandIcon name="time-outline" size={18} color={C.teal} />
        <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink, flex: 1 }}>{term}</Text>
        <BrandIcon name="arrow-up-outline" size={16} color={C.muted} />
      </Pressable>)}
    </View> : null}

    <MenuRow icon="map-outline" title="Find artisans on the map"
      sub="Only artisans who shared a real location appear as pins"
      onPress={() => router.push('/map-discovery' as any)} />

    <Async state={st}>
      {st.notLive ? <NotLive title="Explore is not live yet"
        sub="Categories below are the trades Artiva covers. Listings will appear here once the server endpoint is live." /> : null}

      <SectionHead title="All categories"
        sub="Tap a category to see subcategories, artisans and fixed price services." />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {categories.map((c: any, i: number) =>
          <CategoryTile key={c?.slug || c?.id || c?.name || c || i} item={c}
            onPress={() => openCategory(c)} />)}
      </View>

      <PeopleSection title="Featured" items={featured} onOpen={openArtisan}
        emptyTitle="No featured artisans yet"
        emptySub="Featured artisans will show here when Artiva promotes real listings." />
      <PeopleSection title="Recommended for you" items={recommended} onOpen={openArtisan}
        emptyTitle="No recommendations yet"
        emptySub="Browse a category or post a job and recommendations will build from real activity." />
      <PeopleSection title="Nearby" items={nearby} onOpen={openArtisan}
        sub="Based on locations artisans actually shared. No location, no nearby claim."
        emptyTitle="No nearby artisans to show"
        emptySub="Artisans near you will show here once they share a location. Try the map or search by area." />
      <PeopleSection title="Popular" items={popular} onOpen={openArtisan}
        emptyTitle="Nothing popular to show yet"
        emptySub="Popular artisans and services will show here from real bookings." />
      {user
        ? <PeopleSection title="Recently viewed" items={viewed} onOpen={openArtisan}
            emptyTitle="Nothing viewed yet"
            emptySub="Artisans you open will show here so you can find them again." />
        : <View style={s.card}>
            <Text style={s.h2}>{t('Recently viewed')}</Text>
            <Text style={s.sub}>{t('Sign in to see artisans you viewed recently.')}</Text>
            <Btn ghost title="Sign in" onPress={() => router.push('/auth' as any)} />
          </View>}
      {root?.note ? <Text style={s.sub}>{String(root.note)}</Text> : null}
    </Async>
  </Page>;
}
