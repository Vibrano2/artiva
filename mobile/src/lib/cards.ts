// Pure card formatters: real API fields only. Missing data stays honest
// (null / "No reviews yet" / "Stock unknown"), never invented.
export const num = (v:any):number|null => { const n=Number(v); return Number.isFinite(n)?n:null; };
export const firstNum = (o:any,keys:string[]):number|null => { for(const k of keys){ const n=num(o?.[k]); if(n!=null) return n; } return null; };
export const statusLabel = (v:any):string => String(v??'').replace(/[_-]+/g,' ').trim().replace(/\b\w/g,c=>c.toUpperCase());
export type Tone='teal'|'gold'|'green'|'red'|'muted';
export function statusTone(v:any):Tone{
  const s=String(v??'').toLowerCase();
  if(/(complete|released|paid|approved|verified|active|delivered|funded|success|passed|in_stock|available|resolved|closed)/.test(s)) return 'green';
  if(/(cancel|reject|fail|disput|expired|declined|suspended|out_of_stock|refunded|overdue)/.test(s)) return 'red';
  if(/(pending|waiting|awaiting|review|progress|en_route|arrived|matched|open|low_stock|held|unread)/.test(s)) return 'gold';
  if(/(quote|booked|scheduled|new|invited)/.test(s)) return 'teal';
  return 'muted';
}
export function fmtDate(v:any):string{
  if(v==null||v==='') return '';
  const ms = typeof v==='object' && v?.seconds!=null ? v.seconds*1000
    : typeof v==='object' && typeof v?.toDate==='function' ? v.toDate().getTime()
    : new Date(v).getTime();
  if(!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric',timeZone:'Africa/Lagos'});
}
export function fmtDateTime(v:any):string{
  const d=fmtDate(v); if(!d) return '';
  const ms = typeof v==='object' && v?.seconds!=null ? v.seconds*1000 : new Date(v).getTime();
  const time=new Date(ms).toLocaleTimeString('en-NG',{hour:'numeric',minute:'2-digit',timeZone:'Africa/Lagos'});
  return `${d}, ${time}`;
}
export function ratingOf(o:any):number|null{
  const r=firstNum(o,['rating','average_rating','avg_rating','rating_average']);
  return r!=null && r>0 ? Math.min(5,r) : null;
}
export function reviewCountOf(o:any):number|null{
  return firstNum(o,['review_count','reviewCount','reviews_count','total_reviews']);
}
export function jobsDoneOf(o:any):number|null{
  return firstNum(o,['completed_jobs','completedJobs','jobs_done','jobsDone','jobs_completed']);
}
// Distance only from a real backend distance field. Coordinates alone are
// not shown as distance without the viewer's own location.
export function distanceText(o:any):string{
  const km=firstNum(o,['distance_km','distanceKm']);
  if(km!=null && km>=0) return km<1 ? `${Math.round(km*1000)} m away` : `${km.toFixed(km<10?1:0)} km away`;
  const m=firstNum(o,['distance_m','distanceMeters']);
  if(m!=null && m>=0) return m<1000 ? `${Math.round(m)} m away` : `${(m/1000).toFixed(1)} km away`;
  return '';
}
export function areaText(o:any):string{
  const loc=o?.location_details||o?.location;
  if(loc&&typeof loc==='object') return [loc.area,loc.city,loc.state].filter(Boolean).join(', ');
  if(typeof loc==='string'&&loc) return loc;
  return [o?.area,o?.city,o?.state].filter(Boolean).join(', ');
}
export function priceKoboOf(o:any):number|null{
  const k=firstNum(o,['base_price_kobo','price_kobo','priceKobo','amount_kobo','total_kobo']);
  if(k!=null) return k;
  const n=firstNum(o,['price','amount','budget','total']);
  return n!=null ? Math.round(n*100) : null;
}
export function durationText(o:any):string{
  const m=firstNum(o,['duration_minutes','durationMinutes','estimated_duration_minutes','duration_mins']);
  if(m!=null&&m>0) return m<60?`${m} min`:m%60===0?`${m/60} hr`:`${Math.floor(m/60)} hr ${m%60} min`;
  const d=o?.duration; return typeof d==='string'&&d?d:'';
}
export function stockText(o:any):string{
  const s=String(o?.stock_status||o?.stockStatus||'').toLowerCase();
  if(s==='in_stock') return 'In stock';
  if(s==='low_stock') return 'Low stock';
  if(s==='out_of_stock') return 'Out of stock';
  const q=firstNum(o,['stock_quantity','stock','quantity_available']);
  if(q!=null) return q>0?`${q} in stock`:'Out of stock';
  return 'Stock unknown';
}
export function progressOf(o:any):number|null{
  const p=firstNum(o,['progress_percent','progressPercent','percent_complete','completion_percent']);
  if(p!=null) return Math.max(0,Math.min(100,Math.round(p)));
  const done=firstNum(o,['lessons_completed','completed_lessons','completed_count']);
  const total=firstNum(o,['lessons_total','total_lessons','lesson_count','modules_total','total_modules']);
  if(done!=null&&total!=null&&total>0) return Math.max(0,Math.min(100,Math.round(done/total*100)));
  if(o?.completed===true||o?.is_completed===true||String(o?.status||'').toLowerCase()==='completed') return 100;
  return null;
}
export function quoteVsBudget(quoteKobo:number|null,budgetKobo:number|null):string{
  if(quoteKobo==null||budgetKobo==null||budgetKobo<=0) return '';
  const pct=Math.round((quoteKobo-budgetKobo)/budgetKobo*100);
  if(pct===0) return 'Same as budget';
  return pct>0?`${pct}% above budget`:`${Math.abs(pct)}% below budget`;
}
export function starsText(rating:any):string{
  const r=num(rating); if(r==null||r<=0) return '';
  const full=Math.round(Math.min(5,r));
  return '★'.repeat(full)+'☆'.repeat(5-full);
}
export function errorKind(err:any):'session'|'offline'|'server'|'other'{
  const status=Number(err?.status);
  if(status===401||status===403) return 'session';
  if(status>=500) return 'server';
  const msg=String(err?.message||err||'').toLowerCase();
  if(/network|offline|fetch|abort|timeout|timed out/.test(msg)) return 'offline';
  return 'other';
}
