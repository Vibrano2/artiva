import React,{useState} from 'react';
import {View,Text,Alert,Image} from 'react-native';
import {useRouter,useLocalSearchParams,Stack} from 'expo-router';
import {C,asList,pick,naira} from '../src/lib/theme';
import {s,Page,Async,Btn,Field,useApi,StatusChip,ConfirmSheet,Toast,useToast,MetaRow,MenuRow} from '../src/components/ui';
import {api,enc,resolvePhotoUrl} from '../src/lib/api';
import {t} from '../src/lib/i18n';
import {TrackingPanel} from '../src/components/tracking';
import {JobEditSection,QuoteCompareSection,BookingChangeSection,VariationsSection,CompletionSection,PayoutPausedNote} from '../src/components/customer-core';
import {RefundReceiptSection,ProgressEvidenceSection} from '../src/components/batch8';
import {useAuth} from '../src/lib/auth';
import {escrowHeld} from '../src/lib/rules';
import {fmtDateTime} from '../src/lib/cards';
export default function Job(){
  const router=useRouter(); const {id}=useLocalSearchParams<any>(); const {user}=useAuth();
  const st=useApi(id?`/api/jobs/${enc(id)}`:null); const quotes=useApi(id?`/api/jobs/${enc(id)}/quotes`:null);
  const [rating,setRating]=useState('5'); const [comment,setComment]=useState('');
  const [confirmCancel,setConfirmCancel]=useState(false); const [cancelReason,setCancelReason]=useState('');
  const [confirmComplete,setConfirmComplete]=useState(false); const toast=useToast();
  const j=st.data?.data?.job||st.data?.job||st.data||{}; const qs=asList(quotes.data?.data?.quotes||quotes.data);
  const uid=user?.uid; const isOwner=Boolean(uid&&(j.client_id===uid||j.clientId===uid));
  const isArtisan=Boolean(uid&&(j.artisan_id===uid||j.artisanId===uid));
  const active=['open','matched','in_progress'].includes(String(j.status));
  const reload=()=>{st.reload();quotes.reload();};
  const act=async(path:string,body={})=>{ try{const r=await api(path,{method:'POST',body});toast.show(r?.message||'Saved');reload();}catch(e:any){Alert.alert(t('Could not complete'),e.message);} };
  const loc=j.location_details||j.location;
  const locText=loc&&typeof loc==='object'?[loc.address,loc.area,loc.city].filter(Boolean).join(', '):String(loc||'');
  return <Page state={st}><Stack.Screen options={{title:t('Job Details')}}/>
    <Async state={st}><>
      <View style={s.card}>
        <View style={[s.row,{justifyContent:'space-between'}]}>
          <Text style={[s.h2,{flex:1}]}>{String(pick(j,['title','trade'],t('Job')))}</Text>
        </View>
        <Text style={s.sub}>{String(pick(j,['description','status'],''))}</Text>
        <MetaRow icon="construct-outline" text={String(j.trade||'')}/>
        <MetaRow icon="location-outline" text={locText}/>
        {j.scheduled_for?<MetaRow icon="calendar-outline" text={fmtDateTime(j.scheduled_for)}/>:null}
        {j.budget?<Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Budget')} {naira(Math.round(Number(j.budget)*100))}</Text>:null}
        {Number(j.approved_variations_kobo)>0?<Text style={s.sub}>{t('Includes approved additional work')}: {naira(j.approved_variations_kobo)}</Text>:null}
        <StatusChip status={j.status||'open'}/>
        {j.escrow_status?<StatusChip status={j.escrow_status} label={`${t('Escrow')}: ${String(j.escrow_status).replace(/_/g,' ')}`}/>:null}
      </View>
      {Array.isArray(j.photos)&&j.photos.length?<>
        <Text style={s.h2}>{t('Job photos')}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
          {j.photos.map((photo:any,i:number)=>{ const uri=resolvePhotoUrl(photo);
            return uri?<Image key={i} source={{uri}}
              style={{width:104,height:104,borderRadius:12,backgroundColor:C.tealSoft}}/>:null; })}
        </View>
        <Text style={s.sub}>{t('Only you and the artisans on this job can see these photos.')}</Text>
      </>:null}
      <JobEditSection job={j} jobId={String(id)} uid={uid} onChanged={reload}/>
      <TrackingPanel job={j} jobId={String(id)} onChanged={()=>st.reload()}/>
      {isOwner&&active&&escrowHeld(j)?<>
        <PayoutPausedNote/>
        <Btn title="Confirm Completion" onPress={()=>setConfirmComplete(true)}/>
        <ConfirmSheet visible={confirmComplete} title="Confirm the work is complete?"
          body="This releases the held payment to the artisan. Only confirm when you are satisfied. Bank payouts are currently paused, so the money may stay pending after release."
          confirmLabel="Confirm Completion" onCancel={()=>setConfirmComplete(false)}
          onConfirm={()=>{setConfirmComplete(false);act(`/api/jobs/${enc(id)}/complete`);}}/>
      </>:null}
      <View style={s.row}><View style={{flex:1}}><Btn ghost title="Chat" onPress={()=>router.push({pathname:'/chat',params:{jobId:id}})}/></View>
      {isOwner&&active&&!escrowHeld(j)?<View style={{flex:1}}><Btn ghost title="Pay securely" onPress={()=>router.push({pathname:'/payment',params:{jobId:id,amount:j.budget||j.amount||''}})}/></View>:null}</View>
      {isOwner?<QuoteCompareSection job={j} jobId={String(id)} quotes={qs} isOwner={isOwner} onChanged={reload}/>:null}
      {(isOwner||isArtisan)&&active?<BookingChangeSection job={j} jobId={String(id)} uid={uid} onChanged={reload}/>:null}
      {(isOwner||isArtisan)?<VariationsSection job={j} jobId={String(id)} uid={uid} onChanged={reload}/>:null}
      {(isOwner||isArtisan)?<CompletionSection job={j} jobId={String(id)} uid={uid} onChanged={reload}/>:null}
      {(isOwner||isArtisan)?<ProgressEvidenceSection job={j} jobId={String(id)} uid={uid}/>:null}
      <RefundReceiptSection job={j} jobId={String(id)} isOwner={isOwner}/>
      {isOwner&&j.status==='completed'&&!j.rating?<>
        <Text style={s.h2}>{t('Review this job')}</Text>
        <Field label="Rating (1-5)" value={rating} onChangeText={setRating} keyboardType="numeric"/>
        <Field label="Comment" value={comment} onChangeText={setComment} multiline placeholder="How was the work?"/>
        <Btn ghost title="Submit Review" onPress={()=>act(`/api/jobs/${enc(id)}/rating`,{score:Number(rating),review:comment})}/>
      </>:null}
      {isOwner&&active?<MenuRow icon="people-outline" title="Matched artisans" sub="Ranked matches, choose your artisan" onPress={()=>router.push({pathname:'/matches',params:{jobId:id}} as any)}/>:null}
      {isArtisan&&active?<MenuRow icon="document-text-outline" title="Supplier proforma" sub="Materials invoice for this job" onPress={()=>router.push({pathname:'/proforma',params:{jobId:id}} as any)}/>:null}
      <MenuRow icon="shield-outline" title="Guarantee claims" sub="Check eligibility for this job" onPress={()=>router.push({pathname:'/guarantee-claims',params:{jobId:id}} as any)}/>
      {active?<Btn ghost title="Raise a dispute" onPress={()=>router.push({pathname:'/dispute',params:{jobId:id}})}/>:null}
      {isOwner&&j.status==='completed'?<Btn ghost title="Rebook artisan" onPress={()=>act(`/api/jobs/${enc(id)}/rebook`)}/>:null}
      {active?<>
        <Field label="Reason for cancelling (optional)" value={cancelReason} onChangeText={setCancelReason} placeholder="For example: no longer needed"/>
        <Btn ghost title="Cancel job" onPress={()=>setConfirmCancel(true)}/>
        <ConfirmSheet visible={confirmCancel} title="Cancel this job?"
          body={escrowHeld(j)?'Payment is already held in escrow, so this cannot be cancelled here. Open a dispute or contact support so the held money is handled safely.':'The other party will be told. No funds are held for this job yet.'}
          confirmLabel="Cancel job" destructive onCancel={()=>setConfirmCancel(false)}
          onConfirm={()=>{setConfirmCancel(false);act(`/api/jobs/${enc(id)}/cancel`,{reason:cancelReason.trim()||undefined});}}/>
      </>:null}
      <Toast message={toast.message} visible={toast.visible}/>
    </></Async>
  </Page>;
}
