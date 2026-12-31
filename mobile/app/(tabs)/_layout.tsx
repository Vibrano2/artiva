import React, { useCallback, useEffect, useState } from 'react';
import { Tabs, useFocusEffect, usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../../src/lib/theme';
import { t } from '../../src/lib/i18n';
import { useAuth } from '../../src/lib/auth';
import { loadInbox } from '../../src/lib/conversations';
import { syncBadge } from '../../src/lib/push';
import { badgeLabel } from '../../src/lib/rules';
import { roleOf, visibleTabNames, CUSTOMER_TAB_ROUTES, ARTISAN_TAB_ROUTES } from '../../src/lib/artisan';

// Role-aware tabs (Batch 5). Customer keeps the approved mockup tabs
// Home / Messages / Post / Bookings / Profile. Artisan accounts get
// Dashboard / Jobs / Calendar / Wallet / Profile. Role comes from the
// real profile API; the backend has one role per account, so there is
// no dual-role switch. Every screen stays registered with href:null
// when it is not a visible tab, so deep links keep working and no
// screen is removed. Messages stays reachable for artisans from
// Dashboard, Jobs and Profile with the unread badge.
export default function TabsLayout() {
  const { user, profile } = useAuth();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const role = roleOf(profile);
  const visible = new Set(visibleTabNames(role));

  const refreshBadge = useCallback(() => {
    if (!user) { setUnread(0); syncBadge(0); return; }
    loadInbox(user.uid).then((r) => { setUnread(r.totalUnread); syncBadge(r.totalUnread); }).catch(() => {});
  }, [user?.uid]);
  useFocusEffect(refreshBadge);
  useEffect(() => { refreshBadge(); }, [pathname, refreshBadge]);
  // Artisan accounts land on Dashboard, not the hidden customer Home.
  useEffect(() => {
    if (role === 'artisan' && (pathname === '/' || pathname === '/index')) router.replace('/dashboard' as any);
  }, [role, pathname]);

  const icon = (name: any, big = false) => ({ color, size }: any) => (
    <Ionicons name={name} color={color} size={big ? size + 6 : size} />
  );
  const routes = [...CUSTOMER_TAB_ROUTES, ...ARTISAN_TAB_ROUTES];
  const byName: Record<string, any> = Object.fromEntries(routes.map((r) => [r.name, r]));
  const opts = (name: string, extra: any = {}) => ({
    title: t(byName[name]?.title || name),
    tabBarIcon: icon(byName[name]?.icon || 'ellipse-outline', name === 'post'),
    ...(visible.has(name) ? {} : { href: null }),
    ...extra,
  });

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
      <Tabs.Screen name="dashboard" options={opts('dashboard')} />
      <Tabs.Screen name="index" options={opts('index')} />
      <Tabs.Screen name="jobs" options={opts('jobs')} />
      <Tabs.Screen name="messages" options={opts('messages', { tabBarBadge: badgeLabel(unread) })} />
      <Tabs.Screen name="post" options={opts('post')} />
      <Tabs.Screen name="calendar" options={opts('calendar')} />
      <Tabs.Screen name="bookings" options={opts('bookings')} />
      <Tabs.Screen name="wallet" options={opts('wallet')} />
      <Tabs.Screen name="profile" options={opts('profile')} />
      <Tabs.Screen name="search" options={{ href: null, title: t('Search') }} />
    </Tabs>
  );
}
