import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Alert,Pressable,Linking} from 'react-native';
import {Stack,router} from 'expo-router';
import {C,asList,naira} from '../../src/lib/theme';
import {s,Page,Async,Empty,useApi,FeeNote,Btn,Field,StatusChip} from '../../src/components/ui';
import {TransactionCard} from '../../src/components/cards';
import {api} from '../../src/lib/api';
import {t} from '../../src/lib/i18n';
export default function Wallet(){
  const st=useApi('/api/wallet/me');
  const hist=useApi('/api/wallet/me/history?limit=20');
  const w=st.data?.data||st.data||{};
  const tx=asList(hist.data?.data?.rows||hist.data?.rows||hist.data);
  const [amount,setAmount]=useState('');
  const [fundAmount,setFundAmount]=useState('');
  const [accountNumber,setAccountNumber]=useState('');
  const [bankCode,setBankCode]=useState('');
  const [bankQuery,setBankQuery]=useState('');
  const [accountName,setAccountName]=useState('');
  const [bankConfirmed,setBankConfirmed]=useState(false);
  const [nameError,setNameError]=useState('');
  const [checkingName,setCheckingName]=useState(false);
  const resolveAttempt=useRef('');
  const [resolveRetry,setResolveRetry]=useState(0);
  const banksSt=useApi('/api/payments/banks');
  const banks=asList(banksSt.data?.data?.banks||banksSt.data?.banks||banksSt.data).filter((b:any)=>String(b.name||'').toLowerCase().includes(bankQuery.trim().toLowerCase())).slice(0,8);
  const [busy,setBusy]=useState(false);
  const bank=w.bank;
  useEffect(()=>{if(!/^\d{10}$/.test(accountNumber)||!bankCode||accountName)return;const key=`${accountNumber}:${bankCode}`;if(resolveAttempt.current===key)return;resolveAttempt.current=key;setCheckingName(true);setNameError('');api('/api/payments/resolve-account',{method:'POST',body:{account_number:accountNumber,bank_code:bankCode}}).then((r:any)=>{const name=(r?.data||r)?.account_name;if(!name)throw new Error(t('Account name could not be verified. Check the account number and bank, then try again.'));setAccountName(name);setBankConfirmed(false);}).catch((e:any)=>setNameError(e.message||t('Account name could not be verified.'))).finally(()=>setCheckingName(false));},[accountNumber,bankCode,accountName,resolveRetry]);
  const bankReady=/^\d{10}$/.test(accountNumber)&&!!bankCode&&!!accountName&&bankConfirmed;
  const saveBank=async()=>{setBusy(true);try{await api('/api/wallet/me/bank-account',{method:'POST',body:{account_number:accountNumber,bank_code:bankCode}});st.reload();}catch(e:any){Alert.alert(t('Wallet credit'),e.message||t('Could not save bank'));}setBusy(false);};
  const fund=async()=>{const n=Number(fundAmount);if(!Number.isFinite(n)||n<100){Alert.alert(t('Fund wallet'),t('Minimum deposit is NGN 100.'));return;}setBusy(true);try{const r=await api('/api/wallet/me/deposits',{method:'POST',body:{amount_kobo:Math.round(n*100),idempotency_key:`${Date.now()}-${Math.round(n*100)}`}});const url=(r?.data?.deposit||r?.deposit||{}).authorization_url;if(url)await Linking.openURL(url);else Alert.alert(t('Fund wallet'),t('Checkout could not be started.'));}catch(e:any){Alert.alert(t('Fund wallet'),e.message||t('Could not start deposit'));}setBusy(false);};
  const withdraw=async()=>{const n=Number(amount);if(!Number.isFinite(n)||n<=0)return;setBusy(true);try{await api('/api/wallet/me/withdrawals',{method:'POST',body:{amount_kobo:Math.round(n*100),idempotency_key:`${Date.now()}-${Math.round(n*100)}`}});setAmount('');Alert.alert(t('Withdraw'),t('Withdrawal pending approval'));st.reload();hist.reload();}catch(e:any){Alert.alert(t('Withdraw'),e.message||t('Could not request withdrawal'));}setBusy(false);};
  return <Page state={st}><Stack.Screen options={{title:t('Wallet credit')}}/>
    <View style={{backgroundColor:C.dark,borderRadius:24,padding:22,gap:8,borderLeftWidth:6,borderLeftColor:C.gold}}>
      <Text style={{color:C.gold,fontWeight:'700'}}>{t('Wallet credit')}</Text>
      <Text style={{color:'#fff',fontSize:36,fontWeight:'800'}}>{st.loading?'…':st.err?'—':naira(w.available_kobo??0)}</Text>
      <View style={{flexDirection:'row',gap:10}}>
        <View style={{flex:1,backgroundColor:'rgba(255,255,255,0.12)',borderRadius:14,padding:12}}>
          <Text style={{color:C.gold,fontSize:11,fontWeight:'700'}}>{t('Withdrawable credit')}</Text>
          <Text style={{color:'#fff',fontSize:18,fontWeight:'800'}}>{naira(w.withdrawable_kobo??0)}</Text>
        </View>
        <View style={{flex:1,backgroundColor:'rgba(255,255,255,0.12)',borderRadius:14,padding:12}}>
          <Text style={{color:C.gold,fontSize:11,fontWeight:'700'}}>{t('Spend-only credit')}</Text>
          <Text style={{color:'#fff',fontSize:18,fontWeight:'800'}}>{naira(w.spend_only_kobo??0)}</Text>
        </View>
      </View>
      <Text style={{color:C.onDarkMuted}}>{t('Refund, referral and guarantee credit can be withdrawn after admin approval. Promo credit is spend-only.')}</Text>
    </View>
    <View style={[s.card,{gap:10,borderTopWidth:6,borderTopColor:C.gold}]}>
      <Text style={s.h2}>{t('Fund wallet')}</Text>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{[1000,5000,10000,20000,50000].map((n)=><Pressable key={n} onPress={()=>setFundAmount(String(n))} style={{paddingHorizontal:12,paddingVertical:10,borderRadius:999,borderWidth:1,borderColor:fundAmount===String(n)?C.gold:C.line,backgroundColor:fundAmount===String(n)?C.gold:C.tealSoft}}><Text style={{fontWeight:'800',color:C.ink}}>NGN {n.toLocaleString()}</Text></Pressable>)}</View>
      <Field label="Amount to add (NGN)" value={fundAmount} onChangeText={setFundAmount} keyboardType="decimal-pad" placeholder="0"/>
      <Btn title="Add money" disabled={busy} onPress={fund}/>
    </View>
    <View style={[s.card,{gap:10}]}>
      <Text style={s.h2}>{t('Withdraw')}</Text>
      <View style={{backgroundColor:C.goldSoft,borderRadius:12,padding:12}}>
        <Text style={{color:C.ink,fontWeight:'700'}}>{t('Payouts are currently paused')}</Text>
        <Text style={{color:C.ink}}>{t('Bank payouts cannot be sent yet while our payment account is being upgraded. You can still request a withdrawal and it will stay pending, but no money will reach your bank until payouts resume. Your balance stays safe in your wallet.')}</Text>
      </View>
      <Text style={s.sub}>{t('Refund, referral and guarantee credit can be withdrawn after admin approval. Promo credit is spend-only.')}</Text>
      {bank?.bank_verified?<>
        <Text style={{fontWeight:'700',color:C.ink}}>{bank.account_name||''}{bank.bank_name?` · ${bank.bank_name}`:''} ••••{bank.account_number_last4}</Text>
        <Field label="Amount to withdraw (NGN)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0"/>
        <Btn title="Request withdrawal" disabled={busy||!(w.withdrawable_kobo>0)} onPress={withdraw}/>
      </>:<>
        <Field label="Account number (10 digits)" value={accountNumber} onChangeText={(v:string)=>{setAccountNumber(v.replace(/\D/g,'').slice(0,10));setAccountName('');setBankConfirmed(false);}} keyboardType="number-pad" maxLength={10}/>
        <Field label="Account name" value={accountName} editable={false} placeholder={checkingName?t('Checking account name...'):t('Fills in after you choose your bank')}/>
        <Text style={s.sub}>{checkingName?t('Checking account name...'):t('Enter account number, then choose your bank. Your account name fills in automatically.')}</Text>
        {nameError?<><Text style={{color:C.danger,fontSize:12}}>{nameError}</Text><Pressable onPress={()=>{resolveAttempt.current='';setNameError('');setAccountName('');setResolveRetry((n:number)=>n+1);}}><Text style={{color:C.teal,fontWeight:'800'}}>Try again</Text></Pressable></>:null}
        {accountName?<Pressable onPress={()=>setBankConfirmed((v:boolean)=>!v)} style={{flexDirection:'row',gap:8,alignItems:'center'}}><View style={{width:22,height:22,borderRadius:6,borderWidth:2,borderColor:C.teal,backgroundColor:bankConfirmed?C.teal:'#fff',alignItems:'center',justifyContent:'center'}}>{bankConfirmed?<Text style={{color:'#fff',fontWeight:'900'}}>✓</Text>:null}</View><Text style={{fontWeight:'700',color:C.ink}}>This account name is correct</Text></Pressable>:null}
        <Field label="Bank" placeholder="Search bank name" value={bankQuery} onChangeText={setBankQuery}/>
        {banks.map((b:any)=><Pressable key={b.code} onPress={()=>{setBankCode(String(b.code));setAccountName('');setBankConfirmed(false);}} style={{padding:12,borderRadius:12,borderWidth:1,borderColor:String(bankCode)===String(b.code)?C.gold:C.line,backgroundColor:String(bankCode)===String(b.code)?C.goldSoft:'#fff'}}><Text style={{fontWeight:'700',color:C.ink}}>{b.name}</Text></Pressable>)}
        <Btn title="Verify and save bank" disabled={busy||!bankReady} onPress={saveBank}/>
      </>}
      {(w.withdrawals||[]).map((x:any)=><Pressable key={x.id} accessibilityRole="button" onPress={()=>router.push({pathname:'/wallet-detail',params:{type:'withdrawal',id:x.id}} as any)} style={[s.row,{justifyContent:'space-between'}]}><Text style={s.sub}>{naira(x.amount_kobo)}</Text><StatusChip status={x.status}/></Pressable>)}
    </View>
    <FeeNote/>
    <Text style={s.h2}>{t('Recent Transactions')}</Text>
    <Async state={hist}>{tx.length?tx.map((row:any,i:number)=><Pressable key={row.id||i} accessibilityRole="button" onPress={()=>row.id&&router.push({pathname:'/wallet-detail',params:{type:'transaction',id:row.id}} as any)}><TransactionCard item={row}/></Pressable>):<Empty icon="wallet-outline" title="No transactions yet"/>}</Async>
  </Page>;
}
