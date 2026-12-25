import React,{useEffect,useState} from 'react';
import {Text} from 'react-native';
import {Stack} from 'expo-router';
import * as Notifications from 'expo-notifications';
import {collection,query,where,orderBy,onSnapshot} from 'firebase/firestore';
import {db} from '../src/lib/firebase';
import {useAuth} from '../src/lib/auth';
import {s,Page,Empty,ItemCard,Btn} from '../src/components/ui';
export default function Notifs(){
  const {user}=useAuth(); const [list,setList]=useState<any[]>([]); const [err,setErr]=useState(''); const [push,setPush]=useState('');
  useEffect(()=>{ if(!db||!user) return;
    const q=query(collection(db,'notifications'),where('userId','==',user.uid));
    return onSnapshot(q,(snap)=>setList(snap.docs.map(d=>({id:d.id,...d.data()}))),(e)=>setErr(e.message));
  },[user]);
  const register=async()=>{ const perm=await Notifications.requestPermissionsAsync();
    setPush(perm.status==='granted'?'Notifications allowed on this device. Native push delivery needs a backend Expo-token endpoint (web push is live today); in-app notifications below work now.':'Notification permission not granted.'); };
  return <Page><Stack.Screen options={{title:'Notifications'}}/>
    <Btn ghost title="Enable device notifications" onPress={register}/>{push?<Text style={s.sub}>{push}</Text>:null}
    {err?<Text style={{color:'#DC2626'}}>{err}</Text>:null}
    {!user?<Empty title="Sign in to see notifications"/>:list.length?list.map((n:any)=><ItemCard key={n.id} item={n}/>)
      :<Empty icon="notifications-outline" title="No notifications" sub="Quote, payment and job updates appear here."/>}
  </Page>;
}
