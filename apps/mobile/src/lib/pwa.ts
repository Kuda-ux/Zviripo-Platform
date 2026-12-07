import { Platform } from 'react-native';

type NavigatorLike = { serviceWorker?: { register: (url: string) => Promise<unknown> } };
type WindowLike = {
  addEventListener: (type: string, listener: () => void, options?: { once?: boolean }) => void;
};
type DocumentLike = { readyState: string };

function globals() {
  const g = globalThis as {
    navigator?: NavigatorLike;
    window?: WindowLike;
    document?: DocumentLike;
  };
  return g;
}

/**
 * Registers the Zviripo service worker on web. Safe to call on every platform —
 * it no-ops outside the browser. Registration is deferred to window load so it
 * never competes with the initial bundle on slow connections.
 */
export function registerServiceWorker(): void {
  if (Platform.OS !== 'web') return;
  const { navigator, window, document } = globals();
  if (!navigator?.serviceWorker || !window || !document) return;

  const register = () => {
    navigator.serviceWorker?.register('/sw.js').catch(() => {
      // SW registration failure must never break the app — the PWA still works online.
    });
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
