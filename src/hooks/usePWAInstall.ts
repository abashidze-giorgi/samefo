import { useState, useEffect, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __feodalebiDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isClassicIOS = /iphone|ipad|ipod/.test(ua);
  const isIPadOS =
    navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
  return isClassicIOS || isIPadOS;
}

function detectWindows(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const uaPlatform = nav.userAgentData?.platform?.toLowerCase() ?? '';
  if (uaPlatform) {
    return uaPlatform.includes('win');
  }
  const ua = nav.userAgent.toLowerCase();
  const platform = (nav.platform || '').toLowerCase();
  return ua.includes('windows') || platform.includes('win');
}

function detectDevOrPreview(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.run.app') ||
    host.endsWith('.webcontainer.io')
  ) {
    return true;
  }
  try {
    if (window.self !== window.top) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() =>
      typeof window !== 'undefined'
        ? window.__feodalebiDeferredPrompt ?? null
        : null,
    );
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    detectStandalone(),
  );
  const [justInstalled, setJustInstalled] = useState<boolean>(false);
  const [isIOS] = useState<boolean>(() => detectIOS());
  const [isWindows] = useState<boolean>(() => detectWindows());
  const [isDevOrPreview] = useState<boolean>(() => detectDevOrPreview());

  useEffect(() => {
    const updateStandalone = () => {
      setIsStandalone(detectStandalone());
    };
    updateStandalone();

    const mq = window.matchMedia('(display-mode: standalone)');
    const onMqChange = () => updateStandalone();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onMqChange);
    }

    const syncFromWindow = () => {
      if (window.__feodalebiDeferredPrompt) {
        setDeferredPrompt(window.__feodalebiDeferredPrompt);
      }
    };
    syncFromWindow();

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__feodalebiDeferredPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__feodalebiDeferredPrompt = null;
      setDeferredPrompt(null);
      setJustInstalled(true);
      setIsStandalone(detectStandalone());
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('feodalebi:pwa-prompt-ready', syncFromWindow);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('feodalebi:pwa-installed', handleAppInstalled);

    return () => {
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', onMqChange);
      }
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt,
      );
      window.removeEventListener('feodalebi:pwa-prompt-ready', syncFromWindow);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('feodalebi:pwa-installed', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'unavailable'
  > => {
    const promptEvent =
      deferredPrompt ?? window.__feodalebiDeferredPrompt ?? null;
    if (!promptEvent) {
      return 'unavailable';
    }
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      window.__feodalebiDeferredPrompt = null;
      setDeferredPrompt(null);
      if (choice.outcome === 'accepted') {
        setJustInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt) && !isStandalone,
    isStandalone,
    justInstalled,
    isIOS,
    isWindows,
    isDevOrPreview,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
