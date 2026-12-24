import { Capacitor } from '@capacitor/core';

const HOUR = 60 * 60 * 1000;

/** Lets the website open without a connection (src/sw/sw.js). The apps have all their files with them already. */
export function startOfflineSupport(): void {
  const isWebsite = window.location.protocol.startsWith('http') && !Capacitor.isNativePlatform() && !window.electronAPI;
  if (!import.meta.env.PROD || !isWebsite || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      // The less urgent files, once the app has had time to start. Later versions only fetch what changed.
      const fill = () => registration.active?.postMessage('texo:fill');
      if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) setTimeout(fill, 5000);
      navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(fill, 5000));
      // On a phone's home screen the page can stay open for days
      let checkedAt = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - checkedAt < HOUR) return;
        checkedAt = Date.now();
        registration.update().catch(() => {});
      });
    } catch (err) {
      console.warn('Offline support is not available:', err);
    }
  });
}
