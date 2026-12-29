import React,{useState} from 'react';
import {View,Text,Alert} from 'react-native';
import {Stack} from 'expo-router';
import {C,asList,naira} from '../src/lib/theme';
import {s,Page,Async,Empty,useApi,ItemCard,FeeNote,Btn,Field} from '../src/components/ui';
import {api} from '../src/lib/api';
import {t} from '../src/lib/i18n';
export default function Wallet(){
  const st=useApi('/api/wallet/me');
  const hist=useApi('/api/wallet/me/history?limit=20');
  const w=st.data?.data||st.data||{};
  const tx=asList(hist.data?.data?.rows||hist.data?.rows||hist.data);
  const [amount,setAmount]=useState('');
  const [accountNumber,setAccountNumber]=useState('');
  const [bankCode,setBankCode]=useState('');
  const [busy,setBusy]=useState(false);
  const bank=w.bank;
  const saveBank=async()=>{setBusy(true);try{await api('/api/wallet/me/bank-account',{method:'POST',body:{account_number:accountNumber,bank_code:bankCode}});st.reload();}catch(e:any){Alert.alert(t('Wallet credit'),e.message||'Could not save bank');}setBusy(false);};
  const withdraw=async()=>{const n=Number(amount);if(!Number.isFinite(n)||n<=0)return;setBusy(true);try{await api('/api/wallet/me/withdrawals',{method:'POST',body:{amount_kobo:Math.round(n*100),idempotency_key:`${Date.now()}-${Math.round(n*100)}`}});setAmount('');Alert.alert(t('Withdraw'),t('Withdrawal pending approval'));st.reload();hist.reload();}catch(e:any){Alert.alert(t('Withdraw'),e.message||'Could not request withdrawal');}setBusy(false);};
  return <Page state={st}><Stack.Screen options={{title:t('Wallet credit')}}/>
    <View style={{backgroundColor:C.dark,borderRadius:24,padding:22,gap:8,borderLeftWidth:6,borderLeftColor:C.gold}}>
      <Text style={{color:C.gold,fontWeight:'700'}}>{t('Wallet credit')}</Text>
      <Text style={{color:'#fff',fontSize:36,fontWeight:'800'}}>{st.loading?'…':st.err?'—':naira(w.available_kobo??0)}</Text>
      <View style={{flexDirection:'row',gap:10}}>
        <View style={{flex:1,backgroundColor:'rgba(255,255,255,0.12)',borderRadius:14,padding:12}}>
          <Text style={{color:'#99F6E4',fontSize:11,fontWeight:'700'}}>{t('Withdrawable credit')}</Text>
          <Text style={{color:'#fff',fontSize:18,fontWeight:'800'}}>{naira(w.withdrawable_kobo??0)}</Text>
        </View>
        <View style={{flex:1,backgroundColor:'rgba(255,255,255,0.12)',borderRadius:14,padding:12}}>
          <Text style={{color:'#99F6E4',fontSize:11,fontWeight:'700'}}>{t('Spend-only credit')}</Text>
          <Text style={{color:'#fff',fontSize:18,fontWeight:'800'}}>{naira(w.spend_only_kobo??0)}</Text>
        </View>
      </View>
      <Text style={{color:'#CCFBF1'}}>{t('Wallet credit only. You cannot fund this wallet by card or bank transfer.')}</Text>
    </View>
    <View style={[s.card,{gap:10}]}>
      <Text style={s.h2}>{t('Withdraw')}</Text>
      <Text style={s.sub}>{t('Refund, referral and guarantee credit can be withdrawn after admin approval. Promo credit is spend-only.')}</Text>
      {bank?.bank_verified?<>
        <Text style={{fontWeight:'700',color:C.ink}}>{bank.account_name||''} ••••{bank.account_number_last4}</Text>
        <Field label="Amount to withdraw (NGN)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0"/>
        <Btn title="Request withdrawal" disabled={busy||!(w.withdrawable_kobo>0)} onPress={withdraw}/>
      </>:<>
        <Field label="Account number (10 digits)" value={accountNumber} onChangeText={(v:string)=>setAccountNumber(v.replace(/\D/g,''))} keyboardType="number-pad" maxLength={10}/>
        <Field label="Bank code" value={bankCode} onChangeText={setBankCode} keyboardType="number-pad"/>
        <Btn title="Verify and save bank" disabled={busy} onPress={saveBank}/>
      </>}
      {(w.withdrawals||[]).map((x:any)=><Text key={x.id} style={s.sub}>{naira(x.amount_kobo)} · {String(x.status).replace(/_/g,' ')}</Text>)}
    </View>
    <FeeNote/>
    <Text style={s.h2}>{t('Recent Transactions')}</Text>
    <Async state={hist}>{tx.length?tx.map((row:any,i:number)=><ItemCard key={row.id||i} item={{title:row.type,description:`${row.reason||row.source||''} ${naira(row.amount_kobo)}`}}/>):<Empty icon="wallet-outline" title="No transactions yet"/>}</Async>
  </Page>;
}
