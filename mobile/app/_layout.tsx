import React,{useEffect,useRef} from 'react';
import {Stack,useRouter} from 'expo-router';
import {StatusBar} from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import {AuthProvider,useAuth} from '../src/lib/auth';
import {registerForPushIfPermitted} from '../src/lib/push';
import {I18nProvider} from '../src/lib/i18n';
import {C} from '../src/lib/theme';

/**
 * After sign-in, silently re-register this device for Expo push when
 * notification permission was already granted (never prompts here; the
 * prompt lives on the Notifications screen). Also routes a tapped push
 * to the in-app notifications list. Sign-out unregistration happens in
 * the profile logout handler, while the auth token is still valid.
 */
function PushRegistrar(){
  const {user}=useAuth(); const router=useRouter();
  const registeredFor=useRef<string|null>(null);
  useEffect(()=>{
    if(!user){ registeredFor.current=null; return; }
    if(registeredFor.current===user.uid) return;
    registeredFor.current=user.uid;
    registerForPushIfPermitted();
  },[user]);
  useEffect(()=>{
    const sub=Notifications.addNotificationResponseReceivedListener(()=>router.push('/notifications'));
    return ()=>sub.remove();
  },[router]);
  return null;
}

export default function Layout(){
  // I18nProvider inside AuthProvider: a language switch remounts the screen
  // tree (so plain t() re-renders everywhere) without resetting auth state.
  // PushRegistrar stays outside it so a switch never re-registers push.
  return <AuthProvider><StatusBar style="dark"/><PushRegistrar/><I18nProvider><Stack screenOptions={{headerStyle:{backgroundColor:'#fff'},headerTintColor:C.ink,headerTitleStyle:{fontWeight:'700'},contentStyle:{backgroundColor:C.bg}}}>
    <Stack.Screen name="index" options={{headerShown:false}}/>
    <Stack.Screen name="onboarding" options={{headerShown:false}}/>
    <Stack.Screen name="auth" options={{headerShown:false}}/>
    <Stack.Screen name="(tabs)" options={{headerShown:false}}/>
  </Stack></I18nProvider></AuthProvider>;
}
