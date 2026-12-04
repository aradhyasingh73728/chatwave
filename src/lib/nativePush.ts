import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type Token,
} from '@capacitor/push-notifications';
import { apiRequest } from './api';

interface NativePushGuardPlugin {
  isFirebaseReady(): Promise<{ ready: boolean }>;
  getInitialNotificationData(): Promise<{ data: Record<string, string> | null }>;
  openNotificationSettings(): Promise<void>;
  addListener(
    eventName: 'notificationTapped',
    listenerFunc: (data: Record<string, string>) => void
  ): Promise<PluginListenerHandle>;
}

const NativePushGuard = registerPlugin<NativePushGuardPlugin>('NativePushGuard');

const DEVICE_ID_STORAGE_KEY = 'cw_push_device_id';
const DEVICE_TOKEN_STORAGE_KEY = 'cw_fcm_token';
const MAX_SEEN_FG_IDS = 100;

let listenersInitialized = false;
let startupTapInitialized = false;
let activeConversationOpenHandler: ((conversationId: string) => void) | null = null;
let pendingConversationId: string | null = null;
let activeConversationId: string | null = null;
let lastSyncedToken: string | null = null;
const seenForegroundMessageIds = new Set<string>();

export async function isNativeFirebaseReady(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  if (Capacitor.getPlatform() !== 'android') return true;
  try {
    const res = await NativePushGuard.isFirebaseReady();
    return Boolean(res?.ready);
  } catch {
    return false;
  }
}

export async function openNativeNotificationSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  try {
    await NativePushGuard.openNotificationSettings();
    return true;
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

function dispatchConversationOpen(conversationId?: string | null): void {
  const cleanId = (conversationId || '').trim();
  if (!cleanId) return;

  if (activeConversationOpenHandler) {
    pendingConversationId = null;
    activeConversationOpenHandler(cleanId);
    return;
  }

  pendingConversationId = cleanId;
  window.dispatchEvent(
    new CustomEvent('chatwave:open-conversation', { detail: { conversationId: cleanId } })
  );
}

export function setPushNotificationNavigationHandler(
  handler: ((conversationId: string) => void) | null
): void {
  activeConversationOpenHandler = handler;
  if (handler && pendingConversationId) {
    const targetId = pendingConversationId;
    pendingConversationId = null;
    handler(targetId);
  }
}

export function setActivePushConversationId(conversationId: string | null): void {
  activeConversationId = conversationId;
}

export async function clearDeliveredNotificationsForConversation(
  conversationId: string | null
): Promise<void> {
  if (!conversationId || !Capacitor.isNativePlatform()) return;
  if (!(await isNativeFirebaseReady())) return;
  try {
    const { notifications } = await PushNotifications.getDeliveredNotifications();
    const matching = (notifications || []).filter((n) => {
      const data = n.data as Record<string, unknown> | undefined;
      return String(data?.conversationId || '') === conversationId;
    });
    if (matching.length > 0) {
      await PushNotifications.removeDeliveredNotifications({ notifications: matching });
    }
  } catch {
    // Ignore when permission or notification manager is unavailable
  }
}

async function ensureAndroidNotificationChannels(): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  try {
    await PushNotifications.createChannel({
      id: 'chatwave_messages',
      name: 'Messages',
      description: 'Real-time ChatWave message notifications',
      importance: 4,
      visibility: 0,
      vibration: true,
      sound: 'default',
    });
    await PushNotifications.createChannel({
      id: 'chatwave_calls',
      name: 'Calls',
      description: 'Incoming ChatWave voice and video call alerts',
      importance: 4,
      visibility: 1,
      vibration: true,
      sound: 'default',
    });
  } catch {
    // Channel creation can fail harmlessly on older Android OS versions (<8.0)
  }
}

async function syncTokenWithBackend(tokenValue: string, force = false): Promise<void> {
  const cleanToken = (tokenValue || '').trim();
  if (!cleanToken) return;
  localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, cleanToken);
  if (!force && lastSyncedToken === cleanToken) return;

  try {
    await apiRequest('/api/notifications/device-push/register', {
      method: 'POST',
      body: JSON.stringify({
        device_id: getPersistentDeviceId(),
        platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
        provider: 'fcm',
        token: cleanToken,
      }),
    });
    lastSyncedToken = cleanToken;
  } catch {
    // Will retry automatically on next foreground resume or profile refresh
  }
}

function trackForegroundMessageId(messageId?: string): boolean {
  if (!messageId) return true;
  if (seenForegroundMessageIds.has(messageId)) {
    return false;
  }
  seenForegroundMessageIds.add(messageId);
  if (seenForegroundMessageIds.size > MAX_SEEN_FG_IDS) {
    const first = seenForegroundMessageIds.values().next().value;
    if (first) seenForegroundMessageIds.delete(first);
  }
  return true;
}

async function attachPushListeners(): Promise<void> {
  if (listenersInitialized || !Capacitor.isNativePlatform()) return;
  listenersInitialized = true;

  await PushNotifications.addListener('registration', async (token: Token) => {
    await syncTokenWithBackend(token.value, true);
  });

  await PushNotifications.addListener('registrationError', () => {
    // Expected if google-services.json is missing or Google Play Services unavailable
  });

  await PushNotifications.addListener(
    'pushNotificationReceived',
    (notification: PushNotificationSchema) => {
      const data = notification.data as Record<string, string> | undefined;
      const conversationId = data?.conversationId;
      const messageId = data?.messageId || notification.id;

      trackForegroundMessageId(messageId);

      // If user is already actively viewing this conversation, clear tray alert cleanly
      if (
        conversationId &&
        activeConversationId === conversationId &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        void clearDeliveredNotificationsForConversation(conversationId);
      }
    }
  );

  await PushNotifications.addListener(
    'pushNotificationActionPerformed',
    (action: ActionPerformed) => {
      const data = action.notification.data as Record<string, string> | undefined;
      dispatchConversationOpen(data?.conversationId);
    }
  );
}

/**
 * Initializes cold-start & warm-start notification tap recovery and FCM listeners
 * as soon as the app boots, before auth/workspace completes loading.
 */
export async function initNativePushStartupListeners(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  if (!startupTapInitialized) {
    startupTapInitialized = true;
    try {
      await NativePushGuard.addListener('notificationTapped', (data) => {
        dispatchConversationOpen(data?.conversationId);
      });
      const initial = await NativePushGuard.getInitialNotificationData();
      if (initial?.data?.conversationId) {
        dispatchConversationOpen(initial.data.conversationId);
      }
    } catch {
      // Ignore on non-Android or unsupported environments
    }
  }

  await ensureAndroidNotificationChannels();

  if (await isNativeFirebaseReady()) {
    await attachPushListeners();
  }
}

/**
 * Registers native Android/iOS push notifications via Capacitor PushNotifications (FCM).
 * Verifies FirebaseApp is initialized before calling PushNotifications.register() because
 * @capacitor/push-notifications throws/crashes if google-services.json is absent.
 */
export async function registerNativePushNotifications(options?: {
  promptIfNeeded?: boolean;
}): Promise<{ ok: boolean; message: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, message: 'Native push is only available on mobile devices.' };
  }

  try {
    await initNativePushStartupListeners();

    const firebaseReady = await isNativeFirebaseReady();
    if (!firebaseReady) {
      return {
        ok: false,
        message:
          'Background FCM push is not bundled yet: add android/app/google-services.json and rebuild the APK.',
      };
    }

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

    const cachedToken = localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY);
    if (cachedToken) {
      void syncTokenWithBackend(cachedToken, false);
    }

    await PushNotifications.register();
    return {
      ok: true,
      message: 'Android FCM push device registered.',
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

export async function syncNativePushRegistration(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (!(await isNativeFirebaseReady())) return;

  try {
    const perm = await PushNotifications.checkPermissions();
    if (perm.receive !== 'granted') return;

    const cachedToken = localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY);
    if (cachedToken && !lastSyncedToken) {
      await syncTokenWithBackend(cachedToken, true);
    }
    await PushNotifications.register();
  } catch {
    // Best-effort token refresh on foreground resume
  }
}

export async function unregisterNativePushNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const cachedToken = localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY) || undefined;
  const deviceId = getPersistentDeviceId();
  lastSyncedToken = null;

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
