import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type Token,
} from '@capacitor/push-notifications';
import { apiRequest } from './api';

interface NativePushGuardPlugin {
  isFirebaseReady(): Promise<{ ready: boolean }>;
}

const NativePushGuard = registerPlugin<NativePushGuardPlugin>('NativePushGuard');

const DEVICE_ID_STORAGE_KEY = 'cw_push_device_id';
const DEVICE_TOKEN_STORAGE_KEY = 'cw_fcm_token';

let listenersInitialized = false;
let activeConversationOpenHandler: ((conversationId: string) => void) | null = null;

async function isNativeFirebaseReady(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  if (Capacitor.getPlatform() !== 'android') return true;
  try {
    const res = await NativePushGuard.isFirebaseReady();
    return Boolean(res?.ready);
  } catch {
    return false;
  }
}

function getPersistentDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const created = `android-${crypto.randomUUID()}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `android-${Date.now()}`;
  }
}

export function setPushNotificationNavigationHandler(
  handler: ((conversationId: string) => void) | null
): void {
  activeConversationOpenHandler = handler;
}

async function ensureAndroidNotificationChannel(): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  try {
    await PushNotifications.createChannel({
      id: 'chatwave_messages',
      name: 'Messages & Calls',
      description: 'Real-time ChatWave message and call alerts',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // Channel creation can fail harmlessly on older Android OS versions (<8.0)
  }
}

async function attachPushListeners(): Promise<void> {
  if (listenersInitialized || !Capacitor.isNativePlatform()) return;
  listenersInitialized = true;

  await PushNotifications.addListener('registration', async (token: Token) => {
    try {
      if (!token.value) return;
      localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token.value);
      await apiRequest('/api/notifications/device-push/register', {
        method: 'POST',
        body: JSON.stringify({
          device_id: getPersistentDeviceId(),
          platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
          provider: 'fcm',
          token: token.value,
        }),
      });
    } catch {
      // Backend will retry on next foreground/profile refresh
    }
  });

  await PushNotifications.addListener('registrationError', () => {
    // Expected if google-services.json has not been configured in Android build yet
  });

  await PushNotifications.addListener(
    'pushNotificationReceived',
    (_notification: PushNotificationSchema) => {
      // Foreground messages already update live via Socket.IO & Supabase Realtime
    }
  );

  await PushNotifications.addListener(
    'pushNotificationActionPerformed',
    (action: ActionPerformed) => {
      const data = action.notification.data as Record<string, string> | undefined;
      const conversationId = data?.conversationId;
      if (conversationId) {
        if (activeConversationOpenHandler) {
          activeConversationOpenHandler(conversationId);
        } else {
          window.dispatchEvent(
            new CustomEvent('chatwave:open-conversation', { detail: { conversationId } })
          );
        }
      }
    }
  );
}

/**
 * Registers native Android/iOS push notifications via Capacitor PushNotifications (FCM).
 * Verifies FirebaseApp is initialized before calling PushNotifications.register() because
 * @capacitor/push-notifications crashes the Android process if google-services.json is absent.
 */
export async function registerNativePushNotifications(options?: {
  promptIfNeeded?: boolean;
}): Promise<{ ok: boolean; message: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, message: 'Native push is only available on mobile devices.' };
  }

  try {
    await ensureAndroidNotificationChannel();

    const firebaseReady = await isNativeFirebaseReady();
    if (!firebaseReady) {
      return {
        ok: false,
        message:
          'Background FCM push is disabled because android/app/google-services.json is not bundled in this APK.',
      };
    }

    await attachPushListeners();

    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
      if (options?.promptIfNeeded === false) {
        return {
          ok: false,
          message: 'Android notification permission not granted yet.',
        };
      }
      perm = await PushNotifications.requestPermissions();
    }

    if (perm.receive !== 'granted') {
      return {
        ok: false,
        message: 'Android notification permission denied. Enable it in App Settings.',
      };
    }

    await PushNotifications.register();
    return {
      ok: true,
      message: 'Android push registration requested via Capacitor FCM.',
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Native Firebase FCM is not initialized yet in this Android build.';
    return {
      ok: false,
      message: `${msg} Add android/app/google-services.json and server FCM credentials to enable background push.`,
    };
  }
}

export async function unregisterNativePushNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const cachedToken = localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY) || undefined;
  const deviceId = getPersistentDeviceId();

  try {
    await apiRequest('/api/notifications/device-push/unregister', {
      method: 'POST',
      body: JSON.stringify({
        device_id: deviceId,
        ...(cachedToken ? { token: cachedToken } : {}),
      }),
    });
  } catch {
    // Best-effort cleanup before session signOut
  }

  try {
    localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY);
    if (await isNativeFirebaseReady()) {
      await PushNotifications.unregister();
    }
  } catch {
    // Ignore when FCM is unconfigured
  }
}
