import React, { useCallback, useEffect, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { Tabs, useFocusEffect, usePathname, useRouter } from 'expo-router';
import {BrandIcon} from '../../src/components/brand-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, F, SHADOW_LIFT, SHADOW_YELLOW } from '../../src/lib/theme';
import { t } from '../../src/lib/i18n';
import { useAuth } from '../../src/lib/auth';
import { loadInbox } from '../../src/lib/conversations';
import { syncBadge } from '../../src/lib/push';
import { badgeLabel } from '../../src/lib/rules';
import { roleOf, visibleTabNames, CUSTOMER_TAB_ROUTES, ARTISAN_TAB_ROUTES } from '../../src/lib/artisan';
import { tabLabelFontSize, TAB_LABEL_MAX_FONT_MULTIPLIER, TAB_LABEL_MIN_FONT_SCALE } from '../../src/lib/tab-labels';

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
  const { width: windowWidth } = useWindowDimensions();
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

  // Premium tab bar (Part A): white floating-ish bar with rounded top
  // corners and a lifted shadow. The active tab sits in a solid teal pill
  // with a brand-yellow dot; Post is a raised yellow circle. Labels stay
  // readable: active ink/teal, inactive muted. No gradients.
  const icon = (name: any, isPost = false) => ({ focused, size }: any) => {
    if (isPost) {
      return (
        <View style={{
          width: 54, height: 54, borderRadius: 27, marginTop: -22,
          backgroundColor: C.yellow, borderWidth: 3, borderColor: '#FFFFFF',
          alignItems: 'center', justifyContent: 'center', ...SHADOW_YELLOW,
        }}>
          <BrandIcon name="add" color={C.ink} size={30} />
        </View>
      );
    }
    if (focused) {
      return (
        <View style={{
          minWidth: 46, height: 32, borderRadius: 999, paddingHorizontal: 10,
          backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center',
        }}>
          <BrandIcon name={name} color="#FFFFFF" size={size - 2} />
          <View style={{
            position: 'absolute', top: -2, right: 6, width: 8, height: 8,
            borderRadius: 4, backgroundColor: C.yellow, borderWidth: 1.5, borderColor: '#FFFFFF',
          }} />
        </View>
      );
    }
    return (
      <View style={{ minWidth: 46, height: 32, alignItems: 'center', justifyContent: 'center' }}>
        <BrandIcon name={name} color={C.muted} size={size - 2} />
      </View>
    );
  };
  const routes = [...CUSTOMER_TAB_ROUTES, ...ARTISAN_TAB_ROUTES];
  const byName: Record<string, any> = Object.fromEntries(routes.map((r) => [r.name, r]));
  // Full-width centred label with capped scaling and shrink-to-fit, so
  // Messages / Bookings never ellipsize at 360dp or large system fonts
  // (owner screenshot showed "Messag...").
  const label = (name: string) => ({ color }: any) => (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={TAB_LABEL_MIN_FONT_SCALE}
      maxFontSizeMultiplier={TAB_LABEL_MAX_FONT_MULTIPLIER}
      style={{
        width: '100%', textAlign: 'center', paddingHorizontal: 1,
        fontFamily: F.bold, fontWeight: '700', letterSpacing: -0.2,
        fontSize: tabLabelFontSize(windowWidth), color,
      }}>
      {t(byName[name]?.title || name)}
    </Text>
  );
  const opts = (name: string, extra: any = {}) => ({
    title: t(byName[name]?.title || name),
    tabBarLabel: label(name),
    tabBarIcon: icon(byName[name]?.icon || 'ellipse-outline', name === 'post'),
    ...(visible.has(name) ? {} : { href: null }),
    ...extra,
  });

  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: C.tealDark,
      tabBarInactiveTintColor: C.muted,
      tabBarItemStyle: { paddingHorizontal: 0 },
      tabBarBadgeStyle: { backgroundColor: C.yellow, color: C.ink, fontFamily: F.extra, fontWeight: '800', fontSize: 11 },
      tabBarStyle: {
        height: 66 + insets.bottom,
        paddingBottom: Math.max(insets.bottom, 10),
        paddingTop: 8,
        backgroundColor: C.card,
        borderTopWidth: 0,
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        ...SHADOW_LIFT,
        shadowOffset: { width: 0, height: -4 },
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
