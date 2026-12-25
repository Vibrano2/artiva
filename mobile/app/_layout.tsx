import {Stack} from 'expo-router';
import {StatusBar} from 'expo-status-bar';
import {AuthProvider} from '../src/lib/auth';
import {C} from '../src/lib/theme';
export default function Layout(){
  return <AuthProvider><StatusBar style="dark"/><Stack screenOptions={{headerStyle:{backgroundColor:'#fff'},headerTintColor:C.ink,headerTitleStyle:{fontWeight:'700'},contentStyle:{backgroundColor:C.bg}}}>
    <Stack.Screen name="index" options={{headerShown:false}}/>
    <Stack.Screen name="onboarding" options={{headerShown:false}}/>
    <Stack.Screen name="auth" options={{headerShown:false}}/>
    <Stack.Screen name="(tabs)" options={{headerShown:false}}/>
  </Stack></AuthProvider>;
}
