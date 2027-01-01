import React,{useState} from 'react';
import {View,Text,Alert} from 'react-native';
import {Stack,useLocalSearchParams,useRouter} from 'expo-router';
import {s,Page,Async,Btn,Field,useApi} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {C} from '../src/lib/theme';
import {t} from '../src/lib/i18n';

const money=(v:any)=>'₦'+(Number(v)||0).toLocaleString('en-NG');

export default function MaterialOrder(){
  const p=useLocalSearchParams<any>(); const router=useRouter(); const id=String(p.id||'');
  const st=useApi(id?`/api/materials/items/${enc(id)}`:null);
  const [qty,setQty]=useState('1'); const [jobId,setJobId]=useState('');
  const [deliveryFee,setDeliveryFee]=useState(''); const [markup,setMarkup]=useState('');
  const [address,setAddress]=useState(''); const [notes,setNotes]=useState('');
  const [extra,setExtra]=useState<{itemId:string;qty:string}[]>([]);
  const [customName,setCustomName]=useState(''); const [customSupplier,setCustomSupplier]=useState('');
  const [customPrice,setCustomPrice]=useState(''); const [customQty,setCustomQty]=useState('1'); const [customUnit,setCustomUnit]=useState('piece');
  const [busy,setBusy]=useState(false);
  const item=st.data?.data?.item||{};
  const quantity=Number(qty); const fee=Number(deliveryFee||0); const mark=Number(markup||0);
  const customSubtotal=customName.trim()?(Number(customPrice)||0)*(Number(customQty)||0):0;
  const subtotal=(Number(item.price)||0)*(Number.isFinite(quantity)?quantity:0)+customSubtotal;
  const total=subtotal+(Number.isFinite(fee)?fee:0)+(Number.isFinite(mark)?mark:0);
  const submit=()=>{
    if(!jobId.trim()) return Alert.alert(t('Job ID required'),t('A materials order is built on a specific funded, active job where you are the assigned artisan.'));
    if(!Number.isFinite(quantity)||quantity<=0) return Alert.alert(t('Invalid quantity'),t('Enter a quantity above zero.'));
    if(!Number.isFinite(fee)||fee<0||!Number.isFinite(mark)||mark<0) return Alert.alert(t('Invalid amount'),t('Delivery fee and markup must be zero or more, in naira.'));
    for(const line of extra){
      if(!line.itemId.trim()||!Number.isFinite(Number(line.qty))||Number(line.qty)<=0)
        return Alert.alert(t('Invalid extra line'),t('Each extra catalogue line needs an item ID and a quantity above zero, or remove it.'));
    }
    if(customName.trim()&&(!customSupplier.trim()||!Number.isFinite(Number(customPrice))||Number(customPrice)<=0||!Number.isFinite(Number(customQty))||Number(customQty)<=0))
      return Alert.alert(t('Invalid custom line'),t('A custom item needs a name, supplier name, unit price and quantity above zero.'));
    Alert.alert(t('Create materials order?'),
      `${item.name||'Item'} × ${quantity} for job ${jobId.trim()}. Estimated total ${money(total)}. The client must approve and pay into the separate materials escrow before fulfilment starts; nothing is charged now.`,
      [{text:t('Cancel'),style:'cancel'},{text:t('Create order'),onPress:async()=>{
        setBusy(true);
        try{
          const r=await api('/api/materials/orders',{method:'POST',body:{
            job_id:jobId.trim(),
            items:[{item_id:id,quantity},
              ...extra.map(line=>({item_id:line.itemId.trim(),quantity:Number(line.qty)})),
              ...(customName.trim()?[{custom:true,name:customName.trim(),supplier_name:customSupplier.trim(),
                unit:customUnit.trim()||'piece',unit_price:Number(customPrice),quantity:Number(customQty)}]:[])],
            ...(fee?{delivery_fee_kobo:Math.round(fee*100)}:{}),
            ...(mark?{markup_kobo:Math.round(mark*100)}:{}),
            ...(address.trim()?{delivery_address:address.trim()}:{}),
            ...(notes.trim()?{notes:notes.trim()}:{}),
          }});
          Alert.alert(t('Order created'),r.message||t('The client must approve and pay before fulfilment starts.'));
          router.back();
        }catch(e:any){
          Alert.alert(t('Not allowed'),e?.message||t('Request failed. Nothing was charged.'));
        }
        setBusy(false);
      }}]);
  };
  return <Page state={st}><Stack.Screen options={{title:t('Order material')}}/>
    <Async state={st}>
      <View style={s.card}>
        <Text style={s.h2}>{item.name||'Material'}</Text>
        <Text style={s.sub}>{[item.category,item.trade,`${money(item.price)} / ${item.unit||'unit'}`,item.stock_status,item.supplier_name].filter(Boolean).join(' • ')}</Text>
        {item.description?<Text style={s.sub}>{item.description}</Text>:null}
        {item.stock_status==='out_of_stock'?<Text style={{color:C.danger}}>{t('Out of stock: this item cannot be ordered.')}</Text>:null}
      </View>
      <Text style={s.sub}>{t('Only the assigned artisan can build this order, on a matched/in-progress job with payment held in escrow. One open order per job at a time.')}</Text>
      <Field label="Quantity" value={qty} onChangeText={setQty} keyboardType="decimal-pad" placeholder="1"/>
      {extra.map((line,i)=><View key={i} style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{`Extra catalogue item ${i+1}`}</Text>
        <Field label="Item ID" value={line.itemId} autoCapitalize="none" placeholder="Catalogue item ID"
          onChangeText={(t:string)=>setExtra(extra.map((l,j)=>j===i?{...l,itemId:t}:l))}/>
        <Field label="Quantity" value={line.qty} keyboardType="decimal-pad" placeholder="1"
          onChangeText={(t:string)=>setExtra(extra.map((l,j)=>j===i?{...l,qty:t}:l))}/>
        <Btn ghost title="Remove line" onPress={()=>setExtra(extra.filter((_,j)=>j!==i))}/>
      </View>)}
      <Btn ghost title="Add another catalogue item" disabled={extra.length>=20} onPress={()=>setExtra([...extra,{itemId:'',qty:'1'}])}/>
      <View style={s.card}>
        <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.ink}}>{t('Custom item (optional)')}</Text>
        <Text style={s.sub}>{t('For materials not in the catalogue: quoted price with a named supplier, marked custom for the client.')}</Text>
        <Field label="Custom item name" value={customName} onChangeText={setCustomName} placeholder="Leave blank for none"/>
        <Field label="Supplier name" value={customSupplier} onChangeText={setCustomSupplier} placeholder="Named supplier"/>
        <Field label="Unit price ₦" value={customPrice} onChangeText={setCustomPrice} keyboardType="numeric" placeholder="0"/>
        <Field label="Quantity" value={customQty} onChangeText={setCustomQty} keyboardType="decimal-pad" placeholder="1"/>
        <Field label="Unit" value={customUnit} onChangeText={setCustomUnit} placeholder="piece"/>
      </View>
      <Field label="Job ID (required)" value={jobId} onChangeText={setJobId} placeholder="Funded job you are assigned to" autoCapitalize="none"/>
      <Field label="Delivery fee ₦ (optional)" value={deliveryFee} onChangeText={setDeliveryFee} keyboardType="numeric" placeholder="0"/>
      <Field label="Artisan markup ₦ (optional, max 20% of subtotal)" value={markup} onChangeText={setMarkup} keyboardType="numeric" placeholder="0"/>
      <Field label="Delivery address (optional if the job has one)" value={address} onChangeText={setAddress} placeholder="Delivery address" multiline/>
      <Field label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="Anything the client should know" multiline/>
      <View style={s.card}>
        <Text style={s.sub}>{`Subtotal ${money(subtotal)} • Delivery ${money(fee)} • Markup ${money(mark)}`}</Text>
        <Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.ink,fontSize:18}}>{`Estimated total ${money(total)}`}</Text>
        <Text style={s.sub}>Final total is set by the server from catalogue prices (extra catalogue lines are priced server-side, so the estimate above excludes them). Markup is shown to the client before approval and paid to you only after delivery is confirmed.</Text>
        <Text style={s.sub}>Materials are separate from job fees: the client pays job value + ₦500 platform fee for the job, and artisan commission is 10% of job value (7% on Artiva Pro). This materials total goes into the separate materials escrow; promo codes do not apply.</Text>
      </View>
      <Btn title="Create order for client approval" disabled={busy||item.stock_status==='out_of_stock'} onPress={submit}/>
    </Async>
  </Page>;
}
