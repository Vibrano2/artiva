import React,{useState} from 'react';
import {View,Text,Alert,Share,Linking,Pressable} from 'react-native';
import {Stack,useRouter,useLocalSearchParams} from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {s,Page,Async,Empty,Btn,Field,Chips,MenuRow,HeroPanel,SectionHead,TrustStrip,FeeNote,useApi,ItemCard,DemoBadge} from './ui';
import {api,apiUpload,enc} from '../lib/api';
import {asList,naira,C} from '../lib/theme';
import {t} from '../lib/i18n';
import {useAuth} from '../lib/auth';

const unwrap=(d:any)=>d?.data??d??{};
const listOf=(d:any)=>asList(unwrap(d));
function Head({title,sub}:any){return <><Stack.Screen options={{title:t(title)}}/><HeroPanel title={title} sub={sub}/></>;}
function Rows({items}:any){const router=useRouter();return <>{items.map((x:any,i:number)=>
  <MenuRow key={i} icon={x[0]} title={x[1]} sub={x[2]} onPress={()=>router.push(x[3] as any)}/>)}</>;}
async function pickImage(){const p=await ImagePicker.requestMediaLibraryPermissionsAsync();
  if(!p.granted)throw new Error(t('Photo permission was not granted.'));
  const r=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:.8});
  if(r.canceled||!r.assets?.[0])return null;const a=r.assets[0];
  return {uri:a.uri,name:a.fileName||'photo.jpg',type:a.mimeType||'image/jpeg'};}
async function pickDoc(){const r=await DocumentPicker.getDocumentAsync({type:['image/*','application/pdf'],copyToCacheDirectory:true});
  if(r.canceled||!r.assets?.[0])return null;const a=r.assets[0];
  return {uri:a.uri,name:a.name||'invoice.pdf',type:a.mimeType||'application/pdf'};}

/* All-features hub: every website feature reachable in the app. */
export function AllFeatures(){
  const {user,profile}:any=useAuth();const router=useRouter();const [q,setQ]=useState('');
  const role=profile?.role||profile?.userRole;
  const groups:[string,any[]][]=[
   ['Find and hire',[
    ['search-outline','Find artisans','Search, filters and verified artisans','/(tabs)/search'],
    ['compass-outline','Explore','Categories, nearby and map discovery','/explore'],
    ['pricetags-outline','Fixed-price services','Catalogue with upfront prices','/catalogue'],
    ['map-outline','Map discovery','Artisans with real shared locations','/map-discovery'],
    ['heart-outline','Favorites','Saved artisans','/favorites'],
    ['sparkles-outline','AI job helper','Describe the problem, review the draft','/job-helper'],
    ['chatbubbles-outline','Artiva AI assistant','Drafts you review before anything is sent','/ai-assistant']]],
   ['Your jobs',[
    ['briefcase-outline','Bookings','Active, upcoming and past jobs','/(tabs)/bookings'],
    ['add-circle-outline','Post a job','Match or sealed quotes','/(tabs)/post'],
    ['people-outline','Matched artisans','Ranked matches for a job','/matches'],
    ['chatbubbles-outline','Messages','Chats for your matched jobs','/(tabs)/messages'],
    ['chatbubble-outline','Enquiries','Questions before booking','/enquiry'],
    ['repeat-outline','Recurring plans','Regular jobs on a schedule','/recurring'],
    ['receipt-outline','Payment history','Payments and receipts','/payment-history'],
    ['cube-outline','Materials','Orders, approval and delivery','/materials'],
    ['shield-outline','Guarantee claims','Eligibility, claims and evidence','/guarantee-claims'],
    ['alert-circle-outline','Disputes','Open and track a dispute','/dispute']]],
   ['Money',[
    ['wallet-outline','Wallet','Balance, add money, withdraw, bank','/wallet'],
    ['document-text-outline','Wallet statement','Transactions and withdrawals','/wallet-statement'],
    ['gift-outline','Referrals','Invite and earn credit','/referrals'],
    ['trophy-outline','Loyalty and rewards','Points from real completed jobs','/loyalty']]],
   ['Artisan tools',[
    ['speedometer-outline','Artisan dashboard','Jobs, earnings and availability','/dashboard'],
    ['briefcase-outline','Artisan jobs','Quote invitations and active jobs','/jobs'],
    ['construct-outline','Job execution','Accept, start, arrive and submit work','/artisan-execution'],
    ['pricetags-outline','Quote inbox','Submit sealed quotes','/quote-inbox'],
    ['construct-outline','My services','Catalogue opt-in and own services','/my-services'],
    ['calendar-outline','Calendar','Schedule, hours and blocked time','/calendar'],
    ['cash-outline','Earnings and payouts','Held, released and payout history','/earnings'],
    ['document-text-outline','Supplier proforma','Materials invoice for a job','/proforma'],
    ['ribbon-outline','Artiva Pro','Lower commission and analytics','/pro'],
    ['school-outline','Academy','Lessons, quizzes and certificate','/academy'],
    ['person-circle-outline','My public profile','Share link, bio and portfolio','/public-profile'],
    ['shield-checkmark-outline','Verification status','ID review and approval state','/artisan-verification'],
    ['star-outline','My reviews','Ratings from completed jobs','/artisan-reviews'],
    ['megaphone-outline','Featured listing','Eligibility and promotion','/featured'],
    ['ribbon-outline','Subscriptions','Plans and billing','/subscriptions']]],
   ['Business',[
    ['business-outline','Organizations','Properties, team, approvals, statement','/organizations'],
    ['people-outline','Team','Team calendar and assignments','/team'],
    ['mail-outline','Accept an invite','Join an organisation with an invite link','/org-invite']]],
   ['Help and safety',[
    ['help-circle-outline','Help centre','Answers about payments and jobs','/help'],
    ['help-buoy-outline','Support','Tickets and replies','/support'],
    ['shield-outline','Safety centre','Emergency contacts, reports, SOS','/safety'],
    ['shield-checkmark-outline','Guarantee','What the guarantee levy covers','/guarantee'],
    ['notifications-outline','Notifications','Job and payment updates','/notifications'],
    ['ban-outline','Blocked users','Manage blocked accounts','/blocked'],
    ['link-outline','Shared job status','Open a shared status link','/shared-status']]],
   ['About Artiva',[
    ['list-outline','How it works','For clients and artisans','/how-it-works'],
    ['construct-outline','Become an artisan','Fees, requirements and sign up','/become-artisan'],
    ['information-circle-outline','About Artiva','Who we are','/about'],
    ['document-text-outline','Terms, privacy and about','Legal and account deletion','/legal'],
    ['settings-outline','Settings','Profile, addresses, language, alerts','/settings'],
    ['mail-outline','Email preferences','Unsubscribe from marketing email','/unsubscribe']]],
  ];
  const needle=q.trim().toLowerCase();
  return <Page><Head title="All features" sub="Everything on the Artiva website, in the app."/>
    <Field label="Search features" value={q} onChangeText={setQ} placeholder="For example wallet, academy, materials"/>
    {!user?<Btn variant="yellow" title="Log in / Sign up" onPress={()=>router.push('/auth' as any)}/>:null}
    {groups.map(([g,items])=>{const shown=items.filter(x=>!needle||(x[1]+' '+x[2]).toLowerCase().includes(needle));
      return shown.length?<View key={g} style={{gap:10}}><SectionHead title={g}/><Rows items={shown}/></View>:null;})}
    {role==='artisan'?<Text style={s.sub}>{t('You are signed in as an artisan. Client booking tools stay available above.')}</Text>:null}
  </Page>;
}

const CLIENT_STEPS=['Post your job with photos, budget and schedule.','Compare sealed quotes or ranked matched artisans.','Choose an artisan and pay through Artiva. Your payment is held safely.','Chat in the app and track arrival with your arrival code.','Confirm completion and release payment. Rate the artisan.','If something goes wrong, open a dispute before release.'];
const ARTISAN_STEPS=['Register with your phone, trade, ID and work photos.','Get approved, then receive quote invitations and catalogue bookings.','Send sealed quotes with your price and duration.','Start the trip, confirm arrival, and do the work.','Ask for materials through Artiva so the client approves first.','Get paid after the client confirms completion.'];
export function HowItWorks(){const [who,setWho]=useState('Clients');const router=useRouter();
  const steps=who==='Clients'?CLIENT_STEPS:ARTISAN_STEPS;
  return <Page><Head title="How it works" sub="Post, compare, pay safely, confirm."/>
    <Chips options={['Clients','Artisans']} value={who} onChange={setWho}/>
    {steps.map((x,i)=><View key={i} style={[s.card,s.row,{alignItems:'flex-start'}]}>
      <View style={{width:34,height:34,borderRadius:17,backgroundColor:i%2?C.yellow:C.teal,alignItems:'center',justifyContent:'center'}}>
        <Text style={{fontWeight:'900',color:i%2?C.ink:'#fff'}}>{i+1}</Text></View>
      <Text style={[s.sub,{flex:1,color:C.ink}]}>{t(x)}</Text></View>)}
    <FeeNote/><TrustStrip/>
    <Btn variant="yellow" title={who==='Clients'?'Post a job':'Become an artisan'}
      onPress={()=>router.push((who==='Clients'?'/post':'/become-artisan') as any)}/>
    <Rows items={[['shield-checkmark-outline','Guarantee','What the guarantee levy covers','/guarantee'],
      ['help-circle-outline','Help centre','Answers about payments and jobs','/help']]}/>
  </Page>;}

export function About(){const router=useRouter();
  return <Page><Head title="About Artiva" sub="Verified local artisans in Nigeria, starting from Life Camp, Abuja."/>
    {[['shield-checkmark-outline','Identity reviewed','Artisans submit ID and work photos. The Verified badge only shows after review.'],
      ['lock-closed-outline','Protected payment','Job payment is held by Artiva and released after completion, or after a dispute decision.'],
      ['location-outline','Local expertise','Matching uses your city and area. Exact location is only shared when you turn it on for a job.'],
      ['receipt-outline','Fees upfront','Every fee is shown before you pay. No hidden charges.']].map((x,i)=>
      <MenuRow key={i} icon={x[0]} title={x[1]} sub={x[2]} onPress={()=>router.push('/how-it-works' as any)}/>)}
    <FeeNote/>
    <Rows items={[['list-outline','How it works','For clients and artisans','/how-it-works'],
      ['construct-outline','Become an artisan','Fees, requirements and sign up','/become-artisan'],
      ['document-text-outline','Terms, privacy and about','Legal and account deletion','/legal'],
      ['help-buoy-outline','Support','Tickets and replies','/support']]}/>
  </Page>;}

export function BecomeArtisan(){const router=useRouter();
  return <Page><Head title="Become an artisan" sub="Get local jobs with protected payment."/>
    {[['briefcase-outline','Real job invitations','Quote on jobs near you and take fixed-price catalogue bookings.'],
      ['lock-closed-outline','Protected payment','The client pays Artiva first. Your earnings release after completion.'],
      ['star-outline','Build your record','Real reviews and completed jobs grow your profile.'],
      ['school-outline','Academy','Free lessons and quizzes for artisans.']].map((x,i)=>
      <View key={i} style={s.card}><Text style={s.h3}>{t(x[1])}</Text><Text style={s.sub}>{t(x[2])}</Text></View>)}
    <SectionHead title="What you need"/>
    <Text style={s.sub}>{t('A Nigerian phone number, your trade, a photo ID, work photos and a bank account in your name for payouts.')}</Text>
    <SectionHead title="Fees, with an example"/>
    <View style={s.card}>
      <Text style={s.sub}>{t('On a ₦20,000 job, commission at 10% is ₦2,000, so you earn ₦18,000 before materials.')}</Text>
      <Text style={s.sub}>{t('With Artiva Pro at ₦4,900 per 30 days, commission is 7%, so you earn ₦18,600 on the same job.')}</Text>
      <Text style={s.sub}>{t('Clients pay the budget plus a flat ₦500 platform fee and a 1% guarantee levy capped at ₦50,000.')}</Text>
    </View>
    <Btn variant="yellow" title="Register as an artisan" onPress={()=>router.push('/artisan-register' as any)}/>
    <Btn ghost title="How it works" onPress={()=>router.push('/how-it-works' as any)}/>
  </Page>;}

export function Matches(){const p=useLocalSearchParams<any>();const router=useRouter();
  const [jobId,setJobId]=useState(String(p.jobId||p.id||''));const [applied,setApplied]=useState(String(p.jobId||p.id||''));
  const [busy,setBusy]=useState('');
  const st=useApi(applied?`/api/jobs/${enc(applied)}/matches`:null,[applied]);
  const rows=listOf(st.data);
  const run=async(key:string,fn:()=>Promise<any>,done?:string)=>{setBusy(key);
    try{await fn();if(done)Alert.alert(t('Done'),t(done));st.reload();}
    catch(e:any){Alert.alert(t('Could not complete'),e.message);}setBusy('');};
  return <Page state={applied?st:undefined}><Head title="Matched artisans" sub="Ranked matches for your job. Choose one to continue to payment."/>
    <Field label="Job ID" value={jobId} onChangeText={setJobId} placeholder="Paste the job ID from Bookings"/>
    <Btn title="Load matches" disabled={!jobId.trim()} onPress={()=>setApplied(jobId.trim())}/>
    {applied?<Btn ghost title="Refresh matches" disabled={!!busy}
      onPress={()=>run('match',()=>api(`/api/jobs/${enc(applied)}/match`,{method:'POST',body:{}}))}/>:null}
    {!applied?<Empty icon="people-outline" title="Open a job first" sub="From Bookings, open your job, then view matched artisans."
      actionLabel="Go to bookings" onAction={()=>router.push('/bookings' as any)}/>
    :<Async state={st}>{rows.length?rows.map((a:any,i:number)=>{const id=a.uid||a.id||a.artisan_id;
      return <View key={id||i} style={{gap:8}}><ItemCard item={a} onPress={()=>id&&router.push({pathname:'/artisan',params:{id}} as any)}/>
        <DemoBadge item={a}/>
        <Btn variant="yellow" title="Choose this artisan" disabled={!!busy||!id}
          onPress={()=>run('sel'+id,async()=>{await api(`/api/jobs/${enc(applied)}/select-artisan`,{method:'POST',body:{artisan_id:id}});
            router.push({pathname:'/payment',params:{jobId:applied}} as any);})}/>
      </View>;})
      :<Empty icon="people-outline" title="No matched artisans yet" sub="Matches appear when approved artisans are available for this trade and area."/>}</Async>}
  </Page>;}

export function GuaranteeClaims(){const p=useLocalSearchParams<any>();const router=useRouter();
  const st=useApi('/api/guarantee/claims');const claims=listOf(st.data);
  const [jobId,setJobId]=useState(String(p.jobId||''));const [cat,setCat]=useState('damage');
  const [amount,setAmount]=useState('');const [desc,setDesc]=useState('');const [busy,setBusy]=useState('');
  const [elig,setElig]=useState<any>(null);const [reply,setReply]=useState<Record<string,string>>({});
  const run=async(key:string,fn:()=>Promise<any>,done?:string)=>{setBusy(key);
    try{const r=await fn();if(done)Alert.alert(t('Done'),t(done));st.reload();return r;}
    catch(e:any){Alert.alert(t('Could not complete'),e.message);}setBusy('');};
  return <Page state={st}><Head title="Guarantee claims" sub="Check eligibility, open a claim, add evidence and track the decision."/>
    <SectionHead title="New claim"/>
    <Field label="Job ID" value={jobId} onChangeText={setJobId} placeholder="Job ID from Bookings or Payment history"/>
    <Btn ghost title="Check eligibility" disabled={!jobId.trim()||!!busy} onPress={async()=>{
      const r=await run('elig',()=>api(`/api/guarantee/eligibility/${enc(jobId.trim())}`));if(r)setElig(unwrap(r));}}/>
    {elig?<View style={s.card}><Text style={s.h3}>{elig.eligible?t('This job can claim'):t('This job cannot claim yet')}</Text>
      <Text style={s.sub}>{String(elig.reason||elig.message||'')}</Text>
      {elig.cap_kobo!=null?<Text style={s.sub}>{t('Job cap')}: {naira(elig.cap_kobo)}</Text>:null}</View>:null}
    <Chips options={['damage','incomplete','theft','other']} value={cat} onChange={setCat}/>
    <Field label="Claim amount (NGN)" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="For example 15000"/>
    <Field label="What happened" value={desc} onChangeText={setDesc} multiline placeholder="Describe the loss clearly"/>
    <Btn variant="yellow" title="Open claim" disabled={!!busy||!jobId.trim()||!(Number(amount)>0)||desc.trim().length<10}
      onPress={()=>run('create',()=>api('/api/guarantee/claims',{method:'POST',body:{job_id:jobId.trim(),category:cat,
        claimed_amount_kobo:Math.round(Number(amount)*100),description:desc.trim()}}),'Guarantee claim opened.')}/>
    <SectionHead title="My claims"/>
    <Async state={st}>{claims.length?claims.map((c:any)=><View key={c.id} style={[s.card,{gap:8}]}>
      <Text style={s.h3}>{String(c.category||'Claim').replace('_',' ')} · {String(c.status||'')}</Text>
      <Text style={s.sub}>{String(c.description||'')}</Text>
      {c.claimed_amount_kobo!=null?<Text style={s.sub}>{t('Claimed')}: {naira(c.claimed_amount_kobo)}</Text>:null}
      {c.decision?.reason?<Text style={s.sub}>{String(c.decision.reason)}</Text>:null}
      <Field label="Reply" value={reply[c.id]||''} onChangeText={(v:string)=>setReply({...reply,[c.id]:v})} multiline placeholder="Add information for the review"/>
      <Btn ghost title="Send reply" disabled={!!busy||!(reply[c.id]||'').trim()}
        onPress={()=>run('r'+c.id,()=>api(`/api/guarantee/claims/${enc(c.id)}/respond`,{method:'POST',body:{message:reply[c.id].trim()}}),'Reply sent.')}/>
      <Btn ghost title="Add photo evidence" disabled={!!busy} onPress={async()=>{try{const f=await pickImage();if(!f)return;
        await run('e'+c.id,()=>apiUpload(`/api/guarantee/evidence/${enc(c.job_id||jobId.trim())}`,f),'Evidence added.');}
        catch(e:any){Alert.alert(t('Could not complete'),e.message);}}}/>
      {['open','under_review'].includes(String(c.status))?<Btn ghost title="Withdraw claim" disabled={!!busy}
        onPress={()=>run('w'+c.id,()=>api(`/api/guarantee/claims/${enc(c.id)}/withdraw`,{method:'POST',body:{}}),'Claim withdrawn.')}/>:null}
    </View>):<Empty icon="shield-outline" title="No guarantee claims" sub="Claims you open or must answer appear here."/>}</Async>
    <Btn ghost title="How the guarantee works" onPress={()=>router.push('/guarantee' as any)}/>
  </Page>;}

export function Proforma(){const p=useLocalSearchParams<any>();
  const [jobId,setJobId]=useState(String(p.jobId||''));const [applied,setApplied]=useState(String(p.jobId||''));
  const [supplier,setSupplier]=useState('');const [amount,setAmount]=useState('');const [busy,setBusy]=useState(false);
  const st=useApi(applied?`/api/proforma/job/${enc(applied)}`:null,[applied]);const rows=listOf(st.data);
  const submit=async()=>{setBusy(true);try{const f=await pickDoc();if(!f){setBusy(false);return;}
      const up=unwrap(await apiUpload(`/api/proforma/upload/${enc(applied)}`,f));
      const path=up.path||up.invoice_path||up.document_path||up.file_path;
      await api('/api/proforma/submit',{method:'POST',body:{job_id:applied,supplier_name:supplier.trim(),
        total_amount:Number(amount),invoice_document_path:path}});
      Alert.alert(t('Done'),t('Proforma submitted for review.'));st.reload();}
    catch(e:any){Alert.alert(t('Could not complete'),e.message);}setBusy(false);};
  return <Page state={applied?st:undefined}><Head title="Supplier proforma" sub="Send the supplier invoice for materials on an active job. Artiva reviews before any disbursement."/>
    <Field label="Job ID" value={jobId} onChangeText={setJobId} placeholder="Active job ID"/>
    <Btn title="Load proformas" disabled={!jobId.trim()} onPress={()=>setApplied(jobId.trim())}/>
    {applied?<><SectionHead title="New proforma"/>
      <Field label="Supplier name" value={supplier} onChangeText={setSupplier} placeholder="Supplier or shop name"/>
      <Field label="Amount (NGN)" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="Invoice total"/>
      <Btn variant="yellow" title="Attach invoice and submit" disabled={busy||!supplier.trim()||!(Number(amount)>0)} onPress={submit}/>
      <SectionHead title="Submitted"/>
      <Async state={st}>{rows.length?rows.map((x:any,i:number)=><ItemCard key={x.id||i} item={x}/>)
        :<Empty icon="document-text-outline" title="No proformas for this job"/>}</Async></>:null}
  </Page>;}

export function Earnings(){const [filter,setFilter]=useState('all');
  const sum=useApi('/api/artisans/me/earnings');
  const pay=useApi(`/api/artisans/me/payouts${filter!=='all'?`?status=${enc(filter)}`:''}`,[filter]);
  const e=unwrap(sum.data).earnings||unwrap(sum.data);const rows=listOf(pay.data);
  return <Page state={sum}><Head title="Earnings and payouts" sub="Held, released and paid amounts from real jobs."/>
    <Async state={sum}><View style={s.card}>
      {[['Held in escrow',e.held_in_escrow],['Total earned',e.total_earned],
        ['Earned this month',e.earned_this_month],['Jobs done',e.completed_jobs]].map((x:any,i)=>
        <View key={i} style={[s.row,{justifyContent:'space-between'}]}><Text style={s.sub}>{t(x[0])}</Text>
          <Text style={s.h3}>{x[1]==null?'-':String(x[0]).includes('Jobs')?String(x[1]):naira(x[1]?.kobo??x[1])}</Text></View>)}
    </View></Async>
    <Text style={s.sub}>{t('Payouts are currently paused while Artiva completes payout setup. Earnings stay recorded in your wallet.')}</Text>
    <Chips options={['all','pending','processing','paid','failed']} value={filter} onChange={setFilter}/>
    <Async state={pay}>{rows.length?rows.map((x:any,i:number)=><ItemCard key={x.id||i} item={x}/>)
      :<Empty icon="cash-outline" title="No payouts yet" sub="Payout and proforma disbursement records appear here."/>}</Async>
  </Page>;}

export function SharedStatus(){const p=useLocalSearchParams<any>();
  const [token,setToken]=useState(String(p.token||''));const [applied,setApplied]=useState(String(p.token||''));
  const st=useApi(applied?`/api/safety/shared/${enc(applied)}`:null,[applied]);const d=unwrap(st.data);
  return <Page state={applied?st:undefined}><Head title="Shared job status" sub="Read-only status from a share link. No account needed."/>
    <Field label="Share token" value={token} onChangeText={setToken} placeholder="Paste the token from the share link"/>
    <Btn title="View status" disabled={!token.trim()} onPress={()=>setApplied(token.trim())}/>
    {applied?<Async state={st}><View style={s.card}>
      <Text style={s.h3}>{String(d.title||d.job_title||d.trade||t('Job status'))}</Text>
      <Text style={s.sub}>{String(d.status||d.tracking_state||'')}</Text>
      {d.scheduled_at?<Text style={s.sub}>{new Date(d.scheduled_at).toLocaleString()}</Text>:null}
      {asList(d.timeline).map((x:any,i:number)=><Text key={i} style={s.sub}>{String(x.label||x.status||x.message||'')}</Text>)}
    </View></Async>:null}
  </Page>;}

export function OrgInvite(){const p=useLocalSearchParams<any>();const router=useRouter();const {user}:any=useAuth();
  const [token,setToken]=useState(String(p.token||''));const [applied,setApplied]=useState(String(p.token||''));
  const [busy,setBusy]=useState(false);
  const st=useApi(applied?`/api/organizations/invites/${enc(applied)}`:null,[applied]);const d=unwrap(st.data);
  return <Page state={applied?st:undefined}><Head title="Organisation invite" sub="Preview the invite, then accept with your Artiva account."/>
    <Field label="Invite token" value={token} onChangeText={setToken} placeholder="Paste the token from the invite link"/>
    <Btn title="Preview invite" disabled={!token.trim()} onPress={()=>setApplied(token.trim())}/>
    {applied?<Async state={st}><View style={s.card}>
      <Text style={s.h3}>{String(d.organization_name||d.org_name||d.name||t('Organisation'))}</Text>
      <Text style={s.sub}>{t('Role')}: {String(d.role||'member')}</Text>
      {d.expires_at?<Text style={s.sub}>{t('Expires')}: {new Date(d.expires_at).toLocaleDateString()}</Text>:null}
    </View>
    {user?<Btn variant="yellow" title="Accept invite" disabled={busy} onPress={async()=>{setBusy(true);
      try{await api(`/api/organizations/invites/${enc(applied)}/accept`,{method:'POST',body:{}});
        Alert.alert(t('Done'),t('You have joined the organisation.'));router.push('/organizations' as any);}
      catch(e:any){Alert.alert(t('Could not complete'),e.message);}setBusy(false);}}/>
    :<Btn variant="yellow" title="Log in to accept" onPress={()=>router.push('/auth' as any)}/>}</Async>:null}
  </Page>;}

export function Unsubscribe(){const p=useLocalSearchParams<any>();const router=useRouter();
  const [token,setToken]=useState(String(p.token||''));const [state,setState]=useState('confirm');const [msg,setMsg]=useState('');
  return <Page><Head title="Email preferences" sub="Stop marketing email. Job, payment and support messages still arrive."/>
    <Field label="Unsubscribe token" value={token} onChangeText={setToken} placeholder="From the email footer link"/>
    {msg?<View style={s.card}><Text style={s.sub}>{msg}</Text></View>:null}
    {state!=='done'?<Btn variant="yellow" title="Confirm unsubscribe" disabled={!token.trim()||state==='working'}
      onPress={async()=>{setState('working');try{const r=unwrap(await api('/api/notifications/unsubscribe',
        {method:'POST',body:{token:token.trim()},auth:false}));setMsg(String(r.message||t('You have been unsubscribed from marketing email.')));setState('done');}
        catch(e:any){setMsg(e.message);setState('error');}}}/>:null}
    <Btn ghost title="Back to Artiva" onPress={()=>router.push('/(tabs)' as any)}/>
  </Page>;}

export function ServiceLanding(){const p=useLocalSearchParams<any>();const router=useRouter();
  const [trade,setTrade]=useState(String(p.trade||'Plumbers'));const [city,setCity]=useState(String(p.city||'Abuja'));
  const [applied,setApplied]=useState({trade:String(p.trade||'Plumbers'),city:String(p.city||'Abuja')});
  const st=useApi(`/api/public/services/${enc(applied.trade)}/${enc(applied.city)}`,[applied.trade,applied.city]);
  const d=unwrap(st.data);const services=asList(d.services||d.catalogue);const artisans=asList(d.artisans);
  return <Page state={st}><Head title={`${applied.trade} in ${applied.city}`} sub="Fixed-price services and reviewed artisans near you."/>
    <Field label="Trade" value={trade} onChangeText={setTrade}/>
    <Field label="City" value={city} onChangeText={setCity}/>
    <Btn title="Search" onPress={()=>setApplied({trade:trade.trim(),city:city.trim()})}/>
    <Async state={st}>
      <SectionHead title="Fixed-price services"/>
      {services.length?services.map((x:any,i:number)=><ItemCard key={x.id||i} item={x}
        onPress={()=>router.push({pathname:'/service',params:{id:x.id||x.slug}} as any)}/>)
        :<Empty icon="pricetags-outline" title="No fixed-price services here yet"/>}
      <SectionHead title="Artisans"/>
      {artisans.length?artisans.map((x:any,i:number)=><View key={x.uid||x.id||i} style={{gap:6}}>
        <ItemCard item={x} onPress={()=>router.push({pathname:'/artisan',params:{id:x.uid||x.id}} as any)}/><DemoBadge item={x}/></View>)
        :<Empty icon="people-outline" title="No artisans here yet" sub="Post a job and Artiva will match you when artisans join."
          actionLabel="Post a job" onAction={()=>router.push('/post' as any)}/>}
    </Async>
  </Page>;}

export function AcademyCertificate(){
  const cert=useApi('/api/academy/certificate');const check=useApi('/api/academy/checklist');
  const c=unwrap(cert.data);const rows=listOf(check.data);
  return <Page state={cert}><Head title="Academy certificate" sub="Your onboarding checklist and certificate state."/>
    <Async state={cert}><View style={s.card}>
      <Text style={s.h3}>{c.earned||c.certificate||c.issued_at?t('Certificate earned'):t('Certificate not earned yet')}</Text>
      {c.issued_at?<Text style={s.sub}>{new Date(c.issued_at).toLocaleDateString()}</Text>:null}
      <Text style={s.sub}>{t('Finish the academy modules and quizzes to earn the Academy Certified badge.')}</Text>
      <Btn ghost title="Share certificate" onPress={()=>Share.share({message:t('I am Academy Certified on Artiva.')})}/>
    </View></Async>
    <SectionHead title="Onboarding checklist"/>
    <Async state={check}>{rows.length?rows.map((x:any,i:number)=><View key={i} style={[s.card,s.row]}>
      <Text style={{fontWeight:'900',color:x.done||x.completed?C.teal:C.muted}}>{x.done||x.completed?'✓':'○'}</Text>
      <Text style={[s.sub,{flex:1,color:C.ink}]}>{String(x.label||x.title||x.key||'')}</Text></View>)
      :<Empty icon="school-outline" title="Checklist unavailable"/>}</Async>
  </Page>;}

export function PublicProfile(){const router=useRouter();
  const st=useApi('/api/public/me');const d=unwrap(st.data);
  const [bio,setBio]=useState('');const [areas,setAreas]=useState('');const [busy,setBusy]=useState(false);
  const slug=d.slug||d.public_slug;const link=slug?`https://myartiva.app/artisan/${slug}`:'';
  const photos=asList(d.portfolio||d.work_photos||d.photos);
  const run=async(fn:()=>Promise<any>,done:string)=>{setBusy(true);
    try{await fn();Alert.alert(t('Done'),t(done));st.reload();}
    catch(e:any){Alert.alert(t('Could not complete'),e.message);}setBusy(false);};
  return <Page state={st}><Head title="My public profile" sub="The profile clients see and share."/>
    <Async state={st}>
      <View style={s.card}><Text style={s.h3}>{String(d.display_name||d.name||t('Artisan'))}</Text>
        <DemoBadge item={d}/>
        {link?<><Text selectable style={s.sub}>{link}</Text>
          <Btn ghost title="Share profile link" onPress={()=>Share.share({message:link})}/>
          <Btn ghost title="Open public page" onPress={()=>Linking.openURL(link)}/></>
        :<Text style={s.sub}>{t('Your share link appears after approval.')}</Text>}
      </View>
      <Field label="Bio" value={bio} onChangeText={setBio} multiline placeholder={String(d.bio||t('Tell clients about your work'))}/>
      <Field label="Service areas" value={areas} onChangeText={setAreas} placeholder="For example Life Camp, Gwarinpa"/>
      <Btn title="Save public profile" disabled={busy||(!bio.trim()&&!areas.trim())}
        onPress={()=>run(()=>api('/api/public/me',{method:'PATCH',body:{
          ...(bio.trim()?{bio:bio.trim()}:{}),
          ...(areas.trim()?{service_areas:areas.split(',').map(x=>x.trim()).filter(Boolean)}:{})}}),'Public profile saved.')}/>
      <SectionHead title="Portfolio"/>
      {photos.length?photos.map((x:any,i:number)=><View key={i} style={[s.card,s.row]}>
        <Text style={[s.sub,{flex:1}]}>{t('Work photo')} {i+1}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Delete')} disabled={busy}
          onPress={()=>run(()=>api(`/api/public/me/portfolio/${i}`,{method:'DELETE'}),'Photo deleted.')}>
          <Text style={{color:C.danger,fontWeight:'800'}}>{t('Delete')}</Text></Pressable></View>)
        :<Empty icon="images-outline" title="No work photos yet"/>}
      <Btn ghost title="Add work photo" disabled={busy} onPress={async()=>{try{const f=await pickImage();if(f)
        await run(()=>apiUpload('/api/public/me/portfolio',f),'Photo added.');}
        catch(e:any){Alert.alert(t('Could not complete'),e.message);}}}/>
      <Btn ghost title="Edit artisan profile" onPress={()=>router.push('/artisan-edit' as any)}/>
    </Async>
  </Page>;}
