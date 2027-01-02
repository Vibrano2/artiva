/**
 * Single source of truth for SPA screen <-> URL mapping and indexability.
 * Public/indexable screens are the only ones that may appear in the
 * sitemap, llms.txt and footer crawl links; everything else (admin,
 * dashboards, auth, token links, checkout) is noindex via meta robots
 * (see utils/seo.js) and Disallow-ed in robots.txt where it has a URL.
 */
export const SITE_ORIGIN = 'https://myartiva.app';

export const screenPaths = {
  home: '/',
  find_artisans: '/find-artisans',
  public_directory: '/artisans',
  catalogue: '/catalogue',
  artisan_public_profile: '/my-public-profile',
  how_it_works: '/how-it-works',
  become_artisan: '/become-an-artisan',
  jobs_board: '/jobs',
  about_us: '/about',
  login: '/login',
  signup: '/signup',
  help_center: '/help-center',
  support: '/support',
  organizations: '/organizations',
  safety: '/safety-security',
  guarantee: '/guarantee',
  artisan_academy: '/academy',
  safety_centre: '/safety-centre',
  terms: '/terms',
  // Admin screens: real URLs for deep links on admin/superadmin hosts
  // and main-site /admin. Never indexable, never in the sitemap.
  admin_dash: '/admin',
  admin_security: '/admin/security',
  admin_queue: '/admin/queue',
  admin_proforma: '/admin/proforma',
  admin_disputes: '/admin/disputes',
  admin_analytics: '/admin/analytics',
  admin_ops: '/admin/ops',
  admin_promos: '/admin/promos',
  admin_catalogue: '/admin/catalogue',
  admin_trust: '/admin/trust',
  admin_safety: '/admin/safety',
  admin_support: '/admin/support',
  admin_pro: '/admin/pro',
  admin_materials: '/admin/materials',
  admin_guarantee: '/admin/guarantee',
  admin_academy: '/admin/academy',
  admin_admins: '/admin/admins',
  admin_email_campaigns: '/admin/email-campaigns',
  unsubscribe: '/unsubscribe',
  privacy: '/privacy',
  // Authenticated screens need real URLs too: without one, navigateTo
  // leaves the previous pathname in the address bar (e.g. /catalogue
  // while the wallet is on screen), so any reload or in-page anchor
  // navigation re-boots the SPA on that stale route. Never indexable.
  wallet: '/wallet',
  client_dash: '/dashboard',
  artisan_dash: '/artisan-dashboard',
};

export const pathScreens = Object.fromEntries(
  Object.entries(screenPaths).map(([screen, path]) => [path, screen]),
);

/** Screens search engines and AI search crawlers may index. */
export const INDEXABLE_SCREENS = new Set([
  'home',
  'find_artisans',
  'public_directory',
  'catalogue',
  'how_it_works',
  'become_artisan',
  'about_us',
  'help_center',
  'safety',
  'guarantee',
  'terms',
  'privacy',
  'public_artisan_profile',
  'service_landing',
]);

/** Static public routes for the fallback sitemap / llms.txt (no lastmod:
 *  there is no per-page content date to report honestly). Dynamic
 *  artisan/catalogue/service URLs come from the backend sitemap. */
export const STATIC_PUBLIC_PATHS = [
  '/',
  '/artisans',
  '/catalogue',
  '/find-artisans',
  '/how-it-works',
  '/become-an-artisan',
  '/about',
  '/help-center',
  '/safety-security',
  '/guarantee',
  '/terms',
  '/privacy',
];

export const screenMetadata = {
  home: {
    title: 'Artiva | Reviewed Local Artisan Profiles in Nigeria',
    description: 'Connect with identity-reviewed local artisan profiles across Nigeria, starting in Life Camp, Abuja, and coordinate protected job payments.',
  },
  find_artisans: {
    title: 'Find Approved Artisan Profiles in Abuja | Artiva',
    description: 'Browse identity-reviewed plumbers, electricians, carpenters, and technicians available for hire in Abuja.',
  },
  how_it_works: {
    title: 'How Artiva Works | Artiva',
    description: 'Learn how Artiva connects clients and approved artisans and tracks job-specific payments.',
  },
  become_artisan: {
    title: 'Become an Artisan, Grow Your Trade Business | Artiva',
    description: 'Join Artiva as a skilled artisan and receive direct local job opportunities with protected payments.',
  },
  jobs_board: {
    title: 'Jobs & Requests | Artiva',
    description: 'Explore active repair and maintenance job requests from homeowners in your area.',
  },
  about_us: {
    title: 'About Us | Artiva',
    description: 'How Artiva brings trust, safety, and escrow reliability to home-repair services across Nigeria.',
  },
  login: {
    title: 'Log In | Artiva',
    description: 'Sign in to your Artiva account with your phone number and secure verification code.',
  },
  signup: {
    title: 'Sign Up | Artiva',
    description: 'Create an Artiva client account or apply as an artisan to manage local service jobs.',
  },
  help_center: {
    title: 'Help Centre | Artiva Support',
    description: 'Find answers about escrow, disputes, safety, payments, quotes and verification on Artiva.',
  },
  artisan_academy: {
    title: 'Artisan Academy | Artiva',
    description: 'Onboarding checklist and Artiva internal training modules for artisans.',
  },
  guarantee: {
    title: 'Guarantee Fund | Artiva',
    description: 'Whether the Artiva guarantee fund is active, the levy, per-job cap, claim window and exclusions.',
  },
  support: {
    title: 'Contact Support | Artiva',
    description: 'Open a support ticket and track replies from the Artiva team.',
  },
  safety: {
    title: 'Safety & Security Safeguards | Artiva',
    description: 'Learn about identity evidence review, in-app messaging, and job-payment safeguards.',
  },
  terms: {
    title: 'Terms of Service | Artiva',
    description: 'Read the Artiva Terms of Service for clients and artisans using our marketplace.',
  },
  privacy: {
    title: 'Privacy Policy | Artiva',
    description: 'Read how Artiva protects your personal information, NDPR compliance, and data privacy.',
  },
  wallet: {
    title: 'Wallet | Artiva',
    description: 'Fund your Artiva wallet, withdraw credit and view wallet history.',
  },
  client_dash: {
    title: 'Client Dashboard | Artiva',
    description: 'Manage your active jobs, explore artisans, and view matches on your client dashboard.',
  },
  artisan_dash: {
    title: 'Artisan Dashboard | Artiva',
    description: 'Manage incoming job leads, earnings, reputation score, and availability.',
  },
  post_job: {
    title: 'Post a Job Request | Artiva',
    description: 'Post your repair or maintenance job to get matched with approved nearby artisans.',
  },
  match_list: {
    title: 'Matched Artisans | Artiva',
    description: 'Review ranked, approved artisan profiles matched to your job request.',
  },
  checkout: {
    title: 'Job Payment Checkout | Artiva',
    description: 'Initialize the selected job payment through Paystack.',
  },
  chat_screen: {
    title: 'Job Chat & Messaging | Artiva',
    description: 'Communicate directly with the approved artisan assigned to your job.',
  },
  live_tracking: {
    title: 'Artisan Arrival Status | Artiva',
    description: 'See whether your artisan is awaiting departure, on the way, or has arrived.',
  },
  client_quotes: {
    title: 'Compare Quotes | Artiva',
    description: 'Compare sealed artisan quotes for your job and accept the one that fits.',
  },
  artisan_quotes: {
    title: 'Quote Invitations | Artiva',
    description: 'Jobs you are invited to quote on, with sealed pricing.',
  },
  public_directory: {
    title: 'Verified Artisans | Artiva',
    description: 'Browse verified local artisans on Artiva, ratings, completed jobs and protected escrow payment.',
  },
  catalogue: {
    title: 'Fixed-Price Services | Artiva',
    description: 'Book fixed-price home services on Artiva with protected escrow payment.',
  },
  artisan_public_profile: {
    title: 'My Public Profile | Artiva',
    description: 'Share your verified Artiva profile link and get hired directly.',
  },
  organizations: {
    title: 'Organizations | Artiva',
    description: 'Manage properties, approvals and artisan bookings for your organization on Artiva.',
  },
  not_found: {
    title: 'Page Not Found (404) | Artiva',
    description: 'The requested page could not be found. Return to Artiva home.',
  },
};
