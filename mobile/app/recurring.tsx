import React,{useState} from 'react';
import {View,Text,Alert} from 'react-native';
import {Stack} from 'expo-router';
import {s,Page,Async,Empty,Btn,Field,Chips,useApi,StatusChip,MetaRow} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {C,TRADES} from '../src/lib/theme';
import {t} from '../src/lib/i18n';
import {NativeDateButton,NativeTimeButton} from '../src/components/date-field';

type Run=(key:string,fn:()=>Promise<any>)=>void;
function confirm(title:string,msg:string,fn:()=>void){
  Alert.alert(title,msg,[{text:t('Cancel'),style:'cancel'},{text:t('Confirm'),style:'destructive',onPress:fn}]);
}
function Btns({children}:any){
  return <View style={{flexDirection:'row',gap:8}}>{React.Children.map(children,(c:any)=>c?<View style={{flex:1}}>{c}</View>:null)}</View>;
}
const money=(v:any)=>'₦'+(Number(v)||0).toLocaleString('en-NG');
const FEES='Per visit: client pays the visit budget + ₦500 platform fee through escrow (never auto-charged); artisan commission 10% of the visit budget (7% on Artiva Pro), deducted from the artisan payout.';

function PlanCard({x,run,busy}:any){
  const act=(action:string,title:string,msg:string)=>confirm(title,msg,
    ()=>run(action+x.id,()=>api(`/api/recurring-plans/${enc(x.id)}/${action}`,{method:'POST',body:{}})));
  return <View style={s.card}>
    <View style={[s.row,{justifyContent:'space-between'}]}><Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink,flex:1}}>{x.title||`${x.trade||'Recurring'} visit`}</Text><StatusChip status={x.status}/></View>
    <MetaRow icon="repeat-outline" text={[x.cadence,x.time_local].filter(Boolean).join(' · ')}/>
    <MetaRow icon="cash-outline" strong text={`${money(x.budget)} / visit + ₦500 fee`}/>
    <Text style={s.sub}>{[x.trade,x.cadence,x.status,`from ${x.start_date||''}`,x.end_date?`to ${x.end_date}`:'open-ended',x.time_local,`${money(x.budget)} / visit + ₦500 fee`].filter(Boolean).join(' • ')}</Text>
    <Text style={s.sub}>{FEES}</Text>
    {x.description?<Text style={s.sub}>{x.description}</Text>:null}
    <Text style={s.sub}>{[x.location,x.property_name,x.duration_minutes?`${x.duration_minutes} min visits`:'',`${x.generated_count??0} visits created`,x.max_occurrences?`max ${x.max_occurrences}`:''].filter(Boolean).join(' • ')}</Text>
    {x.next_occurrence_date?<Text style={s.sub}>{`Next visit ${x.next_occurrence_date}`}</Text>:null}
    {(x.skipped_dates||[]).length?<Text style={s.sub}>{`Skipped: ${x.skipped_dates.join(', ')}`}</Text>:null}
    {x.status==='pending_artisan'?<>
      <Text style={s.sub}>{t('Waiting for the artisan to accept. Only the plan artisan can accept or decline.')}</Text>
      <Btns>
        <Btn title="Accept plan" disabled={!!busy} onPress={()=>act('accept',t('Accept plan?'),t('Visits are created automatically; the client pays per visit through escrow, never auto-charged.'))}/>
        <Btn ghost title="Decline" disabled={!!busy} onPress={()=>act('decline',t('Decline plan?'),t('The client is told the plan was declined.'))}/>
      </Btns>
    </>:null}
    {x.status==='active'?<Btns>
      <Btn ghost title="Pause" disabled={!!busy} onPress={()=>act('pause',t('Pause plan?'),t('No new visits are created while paused. Only the client can pause.'))}/>
      <Btn ghost title="Skip next" disabled={!!busy} onPress={()=>act('skip-next',t('Skip next visit?'),t('The next scheduled visit is skipped; the plan continues after it.'))}/>
    </Btns>:null}
    {x.status==='paused'?<Btns>
      <Btn title="Resume" disabled={!!busy} onPress={()=>act('resume',t('Resume plan?'),t('Visits resume from the next future date; missed visits are not backfilled.'))}/>
      <Btn ghost title="Skip next" disabled={!!busy} onPress={()=>act('skip-next',t('Skip next visit?'),t('The next scheduled visit is skipped; the plan continues after it.'))}/>
    </Btns>:null}
    {!['cancelled','declined','completed'].includes(x.status)
      ?<Btns><Btn ghost title="Cancel plan" disabled={!!busy} onPress={()=>act('cancel',t('Cancel plan?'),t('Unpaid upcoming visits are cancelled; paid visits are unaffected. Either party can cancel.'))}/></Btns>
      :null}
  </View>;
}

export default function Recurring(){
  const st=useApi('/api/recurring-plans');
  const [busy,setBusy]=useState('');
  const run:Run=async(key,fn)=>{ if(busy)return; setBusy(key);
    try{ const r=await fn(); Alert.alert(t('Done'),r?.message||t('Saved.')); await st.reload(); }
    catch(e:any){ Alert.alert(t('Not allowed'),e?.message||t('Request failed. Nothing was changed.')); }
    setBusy(''); };
  const [artisanId,setArtisanId]=useState(''); const [trade,setTrade]=useState(TRADES[0]);
  const [title,setTitle]=useState(''); const [desc,setDesc]=useState('');
  const [cadence,setCadence]=useState('weekly'); const [startDate,setStartDate]=useState('');
  const [timeLocal,setTimeLocal]=useState('09:00'); const [budget,setBudget]=useState('');
  const [endDate,setEndDate]=useState(''); const [maxOcc,setMaxOcc]=useState(''); const [location,setLocation]=useState('');
  const [duration,setDuration]=useState(''); const [orgId,setOrgId]=useState(''); const [propertyId,setPropertyId]=useState('');
  const plans=st.data?.data?.plans||[];
  const create=()=>{
    if(!artisanId.trim()) return Alert.alert(t('Artisan ID required'),t('Enter the verified artisan\'s ID. You cannot create a plan with yourself.'));
    if(!desc.trim()) return Alert.alert(t('Description required'),t('Describe what each visit covers.'));
    if(!/^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())) return Alert.alert(t('Invalid start date'),t('Use YYYY-MM-DD, not in the past (Africa/Lagos).'));
    if(!/^\d{2}:\d{2}$/.test(timeLocal.trim())) return Alert.alert(t('Invalid time'),t('Use HH:MM, 24-hour, Africa/Lagos.'));
    if(endDate.trim()&&!/^\d{4}-\d{2}-\d{2}$/.test(endDate.trim())) return Alert.alert(t('Invalid end date'),t('Use YYYY-MM-DD, or leave it blank.'));
    const b=Number(budget);
    if(!Number.isFinite(b)||b<=0) return Alert.alert(t('Invalid budget'),t('Enter the per-visit budget in naira.'));
    const max=maxOcc.trim()?Number(maxOcc):undefined;
    if(max!==undefined&&(!Number.isInteger(max)||max<1||max>260)) return Alert.alert(t('Invalid visits'),t('Max visits must be a whole number between 1 and 260.'));
    const dur=duration.trim()?Number(duration):undefined;
    if(dur!==undefined&&(!Number.isInteger(dur)||dur<30||dur>720)) return Alert.alert(t('Invalid duration'),t('Visit duration must be whole minutes (30–720), or blank for 120.'));
    if(Boolean(propertyId.trim())!==Boolean(orgId.trim())) return Alert.alert(t('Organisation + property'),t('Booking for a property needs both the organisation ID and the property ID, or neither.'));
    confirm(t('Propose recurring plan?'),
      `${cadence} ${trade} visits from ${startDate.trim()} at ${timeLocal.trim()}, ${money(b)} per visit + ₦500 platform fee. The artisan must accept first; you pay per visit through escrow, never auto-charged.`,
      ()=>run('create',async()=>{
        const r=await api('/api/recurring-plans',{method:'POST',body:{
          artisan_id:artisanId.trim(),trade,title:title.trim()||undefined,description:desc.trim(),
          cadence,start_date:startDate.trim(),time_local:timeLocal.trim(),budget:b,
          ...(endDate.trim()?{end_date:endDate.trim()}:{}),
          ...(max!==undefined?{max_occurrences:max}:{}),
          ...(dur!==undefined?{duration_minutes:dur}:{}),
          ...(orgId.trim()?{org_id:orgId.trim()}:{}),
          ...(propertyId.trim()?{property_id:propertyId.trim()}:{}),
          ...(location.trim()&&!orgId.trim()?{location:location.trim()}:{}),
        }});
        if(r.data?.approval_required) return {message:r.message||t('This plan needs organisation owner/admin approval first. No plan has been created yet.')};
        setArtisanId(''); setTitle(''); setDesc(''); setBudget(''); setLocation('');
        return {message:t('Plan proposed. The artisan must accept it before visits are created.')};
      }));
  };
  return <Page state={st}><Stack.Screen options={{title:t('Recurring Plans')}}/>
    <View style={s.card}>
      <Text style={s.h2}>{t('New recurring plan')}</Text>
      <Text style={s.sub}>{t('Propose weekly, biweekly or monthly visits with a verified artisan. They accept or decline; each visit is paid per visit through escrow.')}</Text>
      <Text style={s.sub}>{FEES}</Text>
      <Field label="Artisan ID" value={artisanId} onChangeText={setArtisanId} placeholder="Verified artisan's ID" autoCapitalize="none"/>
      <Text style={s.label}>{t('Trade')}</Text>
      <Chips options={TRADES} value={trade} onChange={setTrade}/>
      <Field label="Title (optional)" value={title} onChangeText={setTitle} placeholder={`${trade} recurring visit`}/>
      <Field label="Description" value={desc} onChangeText={setDesc} placeholder="What each visit covers" multiline/>
      <Text style={s.label}>{t('Frequency')}</Text>
      <Chips options={['weekly','biweekly','monthly']} value={cadence} onChange={setCadence}/>
      <Field label="Start date (YYYY-MM-DD)" value={startDate} onChangeText={setStartDate} placeholder="2027-01-05" autoCapitalize="none"/>
      <NativeDateButton value={startDate} onChange={setStartDate}/>
      <Field label="Time (HH:MM, Africa/Lagos)" value={timeLocal} onChangeText={setTimeLocal} placeholder="09:00" autoCapitalize="none"/>
      <NativeTimeButton value={timeLocal} onChange={setTimeLocal}/>
      <Field label="Budget per visit ₦" value={budget} onChangeText={setBudget} keyboardType="numeric" placeholder="15000"/>
      <Field label="End date (optional, YYYY-MM-DD)" value={endDate} onChangeText={setEndDate} placeholder="Leave blank for open-ended" autoCapitalize="none"/>
      <Field label="Max visits (optional)" value={maxOcc} onChangeText={setMaxOcc} keyboardType="numeric" placeholder="e.g. 12"/>
      <Field label="Location (optional)" value={location} onChangeText={setLocation} placeholder="Where visits happen"/>
      <Field label="Visit duration minutes (optional, 30–720)" value={duration} onChangeText={setDuration} keyboardType="numeric" placeholder="120"/>
      <Field label="Organisation ID (optional, with property)" value={orgId} onChangeText={setOrgId} placeholder="Book for an organisation property" autoCapitalize="none"/>
      <Field label="Property ID (optional, with organisation)" value={propertyId} onChangeText={setPropertyId} placeholder="Property ID" autoCapitalize="none"/>
      <Text style={s.sub}>{t('Organisation plans are checked against your spend limits; over-limit plans need owner/admin approval before creation.')}</Text>
      <Btn title="Propose plan" disabled={!!busy} onPress={create}/>
    </View>
    <Text style={s.h2}>{t('My plans')}</Text>
    <Async state={st}>
      {plans.length?plans.map((x:any)=><PlanCard key={x.id} x={x} run={run} busy={busy}/>)
        :<Empty title="No recurring plans" sub="Plans you proposed as a client, or were proposed to you as an artisan, appear here."/>}
    </Async>
  </Page>;
}
