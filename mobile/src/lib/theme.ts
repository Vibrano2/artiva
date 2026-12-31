export const C = {
  ink:'#0B1F24', teal:'#0E7C86', tealDark:'#0A5E66', tealSoft:'#E0F2F3',
  gold:'#F5B700', dark:'#06222B', darker:'#060915', bg:'#F7FAFA', card:'#FFFFFF',
  muted:'#64748B', line:'#E2E8F0', danger:'#DC2626', green:'#16A34A', amber:'#D97706',
};
export const TRADES = ['Electricians','Plumbers','Carpenters','AC technicians','Generator repairers','Borehole repair technicians','Welders','Tilers','PoP','Aluminium fabricators','Mechanics','Home cleaners','Laundry services','Movers','Gardeners','CCTV installers','Barbers','Hairdressers','Makeup artists','Tailors','Tutors','Nurses','Caregivers','Event photographers','Painters'];
export const naira = (kobo:any) => {
  const n = Number(kobo); if (!Number.isFinite(n)) return '—';
  return '₦' + (n/100).toLocaleString('en-NG',{maximumFractionDigits: n%100?2:0});
};
export const pick = (o:any, keys:string[], fb='') => { for (const k of keys) if (o?.[k]!=null && o[k]!=='') return o[k]; return fb; };
export const asList = (d:any):any[] => Array.isArray(d)?d:(d?.items||d?.results||d?.data||d?.artisans||d?.jobs||d?.quotes||d?.tickets||d?.notifications||d?.transactions||d?.bookings||d?.modules||d?.articles||d?.claims||d?.organizations||d?.plans||d?.orders||d?.services||d?.reviews||d?.messages||d?.invitations||[]);
