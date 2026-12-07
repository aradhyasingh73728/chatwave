import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

interface SWNotificationData {
  conversationId?: string;
  callId?: string;
  [key: string]: unknown;
}

interface SWPushPayload {
  title?: string;
  body?: string;
  category?: string;
  timestamp?: string | number;
  data?: SWNotificationData;
}

interface SWWindowClient {
  url: string;
  focused?: boolean;
  visibilityState?: DocumentVisibilityState;
  focus: () => Promise<SWWindowClient>;
  navigate?: (url: string) => Promise<SWWindowClient | null>;
  postMessage: (message: unknown) => void;
}

interface SWExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWPushEvent extends SWExtendableEvent {
  data?: {
    json: () => SWPushPayload;
    text: () => string;
  } | null;
}

interface SWNotificationEvent extends SWExtendableEvent {
  notification: Notification & { data?: SWNotificationData };
}

interface SWExtendableMessageEvent extends SWExtendableEvent {
  data?: { type?: string; conversationId?: string | null } | null;
}

interface ChatWaveSWScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  location: Location;
  skipWaiting: () => Promise<void>;
  clients: {
    claim: () => Promise<void>;
    matchAll: (opts: { type: 'window'; includeUncontrolled?: boolean }) => Promise<SWWindowClient[]>;
    openWindow: (url: string) => Promise<SWWindowClient | null>;
  };
  registration: ServiceWorkerRegistration;
  addEventListener: {
    (type: 'activate', listener: (event: SWExtendableEvent) => void): void;
    (type: 'message', listener: (event: SWExtendableMessageEvent) => void): void;
    (type: 'push', listener: (event: SWPushEvent) => void): void;
    (type: 'notificationclick', listener: (event: SWNotificationEvent) => void): void;
  };
}

const sw = self as unknown as ChatWaveSWScope;
let activeConversationIdInUi: string | null = null;

cleanupOutdatedCaches();
precacheAndRoute((self as unknown as ChatWaveSWScope).__WB_MANIFEST);

sw.addEventListener('activate', (event) => {
  event.waitUntil(sw.clients.claim());
});

// Safe app update trigger and active conversation sync from UI
sw.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(sw.skipWaiting());
    return;
  }
  if (event.data?.type === 'CHATWAVE_ACTIVE_CONVERSATION') {
    activeConversationIdInUi =
      typeof event.data.conversationId === 'string' && event.data.conversationId.trim()
        ? event.data.conversationId.trim()
        : null;
  }
});

// NEVER cache private chat messages, auth tokens, API responses, realtime sockets, or FCM endpoints
registerRoute(
  ({ url, request }) => {
    if (request.headers.has('Authorization')) return true;
    if (url.pathname.startsWith('/api/')) return true;
    if (url.pathname.startsWith('/socket.io/')) return true;
    if (url.pathname === '/firebase-messaging-sw.js') return true;
    if (url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in')) return true;
    if (url.hostname.includes('fcm.googleapis.com') || url.hostname.includes('firebase')) return true;
    return false;
  },
  new NetworkOnly()
);

// Cache Google Fonts stylesheets & font binaries
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'chatwave-google-fonts',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

// Cache same-origin static visual assets & custom icons
registerRoute(
  ({ url, request }) =>
    url.origin === sw.location.origin &&
    !url.pathname.startsWith('/api/') &&
    (request.destination === 'image' || request.destination === 'font' || url.pathname.startsWith('/icons/')),
  new StaleWhileRevalidate({
    cacheName: 'chatwave-static-assets',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 60,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  })
);

// Navigation fallback: NetworkFirst -> precached SPA shell (/index.html) -> precached /offline.html
const networkFirstNav = new NetworkFirst({
  cacheName: 'chatwave-pages',
  networkTimeoutSeconds: 4,
  plugins: [new CacheableResponsePlugin({ statuses: [200] })],
});

const navigationRoute = new NavigationRoute(
  async (params) => {
    try {
      const response = await networkFirstNav.handle(params);
      if (response) return response;
    } catch {
      // Network offline or timeout — fall back below
    }

    const appShell = (await matchPrecache('index.html')) || (await matchPrecache('/index.html'));
    if (appShell) return appShell;

    const offlinePage =
      (await matchPrecache('offline.html')) || (await matchPrecache('/offline.html'));
    if (offlinePage) return offlinePage;

    return Response.error();
  },
  {
    denylist: [
      /^\/api\//,
      /^\/socket\.io\//,
      /^\/firebase-messaging-sw\.js$/,
      /^\/__vite_hmr/,
      /^\/offline\.html$/,
    ],
  }
);

registerRoute(navigationRoute);

// Standards-based Web Push (VAPID) handler — integrated in single unified SW
sw.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload: SWPushPayload = {
    title: 'ChatWave',
    body: 'New activity',
    category: 'message',
    data: {},
  };

  try {
    payload = { ...payload, ...event.data.json() };
  } catch {
    payload.body = event.data.text() || 'New message';
  }

  const notificationData = payload.data || {};
  const conversationId =
    typeof notificationData.conversationId === 'string'
      ? notificationData.conversationId.trim()
      : '';
  const isTestPush = notificationData.type === 'test_push';
  const isCall = payload.category === 'call';
  const tag = isCall && notificationData.callId
    ? `chatwave-call-${String(notificationData.callId)}`
    : conversationId
      ? `chatwave-conv-${conversationId}`
      : 'chatwave-notification';
  const parsedTs =
    typeof payload.timestamp === 'number'
      ? payload.timestamp
      : typeof payload.timestamp === 'string'
        ? Date.parse(payload.timestamp)
        : NaN;
  const timestamp = Number.isFinite(parsedTs) ? parsedTs : Date.now();

  event.waitUntil(
    (async () => {
      const clients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const hasFocusedActiveConv =
        !isTestPush &&
        !isCall &&
        Boolean(conversationId) &&
        activeConversationIdInUi === conversationId &&
        clients.some((c) => c.visibilityState === 'visible' && c.focused !== false);

      for (const client of clients) {
        try {
          client.postMessage({
            type: 'CHATWAVE_PUSH_RECEIVED',
            category: payload.category,
            data: notificationData,
          });
        } catch {
          // Ignore unreachable window client
        }
      }

      if (hasFocusedActiveConv) {
        return;
      }

      await sw.registration.showNotification(payload.title || 'ChatWave', {
        body: payload.body || 'New activity',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        vibrate: isCall ? [400, 200, 400, 200, 400] : [200, 100, 200],
        timestamp,
        tag,
        renotify: true,
        requireInteraction: isCall,
        data: notificationData,
      } as NotificationOptions);
    })()
  );
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification?.data || {}) as SWNotificationData;
  const conversationId = typeof data.conversationId === 'string' ? data.conversationId.trim() : '';
  const targetUrl = conversationId
    ? `/?conversationId=${encodeURIComponent(conversationId)}`
    : '/';

  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          try {
            await client.focus();
            client.postMessage({
              type: 'CHATWAVE_NOTIFICATION_CLICK',
              conversationId,
              data,
            });
            return client;
          } catch {
            // Fall through to openWindow
          }
        }
      }
      if (sw.clients.openWindow) {
        return sw.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
