// Website brand (src/index.css + tailwind.config.js), matched 2027-01-01:
// primary teal #147A84, navy #0E3B40, dark ground #06151F, pale bg
// #F4F8F8, white cards, brand yellow #F5B700, wordmark teal #16D4C6.
// Solid colours only, no gradients. Semantic red/green are status only.
export const C = {
  ink:'#0E3B40', teal:'#147A84', tealDark:'#0E5C63', tealDeep:'#0E3B40', tealSoft:'#E8F5F6',
  // Brand yellow #F5B700 (never a gold/metallic treatment). `gold` stays as
  // the legacy key name existing screens use; `yellow` is the same colour.
  gold:'#F5B700', yellow:'#F5B700', goldSoft:'#FFF3D1', yellowSoft:'#FFF3D1',
  dark:'#06151F', darker:'#06151F', darkSurface:'#0E242B',
  bg:'#F4F8F8', card:'#FFFFFF', wordmark:'#16D4C6',
  muted:'#5B6B7F', line:'#E2E8F0', danger:'#D32F2F', green:'#2E7D32', amber:'#B45309',
  onDark:'#FFFFFF', onDarkMuted:'#B9D2D6', skeleton:'#E2E8F0',
  // Premium layer tints: solid, flat, all in the teal/yellow family.
  tealTint:'#D7EEF0', tealMist:'#EFF7F7', tealRing:'#9FD3D8',
  yellowTint:'#FFE9A8', yellowMist:'#FFF9E8',
  darkTeal:'#0A2E33', heroTeal:'#0C454C', heroRing:'#1B6B74', heroDot:'#155E66',
  inkSoft:'#33555B', lineSoft:'#EDF3F3',
};
// Varied solid tints for icon tiles (teal/yellow family only, no rainbow).
export const TINTS = [
  {bg:'#E8F5F6', fg:'#0E5C63'}, {bg:'#FFF3D1', fg:'#0E3B40'},
  {bg:'#D7EEF0', fg:'#0E3B40'}, {bg:'#FFF9E8', fg:'#8A6400'},
  {bg:'#E3F2F1', fg:'#147A84'}, {bg:'#FFE9A8', fg:'#0E3B40'},
];
export const tintFor = (seed:any) => {
  const str = String(seed ?? 'artiva'); let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return TINTS[h % TINTS.length];
};
// Website fonts: Outfit for headings/wordmark, Plus Jakarta Sans for body.
export const F = {
  heading:'Outfit-ExtraBold', headingBold:'Outfit-Bold', headingSemi:'Outfit-SemiBold',
  body:'PlusJakartaSans-Regular', medium:'PlusJakartaSans-Medium',
  semi:'PlusJakartaSans-SemiBold', bold:'PlusJakartaSans-Bold', extra:'PlusJakartaSans-ExtraBold',
};
// Website radius/shadow scale: cards rounded-2xl/3xl, buttons/inputs
// rounded-xl/2xl, chips pill, card shadow rgba(14,59,64,.08).
export const R = { card:20, btn:14, input:12, chip:999, badge:8, hero:26, tile:16, pill:999 };
export const SHADOW = { shadowColor:'#0E3B40', shadowOpacity:0.08, shadowRadius:12, shadowOffset:{width:0,height:2}, elevation:2 };
// Layered premium shadows: soft wide halo under a tighter contact shadow.
// RN takes one shadow per view, so PremiumCard stacks two views with these.
export const SHADOW_SOFT = { shadowColor:'#0E3B40', shadowOpacity:0.10, shadowRadius:22, shadowOffset:{width:0,height:8}, elevation:3 };
export const SHADOW_LIFT = { shadowColor:'#06151F', shadowOpacity:0.16, shadowRadius:14, shadowOffset:{width:0,height:6}, elevation:6 };
export const SHADOW_YELLOW = { shadowColor:'#F5B700', shadowOpacity:0.35, shadowRadius:12, shadowOffset:{width:0,height:5}, elevation:6 };
export const TRADES = ['Electricians','Plumbers','Carpenters','AC technicians','Generator repairers','Borehole repair technicians','Welders','Tilers','PoP','Aluminium fabricators','Mechanics','Home cleaners','Laundry services','Movers','Gardeners','CCTV installers','Barbers','Hairdressers','Makeup artists','Tailors','Tutors','Nurses','Caregivers','Event photographers','Painters'];
export const naira = (kobo:any) => {
  const n = Number(kobo); if (!Number.isFinite(n)) return '—';
  return '₦' + (n/100).toLocaleString('en-NG',{maximumFractionDigits: n%100?2:0});
};
export const pick = (o:any, keys:string[], fb='') => { for (const k of keys) if (o?.[k]!=null && o[k]!=='') return o[k]; return fb; };
export const asList = (d:any):any[] => Array.isArray(d)?d:(d?.items||d?.results||d?.data||d?.artisans||d?.jobs||d?.quotes||d?.tickets||d?.notifications||d?.transactions||d?.bookings||d?.modules||d?.articles||d?.claims||d?.organizations||d?.plans||d?.orders||d?.services||d?.reviews||d?.messages||d?.invitations||[]);
