import React,{useState} from 'react';
import {Alert} from 'react-native';
import {ListScreen} from '../src/components/list';
import {Btn,Field,Chips,FeeNote} from '../src/components/ui';
import {t} from '../src/lib/i18n';
import {TRADES} from '../src/lib/theme';
import {api} from '../src/lib/api';
export default function MyServices(){
  const [trade,setTrade]=useState('Plumbers'); const [title,setTitle]=useState(''); const [price,setPrice]=useState(''); const [desc,setDesc]=useState('');
  return <ListScreen title="My Services" kind="service" path="/api/catalogue/inbox" empty="No service requests yet">
    <Chips options={TRADES} value={trade} onChange={setTrade}/>
    <Field label="Service title" value={title} onChangeText={setTitle} placeholder="e.g. Leaking pipe repair"/>
    <Field label="Fixed price (₦)" value={price} onChangeText={setPrice} keyboardType="numeric" placeholder="5000"/>
    <Field label="Description" value={desc} onChangeText={setDesc} multiline placeholder="What is included?"/>
    <FeeNote/>
    <Btn title="Publish listing" disabled={!title||!price} onPress={async()=>{try{await api('/api/catalogue',{method:'POST',body:{trade,title,description:desc,priceKobo:Math.round(Number(price)*100)}});Alert.alert(t('Submitted'),t('Your listing follows catalogue review rules.'));}catch(e:any){Alert.alert(t('Could not publish'),e.message);}}}/>
  </ListScreen>;
}
