import React,{useCallback,useEffect,useState} from 'react';
import {Text,View} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {collection,query,where,onSnapshot} from 'firebase/firestore';
import {db} from '../src/lib/firebase';
import {useAuth} from '../src/lib/auth';
import {getPushState,registerForPush,sendTestPush,unregisterForPush,PushState} from '../src/lib/push';
import {s,Page,Empty,Btn,Chips} from '../src/components/ui';
import {api} from '../src/lib/api';
import {NotificationCard} from '../src/components/cards';
import {NotificationCategories} from '../src/components/batch9';
import {C} from '../src/lib/theme';
import {t} from '../src/lib/i18n';
export default function Notifs(){
  const router=useRouter();
  const {user}=useAuth(); const [list,setList]=useState<any[]>([]); const [err,setErr]=useState('');
  const [push,setPush]=useState(''); const [busy,setBusy]=useState(false);
  const [state,setState]=useState<PushState|null>(null);
  const [pushPref,setPushPref]=useState('On');
  useEffect(()=>{ if(!db||!user) return;
    const q=query(collection(db,'notifications'),where('userId','==',user.uid));
    return onSnapshot(q,(snap)=>setList(snap.docs.map(d=>({id:d.id,...d.data()}))),(e)=>setErr(e.message));
  },[user]);
  const refreshState=useCallback(async()=>{ if(user) setState(await getPushState()); },[user]);
  useEffect(()=>{ refreshState(); },[refreshState]);
  useEffect(()=>{ if(!user) return;
    api('/api/notifications/preferences').then((r)=>setPushPref(r?.data?.pushOptIn===false?'Off':'On')).catch(()=>{});
  },[user]);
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
      <Text style={s.sub}>{t('Artiva sends device notifications only for your jobs: quotes, matches, payment held or released, messages and arrival updates. No marketing pushes. You can turn them off here or in your phone settings; in-app notifications always work.')}</Text>
      <Text style={s.sub}>{statusLine}</Text>
      {state&&!state.projectConfigured?<Text style={s.sub}>{t('This build is not connected to the push service yet, so device notifications cannot register. In-app notifications below work now.')}</Text>:null}
      {push?<Text style={s.sub}>{push}</Text>:null}
      {user?<>
        <Btn title={busy?'Working…':'Enable device notifications'} disabled={busy} onPress={()=>act(registerForPush)}/>
        <Btn ghost title="Send test notification" disabled={busy} onPress={()=>act(sendTestPush)}/>
        {state?.thisDevice?<Btn ghost title="Turn off push on this device" disabled={busy} onPress={()=>act(unregisterForPush)}/>:null}
        <Text style={s.label}>{t('Job alerts on this account')}</Text>
        <Chips options={['On','Off']} value={pushPref} onChange={async(v:string)=>{
          setPushPref(v);
          try{ await api('/api/notifications/preferences',{method:'PATCH',body:{pushOptIn:v==='On'}}); }
          catch(e:any){ setPushPref(v==='On'?'Off':'On'); setPush(e?.message||t('Could not save')); }
        }}/>
        <Text style={s.sub}>{t('Off stops device and browser push for job alerts. In-app notifications still arrive.')}</Text>
      </>:null}
    </View>
    {user?<NotificationCategories/>:null}
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    {!user?<Empty title="Sign in to see notifications"/>:list.length?[...list].sort((a:any,b:any)=>String(b.createdAt||b.created_at||'').localeCompare(String(a.createdAt||a.created_at||''))).map((n:any)=><NotificationCard key={n.id} item={n} onPress={()=>router.push({pathname:'/notification',params:{id:n.id}})}/>)
      :<Empty icon="notifications-outline" title="No notifications" sub="Quote, payment and job updates appear here."/>}
  </Page>;
}
