import React,{useState} from 'react';
import {View,Text,Alert,Image} from 'react-native';
import {useRouter,useLocalSearchParams,Stack} from 'expo-router';
import {C,asList,pick,naira} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,useApi,ItemCard,DemoBadge} from '../src/components/ui';
import {api,enc,resolvePhotoUrl} from '../src/lib/api';
import {t} from '../src/lib/i18n';
const STEPS=['Booked','Artisan En Route','Arrived','Work Started','Completed'];
export default function Job(){
  const router=useRouter(); const {id}=useLocalSearchParams<any>();
  const st=useApi(id?`/api/jobs/${enc(id)}`:null); const quotes=useApi(id?`/api/jobs/${enc(id)}/quotes`:null);
  const [rating,setRating]=useState('5'); const [comment,setComment]=useState('');
  const j=st.data?.job||st.data||{}; const qs=asList(quotes.data);
  const act=async(path:string,body={})=>{ try{await api(path,{method:'POST',body});st.reload();quotes.reload();}catch(e:any){Alert.alert(t('Could not complete'),e.message);} };
  const stepIdx=Math.max(0,STEPS.findIndex(x=>x.toLowerCase().replace(/ /g,'_')===String(j.trackingStatus||j.status||'').toLowerCase()));
  return <Page state={st}><Stack.Screen options={{title:t('Job Details')}}/>
    <Async state={st}><>
      <View style={s.card}><Text style={s.h2}>{String(pick(j,['title','trade'],t('Job')))}</Text>
      <Text style={s.sub}>{String(pick(j,['description','status'],''))}</Text>
      {j.budget?<Text style={{fontWeight:'700'}}>{t('Budget')} {naira(j.budget)}</Text>:null}
      <View style={s.badge}><Text style={{color:C.amber,fontWeight:'700'}}>{t(String(j.status||'open'))}</Text></View></View>
      {Array.isArray(j.photos)&&j.photos.length?<>
        <Text style={s.h2}>{t('Job photos')}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
          {j.photos.map((photo:any,i:number)=>{ const uri=resolvePhotoUrl(photo);
            return uri?<Image key={i} source={{uri}}
              style={{width:104,height:104,borderRadius:12,backgroundColor:C.tealSoft}}/>:null; })}
        </View>
        <Text style={s.sub}>{t('Only you and the artisans on this job can see these photos.')}</Text>
      </>:null}
      <Text style={s.h2}>{t('Live Job Tracking')}</Text>
      <View style={s.card}>{STEPS.map((x,i)=><View key={x} style={s.row}><Text style={{color:i<=stepIdx?C.teal:C.muted,fontSize:18}}>{i<=stepIdx?'●':'○'}</Text><Text style={{color:i<=stepIdx?C.ink:C.muted,fontWeight:i===stepIdx?'700':'400'}}>{t(x)}</Text></View>)}</View>
      <Btn title="Confirm Completion" onPress={()=>act(`/api/jobs/${enc(id)}/complete`)}/>
      <View style={s.row}><View style={{flex:1}}><Btn ghost title="Chat" onPress={()=>router.push({pathname:'/chat',params:{jobId:id}})}/></View>
      <View style={{flex:1}}><Btn ghost title="Pay securely" onPress={()=>router.push({pathname:'/payment',params:{jobId:id,amount:j.budget||j.amount||''}})}/></View></View>
      <Text style={s.h2}>{t('Received Quotes')}</Text>
      {qs.length?qs.map((q:any,i:number)=><View key={q.id||i} style={s.card}><View style={s.row}><Text style={{fontWeight:'700'}}>{String(pick(q.artisan||q,['artisanName','name'],t('Artisan')))} · {naira((q.price_kobo??((q.amount||q.price||0)*100)))}</Text><DemoBadge item={q.artisan||q}/></View>
        <Text style={s.sub}>{String(pick(q,['message','description'],''))}</Text>
        <Btn title="Accept Quote" onPress={()=>act(`/api/jobs/${enc(id)}/quotes/${enc(q.id)}/accept`,{})}/></View>)
        :<Empty title="No quotes yet" sub="Sealed quotes from artisans will appear here."/>}
      <Text style={s.h2}>{t('Review this job')}</Text>
      <Field label="Rating (1-5)" value={rating} onChangeText={setRating} keyboardType="numeric"/>
      <Field label="Comment" value={comment} onChangeText={setComment} multiline placeholder="How was the work?"/>
      <Btn ghost title="Submit Review" onPress={()=>act(`/api/jobs/${enc(id)}/complete`,{rating:Number(rating),review:comment})}/>
      <Btn ghost title="Raise a dispute" onPress={()=>router.push({pathname:'/dispute',params:{jobId:id}})}/>
      <Btn ghost title="Rebook artisan" onPress={()=>act(`/api/jobs/${enc(id)}/rebook`)}/>
      <Btn ghost title="Cancel job" onPress={()=>act(`/api/jobs/${enc(id)}/cancel`)}/>
    </></Async>
  </Page>;
}
