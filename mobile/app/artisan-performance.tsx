import React from 'react';
import { Stack, router } from 'expo-router';
import { Page, MenuRow } from '../src/components/ui';
import { PerformanceSection, OnboardingSection, CalendarConflictsSection } from '../src/components/batch10';
import { t } from '../src/lib/i18n';

// Artisan detail: real performance counts, onboarding checklist and
// calendar conflicts, plus links into reviews, settings and help.
export default function ArtisanPerformance() {
  return <Page>
    <Stack.Screen options={{ title: t('Performance') }} />
    <PerformanceSection />
    <OnboardingSection />
    <CalendarConflictsSection />
    <MenuRow icon="star-outline" title="My reviews" sub="Ratings, replies and reputation"
      onPress={() => router.push('/artisan-reviews' as any)} />
    <MenuRow icon="briefcase-outline" title="My services" sub="Fixed-price services and bookings"
      onPress={() => router.push('/my-services' as any)} />
    <MenuRow icon="create-outline" title="Edit artisan profile" sub="Pause, portfolio and qualifications"
      onPress={() => router.push('/artisan-edit' as any)} />
    <MenuRow icon="settings-outline" title="Settings" sub="Pause account, privacy and help"
      onPress={() => router.push('/settings' as any)} />
    <MenuRow icon="help-buoy-outline" title="Support" sub="Ask Artiva for help"
      onPress={() => router.push('/support' as any)} />
  </Page>;
}
