import React from 'react';
import {Text} from 'react-native';
import {DetailScreen} from '../src/components/list';
import {s} from '../src/components/ui';
import {t} from '../src/lib/i18n';
export default function S(){ return <DetailScreen title="Referrals" path="/api/referrals/me">
  <Text style={s.sub}>{t('Earn ₦1,000 wallet credit when someone you invite completes their first paid job.')}</Text>
</DetailScreen>; }
