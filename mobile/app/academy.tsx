import React from 'react';
import {View} from 'react-native';
import {useRouter} from 'expo-router';
import {ListScreen} from '../src/components/list';
import {MenuRow} from '../src/components/ui';
export default function S(){const router=useRouter();
 return <View style={{flex:1}}><ListScreen title="Artisan Academy" kind="academy" href="/academy-module" path="/api/academy" empty="No academy modules yet"/>
 <View style={{padding:18,paddingTop:0,gap:10}}>
  <MenuRow icon="ribbon-outline" title="Certificate and checklist" sub="Onboarding progress and Academy Certified badge" onPress={()=>router.push('/academy-certificate' as any)}/>
  <MenuRow icon="wallet-outline" title="Bank account for payouts" sub="Register or update in Wallet" onPress={()=>router.push('/wallet' as any)}/>
 </View></View>;}
