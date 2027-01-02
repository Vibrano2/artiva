import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C } from '../src/lib/theme';
import { useAuth } from '../src/lib/auth';

// Bootstrap route only. The native splash (expo-splash-screen, held in
// app/_layout.tsx until fonts + auth are ready, minimum about one
// second) is the one splash the user sees; this screen stays the same
// dark ground underneath it and routes as soon as the session resolves,
// with a hard fallback so a hung bootstrap never strands the user here.
const BOOTSTRAP_TIMEOUT_MS = 6000;

export default function Bootstrap() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const routed = useRef(false);
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    let live = true;
    const go = async () => {
      if (!live || routed.current) return;
      routed.current = true;
      let seen: string | null = null;
      try { seen = await AsyncStorage.getItem('artiva_onboarding_seen_v1'); } catch { seen = null; }
      if (!live) return;
      router.replace(userRef.current || seen ? '/(tabs)' : '/onboarding');
    };
    if (!loading) { go(); return () => { live = false; }; }
    const id = setTimeout(go, BOOTSTRAP_TIMEOUT_MS);
    return () => { live = false; clearTimeout(id); };
  }, [loading, router]);

  return <View style={{ flex: 1, backgroundColor: C.darker }} />;
}
