/**
 * Service-worker registration (production only) with a user-controlled
 * update flow: when a new SW is waiting we dispatch `artiva:sw-update`
 * and let the UI prompt; we never reload silently (a reload mid-checkout
 * could lose payment state). The UI calls applyServiceWorkerUpdate(),
 * which tells the waiting SW to skip waiting; the resulting
 * controllerchange reloads once.
 */

let waitingWorker = null;
let reloading = false;

export function applyServiceWorkerUpdate() {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  }
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });

      registration.update().catch(() => {});

      const announce = (worker) => {
        waitingWorker = worker;
        window.dispatchEvent(new CustomEvent('artiva:sw-update'));
      };

      if (registration.waiting && navigator.serviceWorker.controller) {
        announce(registration.waiting);
      }
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            announce(installing);
          }
        });
      });

      // Check for a new deploy hourly while the app stays open.
      setInterval(() => { registration.update().catch(() => {}); }, 60 * 60 * 1000);
    } catch {
      // SW is an enhancement; the app must work without it.
    }
  });
}
