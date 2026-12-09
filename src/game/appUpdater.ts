import { registerSW } from 'virtual:pwa-register';
import { APP_BUILD_ID } from '../core/buildInfo.ts';

export interface AppUpdateState {
  updateAvailable: boolean;
  isUpdating: boolean;
  dismissed: boolean;
  currentBuildId: string;
  remoteBuildId: string | null;
}

type Listener = (state: AppUpdateState) => void;

let state: AppUpdateState = {
  updateAvailable: false,
  isUpdating: false,
  dismissed: false,
  currentBuildId: APP_BUILD_ID,
  remoteBuildId: null,
};

const listeners = new Set<Listener>();
let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let updateSwFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let lastVersionCheckMs = 0;

function emit(): void {
  const snapshot = { ...state };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function getAppUpdateState(): AppUpdateState {
  return { ...state };
}

export function subscribeAppUpdate(listener: Listener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}

export function dismissAppUpdateBanner(): void {
  state = { ...state, dismissed: true };
  emit();
}

export async function checkServerBuildVersion(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!force && now - lastVersionCheckMs < 45_000) return;
  lastVersionCheckMs = now;

  try {
    if (swRegistration) {
      void swRegistration.update().catch(() => {});
    }

    const res = await fetch(`/api/version?t=${now}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      buildId?: string;
      version?: string;
    };
    const remote = typeof data.buildId === 'string' ? data.buildId.trim() : '';
    if (
      remote &&
      remote !== '2.1.0-unknown' &&
      APP_BUILD_ID !== '2.1.0-dev' &&
      remote !== APP_BUILD_ID
    ) {
      state = {
        ...state,
        updateAvailable: true,
        dismissed: false,
        remoteBuildId: remote,
      };
      emit();
    }
  } catch {
    // Offline or transient network error — keep silent
  }
}

export async function applyAppUpdate(): Promise<void> {
  if (state.isUpdating) return;
  state = { ...state, isUpdating: true };
  emit();

  try {
    if (swRegistration) {
      await swRegistration.update().catch(() => {});
    }

    if (updateSwFn) {
      // Trigger Workbox SKIP_WAITING + page reload if a waiting SW exists
      const reloadFallback = window.setTimeout(() => {
        window.location.reload();
      }, 1500);
      try {
        await updateSwFn(true);
      } finally {
        window.clearTimeout(reloadFallback);
      }
      window.location.reload();
      return;
    }

    // If update was detected via /api/version before Workbox waiting event,
    // clear precaches so the fresh index.html and bundle load immediately.
    if ('caches' in window) {
      const keys = await caches.keys().catch(() => [] as string[]);
      await Promise.all(
        keys
          .filter((k) => k.startsWith('workbox-precache'))
          .map((k) => caches.delete(k)),
      );
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker
        .getRegistrations()
        .catch(() => [] as ServiceWorkerRegistration[]);
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch {
    // Proceed to hard reload
  }

  window.location.reload();
}

export function initAppUpdater(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (import.meta.env.PROD) {
    try {
      updateSwFn = registerSW({
        immediate: true,
        onNeedRefresh() {
          state = {
            ...state,
            updateAvailable: true,
            dismissed: false,
          };
          emit();
        },
        onRegisteredSW(_swUrl, registration) {
          swRegistration = registration ?? null;
          if (registration) {
            window.setInterval(() => {
              void registration.update().catch(() => {});
            }, 3 * 60 * 1000);
          }
        },
        onRegisterError(error) {
          console.warn('PWA service worker registration error:', error);
        },
      });
    } catch (err) {
      console.warn('PWA registration skipped:', err);
    }

    // Also poll /api/version periodically & on tab focus so Render deploys are detected immediately
    void checkServerBuildVersion(true);
    window.setInterval(() => {
      void checkServerBuildVersion(false);
    }, 3 * 60 * 1000);
    window.addEventListener('focus', () => {
      void checkServerBuildVersion(false);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void checkServerBuildVersion(false);
      }
    });
  } else {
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
}
