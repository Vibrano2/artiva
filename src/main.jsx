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

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    if (sessionStorage.getItem('artiva_chunk_reload') === '1') return;
    sessionStorage.setItem('artiva_chunk_reload', '1');
  } catch { /* storage may be unavailable */ }
  window.location.reload();
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppProvider>
      <AppContent />
    </AppProvider>
  </React.StrictMode>,
)

requestAnimationFrame(() => document.getElementById('app-loading')?.remove());
if (!/^(admin|superadmin)\.myartiva\.app$/.test(window.location.hostname)) registerServiceWorker();

