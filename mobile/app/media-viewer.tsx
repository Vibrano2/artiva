import React, { useState } from 'react';
import { View, Text, Image, ScrollView, Linking, Pressable, useWindowDimensions } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../src/lib/theme';
import { s, Btn, Empty } from '../src/components/ui';
import { resolvePhotoUrl } from '../src/lib/api';
import { t } from '../src/lib/i18n';

// Full screen media viewer. Params: url, type (image or video), title,
// caption. Images render here. Video has no in-app player in this
// build, so it shows an honest placeholder and opens the real file
// with the device player through Linking. No url means no media is
// invented to fill the screen.
export default function MediaViewer() {
  const router = useRouter();
  const p = useLocalSearchParams<any>();
  const { width, height } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const [openError, setOpenError] = useState('');
  const raw = String(p.url || p.uri || '');
  const url = resolvePhotoUrl(raw) || (raw.startsWith('http') ? raw : null);
  const isVideo = String(p.type || '').toLowerCase() === 'video'
    || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(raw);
  const title = String(p.title || (isVideo ? 'Video' : 'Photo'));
  const caption = String(p.caption || '');

  const openExternal = async () => {
    if (!url) return;
    setOpenError('');
    try {
      const ok = await Linking.canOpenURL(url);
      if (!ok) throw new Error('no handler');
      await Linking.openURL(url);
    } catch {
      setOpenError(t('This file could not be opened on this device.'));
    }
  };

  return <View style={{ flex: 1, backgroundColor: C.darker }}>
    <Stack.Screen options={{ title: t(title),
      headerStyle: { backgroundColor: C.darker }, headerTintColor: C.onDark }} />
    {!url ? <View style={{ flex: 1, justifyContent: 'center', padding: 16, gap: 12 }}>
        <Empty icon="image-outline" title="No media to show"
          sub="This item has no photo or video attached. Nothing is shown in its place." />
        <Btn ghost title="Go back" onPress={() => router.back()} />
      </View>
    : isVideo ? <View style={{ flex: 1, justifyContent: 'center', padding: 16, gap: 14 }}>
        <View style={{ alignItems: 'center', gap: 12, paddingVertical: 36,
          borderRadius: 20, borderWidth: 1, borderColor: C.tealDeep, backgroundColor: C.dark }}>
          <Pressable onPress={openExternal} accessibilityRole="button"
            accessibilityLabel={t('Play video')}
            style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.gold,
              alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={38} color={C.ink} />
          </Pressable>
          <Text style={{ color: C.onDark, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', fontSize: 18 }}>{title}</Text>
          <Text style={{ color: C.onDarkMuted, textAlign: 'center', paddingHorizontal: 20, lineHeight: 20 }}>
            {t('Video plays in your device player. Tap play to open the real file.')}
          </Text>
        </View>
        {caption ? <Text style={{ color: C.onDarkMuted, lineHeight: 20 }}>{caption}</Text> : null}
        {openError ? <Text style={{ color: C.gold }}>{openError}</Text> : null}
        <Btn title="Open video" onPress={openExternal} />
        <Btn ghost title="Go back" onPress={() => router.back()} />
      </View>
    : failed ? <View style={{ flex: 1, justifyContent: 'center', padding: 16, gap: 12 }}>
        <Empty icon="cloud-offline-outline" title="Photo could not load"
          sub="Check your connection, then try again. The photo itself is unchanged." />
        <Btn title="Retry" onPress={() => setFailed(false)} />
        <Btn ghost title="Open original" onPress={openExternal} />
        {openError ? <Text style={{ color: C.gold }}>{openError}</Text> : null}
      </View>
    : <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
          maximumZoomScale={3} minimumZoomScale={1} centerContent>
          <Image source={{ uri: url }} accessibilityLabel={title}
            onError={() => setFailed(true)} resizeMode="contain"
            style={{ width, height: Math.max(320, height - 220) }} />
        </ScrollView>
        <View style={{ padding: 16, gap: 8 }}>
          <Text style={{ color: C.onDark, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', fontSize: 16 }}>{title}</Text>
          {caption ? <Text style={{ color: C.onDarkMuted, lineHeight: 20 }}>{caption}</Text> : null}
          <Text style={{ color: C.onDarkMuted, fontSize: 12 }}>
            {t('Pinch to zoom where supported.')}
          </Text>
          <Btn ghost title="Open original" onPress={openExternal} />
          {openError ? <Text style={{ color: C.gold }}>{openError}</Text> : null}
        </View>
      </View>}
  </View>;
}
