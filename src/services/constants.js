// Single trade taxonomy for the whole frontend. The canonical values are the
// human-readable trade names already sent to the backend by PostJob and the
// artisan signup flow (e.g. "Plumbers", "Electricians"). TradeServicesMap is
// keyed by exactly the same values as ALL_TRADES so filtering, job posting,
// and the artisan services list can never drift apart again. The backend
// normalizes defensively, but the frontend must only ever send these values.
export const TRADE_CATEGORIES = {
  HOME_MAINTENANCE_REPAIR: [
    'Electricians',
    'Plumbers',
    'Carpenters',
    'AC technicians',
    'Generator repairers',
    'Borehole repair technicians',
    'Welders',
    'Tilers',
    'PoP',
    'Aluminium fabricators'
  ],
  VEHICLE: [
    'Mechanics'
  ],
  HOME_SERVICES: [
    'Home cleaners',
    'Laundry services',
    'Movers',
    'Gardeners',
    'CCTV installers'
  ],
  PERSONAL_CARE: [
    'Barbers',
    'Hairdressers',
    'Makeup artists',
    'Tailors'
  ],
  PROFESSIONAL_CARE: [
    'Tutors',
    'Nurses',
    'Caregivers'
  ],
  EVENTS: [
    'Event photographers',
    'Painters'
  ]
};

export const ALL_TRADES = [
  ...TRADE_CATEGORIES.HOME_MAINTENANCE_REPAIR,
  ...TRADE_CATEGORIES.VEHICLE,
  ...TRADE_CATEGORIES.HOME_SERVICES,
  ...TRADE_CATEGORIES.PERSONAL_CARE,
  ...TRADE_CATEGORIES.PROFESSIONAL_CARE,
  ...TRADE_CATEGORIES.EVENTS
];

// User-selected location only: never default a signup to a city or area.
// Searchable city list (datalist) plus free-text area in LocationFields.
export const NIGERIAN_CITIES = [
  'Abuja', 'Lagos', 'Port Harcourt', 'Ibadan', 'Kano', 'Kaduna', 'Benin City',
  'Enugu', 'Jos', 'Ilorin', 'Abeokuta', 'Owerri', 'Uyo', 'Calabar', 'Warri',
  'Onitsha', 'Aba', 'Maiduguri', 'Zaria', 'Akure', 'Osogbo', 'Ado Ekiti',
  'Ikeja', 'Lekki', 'Ikorodu', 'Asaba', 'Awka', 'Bauchi', 'Gombe', 'Yola',
  'Minna', 'Lokoja', 'Makurdi', 'Sokoto', 'Katsina', 'Dutse', 'Birnin Kebbi',
  'Gusau', 'Jalingo', 'Damaturu', 'Lafia', 'Umuahia', 'Abakaliki', 'Yenagoa',
];

export function userLocationText(location) {
  if (!location || typeof location !== 'object') return '';
  return [location.area, location.city].map((v) => String(v || '').trim()).filter(Boolean).join(', ');
}

// Keyed by every value in ALL_TRADES (and nothing else).
export const TradeServicesMap = {
  'Electricians': ['Inverter & Solar Setup', 'Meter Installation', 'Wiring & Fault Repair'],
  'Plumbers': ['Leak Repair', 'Pipe Installation', 'Drain Unblocking'],
  'Carpenters': ['Cabinet Repair', 'Door Lock Fitting', 'Furniture Repair'],
  'AC technicians': ['Gas Refilling', 'AC Cleaning & Servicing', 'AC Installation'],
  'Generator repairers': ['Engine Servicing', 'Oil Change & Tuning', 'Generator Repair'],
  'Borehole repair technicians': ['Pump Repair', 'Borehole Flushing', 'Water Treatment Setup'],
  'Welders': ['Gate & Fence Welding', 'Metal Fabrication', 'Welding Repairs'],
  'Tilers': ['Floor Tiling', 'Wall Tiling', 'Tile Repair'],
  'PoP': ['PoP Ceiling Installation', 'PoP Ceiling Repair', 'Wall Screeding'],
  'Aluminium fabricators': ['Window Fabrication', 'Door Fabrication', 'Aluminium Repairs'],
  'Mechanics': ['Engine Diagnostics', 'Brake Service', 'General Car Repair'],
  'Home cleaners': ['Deep Cleaning', 'Regular House Cleaning', 'Move-in / Move-out Cleaning'],
  'Laundry services': ['Wash & Fold', 'Ironing', 'Dry Cleaning'],
  'Movers': ['House Moving', 'Office Moving', 'Furniture Moving'],
  'Gardeners': ['Lawn Care', 'Hedge Trimming', 'Garden Cleanup'],
  'CCTV installers': ['CCTV Installation', 'Camera Repair', 'Security System Setup'],
  'Barbers': ['Haircut', 'Beard Trim', 'Home Service Haircut'],
  'Hairdressers': ['Braiding', 'Hair Styling', 'Hair Treatment'],
  'Makeup artists': ['Event Makeup', 'Bridal Makeup', 'Makeup Lessons'],
  'Tailors': ['Custom Sewing', 'Clothing Alterations', 'Repairs'],
  'Tutors': ['Primary School Tutoring', 'Secondary School Tutoring', 'Exam Preparation'],
  'Nurses': ['Home Nursing Care', 'Wound Dressing', 'Health Checks'],
  'Caregivers': ['Elderly Care', 'Child Care', 'Live-in Care'],
  'Event photographers': ['Event Photography', 'Portrait Photography', 'Photo Editing'],
  'Painters': ['Interior Painting', 'Exterior Painting', 'Wall Screeding']
};

// Legacy spellings that older records / screens used before the taxonomy was
// unified. Map them onto the canonical values instead of sending or
// filtering by a value that matches nothing.
const LEGACY_TRADE_NAMES = {
  plumbing: 'Plumbers',
  plumber: 'Plumbers',
  electrical: 'Electricians',
  electrician: 'Electricians',
  carpentry: 'Carpenters',
  carpenter: 'Carpenters',
  'ac repair': 'AC technicians',
  'ac technician': 'AC technicians',
  painting: 'Painters',
  painter: 'Painters',
  generators: 'Generator repairers',
  'generator repairer': 'Generator repairers',
  mechanic: 'Mechanics',
  welder: 'Welders',
  tiler: 'Tilers',
  barber: 'Barbers',
  hairdresser: 'Hairdressers',
  tailor: 'Tailors',
  tutor: 'Tutors',
  nurse: 'Nurses',
  caregiver: 'Caregivers',
  gardener: 'Gardeners',
  mover: 'Movers',
};

export function normalizeTrade(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (ALL_TRADES.includes(trimmed)) return trimmed;
  return LEGACY_TRADE_NAMES[trimmed.toLowerCase()] || null;
}

export const LifeCampLocations = [
  'Life Camp'
];
