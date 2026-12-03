import { apiRequest } from './api';
import { isNativeAndroid } from './capacitor';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeBrowserWebPush(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (isNativeAndroid()) {
    return {
      ok: false,
      message:
        'Native Android closed-app push requires an external push distributor (e.g. UnifiedPush/ntfy) because Firebase/FCM is excluded. Active foreground alerts still arrive via Supabase Realtime and Socket.IO.',
    };
  }

  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      ok: false,
      message: 'Web Push API is not supported in this browser.',
    };
  }

  const vapid = await apiRequest<{
    configured: boolean;
    publicKey: string | null;
    source?: 'env' | 'generated_dev' | 'unconfigured';
  }>('/api/notifications/vapid-public-key', {}, false);

  const clientVapidKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
  const activePublicKey =
    vapid.configured && vapid.publicKey ? vapid.publicKey : clientVapidKey || null;

  if (!vapid.configured || !activePublicKey) {
    return {
      ok: false,
      message:
        'Background Web Push is disabled because server VAPID keys are not set in production. Live in-app alerts remain active via Supabase Realtime and Socket.IO.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      message: 'Browser notification permission was denied.',
    };
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(activePublicKey),
    });
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Browser did not return valid VAPID push keys.');
  }

  await apiRequest('/api/notifications/web-push/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
    }),
  });

  return {
    ok: true,
    message:
      vapid.source === 'generated_dev'
        ? 'Web Push enabled using development VAPID keys generated on the server.'
        : 'Web Push (VAPID) notifications enabled for this browser.',
  };
}
