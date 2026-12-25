import { auth } from './firebase';
export const API = (process.env.EXPO_PUBLIC_API_URL || 'https://api.myartiva.app').replace(/\/$/,'');
export class ApiError extends Error { status:number; code?:string; constructor(m:string,s:number,c?:string){super(m);this.status=s;this.code=c;} }
export async function api(path:string, opts:{method?:string;body?:any;auth?:boolean}={}):Promise<any>{
  const headers:any={'Content-Type':'application/json'};
  if (opts.auth!==false && auth?.currentUser) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  const ctl=new AbortController(); const t=setTimeout(()=>ctl.abort(),20000);
  try{
    const r=await fetch(API+path,{method:opts.method||'GET',headers,body:opts.body!==undefined?JSON.stringify(opts.body):undefined,signal:ctl.signal});
    const txt=await r.text(); let data:any=null; try{data=txt?JSON.parse(txt):null;}catch{data={message:txt};}
    if(!r.ok) throw new ApiError(data?.message||data?.error||`Request failed (${r.status})`,r.status,data?.code);
    return data;
  } finally { clearTimeout(t); }
}
export const enc = encodeURIComponent;
