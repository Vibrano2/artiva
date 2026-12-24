import React from 'react'
import ReactDOM from 'react-dom/client'
import { AppProvider } from './context/AppContext'
import { AppContent } from './App'
import './index.css'
import { registerServiceWorker } from './pwa/registerServiceWorker'
import { initConsent } from './utils/consent'
import { initAttribution } from './utils/attribution'
import { initErrorReporting } from './utils/errorReporting'

// Consent Mode defaults (denied) + GPC before anything can track;
// UTM held session-only until consent; error reporting env-gated.
initConsent()
initAttribution()
initErrorReporting()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppProvider>
      <AppContent />
    </AppProvider>
  </React.StrictMode>,
)

registerServiceWorker();

// Fade the in-app splash (index.html) once React has mounted. A short
// minimum display avoids a one-frame flash on fast loads; the overlay
// never blocks interaction once fading, and index.html carries an 8s
// safety removal if this bundle fails.
const splashStartedAt = performance.now();
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    const wait = Math.max(0, 500 - (performance.now() - splashStartedAt));
    setTimeout(() => {
      const splash = document.getElementById('artiva-splash');
      if (!splash) return;
      if (window.__artivaSplashTimer) clearTimeout(window.__artivaSplashTimer);
      splash.classList.add('artiva-splash-hide');
      setTimeout(() => splash.remove(), 500);
    }, wait);
  });
});
