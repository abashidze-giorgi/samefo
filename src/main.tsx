import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Mount React immediately so UI never blocks on service worker lifecycle
createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD) {
  // Production (Render): register Workbox Service Worker managed by vite-plugin-pwa
  try {
    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          setInterval(() => {
            void registration.update();
          }, 30 * 60 * 1000);
        }
      },
      onRegisterError(error) {
        console.warn('PWA service worker registration error:', error);
      },
    });
  } catch (err) {
    console.warn('PWA registration skipped:', err);
  }
} else if (typeof window !== 'undefined') {
  // Development / AI Studio preview: auto-clean any stale service workers and dev precaches
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const reg of registrations) {
          void reg.unregister();
        }
      })
      .catch(() => {});
  }
  if ('caches' in window) {
    void caches
      .keys()
      .then((keys) => {
        for (const key of keys) {
          if (key.startsWith('workbox-')) {
            void caches.delete(key);
          }
        }
      })
      .catch(() => {});
  }
}
