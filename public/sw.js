/* eslint-disable no-restricted-globals */
// ChatWave Standards-Based Web Push Service Worker (VAPID — No Firebase)

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {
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

  const options = {
    body: payload.body,
    tag: payload.data?.conversationId || payload.data?.callId || 'chatwave-notification',
    renotify: true,
    requireInteraction: payload.category === 'call',
    data: payload.data || {},
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
