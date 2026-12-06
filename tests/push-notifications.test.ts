import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MulticastMessage } from 'firebase-admin/messaging';
import { getRuntimeFcmConfig } from '../server/config/env.js';
import {
  buildNotificationContentForMessage,
  isConversationMemberMuted,
  persistIncomingMessage,
} from '../server/services/chatService.js';
import {
  buildFcmMulticastPayload,
  isInvalidFcmTokenError,
  sendPushNotification,
} from '../server/services/pushService.js';

function withEnv(overrides: Record<string, string | undefined>, fn: () => void) {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(overrides)) {
    prev[k] = process.env[k];
    if (overrides[k] === undefined) delete process.env[k];
    else process.env[k] = overrides[k];
  }
  try {
    fn();
  } finally {
    for (const k of Object.keys(prev)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

test('FCM Config: resolves FIREBASE_SERVICE_ACCOUNT_JSON and FCM_* env vars cleanly without fake defaults', () => {
  withEnv(
    {
      FIREBASE_SERVICE_ACCOUNT_JSON: undefined,
      FCM_PROJECT_ID: undefined,
      FCM_CLIENT_EMAIL: undefined,
      FCM_PRIVATE_KEY: undefined,
      FIREBASE_PROJECT_ID: undefined,
      FIREBASE_CLIENT_EMAIL: undefined,
      FIREBASE_PRIVATE_KEY: undefined,
    },
    () => {
      assert.equal(getRuntimeFcmConfig().configured, false);
    }
  );

  withEnv(
    {
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        project_id: 'chatwave-prod',
        client_email: 'firebase-adminsdk@chatwave-prod.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n',
      }),
    },
    () => {
      const cfg = getRuntimeFcmConfig();
      assert.equal(cfg.configured, true);
      assert.equal(cfg.projectId, 'chatwave-prod');
      assert.ok(cfg.privateKey?.includes('\nABC\n'));
    }
  );
});

test('FCM Payload: formats high-priority Android notification with channel, icon, sound, vibration, and timestamp', () => {
  const ts = '2026-12-04T12:00:00.000Z';
  const msgPayload = buildFcmMulticastPayload({
    tokens: ['token-1', 'token-2'],
    title: 'Alice',
    body: 'Hello there',
    category: 'message',
    timestamp: ts,
    data: { conversationId: 'conv-1', messageId: 'msg-1' },
  });

  assert.deepEqual(msgPayload.tokens, ['token-1', 'token-2']);
  assert.equal(msgPayload.notification?.title, 'Alice');
  assert.equal(msgPayload.notification?.body, 'Hello there');
  assert.equal(msgPayload.android?.priority, 'high');
  assert.equal(msgPayload.android?.notification?.channelId, 'chatwave_messages');
  assert.equal(msgPayload.android?.notification?.icon, 'ic_stat_chatwave');
  assert.equal(msgPayload.android?.notification?.color, '#059669');
  assert.equal(msgPayload.android?.notification?.sound, 'default');
  assert.equal(msgPayload.android?.notification?.defaultSound, true);
  assert.equal(msgPayload.android?.notification?.defaultVibrateTimings, true);
  assert.equal(msgPayload.android?.notification?.tag, 'msg-1');
  assert.equal(msgPayload.android?.notification?.eventTimestamp?.toISOString(), ts);
  assert.equal(msgPayload.data?.conversationId, 'conv-1');

  const callPayload = buildFcmMulticastPayload({
    tokens: ['token-1'],
    title: 'Alice',
    body: 'Incoming video call',
    category: 'call',
    data: { callId: 'call-99', conversationId: 'conv-1' },
  });
  assert.equal(callPayload.android?.notification?.channelId, 'chatwave_calls');
  assert.equal(callPayload.android?.collapseKey, 'call_call-99');
});

test('FCM Dispatch: supports multi-device delivery, excludes sender, enforces preview privacy, and deactivates invalid tokens', async () => {
  const insertedNotifications: Array<Record<string, unknown>> = [];
  const deactivatedIds: string[] = [];
  const sentBatches: MulticastMessage[] = [];

  const stubSupabase = {
    from(table: string) {
      let op = 'select';
      let updatePayload: Record<string, unknown> | null = null;
      const inFilters: Record<string, unknown[]> = {};

      const builder = {
        select() {
          return builder;
        },
        insert(rows: Array<Record<string, unknown>>) {
          op = 'insert';
          insertedNotifications.push(...rows);
          return Promise.resolve({ error: null });
        },
        update(vals: Record<string, unknown>) {
          op = 'update';
          updatePayload = vals;
          return builder;
        },
        eq() {
          return builder;
        },
        in(col: string, vals: unknown[]) {
          inFilters[col] = vals;
          return builder;
        },
        then(resolve: (res: { data: unknown; error: null }) => void) {
          if (table === 'user_settings') {
            resolve({
              data: [
                {
                  user_id: 'user-b',
                  notify_messages: true,
                  notify_groups: true,
                  notify_calls: true,
                  notify_preview: true,
                },
                {
                  user_id: 'user-c',
                  notify_messages: true,
                  notify_groups: true,
                  notify_calls: true,
                  notify_preview: false,
                },
                {
                  user_id: 'user-muted-pref',
                  notify_messages: false,
                  notify_groups: false,
                  notify_calls: false,
                  notify_preview: true,
                },
              ],
              error: null,
            });
            return;
          }
          if (table === 'device_push_tokens' && op === 'select') {
            resolve({
              data: [
                { id: 'dt-b1', user_id: 'user-b', token: 'valid-b1', platform: 'android' },
                { id: 'dt-b2', user_id: 'user-b', token: 'expired-b2', platform: 'android' },
                { id: 'dt-c1', user_id: 'user-c', token: 'valid-c1', platform: 'android' },
              ],
              error: null,
            });
            return;
          }
          if (table === 'device_push_tokens' && op === 'update') {
            if (updatePayload?.is_active === false && Array.isArray(inFilters.id)) {
              deactivatedIds.push(...(inFilters.id as string[]));
            }
            resolve({ data: [], error: null });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  const result = await sendPushNotification(
    {
      recipientUserIds: ['sender-1', 'user-b', 'user-c', 'user-muted-pref'],
      senderUserId: 'sender-1',
      category: 'message',
      title: 'Alice',
      body: 'Secret meetup at 5pm',
      timestamp: '2026-12-04T12:10:00.000Z',
      data: { conversationId: 'conv-1', messageId: 'msg-500' },
    },
    {
      supabase: stubSupabase,
      fcmMulticastSender: async (msg) => {
        sentBatches.push(msg);
        return {
          successCount: msg.tokens.filter((t) => t !== 'expired-b2').length,
          failureCount: msg.tokens.includes('expired-b2') ? 1 : 0,
          responses: msg.tokens.map((t) =>
            t === 'expired-b2'
              ? {
                  success: false,
                  error: {
                    code: 'messaging/registration-token-not-registered',
                    message: 'Requested entity was not found.',
                  } as never,
                }
              : { success: true, messageId: `fcm-${t}` }
          ),
        };
      },
    }
  );

  // Sender and notify_messages=false user are excluded
  assert.equal(insertedNotifications.length, 2);
  assert.ok(!insertedNotifications.some((n) => n.user_id === 'sender-1'));
  assert.ok(!insertedNotifications.some((n) => n.user_id === 'user-muted-pref'));

  // Two batches: user-b gets preview, user-c gets privacy-masked body
  assert.equal(sentBatches.length, 2);
  const bBatch = sentBatches.find((b) => b.tokens.includes('valid-b1'));
  const cBatch = sentBatches.find((b) => b.tokens.includes('valid-c1'));
  assert.ok(bBatch?.tokens.includes('expired-b2'));
  assert.equal(bBatch?.notification?.body, 'Secret meetup at 5pm');
  assert.equal(cBatch?.notification?.body, 'You have a new message');

  // Expired token was deactivated cleanly
  assert.equal(result.fcmPushSent, 2);
  assert.equal(result.deactivatedFcmTokens, 1);
  assert.deepEqual(deactivatedIds, ['dt-b2']);
  assert.equal(
    isInvalidFcmTokenError({ code: 'messaging/invalid-registration-token' }),
    true
  );
});

test('Messaging Push Integration: respects muted_until, E2EE encryption safety, group titles, and suppresses failed/duplicate saves', async () => {
  const pushCalls: Array<{
    recipients: string[];
    title: string;
    body: string;
    isEncrypted?: boolean;
    category: string;
  }> = [];

  const convId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const senderId = '11111111-1111-4111-8111-111111111111';
  const mutedUser = '22222222-2222-4222-8222-222222222222';
  const activeUser = '33333333-3333-4333-8333-333333333333';
  const expiredMuteUser = '44444444-4444-4444-8444-444444444444';

  let simulateMode: 'ok' | 'duplicate' | 'error' = 'ok';

  const stubSupabase = {
    from(table: string) {
      let op = 'select';
      const builder = {
        select() {
          return builder;
        },
        insert() {
          op = 'insert';
          return builder;
        },
        upsert() {
          op = 'upsert';
          return builder;
        },
        update() {
          op = 'update';
          return builder;
        },
        eq() {
          return builder;
        },
        neq() {
          return builder;
        },
        in() {
          return builder;
        },
        async single() {
          if (table === 'messages' && op === 'insert') {
            if (simulateMode === 'duplicate') {
              return { data: null, error: { code: '23505', message: 'duplicate' } };
            }
            if (simulateMode === 'error') {
              return { data: null, error: { code: '40000', message: 'db failure' } };
            }
            return {
              data: {
                id: 'msg-e2ee-1',
                conversation_id: convId,
                sender_id: senderId,
                client_msg_id: 'c-e2ee-1',
                type: 'text',
                body: null,
                ciphertext: 'AESGCM_CIPHERTEXT_SECRET',
                iv: 'iv-123',
                encryption_status: 'e2ee_verified',
                created_at: '2026-12-04T12:20:00.000Z',
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        async maybeSingle() {
          if (table === 'conversations') {
            return { data: { id: convId, type: 'group' }, error: null };
          }
          if (table === 'groups') {
            return { data: { name: 'Engineering Core', only_admins_message: false }, error: null };
          }
          if (table === 'profiles') {
            return {
              data: { id: senderId, display_name: 'Alice', username: 'alice', avatar_url: null },
              error: null,
            };
          }
          if (table === 'messages') {
            return { data: { id: 'msg-e2ee-1', conversation_id: convId }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve: (res: { data: unknown; error: null }) => void) {
          if (table === 'conversation_members' && op === 'select') {
            resolve({
              data: [
                { user_id: senderId, role: 'owner', muted_until: null },
                {
                  user_id: mutedUser,
                  role: 'member',
                  muted_until: new Date(Date.now() + 3600_000).toISOString(),
                },
                { user_id: activeUser, role: 'member', muted_until: null },
                {
                  user_id: expiredMuteUser,
                  role: 'member',
                  muted_until: new Date(Date.now() - 60_000).toISOString(),
                },
              ],
              error: null,
            });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return builder;
    },
    async rpc() {
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;

  // 1. Successful E2EE group send: notifies only unmuted/expired-mute non-senders with safe preview
  await persistIncomingMessage({
    conversationId: convId,
    senderId,
    payload: {
      client_msg_id: 'c-e2ee-1',
      type: 'text',
      body: null,
      ciphertext: 'AESGCM_CIPHERTEXT_SECRET',
      iv: 'iv-123',
      encryption_status: 'e2ee_verified',
    },
    supabase: stubSupabase,
    pushNotifier: async (p) => {
      pushCalls.push({
        recipients: p.recipientUserIds,
        title: p.title,
        body: p.body,
        isEncrypted: p.isEncrypted,
        category: p.category,
      });
      return { stored: 2, webPushSent: 0, fcmPushSent: 2, deactivatedFcmTokens: 0 };
    },
  });

  assert.equal(pushCalls.length, 1);
  assert.deepEqual(pushCalls[0].recipients, [activeUser, expiredMuteUser]);
  assert.equal(pushCalls[0].category, 'group');
  assert.equal(pushCalls[0].title, 'Alice • Engineering Core');
  assert.equal(pushCalls[0].body, 'You have a new message');
  assert.equal(pushCalls[0].isEncrypted, true);

  // 2. Duplicate retry (23505) must NOT send a duplicate push notification
  simulateMode = 'duplicate';
  const dupRes = await persistIncomingMessage({
    conversationId: convId,
    senderId,
    payload: { client_msg_id: 'c-e2ee-1', type: 'text', body: 'hi' },
    supabase: stubSupabase,
    pushNotifier: async () => {
      throw new Error('Duplicate must not send push');
    },
  });
  assert.equal(dupRes.deduplicated, true);

  // 3. Failed DB save must throw and NOT send push notification
  simulateMode = 'error';
  await assert.rejects(() =>
    persistIncomingMessage({
      conversationId: convId,
      senderId,
      payload: { client_msg_id: 'c-fail-1', type: 'text', body: 'hi' },
      supabase: stubSupabase,
      pushNotifier: async () => {
        throw new Error('Failed save must not send push');
      },
    })
  );

  // Verify helper functions
  assert.equal(isConversationMemberMuted(new Date(Date.now() + 10_000).toISOString()), true);
  assert.equal(isConversationMemberMuted(new Date(Date.now() - 10_000).toISOString()), false);
  assert.equal(
    buildNotificationContentForMessage({
      senderName: 'Bob',
      conversationType: 'direct',
      payload: { type: 'image', body: null, encryption_status: 'transport_only' },
    }).body,
    'Sent a photo'
  );
});

test('Android Native Push Setup: manifest, icon, channels, cold-start tap recovery, and token rotation safety exist in codebase', () => {
  const manifest = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /com\.google\.firebase\.messaging\.default_notification_channel_id/);
  assert.match(manifest, /com\.google\.firebase\.messaging\.default_notification_icon/);
  assert.match(manifest, /ic_stat_chatwave/);

  const iconPath = path.resolve(
    process.cwd(),
    'android/app/src/main/res/drawable/ic_stat_chatwave.xml'
  );
  assert.equal(fs.existsSync(iconPath), true);

  const mainActivity = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/chatwave/app/MainActivity.java'),
    'utf8'
  );
  assert.match(mainActivity, /chatwave_messages/);
  assert.match(mainActivity, /chatwave_calls/);
  assert.match(mainActivity, /IMPORTANCE_HIGH/);

  const guardPlugin = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'android/app/src/main/java/com/chatwave/app/NativePushGuardPlugin.java'
    ),
    'utf8'
  );
  assert.match(guardPlugin, /getInitialNotificationData/);
  assert.match(guardPlugin, /openNotificationSettings/);
  assert.match(guardPlugin, /handleOnNewIntent/);

  const nativePushTs = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/nativePush.ts'),
    'utf8'
  );
  assert.match(nativePushTs, /initNativePushStartupListeners/);
  assert.match(nativePushTs, /clearDeliveredNotificationsForConversation/);
  assert.match(nativePushTs, /pendingConversationId/);

  const notifRouteTs = fs.readFileSync(
    path.resolve(process.cwd(), 'server/routes/notifications.ts'),
    'utf8'
  );
  assert.match(notifRouteTs, /\.neq\('token', parsed\.token\)/);
  assert.match(notifRouteTs, /\/web-push\/test/);
});

test('Web Push Reliability: high urgency + TTL, VAPID key mismatch re-subscribe, and login auto-sync exist', () => {
  const pushServiceTs = fs.readFileSync(
    path.resolve(process.cwd(), 'server/services/pushService.ts'),
    'utf8'
  );
  assert.match(pushServiceTs, /urgency:\s*'high'/);
  assert.match(pushServiceTs, /TTL:\s*webPushTtlSeconds/);
  assert.match(pushServiceTs, /statusCode === 401 \|\|[\s\S]*statusCode === 403/);

  const webPushTs = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/webPush.ts'),
    'utf8'
  );
  assert.match(webPushTs, /syncBrowserWebPushSilent/);
  assert.match(webPushTs, /subscriptionMatchesServerKey/);
  assert.match(webPushTs, /subscription\.unsubscribe\(\)/);
  assert.match(webPushTs, /unregisterBrowserWebPush/);

  const authContextTs = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AuthContext.tsx'),
    'utf8'
  );
  assert.match(authContextTs, /syncBrowserWebPushSilent/);
  assert.match(authContextTs, /unregisterBrowserWebPush/);
});
