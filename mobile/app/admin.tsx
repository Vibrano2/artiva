import React from 'react';
import {Stack,useRouter} from 'expo-router';
import {s,Page,MenuRow} from '../src/components/ui';
const Q:[string,string,string][]=[
 ['analytics-outline','Analytics','/api/admin/analytics'],['scale-outline','Dispute queue','/api/disputes/admin/queue'],
 ['help-buoy-outline','Support queue','/api/admin/support'],['pricetags-outline','Catalogue','/api/admin/catalogue?limit=100'],
 ['school-outline','Academy','/api/admin/academy/stats'],['cash-outline','Promos','/api/admin/promos'],
 ['shield-outline','Safety','/api/admin/safety'],['people-outline','Admins & roles','/api/admin/admins'],
 ['construct-outline','Materials','/api/admin/materials/items?limit=100'],['ribbon-outline','Trust','/api/admin/trust'],
 ['mail-outline','Email campaigns','/api/admin/email-campaigns'],['flag-outline','Ops queues','/api/admin/ops'],
];
export default function Admin(){
  const router=useRouter();
  return <Page><Stack.Screen options={{title:'Admin Dashboard'}}/>
    {Q.map(([icon,title,path])=><MenuRow key={path} icon={icon} title={title} sub="Scoped role required" onPress={()=>router.push({pathname:'/admin-queue',params:{title,path}})}/>)}
  </Page>;
}
