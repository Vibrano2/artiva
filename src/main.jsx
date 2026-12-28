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

if (!/^(admin|superadmin)\.myartiva\.app$/.test(window.location.hostname)) registerServiceWorker();

