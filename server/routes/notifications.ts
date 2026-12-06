import { Router, type NextFunction, type Response } from 'express';
import { getRuntimeFcmConfig, getRuntimeVapidConfig } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  devicePushRegisterSchema,
  devicePushUnregisterSchema,
  uuidSchema,
  webPushSubscriptionSchema,
} from '../validation/schemas.js';

export const notificationsRouter = Router();

notificationsRouter.get('/vapid-public-key', (_req, res) => {
  const vapid = getRuntimeVapidConfig();
  res.json({
    configured: vapid.configured,
    publicKey: vapid.publicKey,
    source: vapid.source,
  });
});

notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw new HttpError(500, error.message);
    res.json({ notifications: data || [] });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.patch('/:notificationId/read', async (req: AuthenticatedRequest, res, next) => {
  try {
    const notificationId = uuidSchema.parse(req.params.notificationId);
    const supabase = getSupabaseAdmin()!;

    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', req.user!.id);

    if (error) throw new HttpError(400, error.message);
    res.json({ read: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/read-all', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', req.user!.id)
      .eq('is_read', false);

    if (error) throw new HttpError(400, error.message);
    res.json({ readAll: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/web-push/subscribe', async (req: AuthenticatedRequest, res, next) => {
  try {
    const vapid = getRuntimeVapidConfig();
    if (!vapid.configured) {
      res.json({
        subscription: null,
        pushDisabled: true,
        message: 'Web Push is gracefully disabled because VAPID keys are not configured.',
      });
      return;
    }

    const parsed = webPushSubscriptionSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;

    const { data, error } = await supabase
      .from('web_push_subscriptions')
      .upsert(
        {
          user_id: req.user!.id,
          endpoint: parsed.endpoint,
          p256dh: parsed.keys.p256dh,
          auth: parsed.keys.auth,
          user_agent: String(req.headers['user-agent'] || '').slice(0, 256),
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'endpoint' }
      )
      .select('id, is_active, created_at')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.status(201).json({ subscription: data });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.delete('/web-push/subscribe', async (req: AuthenticatedRequest, res, next) => {
  try {
    const endpoint = String(req.body?.endpoint || '');
    if (!endpoint) throw new HttpError(400, 'Subscription endpoint is required.');
    const supabase = getSupabaseAdmin()!;

    await supabase
      .from('web_push_subscriptions')
      .update({ is_active: false })
      .eq('user_id', req.user!.id)
      .eq('endpoint', endpoint);

    res.json({ unsubscribed: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/web-push/test', async (req: AuthenticatedRequest, res, next) => {
  try {
    const vapid = getRuntimeVapidConfig();
    if (!vapid.configured) {
      res.status(400).json({
        ok: false,
        message: 'Background Web Push is disabled because server VAPID keys are not configured.',
      });
      return;
    }

    const { sendPushNotification } = await import('../services/pushService.js');
    const result = await sendPushNotification({
      recipientUserIds: [req.user!.id],
      category: 'message',
      title: 'ChatWave',
      body: 'Background push notifications are active on this device.',
      timestamp: new Date().toISOString(),
      data: { type: 'test_push' },
    });

    res.json({
      ok: result.webPushSent > 0 || result.fcmPushSent > 0,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/device-push/register', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = devicePushRegisterSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const nowIso = new Date().toISOString();

    // Deactivate any previous user's active registration on this physical device
    await supabase
      .from('device_push_tokens')
      .update({ is_active: false, updated_at: nowIso })
      .eq('device_id', parsed.device_id)
      .eq('provider', parsed.provider)
      .neq('user_id', req.user!.id);

    // Clear stale rotated token for this (user_id, device_id, provider) before upserting on `token`
    // so token refresh never triggers a UNIQUE(user_id, device_id, provider) conflict.
    await supabase
      .from('device_push_tokens')
      .delete()
      .eq('user_id', req.user!.id)
      .eq('device_id', parsed.device_id)
      .eq('provider', parsed.provider)
      .neq('token', parsed.token);

    const { data, error } = await supabase
      .from('device_push_tokens')
      .upsert(
        {
          user_id: req.user!.id,
          device_id: parsed.device_id,
          platform: parsed.platform,
          provider: parsed.provider,
          token: parsed.token,
          is_active: true,
          updated_at: nowIso,
        },
        { onConflict: 'token' }
      )
      .select('id, platform, provider, is_active, updated_at')
      .single();

    if (error) throw new HttpError(400, error.message);

    res.status(201).json({
      registered: true,
      deviceToken: data,
      fcmConfigured: getRuntimeFcmConfig().configured,
    });
  } catch (err) {
    next(err);
  }
});

const handleDevicePushUnregister = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const parsed = devicePushUnregisterSchema.parse(req.body || {});
    const supabase = getSupabaseAdmin()!;
    const nowIso = new Date().toISOString();

    let query = supabase
      .from('device_push_tokens')
      .update({ is_active: false, updated_at: nowIso })
      .eq('user_id', req.user!.id);

    if (parsed.token) {
      query = query.eq('token', parsed.token);
    } else if (parsed.device_id) {
      query = query.eq('device_id', parsed.device_id);
    }

    const { error } = await query;
    if (error) throw new HttpError(400, error.message);

    res.json({ unregistered: true });
  } catch (err) {
    next(err);
  }
};

notificationsRouter.delete('/device-push/unregister', handleDevicePushUnregister);
notificationsRouter.post('/device-push/unregister', handleDevicePushUnregister);
