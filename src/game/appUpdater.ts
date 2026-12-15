import { registerSW } from 'virtual:pwa-register';
import { APP_BUILD_ID } from '../core/buildInfo.ts';
import { isDesktopApp } from '../desktop/desktopBridge.ts';

export interface AppUpdateState {
  updateAvailable: boolean;
  isUpdating: boolean;
  dismissed: boolean;
  currentBuildId: string;
  remoteBuildId: string | null;
}

type Listener = (state: AppUpdateState) => void;

const AUTO_RELOAD_GUARD_KEY = 'feodalebi_reloaded_build_id';

let state: AppUpdateState = {
  updateAvailable: false,
  isUpdating: false,
  dismissed: false,
  currentBuildId: APP_BUILD_ID,
  remoteBuildId: null,
};

const listeners = new Set<Listener>();
let initialized = false;
let reloading = false;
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

function hasAlreadyAutoReloadedFor(buildId: string): boolean {
  try {
    return window.sessionStorage.getItem(AUTO_RELOAD_GUARD_KEY) === buildId;
  } catch {
    return false;
  }
}

function markAutoReloadedFor(buildId: string): void {
  try {
    window.sessionStorage.setItem(AUTO_RELOAD_GUARD_KEY, buildId);
  } catch {
    // Ignore storage errors in private mode
  }
}

async function purgeStaleWorkboxPrecaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith('workbox-precache'))
        .map((k) => caches.delete(k)),
    );
  } catch {
    // Ignore cache API errors
  }
}

export async function applyAppUpdate(): Promise<void> {
  if (reloading) return;
  reloading = true;
  state = { ...state, isUpdating: true };
  emit();

  if (state.remoteBuildId) {
    markAutoReloadedFor(state.remoteBuildId);
  }

  try {
    await purgeStaleWorkboxPrecaches();

    if (swRegistration) {
      await swRegistration.update().catch(() => {});
      if (swRegistration.waiting) {
        swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    }

    if (updateSwFn) {
      const reloadFallback = window.setTimeout(() => {
        window.location.reload();
      }, 1200);
      try {
        await updateSwFn(true);
      } finally {
        window.clearTimeout(reloadFallback);
      }
      window.location.reload();
      return;
    }
  } catch {
    // Proceed straight to reload
  }

  window.location.reload();
}

export async function checkServerBuildVersion(force = false): Promise<void> {
  if (typeof window === 'undefined' || isDesktopApp()) return;
  const now = Date.now();
  if (!force && now - lastVersionCheckMs < 40_000) return;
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
      !remote.endsWith('-unknown') &&
      !APP_BUILD_ID.endsWith('-dev') &&
      remote !== APP_BUILD_ID
    ) {
      state = {
        ...state,
        updateAvailable: true,
        dismissed: false,
        remoteBuildId: remote,
      };
      emit();

      // Immediately auto-upgrade installed mobile PWAs once per remote buildId
      if (!hasAlreadyAutoReloadedFor(remote)) {
        markAutoReloadedFor(remote);
        void applyAppUpdate();
      }
    }
  } catch {
    // Offline or transient network error — stay silent
  }
}

export function initAppUpdater(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Electron Desktop app uses its native GitHub Releases .exe auto-updater instead of browser SW
  if (isDesktopApp()) {
    return;
  }

  if (import.meta.env.PROD) {
    const hadController =
      'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !reloading) {
          reloading = true;
          window.location.reload();
        }
      });
    }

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
          void applyAppUpdate();
        },
        onRegisteredSW(_swUrl, registration) {
          swRegistration = registration ?? null;
          if (registration) {
            void registration.update().catch(() => {});
            window.setInterval(() => {
              void registration.update().catch(() => {});
            }, 2 * 60 * 1000);
          }
        },
        onRegisterError(error) {
          console.warn('PWA service worker registration error:', error);
        },
      });
    } catch (err) {
      console.warn('PWA registration skipped:', err);
    }

    // Poll /api/version immediately on boot, periodically, and when returning to the app
    void checkServerBuildVersion(true);
    window.setInterval(() => {
      void checkServerBuildVersion(false);
    }, 2 * 60 * 1000);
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
