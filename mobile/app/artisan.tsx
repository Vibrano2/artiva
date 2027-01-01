import React,{useEffect,useState} from 'react';
import {View,Text,Image,Alert,Share} from 'react-native';
import {useRouter,useLocalSearchParams,Stack} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C,asList,pick,naira} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,useApi,DemoBadge,Field,Chips} from '../src/components/ui';
import {ServiceCard,ReviewCard} from '../src/components/cards';
import {isDemoItem,isVerifiedArtisan} from '../src/lib/rules';
import {api,enc} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {t} from '../src/lib/i18n';
import {resolvePhotoUrl} from '../src/lib/api';
const REPORT_LABELS:Record<string,string>={'Harassment':'harassment','Fraud':'fraud','Safety':'safety','Spam':'spam','Other':'other'};
export default function Artisan(){
  const router=useRouter(); const {id}=useLocalSearchParams<any>(); const {user}=useAuth();
  const [fav,setFav]=useState<boolean|null>(null);
  const [reportOpen,setReportOpen]=useState(false);
  const [reportCategory,setReportCategory]=useState('Other');
  const [reportDetail,setReportDetail]=useState('');
  const [busy,setBusy]=useState(false);
  const st=useApi(id?`/api/artisans/${enc(id)}`:null);
  const rev=useApi(id?`/api/artisans/${enc(id)}/reviews`:null);
  const a=st.data?.data?.profile||st.data?.artisan||st.data||{}; const reviews=asList(rev.data?.data?.reviews||rev.data);
  const isFav=fav??Boolean(a.is_favorite);
  useEffect(()=>{ if(user&&id) api('/api/clients/me/recently-viewed',{method:'POST',body:{artisan_id:String(id)}}).catch(()=>{}); },[user?.uid,id]);
  const share=async()=>{
    const name=String(pick(a,['name','displayName','fullName'],'Artisan'));
    const trade=String(pick(a,['trade','category'],''));
    try{ await Share.share({title:name,message:`${name}${trade?` (${trade})`:''} on Artiva${isDemoItem(a)?` (${t('DEMO listing for testing')})`:''}: artiva://artisan?id=${encodeURIComponent(String(id))}`}); }catch{}
  };
  return <Page state={st}><Stack.Screen options={{title:t('Artisan Profile')}}/>
    <Async state={st}><>
      <View style={[s.card,{alignItems:'center'}]}>
        {pick(a,['photoUrl','photo','avatarUrl','avatar_url'])?<Image source={{uri:String(pick(a,['photoUrl','photo','avatarUrl','avatar_url']))}} style={{width:84,height:84,borderRadius:42}}/>:null}
        <Text style={s.h1}>{String(pick(a,['name','displayName','fullName'],t('Artisan')))}</Text><DemoBadge item={a}/>{isDemoItem(a)?<Text style={{color:C.amber,fontWeight:'600'}}>{t('Demo listing for testing. Not a verified artisan.')}</Text>:null}
        <Text style={s.sub}>{String(pick(a,['trade','category'],'') )}{isVerifiedArtisan(a)?' · '+t('Verified'):''}</Text>
        {Number(a.reputation_score)>0?<Text style={{color:C.gold,fontWeight:'700'}}>★ {Number(a.reputation_score).toFixed(1)} ({a.completed_jobs||0} {t('jobs done')})</Text>:<Text style={s.sub}>{t('No ratings yet')}</Text>}
        {Number(a.hourly_rate)>0?<Text style={{fontWeight:'800',color:C.tealDark}}>{naira(Math.round(Number(a.hourly_rate)*100))} / {t('hour')}</Text>:null}
        {a.bio||a.tagline?<Text style={s.sub}>{String(a.bio||a.tagline)}</Text>:null}
      </View>
      <View style={s.row}><View style={{flex:1}}><Btn ghost title={isFav?'♥ Favorited':'♡ Favorite'} onPress={async()=>{
        if(!user){router.push('/auth');return;}
        try{await api(`/api/favorites/${enc(id)}`,{method:isFav?'DELETE':'POST',body:{}});setFav(!isFav);}catch(e:any){Alert.alert(t('Sign in needed'),e.message);}}}/></View>
      <View style={{flex:1}}><Btn title="Hire / Request quote" onPress={()=>router.push('/(tabs)/post')}/></View></View>
      <Btn ghost title="Ask a free question" onPress={()=>{ if(!user){router.push('/auth');return;} router.push({pathname:'/enquiry',params:{artisanId:String(id)}}); }}/>
      <View style={s.row}>
        <View style={{flex:1}}><Btn ghost title="Share profile" onPress={share}/></View>
        <View style={{flex:1}}><Btn ghost title="Report" onPress={()=>{ if(!user){router.push('/auth');return;} setReportOpen(!reportOpen); }}/></View>
      </View>
      {reportOpen?<View style={[s.card,{gap:12}]}>
        <Text style={s.h2}>{t('Report this artisan')}</Text>
        <Text style={s.sub}>{t('Reports go to the Artiva admin team for review. In immediate danger call 112.')}</Text>
        <Chips options={Object.keys(REPORT_LABELS)} value={reportCategory} onChange={setReportCategory}/>
        <Field label="What happened?" value={reportDetail} onChangeText={setReportDetail} multiline placeholder="Describe what happened so the team can review"/>
        <Btn disabled={busy||reportDetail.trim().length<10} title="Send report" onPress={async()=>{
          setBusy(true);
          try{
            await api('/api/safety/report',{method:'POST',body:{reported_id:String(id),category:REPORT_LABELS[reportCategory],description:reportDetail.trim()}});
            Alert.alert(t('Report sent'),t('Thank you. The admin team will review this report.'));
            setReportOpen(false); setReportDetail('');
          }catch(e:any){Alert.alert(t('Could not report'),e.message);}
          setBusy(false);
        }}/>
      </View>:null}
      {asList(a.qualifications).length?<View style={[s.card,{gap:6}]}>
        <Text style={s.h2}>{t('Qualifications')}</Text>
        {asList(a.qualifications).map((q:any,i:number)=><Text key={i} style={s.sub}>✓ {String(q.title)}{q.issuer?` · ${q.issuer}`:''}{q.year?` · ${q.year}`:''}</Text>)}
        <Text style={s.sub}>{t('Checked by Artiva. Certificates stay private.')}</Text>
      </View>:null}
      {asList(a.portfolio_projects).length?<>
        <Text style={s.h2}>{t('Portfolio projects')}</Text>
        {asList(a.portfolio_projects).map((pr:any)=><View key={pr.id} style={[s.card,{gap:6}]}>
          <Text style={{fontWeight:'800',color:C.ink}}>{String(pr.title)}</Text>
          {pr.description?<Text style={s.sub}>{String(pr.description)}</Text>:null}
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
            {asList(pr.photos).map((ph:any,i:number)=>{const uri=resolvePhotoUrl(ph.url);
              return uri?<Image key={i} source={{uri}} style={{width:96,height:96,borderRadius:12,backgroundColor:C.tealSoft}}/>:null;})}
          </View>
        </View>)}
      </>:null}
      <Text style={s.h2}>{t('Services')}</Text>
      {asList(a.services).length?asList(a.services).map((x:any,i:number)=><ServiceCard key={i} item={typeof x==='string'?{title:x}:x} onPress={x&&typeof x==='object'&&(x.slug||x.id)?()=>router.push({pathname:'/service',params:{id:x.slug||x.id}}):undefined}/>):<Empty title="No listed services" sub="Post a job to request a quote."/>}
      <Text style={s.h2}>{t('Reviews & Ratings')}</Text>
      {reviews.length?reviews.map((r:any,i:number)=><ReviewCard key={r.id||i} item={r} onPress={r.id?()=>router.push({pathname:'/review',params:{artisanId:id,id:r.id}}):undefined}/>):<Empty icon="star-outline" title="No reviews yet"/>}
    </></Async>
  </Page>;
}
