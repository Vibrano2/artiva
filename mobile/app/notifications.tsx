import React,{useCallback,useEffect,useState} from 'react';
import {Text,View} from 'react-native';
import {Stack} from 'expo-router';
import {collection,query,where,onSnapshot} from 'firebase/firestore';
import {db} from '../src/lib/firebase';
import {useAuth} from '../src/lib/auth';
import {getPushState,registerForPush,sendTestPush,unregisterForPush,PushState} from '../src/lib/push';
import {s,Page,Empty,Btn} from '../src/components/ui';
import {NotificationCard} from '../src/components/cards';
import {C} from '../src/lib/theme';
import {t} from '../src/lib/i18n';
export default function Notifs(){
  const {user}=useAuth(); const [list,setList]=useState<any[]>([]); const [err,setErr]=useState('');
  const [push,setPush]=useState(''); const [busy,setBusy]=useState(false);
  const [state,setState]=useState<PushState|null>(null);
  useEffect(()=>{ if(!db||!user) return;
    const q=query(collection(db,'notifications'),where('userId','==',user.uid));
    return onSnapshot(q,(snap)=>setList(snap.docs.map(d=>({id:d.id,...d.data()}))),(e)=>setErr(e.message));
  },[user]);
  const refreshState=useCallback(async()=>{ if(user) setState(await getPushState()); },[user]);
  useEffect(()=>{ refreshState(); },[refreshState]);
  const act=async(fn:()=>Promise<{ok:boolean;message:string}>)=>{
    setBusy(true); const r=await fn(); setPush(r.message); setBusy(false); refreshState();
  };
  const statusLine=!user?t('Sign in to enable device notifications.')
    :!state?t('Checking device notification status…')
    :state.permission==='denied'?t('Notification permission is off for Artiva on this device. Allow it in your phone settings, then tap Enable.')
    :state.devices&&state.devices>0?`${t('Push is on:')} ${state.devices} ${t('device(s) registered on your account')}${state.thisDevice?' '+t('(including this one)'):''}.`
    :state.permission==='granted'&&!state.projectConfigured?t('Notifications are allowed, but this build has no push project/FCM config yet, so native delivery cannot register. In-app notifications below work now.')
    :t('Push is not set up on this device yet. Enable it for job, payment and message alerts.');
  return <Page><Stack.Screen options={{title:t('Notifications')}}/>
    <View style={s.card}>
      <Text style={s.h2}>{t('Device notifications')}</Text>
      <Text style={s.sub}>{statusLine}</Text>
      {push?<Text style={s.sub}>{push}</Text>:null}
      {user?<>
        <Btn title={busy?'Working…':'Enable device notifications'} disabled={busy} onPress={()=>act(registerForPush)}/>
        <Btn ghost title="Send test notification" disabled={busy} onPress={()=>act(sendTestPush)}/>
        {state?.thisDevice?<Btn ghost title="Turn off push on this device" disabled={busy} onPress={()=>act(unregisterForPush)}/>:null}
      </>:null}
    </View>
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    {!user?<Empty title="Sign in to see notifications"/>:list.length?[...list].sort((a:any,b:any)=>String(b.createdAt||b.created_at||'').localeCompare(String(a.createdAt||a.created_at||''))).map((n:any)=><NotificationCard key={n.id} item={n}/>)
      :<Empty icon="notifications-outline" title="No notifications" sub="Quote, payment and job updates appear here."/>}
  </Page>;
}
