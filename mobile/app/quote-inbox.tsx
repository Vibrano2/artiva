import React,{useState} from 'react';
import {View,Text,Alert,Pressable} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C,asList,naira,pick} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,useApi,StatusChip,MetaRow,ConfirmSheet} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {quoteBounds,validateQuote,parseLineItemsText,lineItemsProblem,lineItemsTotalKobo} from '../src/lib/rules';
import {LineItemsList} from '../src/components/batch8';
import {useAuth} from '../src/lib/auth';
import {t} from '../src/lib/i18n';

// Sealed quotes: an artisan only ever sees their own quote. The backend
// enforces invite-only, verified-only, price bounds and no contact info.
function QuoteCard({inv,reload}:{inv:any;reload:()=>void}){
  const job=inv.job||{};
  const mine=inv.my_quote&&inv.my_quote.status==='active'?inv.my_quote:null;
  const [open,setOpen]=useState(false);
  const [price,setPrice]=useState(mine?.price?String(mine.price):'');
  const [message,setMessage]=useState(mine?.message||'');
  const [duration,setDuration]=useState(mine?.estimated_duration_minutes?String(mine.estimated_duration_minutes):'');
  const [earliest,setEarliest]=useState(mine?.earliest_availability?String(mine.earliest_availability).slice(0,16):'');
  const [lineItems,setLineItems]=useState((mine?.line_items||[]).map((i:any)=>`${i.label} | ${i.quantity} | ${i.unit_price}`).join('\n'));
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState(''); const [confirmWithdraw,setConfirmWithdraw]=useState(false);
  const bounds=quoteBounds(job.budget);
  const roundOpen=inv.quote_status==='open'&&inv.status!=='expired'&&inv.status!=='closed';
  const loc=job.location&&typeof job.location==='object'?[job.location.area,job.location.city].filter(Boolean).join(', '):String(job.location||'');

  const submit=async()=>{
    const problem=validateQuote({price,message,durationMinutes:duration,earliestAvailability:earliest},job.budget)
      || lineItemsProblem(lineItems,price);
    if(problem){ setErr(t(problem)); return; }
    setBusy(true); setErr('');
    const body:any={price:Number(price),message:message.trim()};
    const parsedItems=parseLineItemsText(lineItems);
    if(parsedItems.items.length) body.line_items=parsedItems.items;
    if(duration) body.estimated_duration_minutes=Number(duration);
    if(earliest) body.earliest_availability=new Date(earliest).toISOString();
    try{
      await api(`/api/jobs/${enc(job.id||inv.job_id)}/quotes${mine?'/mine':''}`,{method:mine?'PATCH':'POST',body});
      Alert.alert(t('Quote sent'),t('Your quote is sealed. Only the client can compare quotes.'));
      setOpen(false); reload();
    }catch(e:any){ setErr(e.message||t('Could not send quote')); }
    setBusy(false);
  };
  const withdraw=async()=>{
    setBusy(true); setErr('');
    try{
      await api(`/api/jobs/${enc(job.id||inv.job_id)}/quotes/mine`,{method:'DELETE'});
      Alert.alert(t('Quote withdrawn'),t('You can send a new quote while the round is open.'));
      setOpen(false); reload();
    }catch(e:any){ setErr(e.message||t('Could not withdraw quote')); }
    setBusy(false);
  };

  return <View style={s.card}>
    <View style={[s.row,{justifyContent:'space-between'}]}>
      <Text style={[s.h2,{flex:1}]}>{String(pick(job,['title','trade'],t('Job')))}</Text>
    </View>
    <MetaRow icon="construct-outline" text={String(job.trade||'')}/>
    <MetaRow icon="location-outline" text={loc}/>
    <StatusChip status={inv.quote_status||inv.status}/>
    {job.description?<Text style={s.sub}>{String(job.description)}</Text>:null}
    <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Target budget')}: ₦{Number(job.budget||0).toLocaleString('en-NG')}</Text>
    {inv.quote_deadline?<Text style={s.sub}>{t('Quotes close')}: {new Date(inv.quote_deadline).toLocaleString()}</Text>:null}
    <View style={s.badge}><Text style={{color:C.amber,fontFamily:'PlusJakartaSans-Bold',fontWeight:'700'}}>{t(String(mine?'quoted':inv.status||'invited'))}</Text></View>
    {mine?<Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.tealDark}}>{t('Your quote')}: {naira(mine.price_kobo??Number(mine.price||0)*100)}</Text>:null}
    {mine?<LineItemsList items={mine.line_items}/>:null}
    {(mine?.revision_requests||[]).map((r:any,i:number)=><Text key={i} style={[s.sub,{borderLeftWidth:3,borderLeftColor:C.gold,paddingLeft:8}]}>{t('Client asked for a revision')}: {String(r.note)}</Text>)}
    {Number(mine?.revision_count)>1?<Text style={s.sub}>{t('Your earlier prices stay on record:')} {(mine.revisions||[]).map((r:any)=>naira(r.price_kobo)).join(' → ')}</Text>:null}
    {!roundOpen?<Text style={s.sub}>{t('This quote round is closed.')}</Text>:<>
      <Btn ghost={!open} title={open?'Hide quote form':mine?'Edit my quote':'Submit quote'} onPress={()=>setOpen(!open)}/>
      {open?<View style={{gap:12}}>
        {bounds?<Text style={s.sub}>{t('Quote between')} ₦{bounds.min.toLocaleString('en-NG')} {t('and')} ₦{bounds.max.toLocaleString('en-NG')}. {t('Keep phone numbers and links out of your message.')}</Text>:null}
        <Field label="Your price (₦)" value={price} onChangeText={setPrice} keyboardType="numeric" placeholder="5000"/>
        <Field label="Message" value={message} onChangeText={setMessage} multiline placeholder="How you will do the work, tools included"/>
        <Field label="Price breakdown (optional, one per line: name | quantity | unit price ₦)" value={lineItems} onChangeText={setLineItems} multiline placeholder={"Labour | 1 | 7000\nPipe | 2 | 1500"}/>
        {lineItems.trim()?<Text style={s.sub}>{t('Line items total')}: {naira(lineItemsTotalKobo(parseLineItemsText(lineItems).items))}. {t('It must match your quote price exactly.')}</Text>:null}
        <Field label="Estimated duration (minutes, optional)" value={duration} onChangeText={setDuration} keyboardType="numeric" placeholder="120"/>
        <Field label="Earliest availability (optional, YYYY-MM-DDTHH:MM)" value={earliest} onChangeText={setEarliest} placeholder="2027-01-05T09:00" autoCapitalize="none"/>
        {err?<Text style={{color:C.danger}}>{err}</Text>:null}
        <Btn disabled={busy} title={busy?'Sending...':mine?'Update quote':'Send sealed quote'} onPress={submit}/>
        {mine?<><Btn ghost disabled={busy} title="Withdraw quote" onPress={()=>setConfirmWithdraw(true)}/><ConfirmSheet visible={confirmWithdraw} title="Withdraw your quote?" body="You can send a new quote while the round is still open." confirmLabel="Withdraw quote" destructive onCancel={()=>setConfirmWithdraw(false)} onConfirm={()=>{setConfirmWithdraw(false);withdraw();}}/></>:null}
      </View>:null}
    </>}
  </View>;
}

export default function QuoteInbox(){
  const router=useRouter(); const {user}=useAuth();
  const st=useApi(user?'/api/quotes/inbox':null);
  const list=asList(st.data?.data?.invitations||st.data?.data||st.data);
  if(!user) return <Page><Stack.Screen options={{title:t('Quote Inbox')}}/>
    <Empty icon="document-text-outline" title="Sign in to see quote requests"/>
    <Btn title="Log in" onPress={()=>router.push('/auth')}/></Page>;
  return <Page state={st}><Stack.Screen options={{title:t('Quote Inbox')}}/>
    <View style={[s.row,{gap:8}]}><Ionicons name="lock-closed-outline" size={20} color={C.teal}/>
      <Text style={[s.sub,{flex:1}]}>{t('Quotes are sealed. You only see your own quote, never another artisan price.')}</Text></View>
    <Async state={st}>{list.length?list.map((inv:any,i:number)=><QuoteCard key={inv.id||inv.job_id||i} inv={inv} reload={st.reload}/>)
      :<Empty icon="document-text-outline" title="No quote requests yet" sub="When a client invites you to quote, the job appears here."/>}</Async>
  </Page>;
}
