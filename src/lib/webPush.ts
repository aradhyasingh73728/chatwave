import { apiRequest } from './api';
import { isNativeAndroid } from './capacitor';
import { registerNativePushNotifications } from './nativePush';
import { ensurePwaServiceWorkerRegistered } from './pwa';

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

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function subscriptionMatchesServerKey(
  subscription: PushSubscription,
  expectedKeyBytes: Uint8Array
): boolean {
  const existingKeyBuffer = subscription.options?.applicationServerKey;
  if (!existingKeyBuffer) return false;
  return uint8ArraysEqual(new Uint8Array(existingKeyBuffer), expectedKeyBytes);
}

async function resolveServerVapidKey(): Promise<{
  configured: boolean;
  publicKey: string | null;
  source?: 'env' | 'generated_dev' | 'unconfigured';
}> {
  const vapid = await apiRequest<{
    configured: boolean;
    publicKey: string | null;
    source?: 'env' | 'generated_dev' | 'unconfigured';
  }>('/api/notifications/vapid-public-key', {}, false);

  const clientVapidKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
  const activePublicKey =
    vapid.configured && vapid.publicKey ? vapid.publicKey : clientVapidKey || null;

  return {
    configured: Boolean(vapid.configured && activePublicKey),
    publicKey: activePublicKey,
    source: vapid.source,
  };
}

async function ensureSubscribedAndSynced(activePublicKey: string): Promise<boolean> {
  const registration = await ensurePwaServiceWorkerRegistered();
  if (!registration) return false;
  await navigator.serviceWorker.ready;

  const expectedKeyBytes = urlBase64ToUint8Array(activePublicKey);
  let subscription = await registration.pushManager.getSubscription();

  // Re-subscribe automatically if the server VAPID public key changed (e.g., dev server restart or key rotation)
  if (subscription && !subscriptionMatchesServerKey(subscription, expectedKeyBytes)) {
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKeyBytes,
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

  return true;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    !isNativeAndroid() &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

/**
 * Silently syncs Web Push subscription on login / resume when Notification permission
 * has already been granted. Never triggers a permission prompt by itself.
 */
export async function syncBrowserWebPushSilent(): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return false;
  }

  try {
    const vapid = await resolveServerVapidKey();
    if (!vapid.configured || !vapid.publicKey) {
      return false;
    }
    return await ensureSubscribedAndSynced(vapid.publicKey);
  } catch {
    return false;
  }
}

export async function unregisterBrowserWebPush(): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;

    await apiRequest('/api/notifications/web-push/subscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => undefined);
  } catch {
    // Best-effort cleanup before sign out
  }
}

export async function subscribeBrowserWebPush(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (isNativeAndroid()) {
    return registerNativePushNotifications({ promptIfNeeded: true });
  }

  if (!isWebPushSupported()) {
    return {
      ok: false,
      message: 'Web Push notifications are not supported in this browser.',
    };
  }

  const vapid = await resolveServerVapidKey();
  if (!vapid.configured || !vapid.publicKey) {
    return {
      ok: false,
      message:
        'Background Web Push is disabled because server VAPID keys are not set in production. Live in-app alerts remain active.',
    };
  }

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();

  if (permission !== 'granted') {
    return {
      ok: false,
      message:
        permission === 'denied'
          ? 'Notifications are blocked in your browser settings. Enable Notifications for ChatWave in site permissions.'
          : 'Notification permission was dismissed.',
    };
  }

  const synced = await ensureSubscribedAndSynced(vapid.publicKey);
  if (!synced) {
    return {
      ok: false,
      message: 'Service worker registration is not ready yet. Reload and try again.',
    };
  }

  return {
    ok: true,
    message:
      vapid.source === 'generated_dev'
        ? 'Background notifications enabled for this device (using dev VAPID keys).'
        : 'Background notifications enabled for this device.',
  };
}

export async function sendTestWebPushNotification(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!isWebPushSupported()) {
    return { ok: false, message: 'Web Push is not supported on this device.' };
  }
  const synced = await syncBrowserWebPushSilent();
  if (!synced) {
    return {
      ok: false,
      message: 'Enable and register notifications first before testing.',
    };
  }
  const res = await apiRequest<{ ok: boolean; webPushSent?: number; message?: string }>(
    '/api/notifications/web-push/test',
    { method: 'POST' }
  );
  return {
    ok: Boolean(res.ok),
    message: res.ok
      ? 'Test push sent! Check your notification tray (works even when app is minimized or locked).'
      : res.message || 'Push server could not deliver to this browser subscription yet.',
  };
}

export function syncActiveConversationToServiceWorker(conversationId: string | null): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || isNativeAndroid()) {
    return;
  }
  const msg = {
    type: 'CHATWAVE_ACTIVE_CONVERSATION',
    conversationId: conversationId || null,
  };
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage(msg);
  } else {
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage(msg);
      })
      .catch(() => undefined);
  }
}
