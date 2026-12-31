import React from 'react';
import { Stack } from 'expo-router';
import ArtisanDashboard from '../src/components/artisan-dashboard';
import { t } from '../src/lib/i18n';

// Deep-link route kept; artisan accounts also get this as the Dashboard tab.
export default function Dash() {
  return <><Stack.Screen options={{ title: t('Artisan Dashboard') }} /><ArtisanDashboard /></>;
}
