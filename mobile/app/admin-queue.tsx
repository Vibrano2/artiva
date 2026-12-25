import React,{useState} from 'react';
import {View,Text,Alert,Pressable} from 'react-native';
import {Stack,useLocalSearchParams} from 'expo-router';
import {s,Page,Async,Empty,ItemCard,Btn,Field,Chips,useApi} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {C,naira} from '../src/lib/theme';

type Run=(key:string,fn:()=>Promise<any>)=>void;
const money=(v:any)=>'₦'+(Number(v)||0).toLocaleString('en-NG');
function fail(e:any){
  if(e?.status===403) Alert.alert('Not allowed for your role',`${e.message}\n\nThis queue needs its scoped admin role; a super admin can grant it under Admins & roles.`);
  else Alert.alert('Could not complete',e?.message||'Request failed. Nothing was changed.');
}
function confirm(title:string,msg:string,fn:()=>void){
  Alert.alert(title,msg,[{text:'Cancel',style:'cancel'},{text:'Confirm',style:'destructive',onPress:fn}]);
}
function Btns({children}:any){
  return <View style={{flexDirection:'row',gap:8}}>{React.Children.map(children,(c:any)=>c?<View style={{flex:1}}>{c}</View>:null)}</View>;
}
function Card({title,sub,children}:any){
  return <View style={s.card}><Text style={{fontWeight:'700',color:C.ink,fontSize:16}}>{title}</Text>
    {sub?<Text style={s.sub}>{sub}</Text>:null}{children}</View>;
}
const lines=(x:any)=>Array.isArray(x?.lines)?x.lines.map((l:any)=>`${l.name} × ${l.quantity}`).join(', '):'';
export const FEES='Job fees: client pays job value + ₦500 platform fee; artisan commission 10% of job value (7% on Artiva Pro), deducted from the artisan payout.';
function MultiChips({options,value,onChange}:any){
  return <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{options.map((o:string)=>{
    const on=value.includes(o);
    return <Pressable key={o} onPress={()=>onChange(on?value.filter((v:string)=>v!==o):[...value,o])}
      style={[s.chip,on&&s.chipOn]}><Text style={{color:on?'#fff':C.tealDark,fontWeight:'600'}}>{o}</Text></Pressable>;
  })}</View>;
}
function DeleteBtn({label,msg,run,busy,k,path}:any){
  return <Btn ghost title={label} disabled={!!busy}
    onPress={()=>confirm(label+'?',msg,()=>run(k,()=>api(path,{method:'DELETE'})))}/>;
}

function VerifyCard({x,run,busy}:any){
  const [reason,setReason]=useState(''); const v=x.verification||{};
  const uid=x.uid||x.id;
  return <Card title={x.name||'Artisan'} sub={[x.trade,x.phone,x.verification_status].filter(Boolean).join(' • ')}>
    <Text style={s.sub}>{`NIN: ${v.nin||'not supplied'} • Bank verified: ${v.bank_verified?'yes':'no'} • NDPR consent: ${v.ndpr_consent?'yes':'no'} • ID document: ${v.id_document_url?'uploaded':'none'}`}</Text>
    <Field label="Rejection reason (sent to the artisan)" value={reason} onChangeText={setReason} placeholder="Required only to reject" multiline/>
    <Btns>
      <Btn title="Verify artisan" disabled={!!busy} onPress={()=>confirm('Verify artisan?',`${x.name||'This artisan'} will be verified and can receive job matches.`,()=>run('verify'+uid,()=>api(`/api/admin/verify/${enc(uid)}`,{method:'POST',body:{}})))}/>
      <Btn ghost title="Reject" disabled={!!busy||!reason.trim()} onPress={()=>confirm('Reject verification?',`The artisan is told: ${reason.trim()}`,()=>run('reject'+uid,()=>api(`/api/admin/reject/${enc(uid)}`,{method:'POST',body:{reason:reason.trim()}})))}/>
    </Btns>
  </Card>;
}

function DisputeCard({x,run,busy}:any){
  const [outcome,setOutcome]=useState('release'); const [pct,setPct]=useState('50'); const [reason,setReason]=useState('');
  const m=x.money||{};
  const decide=()=>{
    if(!reason.trim()) return Alert.alert('Reason required','A decision reason is required and is sent to both parties.');
    const p=Number(pct);
    if(outcome==='split'&&(!Number.isFinite(p)||p<0||p>100)) return Alert.alert('Invalid split','Artisan percent must be between 0 and 100.');
    const what=outcome==='release'?`release ${money(m.distributable)} to the artisan`
      :outcome==='refund'?`refund up to ${money(m.maxRefund)} to the client`
      :`split the distributable ${money(m.distributable)}: ${p}% to the artisan, the rest to the client`;
    confirm('Execute dispute decision?',`This will ${what}. Money moves from escrow and cannot be undone here.`,
      ()=>run('decide'+x.id,()=>api(`/api/disputes/${enc(x.id)}/decide`,{method:'POST',body:{outcome,reason:reason.trim(),...(outcome==='split'?{artisan_percent:p}:{})}})));
  };
  return <Card title={`Dispute • ${x.reason_category||'general'}`} sub={[x.status,x.description].filter(Boolean).join(' • ')}>
    <Text style={s.sub}>{`Job ${x.job_id||''} • Distributable ${money(m.distributable)} • Max refund ${money(m.maxRefund)} • Escrow ${m.escrowStatus||'unknown'}`}</Text>
    <Text style={s.sub}>{FEES}</Text>
    {(x.responses||[]).map((r:any,i:number)=><Text key={i} style={s.sub}>{`${r.role}: ${r.message}`}</Text>)}
    <Chips options={['release','refund','split']} value={outcome} onChange={setOutcome}/>
    {outcome==='split'?<Field label="Artisan percent of distributable" value={pct} onChangeText={setPct} keyboardType="numeric" placeholder="50"/>:null}
    <Field label="Decision / dismissal reason (required)" value={reason} onChangeText={setReason} placeholder="Why this decision?" multiline/>
    <Btns>
      {x.status==='open'?<Btn ghost title="Under review" disabled={!!busy} onPress={()=>run('review'+x.id,()=>api(`/api/disputes/${enc(x.id)}/review`,{method:'POST',body:{}}))}/>:null}
      <Btn title="Decide" disabled={!!busy} onPress={decide}/>
      <Btn ghost title="Dismiss" disabled={!!busy} onPress={()=>{
        if(!reason.trim()) return Alert.alert('Reason required','A reason is required to dismiss a dispute.');
        confirm('Dismiss dispute?','Escrow funds are unfrozen and no money moves.',()=>run('dismiss'+x.id,()=>api(`/api/disputes/${enc(x.id)}/reject`,{method:'POST',body:{reason:reason.trim()}})));
      }}/>
    </Btns>
  </Card>;
}

function SupportCard({x,run,busy}:any){
  const [reply,setReply]=useState(''); const [note,setNote]=useState('');
  const [status,setStatus]=useState(x.status||'open');
  const [priority,setPriority]=useState(x.priority||'normal');
  const [assignee,setAssignee]=useState(x.assigned_to||'');
  return <Card title={x.subject||'Support ticket'}
    sub={[x.reference,x.status,x.priority,x.category,x.assigned_to?`assigned ${x.assigned_to}`:'unassigned',`${x.message_count??0} messages`].filter(Boolean).join(' • ')}>
    <Field label="Reply to requester" value={reply} onChangeText={setReply} placeholder="Write a reply…" multiline/>
    <Btn title="Send reply" disabled={!!busy||reply.trim().length<2||x.status==='closed'} onPress={()=>run('reply'+x.id,async()=>{
      const r=await api(`/api/admin/support/${enc(x.id)}/reply`,{method:'POST',body:{message:reply.trim()}}); setReply(''); return r;})}/>
    {x.status==='closed'?<Text style={s.sub}>Closed tickets must be reopened (status below) before replying.</Text>:null}
    <Field label="Internal note (admins only, never shown to requester)" value={note} onChangeText={setNote} placeholder="Internal note…" multiline/>
    <Btn ghost title="Add internal note" disabled={!!busy||note.trim().length<2} onPress={()=>run('note'+x.id,async()=>{
      const r=await api(`/api/admin/support/${enc(x.id)}/note`,{method:'POST',body:{message:note.trim()}}); setNote(''); return r;})}/>
    <Text style={s.label}>Status</Text>
    <Chips options={['open','pending_admin','pending_user','resolved','closed']} value={status} onChange={setStatus}/>
    <Text style={s.label}>Priority</Text>
    <Chips options={['low','normal','high','urgent']} value={priority} onChange={setPriority}/>
    <Field label="Assigned admin UID (blank = unassign)" value={assignee} onChangeText={setAssignee} placeholder="Admin user ID" autoCapitalize="none"/>
    <Btn ghost title="Update ticket" disabled={!!busy}
      onPress={()=>run('status'+x.id,()=>api(`/api/admin/support/${enc(x.id)}`,{method:'PATCH',body:{status,priority,assigned_to:assignee.trim()}}))}/>
  </Card>;
}

function ToggleCard({title,sub,active,run,busy,k,path}:any){
  return <Card title={title} sub={sub}>
    <Btns><Btn ghost={!active} title={active?'Deactivate':'Activate'} disabled={!!busy}
      onPress={()=>confirm(active?'Deactivate?':'Activate?',active?'It stops being available immediately. Existing bookings/orders keep their frozen price.':'It becomes available immediately.',
        ()=>run(k,()=>api(path,{method:'PATCH',body:{active:!active}})))}/></Btns>
  </Card>;
}

function SafetyCard({x,kind,run,busy}:any){
  const [notes,setNotes]=useState('');
  const isIncident=kind==='incident';
  const base=isIncident?`/api/admin/safety/incidents/${enc(x.id)}`:`/api/admin/safety/reports/${enc(x.id)}`;
  const target=isIncident?x.counterparty_id:x.reported_id;
  const needNotes=(what:string)=>{ if(!notes.trim()){Alert.alert('Notes required',`${what} needs notes/reason below.`);return true;} return false; };
  return <Card title={isIncident?'SOS incident':`Report • ${x.category||'general'}`}
    sub={[x.status,isIncident?x.note:x.description,x.trade,x.area,x.job_status].filter(Boolean).join(' • ')}>
    <Text style={s.sub}>{isIncident?`Triggered by ${x.triggerer_id||''} • Counterparty ${x.counterparty_id||''}`:`Reporter ${x.reporter_id||''} • Reported ${x.reported_id||''}`}</Text>
    <Field label="Resolution notes / suspension reason" value={notes} onChangeText={setNotes} placeholder="Required to resolve or suspend" multiline/>
    <Btns>
      {x.status==='open'?<Btn ghost title="Acknowledge" disabled={!!busy} onPress={()=>run('ack'+x.id,()=>api(`${base}/acknowledge`,{method:'POST',body:{notes:notes.trim()}}))}/>:null}
      {['open','acknowledged'].includes(x.status)?<Btn title="Resolve" disabled={!!busy} onPress={()=>{if(!needNotes('Resolving'))confirm('Resolve?', 'This closes the safety item with your notes.',()=>run('resolve'+x.id,()=>api(`${base}/resolve`,{method:'POST',body:{notes:notes.trim()}})));}}/>:null}
    </Btns>
    {target?<Btns>
      <Btn ghost title={isIncident?'Suspend counterparty':'Suspend reported user'} disabled={!!busy} onPress={()=>{if(!needNotes('Suspending'))confirm('Suspend this user?','They are blocked from the platform until unsuspended.',()=>run('suspend'+x.id,()=>api(`/api/admin/safety/users/${enc(target)}/suspend`,{method:'POST',body:{reason:notes.trim()}})));}}/>
      <Btn ghost title="Unsuspend" disabled={!!busy} onPress={()=>confirm('Unsuspend this user?','They can use the platform again; artisan availability stays off until they turn it on.',()=>run('unsuspend'+x.id,()=>api(`/api/admin/safety/users/${enc(target)}/unsuspend`,{method:'POST',body:{notes:notes.trim()}})))}/>
    </Btns>:null}
  </Card>;
}

function ProformaCard({x,run,busy}:any){
  const [notes,setNotes]=useState(''); const [code,setCode]=useState('');
  return <Card title={x.supplier_name||'Proforma'} sub={[x.status,money(x.total_amount),`Job ${x.job_id||''}`].join(' • ')}>
    <Text style={s.sub}>{FEES}</Text>
    {!!lines(x)||Array.isArray(x.items)?<Text style={s.sub}>{(x.items||[]).map((i:any)=>i.name||i.description||'').filter(Boolean).join(', ')}</Text>:null}
    <Field label="Supplier recipient code (optional)" value={code} onChangeText={setCode} placeholder="Paystack recipient code" autoCapitalize="none"/>
    <Field label="Approval notes / rejection reason" value={notes} onChangeText={setNotes} placeholder="Reason is required to reject" multiline/>
    <Btns>
      <Btn title="Approve & pay" disabled={!!busy} onPress={()=>confirm('Approve proforma?',`This initiates a payout of ${money(x.total_amount)} to the supplier.`,()=>run('proforma-approve'+x.id,()=>api(`/api/admin/proforma/${enc(x.id)}/approve`,{method:'POST',body:{supplier_recipient_code:code.trim(),notes:notes.trim()}})))}/>
      <Btn ghost title="Reject" disabled={!!busy||!notes.trim()} onPress={()=>confirm('Reject proforma?','No payout is made.',()=>run('proforma-reject'+x.id,()=>api(`/api/admin/proforma/${enc(x.id)}/reject`,{method:'POST',body:{reason:notes.trim()}})))}/>
    </Btns>
  </Card>;
}

function MatOrderCard({x,run,busy}:any){
  const [reason,setReason]=useState(''); const [refund,setRefund]=useState(''); const [code,setCode]=useState('');
  const [payKind,setPayKind]=useState('supplier'); const [payAmt,setPayAmt]=useState(''); const [payRef,setPayRef]=useState('');
  const recordPayout=()=>{
    const amt=Number(payAmt);
    if(!Number.isFinite(amt)||amt<=0) return Alert.alert('Invalid amount','Enter the manual payout amount in naira.');
    if(!payRef.trim()) return Alert.alert('Reference required','Record the manual transfer reference.');
    confirm('Record manual payout?',`This records a ${money(amt)} ${payKind} transfer you already made outside Artiva. No automatic payment is sent. Finance role required.`,
      ()=>run('payout'+x.id,async()=>{
        const r=await api(`/api/admin/materials/orders/${enc(x.id)}/payouts`,{method:'POST',body:{kind:payKind,amount_kobo:Math.round(amt*100),reference:payRef.trim(),note:reason.trim()||undefined}});
        setPayAmt(''); setPayRef(''); return r;
      }));
  };
  const next=({paid:['preparing','Mark preparing'],preparing:['out_for_delivery','Out for delivery'],delivered:['completed','Mark completed']} as any)[x.status];
  const advance=()=>{
    const to=next[0];
    const msg=to==='preparing'?'Confirm you have contacted the supplier manually (there is no supplier integration). The order moves to preparing.'
      :to==='completed'?'Manual supplier/markup payouts must already be recorded; the server refuses otherwise.'
      :'The order moves to out for delivery.';
    confirm(next[1]+'?',msg,()=>run('advance'+x.id,()=>api(`/api/admin/materials/orders/${enc(x.id)}/advance`,{method:'POST',body:{to,supplier_contacted:to==='preparing'?true:undefined,note:reason.trim()}})));
  };
  const cancel=()=>{
    const r=Number(refund);
    if(refund&&(!Number.isFinite(r)||r<0)) return Alert.alert('Invalid refund','Enter the refund in naira, or leave it blank before payment.');
    if(refund&&!reason.trim()) return Alert.alert('Reason required','An admin-decided refund needs a reason.');
    confirm('Cancel materials order?',refund?`This refunds ${money(r)} to the client.`:'Before payment nothing is refunded. After payment the server needs a refund amount and reason, and will refuse without them.',
      ()=>run('matcancel'+x.id,()=>api(`/api/admin/materials/orders/${enc(x.id)}/cancel`,{method:'POST',body:{reason:reason.trim()||'Cancelled by admin',...(refund?{refund_amount_kobo:Math.round(r*100)}:{})}})));
  };
  return <Card title={`Materials order • ${x.status}`} sub={[money(x.total),lines(x),`Job ${x.job_id||''}`,x.delivery_address].filter(Boolean).join(' • ')}>
    <Text style={s.sub}>{`Supplier payable ${money(x.supplier_payable)} • Markup ${money(x.markup)} • Paid out ${naira((x.supplier_paid_kobo||0)+(x.markup_paid_kobo||0))}`}</Text>
    <Text style={s.sub}>Materials money sits in a separate materials escrow (no promo codes). {FEES}</Text>
    {(x.payouts||[]).map((p:any,i:number)=><Text key={i} style={s.sub}>{`Payout: ${p.kind} ${naira(p.amount_kobo)} • ref ${p.reference||''}`}</Text>)}
    <Field label="Note / cancel reason" value={reason} onChangeText={setReason} placeholder="Reason required for an admin refund" multiline/>
    <Field label="Refund amount ₦ (admin cancel after payment)" value={refund} onChangeText={setRefund} keyboardType="numeric" placeholder="e.g. 15000"/>
    <Btns>
      {next?<Btn title={next[1]} disabled={!!busy} onPress={advance}/>:null}
      {!['delivered','completed','cancelled','rejected'].includes(x.status)?<Btn ghost title="Cancel order" disabled={!!busy} onPress={cancel}/>:null}
    </Btns>
    {x.status==='out_for_delivery'?<>
      <Field label="Client delivery code" value={code} onChangeText={setCode} placeholder="Code from the client" autoCapitalize="characters"/>
      <Btn ghost title="Confirm delivery" disabled={!!busy||!code.trim()} onPress={()=>confirm('Confirm delivery?','Only confirm when the materials have actually arrived.',()=>run('matdeliver'+x.id,()=>api(`/api/admin/materials/orders/${enc(x.id)}/confirm-delivery`,{method:'POST',body:{code:code.trim()}})))}/>
    </>:null}
    {['paid','preparing','out_for_delivery','delivered','partially_refunded'].includes(x.status)?<>
      <Text style={s.label}>Record manual payout (finance role)</Text>
      <Chips options={['supplier','markup']} value={payKind} onChange={setPayKind}/>
      <Text style={s.sub}>Supplier payouts only after payment; artisan markup only after delivery is confirmed. The server caps both at what is payable.</Text>
      <Field label="Payout amount ₦" value={payAmt} onChangeText={setPayAmt} keyboardType="numeric" placeholder="e.g. 45000"/>
      <Field label="Transfer reference (required)" value={payRef} onChangeText={setPayRef} placeholder="Bank transfer reference" autoCapitalize="none"/>
      <Btn ghost title="Record payout" disabled={!!busy} onPress={recordPayout}/>
    </>:null}
  </Card>;
}

function TrustCard({x,run,busy}:any){
  const uid=x.artisan_id||x.uid||x.id;
  const [checkType,setCheckType]=useState(''); const [reason,setReason]=useState('');
  const [tier,setTier]=useState('trusted'); const [days,setDays]=useState('90');
  const bg=x.background_check; const ov=x.tier_override;
  const needReason=(what:string)=>{ if(!reason.trim()){Alert.alert('Reason required',`${what} needs a reason below (audit-logged).`);return true;} return false; };
  return <Card title={x.name||'Artisan'}
    sub={[x.trade,x.tier_label||x.tier,x.verified?'verified':'unverified',(x.badges||[]).join(', ')].filter(Boolean).join(' • ')}>
    {bg?<Text style={s.sub}>{`Background check: ${bg.check_type||''} • ${bg.active?'active':bg.revoked_at?'revoked':'expired'}${bg.expires_at?` • expires ${String(bg.expires_at).slice(0,10)}`:''}`}</Text>
      :<Text style={s.sub}>No background check attestation recorded.</Text>}
    {ov?<Text style={s.sub}>{`Tier override: ${ov.tier_label||ov.tier}${ov.expires_at?` until ${String(ov.expires_at).slice(0,10)}`:''}`}</Text>:null}
    <Btns><Btn ghost title="Recompute trust" disabled={!!busy} onPress={()=>run('trust'+uid,()=>api(`/api/admin/trust/${enc(uid)}/recompute`,{method:'POST',body:{}}))}/></Btns>
    <Field label="Background check type (admin attestation, no provider integration)" value={checkType} onChangeText={setCheckType} placeholder="e.g. NIN + guarantor + address visit"/>
    <Field label="Reason / provider note (required to revoke or override)" value={reason} onChangeText={setReason} placeholder="Why?" multiline/>
    <Btns>
      <Btn ghost title="Record background check" disabled={!!busy||!checkType.trim()}
        onPress={()=>confirm('Record attestation?','You are attesting this check was done outside Artiva; public copy says so.',()=>run('bg'+uid,()=>api(`/api/admin/trust/${enc(uid)}/background-check`,{method:'POST',body:{check_type:checkType.trim(),provider_note:reason.trim()}})))}/>
      {bg&&!bg.revoked_at?<Btn ghost title="Revoke check" disabled={!!busy}
        onPress={()=>{if(!needReason('Revoking'))confirm('Revoke background check?','The badge is removed and trust recomputed.',()=>run('bgrevoke'+uid,()=>api(`/api/admin/trust/${enc(uid)}/background-check/revoke`,{method:'POST',body:{reason:reason.trim()}})));}}/>:null}
    </Btns>
    <Text style={s.label}>Tier override (verified artisans only)</Text>
    <Chips options={['verified','trusted','top_pro','elite']} value={tier} onChange={setTier}/>
    <Field label="Override duration (days)" value={days} onChangeText={setDays} keyboardType="numeric" placeholder="90"/>
    <Btns>
      <Btn ghost title="Set tier override" disabled={!!busy} onPress={()=>{
        const dnum=Number(days);
        if(!Number.isInteger(dnum)||dnum<1||dnum>730) return Alert.alert('Invalid duration','Days must be a whole number between 1 and 730.');
        if(!needReason('A tier override')) confirm('Set tier override?',`Tier becomes ${tier} for ${dnum} days, audit-logged.`,()=>run('override'+uid,()=>api(`/api/admin/trust/${enc(uid)}/tier-override`,{method:'POST',body:{tier,reason:reason.trim(),duration_days:dnum}})));
      }}/>
      {ov?<Btn ghost title="Clear override" disabled={!!busy}
        onPress={()=>confirm('Clear tier override?','Tier returns to the computed tier.',()=>run('overrideclear'+uid,()=>api(`/api/admin/trust/${enc(uid)}/tier-override`,{method:'DELETE',body:{reason:reason.trim()}})))}/>:null}
    </Btns>
  </Card>;
}

const ADMIN_ROLES=['super_admin','support','disputes','finance','catalogue','academy','analytics'];
function AdminUserCard({x,run,busy}:any){
  const [roles,setRoles]=useState<string[]>(x.roles||[]);
  const invited=x.status==='invited'||!x.uid;
  return <Card title={x.email||x.uid||'Admin'}
    sub={[x.status,(x.roles||[]).join(', ')||'no roles',x.source==='env'?'configured super admin (cannot be revoked here)':''].filter(Boolean).join(' • ')}>
    {invited?<Text style={s.sub}>Pending invite: roles apply automatically when this email first signs in.</Text>:null}
    <Text style={s.label}>Roles (super_admin includes every scope)</Text>
    <MultiChips options={ADMIN_ROLES} value={roles} onChange={setRoles}/>
    <Btns>
      <Btn title={invited?'Update invite roles':'Save roles'} disabled={!!busy||!roles.length}
        onPress={()=>confirm('Save admin roles?','Sessions are invalidated; roles apply on next sign-in/token refresh. You cannot change your own roles or demote the last super admin.',
          ()=>run('adminroles'+(x.uid||x.email),()=>invited
            ?api('/api/admin/admins',{method:'POST',body:{email:x.email,roles}})
            :api(`/api/admin/admins/${enc(x.uid)}`,{method:'PATCH',body:{roles}})))}/>
      {!invited&&x.source!=='env'?<Btn ghost title="Revoke admin" disabled={!!busy}
        onPress={()=>confirm('Revoke admin access?','All admin roles are removed and sessions invalidated.',()=>run('adminrevoke'+x.uid,()=>api(`/api/admin/admins/${enc(x.uid)}`,{method:'DELETE'})))}/>:null}
    </Btns>
  </Card>;
}
function AdminInviteForm({run,busy}:any){
  const [email,setEmail]=useState(''); const [uid,setUid]=useState(''); const [roles,setRoles]=useState<string[]>(['support']);
  return <Card title="Assign admin roles" sub="By email (invite if no account yet) or existing user ID. Super admin only.">
    <Field label="Email" value={email} onChangeText={setEmail} placeholder="admin@example.com" autoCapitalize="none" keyboardType="email-address"/>
    <Field label="…or user ID" value={uid} onChangeText={setUid} placeholder="Existing user ID" autoCapitalize="none"/>
    <MultiChips options={ADMIN_ROLES} value={roles} onChange={setRoles}/>
    <Btn title="Assign roles" disabled={!!busy||!roles.length||(!email.trim()&&!uid.trim())}
      onPress={()=>confirm('Assign admin roles?',`${roles.join(', ')} for ${uid.trim()||email.trim()}.`,()=>run('adminassign',async()=>{
        const r=await api('/api/admin/admins',{method:'POST',body:{...(uid.trim()?{uid:uid.trim()}:{email:email.trim()}),roles}});
        setEmail(''); setUid(''); return r;
      }))}/>
  </Card>;
}

function CampaignCard({x,run,busy}:any){
  const [subject,setSubject]=useState(x.subject||''); const [body,setBody]=useState(x.bodyText||'');
  const [segment,setSegment]=useState(x.segment||'clients');
  const c=x.counts||{};
  const draft=x.status==='draft';
  return <Card title={x.subject||'Campaign'}
    sub={[x.status,x.segment,`queued ${c.queued??0} • sent ${c.sent??0} • failed ${c.failed??0} • skipped ${c.skipped??0}`].filter(Boolean).join(' • ')}>
    {draft?<>
      <Field label="Subject" value={subject} onChangeText={setSubject} placeholder="Subject (3–150 characters)"/>
      <Field label="Body (plain text)" value={body} onChangeText={setBody} placeholder="Email body (10–10,000 characters)" multiline/>
      <Chips options={['clients','artisans','all']} value={segment} onChange={setSegment}/>
      <Btn ghost title="Save draft" disabled={!!busy}
        onPress={()=>run('campedit'+x.id,()=>api(`/api/admin/email-campaigns/${enc(x.id)}`,{method:'PATCH',body:{subject:subject.trim(),bodyText:body.trim(),segment}}))}/>
    </>:<Text style={s.sub} numberOfLines={4}>{x.bodyText||''}</Text>}
    <Text style={s.sub}>Marketing email only: recipients must have opted in and not unsubscribed; consent is re-checked at send time. Test-send goes only to your own admin inbox.</Text>
    <Btns>
      <Btn ghost title="Test-send to me" disabled={!!busy}
        onPress={()=>run('camptest'+x.id,async()=>{const r=await api(`/api/admin/email-campaigns/${enc(x.id)}/test-send`,{method:'POST',body:{}});
          return {message:`Test sent to ${r.data?.sentTo||'your inbox'}.`};})}/>
      {draft?<Btn title="Queue campaign" disabled={!!busy}
        onPress={()=>confirm('Queue campaign?',`Deliveries are created for every eligible ${x.segment} recipient who opted in. Sending then proceeds in rate-limited batches.`,()=>run('campqueue'+x.id,async()=>{
          const r=await api(`/api/admin/email-campaigns/${enc(x.id)}/queue`,{method:'POST',body:{}});
          return {message:`Queued for ${r.data?.recipients??0} eligible recipient(s)${r.data?.truncated?' (audience scan truncated)':''}.`};
        }))}/>:null}
      {['queued','sending'].includes(x.status)?<Btn ghost title="Process batch now" disabled={!!busy}
        onPress={()=>run('campprocess'+x.id,async()=>{const r=await api(`/api/admin/email-campaigns/${enc(x.id)}/process`,{method:'POST',body:{}});
          return {message:`Batch processed: sent ${r.data?.sent??0}, failed ${r.data?.failed??0}, skipped ${r.data?.skipped??0}, remaining ${r.data?.remaining??0}.`};})}/>:null}
    </Btns>
  </Card>;
}
function CampaignCreateForm({run,busy,summary}:any){
  const [subject,setSubject]=useState(''); const [body,setBody]=useState(''); const [segment,setSegment]=useState('clients');
  return <Card title="New email campaign" sub={summary||'Creates a draft. Nothing is sent until you queue it.'}>
    <Field label="Subject" value={subject} onChangeText={setSubject} placeholder="Subject (3–150 characters)"/>
    <Field label="Body (plain text)" value={body} onChangeText={setBody} placeholder="Email body (10–10,000 characters)" multiline/>
    <Chips options={['clients','artisans','all']} value={segment} onChange={setSegment}/>
    <Btn title="Create draft" disabled={!!busy||subject.trim().length<3||body.trim().length<10}
      onPress={()=>run('campcreate',async()=>{
        const r=await api('/api/admin/email-campaigns',{method:'POST',body:{subject:subject.trim(),bodyText:body.trim(),segment}});
        setSubject(''); setBody(''); return {message:'Draft campaign created. Test-send, then queue when ready.',...r};
      })}/>
  </Card>;
}

function PromoCreateForm({run,busy}:any){
  const [code,setCode]=useState(''); const [type,setType]=useState('percent');
  const [value,setValue]=useState(''); const [totalLimit,setTotalLimit]=useState(''); const [perUser,setPerUser]=useState('');
  const create=()=>{
    const v=Number(value);
    if(!/^[A-Za-z0-9_-]{3,32}$/.test(code.trim())) return Alert.alert('Invalid code','Code must be 3–32 characters: A–Z, 0–9, - or _.');
    if(type==='percent'&&(!Number.isInteger(v)||v<1||v>100)) return Alert.alert('Invalid percent','Percent must be a whole number 1–100.');
    if(type==='fixed'&&(!Number.isFinite(v)||v<=0)) return Alert.alert('Invalid amount','Enter the fixed discount in naira.');
    confirm('Create promo?',`${code.trim().toUpperCase()}: ${type==='percent'?`${v}% off`:`${money(v)} off`}. Promos discount the client total; they never apply to materials orders.`,
      ()=>run('promocreate',async()=>{
        const r=await api('/api/admin/promos',{method:'POST',body:{code:code.trim().toUpperCase(),type,
          ...(type==='percent'?{percent:v}:{amount_naira:v}),
          ...(totalLimit.trim()?{total_limit:Number(totalLimit)}:{}),
          ...(perUser.trim()?{per_user_limit:Number(perUser)}:{})}});
        setCode(''); setValue(''); return r;
      }));
  };
  return <Card title="Create promo" sub={FEES}>
    <Field label="Code" value={code} onChangeText={setCode} placeholder="e.g. WELCOME10" autoCapitalize="characters"/>
    <Chips options={['percent','fixed']} value={type} onChange={setType}/>
    <Field label={type==='percent'?'Percent off':'Amount off ₦'} value={value} onChangeText={setValue} keyboardType="numeric" placeholder={type==='percent'?'10':'2000'}/>
    <Field label="Total redemption limit (optional)" value={totalLimit} onChangeText={setTotalLimit} keyboardType="numeric" placeholder="Unlimited"/>
    <Field label="Per-user limit (optional)" value={perUser} onChangeText={setPerUser} keyboardType="numeric" placeholder="Unlimited"/>
    <Btn title="Create promo" disabled={!!busy} onPress={create}/>
  </Card>;
}

function CatalogueCreateForm({run,busy}:any){
  const [title,setTitle]=useState(''); const [trade,setTrade]=useState(''); const [price,setPrice]=useState('');
  const [desc,setDesc]=useState(''); const [active,setActive]=useState('draft');
  const create=()=>{
    const p=Number(price);
    if(!title.trim()||!trade.trim()) return Alert.alert('Missing details','Title and trade are required.');
    if(!Number.isFinite(p)||p<500) return Alert.alert('Invalid price','Base price must be at least ₦500.');
    confirm('Create catalogue service?',`${title.trim()} at ${money(p)}${active==='live'?', live immediately':', as an inactive draft'}. Client pays this plus the ₦500 platform fee; artisan commission 10% (7% Pro).`,
      ()=>run('catcreate',async()=>{
        const r=await api('/api/admin/catalogue',{method:'POST',body:{title:title.trim(),trade:trade.trim(),base_price:p,description:desc.trim()||undefined,active:active==='live'}});
        setTitle(''); setPrice(''); setDesc(''); return r;
      }));
  };
  return <Card title="Create catalogue service" sub={FEES}>
    <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Deep home cleaning (3-bed)"/>
    <Field label="Trade" value={trade} onChangeText={setTrade} placeholder="e.g. Home cleaners"/>
    <Field label="Base price ₦ (job value, min ₦500)" value={price} onChangeText={setPrice} keyboardType="numeric" placeholder="25000"/>
    <Field label="Description (optional)" value={desc} onChangeText={setDesc} placeholder="Scope of the fixed-price service" multiline/>
    <Chips options={['draft','live']} value={active} onChange={setActive}/>
    <Btn title="Create service" disabled={!!busy} onPress={create}/>
    <Btn ghost title="Seed example drafts" disabled={!!busy}
      onPress={()=>confirm('Seed examples?','Example services are created inactive; review each price/scope, then activate. Existing drafts are never overwritten.',()=>run('catseed',()=>api('/api/admin/catalogue/seed-examples',{method:'POST',body:{}})))}/>
  </Card>;
}

function SupplierCard({x,run,busy}:any){
  const ct=x.contact||{};
  return <Card title={x.name||'Supplier'}
    sub={[x.city,(x.areas||[]).join(', '),x.active?'active':'inactive',x.is_example?'example draft: add real contact details first':''].filter(Boolean).join(' • ')}>
    <Text style={s.sub}>{[ct.contact_name,ct.phone,ct.email,ct.address].filter(Boolean).join(' • ')||'No contact details recorded (admin-only).'}</Text>
    <Btns>
      <Btn ghost={!x.active} title={x.active?'Deactivate':'Activate'} disabled={!!busy}
        onPress={()=>confirm(x.active?'Deactivate supplier?':'Activate supplier?',x.active?'Their items stop being orderable.':'Their active items become orderable.',()=>run('supplier'+x.id,()=>api(`/api/admin/materials/suppliers/${enc(x.id)}`,{method:'PATCH',body:{active:!x.active}})))}/>
      <DeleteBtn label="Delete supplier" msg="Existing orders keep their frozen snapshot." run={run} busy={busy} k={'supplierdel'+x.id} path={`/api/admin/materials/suppliers/${enc(x.id)}`}/>
    </Btns>
  </Card>;
}
function SupplierCreateForm({run,busy}:any){
  const [name,setName]=useState(''); const [city,setCity]=useState(''); const [phone,setPhone]=useState(''); const [email,setEmail]=useState('');
  return <Card title="Create supplier" sub="Contact details are private: admin view only, never shown to clients or artisans.">
    <Field label="Name" value={name} onChangeText={setName} placeholder="Supplier name"/>
    <Field label="City" value={city} onChangeText={setCity} placeholder="Lagos"/>
    <Field label="Contact phone" value={phone} onChangeText={setPhone} placeholder="0803…" keyboardType="phone-pad"/>
    <Field label="Contact email" value={email} onChangeText={setEmail} placeholder="supplier@example.com" autoCapitalize="none" keyboardType="email-address"/>
    <Btn title="Create supplier (draft)" disabled={!!busy||!name.trim()}
      onPress={()=>run('suppliercreate',async()=>{
        const r=await api('/api/admin/materials/suppliers',{method:'POST',body:{name:name.trim(),city:city.trim()||undefined,contact:{phone:phone.trim(),email:email.trim()},active:false}});
        setName(''); setCity(''); setPhone(''); setEmail(''); return r;
      })}/>
  </Card>;
}
function MatItemCreateForm({run,busy}:any){
  const [name,setName]=useState(''); const [category,setCategory]=useState(''); const [unit,setUnit]=useState('');
  const [price,setPrice]=useState(''); const [supplierId,setSupplierId]=useState(''); const [stock,setStock]=useState('in_stock');
  const create=()=>{
    const p=Number(price);
    if(!name.trim()||!category.trim()||!unit.trim()||!supplierId.trim()) return Alert.alert('Missing details','Name, category, unit and supplier ID are required.');
    if(!Number.isFinite(p)||p<=0) return Alert.alert('Invalid price','Enter the price per unit in naira.');
    confirm('Create material item?',`${name.trim()} at ${money(p)} / ${unit.trim()}, created as an inactive draft for review.`,
      ()=>run('matitemcreate',async()=>{
        const r=await api('/api/admin/materials/items',{method:'POST',body:{name:name.trim(),category:category.trim(),unit:unit.trim(),price:p,supplier_id:supplierId.trim(),stock_status:stock,active:false}});
        setName(''); setPrice(''); return r;
      }));
  };
  return <Card title="Create material item" sub="Created inactive; activate it from the list after reviewing price and supplier.">
    <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Dangote cement 50kg"/>
    <Field label="Category" value={category} onChangeText={setCategory} placeholder="e.g. Cement"/>
    <Field label="Unit" value={unit} onChangeText={setUnit} placeholder="bag / litre / metre / piece"/>
    <Field label="Price per unit ₦" value={price} onChangeText={setPrice} keyboardType="numeric" placeholder="9500"/>
    <Field label="Supplier ID" value={supplierId} onChangeText={setSupplierId} placeholder="From Materials suppliers queue" autoCapitalize="none"/>
    <Chips options={['in_stock','low_stock','out_of_stock','unknown']} value={stock} onChange={setStock}/>
    <Btn title="Create item (draft)" disabled={!!busy} onPress={create}/>
    <Btn ghost title="Seed example drafts" disabled={!!busy}
      onPress={()=>confirm('Seed examples?','Example items/suppliers are created inactive with placeholder pricing. Add real contact details, review prices, then activate.',()=>run('matseed',()=>api('/api/admin/materials/seed-examples',{method:'POST',body:{}})))}/>
  </Card>;
}

function ProCard({x,run,busy}:any){
  const [reason,setReason]=useState(''); const [days,setDays]=useState('30');
  const uid=x.artisan_id;
  const needReason=()=>{ if(reason.trim().length<3){Alert.alert('Reason required','A reason (3+ characters) is required and audit-logged.');return true;} return false; };
  return <Card title={x.artisan_name||'Artisan'}
    sub={[x.trade,x.status,x.entitled?'Pro entitled':'Free',x.source,x.entitled_until?`until ${String(x.entitled_until).slice(0,10)}`:''].filter(Boolean).join(' • ')}>
    <Text style={s.sub}>Pro artisans pay 7% commission instead of 10%; the client still pays job value + ₦500. Rates snapshot per job at payment.</Text>
    <Field label="Reason (required, audit-logged)" value={reason} onChangeText={setReason} placeholder="Why grant or revoke?" multiline/>
    <Field label="Grant days (comped)" value={days} onChangeText={setDays} keyboardType="numeric" placeholder="30"/>
    <Btns>
      <Btn title="Grant Pro" disabled={!!busy} onPress={()=>{
        const dnum=Number(days);
        if(!Number.isInteger(dnum)||dnum<1||dnum>366) return Alert.alert('Invalid days','Days must be a whole number between 1 and 366.');
        if(!needReason()) confirm('Grant Artiva Pro?',`Comped Pro for ${dnum} days (extends any current entitlement).`,()=>run('progrant'+uid,()=>api(`/api/admin/pro-subscriptions/${enc(uid)}/grant`,{method:'POST',body:{reason:reason.trim(),days:dnum}})));
      }}/>
      <Btn ghost title="Revoke Pro" disabled={!!busy} onPress={()=>{
        if(!needReason()) confirm('Revoke Artiva Pro?','The artisan returns to Free (10% commission). Profile, jobs and history are unchanged.',()=>run('prorevoke'+uid,()=>api(`/api/admin/pro-subscriptions/${enc(uid)}/revoke`,{method:'POST',body:{reason:reason.trim()}})));
      }}/>
    </Btns>
  </Card>;
}
function ProGrantForm({run,busy}:any){
  const [uid,setUid]=useState(''); const [reason,setReason]=useState(''); const [days,setDays]=useState('30');
  return <Card title="Grant Pro by artisan ID" sub="For artisans with no subscription row yet. Comped grant, audit-logged.">
    <Field label="Artisan ID" value={uid} onChangeText={setUid} placeholder="Verified artisan's ID" autoCapitalize="none"/>
    <Field label="Reason (required)" value={reason} onChangeText={setReason} placeholder="Why grant Pro?" multiline/>
    <Field label="Days" value={days} onChangeText={setDays} keyboardType="numeric" placeholder="30"/>
    <Btn title="Grant Pro" disabled={!!busy||!uid.trim()||reason.trim().length<3}
      onPress={()=>{const dnum=Number(days);
        if(!Number.isInteger(dnum)||dnum<1||dnum>366) return Alert.alert('Invalid days','Days must be a whole number between 1 and 366.');
        confirm('Grant Artiva Pro?',`Comped Pro for ${dnum} days.`,()=>run('prograntform',async()=>{
          const r=await api(`/api/admin/pro-subscriptions/${enc(uid.trim())}/grant`,{method:'POST',body:{reason:reason.trim(),days:dnum}});
          setUid(''); setReason(''); return r;
        }));}}/>
  </Card>;
}

function HelpCard({x,run,busy}:any){
  return <Card title={x.title||'Article'} sub={[x.category,x.published?'published':'draft',(x.available_languages||[]).join(', ')].filter(Boolean).join(' • ')}>
    <Text style={s.sub} numberOfLines={3}>{x.body||''}</Text>
    <Btns>
      <Btn ghost={!x.published} title={x.published?'Unpublish':'Publish'} disabled={!!busy}
        onPress={()=>confirm(x.published?'Unpublish article?':'Publish article?',x.published?'It disappears from the help centre.':'It becomes visible in the help centre.',()=>run('help'+x.slug,()=>api(`/api/admin/help/articles/${enc(x.slug)}`,{method:'PATCH',body:{published:!x.published}})))}/>
      <DeleteBtn label="Delete article" msg="This removes the help article permanently." run={run} busy={busy} k={'helpdel'+x.slug} path={`/api/admin/help/articles/${enc(x.slug)}`}/>
    </Btns>
  </Card>;
}
function HelpCreateForm({run,busy}:any){
  const [title,setTitle]=useState(''); const [category,setCategory]=useState('general'); const [body,setBody]=useState('');
  return <Card title="Create help article" sub="English source; other languages fall back to English until translations are added on web. Created as a draft.">
    <Field label="Title" value={title} onChangeText={setTitle} placeholder="Article title"/>
    <Field label="Category (lowercase slug)" value={category} onChangeText={setCategory} placeholder="general" autoCapitalize="none"/>
    <Field label="Body" value={body} onChangeText={setBody} placeholder="Article body" multiline/>
    <Btn title="Create draft article" disabled={!!busy||!title.trim()||!body.trim()}
      onPress={()=>run('helpcreate',async()=>{
        const r=await api('/api/admin/help/articles',{method:'POST',body:{title:title.trim(),category:category.trim().toLowerCase(),body:body.trim(),published:false}});
        setTitle(''); setBody(''); return r;
      })}/>
    <Btn ghost title="Seed help articles" disabled={!!busy}
      onPress={()=>confirm('Seed help articles?','Seed articles are published; existing articles are never overwritten.',()=>run('helpseed',()=>api('/api/admin/help/seed',{method:'POST',body:{}})))}/>
  </Card>;
}

function AcademyModuleCard({x,run,busy}:any){
  return <Card title={x.title||'Module'}
    sub={[x.category,x.core?'core':'elective',x.published?'published':'unpublished',`${(x.lessons||[]).length} lessons`,`${(x.questions||[]).length} questions`,`pass ${x.pass_mark}%`].filter(Boolean).join(' • ')}>
    {x.description?<Text style={s.sub} numberOfLines={3}>{x.description}</Text>:null}
    <Text style={s.sub}>Publishing a new core module lapses the Academy Certified badge until artisans pass it. Lesson/question editing is on web.</Text>
    <Btns>
      <Btn ghost={!x.published} title={x.published?'Unpublish':'Publish'} disabled={!!busy}
        onPress={()=>confirm(x.published?'Unpublish module?':'Publish module?',x.core&&!x.published?'Core module: certified badges lapse until artisans pass it.':'Artisans see the change immediately.',()=>run('acad'+x.id,()=>api(`/api/admin/academy/modules/${enc(x.id)}`,{method:'PATCH',body:{published:!x.published}})))}/>
      <DeleteBtn label="Delete module" msg="Lessons and questions in this module are deleted." run={run} busy={busy} k={'acaddel'+x.id} path={`/api/admin/academy/modules/${enc(x.id)}`}/>
    </Btns>
  </Card>;
}
function AcademyCreateForm({run,busy}:any){
  const [title,setTitle]=useState(''); const [category,setCategory]=useState('general'); const [desc,setDesc]=useState('');
  return <Card title="Create academy module" sub="Created unpublished with no lessons; add lessons/questions on web, then publish here.">
    <Field label="Title" value={title} onChangeText={setTitle} placeholder="Module title"/>
    <Chips options={['safety','quality','money','growth','trust','general']} value={category} onChange={setCategory}/>
    <Field label="Description (optional)" value={desc} onChangeText={setDesc} placeholder="What artisans learn" multiline/>
    <Btn title="Create module" disabled={!!busy||!title.trim()}
      onPress={()=>run('acadcreate',async()=>{
        const r=await api('/api/admin/academy/modules',{method:'POST',body:{title:title.trim(),category,description:desc.trim()||undefined,published:false,core:false}});
        setTitle(''); setDesc(''); return r;
      })}/>
    <Btn ghost title="Seed core modules" disabled={!!busy}
      onPress={()=>confirm('Seed core modules?','Idempotent: existing modules are never overwritten.',()=>run('acadseed',()=>api('/api/admin/academy/seed',{method:'POST',body:{}})))}/>
  </Card>;
}

function WalletGrantForm({run,busy}:any){
  const [uid,setUid]=useState(''); const [amount,setAmount]=useState(''); const [reason,setReason]=useState(''); const [expiry,setExpiry]=useState('');
  const grant=()=>{
    const amt=Number(amount);
    if(!uid.trim()) return Alert.alert('User ID required','Enter the user/artisan ID to credit.');
    if(!Number.isFinite(amt)||amt<=0) return Alert.alert('Invalid amount','Enter the credit amount in naira.');
    if(!reason.trim()) return Alert.alert('Reason required','Wallet grants need a reason and are audit-logged in the ledger.');
    const exp=expiry.trim()?Number(expiry):undefined;
    if(exp!==undefined&&(!Number.isInteger(exp)||exp<1)) return Alert.alert('Invalid expiry','Expiry days must be a whole number, or blank for no expiry.');
    confirm('Grant wallet credit?',`${money(amt)} to ${uid.trim()}. This is real spendable credit, audit-logged.`,
      ()=>run('walletgrant',async()=>{
        const r=await api('/api/admin/wallet/grant',{method:'POST',body:{uid:uid.trim(),amount_naira:amt,reason:reason.trim(),...(exp?{expiry_days:exp}:{})}});
        setAmount(''); setReason(''); return r;
      }));
  };
  return <Card title="Grant wallet credit" sub={`Finance role. Credit can pay toward job totals (job value + ₦500 fee) and materials escrow. ${FEES}`}>
    <Field label="User / artisan ID" value={uid} onChangeText={setUid} placeholder="User ID" autoCapitalize="none"/>
    <Field label="Amount ₦" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="5000"/>
    <Field label="Reason (required, audit-logged)" value={reason} onChangeText={setReason} placeholder="Why this credit?" multiline/>
    <Field label="Expiry days (optional)" value={expiry} onChangeText={setExpiry} keyboardType="numeric" placeholder="No expiry"/>
    <Btn title="Grant credit" disabled={!!busy} onPress={grant}/>
  </Card>;
}

function OpsCard({x,run,busy}:any){
  const title=x.title||x.trade||x.kind||x.job_id||x.id||'Ops item';
  const sub=[x.status,x.escrow_status,(x.reasons||[]).join(', '),x.error,x.amount_naira!=null?money(x.amount_naira):'',x.job_id?`Job ${x.job_id}`:''].filter(Boolean).join(' • ');
  return <Card title={String(title)} sub={sub}>
    {x.retry?<Btns><Btn title={`Retry ${x.retry.type}`} disabled={!!busy}
      onPress={()=>confirm(`Retry ${x.retry.type}?`,'This re-runs the money execution through its owning service. It never double-pays: the server resumes the stored decision.',
        ()=>run('ops'+JSON.stringify(x.retry),()=>api('/api/admin/ops/retry',{method:'POST',body:x.retry})))}/></Btns>
      :<Text style={s.sub}>No safe automatic retry for this item.</Text>}
  </Card>;
}

export default function AdminQueue(){
  const p=useLocalSearchParams<any>(); const path=String(p.path||'');
  const isWalletGrant=path==='/api/admin/wallet-grant';
  const st=useApi(path&&!isWalletGrant?path:null); const [busy,setBusy]=useState('');
  const run:Run=async(key,fn)=>{ if(busy)return; setBusy(key);
    try{ const r=await fn(); Alert.alert('Done',r?.message||'Saved.'); await st.reload(); }
    catch(e:any){ fail(e); } setBusy(''); };
  const d=st.data?.data??st.data??{};
  const kind=isWalletGrant?'walletGrant':path.includes('verification-queue')?'verify':path.includes('disputes/admin/queue')?'disputes'
    :path.includes('/admin/support')?'support':path.includes('/admin/catalogue')?'catalogue'
    :path.includes('/admin/promos')?'promos':path.includes('/admin/safety')?'safety'
    :path.includes('proforma-queue')?'proforma':path.includes('/admin/materials/orders')?'matOrders'
    :path.includes('/admin/materials/suppliers')?'suppliers':path.includes('/admin/materials/items')?'matItems'
    :path.includes('/admin/trust')?'trust':path.includes('/admin/admins')?'admins'
    :path.includes('/admin/email-campaigns')?'campaigns':path.includes('/admin/pro-subscriptions')?'pro'
    :path.includes('/admin/help/articles')?'help':path.includes('/admin/academy/modules')?'academyModules'
    :path.includes('/admin/flags')?'flags'
    :path.includes('/admin/ops')?'ops':'generic';
  const arr=(v:any)=>Array.isArray(v)?v:[];
  let sections:{title?:string;items:any[];kind:string}[]=[];
  let summary='';
  if(kind==='verify') sections=[{items:arr(d.artisans),kind}];
  else if(kind==='disputes') sections=[{items:arr(d.queue||d.disputes),kind}];
  else if(kind==='support'){ sections=[{items:arr(d.tickets),kind}];
    if(d.counts) summary=`${d.counts.total??0} tickets • ${d.counts.open??0} open • ${d.counts.unassigned??0} unassigned`; }
  else if(kind==='catalogue') sections=[{items:arr(d.services),kind}];
  else if(kind==='promos') sections=[{items:arr(d.promos),kind}];
  else if(kind==='safety'){ sections=[{title:'SOS incidents',items:arr(d.incidents),kind:'incident'},{title:'Reports',items:arr(d.reports),kind:'report'}];
    if(d.counts) summary=`${d.counts.open_incidents??0} open incidents • ${d.counts.open_reports??0} open reports`; }
  else if(kind==='proforma') sections=[{items:arr(d.queue),kind}];
  else if(kind==='matOrders') sections=[{items:arr(d.orders),kind}];
  else if(kind==='matItems') sections=[{items:arr(d.items),kind}];
  else if(kind==='trust'){ sections=[{items:arr(d.artisans),kind}];
    summary=[d.total_artisans!=null?`${d.total_artisans} artisans`:'',...(d.distribution_labels||[]).map((t:any)=>`${t.label}: ${t.count}`)].filter(Boolean).join(' • '); }
  else if(kind==='admins') sections=[{title:'Admins',items:arr(d.admins),kind},{title:'Pending invites',items:arr(d.invites),kind}];
  else if(kind==='campaigns'){ sections=[{items:arr(d.campaigns),kind}];
    summary=d.smtpConfigured===false?'SMTP is not configured: test-send and queueing will refuse until mail is set up. Nothing can be sent yet.'
      :`SMTP configured • sending rate ${d.ratePerMinute??'—'}/minute in batches.`; }
  else if(kind==='suppliers') sections=[{items:arr(d.suppliers),kind}];
  else if(kind==='pro'){ sections=[{items:arr(d.subscriptions),kind}];
    if(d.counts) summary=`${d.counts.total??0} subscriptions • ${d.counts.entitled??0} entitled • ${d.counts.active??0} active • ${d.counts.past_due??0} past due`; }
  else if(kind==='help') sections=[{items:arr(d.articles),kind}];
  else if(kind==='academyModules') sections=[{items:arr(d.modules),kind}];
  else if(kind==='flags') sections=[{items:arr(d),kind}];
  else if(kind==='walletGrant') sections=[];
  else if(kind==='ops'){ summary=d.summary?`${d.summary.total_actionable??0} actionable items`:'';
    sections=Object.entries(d.queues||{}).map(([k,v]:any)=>({title:`${k.replace(/_/g,' ')} (${v?.count??arr(v?.items).length})`,items:arr(v?.items),kind})); }
  else{
    const flat:string[]=[];
    const walk=(obj:any,prefix:string,depth:number)=>{
      if(!obj||typeof obj!=='object'||Array.isArray(obj)||depth>2||flat.length>=40) return;
      for(const [k,v] of Object.entries(obj)){
        if(['string','number','boolean'].includes(typeof v)) flat.push(`${prefix}${k.replace(/_/g,' ')}: ${v}`);
        else if(v&&typeof v==='object'&&!Array.isArray(v)) walk(v,`${prefix}${k.replace(/_/g,' ')} · `,depth+1);
        if(flat.length>=40) break;
      }
    };
    walk(d,'',0);
    summary=flat.join('\n');
    sections=Object.entries(d&&typeof d==='object'&&!Array.isArray(d)?d:{}).filter(([,v])=>Array.isArray(v))
      .map(([k,v]:any)=>({title:k.replace(/_/g,' '),items:v,kind:'generic'}));
    if(!sections.length&&Array.isArray(d)) sections=[{items:d,kind:'generic'}];
  }
  const total=sections.reduce((n,sec)=>n+sec.items.length,0);
  const renderItem=(secKind:string,x:any,i:number)=>{
    const key=String(x.id||x.uid||x.code||x.artisan_id||x.job_id||i)+secKind;
    if(secKind==='verify') return <VerifyCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='disputes') return <DisputeCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='support') return <SupportCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='catalogue') return <React.Fragment key={key}>
      <ToggleCard run={run} busy={busy} k={'cat'+x.id} active={x.active===true}
        path={`/api/admin/catalogue/${enc(x.id)}`} title={x.title||'Catalogue service'}
        sub={[x.trade,x.category,`${money(x.base_price)} + ₦500 client fee`,x.active?'active':'inactive',x.is_example?'example draft: review price/scope first':''].filter(Boolean).join(' • ')}/>
      <DeleteBtn label="Delete service" msg="Existing bookings keep their frozen price snapshot." run={run} busy={busy} k={'catdel'+x.id} path={`/api/admin/catalogue/${enc(x.id)}`}/>
    </React.Fragment>;
    if(secKind==='promos') return <ToggleCard key={key} run={run} busy={busy} k={'promo'+x.code} active={x.active!==false}
      path={`/api/admin/promos/${enc(x.code)}`} title={x.code||'Promo'}
      sub={[x.type,x.percent!=null?`${x.percent}% off`:'',x.amount_naira!=null?`${money(x.amount_naira)} off`:'',`${x.redeemed_count??0} redeemed`,x.active===false?'inactive':'active'].filter(Boolean).join(' • ')}/>;
    if(secKind==='matItems') return <React.Fragment key={key}>
      <ToggleCard run={run} busy={busy} k={'matitem'+x.id} active={x.active===true}
        path={`/api/admin/materials/items/${enc(x.id)}`} title={x.name||'Material item'}
        sub={[x.category,`${money(x.price)} / ${x.unit||'unit'}`,x.stock_status,x.supplier_name,x.supplier_id?`supplier ${x.supplier_id}`:'',x.active?'active':'inactive',x.is_example?'example draft: review price first':''].filter(Boolean).join(' • ')}/>
      <DeleteBtn label="Delete item" msg="Existing orders keep their frozen price snapshot." run={run} busy={busy} k={'matitemdel'+x.id} path={`/api/admin/materials/items/${enc(x.id)}`}/>
    </React.Fragment>;
    if(secKind==='admins') return <AdminUserCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='campaigns') return <CampaignCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='suppliers') return <SupplierCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='pro') return <ProCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='help') return <HelpCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='academyModules') return <AcademyModuleCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='flags') return <Card key={key} title={x.name||'Artisan'}
      sub={[x.trade,`${x.no_response_flags??0} no-response flags`,x.verification_status].filter(Boolean).join(' • ')}>
      <Text style={s.sub}>Read-only flag list. Follow up via the safety/support queues if suspension is warranted.</Text>
    </Card>;
    if(secKind==='incident'||secKind==='report') return <SafetyCard key={key} x={x} kind={secKind} run={run} busy={busy}/>;
    if(secKind==='proforma') return <ProformaCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='matOrders') return <MatOrderCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='trust') return <TrustCard key={key} x={x} run={run} busy={busy}/>;
    if(secKind==='ops') return <OpsCard key={key} x={x} run={run} busy={busy}/>;
    return <ItemCard key={key} item={x}/>;
  };
  const createForm=kind==='admins'?<AdminInviteForm run={run} busy={busy}/>
    :kind==='campaigns'?<CampaignCreateForm run={run} busy={busy} summary={summary}/>
    :kind==='promos'?<PromoCreateForm run={run} busy={busy}/>
    :kind==='catalogue'?<CatalogueCreateForm run={run} busy={busy}/>
    :kind==='suppliers'?<SupplierCreateForm run={run} busy={busy}/>
    :kind==='matItems'?<MatItemCreateForm run={run} busy={busy}/>
    :kind==='pro'?<ProGrantForm run={run} busy={busy}/>
    :kind==='help'?<HelpCreateForm run={run} busy={busy}/>
    :kind==='academyModules'?<AcademyCreateForm run={run} busy={busy}/>
    :kind==='walletGrant'?<WalletGrantForm run={run} busy={busy}/>
    :null;
  return <Page state={isWalletGrant?undefined:st}><Stack.Screen options={{title:p.title||'Admin'}}/>
    <Text style={s.sub}>Scoped admin role required; the server enforces access and refuses actions outside your role. A “role required” error here means your account lacks this queue's scope — a super admin can grant it under Admins &amp; roles.</Text>
    {isWalletGrant?createForm:<Async state={st}>
      {summary&&kind!=='campaigns'?<View style={s.card}><Text style={s.sub}>{summary}</Text></View>:null}
      {createForm}
      {total?sections.map((sec,si)=><React.Fragment key={si}>
          {sec.title?<Text style={s.h2}>{sec.title}</Text>:null}
          {sec.items.length?sec.items.map((x,i)=>renderItem(sec.kind,x,i)):<Empty title="Nothing here" sub="This queue is empty."/>}
        </React.Fragment>)
        :summary&&kind==='generic'?null
        :<Empty title="Queue is empty" sub="Nothing needs action here right now."/>}
    </Async>}
  </Page>;
}
