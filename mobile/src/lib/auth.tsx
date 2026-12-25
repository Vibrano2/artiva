import React,{createContext,useContext,useEffect,useState} from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendEmailVerification, sendPasswordResetEmail, signOut, signInWithCustomToken, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { auth, firebaseConfigured } from './firebase';
import { api } from './api';
const Ctx=createContext<any>({user:null,profile:null,loading:true});
export const useAuth=()=>useContext(Ctx);
export function AuthProvider({children}:{children:React.ReactNode}){
  const [user,setUser]=useState<any>(null); const [profile,setProfile]=useState<any>(null); const [loading,setLoading]=useState(true);
  const refresh=async()=>{ try{ setProfile(await api('/api/auth/me')); }catch{ setProfile(null);} };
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
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
