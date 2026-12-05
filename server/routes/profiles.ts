import { Router } from 'express';
import { buildPhoneMatchCandidates } from '../../shared/phone.js';
import type { Profile, WallpaperConfig } from '../../shared/types.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  applyViewerOverlayToProfile,
  loadViewerPrivacyContext,
  resolveWallpaperSignedUrl,
} from '../services/privacyService.js';
import { profileUpdateSchema, settingsUpdateSchema } from '../validation/schemas.js';

export const profilesRouter = Router();

profilesRouter.use(requireAuth);

profilesRouter.get('/me', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    let { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (!profile) {
      const defaultName =
        (req.user!.user_metadata?.full_name as string) ||
        req.user!.phone ||
        req.user!.email?.split('@')[0] ||
        'ChatWave User';

      const { data: created, error } = await supabase
        .from('profiles')
        .insert({
          id: userId,
          phone_number: req.user!.phone || null,
          display_name: defaultName.slice(0, 80),
          avatar_url: (req.user!.user_metadata?.avatar_url as string) || null,
          is_online: true,
        })
        .select('*')
        .single();

      if (error) throw new HttpError(500, error.message);
      profile = created;

      await supabase.from('user_settings').upsert({ user_id: userId });
    }

    const { data: settings } = await supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (settings && settings.default_wallpaper) {
      settings.default_wallpaper = await resolveWallpaperSignedUrl(
        supabase,
        userId,
        settings.default_wallpaper as WallpaperConfig
      );
    }

    res.json({ profile, settings });
  } catch (err) {
    next(err);
  }
});

profilesRouter.patch('/me', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = profileUpdateSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    if (parsed.username) {
      const { data: existing } = await supabase
        .from('profiles')
        .select('id')
        .eq('username', parsed.username)
        .neq('id', userId)
        .maybeSingle();

      if (existing) {
        throw new HttpError(409, 'That username is already taken.');
      }
    }

    const { data, error } = await supabase
      .from('profiles')
      .update(parsed)
      .eq('id', userId)
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.json({ profile: data });
  } catch (err) {
    next(err);
  }
});

profilesRouter.patch('/me/settings', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = settingsUpdateSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    const { data, error } = await supabase
      .from('user_settings')
      .upsert({ user_id: userId, ...parsed })
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    if (data && data.default_wallpaper) {
      data.default_wallpaper = await resolveWallpaperSignedUrl(
        supabase,
        userId,
        data.default_wallpaper as WallpaperConfig
      );
    }
    res.json({ settings: data });
  } catch (err) {
    next(err);
  }
});

profilesRouter.get('/search', async (req: AuthenticatedRequest, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      res.json({ users: [] });
      return;
    }
    const sanitized = q.replace(/[%_,()]/g, '');
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    const { data: blockedRows } = await supabase
      .from('blocked_users')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`);

    const blockedSet = new Set<string>([userId]);
    for (const row of blockedRows || []) {
      blockedSet.add(row.blocker_id as string);
      blockedSet.add(row.blocked_id as string);
    }

    const phoneCandidates = buildPhoneMatchCandidates(sanitized);
    const phoneOrFilter = phoneCandidates.map((p) => `phone_number.eq.${p}`).join(',');
    const orClauses = [
      `username.ilike.%${sanitized}%`,
      `display_name.ilike.%${sanitized}%`,
      ...(phoneOrFilter ? [phoneOrFilter] : [`phone_number.eq.${sanitized}`]),
    ].join(',');

    const { data: candidates, error } = await supabase
      .from('profiles')
      .select(
        'id, username, phone_number, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at'
      )
      .eq('account_deleted', false)
      .or(orClauses)
      .limit(20);

    if (error) throw new HttpError(500, error.message);

    const visibleCandidates = (candidates || []).filter((u) => !blockedSet.has(u.id as string));
    const privacyCtx = await loadViewerPrivacyContext(
      supabase,
      userId,
      visibleCandidates.map((u) => u.id as string)
    );
    const users = visibleCandidates.map((u) =>
      applyViewerOverlayToProfile(u as unknown as Profile, userId, privacyCtx)
    );
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

profilesRouter.delete('/me', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    // Soft-anonymize profile & deactivate Web Push + Native FCM device tokens, then delete Auth user
    await Promise.all([
      supabase.from('web_push_subscriptions').update({ is_active: false }).eq('user_id', userId),
      supabase.from('device_push_tokens').update({ is_active: false }).eq('user_id', userId),
    ]);
    await supabase
      .from('profiles')
      .update({
        account_deleted: true,
        display_name: 'Deleted User',
        username: null,
        phone_number: null,
        avatar_url: null,
        bio: null,
        is_online: false,
      })
      .eq('id', userId);

    const { error } = await supabase.auth.admin.deleteUser(userId);
    if (error) throw new HttpError(500, error.message);

    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
