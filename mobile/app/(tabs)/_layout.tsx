import {Tabs} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C} from '../../src/lib/theme';
export default function TabsLayout(){
  const icon=(n:any)=>({color,size}:any)=><Ionicons name={n} color={color} size={size}/>;
  return <Tabs screenOptions={{headerShown:false,tabBarActiveTintColor:C.teal,tabBarInactiveTintColor:C.muted,tabBarStyle:{height:62,paddingBottom:8}}}>
    <Tabs.Screen name="index" options={{title:'Home',tabBarIcon:icon('home-outline')}}/>
    <Tabs.Screen name="search" options={{title:'Search',tabBarIcon:icon('search-outline')}}/>
    <Tabs.Screen name="post" options={{title:'Post',tabBarIcon:icon('add-circle-outline')}}/>
    <Tabs.Screen name="bookings" options={{title:'Bookings',tabBarIcon:icon('briefcase-outline')}}/>
    <Tabs.Screen name="profile" options={{title:'Profile',tabBarIcon:icon('person-outline')}}/>
  </Tabs>;
}
