import React from 'react';
import {Stack,useRouter} from 'expo-router';
import {Text} from 'react-native';
import {s,Page,MenuRow} from '../src/components/ui';

// Each queue names the scoped role the server requires (backend adminScope +
// emailCampaigns campaignAdmin). A 403 inside a queue is the honest state for
// admins without that scope; super_admin passes all.
const Q:[string,string,string,string][]=[
 ['analytics-outline','Analytics','analytics or finance role','/api/admin/analytics'],
 ['checkmark-done-outline','Verification queue','support role','/api/admin/verification-queue'],
 ['scale-outline','Dispute queue','disputes role','/api/disputes/admin/queue'],
 ['help-buoy-outline','Support queue','support role','/api/admin/support'],
 ['document-text-outline','Proforma queue','finance role','/api/admin/proforma-queue'],
 ['pricetags-outline','Catalogue','catalogue role','/api/admin/catalogue?limit=100'],
 ['school-outline','Academy stats','analytics or academy role','/api/admin/academy/stats'],
 ['library-outline','Academy modules','academy role','/api/admin/academy/modules'],
 ['cash-outline','Promos','finance role','/api/admin/promos'],
 ['wallet-outline','Wallet grant','finance role','/api/admin/wallet-grant'],
 ['star-outline','Artiva Pro subscriptions','finance role','/api/admin/pro-subscriptions'],
 ['shield-outline','Safety','support role','/api/admin/safety'],
 ['flag-outline','No-response flags','support role','/api/admin/flags'],
 ['ribbon-outline','Trust','support role','/api/admin/trust'],
 ['people-outline','Admins & roles','super_admin only','/api/admin/admins'],
 ['construct-outline','Materials items','catalogue role','/api/admin/materials/items?limit=100'],
 ['business-outline','Materials suppliers','catalogue role','/api/admin/materials/suppliers?limit=100'],
 ['cube-outline','Materials orders','catalogue role; payouts/cancel need finance','/api/admin/materials/orders?limit=100'],
 ['bar-chart-outline','Materials analytics','analytics, catalogue or finance role','/api/admin/materials/analytics'],
 ['mail-outline','Email campaigns','finance or support role','/api/admin/email-campaigns'],
 ['help-circle-outline','Help articles','support role','/api/admin/help/articles'],
 ['pulse-outline','Ops queues','analytics or finance to view; finance to retry','/api/admin/ops'],
];
export default function Admin(){
  const router=useRouter();
  return <Page><Stack.Screen options={{title:'Admin Dashboard'}}/>
    <Text style={s.sub}>Scoped admin roles are enforced by the server on every queue and action. If a queue says your role is not allowed, a super admin can grant the scope under Admins &amp; roles.</Text>
    <Text style={s.sub}>Job fees: the client pays the job value plus a ₦500 platform fee; artisan commission is 10% of the job value (7% on Artiva Pro), deducted from the artisan payout.</Text>
    {Q.map(([icon,title,sub,path])=><MenuRow key={path} icon={icon} title={title} sub={sub} onPress={()=>router.push({pathname:'/admin-queue',params:{title,path}})}/>)}
  </Page>;
}
