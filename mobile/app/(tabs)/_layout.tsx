import React, { useCallback, useEffect, useState } from 'react';
import { Tabs, useFocusEffect, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../../src/lib/theme';
import { t } from '../../src/lib/i18n';
import { useAuth } from '../../src/lib/auth';
import { loadInbox } from '../../src/lib/conversations';
import { TAB_ROUTES, badgeLabel } from '../../src/lib/rules';

// Mockup tab bar: Home / Messages / Post / Bookings / Profile, brand
// yellow active state. Search is not a tab: it stays registered with
// href:null so Home search/categories and /search deep links keep
// working and no screen is removed.
export default function TabsLayout() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);

  // Messages badge: server total_unread from conversations, with the
  // derived-inbox fallback inside loadInbox until that backend deploys.
  // Refreshed on focus and on every tab change.
  const refreshBadge = useCallback(() => {
    if (!user) { setUnread(0); return; }
    loadInbox(user.uid).then((r) => setUnread(r.totalUnread)).catch(() => {});
  }, [user?.uid]);
  useFocusEffect(refreshBadge);
  useEffect(() => { refreshBadge(); }, [pathname, refreshBadge]);

  const icon = (name: any, big = false) => ({ color, size }: any) => (
    <Ionicons name={name} color={color} size={big ? size + 6 : size} />
  );
  const byName: Record<string, any> = Object.fromEntries(TAB_ROUTES.map((r) => [r.name, r]));

  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: C.gold,
      tabBarInactiveTintColor: C.muted,
      tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      tabBarBadgeStyle: { backgroundColor: C.gold, color: C.ink, fontWeight: '800', fontSize: 11 },
      tabBarStyle: {
        height: 58 + insets.bottom,
        paddingBottom: Math.max(insets.bottom, 8),
        paddingTop: 6,
        backgroundColor: C.card,
        borderTopColor: C.line,
      },
    }}>
      <Tabs.Screen name="index" options={{ title: t(byName.index.title), tabBarIcon: icon(byName.index.icon) }} />
      <Tabs.Screen name="messages" options={{
        title: t(byName.messages.title),
        tabBarIcon: icon(byName.messages.icon),
        tabBarBadge: badgeLabel(unread),
      }} />
      <Tabs.Screen name="post" options={{ title: t(byName.post.title), tabBarIcon: icon(byName.post.icon, true) }} />
      <Tabs.Screen name="bookings" options={{ title: t(byName.bookings.title), tabBarIcon: icon(byName.bookings.icon) }} />
      <Tabs.Screen name="profile" options={{ title: t(byName.profile.title), tabBarIcon: icon(byName.profile.icon) }} />
      <Tabs.Screen name="search" options={{ href: null, title: t('Search') }} />
    </Tabs>
  );
}
