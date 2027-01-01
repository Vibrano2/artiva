import React from 'react';
import {View,Text,Share,Alert} from 'react-native';
import {Stack} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C,asList,naira} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,useApi,StatusChip} from '../src/components/ui';
import {t} from '../src/lib/i18n';

// Referrals and promotions detail (Batch 11). Reward amount comes from
// the server configuration (owner set ₦1,000); if it is ever switched
// off the screen says tracking only instead of promising money.
export default function Referrals(){
  const st=useApi('/api/referrals/me/detail');
  const r=st.data?.data?.referral||{};
  const reward=r.reward||{};
  const counts=r.counts||{};
  const invites=asList(r.invites);
  const share=async()=>{
    try{
      await Share.share({
        title:t('Invite to Artiva'),
        message:`${t('Join Artiva with my referral code')} ${r.referral_code||''}${r.share_link?`: ${r.share_link}`:''}`,
      });
    }catch{ Alert.alert(t('Could not share'),t('Copy your code below and share it yourself.')); }
  };
  return <Page state={st}><Stack.Screen options={{title:t('Referrals')}}/>
    <Async state={st}><View style={{gap:12}}>
      <View style={[s.card,{backgroundColor:C.darker,borderColor:C.darker,gap:8}]}>
        <Ionicons name="gift-outline" size={30} color={C.gold}/>
        <Text style={{color:'#fff',fontSize:20,fontFamily:'Outfit-ExtraBold',fontWeight:'800'}}>
          {reward.configured
            ? `${t('Earn')} ${naira(reward.kobo)} ${t('wallet credit')}`
            : t('Referrals are tracked')}
        </Text>
        <Text style={{color:C.onDarkMuted}}>
          {reward.configured
            ? t('When someone you invite completes their first paid job, the reward is credited to your Artiva wallet.')
            : t('No reward amount is currently offered. Invites are still tracked here.')}
        </Text>
        {r.referral_code?<Text selectable accessibilityLabel={t('Your referral code')}
          style={{color:C.gold,fontSize:22,fontFamily:'Outfit-ExtraBold',fontWeight:'900',letterSpacing:1}}>{String(r.referral_code)}</Text>:null}
        {r.share_link?<Text selectable style={{color:C.onDarkMuted}}>{String(r.share_link)}</Text>:null}
        <Btn title="Share invite" onPress={share}/>
      </View>
      <View style={s.row}>
        <View style={[s.card,{flex:1,alignItems:'center'}]}>
          <Text style={s.h1}>{counts.signed_up??0}</Text><Text style={s.sub}>{t('Signed up')}</Text></View>
        <View style={[s.card,{flex:1,alignItems:'center'}]}>
          <Text style={s.h1}>{counts.qualified??0}</Text><Text style={s.sub}>{t('First job done')}</Text></View>
        <View style={[s.card,{flex:1,alignItems:'center'}]}>
          <Text style={[s.h1,{fontSize:20}]}>{naira(r.credited_kobo||0)}</Text><Text style={s.sub}>{t('Credited')}</Text></View>
      </View>
      <Text style={s.h2}>{t('Your invites')}</Text>
      {invites.length?invites.map((i:any,idx:number)=>
        <View key={idx} style={[s.card,{gap:4}]}>
          <View style={[s.row,{justifyContent:'space-between'}]}>
            <Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.ink}}>{t(i.status==='qualified'?'First job completed':'Signed up')}</Text>
            <StatusChip status={i.reward_status}/>
          </View>
          <Text style={s.sub}>{[i.signed_up_at?String(i.signed_up_at).slice(0,10):'',i.qualified_at?`${t('Qualified')} ${String(i.qualified_at).slice(0,10)}`:''].filter(Boolean).join(' · ')}</Text>
          {Number(i.reward_kobo)>0?<Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.tealDeep}}>{naira(i.reward_kobo)}</Text>:null}
        </View>)
        :<Empty icon="people-outline" title="No invites yet" sub="Share your code. When a friend finishes their first paid job, it shows here."/>}
      <View style={[s.card,{gap:6}]}>
        <Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.ink}}>{t('Promotions')}</Text>
        <Text style={s.sub}>{t('Promo codes are checked at checkout before you pay. The discount is shown in the breakdown, and a code that does not apply is rejected with the reason. Nothing is charged for checking a code.')}</Text>
        <Text style={s.sub}>{t('Wallet credit from referrals, refunds and promotions is spent at checkout. Promo credit is spend-only and cannot be withdrawn as cash.')}</Text>
      </View>
    </View></Async>
  </Page>;
}
