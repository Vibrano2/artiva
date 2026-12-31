import React,{useState} from 'react';
import {View,Text,Image,Alert} from 'react-native';
import {Stack,useRouter,useLocalSearchParams} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C,naira,pick} from '../src/lib/theme';
import {s,Page,Async,Btn,Field,useApi,DemoBadge,FeeNote} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {clientTotalKobo,isDemoItem} from '../src/lib/rules';
import {useAuth} from '../src/lib/auth';
import {t} from '../src/lib/i18n';

// Service Details (mockup 12): real catalogue price, fee breakdown,
// Book Now wired to POST /api/catalogue/:id/book, Request Quote goes to
// Post a Job. Example/demo services are labelled, never sold as verified.
export default function Service(){
  const router=useRouter(); const {id}=useLocalSearchParams<any>();
  const {user}=useAuth();
  const st=useApi(id?`/api/catalogue/${enc(id)}`:null);
  const svc=st.data?.data?.service||st.data?.service||{};
  const [location,setLocation]=useState('');
  const [city,setCity]=useState('');
  const [notes,setNotes]=useState('');
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState('');
  const priceKobo=Number(svc.base_price_kobo||0);
  const totalKobo=clientTotalKobo(priceKobo);
  const levyKobo=totalKobo?totalKobo-priceKobo-50000:0;

  const book=async()=>{
    if(!user){ router.push('/auth'); return; }
    if(!location.trim()){ setErr(t('Enter your area or address so the artisan can find you.')); return; }
    setBusy(true); setErr('');
    try{
      const r=await api(`/api/catalogue/${enc(svc.id||id)}/book`,{method:'POST',body:{
        location:location.trim(),city:city.trim()||undefined,notes:notes.trim()||undefined,
      }});
      const job=r?.data?.job||r?.job;
      Alert.alert(t('Booked'),r?.message||t('Booked at the fixed price. No payment is taken until you confirm through escrow.'));
      if(job?.id) router.push({pathname:'/job',params:{id:job.id}});
      else router.push('/(tabs)/bookings');
    }catch(e:any){ setErr(e.message||t('Booking could not be completed')); }
    setBusy(false);
  };

  return <Page state={st}><Stack.Screen options={{title:t('Service Details')}}/>
    <Async state={st}><>
      {svc.image_url?<Image source={{uri:String(svc.image_url)}} style={{width:'100%',height:220,borderRadius:18}} resizeMode="cover"/>:null}
      <View style={s.card}>
        <View style={[s.row,{justifyContent:'space-between'}]}>
          <Text style={[s.h1,{flex:1}]}>{String(pick(svc,['title'],t('Service')))}</Text>
          <DemoBadge item={svc}/>
        </View>
        <Text style={s.sub}>{String(pick(svc,['trade','category'],'')).toString()}</Text>
        {isDemoItem(svc)?<Text style={{color:C.amber,fontWeight:'600'}}>{t('Example service with placeholder pricing. Not a verified offer.')}</Text>:null}
        {svc.description?<Text style={s.sub}>{String(svc.description)}</Text>:null}
        <View style={s.row}><Ionicons name="time-outline" size={18} color={C.teal}/>
          <Text style={s.sub}>{t('Duration')}: {Number(svc.duration_minutes||120)} {t('minutes')}</Text></View>
        {(svc.cities_served||[]).length?<Text style={s.sub}>{t('Cities served')}: {(svc.cities_served||[]).join(', ')}</Text>:null}
        {(svc.inclusions||[]).length?<><Text style={s.h2}>{t('What is included')}</Text>
          {(svc.inclusions||[]).map((x:string,i:number)=><Text key={i} style={s.sub}>• {x}</Text>)}</>:null}
        {(svc.exclusions||[]).length?<><Text style={s.h2}>{t('Not included')}</Text>
          {(svc.exclusions||[]).map((x:string,i:number)=><Text key={i} style={s.sub}>• {x}</Text>)}</>:null}
        {(svc.add_ons||[]).length?<><Text style={s.h2}>{t('Add-ons')}</Text>
          {(svc.add_ons||[]).map((a:any,i:number)=><Text key={a.id||i} style={s.sub}>{a.label}: +{naira(a.price_delta_kobo)}</Text>)}</>:null}
      </View>
      <View style={[s.card,{gap:6}]}>
        <Text style={s.h2}>{t('Price breakdown')}</Text>
        <View style={[s.row,{justifyContent:'space-between'}]}><Text style={s.sub}>{t('Service price')}</Text><Text style={{fontWeight:'700'}}>{naira(priceKobo)}</Text></View>
        <View style={[s.row,{justifyContent:'space-between'}]}><Text style={s.sub}>{t('Platform fee')}</Text><Text style={{fontWeight:'700'}}>₦500</Text></View>
        <View style={[s.row,{justifyContent:'space-between'}]}><Text style={s.sub}>{t('Guarantee levy (1%)')}</Text><Text style={{fontWeight:'700'}}>{naira(levyKobo)}</Text></View>
        <View style={[s.row,{justifyContent:'space-between'}]}><Text style={{fontWeight:'800',color:C.ink}}>{t('Total to pay into escrow')}</Text>
          <Text style={{fontWeight:'800',color:C.tealDark,fontSize:18}}>{totalKobo?naira(totalKobo):'—'}</Text></View>
        <Text style={s.sub}>{t('Artisans pay 10% commission on earnings (7% with Artiva Pro at ₦4,900 for 30 days).')}</Text>
      </View>
      <FeeNote/>
      <Field label="Your area or address" value={location} onChangeText={setLocation} placeholder="Area, street, city"/>
      <Field label="City" value={city} onChangeText={setCity} placeholder="e.g. Abuja"/>
      <Field label="Notes (optional)" value={notes} onChangeText={setNotes} multiline placeholder="Anything the artisan should know"/>
      {err?<Text style={{color:C.danger}}>{err}</Text>:null}
      <View style={s.row}>
        <View style={{flex:1}}><Btn disabled={busy} title={busy?'Booking...':'Book Now'} onPress={book}/></View>
        <View style={{flex:1}}><Btn ghost title="Request Quote" onPress={()=>router.push('/(tabs)/post')}/></View>
      </View>
    </></Async>
  </Page>;
}
