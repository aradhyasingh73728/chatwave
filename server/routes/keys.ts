import { Router } from 'express';
import { verifySignedPrekey } from '../../shared/crypto-core.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { deviceKeyRegisterSchema, uuidSchema } from '../validation/schemas.js';

export const keysRouter = Router();

keysRouter.use(requireAuth);

keysRouter.post('/device', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = deviceKeyRegisterSchema.parse(req.body);
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data, error } = await supabase
      .from('device_sessions')
      .upsert(
        {
          user_id: userId,
          device_id: parsed.device_id,
          device_name: parsed.device_name,
          platform: parsed.platform,
          identity_public_key: parsed.identity_public_key,
          signed_prekey: parsed.signed_prekey,
          prekey_signature: parsed.prekey_signature,
          one_time_prekeys: parsed.one_time_prekeys,
          last_active_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,device_id' }
      )
      .select('id, user_id, device_id, device_name, platform, identity_public_key, signed_prekey, prekey_signature, last_active_at')
      .single();

    if (error) throw new HttpError(400, error.message);

    // Sync primary identity key on profile
    await supabase
      .from('profiles')
      .update({
        identity_public_key: parsed.identity_public_key,
        signed_prekey: parsed.signed_prekey,
      })
      .eq('id', userId);

    res.status(201).json({ device: data });
  } catch (err) {
    next(err);
  }
});

keysRouter.get('/devices/me', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('device_sessions')
      .select('id, user_id, device_id, device_name, platform, identity_public_key, signed_prekey, last_active_at, created_at')
      .eq('user_id', req.user!.id)
      .order('last_active_at', { ascending: false });

    if (error) throw new HttpError(500, error.message);
    res.json({ devices: data || [] });
  } catch (err) {
    next(err);
  }
});

keysRouter.get('/bundle/:userId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const targetUserId = uuidSchema.parse(req.params.userId);
    const supabase = getSupabaseAdmin()!;

    const { data, error } = await supabase
      .from('device_sessions')
      .select('id, user_id, device_id, device_name, platform, identity_public_key, signed_prekey, prekey_signature, last_active_at')
      .eq('user_id', targetUserId);

    if (error) throw new HttpError(500, error.message);
    res.json({ devices: data || [] });
  } catch (err) {
    next(err);
  }
});

keysRouter.post('/conversation-bundles', async (req: AuthenticatedRequest, res, next) => {
  try {
    const userIds = Array.isArray(req.body?.user_ids)
      ? req.body.user_ids.map((id: unknown) => uuidSchema.parse(id))
      : [];

    if (userIds.length === 0) {
      res.json({ devices: [] });
      return;
    }

    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('device_sessions')
      .select('id, user_id, device_id, device_name, platform, identity_public_key, signed_prekey, prekey_signature, last_active_at')
      .in('user_id', userIds)
      .order('last_active_at', { ascending: false })
      .limit(24);

    if (error) throw new HttpError(500, error.message);
    res.json({ devices: data || [] });
  } catch (err) {
    next(err);
  }
});

export { verifySignedPrekey };
