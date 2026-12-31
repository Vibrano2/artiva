// Mockup palette (owner-uploaded mockups, sampled 2026-12-31): deep teal
// near-black ground, primary teal, white cards on pale ground, brand
// yellow #F5B700. No gradients. Semantic red/green are status only.
export const C = {
  ink:'#0B1F2A', teal:'#03737F', tealDark:'#0D6F7A', tealDeep:'#02505A', tealSoft:'#E7F2F3',
  gold:'#F5B700', goldSoft:'#FFF3D1', dark:'#091F25', darker:'#01222D', bg:'#F2F7F8', card:'#FFFFFF',
  muted:'#5F6E73', line:'#DCE8EA', danger:'#DC2626', green:'#16A34A', amber:'#B45309',
  onDark:'#FFFFFF', onDarkMuted:'#B9D2D6', skeleton:'#DCE8EA',
};
export const TRADES = ['Electricians','Plumbers','Carpenters','AC technicians','Generator repairers','Borehole repair technicians','Welders','Tilers','PoP','Aluminium fabricators','Mechanics','Home cleaners','Laundry services','Movers','Gardeners','CCTV installers','Barbers','Hairdressers','Makeup artists','Tailors','Tutors','Nurses','Caregivers','Event photographers','Painters'];
export const naira = (kobo:any) => {
  const n = Number(kobo); if (!Number.isFinite(n)) return '—';
  return '₦' + (n/100).toLocaleString('en-NG',{maximumFractionDigits: n%100?2:0});
};
export const pick = (o:any, keys:string[], fb='') => { for (const k of keys) if (o?.[k]!=null && o[k]!=='') return o[k]; return fb; };
export const asList = (d:any):any[] => Array.isArray(d)?d:(d?.items||d?.results||d?.data||d?.artisans||d?.jobs||d?.quotes||d?.tickets||d?.notifications||d?.transactions||d?.bookings||d?.modules||d?.articles||d?.claims||d?.organizations||d?.plans||d?.orders||d?.services||d?.reviews||d?.messages||d?.invitations||[]);
