import React from 'react';
import { Stack } from 'expo-router';
import { Page } from '../src/components/ui';
import { BlockedUsersPanel } from '../src/components/batch9';
import { t } from '../src/lib/i18n';
export default function Blocked() {
  return <Page><Stack.Screen options={{ title: t('Blocked users') }} />
    <BlockedUsersPanel />
  </Page>;
}
