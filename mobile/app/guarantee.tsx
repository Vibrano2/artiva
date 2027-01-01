import React from 'react';
import {Text} from 'react-native';
import {useRouter} from 'expo-router';
import {DetailScreen} from '../src/components/list';
import {s,Btn,MenuRow,SectionHead} from '../src/components/ui';
import {t} from '../src/lib/i18n';
export default function S(){const router=useRouter();
 return <DetailScreen title="Guarantee" path="/api/guarantee/public">
  <Text style={s.sub}>{t('The 1% guarantee levy funds the guarantee fund. Eligible claims up to ₦50,000 within 30 days are reviewed; approval is not automatic.')}</Text>
  <SectionHead title="How to claim"/>
  <Text style={s.sub}>{t('Open a claim for a completed job, describe the loss and add photo evidence. Artiva reviews eligibility from the levy paid on that job.')}</Text>
  <Btn variant="yellow" title="My guarantee claims" onPress={()=>router.push('/guarantee-claims' as any)}/>
  <MenuRow icon="help-circle-outline" title="Help centre" onPress={()=>router.push('/help' as any)}/>
 </DetailScreen>;}
