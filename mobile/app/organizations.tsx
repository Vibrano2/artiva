import React,{useState} from 'react';
import {View,Text,Alert,Pressable} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {s,Page,Async,Empty,Btn,Field,Chips,useApi} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {C} from '../src/lib/theme';

export default function Organizations(){
  const router=useRouter(); const st=useApi('/api/organizations/mine');
  const [busy,setBusy]=useState(false);
  const [name,setName]=useState(''); const [type,setType]=useState('estate');
  const [email,setEmail]=useState(''); const [phone,setPhone]=useState(''); const [city,setCity]=useState('');
  const [invite,setInvite]=useState(''); const [preview,setPreview]=useState<any>(null);
  const inviteToken=()=>{ const t=invite.trim(); const m=t.match(/org-invite\/([a-f0-9]{64})/i)||t.match(/^([a-f0-9]{64})$/i); return m?m[1]:''; };
  const previewInvite=async()=>{
    const token=inviteToken();
    if(!token) return Alert.alert('Invalid invite','Paste the full invite link (or its 64-character token).');
    setBusy(true);
    try{ const r=await api(`/api/organizations/invites/${enc(token)}`,{auth:false}); setPreview(r.data?.invite||null); }
    catch(e:any){ setPreview(null); Alert.alert('Invite not found',e.message||'This invite link is invalid.'); }
    setBusy(false);
  };
  const acceptInvite=()=>{
    const token=inviteToken();
    if(!token) return Alert.alert('Invalid invite','Paste the full invite link (or its 64-character token).');
    Alert.alert('Accept invite?',`Join ${preview?.organisation_name||'this organisation'} as ${preview?.role||'member'}? Your account email/phone must match the invited contact.`,
      [{text:'Cancel',style:'cancel'},{text:'Accept',onPress:async()=>{
        setBusy(true);
        try{
          const r=await api(`/api/organizations/invites/${enc(token)}/accept`,{method:'POST',body:{}});
          const org=r.data?.organisation||r.data?.organization;
          setInvite(''); setPreview(null); await st.reload();
          Alert.alert('Done',r.message||'Invite accepted.');
          if(org?.id) router.push({pathname:'/organization',params:{id:org.id}});
        }catch(e:any){ Alert.alert(e?.status===403?'Invite contact mismatch':'Could not accept',e.message||'Request failed.'); }
        setBusy(false);
      }}]);
  };
  const d=st.data?.data??st.data??{};
  const orgs=d.organisations||d.organizations||[];
  const create=async()=>{
    if(!name.trim()||!city.trim()) return Alert.alert('Missing details','Organisation name and city are required.');
    if(!email.trim()&&!phone.trim()) return Alert.alert('Missing contact','A contact email or phone is required.');
    setBusy(true);
    try{
      const r=await api('/api/organizations',{method:'POST',body:{name:name.trim(),type,contact_email:email.trim()||undefined,contact_phone:phone.trim()||undefined,city:city.trim()}});
      const org=r.data?.organisation||r.data?.organization;
      setName(''); setEmail(''); setPhone(''); setCity('');
      await st.reload();
      if(org?.id) router.push({pathname:'/organization',params:{id:org.id}});
      else Alert.alert('Organisation created',r.message||'You are the owner.');
    }catch(e:any){ Alert.alert('Could not create',e.message||'Request failed.'); }
    setBusy(false);
  };
  return <Page state={st}><Stack.Screen options={{title:'Organizations'}}/>
    <View style={s.card}>
      <Text style={s.h2}>Create organisation</Text>
      <Text style={s.sub}>For estates, agencies and companies booking artisans for their properties. You become the owner.</Text>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Lekki Phase 1 Estate"/>
      <Chips options={['estate','agency','company']} value={type} onChange={setType}/>
      <Field label="Contact email" value={email} onChangeText={setEmail} placeholder="ops@example.com" autoCapitalize="none" keyboardType="email-address"/>
      <Field label="Contact phone (if no email)" value={phone} onChangeText={setPhone} placeholder="0803…" keyboardType="phone-pad"/>
      <Field label="City" value={city} onChangeText={setCity} placeholder="Lagos"/>
      <Btn title="Create organisation" disabled={busy} onPress={create}/>
      <Text style={s.sub}>Job fees: the client pays the job value plus a ₦500 platform fee; artisan commission is 10% of the job value (7% on Artiva Pro), deducted from the artisan payout.</Text>
    </View>
    <View style={s.card}>
      <Text style={s.h2}>Accept an invite</Text>
      <Text style={s.sub}>Paste the invite link your team shared. It only works for the invited email/phone, signed in on that account.</Text>
      <Field label="Invite link" value={invite} onChangeText={(t:string)=>{setInvite(t);setPreview(null);}} placeholder="https://…/org-invite/…" autoCapitalize="none"/>
      {preview?<Text style={s.sub}>{`${preview.organisation_name||'Organisation'} • role ${preview.role} • ${preview.expired?'expired':preview.status}${preview.expires_at?` • expires ${String(preview.expires_at).slice(0,10)}`:''}`}</Text>:null}
      <Btn ghost title="Preview invite" disabled={busy||!invite.trim()} onPress={previewInvite}/>
      <Btn title="Accept invite" disabled={busy||!invite.trim()||preview?.expired||(preview&&preview.status!=='pending')} onPress={acceptInvite}/>
    </View>
    <Text style={s.h2}>My organisations</Text>
    <Async state={st}>
      {orgs.length?orgs.map((o:any)=><Pressable key={o.id} onPress={()=>router.push({pathname:'/organization',params:{id:o.id}})} style={[s.card,s.row]}>
        <View style={{flex:1,gap:2}}>
          <Text style={{fontWeight:'700',color:C.ink}}>{o.name}</Text>
          <Text style={s.sub}>{[o.type,o.city,o.my_role?`you are ${o.my_role}`:''].filter(Boolean).join(' • ')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={C.muted}/>
      </Pressable>):<Empty title="No organizations yet" sub="Create one above, or accept an invite link from your team."/>}
    </Async>
  </Page>;
}
