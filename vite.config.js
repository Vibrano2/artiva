import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import { rmSync } from 'node:fs'

// Brand source variants kept in repo (owner decision) but never referenced
// by the site: multi-MB embedded-raster SVGs must not ship in dist.
const DEAD_PUBLIC_ASSETS = [
  'logo/artiva-logo.svg',
  'logo/artiva-logo-white.svg',
  'logo/artiva-logo-mark.svg',
  'logo/SVG',
  'favicon/favicon.svg',
]
function pruneDeadPublicAssets() {
  return {
    name: 'prune-dead-public-assets',
    apply: 'build',
    closeBundle() {
      for (const asset of DEAD_PUBLIC_ASSETS) {
        rmSync(path.resolve('dist', asset), { recursive: true, force: true })
      }
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const required = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID',
  ]
  const missing = required.filter((key) => !env[key]?.trim())
  if (missing.length) {
    throw new Error(`Missing required frontend environment variables: ${missing.join(', ')}`)
  }
  // Never ship a placeholder Firebase config: a dummy projectId silently
  // breaks all auth in production. CI builds may use ci-placeholder values.
  const placeholders = required.filter((key) => {
    const value = env[key].trim().toLowerCase()
    return value.includes('dummy') || (value === 'ci-placeholder' && !process.env.CI)
  })
  if (placeholders.length) {
    throw new Error(
      `Refusing to build with placeholder Firebase config: ${placeholders.join(', ')}`
    )
  }

  return {
  plugins: [
    pruneDeadPublicAssets(),
    react(),
    VitePWA({
      // Hand-rolled SW (src/sw.js) with injected precache manifest.
      // registerType 'prompt': updates never reload silently mid-checkout;
      // src/pwa/registerServiceWorker.js registers in production only.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'prompt',
      injectRegister: false,
      devOptions: { enabled: false },
      injectManifest: {
        // App shell only: hashed bundles, manifest, icons, offline page.
        // Never precache video or the multi-MB decorative SVGs in public/.
        globPatterns: [
          'index.html',
          'offline.html',
          'manifest.webmanifest',
          'assets/index-*.js',
          'assets/index-*.css',
          'assets/react-vendor-*.js',
          'assets/rolldown-runtime-*.js',
          'icons/pwa/*.png',
          'logo/artiva-mark-dark.png',
          'favicon/apple-touch-icon.png',
          'favicon/favicon-32x32.png',
        ],
        // Code-split admin screens are not precached (bandwidth/INP);
        // the SW runtime-caches hashed assets after first real use.
        globIgnores: [],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      manifest: {
        name: 'Artiva — Verified Local Artisans',
        short_name: 'Artiva',
        description: 'Find verified local artisans, post jobs and pay into protected escrow.',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'en-NG',
        theme_color: '#147A84',
        background_color: '#F4F8F8',
        categories: ['business', 'productivity', 'utilities'],
        prefer_related_applications: false,
        // App shortcuts.
        shortcuts: [
          {
            name: 'Find artisans',
            short_name: 'Artisans',
            url: '/find-artisans',
            icons: [{ src: '/icons/pwa/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Fixed-price services',
            short_name: 'Services',
            url: '/catalogue',
            icons: [{ src: '/icons/pwa/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Support',
            short_name: 'Support',
            url: '/support',
            icons: [{ src: '/icons/pwa/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
        icons: [
          { src: '/icons/pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/pwa/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    })
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 3000,
    host: true
  },
  build: {
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Vite 8 / Rolldown: object form removed, use codeSplitting groups.
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'firebase-auth', test: /node_modules[\\/](@firebase[\\/](app|auth)|firebase[\\/](app|auth))[\\/]/ },
            { name: 'firebase-data', test: /node_modules[\\/](@firebase[\\/]firestore|firebase[\\/]firestore)[\\/]/ },
            { name: 'firebase-analytics', test: /node_modules[\\/](@firebase[\\/]analytics|firebase[\\/]analytics)[\\/]/ },
            { name: 'ui-vendor', test: /node_modules[\\/]lucide-react[\\/]/ },
          ],
        }
      }
    }
  }
  }
})
