import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import { AppState, View } from 'react-native';
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendEmailVerification, sendPasswordResetEmail, signOut, signInWithCustomToken, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { auth, firebaseConfigured } from './firebase';
import { api } from './api';
const Ctx=createContext<any>({user:null,profile:null,loading:true});
export const useAuth=()=>useContext(Ctx);
export function AuthProvider({children}:{children:React.ReactNode}){
  const [user,setUser]=useState<any>(null); const [profile,setProfile]=useState<any>(null); const [loading,setLoading]=useState(true);
  const refresh=async()=>{ try{ setProfile(await api('/api/auth/me')); }catch{ setProfile(null);} };
  const lastActivity=useRef(Date.now());
  useEffect(()=>{ if(!user) return; lastActivity.current=Date.now();
    const timer=setInterval(()=>{ if(Date.now()-lastActivity.current>30*60*1000) signOut(auth).catch(()=>{}); },60000);
    const sub=AppState.addEventListener('change',(s:string)=>{ if(s==='active'&&Date.now()-lastActivity.current>30*60*1000) signOut(auth).catch(()=>{}); });
    return ()=>{ clearInterval(timer); sub.remove(); }; },[user]);
  useEffect(()=>{ if(!auth){setLoading(false);return;} return onAuthStateChanged(auth,async(u:any)=>{ setUser(u); if(u){ try{await api('/api/auth/login',{method:'POST',body:{}});}catch{} await refresh(); } else setProfile(null); setLoading(false); }); },[]);
  const value={ user,profile,loading,firebaseConfigured,refresh,
    signIn:(e:string,p:string)=>signInWithEmailAndPassword(auth,e,p),
    signUp:async(name:string,e:string,p:string)=>{ const c=await createUserWithEmailAndPassword(auth,e,p); if(name) await updateProfile(c.user,{displayName:name}); try{await sendEmailVerification(c.user);}catch{} const [first,...rest]=name.trim().split(' '); try{await api('/api/auth/register/client',{method:'POST',body:{first_name:first||name,last_name:rest.join(' ')}});}catch{} return c; },
    reset:(e:string)=>sendPasswordResetEmail(auth,e),
    resendVerify:()=>auth?.currentUser?sendEmailVerification(auth.currentUser):Promise.reject(new Error('Not signed in')),
    signOut:()=>signOut(auth),
    customToken:(t:string)=>signInWithCustomToken(auth,t),
    // Native Google sign-in: id_token from expo-auth-session (src/lib/google.ts)
    // exchanged for a Firebase session; onAuthStateChanged above then syncs
    // the backend session via POST /api/auth/login, same as email sign-in.
    signInWithGoogleIdToken:(idToken:string)=>auth?signInWithCredential(auth,GoogleAuthProvider.credential(idToken)):Promise.reject(new Error('Sign-in is not configured yet')),
  };
  return <Ctx.Provider value={value}><View style={{flex:1}} onTouchStart={()=>{lastActivity.current=Date.now();}}>{children}</View></Ctx.Provider>;
}
