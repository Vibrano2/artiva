import React from 'react';
import {Text} from 'react-native';
import {DetailScreen} from '../src/components/list';
import {s} from '../src/components/ui';
import {t} from '../src/lib/i18n';
export default function S(){ return <DetailScreen title="Guarantee" path="/api/guarantee/public">
  <Text style={s.sub}>{t('The 1% guarantee levy funds the guarantee fund. Eligible claims up to ₦50,000 within 30 days are reviewed; approval is not automatic.')}</Text>
</DetailScreen>; }
