import { App as CapApp } from '@capacitor/app';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Keyboard, KeyboardResize } from '@capacitor/keyboard';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { handleSupabaseDeepLinkUrl } from './supabase';

interface NativeContactsPlugin {
  readDeviceContacts(): Promise<{ contacts: Array<{ name: string; phone: string }> }>;
}

const NativeContacts = registerPlugin<NativeContactsPlugin>('ContactsImport');

interface NativePipPlugin {
  setCallActive(options: { active: boolean; isVideo: boolean }): Promise<{ active: boolean }>;
  enterPip(): Promise<{ entered: boolean }>;
  isSupported(): Promise<{ supported: boolean }>;
}

const NativePip = registerPlugin<NativePipPlugin>('PipMode');

export async function syncNativeCallPipState(active: boolean, isVideo: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativePip.setCallActive({ active, isVideo });
  } catch {
    // Ignore on unsupported ROMs
  }
}

export async function enterNativeAndroidPip(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePip.enterPip();
    return Boolean(res?.entered);
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function extractAppRouteFromDeepLink(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'chatwave:') {
      if (parsed.hostname === 'auth-callback') {
        return null;
      }
      const hostPart = parsed.hostname ? `/${parsed.hostname}` : '';
      return `${hostPart}${parsed.pathname}${parsed.search}`;
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

export async function initRootNativeAuthDeepLinks(): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => undefined;
  }

  // Handle cold-start deep links (e.g., OAuth redirect reopening killed app)
  CapApp.getLaunchUrl()
    .then((launch) => {
      if (launch?.url) {
        void handleSupabaseDeepLinkUrl(launch.url);
      }
    })
    .catch(() => undefined);

  const listener = await CapApp.addListener('appUrlOpen', async (event) => {
    const handledAuth = await handleSupabaseDeepLinkUrl(event.url);
    if (handledAuth) {
      return;
    }
  });

  return () => {
    listener.remove();
  };
}

export async function initCapacitorLifecycle(callbacks: {
  onBackButton: () => boolean;
  onNetworkChange: (connected: boolean) => void;
  onDeepLink: (path: string) => void;
  onAppStateChange?: (isActive: boolean) => void;
}): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    const handleOnline = () => callbacks.onNetworkChange(true);
    const handleOffline = () => callbacks.onNetworkChange(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setStyle({ style: Style.Light });
    await StatusBar.setBackgroundColor({ color: '#059669' });
    await SplashScreen.hide();
  } catch {
    // Ignore on unsupported simulators
  }

  try {
    await Keyboard.setResizeMode({ mode: KeyboardResize.Body });
  } catch {
    // Ignore when unsupported
  }

  const cleanups: Array<() => void> = [];

  try {
    const keyShowListener = await Keyboard.addListener('keyboardDidShow', () => {
      document.body.classList.add('keyboard-open');
    });
    const keyHideListener = await Keyboard.addListener('keyboardDidHide', () => {
      document.body.classList.remove('keyboard-open');
    });
    cleanups.push(() => {
      keyShowListener.remove();
      keyHideListener.remove();
    });
  } catch {
    // Ignore if keyboard listener unsupported
  }

  try {
    const backListener = await CapApp.addListener('backButton', ({ canGoBack }) => {
      const handled = callbacks.onBackButton();
      if (!handled) {
        if (canGoBack) {
          window.history.back();
        } else {
          CapApp.exitApp();
        }
      }
    });

    const urlListener = await CapApp.addListener('appUrlOpen', async (event) => {
      const handledAuth = await handleSupabaseDeepLinkUrl(event.url);
      if (handledAuth) return;
      const path = extractAppRouteFromDeepLink(event.url);
      if (path) {
        callbacks.onDeepLink(path);
      }
    });

    const stateListener = await CapApp.addListener('appStateChange', ({ isActive }) => {
      callbacks.onAppStateChange?.(isActive);
    });

    cleanups.push(() => {
      backListener.remove();
      urlListener.remove();
      stateListener.remove();
    });
  } catch {
    // Ignore if app listener setup fails
  }

  try {
    const netStatus = await Network.getStatus();
    callbacks.onNetworkChange(netStatus.connected);
    const netListener = await Network.addListener('networkStatusChange', (status) => {
      callbacks.onNetworkChange(status.connected);
    });
    cleanups.push(() => netListener.remove());
  } catch {
    callbacks.onNetworkChange(navigator.onLine);
  }

  return () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

export async function pickNativeCameraPhoto(): Promise<File | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const photo = await Camera.getPhoto({
    quality: 85,
    resultType: CameraResultType.Base64,
    source: CameraSource.Prompt,
  });
  if (!photo.base64String) return null;
  const byteChars = atob(photo.base64String);
  const bytes = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i += 1) {
    bytes[i] = byteChars.charCodeAt(i);
  }
  const mime = `image/${photo.format || 'jpeg'}`;
  return new File([bytes], `capture.${photo.format || 'jpg'}`, { type: mime });
}

export async function setStatusBarThemeColor(hexColor: string, isDark: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const cleanHex = /^#[0-9a-fA-F]{6}$/.test(hexColor) ? hexColor : isDark ? '#0B1220' : '#059669';
    await StatusBar.setBackgroundColor({ color: cleanHex });
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
  } catch {
    // Ignore on unsupported devices
  }
}

export async function readDeviceContactsWithConsent(): Promise<Array<{ name: string; phone: string }>> {
  if (!isNativeAndroid()) {
    throw new Error('Device address book import is available in the ChatWave Android app.');
  }
  const result = await NativeContacts.readDeviceContacts();
  return Array.isArray(result?.contacts) ? result.contacts : [];
}
