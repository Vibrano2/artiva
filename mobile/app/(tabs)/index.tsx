import React from 'react';
import {View,Text,Pressable,Image} from 'react-native';
import {useRouter} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C,TRADES,asList,pick,naira} from '../../src/lib/theme';
import {s,Page,Async,Empty,useApi,MenuRow} from '../../src/components/ui';
import {ArtisanCard} from '../../src/components/cards';
import {useAuth} from '../../src/lib/auth';
import {t} from '../../src/lib/i18n';
const ICONS:any={Electricians:'flash-outline',Plumbers:'water-outline',Carpenters:'hammer-outline','AC technicians':'snow-outline',Mechanics:'car-outline',Barbers:'cut-outline',Tailors:'shirt-outline',Painters:'color-palette-outline'};
export default function Home(){
  const router=useRouter(); const {user,profile}=useAuth();
  const st=useApi('/api/artisans?limit=10');
  const wallet=useApi(user?'/api/wallet/me':null);
  const list=asList(st.data);
  const name=pick(profile||{},['first_name','firstName','name'],user?.displayName||'there');
  return <Page state={st}>
    <View style={[s.row,{justifyContent:'space-between',marginTop:24}]}>
      <View><Text style={s.sub}>{t('Hi,')} {String(name)}</Text><Text style={s.h1}>{t('Find trusted artisans')}</Text></View>
      <Pressable onPress={()=>router.push('/notifications')}><Ionicons name="notifications-outline" size={26} color={C.ink}/></Pressable>
    </View>
    <Pressable onPress={()=>router.push('/(tabs)/search')} style={[s.input,s.row]}><Ionicons name="search-outline" size={18} color={C.muted}/><Text style={{color:C.muted}}>{t('Search for a service...')}</Text></Pressable>
    <View style={{backgroundColor:C.dark,borderRadius:18,padding:18,gap:8}}>
      <Text style={{color:'#fff',fontSize:19,fontWeight:'800'}}>{t('Fast Matching')}</Text>
      <Text style={{color:C.onDarkMuted}}>{t('Post a job, get sealed quotes from artisans, pay into escrow. Demo artisans are labelled DEMO.')}</Text>
      <Pressable onPress={()=>router.push('/(tabs)/post')} style={{backgroundColor:C.gold,borderRadius:10,paddingVertical:10,alignItems:'center'}}><Text style={{fontWeight:'800',color:C.ink}}>{t('Post a job')}</Text></Pressable>
    </View>
    {user?<Pressable onPress={()=>router.push('/wallet')} style={{backgroundColor:C.dark,borderRadius:20,padding:18,gap:4,borderLeftWidth:6,borderLeftColor:C.gold}}>
      <Text style={{color:C.gold,fontWeight:'700'}}>{t('Wallet credit')}</Text>
      <Text style={{color:'#fff',fontSize:28,fontWeight:'800'}}>{wallet.loading?'…':wallet.err?'—':naira((wallet.data?.data||wallet.data||{}).available_kobo??0)}</Text>
      <Text style={{color:C.onDarkMuted}}>{t('Credits from referrals, refunds and promotions. Tap to view.')}</Text>
    </Pressable>:null}
    <Text style={s.h2}>{t('Categories')}</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>{TRADES.slice(0,12).map(trade=>
      <Pressable key={trade} onPress={()=>router.push({pathname:'/(tabs)/search',params:{trade}})} style={[s.card,{width:'31%',alignItems:'center',paddingVertical:14}]}>
        <Ionicons name={ICONS[trade]||'construct-outline'} size={24} color={C.teal}/><Text style={{fontSize:12,fontWeight:'600',textAlign:'center',color:C.ink}}>{t(trade)}</Text>
      </Pressable>)}</View>
    <Text style={s.h2}>{t('Recommended Artisans')}</Text>
    <Async state={st}>{list.length?list.map((a:any,i:number)=><ArtisanCard key={a.uid||a.id||i} item={a} onPress={()=>router.push({pathname:'/artisan',params:{id:a.uid||a.id}})}/>)
      :<Empty title="No artisans yet" sub="Artisans will appear here as they join. Demo listings are labelled DEMO."/>}</Async>
    <MenuRow icon="pricetags-outline" title="Fixed-price services" sub="Catalogue with upfront prices" onPress={()=>router.push('/catalogue')}/>
    <MenuRow icon="shield-checkmark-outline" title="Guarantee" sub="How Artiva protects your job" onPress={()=>router.push('/guarantee')}/>
    <MenuRow icon="help-circle-outline" title="Help centre" onPress={()=>router.push('/help')}/>
  </Page>;
}
