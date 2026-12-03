import { sendNotification, setVapidDetails } from 'web-push';
import { getRuntimeVapidConfig } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';

let configuredVapidSignature: string | null = null;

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

export interface PushPayload {
  recipientUserIds: string[];
  category: 'message' | 'group' | 'call';
  title: string;
  body: string;
  data?: Record<string, string>;
}

/**
 * Persists notifications in Supabase (`public.notifications` for Realtime/in-app delivery)
 * and dispatches standards-based Web Push API notifications via VAPID keys to subscribed browsers.
 * Zero Firebase / FCM dependency.
 */
export async function sendPushNotification(payload: PushPayload): Promise<{
  stored: number;
  webPushSent: number;
  skippedReason?: string;
}> {
  const supabase = getSupabaseAdmin();
  if (!supabase || payload.recipientUserIds.length === 0) {
    return { stored: 0, webPushSent: 0, skippedReason: 'SUPABASE_UNCONFIGURED_OR_EMPTY' };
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
    return { stored: 0, webPushSent: 0, skippedReason: 'USER_PREFERENCES_DISABLED' };
  }

  // 1. Insert into Supabase notifications table (powers Realtime in-app & history feed)
  const notificationRows = allowedUsers.map((uid) => {
    const userSettings = settingsMap.get(uid);
    const hidePreview = userSettings && userSettings.notify_preview === false;
    const body = hidePreview
      ? payload.category === 'call'
        ? 'Incoming call'
        : 'New encrypted message'
      : payload.body;

    return {
      user_id: uid,
      category: payload.category,
      title: payload.title,
      body,
      data: payload.data || {},
    };
  });

  const { error: insertErr } = await supabase.from('notifications').insert(notificationRows);
  const storedCount = insertErr ? 0 : notificationRows.length;

  // 2. Dispatch standards-based Web Push notifications via VAPID
  if (!ensureWebPush()) {
    return { stored: storedCount, webPushSent: 0, skippedReason: 'VAPID_UNCONFIGURED' };
  }

  const { data: subs } = await supabase
    .from('web_push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', allowedUsers)
    .eq('is_active', true);

  if (!subs || subs.length === 0) {
    return { stored: storedCount, webPushSent: 0, skippedReason: 'NO_ACTIVE_SUBSCRIPTIONS' };
  }

  let webPushSent = 0;
  const staleIds: string[] = [];

  for (const sub of subs) {
    const userSettings = settingsMap.get(sub.user_id as string);
    const hidePreview = userSettings && userSettings.notify_preview === false;
    const notificationBody = hidePreview
      ? payload.category === 'call'
        ? 'Incoming call'
        : 'New encrypted message'
      : payload.body;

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
        staleIds.push(sub.id as string);
      }
    }
  }

  if (staleIds.length > 0) {
    await supabase
      .from('web_push_subscriptions')
      .update({ is_active: false })
      .in('id', staleIds);
  }

  return { stored: storedCount, webPushSent };
}
