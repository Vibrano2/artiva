import React from 'react';
import {View,Text,Image} from 'react-native';
import {useRouter} from 'expo-router';
import {C,pick} from '../../src/lib/theme';
import {s,Page,Btn,MenuRow} from '../../src/components/ui';
import {useAuth} from '../../src/lib/auth';
import {unregisterForPush} from '../../src/lib/push';
import {t} from '../../src/lib/i18n';
export default function Profile(){
  const router=useRouter(); const A=useAuth(); const p=A.profile||{};
  if(!A.user) return <Page><Text style={[s.h1,{marginTop:24}]}>{t('Profile')}</Text><Text style={s.sub}>{t('Sign in to manage jobs, wallet and settings.')}</Text><Btn title="Log in / Sign up" onPress={()=>router.push('/auth')}/></Page>;
  const isArtisan=p.role==='artisan'||p.isArtisan; const isAdmin=!!(p.admin||p.adminRoles?.length||p.role==='admin');
  return <Page>
    <View style={[s.card,{alignItems:'center',marginTop:24}]}>
      {A.user.photoURL?<Image source={{uri:A.user.photoURL}} style={{width:72,height:72,borderRadius:36}}/>:null}
      <Text style={s.h2}>{String(pick(p,['name','first_name'],A.user.displayName||t('Artiva user')))}</Text>
      <Text style={s.sub}>{A.user.email||A.user.phoneNumber||''}</Text>
      {A.user.email&&!A.user.emailVerified?<><Text style={{color:C.amber}}>{t('Email not verified')}</Text><Btn ghost title="Resend verification email" onPress={()=>A.resendVerify()}/></>:null}
    </View>
    <MenuRow icon="wallet-outline" title="Wallet credit" sub="Credits from referrals, refunds and promotions. Tap to view." onPress={()=>router.push('/wallet')}/>
    <MenuRow icon="heart-outline" title="Favorites" onPress={()=>router.push('/favorites')}/>
    <MenuRow icon="notifications-outline" title="Notifications" onPress={()=>router.push('/notifications')}/>
    <MenuRow icon="chatbubbles-outline" title="Messages" sub="Open a booking to chat" onPress={()=>router.push('/(tabs)/bookings')}/>
    <MenuRow icon="repeat-outline" title="Recurring plans" onPress={()=>router.push('/recurring')}/>
    <MenuRow icon="gift-outline" title="Referrals" onPress={()=>router.push('/referrals')}/>
    <MenuRow icon="shield-outline" title="Safety centre" onPress={()=>router.push('/safety')}/>
    <MenuRow icon="help-buoy-outline" title="Support" onPress={()=>router.push('/support')}/>
    {isArtisan?<>
      <MenuRow icon="speedometer-outline" title="Artisan dashboard" onPress={()=>router.push('/artisan-dashboard')}/>
      <MenuRow icon="construct-outline" title="My services" onPress={()=>router.push('/my-services')}/>
      <MenuRow icon="document-text-outline" title="Quote inbox" onPress={()=>router.push('/quote-inbox')}/>
      <MenuRow icon="school-outline" title="Academy" onPress={()=>router.push('/academy')}/>
      <MenuRow icon="star-outline" title="Artiva Pro" onPress={()=>router.push('/pro')}/>
    </>:<MenuRow icon="construct-outline" title="Become an artisan" onPress={()=>router.push('/auth?mode=artisan')}/>}
    <MenuRow icon="business-outline" title="Organizations" onPress={()=>router.push('/organizations')}/>
    <MenuRow icon="cube-outline" title="Materials" onPress={()=>router.push('/materials')}/>
    {isAdmin?<MenuRow icon="grid-outline" title="Admin dashboard" onPress={()=>router.push('/admin')}/>:null}
    <MenuRow icon="settings-outline" title="Settings" onPress={()=>router.push('/settings')}/>
    <Btn ghost title="Log out" onPress={async()=>{await unregisterForPush().catch(()=>{});await A.signOut();router.replace('/auth');}}/>
  </Page>;
}
