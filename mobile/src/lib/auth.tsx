import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import { AppState, View } from 'react-native';
import { onAuthStateChanged, signOut, signInWithCustomToken } from 'firebase/auth';
import { auth, firebaseConfigured } from './firebase';
import { api } from './api';
const Ctx=createContext<any>({user:null,profile:null,loading:true});
export const useAuth=()=>useContext(Ctx);
// Public app sign-in is phone OTP only (owner rule). Email and Google live
// on the separate admin/superadmin web hosts, not in this app. A session
// that already exists on the device keeps working until sign-out or the
// 30-minute inactivity sign-out below; no account migration is invented.
export function AuthProvider({children}:{children:React.ReactNode}){
  const [user,setUser]=useState<any>(null); const [profile,setProfile]=useState<any>(null); const [loading,setLoading]=useState(true);
  const refresh=async()=>{ try{ const d=await api('/api/auth/me'); setProfile(d?.user||d?.data||d); }catch{ setProfile(null);} };
  const lastActivity=useRef(Date.now());
  useEffect(()=>{ if(!user) return; lastActivity.current=Date.now();
    const timer=setInterval(()=>{ if(Date.now()-lastActivity.current>30*60*1000) signOut(auth).catch(()=>{}); },60000);
    const sub=AppState.addEventListener('change',(s:string)=>{ if(s==='active'&&Date.now()-lastActivity.current>30*60*1000) signOut(auth).catch(()=>{}); });
    return ()=>{ clearInterval(timer); sub.remove(); }; },[user]);
  useEffect(()=>{ if(!auth){setLoading(false);return;} return onAuthStateChanged(auth,async(u:any)=>{ setUser(u); if(u){ try{await api('/api/auth/login',{method:'POST',body:{}});}catch{} await refresh(); } else setProfile(null); setLoading(false); }); },[]);
  const value={ user,profile,loading,firebaseConfigured,refresh,
    signOut:()=>signOut(auth),
    customToken:(t:string)=>signInWithCustomToken(auth,t),
  };
  return <Ctx.Provider value={value}><View style={{flex:1}} onTouchStart={()=>{lastActivity.current=Date.now();}}>{children}</View></Ctx.Provider>;
}
