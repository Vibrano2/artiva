import React,{useState} from 'react';
import {View,Text,Alert,Pressable,Linking} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {s,Page,Async,Empty,Btn,Field,Chips,useApi} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {C,naira} from '../src/lib/theme';

type Run=(key:string,fn:()=>Promise<any>)=>void;
function confirm(title:string,msg:string,fn:()=>void){
  Alert.alert(title,msg,[{text:'Cancel',style:'cancel'},{text:'Confirm',style:'destructive',onPress:fn}]);
}
function Btns({children}:any){
  return <View style={{flexDirection:'row',gap:8}}>{React.Children.map(children,(c:any)=>c?<View style={{flex:1}}>{c}</View>:null)}</View>;
}
const money=(v:any)=>'₦'+(Number(v)||0).toLocaleString('en-NG');
const FEES='Materials are separate from job fees: the client pays job value + ₦500 platform fee for the job, and artisan commission is 10% of job value (7% on Artiva Pro). Materials totals below go into the separate materials escrow; promo codes do not apply.'

function OrderCard({x,run,busy}:any){
  const [reason,setReason]=useState(''); const [code,setCode]=useState('');
  const payable=['pending_approval','awaiting_payment'].includes(x.status);
  const approve=(useWallet:boolean)=>{
    confirm(useWallet?'Approve & pay from wallet?':'Approve & pay by card?',
      `Total ${money(x.total)} goes into the separate materials escrow${useWallet?' (wallet credit first, any remainder by card)':''}. Promo codes do not apply.`,
      ()=>run('approve'+x.id,async()=>{
        const r=await api(`/api/materials/orders/${enc(x.id)}/approve-pay`,{method:'POST',body:useWallet?{use_wallet:true}:{}});
        const url=r.authorization_url||r.data?.authorization_url;
        if(url&&!r.funded&&!r.data?.funded){ await Linking.openURL(url);
          return {message:'Complete the Paystack checkout, then pull to refresh. The order is funded only when payment confirms.'}; }
        return r;
      }));
  };
  return <View style={s.card}>
    <Text style={{fontWeight:'700',color:C.ink}}>{`Materials order • ${x.status}`}</Text>
    <Text style={s.sub}>{[(x.lines||[]).map((l:any)=>`${l.name} × ${l.quantity}`).join(', '),money(x.total),x.delivery_address].filter(Boolean).join(' • ')}</Text>
    <Text style={s.sub}>{`Subtotal ${money(x.subtotal)} • Delivery ${money(x.delivery_fee)} • Artisan markup ${money(x.markup)}`}</Text>
    <Text style={s.sub}>{FEES}</Text>
    {x.escrow_note?<Text style={s.sub}>{x.escrow_note}</Text>:null}
    {x.expires_at&&payable?<Text style={s.sub}>{`Approval expires ${String(x.expires_at).slice(0,10)}`}</Text>:null}
    {(x.timeline||[]).slice(-3).map((t:any,i:number)=><Text key={i} style={s.sub}>{`${t.status}${t.at?` • ${String(t.at).slice(0,10)}`:''}${t.note?` • ${t.note}`:''}`}</Text>)}
    {x.status==='awaiting_payment'&&x.payment_reference?<Btn ghost title="Verify payment" disabled={!!busy}
      onPress={()=>run('verify'+x.id,async()=>{
        const r=await api(`/api/materials/payments/${enc(x.payment_reference)}/verify`);
        return {message:r.message||'Payment checked. Pull to refresh for the funded status.'};
      })}/>:null}
    {x.delivery_code?<Text style={s.sub}>{`Delivery code: ${x.delivery_code}. Give it to the person delivering only when the materials arrive.`}</Text>:null}
    {x.rejection_reason?<Text style={s.sub}>{`Rejected: ${x.rejection_reason}`}</Text>:null}
    {x.cancel_reason?<Text style={s.sub}>{`Cancelled: ${x.cancel_reason}${x.refund_kobo?` • Refunded ${naira(x.refund_kobo)}`:''}`}</Text>:null}
    {payable?<>
      <Btns>
        <Btn title="Approve & pay (wallet)" disabled={!!busy} onPress={()=>approve(true)}/>
        <Btn ghost title="Approve & pay (card)" disabled={!!busy} onPress={()=>approve(false)}/>
      </Btns>
      <Field label="Rejection / cancel reason" value={reason} onChangeText={setReason} placeholder="Why reject or cancel?"/>
      <Btns>
        <Btn ghost title="Reject order" disabled={!!busy} onPress={()=>confirm('Reject order?','No money was taken. Only the client can reject.',()=>run('reject'+x.id,()=>api(`/api/materials/orders/${enc(x.id)}/reject`,{method:'POST',body:{reason:reason.trim()||undefined}})))}/>
        <Btn ghost title="Cancel order" disabled={!!busy} onPress={()=>confirm('Cancel order?','Before payment no money was taken.',()=>run('cancel'+x.id,()=>api(`/api/materials/orders/${enc(x.id)}/cancel`,{method:'POST',body:{reason:reason.trim()||undefined}})))}/>
      </Btns>
    </>:null}
    {x.status==='paid'?<Btns><Btn ghost title="Cancel & refund" disabled={!!busy} onPress={()=>confirm('Cancel & refund?','Before preparing starts, cancellation refunds the full amount. Once preparing, only an admin can cancel and decide the refund.',()=>run('cancel'+x.id,()=>api(`/api/materials/orders/${enc(x.id)}/cancel`,{method:'POST',body:{reason:reason.trim()||undefined}})))}/></Btns>:null}
    {x.status==='out_for_delivery'?<>
      <Field label="Delivery code (artisan/admin only; client confirms directly)" value={code} onChangeText={setCode} placeholder="Leave blank if you are the client" autoCapitalize="characters"/>
      <Btn title="Confirm delivery" disabled={!!busy} onPress={()=>confirm('Confirm delivery?','Only confirm when the materials have actually arrived.',()=>run('deliver'+x.id,()=>api(`/api/materials/orders/${enc(x.id)}/confirm-delivery`,{method:'POST',body:code.trim()?{code:code.trim()}:{}})))}/>
    </>:null}
  </View>;
}

export default function Materials(){
  const router=useRouter(); const [tab,setTab]=useState('Browse');
  const [search,setSearch]=useState(''); const [appliedSearch,setAppliedSearch]=useState('');
  const [stock,setStock]=useState('all');
  const itemsPath=`/api/materials/items?limit=50${appliedSearch?`&search=${enc(appliedSearch)}`:''}${stock!=='all'?`&stock_status=${enc(stock)}`:''}`;
  const items=useApi(tab==='Browse'?itemsPath:null);
  const suppliers=useApi(tab==='Suppliers'?'/api/materials/suppliers?limit=50':null);
  const orders=useApi(tab==='My orders'?'/api/materials/orders':null);
  const [busy,setBusy]=useState('');
  const run:Run=async(key,fn)=>{ if(busy)return; setBusy(key);
    try{ const r=await fn(); Alert.alert('Done',r?.message||'Saved.'); await orders.reload(); }
    catch(e:any){ Alert.alert(e?.status===403?'Not allowed':'Could not complete',e?.message||'Request failed. Nothing was changed.'); }
    setBusy(''); };
  const itemList=items.data?.data?.items||[];
  const supplierList=suppliers.data?.data?.suppliers||[];
  const orderList=orders.data?.data?.orders||[];
  return <Page state={tab==='Browse'?items:tab==='Suppliers'?suppliers:orders}><Stack.Screen options={{title:'Materials'}}/>
    <Chips options={['Browse','Suppliers','My orders']} value={tab} onChange={setTab}/>
    {tab==='Browse'?<>
      <Text style={s.sub}>Tap an item to build an order. Only the assigned artisan can order, on a funded, active job; the client then approves and pays into the separate materials escrow.</Text>
      <Text style={s.sub}>{FEES}</Text>
      <Field label="Search materials" value={search} onChangeText={setSearch} placeholder="e.g. cement, paint, cable"/>
      <Btn ghost title="Search" onPress={()=>setAppliedSearch(search.trim())}/>
      <Chips options={['all','in_stock','low_stock','out_of_stock']} value={stock} onChange={setStock}/>
      <Async state={items}>
        {itemList.length?itemList.map((x:any)=><Pressable key={x.id} onPress={()=>router.push({pathname:'/material-order',params:{id:x.id}})} style={[s.card,s.row]}>
          <View style={{flex:1,gap:2}}>
            <Text style={{fontWeight:'700',color:C.ink}}>{x.name}</Text>
            <Text style={s.sub}>{[x.category,x.trade,`${money(x.price)} / ${x.unit||'unit'}`,x.stock_status,x.supplier_name,x.supplier_city].filter(Boolean).join(' • ')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.muted}/>
        </Pressable>):<Empty title="No materials found" sub={appliedSearch||stock!=='all'?'No active items match this search/filter.':'Active supplier items appear here.'}/>}
      </Async>
    </>:tab==='Suppliers'?<Async state={suppliers}>
      <Text style={s.sub}>Active suppliers only. Contact details are private to Artiva admin, who contacts the supplier manually after payment.</Text>
      {supplierList.length?supplierList.map((x:any)=><View key={x.id} style={s.card}>
        <Text style={{fontWeight:'700',color:C.ink}}>{x.name}</Text>
        <Text style={s.sub}>{[x.city,(x.areas||[]).join(', ')].filter(Boolean).join(' • ')||'Areas not listed'}</Text>
      </View>):<Empty title="No suppliers listed yet" sub="Active suppliers appear here."/>}
    </Async>:<Async state={orders}>
      {orderList.length?orderList.map((x:any)=><OrderCard key={x.id} x={x} run={run} busy={busy}/>)
        :<Empty title="No materials orders" sub="Orders you built as the artisan, or must approve as the client, appear here."/>}
    </Async>}
  </Page>;
}
