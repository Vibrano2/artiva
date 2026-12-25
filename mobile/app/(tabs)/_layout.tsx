import {Tabs} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C} from '../../src/lib/theme';
import {t} from '../../src/lib/i18n';
export default function TabsLayout(){
  const icon=(n:any)=>({color,size}:any)=><Ionicons name={n} color={color} size={size}/>;
  return <Tabs screenOptions={{headerShown:false,tabBarActiveTintColor:C.teal,tabBarInactiveTintColor:C.muted,tabBarStyle:{height:62,paddingBottom:8}}}>
    <Tabs.Screen name="index" options={{title:t('Home'),tabBarIcon:icon('home-outline')}}/>
    <Tabs.Screen name="search" options={{title:t('Search'),tabBarIcon:icon('search-outline')}}/>
    <Tabs.Screen name="post" options={{title:t('Post'),tabBarIcon:icon('add-circle-outline')}}/>
    <Tabs.Screen name="bookings" options={{title:t('Bookings'),tabBarIcon:icon('briefcase-outline')}}/>
    <Tabs.Screen name="profile" options={{title:t('Profile'),tabBarIcon:icon('person-outline')}}/>
  </Tabs>;
}
