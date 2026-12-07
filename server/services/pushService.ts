import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cert, getApps, initializeApp, type App as FirebaseApp } from 'firebase-admin/app';
import {
  getMessaging,
  type BatchResponse,
  type MulticastMessage,
} from 'firebase-admin/messaging';
import { sendNotification, setVapidDetails } from 'web-push';
import { getRuntimeFcmConfig, getRuntimeVapidConfig } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';

let configuredVapidSignature: string | null = null;
let cachedFirebaseApp: {
  signature: string;
  app: FirebaseApp;
} | null = null;

function ensureWebPush(): boolean {
  const vapid = getRuntimeVapidConfig();
  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    return false;
  }
  const signature = `${vapid.subject}|${vapid.publicKey}`;
  if (configuredVapidSignature !== signature) {
    setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    configuredVapidSignature = signature;
  }
  return true;
}

function getFirebaseAdminApp(): FirebaseApp | null {
  const fcm = getRuntimeFcmConfig();
  if (!fcm.configured || !fcm.projectId || !fcm.clientEmail || !fcm.privateKey) {
    return null;
  }

  const signature = createHash('sha256')
    .update(`${fcm.projectId}|${fcm.clientEmail}|${fcm.privateKey}`)
    .digest('hex')
    .slice(0, 16);

  if (cachedFirebaseApp && cachedFirebaseApp.signature === signature) {
    return cachedFirebaseApp.app;
  }

  const appName = `chatwave-fcm-${signature}`;
  const existing = getApps().find((a) => a.name === appName);
  const app =
    existing ||
    initializeApp(
      {
        credential: cert({
          projectId: fcm.projectId,
          clientEmail: fcm.clientEmail,
          privateKey: fcm.privateKey,
        }),
      },
      appName
    );

  cachedFirebaseApp = { signature, app };
  return app;
}

export function isInvalidFcmTokenError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '');
  return (
    /registration-token-not-registered|invalid-registration-token|mismatched-credential|invalid-argument/i.test(
      code
    ) || /UNREGISTERED|NOT_FOUND|Requested entity was not found|Invalid registration token/i.test(msg)
  );
}

export interface PushPayload {
  recipientUserIds: string[];
  senderUserId?: string;
  category: 'message' | 'group' | 'call';
  title: string;
  body: string;
  timestamp?: string;
  isEncrypted?: boolean;
  data?: Record<string, string>;
}

export type FcmMulticastSender = (message: MulticastMessage) => Promise<BatchResponse>;

export function buildFcmMulticastPayload(params: {
  tokens: string[];
  title: string;
  body: string;
  category: 'message' | 'group' | 'call';
  timestamp?: string;
  data?: Record<string, string>;
}): MulticastMessage {
  const stringData: Record<string, string> = {
    category: params.category,
  };

  for (const [k, v] of Object.entries(params.data || {})) {
    if (v !== undefined && v !== null) {
      stringData[k] = String(v);
    }
  }

  const parsedDate = params.timestamp ? new Date(params.timestamp) : new Date();
  const eventTimestamp = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const channelId = params.category === 'call' ? 'chatwave_calls' : 'chatwave_messages';
  const tag =
    stringData.messageId ||
    (stringData.callId ? `call:${stringData.callId}` : undefined);

  return {
    tokens: params.tokens,
    notification: {
      title: params.title,
      body: params.body,
    },
    data: stringData,
    android: {
      priority: 'high',
      ttl: params.category === 'call' ? 60_000 : 28 * 24 * 3600 * 1000,
      ...(params.category === 'call' && stringData.callId
        ? { collapseKey: `call_${stringData.callId}` }
        : {}),
      notification: {
        channelId,
        icon: 'ic_stat_chatwave',
        color: '#059669',
        sound: 'default',
        defaultSound: true,
        defaultVibrateTimings: true,
        eventTimestamp,
        ...(tag ? { tag } : {}),
      },
    },
  };
}

/**
 * Dispatches notifications across three channels:
 * 1. Persists in `public.notifications` (powers Supabase Realtime in-app & history feed)
 * 2. Browser Web Push (VAPID via `web_push_subscriptions`)
 * 3. Native Android/iOS Push (Firebase Admin SDK -> FCM HTTP v1 via `device_push_tokens`)
 */
export async function sendPushNotification(
  payload: PushPayload,
  deps?: {
    supabase?: SupabaseClient | null;
    fcmMulticastSender?: FcmMulticastSender | null;
  }
): Promise<{
  stored: number;
  webPushSent: number;
  fcmPushSent: number;
  deactivatedFcmTokens: number;
  skippedReason?: string;
}> {
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdmin();
  const candidateRecipients = Array.from(
    new Set(
      payload.recipientUserIds.filter(
        (uid) => Boolean(uid) && uid !== payload.senderUserId
      )
    )
  );

  if (!supabase || candidateRecipients.length === 0) {
    return {
      stored: 0,
      webPushSent: 0,
      fcmPushSent: 0,
      deactivatedFcmTokens: 0,
      skippedReason: 'SUPABASE_UNCONFIGURED_OR_EMPTY',
    };
  }

  // Respect per-user notification preferences & preview privacy
  const { data: settingsRows } = await supabase
    .from('user_settings')
    .select('user_id, notify_messages, notify_groups, notify_calls, notify_preview')
    .in('user_id', candidateRecipients);

  const settingsMap = new Map(
    (settingsRows || []).map((row) => [row.user_id as string, row])
  );

  const allowedUsers = candidateRecipients.filter((uid) => {
    const s = settingsMap.get(uid);
    if (!s) return true;
    if (payload.category === 'message') return Boolean(s.notify_messages);
    if (payload.category === 'group') return Boolean(s.notify_groups);
    if (payload.category === 'call') return Boolean(s.notify_calls);
    return true;
  });

  if (allowedUsers.length === 0) {
    return {
      stored: 0,
      webPushSent: 0,
      fcmPushSent: 0,
      deactivatedFcmTokens: 0,
      skippedReason: 'USER_PREFERENCES_DISABLED',
    };
  }

  const resolveBodyForUser = (uid: string): string => {
    const userSettings = settingsMap.get(uid);
    const hidePreview = Boolean(userSettings && userSettings.notify_preview === false);
    if (payload.isEncrypted || hidePreview) {
      return payload.category === 'call' ? 'Incoming call' : 'You have a new message';
    }
    return payload.body;
  };

  // 1. Insert into Supabase notifications table
  const notificationRows = allowedUsers.map((uid) => ({
    user_id: uid,
    category: payload.category,
    title: payload.title,
    body: resolveBodyForUser(uid),
    data: payload.data || {},
  }));

  const { error: insertErr } = await supabase.from('notifications').insert(notificationRows);
  const storedCount = insertErr ? 0 : notificationRows.length;

async function sendWebPushWithRetry(
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payloadJson: string,
  options: { TTL: number; urgency: 'high' }
): Promise<void> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await sendNotification(subscription, payloadJson, options);
      return;
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      const isTransient =
        !statusCode || statusCode === 429 || (statusCode >= 500 && statusCode < 600);
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, attempt * 250));
    }
  }
}

  // 2. Browser Web Push (VAPID) — parallel dispatch with transient retries
  let webPushSent = 0;
  if (ensureWebPush()) {
    const { data: subs } = await supabase
      .from('web_push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
      .in('user_id', allowedUsers)
      .eq('is_active', true);

    const staleWebIds: string[] = [];
    const webPushTtlSeconds = payload.category === 'call' ? 60 : 28 * 24 * 3600;

    await Promise.allSettled(
      (subs || []).map(async (sub) => {
        const notificationBody = resolveBodyForUser(sub.user_id as string);
        try {
          await sendWebPushWithRetry(
            {
              endpoint: sub.endpoint as string,
              keys: {
                p256dh: sub.p256dh as string,
                auth: sub.auth as string,
              },
            },
            JSON.stringify({
              title: payload.title,
              body: notificationBody,
              category: payload.category,
              timestamp: payload.timestamp,
              data: payload.data || {},
            }),
            {
              TTL: webPushTtlSeconds,
              urgency: 'high',
            }
          );
          webPushSent += 1;
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          const body = (err as { body?: string })?.body || '';
          console.warn(
            `[ChatWave Push] Web Push delivery failed (status=${statusCode || 'network'}, category=${payload.category}): ${body.slice(0, 120)}`
          );
          if (
            statusCode === 404 ||
            statusCode === 410 ||
            statusCode === 401 ||
            statusCode === 403 ||
            (statusCode === 400 && /vapid|expired|unsubscribed/i.test(body))
          ) {
            staleWebIds.push(sub.id as string);
          }
        }
      })
    );

    if (staleWebIds.length > 0) {
      await supabase
        .from('web_push_subscriptions')
        .update({ is_active: false })
        .in('id', staleWebIds);
    }
  }

  // 3. Native Mobile FCM Push via Firebase Admin SDK
  let fcmPushSent = 0;
  const staleDeviceIds: string[] = [];

  let multicastSender: FcmMulticastSender | null = null;
  if (deps?.fcmMulticastSender !== undefined) {
    multicastSender = deps.fcmMulticastSender;
  } else {
    const firebaseApp = getFirebaseAdminApp();
    if (firebaseApp) {
      const messaging = getMessaging(firebaseApp);
      multicastSender = (msg) => messaging.sendEachForMulticast(msg);
    }
  }

  if (multicastSender) {
    const { data: deviceTokens } = await supabase
      .from('device_push_tokens')
      .select('id, user_id, token, platform')
      .in('user_id', allowedUsers)
      .eq('is_active', true)
      .eq('provider', 'fcm');

    // Group active device tokens by resolved privacy body so users with notify_preview=false
    // receive privacy-masked payloads while still benefiting from multicast batching.
    const tokensByBody = new Map<string, Array<{ id: string; token: string }>>();
    for (const dt of deviceTokens || []) {
      const tokenStr = String(dt.token || '').trim();
      if (!tokenStr) continue;
      const resolvedBody = resolveBodyForUser(dt.user_id as string);
      const list = tokensByBody.get(resolvedBody) || [];
      list.push({ id: dt.id as string, token: tokenStr });
      tokensByBody.set(resolvedBody, list);
    }

    for (const [resolvedBody, targets] of tokensByBody.entries()) {
      // FCM multicast supports up to 500 tokens per batch
      for (let i = 0; i < targets.length; i += 500) {
        const chunk = targets.slice(i, i + 500);
        const multicastMessage = buildFcmMulticastPayload({
          tokens: chunk.map((t) => t.token),
          title: payload.title,
          body: resolvedBody,
          category: payload.category,
          timestamp: payload.timestamp,
          data: payload.data,
        });

        for (let attempt = 1; attempt <= 2; attempt += 1) {
          try {
            const batchRes = await multicastSender(multicastMessage);
            fcmPushSent += batchRes.successCount;

            batchRes.responses.forEach((resp, idx) => {
              if (!resp.success && isInvalidFcmTokenError(resp.error)) {
                staleDeviceIds.push(chunk[idx].id);
              } else if (!resp.success && resp.error) {
                console.warn(
                  `[ChatWave Push] FCM item failed (code=${resp.error.code || 'unknown'}, category=${payload.category})`
                );
              }
            });
            break;
          } catch (err) {
            if (attempt === 2) {
              console.warn(
                `[ChatWave Push] FCM batch failed after retry (category=${payload.category}):`,
                err instanceof Error ? err.message : 'unknown error'
              );
            } else {
              await new Promise((r) => setTimeout(r, 250));
            }
          }
        }
      }
    }

    if (staleDeviceIds.length > 0) {
      await supabase
        .from('device_push_tokens')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .in('id', staleDeviceIds);
    }
  }

  return {
    stored: storedCount,
    webPushSent,
    fcmPushSent,
    deactivatedFcmTokens: staleDeviceIds.length,
  };
}
