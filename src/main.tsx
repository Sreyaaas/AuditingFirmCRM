import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { registerSW } from 'virtual:pwa-register';

declare global {
  interface Window {
    __crmUpdateReady?: boolean;
    __applyCrmUpdate?: () => Promise<void>;
  }
}

let swReg: ServiceWorkerRegistration | undefined;

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.__crmUpdateReady = true;
    window.dispatchEvent(new CustomEvent('crm-sw-update'));
  },
  onRegisteredSW(_swUrl, r) {
    swReg = r;
    if (r) {
      // Check for deployed updates every 60s and whenever the tab regains focus
      window.setInterval(() => {
        r.update().catch(() => {});
      }, 60_000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          r.update().catch(() => {});
        }
      });
    }
  },
  onOfflineReady() {
    console.info('[PWA] Shameer & Associates CRM is cached and ready offline.');
  },
});

window.__applyCrmUpdate = async () => {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    /* ignore cache clear failures */
  }
  try {
    await updateSW(true);
  } catch {
    /* fallback below */
  }
  if (swReg?.waiting) {
    swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
  window.setTimeout(() => {
    window.location.reload();
  }, 300);
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
