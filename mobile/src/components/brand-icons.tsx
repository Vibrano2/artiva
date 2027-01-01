import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';

// Artiva brand icons, hand-authored on one 24x24 grid.
// One stroke weight (1.8), round caps/joins, teal/dark ink from the caller,
// brand-yellow accent used sparingly (star, dot, speed lines from the logo).
// No gradients, no generated artwork. Unknown names fall back to Ionicons
// so long-tail glyphs never break.

const YELLOW = '#F5B700';

// Each icon: stroke paths on the 24 grid. `fill` paths render filled in the
// caller colour; `accent` paths render filled brand yellow.
const ICONS: Record<string, { d: string[]; fill?: string[]; accent?: string[] }> = {
  // Navigation
  home: { d: ['M4 11.5 12 4l8 7.5', 'M6 10v9h12v-9', 'M10 19v-5h4v5'], accent: ['M18.6 3.4l.7 1.7 1.8.2-1.3 1.2.4 1.8-1.6-.9-1.6.9.4-1.8-1.3-1.2 1.8-.2z'] },
  messages: { d: ['M4 5h16v11H9l-5 4z', 'M8 9h8', 'M8 12.5h5'], accent: ['M18.8 3.2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4z'] },
  chat: { d: ['M4 5h16v11H9l-5 4z', 'M8 9h8', 'M8 12.5h5'] },
  post: { d: ['M12 5v14', 'M5 12h14'] },
  bookings: { d: ['M4 8h16v11H4z', 'M9 8V6a3 3 0 0 1 6 0v2', 'M4 13h16', 'm10 16 1.6 1.6L15 14'] },
  briefcase: { d: ['M4 8h16v11H4z', 'M9 8V6a3 3 0 0 1 6 0v2', 'M4 13h16'] },
  profile: { d: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M5 20c1.4-3.4 4-5 7-5s5.6 1.6 7 5'] },
  dashboard: { d: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'] },
  calendar: { d: ['M5 6h14v14H5z', 'M5 10h14', 'M9 4v4', 'M15 4v4'], accent: ['M15.4 14.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z'] },
  wallet: { d: ['M4 7h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z', 'M4 7V6a2 2 0 0 1 2-2h11'], accent: ['M16.4 11.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z'] },
  // Trust and money
  shield: { d: ['M12 3l7 2.5V11c0 4.8-3 8.2-7 10-4-1.8-7-5.2-7-10V5.5z'] },
  verified: { d: ['M12 3l7 2.5V11c0 4.8-3 8.2-7 10-4-1.8-7-5.2-7-10V5.5z', 'm9 11.5 2.2 2.2L15.5 9.5'], accent: ['M18.8 2.6l.6 1.5 1.6.2-1.2 1.1.3 1.6-1.3-.8-1.4.8.3-1.6-1.2-1.1 1.6-.2z'] },
  payment: { d: ['M3 7h18v11H3z', 'M3 10.5h18', 'M7 15h4'] },
  cash: { d: ['M3 7h18v10H3z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'] },
  receipt: { d: ['M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21z', 'M9.5 8h5', 'M9.5 12h5'] },
  lock: { d: ['M6 11h12v9H6z', 'M9 11V8a3 3 0 0 1 6 0v3'], accent: ['M12 14.2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z'] },
  pricetag: { d: ['M4 4h7l9 9-7 7-9-9z'], accent: ['M8 7.2a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z'] },
  gift: { d: ['M4 11h16v9H4z', 'M12 11v9', 'M4 7h16v4H4z', 'M12 7a3 3 0 1 1 3-3c0 2-3 3-3 3z', 'M12 7a3 3 0 1 0-3-3c0 2 3 3 3 3z'] },
  // Places and people
  location: { d: ['M12 21s-6.5-5.4-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z'], accent: ['M12 8.4a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2z'] },
  map: { d: ['M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6z', 'M9 4v14', 'M15 6v14'] },
  people: { d: ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M3.5 20c1-3 3-4.5 5.5-4.5S13.5 17 14.5 20', 'M16 5.2a3.5 3.5 0 0 1 0 6.4', 'M17.5 15.7c1.5.6 2.6 2 3.2 4.3'] },
  business: { d: ['M5 21V5h9v16', 'M14 10h5v11', 'M3 21h18', 'M8 9h2', 'M8 13h2', 'M8 17h2'] },
  storefront: { d: ['M5 10v10h14V10', 'M4 6l1.2-2.5h13.6L20 6c0 1.7-1.3 3-3 3-1.2 0-2.2-.7-2.7-1.7C13.8 8.3 12.9 9 12 9S10.2 8.3 9.7 7.3C9.2 8.3 8.2 9 7 9 5.3 9 4 7.7 4 6z', 'M9.5 20v-5h5v5'] },
  // Everyday UI
  search: { d: ['M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'm15.5 15.5 5 5'] },
  bell: { d: ['M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15z', 'M10 21a2.2 2.2 0 0 0 4 0'], accent: ['M18.8 3.2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4z'] },
  settings: { d: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M12 3v3', 'M12 18v3', 'M3 12h3', 'M18 12h3', 'm5.6 5.6 2.1 2.1', 'm16.3 16.3 2.1 2.1', 'm18.4 5.6-2.1 2.1', 'm7.7 16.3-2.1 2.1'] },
  star: { d: [], fill: ['m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z'] },
  heart: { d: ['M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z'] },
  clock: { d: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3.5 2'] },
  document: { d: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 12h5', 'M10 16h5'] },
  image: { d: ['M4 5h16v14H4z', 'm4 16 5-5 3.5 3.5L16 11l4 4'], accent: ['M9 7.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z'] },
  camera: { d: ['M4 8h3l2-2.5h6L17 8h3v11H4z', 'M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'] },
  help: { d: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M9.5 9.5A2.5 2.5 0 1 1 12 12.5V14'], accent: ['M12 16.4a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6z'] },
  alert: { d: ['M12 4 2.8 20h18.4z', 'M12 10v4.5'], accent: ['M12 16.8a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z'] },
  check: { d: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'm8.5 12.5 2.5 2.5 4.5-5'] },
  pencil: { d: ['M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z', 'm14.5 6.5 3 3'] },
  sliders: { d: ['M5 7h9', 'M18 7h1', 'M5 12h3', 'M12 12h7', 'M5 17h11', 'M20 17h-1'], accent: ['M16 5.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z', 'M10 10.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z', 'M18 15.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z'] },
  chart: { d: ['M4 20V10', 'M10 20V4', 'M16 20v-8', 'M21 20H3'] },
  ribbon: { d: ['M12 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z', 'm9 13.5-1.8 7L12 18l4.8 2.5L15 13.5'] },
  school: { d: ['m12 5 10 4.5L12 14 2 9.5z', 'M6.5 11.5V16c0 1.7 2.5 3 5.5 3s5.5-1.3 5.5-3v-4.5', 'M22 9.5V15'] },
  book: { d: ['M5 4h13v16H5z', 'M5 4v16', 'M9 8h5'] },
  cube: { d: ['m12 3 8 4.5v9L12 21l-8-4.5v-9z', 'm4 7.5 8 4.5 8-4.5', 'M12 12v9'] },
  repeat: { d: ['M5 9a7 7 0 0 1 12-3l2 2', 'M19 4v4h-4', 'M19 15a7 7 0 0 1-12 3l-2-2', 'M5 20v-4h4'] },
  send: { d: ['M21 3 10.5 13.5', 'M21 3l-6.8 18-3.7-7.5L3 9.8z'] },
  offline: { d: ['M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 8.5 4.2 4.2 0 0 1 17.5 17', 'm4 4 16 16'] },
  wrench: { d: ['M15.5 6.5a4.5 4.5 0 0 1 5.6-4.4L18 5.2l1.8 2.6 3.2-.6a4.5 4.5 0 0 1-5.9 4.3L8 20.6a2.2 2.2 0 0 1-3.1-3.1l9-9a4.5 4.5 0 0 1 1.6-2z'] },
  // Trades (home/explore categories)
  bolt: { d: [], fill: ['M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z'], accent: ['M4 18.5h4', 'M3 21h3'] },
  drop: { d: ['M12 3.5s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z'] },
  hammer: { d: ['m13.5 4.5 6 6', 'M15 3l6 6-2.5 2.5-6-6z', 'm12.5 8.5-8.6 8.6a2 2 0 0 0 2.8 2.8l8.6-8.6'] },
  snow: { d: ['M12 3v18', 'm5 7 14 10', 'm19 7L5 17', 'm9 5 3 3 3-3', 'm9 19 3-3 3 3'] },
  power: { d: ['M12 3v8', 'M6.3 6.5a8 8 0 1 0 11.4 0'] },
  borehole: { d: ['M12 3.5s5 5.5 5 9.2a5 5 0 0 1-10 0C7 9 12 3.5 12 3.5z', 'M4 20.5h16', 'M7 17.5h10'] },
  flame: { d: ['M12 3s5.5 4.8 5.5 10a5.5 5.5 0 0 1-11 0C6.5 9.5 9 7.5 10 5c.8 1.6 1.8 2.4 3 2.6C12.6 5.9 12.2 4.4 12 3z'] },
  tiles: { d: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'] },
  layers: { d: ['m12 4 9 4.5-9 4.5-9-4.5z', 'm3.5 12.5 8.5 4.2 8.5-4.2', 'm3.5 16.5 8.5 4.2 8.5-4.2'] },
  window: { d: ['M5 4h14v16H5z', 'M12 4v16', 'M5 12h14'] },
  car: { d: ['M4 16l1.6-6A2 2 0 0 1 7.5 8.5h9a2 2 0 0 1 1.9 1.5L20 16', 'M3.5 16h17v4h-2.5', 'M6 20H3.5v-4', 'M7.5 17.8a1.4 1.4 0 1 1 0 .1', 'M16.5 17.8a1.4 1.4 0 1 1 0 .1'] },
  sparkles: { d: ['M11 4l1.4 4.6L17 10l-4.6 1.4L11 16l-1.4-4.6L5 10l4.6-1.4z'], accent: ['M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z'] },
  shirt: { d: ['m8.5 4-4.5 3 2 4 2-1v10h8V10l2 1 2-4-4.5-3a3.5 3.5 0 0 1-7 0z'] },
  leaf: { d: ['M5 19C5 10 11 4.5 20 4c.5 9-4.5 15-13.5 15', 'M5 19c2-6 6-10 11-12'] },
  scissors: { d: ['M6 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M6 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M8 7.5 20 19', 'M8 16.5 20 5'] },
  palette: { d: ['M12 21a9 9 0 1 1 9-9c0 2.5-2 3.5-4 3.5h-2a2.5 2.5 0 0 0-2 4c.6.5.2 1.5-1 1.5z'], accent: ['M7.5 9.4a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8z', 'M12 6.4a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8z'] },
  medkit: { d: ['M4 8h16v12H4z', 'M9 8V6a3 3 0 0 1 6 0v2', 'M12 11.5v6', 'M9 14.5h6'] },
  truck: { d: ['M3 7h11v10H3z', 'M14 10h4l3 3v4h-7', 'M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M17.5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'] },
};

// Ionicons names already used across the app map onto the brand set.
const ALIAS: Record<string, string> = {
  'home-outline': 'home', 'chatbubbles-outline': 'messages', 'chatbubble-outline': 'chat',
  'add-circle-outline': 'post', add: 'post', 'briefcase-outline': 'briefcase',
  'person-outline': 'profile', 'speedometer-outline': 'dashboard', 'calendar-outline': 'calendar',
  'wallet-outline': 'wallet', 'shield-checkmark-outline': 'verified', 'shield-checkmark': 'verified',
  'shield-outline': 'shield', 'card-outline': 'payment', 'cash-outline': 'cash',
  'receipt-outline': 'receipt', 'lock-closed-outline': 'lock', 'pricetag-outline': 'pricetag',
  'pricetags-outline': 'pricetag', 'gift-outline': 'gift', 'location-outline': 'location',
  'map-outline': 'map', 'people-outline': 'people', 'business-outline': 'business',
  'storefront-outline': 'storefront', 'search-outline': 'search', 'notifications-outline': 'bell',
  'settings-outline': 'settings', 'star-outline': 'star', star: 'star', 'heart-outline': 'heart',
  'time-outline': 'clock', 'document-text-outline': 'document', 'document-attach-outline': 'document',
  'image-outline': 'image', 'images-outline': 'image', 'camera-outline': 'camera',
  'videocam-outline': 'camera', 'help-buoy-outline': 'help', 'help-circle-outline': 'help',
  'alert-circle-outline': 'alert', 'checkmark-circle': 'check', 'checkmark-circle-outline': 'check',
  checkmark: 'check', 'create-outline': 'pencil', 'options-outline': 'sliders',
  'stats-chart-outline': 'chart', 'ribbon-outline': 'ribbon', 'school-outline': 'school',
  'book-outline': 'book', 'cube-outline': 'cube', 'repeat-outline': 'repeat', send: 'send',
  'cloud-offline-outline': 'offline', 'construct-outline': 'wrench', 'flash-outline': 'bolt',
  'water-outline': 'drop', 'hammer-outline': 'hammer', 'snow-outline': 'snow',
  'power-outline': 'power', 'flame-outline': 'flame', 'grid-outline': 'tiles',
  'layers-outline': 'layers', 'car-outline': 'car', 'sparkles-outline': 'sparkles',
  'shirt-outline': 'shirt', 'leaf-outline': 'leaf', 'cut-outline': 'scissors',
  'color-palette-outline': 'palette', 'color-fill-outline': 'palette', 'medkit-outline': 'medkit',
  'phone-portrait-outline': 'profile', 'flask-outline': 'star',
};

export const BRAND_ICON_NAMES = Object.keys(ICONS);

export function BrandIcon({ name, size = 24, color = '#0E3B40' }: { name: string; size?: number; color?: string }) {
  const key = ICONS[name] ? name : ALIAS[name];
  const icon = key ? ICONS[key] : null;
  if (!icon) return <Ionicons name={name as any} size={size} color={color} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden>
      {icon.d.map((d, i) => (
        <Path key={`s${i}`} d={d} fill="none" stroke={color} strokeWidth={1.8}
          strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {(icon.fill || []).map((d, i) => <Path key={`f${i}`} d={d} fill={color} />)}
      {(icon.accent || []).map((d, i) => <Path key={`a${i}`} d={d} fill={YELLOW} />)}
    </Svg>
  );
}
