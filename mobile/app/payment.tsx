import React,{useState} from 'react';
import {View,Text,ActivityIndicator} from 'react-native';
import {useRouter,useLocalSearchParams,Stack} from 'expo-router';
import {Linking} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {C,naira} from '../src/lib/theme';
import {s,Page,Btn,Field,Chips,FeeNote} from '../src/components/ui';
import {PayoutPausedNote} from '../src/components/customer-core';
import {t} from '../src/lib/i18n';
import {api} from '../src/lib/api';
export default function Payment(){
  const router=useRouter(); const {jobId,amount}=useLocalSearchParams<any>();
  const [method,setMethod]=useState('Card'); const [promo,setPromo]=useState(''); const [promoMsg,setPromoMsg]=useState(''); const [state,setState]=useState('idle'); const [err,setErr]=useState(''); const [ref,setRef]=useState('');
  const pay=async()=>{ setState('processing'); setErr('');
    try{
      let promoCode='';
      if(promo.trim()){
        const v=await api('/api/promos/validate',{method:'POST',body:{code:promo.trim(),jobId}});
        promoCode=promo.trim().toUpperCase();
        const discount=v.data?.promo?.discount_kobo;
        setPromoMsg(discount?`${t('Promo applied')}: -${naira(discount)}. ${t('Cash due')} ${naira(v.data?.cash_due_kobo)}`:t('Promo applied.'));
      }
      const d=await api('/api/payments/initialize',{method:'POST',body:{jobId,method,...(promoCode?{promo_code:promoCode}:{})}});
      const url=d.authorizationUrl||d.authorization_url||d.url; setRef(d.reference||'');
      if(!url) throw new Error(t('Payment provider did not return a checkout link. Nothing was charged.'));
      await Linking.openURL(url);
      if(d.reference){ const v=await api(`/api/payments/verify/${encodeURIComponent(d.reference)}`); if(String(v.status||v.data?.status).toLowerCase()==='success'){setState('success');return;} }
      setState('idle'); setErr(t('Payment not confirmed yet by the server. Check My Bookings before paying again. Success is only shown after server confirmation.'));
    }catch(e:any){ setState('idle'); setErr(e.message); } };
  if(state==='processing') return <View style={{flex:1,backgroundColor:C.dark,alignItems:'center',justifyContent:'center',gap:14}}><ActivityIndicator color={C.teal} size="large"/><Text style={{color:'#fff',fontSize:18,fontFamily:'Outfit-Bold',fontWeight:'700'}}>{t('Processing Payment...')}</Text><Text style={{color:C.onDarkMuted}}>{t('Your funds are securely held until job completion.')}</Text></View>;
  if(state==='success') return <Page><Stack.Screen options={{title:t('Payment')}}/><View style={[s.card,{alignItems:'center',paddingVertical:36}]}><Ionicons name="checkmark-circle" size={72} color={C.green}/><Text style={s.h1}>{t('Payment Successful!')}</Text>{amount?<Text style={s.h2}>{naira(Math.round(Number(amount)*100))}</Text>:null}{ref?<Text style={s.sub}>{t('Reference')} {ref}</Text>:null}</View><Btn title="View Booking" onPress={()=>router.replace('/(tabs)/bookings')}/>{jobId?<Btn ghost title="View receipt" onPress={()=>router.push({pathname:'/receipt',params:{jobId}})}/>:null}</Page>;
  return <Page><Stack.Screen options={{title:t('Secure Payment')}}/>
    <View style={s.card}><Text style={s.sub}>{t('Amount held in escrow')}</Text><Text style={s.h1}>{amount?naira(Math.round(Number(amount)*100)):t('Confirmed at checkout')}</Text></View>
    <FeeNote/>
    <PayoutPausedNote/>
    <Text style={s.h2}>{t('Payment Methods')}</Text>
    <Chips options={['Card','Bank Transfer','Mobile Money','Wallet']} value={method} onChange={setMethod}/>
    <Field label="Promo code (optional)" value={promo} onChangeText={(v:string)=>{setPromo(v);setPromoMsg('');}} autoCapitalize="characters" placeholder="CODE"/>
    <Text style={s.sub}>{t('Checking a code is free. It is only redeemed when payment confirms, and an invalid code is rejected before any charge.')}</Text>
    {promoMsg?<Text style={{color:C.tealDeep,fontFamily:'PlusJakartaSans-Bold',fontWeight:'700'}}>{promoMsg}</Text>:null}
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    <Btn title="Proceed to Pay" onPress={pay}/>
    <Text style={s.sub}>{t('Checkout opens Paystack securely. Artiva never sees your card details. Funds release only after completion or dispute decision.')}</Text>
  </Page>;
}
