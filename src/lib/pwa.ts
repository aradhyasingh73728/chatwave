import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaInstallSnapshot {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isNative: boolean;
}

export interface PwaUpdateSnapshot {
  needRefresh: boolean;
  offlineReady: boolean;
}

let initialized = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let isInstalledState = false;
let isIOSState = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let updateSnapshot: PwaUpdateSnapshot = { needRefresh: false, offlineReady: false };

const installListeners = new Set<(snap: PwaInstallSnapshot) => void>();
const updateListeners = new Set<(snap: PwaUpdateSnapshot) => void>();

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia = window.matchMedia?.('(display-mode: standalone)')?.matches;
  const iosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(standaloneMedia || iosStandalone);
}

function detectIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua) || (ua.includes('mac') && 'ontouchend' in document);
}

export function getPwaInstallSnapshot(): PwaInstallSnapshot {
  return {
    isInstallable: Boolean(deferredPrompt) && !isInstalledState && !Capacitor.isNativePlatform(),
    isInstalled: isInstalledState,
    isIOS: isIOSState,
    isNative: Capacitor.isNativePlatform(),
  };
}

export function getPwaUpdateSnapshot(): PwaUpdateSnapshot {
  return updateSnapshot;
}

function emitInstallState() {
  const snap = getPwaInstallSnapshot();
  for (const listener of installListeners) {
    listener(snap);
  }
}

function emitUpdateState() {
  for (const listener of updateListeners) {
    listener(updateSnapshot);
  }
}

export function subscribePwaInstallState(listener: (snap: PwaInstallSnapshot) => void): () => void {
  installListeners.add(listener);
  listener(getPwaInstallSnapshot());
  return () => {
    installListeners.delete(listener);
  };
}

export function subscribePwaUpdateState(listener: (snap: PwaUpdateSnapshot) => void): () => void {
  updateListeners.add(listener);
  listener(updateSnapshot);
  return () => {
    updateListeners.delete(listener);
  };
}

export async function triggerPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt || Capacitor.isNativePlatform()) {
    return 'unavailable';
  }
  const promptEvent = deferredPrompt;
  await promptEvent.prompt();
  const { outcome } = await promptEvent.userChoice;
  deferredPrompt = null;
  if (outcome === 'accepted') {
    isInstalledState = true;
  }
  emitInstallState();
  return outcome;
}

export async function applyPwaUpdate(): Promise<void> {
  if (!updateSWFn) return;
  await updateSWFn(true);
}

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  isInstalledState = detectStandaloneMode();
  isIOSState = detectIOSDevice();

  // Do not register web Service Worker or web install prompt inside Capacitor native APK
  if (Capacitor.isNativePlatform()) {
    emitInstallState();
    return;
  }

  const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
  standaloneQuery?.addEventListener?.('change', (e) => {
    isInstalledState = e.matches || detectStandaloneMode();
    if (isInstalledState) {
      deferredPrompt = null;
    }
    emitInstallState();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emitInstallState();
  });

  window.addEventListener('appinstalled', () => {
    isInstalledState = true;
    deferredPrompt = null;
    emitInstallState();
  });

  emitInstallState();

  if ('serviceWorker' in navigator) {
    swRegistrationPromise = new Promise((resolve) => {
      try {
        updateSWFn = registerSW({
          immediate: true,
          onRegisteredSW(_swUrl, registration) {
            swRegistration = registration || null;
            resolve(swRegistration);
          },
          onRegisterError() {
            resolve(null);
          },
          onNeedRefresh() {
            updateSnapshot = { ...updateSnapshot, needRefresh: true };
            emitUpdateState();
          },
          onOfflineReady() {
            updateSnapshot = { ...updateSnapshot, offlineReady: true };
            emitUpdateState();
          },
        });
      } catch {
        resolve(null);
      }
    });
  }
}

/**
 * Reuses the single unified PWA/Push Service Worker registration instead of creating
 * duplicate registrations.
 */
export async function ensurePwaServiceWorkerRegistered(): Promise<ServiceWorkerRegistration | null> {
  if (Capacitor.isNativePlatform() || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  initPwa();

  if (swRegistration) {
    return swRegistration;
  }

  if (swRegistrationPromise) {
    const reg = await swRegistrationPromise;
    if (reg) return reg;
  }

  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) {
    swRegistration = existing;
    return existing;
  }

  return navigator.serviceWorker.ready.catch(() => null);
}
