import { Router } from 'express';
import { getRuntimeVapidConfig } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { uuidSchema, webPushSubscriptionSchema } from '../validation/schemas.js';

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
