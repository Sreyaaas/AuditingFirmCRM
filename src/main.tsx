import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { registerSW } from 'virtual:pwa-register';

declare const __APP_BUILD_ID__: string;

declare global {
  interface Window {
    __crmUpdateReady?: boolean;
    /** Set once the app is running; index.html stops watching for a failed download. */
    __crmStarted?: boolean;
    __applyCrmUpdate?: () => Promise<void>;
  }
}

let swReg: ServiceWorkerRegistration | undefined;

const notifyUpdateAvailable = () => {
  if (window.__crmUpdateReady) return;
  window.__crmUpdateReady = true;
  window.dispatchEvent(new CustomEvent('crm-sw-update'));
};

const checkServerVersion = async () => {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as { build?: string };
    if (data?.build && typeof __APP_BUILD_ID__ === 'string' && data.build !== __APP_BUILD_ID__) {
      notifyUpdateAvailable();
    }
  } catch {
    /* offline or local dev without version.json */
  }
};

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    notifyUpdateAvailable();
  },
  onRegisteredSW(_swUrl, r) {
    swReg = r;
    if (r) {
      window.setInterval(() => {
        if (document.visibilityState === 'visible') r.update().catch(() => {});
      }, 180_000);
    }
  },
  onOfflineReady() {
    console.info('[PWA] Shameer & Associates CRM is cached and ready offline.');
  },
});

window.setTimeout(() => {
  if (document.visibilityState === 'visible') checkServerVersion();
}, 4000);
window.setInterval(() => {
  if (document.visibilityState === 'visible') checkServerVersion();
}, 180_000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    swReg?.update().catch(() => {});
    checkServerVersion();
  }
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

window.__crmStarted = true;
try {
  sessionStorage.removeItem('crm-load-tries');
} catch {
  /* storage unavailable */
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
