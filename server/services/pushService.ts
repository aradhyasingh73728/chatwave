import { createSign } from 'node:crypto';
import { getRuntimeFcmConfig, getRuntimeVapidConfig } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { sendNotification, setVapidDetails } from 'web-push';

let configuredVapidSignature: string | null = null;
let cachedGoogleAccessToken: {
  token: string;
  expiresAtMs: number;
  cacheKey: string;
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

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getFcmAccessToken(): Promise<{ projectId: string; accessToken: string } | null> {
  const fcm = getRuntimeFcmConfig();
  if (!fcm.configured || !fcm.projectId || !fcm.clientEmail || !fcm.privateKey) {
    return null;
  }

  const nowMs = Date.now();
  const cacheKey = `${fcm.projectId}:${fcm.clientEmail}`;
  if (
    cachedGoogleAccessToken &&
    cachedGoogleAccessToken.cacheKey === cacheKey &&
    cachedGoogleAccessToken.expiresAtMs - 60_000 > nowMs
  ) {
    return { projectId: fcm.projectId, accessToken: cachedGoogleAccessToken.token };
  }

  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: fcm.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(fcm.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    return null;
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) {
    return null;
  }

  cachedGoogleAccessToken = {
    token: tokenJson.access_token,
    expiresAtMs: nowMs + (tokenJson.expires_in || 3600) * 1000,
    cacheKey,
  };

  return { projectId: fcm.projectId, accessToken: tokenJson.access_token };
}

export interface PushPayload {
  recipientUserIds: string[];
  category: 'message' | 'group' | 'call';
  title: string;
  body: string;
  data?: Record<string, string>;
}

/**
 * Dispatches notifications across three channels:
 * 1. Persists in `public.notifications` (powers Supabase Realtime in-app & history feed)
 * 2. Browser Web Push (VAPID via `web_push_subscriptions`)
 * 3. Native Android/iOS Push (FCM HTTP v1 via `device_push_tokens` when configured)
 */
export async function sendPushNotification(payload: PushPayload): Promise<{
  stored: number;
  webPushSent: number;
  fcmPushSent: number;
  skippedReason?: string;
}> {
  const supabase = getSupabaseAdmin();
  if (!supabase || payload.recipientUserIds.length === 0) {
    return {
      stored: 0,
      webPushSent: 0,
      fcmPushSent: 0,
      skippedReason: 'SUPABASE_UNCONFIGURED_OR_EMPTY',
    };
  }

  // Respect per-user notification preferences & preview privacy
  const { data: settingsRows } = await supabase
    .from('user_settings')
    .select('user_id, notify_messages, notify_groups, notify_calls, notify_preview')
    .in('user_id', payload.recipientUserIds);

  const settingsMap = new Map(
    (settingsRows || []).map((row) => [row.user_id as string, row])
  );

  const allowedUsers = payload.recipientUserIds.filter((uid) => {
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
      skippedReason: 'USER_PREFERENCES_DISABLED',
    };
  }

  const resolveBodyForUser = (uid: string): string => {
    const userSettings = settingsMap.get(uid);
    const hidePreview = userSettings && userSettings.notify_preview === false;
    return hidePreview
      ? payload.category === 'call'
        ? 'Incoming call'
        : 'New encrypted message'
      : payload.body;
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

  // 2. Browser Web Push (VAPID)
  let webPushSent = 0;
  if (ensureWebPush()) {
    const { data: subs } = await supabase
      .from('web_push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
      .in('user_id', allowedUsers)
      .eq('is_active', true);

    const staleWebIds: string[] = [];
    for (const sub of subs || []) {
      const notificationBody = resolveBodyForUser(sub.user_id as string);
      try {
        await sendNotification(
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
            data: payload.data || {},
          })
        );
        webPushSent += 1;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          staleWebIds.push(sub.id as string);
        }
      }
    }

    if (staleWebIds.length > 0) {
      await supabase
        .from('web_push_subscriptions')
        .update({ is_active: false })
        .in('id', staleWebIds);
    }
  }

  // 3. Native Mobile FCM HTTP v1 Push
  let fcmPushSent = 0;
  const fcmAuth = await getFcmAccessToken().catch(() => null);
  if (fcmAuth) {
    const { data: deviceTokens } = await supabase
      .from('device_push_tokens')
      .select('id, user_id, token, platform')
      .in('user_id', allowedUsers)
      .eq('is_active', true)
      .eq('provider', 'fcm');

    const staleDeviceIds: string[] = [];
    for (const dt of deviceTokens || []) {
      const notificationBody = resolveBodyForUser(dt.user_id as string);
      const stringData: Record<string, string> = {
        category: payload.category,
        ...(payload.data || {}),
      };

      try {
        const fcmRes = await fetch(
          `https://fcm.googleapis.com/v1/projects/${fcmAuth.projectId}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${fcmAuth.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: dt.token,
                notification: {
                  title: payload.title,
                  body: notificationBody,
                },
                data: stringData,
                android: {
                  priority: 'HIGH',
                  notification: {
                    channel_id: 'chatwave_messages',
                    sound: 'default',
                  },
                },
              },
            }),
          }
        );

        if (fcmRes.ok) {
          fcmPushSent += 1;
        } else {
          const errText = await fcmRes.text().catch(() => '');
          if (
            fcmRes.status === 404 ||
            /UNREGISTERED|NOT_FOUND|INVALID_ARGUMENT/i.test(errText)
          ) {
            staleDeviceIds.push(dt.id as string);
          }
        }
      } catch {
        // Ignore transient network failure for individual device
      }
    }

    if (staleDeviceIds.length > 0) {
      await supabase
        .from('device_push_tokens')
        .update({ is_active: false })
        .in('id', staleDeviceIds);
    }
  }

  return { stored: storedCount, webPushSent, fcmPushSent };
}
