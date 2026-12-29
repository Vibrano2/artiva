(() => {
  const startedAt = Date.now();
  const check = () => {
    const root = document.getElementById('root');
    const loading = document.getElementById('app-loading');
    if (!loading) return;
    if (root && root.childElementCount > 0) {
      loading.remove();
      return;
    }
    if (Date.now() - startedAt < 15000) {
      window.setTimeout(check, 1000);
      return;
    }
    loading.innerHTML = '<div style="text-align:center;padding:24px"><img src="/logo/artiva-mark-dark.png" alt="Artiva" width="72" height="72" style="margin:0 auto 16px"><p style="margin:0 0 16px;color:#0E3B40;font:600 16px system-ui,sans-serif">Artiva is taking longer than usual.</p><button id="app-reload" type="button" style="border:0;border-radius:999px;background:#147A84;color:#fff;padding:12px 22px;font:700 15px system-ui,sans-serif">Reload Artiva</button></div>';
    document.getElementById('app-reload')?.addEventListener('click', async () => {
      try {
        if ('serviceWorker' in navigator) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map((registration) => registration.unregister()));
        }
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.filter((key) => key.startsWith('artiva-')).map((key) => caches.delete(key)));
        }
      } catch {
        // Reload still gives the browser a fresh network attempt.
      }
      window.location.reload();
    });
  };
  window.setTimeout(check, 1000);
})();
