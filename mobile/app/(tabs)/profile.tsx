import React,{useEffect,useState} from 'react';
import {View,Text,Image} from 'react-native';
import {useRouter} from 'expo-router';
import {pick} from '../../src/lib/theme';
import {s,Page,Btn,MenuRow} from '../../src/components/ui';
import {useAuth} from '../../src/lib/auth';
import {unregisterForPush} from '../../src/lib/push';
import {loadInbox} from '../../src/lib/conversations';
import {t} from '../../src/lib/i18n';
export default function Profile(){
  const router=useRouter(); const A=useAuth(); const p=A.profile||{};
  if(!A.user) return <Page><Text style={[s.h1,{marginTop:24}]}>{t('Profile')}</Text><Text style={s.sub}>{t('Sign in to manage jobs, wallet and settings.')}</Text><Btn title="Log in / Sign up" onPress={()=>router.push('/auth')}/></Page>;
  const isArtisan=p.role==='artisan'||p.isArtisan;
  const [unread,setUnread]=useState(0);
  useEffect(()=>{ if(A.user) loadInbox(A.user.uid).then(r=>setUnread(r.totalUnread)).catch(()=>{}); },[A.user?.uid]);
  return <Page>
    <View style={[s.card,{alignItems:'center',marginTop:24}]}>
      {A.user.photoURL?<Image source={{uri:A.user.photoURL}} style={{width:72,height:72,borderRadius:36}}/>:null}
      <Text style={s.h2}>{String(pick(p,['name','first_name'],A.user.displayName||t('Artiva user')))}</Text>
      <Text style={s.sub}>{A.user.phoneNumber||p.phone||''}</Text>
    </View>
    {!p.first_name?<MenuRow icon="person-add-outline" title="Finish your profile" sub="Add your name, city and saved addresses" onPress={()=>router.push('/settings')}/>:null}
    <MenuRow icon="home-outline" title="Saved addresses" sub="Home and office addresses for faster booking" onPress={()=>router.push('/settings')}/>
    <MenuRow icon="options-outline" title="Preferences" sub="Preferred time, services and access notes" onPress={()=>router.push('/settings')}/>
    <MenuRow icon="wallet-outline" title="Wallet credit" sub="Credits from referrals, refunds and promotions. Tap to view." onPress={()=>router.push('/wallet')}/>
    <MenuRow icon="heart-outline" title="Favorites" onPress={()=>router.push('/favorites')}/>
    <MenuRow icon="notifications-outline" title="Notifications" onPress={()=>router.push('/notifications')}/>
    <MenuRow icon="chatbubbles-outline" title="Messages" sub="Chats for your matched jobs" badge={unread} onPress={()=>router.push('/messages')}/>
    <MenuRow icon="repeat-outline" title="Recurring plans" onPress={()=>router.push('/recurring')}/>
    <MenuRow icon="gift-outline" title="Referrals" onPress={()=>router.push('/referrals')}/>
    <MenuRow icon="shield-outline" title="Safety centre" onPress={()=>router.push('/safety')}/>
    <MenuRow icon="help-buoy-outline" title="Support" onPress={()=>router.push('/support')}/>
    {isArtisan?<>
      <MenuRow icon="speedometer-outline" title="Dashboard" onPress={()=>router.push('/dashboard')}/>
      <MenuRow icon="briefcase-outline" title="Jobs" onPress={()=>router.push('/jobs')}/>
      <MenuRow icon="calendar-outline" title="Calendar" onPress={()=>router.push('/calendar')}/>
      <MenuRow icon="construct-outline" title="My services" onPress={()=>router.push('/my-services')}/>
      <MenuRow icon="create-outline" title="Edit artisan profile" onPress={()=>router.push('/artisan-edit')}/>
      <MenuRow icon="shield-checkmark-outline" title="Verification status" onPress={()=>router.push('/artisan-verification')}/>
      <MenuRow icon="star-outline" title="My reviews" onPress={()=>router.push('/artisan-reviews')}/>
      <MenuRow icon="school-outline" title="Academy" onPress={()=>router.push('/academy')}/>
      <MenuRow icon="ribbon-outline" title="Artiva Pro" onPress={()=>router.push('/pro')}/>
    </>:<MenuRow icon="construct-outline" title="Become an artisan" onPress={()=>router.push('/artisan-register')}/>}
    <MenuRow icon="compass-outline" title="Explore" sub="Categories, nearby artisans and map discovery" onPress={()=>router.push('/explore')}/>
    <MenuRow icon="sparkles-outline" title="Artiva AI assistant" sub="Drafts you review before anything is sent" onPress={()=>router.push('/ai-assistant')}/>
    <MenuRow icon="trophy-outline" title="Loyalty and rewards" onPress={()=>router.push('/loyalty')}/>
    <MenuRow icon="receipt-outline" title="Payment history" onPress={()=>router.push('/payment-history')}/>
    <MenuRow icon="person-circle-outline" title="Account setup" sub="Country, location, preferences and security" onPress={()=>router.push('/account-setup')}/>
    {isArtisan?<>
      <MenuRow icon="calendar-number-outline" title="Calendar detail" sub="Day, week, month, holidays and blocked time" onPress={()=>router.push('/calendar-detail')}/>
      <MenuRow icon="document-text-outline" title="Earnings statement" onPress={()=>router.push('/wallet-statement')}/>
      <MenuRow icon="megaphone-outline" title="Featured listing" onPress={()=>router.push('/featured')}/>
      <MenuRow icon="ribbon-outline" title="Subscriptions" onPress={()=>router.push('/subscriptions')}/>
    </>:null}
    <MenuRow icon="business-outline" title="Organizations" onPress={()=>router.push('/organizations')}/>
    <MenuRow icon="people-outline" title="Team" sub="Team calendar, assignments and locations" onPress={()=>router.push('/team')}/>
    <MenuRow icon="cube-outline" title="Materials" onPress={()=>router.push('/materials')}/>
    <MenuRow icon="document-text-outline" title="Terms, privacy and about" onPress={()=>router.push('/legal')}/>
    <MenuRow icon="settings-outline" title="Settings" onPress={()=>router.push('/settings')}/>
    <Btn ghost title="Log out" onPress={async()=>{await unregisterForPush().catch(()=>{});await A.signOut();router.replace('/auth');}}/>
  </Page>;
}
