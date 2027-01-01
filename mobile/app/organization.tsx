import React,{useEffect,useState} from 'react';
import {View,Text,Alert,Share,Pressable} from 'react-native';
import {Stack,useLocalSearchParams,useRouter} from 'expo-router';
import {s,Page,Empty,Btn,Field,Chips,useApi} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {C,naira} from '../src/lib/theme';
import {t} from '../src/lib/i18n';
const FEES='Job fees: client pays job value + ₦500 platform fee; artisan commission 10% of job value (7% on Artiva Pro), deducted from the artisan payout.';

type Run=(key:string,fn:()=>Promise<any>,after?:()=>void)=>void;
function fail(e:any){
  if(e?.status===403) Alert.alert(t('Not allowed'),`${e.message}\n\nYour organisation role may not permit this. Owners/admins manage team, properties, pool and approvals.`);
  else Alert.alert(t('Could not complete'),e?.message||t('Request failed. Nothing was changed.'));
}
function confirm(title:string,msg:string,fn:()=>void){
  Alert.alert(title,msg,[{text:t('Cancel'),style:'cancel'},{text:t('Confirm'),style:'destructive',onPress:fn}]);
}
function Btns({children}:any){
  return <View style={{flexDirection:'row',gap:8}}>{React.Children.map(children,(c:any)=>c?<View style={{flex:1}}>{c}</View>:null)}</View>;
}
function Section({title,st,children}:any){
  return <><Text style={s.h2}>{title}</Text>
    {st.loading?<Text style={s.sub}>{t('Loading…')}</Text>
    :st.err?<View style={s.card}><Text style={s.sub}>{st.err}</Text><Btn ghost title="Retry" onPress={st.reload}/></View>
    :children}</>;
}
function ApprovalCard({x,id,run,busy}:any){
  const [reason,setReason]=useState('');
  return <View style={s.card}>
    <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{`${x.mode||'booking'} • ${naira(x.amount_kobo)}`}</Text>
    <Text style={s.sub}>{[x.status,(x.reasons||[]).join(', '),x.decision_reason,x.expires_at?`expires ${String(x.expires_at).slice(0,10)}`:''].filter(Boolean).join(' • ')}</Text>
    <Text style={s.sub}>{FEES}</Text>
    {x.status==='pending'?<>
      <Field label="Decision reason (optional)" value={reason} onChangeText={setReason} placeholder="Why approve or reject?"/>
      <Btns>
        <Btn title="Approve" disabled={!!busy} onPress={()=>confirm(t('Approve booking?'),t('The booker can then complete the booking. No job exists until they do; you cannot approve your own request.'),()=>run('approve'+x.id,()=>api(`/api/organizations/${enc(id)}/approvals/${enc(x.id)}/approve`,{method:'POST',body:{reason:reason.trim()}})))}/>
        <Btn ghost title="Reject" disabled={!!busy} onPress={()=>confirm(t('Reject booking?'),t('No job will be created.'),()=>run('reject'+x.id,()=>api(`/api/organizations/${enc(id)}/approvals/${enc(x.id)}/reject`,{method:'POST',body:{reason:reason.trim()}})))}/>
      </Btns>
    </>:null}
  </View>;
}

function MemberCard({m,id,myRole,myUid,run,busy,onLeft}:any){
  const [role,setRole]=useState(m.role);
  const [perJob,setPerJob]=useState(m.per_job_limit_kobo!=null?String(m.per_job_limit_kobo/100):'');
  const [monthly,setMonthly]=useState(m.monthly_limit_kobo!=null?String(m.monthly_limit_kobo/100):'');
  const isSelf=m.uid===myUid; const manage=myRole==='owner'||myRole==='admin';
  const limitKobo=(v:string)=>v.trim()===''?null:Math.round(Number(v)*100);
  const save=()=>{
    const pj=limitKobo(perJob); const mo=limitKobo(monthly);
    if((pj!==null&&(!Number.isFinite(pj)||pj<0))||(mo!==null&&(!Number.isFinite(mo)||mo<0)))
      return Alert.alert(t('Invalid limit'),t('Spend limits must be zero or more in naira, or blank for no limit.'));
    const body:any={per_job_limit_kobo:pj,monthly_limit_kobo:mo};
    if(role!==m.role) body.role=role;
    confirm(t('Update team member?'),`Role ${role}; per-job limit ${pj===null?'none':naira(pj)}; monthly limit ${mo===null?'none':naira(mo)}. Bookings over a limit need owner/admin approval.`,
      ()=>run('member'+m.uid,()=>api(`/api/organizations/${enc(id)}/members/${enc(m.uid)}`,{method:'PATCH',body})));
  };
  return <View style={s.card}>
    <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{m.name||m.email||m.uid}{isSelf?' (you)':''}</Text>
    <Text style={s.sub}>{[m.role,m.email,m.phone,
      m.per_job_limit_kobo!=null?`per-job limit ${naira(m.per_job_limit_kobo)}`:t('no per-job limit'),
      m.monthly_limit_kobo!=null?`monthly limit ${naira(m.monthly_limit_kobo)}`:t('no monthly limit')].filter(Boolean).join(' • ')}</Text>
    {manage&&m.role!=='owner'?<>
      <Text style={s.label}>{t('Role (only the owner can make admins; nobody changes their own role)')}</Text>
      <Chips options={['admin','member','viewer']} value={role} onChange={setRole}/>
      <Field label="Per-job spend limit ₦ (blank = no limit)" value={perJob} onChangeText={setPerJob} keyboardType="numeric" placeholder="No limit"/>
      <Field label="Monthly spend limit ₦ (blank = no limit)" value={monthly} onChangeText={setMonthly} keyboardType="numeric" placeholder="No limit"/>
      <Btn ghost title="Save member" disabled={!!busy} onPress={save}/>
    </>:null}
    {manage&&m.role==='owner'&&isSelf?<>
      <Field label="Your per-job spend limit ₦ (blank = no limit)" value={perJob} onChangeText={setPerJob} keyboardType="numeric" placeholder="No limit"/>
      <Field label="Your monthly spend limit ₦ (blank = no limit)" value={monthly} onChangeText={setMonthly} keyboardType="numeric" placeholder="No limit"/>
      <Btn ghost title="Save my limits" disabled={!!busy} onPress={save}/>
    </>:null}
    <Btns>
      {myRole==='owner'&&!isSelf?<Btn ghost title="Transfer ownership" disabled={!!busy}
        onPress={()=>confirm(t('Transfer ownership?'),`${m.name||m.email||t('This member')} becomes owner; you become an admin. Only the owner can transfer.`,
          ()=>run('transfer'+m.uid,()=>api(`/api/organizations/${enc(id)}/transfer-ownership`,{method:'POST',body:{new_owner_uid:m.uid}})))}/>:null}
      {manage&&!isSelf&&m.role!=='owner'?<Btn ghost title="Remove member" disabled={!!busy}
        onPress={()=>confirm(t('Remove member?'),t('They lose access to this organisation immediately.'),()=>run('removemember'+m.uid,()=>api(`/api/organizations/${enc(id)}/members/${enc(m.uid)}`,{method:'DELETE'})))}/>:null}
      {isSelf&&m.role!=='owner'?<Btn ghost title="Leave organisation" disabled={!!busy}
        onPress={()=>confirm(t('Leave organisation?'),t('You lose access immediately. The owner cannot leave without transferring ownership first.'),
          ()=>run('leave',()=>api(`/api/organizations/${enc(id)}/members/${enc(m.uid)}`,{method:'DELETE'}),onLeft))}/>:null}
    </Btns>
  </View>;
}
function PropertyCard({pr,id,run,busy}:any){
  const [editing,setEditing]=useState(false);
  const [name,setName]=useState(pr.name||''); const [address,setAddress]=useState(pr.address||'');
  const [city,setCity]=useState(pr.city||''); const [area,setArea]=useState(pr.area||'');
  const [units,setUnits]=useState(pr.units_count!=null?String(pr.units_count):'');
  const [notes,setNotes]=useState(pr.notes||''); const [access,setAccess]=useState(pr.access_instructions||'');
  const save=()=>{
    if(!name.trim()||!address.trim()||!city.trim()) return Alert.alert(t('Missing details'),t('Property name, address and city are required.'));
    const u=units.trim()?Number(units):null;
    if(u!==null&&(!Number.isInteger(u)||u<0)) return Alert.alert(t('Invalid units'),t('Units must be a whole number, or blank.'));
    run('editprop'+pr.id,()=>api(`/api/organizations/${enc(id)}/properties/${enc(pr.id)}`,{method:'PATCH',body:{
      name:name.trim(),address:address.trim(),city:city.trim(),area:area.trim(),units_count:u,
      notes:notes.trim(),access_instructions:access.trim(),
    }}),()=>setEditing(false));
  };
  return <View style={s.card}>
    <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{pr.name}</Text>
    <Text style={s.sub}>{[pr.address,pr.area,pr.city,pr.units_count!=null?`${pr.units_count} units`:'',pr.status].filter(Boolean).join(' • ')}</Text>
    {pr.notes?<Text style={s.sub}>{pr.notes}</Text>:null}
    {pr.access_instructions?<Text style={s.sub}>{`Access: ${pr.access_instructions}`}</Text>:null}
    {editing?<>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Property name"/>
      <Field label="Address (private to your organisation)" value={address} onChangeText={setAddress} placeholder="Street address"/>
      <Field label="City" value={city} onChangeText={setCity} placeholder="Lagos"/>
      <Field label="Area" value={area} onChangeText={setArea} placeholder="Lekki"/>
      <Field label="Units (blank = unset)" value={units} onChangeText={setUnits} keyboardType="numeric" placeholder="24"/>
      <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Property notes" multiline/>
      <Field label="Access instructions" value={access} onChangeText={setAccess} placeholder="Gate/access details for artisans" multiline/>
      <Btn title="Save property" disabled={!!busy} onPress={save}/>
    </>:null}
    <Btns>
      <Btn ghost title={editing?t('Cancel edit'):t('Edit property')} disabled={!!busy} onPress={()=>setEditing(!editing)}/>
      {pr.status!=='archived'?<Btn ghost title="Archive property" disabled={!!busy} onPress={()=>confirm(t('Archive property?'),t('Existing jobs and statements keep their history.'),()=>run('archive'+pr.id,()=>api(`/api/organizations/${enc(id)}/properties/${enc(pr.id)}`,{method:'DELETE'})))}/>
        :<Btn ghost title="Restore property" disabled={!!busy} onPress={()=>run('restore'+pr.id,()=>api(`/api/organizations/${enc(id)}/properties/${enc(pr.id)}`,{method:'PATCH',body:{status:'active'}}))}/>}
    </Btns>
  </View>;
}

export default function Organization(){
  const p=useLocalSearchParams<any>(); const id=String(p.id||'');
  const router=useRouter(); const {user}=useAuth();
  const org=useApi(id?`/api/organizations/${enc(id)}`:null);
  const team=useApi(id?`/api/organizations/${enc(id)}/team`:null);
  const props=useApi(id?`/api/organizations/${enc(id)}/properties?include_archived=true`:null);
  const approvals=useApi(id?`/api/organizations/${enc(id)}/approvals`:null);
  const pool=useApi(id?`/api/organizations/${enc(id)}/pool`:null);
  const jobs=useApi(id?`/api/organizations/${enc(id)}/jobs`:null);
  const analytics=useApi(id?`/api/organizations/${enc(id)}/analytics`:null);
  const audit=useApi(id?`/api/organizations/${enc(id)}/audit?limit=50`:null);
  const now=new Date(); const thisMonth=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  const [month,setMonth]=useState(thisMonth); const [appliedMonth,setAppliedMonth]=useState(thisMonth);
  const statement=useApi(id?`/api/organizations/${enc(id)}/statement?month=${enc(appliedMonth)}`:null);
  const [busy,setBusy]=useState('');
  const reloadAll=()=>{org.reload();team.reload();props.reload();approvals.reload();pool.reload();statement.reload();jobs.reload();analytics.reload();audit.reload();};
  const run:Run=async(key,fn,after)=>{ if(busy)return; setBusy(key);
    try{ const r=await fn(); Alert.alert(t('Done'),r?.message||t('Saved.')); after?.(); reloadAll(); }
    catch(e:any){ fail(e); } setBusy(''); };

  const [invEmail,setInvEmail]=useState(''); const [invPhone,setInvPhone]=useState(''); const [invRole,setInvRole]=useState('member');
  const [inviteLink,setInviteLink]=useState('');
  const [propName,setPropName]=useState(''); const [propAddress,setPropAddress]=useState('');
  const [propCity,setPropCity]=useState(''); const [propArea,setPropArea]=useState(''); const [propUnits,setPropUnits]=useState('');
  const [propNotes,setPropNotes]=useState(''); const [propAccess,setPropAccess]=useState('');
  const [poolId,setPoolId]=useState('');

  const o=org.data?.data?.organisation||org.data?.data?.organization||{};
  const t=team.data?.data||{}; const members=t.members||[]; const invites=t.invites||[];
  const myRole=o.my_role||t.my_role||'';
  const properties=props.data?.data?.properties||[];
  const approvalList=approvals.data?.data?.approvals||[];
  const poolList=pool.data?.data?.artisans||pool.data?.data?.pool||[];
  const jobList=jobs.data?.data?.jobs||[];
  const kpis=analytics.data?.data?.analytics?.kpis||{};
  const auditList=audit.data?.data?.entries||[];
  const stmnt=statement.data?.data?.statement||{}; const totals=stmnt.totals||{};

  const [setName,setSetName]=useState(''); const [setType,setSetType]=useState('estate');
  const [setEmail,setSetEmail]=useState(''); const [setPhone,setSetPhone]=useState(''); const [setCity,setSetCity]=useState('');
  useEffect(()=>{ if(o.id){ setSetName(o.name||''); setSetType(o.type||'estate');
    setSetEmail(o.contact_email||''); setSetPhone(o.contact_phone||''); setSetCity(o.city||''); } },[o.id,o.updated_at]);
  const saveSettings=()=>{
    if(!setName.trim()||!setCity.trim()) return Alert.alert(t('Missing details'),t('Organisation name and city are required.'));
    if(!setEmail.trim()&&!setPhone.trim()) return Alert.alert(t('Missing contact'),t('A contact email or phone is required.'));
    run('orgsettings',()=>api(`/api/organizations/${enc(id)}`,{method:'PATCH',body:{
      name:setName.trim(),type:setType,contact_email:setEmail.trim()||null,
      contact_phone:setPhone.trim()||null,city:setCity.trim(),
    }}));
  };

  const invite=async()=>{ if(busy)return;
    if(!invEmail.trim()&&!invPhone.trim()) return Alert.alert(t('Missing contact'),t('Invite by email or phone.'));
    setBusy('invite');
    try{
      const r=await api(`/api/organizations/${enc(id)}/invites`,{method:'POST',body:{email:invEmail.trim()||undefined,phone:invPhone.trim()||undefined,role:invRole}});
      setInviteLink(r.data?.invite_link||''); setInvEmail(''); setInvPhone('');
      Alert.alert(t('Invite created'),t('Artiva has not emailed or texted it. Share the invite link below with your teammate.'));
      team.reload();
    }catch(e:any){ fail(e); } setBusy(''); };
  const addProperty=()=>{
    if(!propName.trim()||!propAddress.trim()||!propCity.trim()) return Alert.alert(t('Missing details'),t('Property name, address and city are required. The address stays private to your organisation.'));
    const units=propUnits.trim()?Number(propUnits):undefined;
    if(units!==undefined&&(!Number.isInteger(units)||units<0)) return Alert.alert(t('Invalid units'),t('Units must be a whole number.'));
    run('addprop',()=>api(`/api/organizations/${enc(id)}/properties`,{method:'POST',body:{name:propName.trim(),address:propAddress.trim(),city:propCity.trim(),area:propArea.trim()||undefined,units_count:units,notes:propNotes.trim()||undefined,access_instructions:propAccess.trim()||undefined}}),
      ()=>{setPropName('');setPropAddress('');setPropCity('');setPropArea('');setPropUnits('');setPropNotes('');setPropAccess('');});
  };

  return <Page><Stack.Screen options={{title:o.name||'Organization'}}/>
    <Section title="Organisation" st={org}>
      <View style={s.card}>
        <Text style={s.h2}>{o.name||'Organisation'}</Text>
        <Text style={s.sub}>{[o.type,o.city,o.my_role?`you are ${o.my_role}`:'',o.contact_email,o.contact_phone,o.member_count!=null?`${o.member_count} members`:''].filter(Boolean).join(' • ')}</Text>
        <Text style={s.sub}>{FEES}</Text>
      </View>
      {['owner','admin'].includes(myRole)?<View style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Organisation settings (owner/admin)')}</Text>
        <Field label="Name" value={setName} onChangeText={setSetName} placeholder="Organisation name"/>
        <Chips options={['estate','agency','company']} value={setType} onChange={setSetType}/>
        <Field label="Contact email" value={setEmail} onChangeText={setSetEmail} placeholder="ops@example.com" autoCapitalize="none" keyboardType="email-address"/>
        <Field label="Contact phone" value={setPhone} onChangeText={setSetPhone} placeholder="0803…" keyboardType="phone-pad"/>
        <Field label="City" value={setCity} onChangeText={setSetCity} placeholder="Lagos"/>
        <Btn title="Save settings" disabled={!!busy} onPress={saveSettings}/>
      </View>:<Text style={s.sub}>{t('Only owners/admins can edit organisation settings.')}</Text>}
    </Section>

    <Section title="Team" st={team}>
      {members.length?members.map((m:any)=><MemberCard key={m.uid} m={m} id={id} myRole={myRole} myUid={user?.uid} run={run} busy={busy} onLeft={()=>router.back()}/>)
        :<Empty title="No team members" sub="Invite your team below."/>}
      {invites.map((inv:any)=><View key={inv.id} style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{inv.email||inv.phone||'Invite'}</Text>
        <Text style={s.sub}>{`Pending invite • ${inv.role}${inv.expires_at?` • expires ${String(inv.expires_at).slice(0,10)}`:''}`}</Text>
        <Btns><Btn ghost title="Revoke invite" disabled={!!busy} onPress={()=>confirm(t('Revoke invite?'),t('The invite link stops working.'),()=>run('revoke'+inv.id,()=>api(`/api/organizations/${enc(id)}/invites/${enc(inv.id)}`,{method:'DELETE'})))}/></Btns>
      </View>)}
      <View style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Invite member')}</Text>
        <Field label="Email" value={invEmail} onChangeText={setInvEmail} placeholder="teammate@example.com" autoCapitalize="none" keyboardType="email-address"/>
        <Field label="Phone (if no email)" value={invPhone} onChangeText={setInvPhone} placeholder="0803…" keyboardType="phone-pad"/>
        <Chips options={['member','admin','viewer']} value={invRole} onChange={setInvRole}/>
        <Text style={s.sub}>{t('Only the owner can invite an admin. Ownership is transferred, never invited.')}</Text>
        <Btn title="Create invite" disabled={!!busy} onPress={invite}/>
        {inviteLink?<Text selectable style={s.sub}>{`Share this link yourself (not emailed): ${inviteLink}`}</Text>:null}
      </View>
    </Section>

    <Section title="Properties" st={props}>
      {properties.length?properties.map((pr:any)=><PropertyCard key={pr.id} pr={pr} id={id} run={run} busy={busy}/>)
        :<Empty title="No properties yet" sub="Add your first property below."/>}
      <View style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Add property')}</Text>
        <Field label="Name" value={propName} onChangeText={setPropName} placeholder="e.g. Block A"/>
        <Field label="Address (private to your organisation)" value={propAddress} onChangeText={setPropAddress} placeholder="Street address"/>
        <Field label="City" value={propCity} onChangeText={setPropCity} placeholder="Lagos"/>
        <Field label="Area (optional)" value={propArea} onChangeText={setPropArea} placeholder="Lekki"/>
        <Field label="Units (optional)" value={propUnits} onChangeText={setPropUnits} keyboardType="numeric" placeholder="24"/>
        <Field label="Notes (optional)" value={propNotes} onChangeText={setPropNotes} placeholder="Property notes" multiline/>
        <Field label="Access instructions (optional)" value={propAccess} onChangeText={setPropAccess} placeholder="Gate/access details" multiline/>
        <Btn title="Add property" disabled={!!busy} onPress={addProperty}/>
      </View>
    </Section>

    <Section title="Approvals" st={approvals}>
      {approvalList.length?approvalList.map((a:any)=><ApprovalCard key={a.id} x={a} id={id} run={run} busy={busy}/>)
        :<Empty title="No approval requests" sub="Bookings over a member's spend limit appear here for an owner/admin to decide."/>}
    </Section>

    <Section title="Preferred artisan pool" st={pool}>
      {poolList.length?poolList.map((a:any)=><View key={a.id||a.uid} style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{a.name||'Artisan'}</Text>
        <Text style={s.sub}>{[a.trade,a.is_verified?'verified':''].filter(Boolean).join(' • ')}</Text>
        <Btns><Btn ghost title="Remove from pool" disabled={!!busy} onPress={()=>confirm(t('Remove from pool?'),t('They stop being invited/ranked first for organisation jobs.'),()=>run('poolrm'+(a.id||a.uid),()=>api(`/api/organizations/${enc(id)}/pool/${enc(a.id||a.uid)}`,{method:'DELETE'})))}/></Btns>
      </View>):<Empty title="Pool is empty" sub="Add verified artisans by their artisan ID; they are ranked first for organisation jobs when eligible."/>}
      <View style={s.card}>
        <Field label="Artisan ID" value={poolId} onChangeText={setPoolId} placeholder="Verified artisan's ID" autoCapitalize="none"/>
        <Btn title="Add to pool" disabled={!!busy||!poolId.trim()} onPress={()=>run('pooladd',()=>api(`/api/organizations/${enc(id)}/pool`,{method:'POST',body:{artisan_id:poolId.trim()}}),()=>setPoolId(''))}/>
      </View>
    </Section>

    <Section title="Organisation jobs" st={jobs}>
      {jobList.length?jobList.map((j:any)=><View key={j.id} style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{j.title||j.trade||'Job'}</Text>
        <Text style={s.sub}>{[j.trade,j.status,j.escrow_status,j.budget!=null?`job value ₦${Number(j.budget).toLocaleString('en-NG')} + ₦500 fee`:'',j.scheduled_local||''].filter(Boolean).join(' • ')}</Text>
      </View>):<Empty title="No organisation jobs yet" sub="Jobs booked for this organisation's properties appear here."/>}
    </Section>

    <Section title="Spend analytics" st={analytics}>
      <View style={s.card}>
        <Text style={s.sub}>{`${kpis.jobs??0} jobs • ${kpis.active_jobs??0} active • ${kpis.completed_jobs??0} completed • ${kpis.properties??0} properties • ${kpis.team_members??0} team • ${kpis.pending_approvals??0} pending approvals`}</Text>
        <Text style={s.sub}>{`Job value ${naira(kpis.job_value_kobo)} • Paid ${naira(kpis.paid_kobo)} • Held ${naira(kpis.held_kobo)} • Released ${naira(kpis.released_kobo)} • Refunded ${naira(kpis.refunded_kobo)}`}</Text>
        <Text style={s.sub}>{`Platform fees ${naira(kpis.platform_fee_kobo)} • Commission ${naira(kpis.commission_kobo)}`}</Text>
        <Text style={s.sub}>{FEES}</Text>
      </View>
      {(analytics.data?.data?.analytics?.by_trade||[]).map((b:any)=><View key={b.key} style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{b.label}</Text>
        <Text style={s.sub}>{`${b.jobs} jobs • Job value ${naira(b.job_value_kobo)} • Paid ${naira(b.paid_kobo)}`}</Text>
      </View>)}
    </Section>

    <Section title="Audit log (owner/admin)" st={audit}>
      {auditList.length?auditList.map((a:any)=><View key={a.id} style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{String(a.action||'').replace(/_/g,' ')}</Text>
        <Text style={s.sub}>{[a.created_at?String(a.created_at).slice(0,16).replace('T',' '):'',a.actor_uid?`by ${a.actor_uid}`:'',a.target_uid?`target ${a.target_uid}`:''].filter(Boolean).join(' • ')}</Text>
      </View>):<Empty title="No audit entries" sub="Team, property, pool and approval changes are recorded here."/>}
    </Section>

    <Section title="Monthly statement" st={statement}>
      <View style={s.card}>
        <Field label="Month (YYYY-MM)" value={month} onChangeText={setMonth} placeholder={thisMonth} autoCapitalize="none"/>
        <Btn ghost title="Load month" disabled={!/^\d{4}-\d{2}$/.test(month.trim())} onPress={()=>setAppliedMonth(month.trim())}/>
        <Text style={s.sub}>{`Month ${stmnt.month||appliedMonth} • ${totals.jobs??0} jobs`}</Text>
        <Text style={s.sub}>{`Job value ${naira(totals.job_value_kobo)} • Paid ${naira(totals.paid_kobo)} • Held ${naira(totals.held_kobo)}`}</Text>
        <Text style={s.sub}>{`Released ${naira(totals.released_kobo)} • Refunded ${naira(totals.refunded_kobo)} • Platform fees ${naira(totals.platform_fee_kobo)} • Commission ${naira(totals.commission_kobo)}`}</Text>
        <Text style={s.sub}>{FEES}</Text>
        {stmnt.note?<Text style={s.sub}>{stmnt.note}</Text>:null}
        <Text style={s.sub}>{t('Statement is a summary of real jobs, not a tax invoice.')}</Text>
        <Btn ghost title="Share statement summary" onPress={async()=>{
          try{ await Share.share({title:t('Monthly statement'),message:
            `${o.name||'Organisation'} ${stmnt.month||appliedMonth}: ${totals.jobs??0} jobs, paid ${naira(totals.paid_kobo)}, held ${naira(totals.held_kobo)}, released ${naira(totals.released_kobo)}, refunded ${naira(totals.refunded_kobo)}. Summary only, not a tax invoice.`}); }catch{}
        }}/>
      </View>
      {(stmnt.by_property||[]).map((bp:any,i:number)=><View key={i} style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{bp.property_name||'Property'}</Text>
        <Text style={s.sub}>{`${bp.jobs} jobs • Paid ${naira(bp.paid_kobo)} • Held ${naira(bp.held_kobo)} • Released ${naira(bp.released_kobo)}`}</Text>
      </View>)}
      {(stmnt.lines||[]).map((l:any)=><Pressable key={l.job_id} accessibilityRole="button"
        accessibilityLabel={String(l.title||l.trade||'Job')}
        onPress={()=>l.job_id&&router.push({pathname:'/job',params:{id:l.job_id}})} style={[s.card,{minHeight:56}]}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{l.title||l.trade||'Job'}</Text>
        <Text style={s.sub}>{[l.property_name,l.trade,l.status,l.escrow_status,l.date?String(l.date).slice(0,10):'',`Paid ${naira(l.paid_kobo)}`,`Held ${naira(l.held_kobo)}`,`Released ${naira(l.released_kobo)}`].filter(Boolean).join(' • ')}</Text>
      </Pressable>)}
      {!(stmnt.lines||[]).length?<Empty title="No jobs this month" sub="Jobs booked in the selected month appear here."/>:null}
    </Section>
  </Page>;
}
