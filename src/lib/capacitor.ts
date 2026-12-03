import { App as CapApp } from '@capacitor/app';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function initCapacitorLifecycle(callbacks: {
  onBackButton: () => boolean;
  onNetworkChange: (connected: boolean) => void;
  onDeepLink: (path: string) => void;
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
    await StatusBar.setStyle({ style: Style.Light });
    await StatusBar.setBackgroundColor({ color: '#059669' });
    await SplashScreen.hide();
  } catch {
    // Ignore on unsupported simulators
  }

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

  const urlListener = await CapApp.addListener('appUrlOpen', (event) => {
    try {
      const parsed = new URL(event.url);
      callbacks.onDeepLink(parsed.pathname + parsed.search);
    } catch {
      // Ignore malformed deep links
    }
  });

  const netStatus = await Network.getStatus();
  callbacks.onNetworkChange(netStatus.connected);
  const netListener = await Network.addListener('networkStatusChange', (status) => {
    callbacks.onNetworkChange(status.connected);
  });

  return () => {
    backListener.remove();
    urlListener.remove();
    netListener.remove();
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
