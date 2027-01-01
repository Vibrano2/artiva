import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Text,View,Pressable,Image,Alert} from 'react-native';
import {useRouter} from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Ionicons} from '@expo/vector-icons';
import {C,F,TRADES,naira,asList} from '../../src/lib/theme';
import {s,Page,Btn,Field,Chips,useApi,HeroPanel} from '../../src/components/ui';
import {NativeDateButton,NativeTimeButton} from '../../src/components/date-field';
import {api,apiUpload,ApiError} from '../../src/lib/api';
import {useAuth} from '../../src/lib/auth';
import {t} from '../../src/lib/i18n';
import {
  PostJobDraft,emptyPostJobDraft,validatePostJobStep,validatePhotoSelection,
  buildJobPayload,feeBreakdownKobo,serializePostJobDraft,parsePostJobDraft,
  lagosDateStr,addDaysToDateStr,MAX_JOB_PHOTOS,classifyPhotoUploadError,
} from '../../src/lib/rules';

const DRAFT_KEY='artiva_post_job_draft_v1';
const STEPS=['Details','Schedule and budget','Review'];
const TIMES=['07:00','08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00','19:00'];
const DURATIONS:[number,string][]=[[30,'30 min'],[60,'1 hour'],[120,'2 hours'],[240,'4 hours'],[480,'8 hours']];
const DEADLINES:[number,string][]=[[6,'6 hours'],[12,'12 hours'],[24,'24 hours'],[48,'48 hours'],[72,'72 hours']];

function OptionRow({options,value,onChange}:any){
  return <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
    {options.map(([v,label]:any)=><Pressable key={String(v)} onPress={()=>onChange(v)}
      style={[s.chip,{borderWidth:1,borderColor:value===v?C.teal:C.line},value===v&&s.chipOn]}>
      <Text style={{color:value===v?'#fff':C.tealDark,fontFamily:'PlusJakartaSans-SemiBold',fontWeight:'600'}}>{t(label)}</Text>
    </Pressable>)}
  </View>;
}
function SummaryRow({label,value}:any){
  return <View style={[s.row,{justifyContent:'space-between',alignItems:'flex-start'}]}>
    <Text style={[s.sub,{flex:1}]}>{t(label)}</Text>
    <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink,flex:2,textAlign:'right'}}>{value}</Text>
  </View>;
}

export default function Post(){
  const router=useRouter(); const {user}=useAuth();
  const [draft,setDraft]=useState<PostJobDraft>(emptyPostJobDraft());
  const [step,setStep]=useState(0);
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState('');
  const [photoAck,setPhotoAck]=useState(false);
  const [uploadState,setUploadState]=useState<{done:number;total:number}|null>(null);
  const [photoFailure,setPhotoFailure]=useState<{index:number;kind:string;message:string}|null>(null);
  // photo_id per local uri, so a retry never re-uploads a photo that
  // already reached the server (pending uploads live 24h).
  const uploadedIds=useRef<Record<string,string>>({});
  const [draftLoaded,setDraftLoaded]=useState(false);
  const [draftRestored,setDraftRestored]=useState(false);
  const submitted=useRef(false);
  const set=(patch:Partial<PostJobDraft>)=>setDraft(d=>({...d,...patch}));
  const savedAddresses=useApi(user?'/api/clients/me/addresses':null);
  const addressList=asList(savedAddresses.data?.data?.addresses);

  // Restore a saved draft so leaving the tab does not lose the form.
  useEffect(()=>{ AsyncStorage.getItem(DRAFT_KEY).then(raw=>{
    const saved=parsePostJobDraft(raw);
    if(saved&&(saved.title||saved.description||saved.budget||saved.city)){ setDraft(saved); setDraftRestored(true); }
    setDraftLoaded(true);
  }).catch(()=>setDraftLoaded(true)); },[]);
  useEffect(()=>{ if(draftLoaded&&!submitted.current)
    AsyncStorage.setItem(DRAFT_KEY,serializePostJobDraft(draft)).catch(()=>{}); },[draft,draftLoaded]);

  const discardDraft=async()=>{ await AsyncStorage.removeItem(DRAFT_KEY).catch(()=>{});
    setDraft(emptyPostJobDraft()); setStep(0); setDraftRestored(false); setPhotoAck(false); setErr(''); };

  const pickPhotos=async()=>{
    const perm=await ImagePicker.requestMediaLibraryPermissionsAsync();
    if(!perm.granted){ setErr(t('Photo permission is needed to add job photos. You can allow it in your phone settings, or post without photos.')); return; }
    const room=MAX_JOB_PHOTOS-draft.photos.length;
    if(room<=0){ setErr(t('You can add at most 10 photos.')); return; }
    const r=await ImagePicker.launchImageLibraryAsync({
      mediaTypes:['images'],quality:0.7,allowsMultipleSelection:true,selectionLimit:room,
    });
    if(r.canceled||!r.assets?.length) return;
    const problem=validatePhotoSelection(draft.photos.length,
      r.assets.map(a=>({mimeType:a.mimeType,fileSize:a.fileSize})));
    if(problem){ setErr(t(problem)); return; }
    setErr(''); setPhotoAck(false);
    set({photos:[...draft.photos,...r.assets.map((a,i)=>({
      uri:a.uri,name:a.fileName||`job-photo-${draft.photos.length+i+1}.jpg`,
      type:a.mimeType||'image/jpeg',fileSize:a.fileSize,
    }))]});
  };

  const fees=useMemo(()=>feeBreakdownKobo(draft.budget),[draft.budget]);
  const dateChips=useMemo(()=>{ const today=lagosDateStr(new Date());
    return Array.from({length:14},(_,i)=>addDaysToDateStr(today,i)); },[]);
  const dayLabel=(dateStr:string)=>{
    const d=new Date(`${dateStr}T12:00:00Z`);
    return d.toLocaleDateString('en-NG',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
  };

  const next=()=>{ const problem=validatePostJobStep(draft,step);
    if(problem){ setErr(t(problem)); return; } setErr(''); setStep(Math.min(2,step+1)); };
  const back=()=>{ setErr(''); setStep(Math.max(0,step-1)); };

  const submit=async(forceUpload=false)=>{
    const problem=validatePostJobStep(draft,2);
    if(problem){ setErr(t(problem)); return; }
    if(!user){ router.push('/auth'); return; }
    setBusy(true); setErr(''); setPhotoFailure(null);
    // Upload photos first (upload-then-create). Posting without photos
    // only happens when the owner ticked the box after a failure.
    const photoIds:string[]=[];
    if(draft.photos.length&&(!photoAck||forceUpload)){
      setUploadState({done:0,total:draft.photos.length});
      for(let i=0;i<draft.photos.length;i++){
        const photo=draft.photos[i];
        if(uploadedIds.current[photo.uri]){ photoIds.push(uploadedIds.current[photo.uri]); }
        else{
          try{
            const up=await apiUpload('/api/jobs/photos',photo);
            const id=up?.data?.photo_id;
            if(!id) throw new ApiError(t('Photo upload failed. Try again.'),0);
            uploadedIds.current[photo.uri]=id; photoIds.push(id);
          }catch(e:any){
            const kind=classifyPhotoUploadError(e instanceof ApiError?e.status:undefined);
            setUploadState(null); setBusy(false);
            setPhotoFailure({index:i,kind,message:e.message||''});
            if(kind==='auth') setErr(t('Your session has expired. Sign in again to post this job. Your draft is saved on this phone.'));
            return;
          }
        }
        setUploadState({done:i+1,total:draft.photos.length});
      }
      setUploadState(null);
    }
    try{
      const d=await api('/api/jobs',{method:'POST',body:buildJobPayload(draft,photoIds)});
      submitted.current=true;
      await AsyncStorage.removeItem(DRAFT_KEY).catch(()=>{});
      const job=d?.data?.job||d?.data||d?.job||d;
      const invited=d?.data?.invited_count;
      Alert.alert(t('Job posted'), draft.mode==='quotes'
        ? (invited!=null
            ? `${t('Artisans invited to send sealed quotes')}: ${invited}.`
            : t('Artisans can now send sealed quotes.'))
        : t('We are matching you with artisans near you.'));
      if(job?.id) router.push({pathname:'/job',params:{id:job.id}});
      else router.push('/(tabs)/bookings');
    }catch(e:any){
      // Expired/already-attached pending uploads: forget cached ids so
      // the next attempt re-uploads from the phone.
      if(e instanceof ApiError&&(e.status===410||e.status===409)) uploadedIds.current={};
      if(e instanceof ApiError&&e.status===401){
        setErr(t('Your session has expired. Sign in again to post this job. Your draft is saved on this phone.'));
      }else if(e instanceof ApiError&&e.status===409){
        setErr(e.message||t('This job could not be posted because of a conflict. Review it and try again.'));
      }else setErr(e.message||t('Job could not be posted. Check your connection and try again.'));
    }
    setBusy(false);
  };

  return <Page>
    <View style={{marginTop:8}}>
      <HeroPanel title="Post a Job"
        sub="Describe the work. Quotes stay sealed until you compare them.">
        <View style={[s.row,{justifyContent:'center',gap:8,marginTop:8}]}>
          {STEPS.map((label,i)=><View key={label} style={{alignItems:'center',gap:6,flex:1}}>
            <View style={[s.row,{gap:0,width:'100%',justifyContent:'center'}]}>
              <View style={{flex:1,height:3,borderRadius:2,backgroundColor:i===0?'transparent':i<=step?C.gold:C.darkSurface}}/>
              <View style={{width:34,height:34,borderRadius:17,alignItems:'center',justifyContent:'center',
                backgroundColor:i<step?C.gold:i===step?'#fff':C.darkSurface,
                borderWidth:i===step?3:0,borderColor:C.gold}}>
                {i<step?<Ionicons name="checkmark" size={17} color={C.ink}/>
                  :<Text style={{color:i===step?C.tealDeep:C.onDarkMuted,fontFamily:F.extra,fontWeight:'800'}}>{i+1}</Text>}
              </View>
              <View style={{flex:1,height:3,borderRadius:2,backgroundColor:i===STEPS.length-1?'transparent':i<step?C.gold:C.darkSurface}}/>
            </View>
            <Text style={{fontSize:11,fontFamily:i===step?F.extra:F.semi,fontWeight:i===step?'800':'600',color:i===step?'#fff':C.onDarkMuted,textAlign:'center'}}>{t(label)}</Text>
          </View>)}
        </View>
      </HeroPanel>
    </View>
    {draftRestored&&step===0?<View style={[s.card,{backgroundColor:C.goldSoft,borderColor:C.gold}]}>
      <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Draft restored from this phone.')}</Text>
      <Pressable onPress={discardDraft}><Text style={{color:C.tealDark,fontFamily:'PlusJakartaSans-Bold',fontWeight:'700'}}>{t('Discard draft and start again')}</Text></Pressable>
    </View>:null}

    {step===0?<View style={[s.card,{gap:12,borderTopWidth:6,borderTopColor:C.gold}]}>
      <Text style={s.label}>{t('Trade')}</Text>
      <Chips options={TRADES} value={draft.trade} onChange={(v:string)=>set({trade:v})}/>
      <Field label="Title" value={draft.title} onChangeText={(v:string)=>set({title:v})}
        placeholder="e.g. Leaking pipe repair" maxLength={100}/>
      <Field label="Description" value={draft.description} onChangeText={(v:string)=>set({description:v})}
        multiline placeholder="What needs doing?" maxLength={5000}/>
      <Text style={s.label}>{t('Photos of the problem')} ({draft.photos.length}/{MAX_JOB_PHOTOS})</Text>
      {draft.photos.length?<View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
        {draft.photos.map((p,i)=><View key={`${p.uri}-${i}`}>
          <Image source={{uri:p.uri}} style={{width:76,height:76,borderRadius:12,backgroundColor:C.tealSoft}}/>
          <Pressable onPress={()=>{ set({photos:draft.photos.filter((_,j)=>j!==i)}); setPhotoAck(false); }}
            style={{position:'absolute',top:-6,right:-6,width:24,height:24,borderRadius:12,
              backgroundColor:C.danger,alignItems:'center',justifyContent:'center'}}>
            <Ionicons name="close" size={14} color="#fff"/>
          </Pressable>
        </View>)}
      </View>:null}
      <Btn ghost title="Add photos" onPress={pickPhotos}/>
      <Text style={s.sub}>{t('Up to 10 JPG, PNG or WebP photos, 5MB each. Photos upload when you submit, and only the artisans on this job can see them.')}</Text>
      <Btn ghost title="AI job helper" onPress={()=>router.push('/job-helper')}/>
    </View>:null}

    {step===1?<View style={[s.card,{gap:12,borderTopWidth:6,borderTopColor:C.teal}]}>
      {addressList.length?<>
        <Text style={s.label}>{t('Use a saved address')}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
          {addressList.map((a:any)=><Pressable key={a.id}
            accessibilityRole="button" accessibilityLabel={`${t('Use saved address')} ${a.label}`}
            onPress={()=>set({city:a.city||'',area:a.area||'',address:a.address||''})}
            style={[s.chip,draft.city===a.city&&draft.area===a.area&&draft.address===a.address&&s.chipOn]}>
            <Text style={{color:draft.city===a.city&&draft.area===a.area&&draft.address===a.address?'#fff':C.tealDark,fontFamily:'PlusJakartaSans-SemiBold',fontWeight:'600'}}>
              {a.label}{a.is_default?` · ${t('Default')}`:''}: {a.area}, {a.city}
            </Text>
          </Pressable>)}
        </View>
        <Text style={s.sub}>{t('You can still edit the city, area and address below. Location is never assigned automatically.')}</Text>
      </>:null}
      <Field label="City" value={draft.city} onChangeText={(v:string)=>set({city:v})} placeholder="e.g. Abuja"/>
      <Field label="Area" value={draft.area} onChangeText={(v:string)=>set({area:v})} placeholder="e.g. Life Camp"/>
      <Field label="Address (optional)" value={draft.address} onChangeText={(v:string)=>set({address:v})}
        placeholder="Street and house number, shared after matching"/>
      <Text style={s.label}>{t('When do you need it?')}</Text>
      <OptionRow options={[['asap','As soon as possible'],['scheduled','Schedule for later']]}
        value={draft.timing} onChange={(v:any)=>set({timing:v})}/>
      {draft.timing==='scheduled'?<>
        <Text style={s.label}>{t('Date (Africa/Lagos, up to 90 days ahead)')}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
          {dateChips.map(d=><Pressable key={d} onPress={()=>set({scheduledDate:d})}
            style={[s.chip,draft.scheduledDate===d&&s.chipOn]}>
            <Text style={{color:draft.scheduledDate===d?'#fff':C.tealDark,fontFamily:'PlusJakartaSans-SemiBold',fontWeight:'600'}}>{dayLabel(d)}</Text>
          </Pressable>)}
        </View>
        <NativeDateButton value={draft.scheduledDate} onChange={(d:string)=>set({scheduledDate:d})}/>
        <Field label="Or type a date (YYYY-MM-DD)" value={draft.scheduledDate}
          onChangeText={(v:string)=>set({scheduledDate:v.trim()})} placeholder="2027-01-15"/>
        <Text style={s.label}>{t('Time (Africa/Lagos)')}</Text>
        <OptionRow options={TIMES.map(x=>[x,x])} value={draft.scheduledTime}
          onChange={(v:string)=>set({scheduledTime:v})}/>
        <NativeTimeButton value={draft.scheduledTime} onChange={(v:string)=>set({scheduledTime:v})}/>
        <Text style={s.label}>{t('Estimated duration')}</Text>
        <OptionRow options={DURATIONS} value={draft.durationMinutes}
          onChange={(v:number)=>set({durationMinutes:v})}/>
      </>:null}
      <Text style={s.label}>{t('How do you want artisans to respond?')}</Text>
      <OptionRow options={[['match','Get matched'],['quotes','Get quotes']]}
        value={draft.mode} onChange={(v:any)=>set({mode:v})}/>
      <Text style={s.sub}>{draft.mode==='quotes'
        ? t('Up to 5 artisans are invited to send sealed quotes. They never see each other prices. Your budget is a target, and you only pay the quote you accept.')
        : t('We match you with available artisans near you. You agree the price before paying into escrow.')}</Text>
      {draft.mode==='quotes'?<>
        <Text style={s.label}>{t('Quotes close after')}</Text>
        <OptionRow options={DEADLINES} value={draft.quoteDeadlineHours}
          onChange={(v:number)=>set({quoteDeadlineHours:v})}/>
      </>:null}
      <Field label={draft.mode==='quotes'?'Target budget (₦)':'Estimated job value (₦)'}
        value={draft.budget} onChangeText={(v:string)=>set({budget:v.replace(/[^0-9.]/g,'')})}
        keyboardType="numeric" placeholder="20000"/>
      {fees?<View style={[s.card,{backgroundColor:C.tealSoft,borderColor:C.teal,borderTopWidth:6,borderTopColor:C.gold}]}>
        <Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.tealDark}}>{t('Fees, upfront')}</Text>
        <SummaryRow label={draft.mode==='quotes'?'Target budget':'Job budget'} value={naira(fees.budgetKobo)}/>
        <SummaryRow label="Platform fee" value={naira(fees.platformFeeKobo)}/>
        <SummaryRow label="Guarantee levy (1%, capped at ₦50,000)" value={naira(fees.levyKobo)}/>
        <SummaryRow label="Total into escrow" value={naira(fees.totalKobo)}/>
        <Text style={s.sub}>{t('Artisans pay 10% commission on earnings (7% with Artiva Pro). Nothing is charged until you accept and pay into escrow.')}</Text>
      </View>:null}
      <Pressable onPress={()=>router.push('/recurring')} style={[s.card,s.row]}>
        <Ionicons name="repeat" size={20} color={C.tealDark}/>
        <View style={{flex:1}}>
          <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Need this regularly?')}</Text>
          <Text style={s.sub}>{t('Set up a recurring plan instead. It is separate from this one-off job.')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={C.muted}/>
      </Pressable>
    </View>:null}

    {step===2?<View style={{gap:12}}>
      <View style={[s.card,{gap:10,borderTopWidth:6,borderTopColor:C.gold}]}>
        <SummaryRow label="Trade" value={t(draft.trade)}/>
        <SummaryRow label="Title" value={draft.title}/>
        <SummaryRow label="Description" value={draft.description}/>
        <SummaryRow label="Location" value={[draft.address,draft.area,draft.city].filter(Boolean).join(', ')}/>
        <SummaryRow label="When" value={draft.timing==='asap'
          ? t('As soon as possible')
          : `${dayLabel(draft.scheduledDate)}, ${draft.scheduledTime} (Africa/Lagos)`}/>
        <SummaryRow label="Response" value={draft.mode==='quotes'
          ? `${t('Get quotes')}, ${t('quotes close after')} ${draft.quoteDeadlineHours}h`
          : t('Get matched')}/>
        {fees?<>
          <SummaryRow label="Job budget" value={naira(fees.budgetKobo)}/>
          <SummaryRow label="Platform fee" value={naira(fees.platformFeeKobo)}/>
          <SummaryRow label="Guarantee levy (1%, capped at ₦50,000)" value={naira(fees.levyKobo)}/>
          <SummaryRow label="Total into escrow" value={naira(fees.totalKobo)}/>
        </>:null}
        <SummaryRow label="Photos" value={String(draft.photos.length)}/>
      </View>
      {draft.photos.length&&uploadState?<View style={[s.card,{backgroundColor:C.tealSoft,borderColor:C.teal}]}>
        <Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.tealDark}}>
          {t('Uploading photos')} {uploadState.done}/{uploadState.total}...
        </Text>
      </View>:null}
      {draft.photos.length&&photoFailure?<View style={[s.card,{backgroundColor:C.goldSoft,borderColor:C.gold}]}>
        <Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.ink}}>
          {photoFailure.kind==='not_live'
            ? t('Photo upload is not live yet')
            : `${t('Photo')} ${photoFailure.index+1} ${t('could not upload')}`}
        </Text>
        <Text style={s.sub}>{photoFailure.kind==='not_live'
          ? t('The server does not accept job photos yet. Your photos stay saved in this draft on your phone. You can retry later, or post the job without them.')
          : photoFailure.kind==='rate_limited'
            ? t('Too many uploads this hour. Wait a little, then retry. Your draft is saved.')
            : (photoFailure.message||t('Check your connection and retry. Your draft is saved.'))}</Text>
        <View style={s.row}>
          <View style={{flex:1}}><Btn ghost title="Retry upload" onPress={()=>submit(true)}/></View>
          <View style={{flex:1}}><Btn ghost title="Remove this photo" onPress={()=>{
            set({photos:draft.photos.filter((_,j)=>j!==photoFailure.index)});
            setPhotoFailure(null); setPhotoAck(false);
          }}/></View>
        </View>
        <Pressable onPress={()=>setPhotoAck(!photoAck)} style={[s.row,{alignItems:'flex-start'}]}>
          <Ionicons name={photoAck?'checkbox':'square-outline'} size={22} color={photoAck?C.teal:C.muted}/>
          <Text style={{flex:1,color:C.ink,fontFamily:'PlusJakartaSans-SemiBold',fontWeight:'600'}}>{t('Post this job without the selected photos')}</Text>
        </Pressable>
      </View>:null}
      {!user?<Text style={s.sub}>{t('You will sign in with your phone number before this job is posted. Your draft stays saved on this phone.')}</Text>:null}
    </View>:null}

    {err?<Text style={{color:C.danger,fontFamily:'PlusJakartaSans-SemiBold',fontWeight:'600'}}>{err}</Text>:null}
    {step<2?<Btn variant="yellow" title="Continue" onPress={next}/>
      :<Btn variant="yellow" disabled={busy} title={uploadState?`${t('Uploading photos')} ${uploadState.done}/${uploadState.total}`:busy?'Posting...':'Submit Request'} onPress={()=>submit()}/>}
    {step>0?<Btn ghost title="Back" onPress={back}/>:null}
  </Page>;
}
