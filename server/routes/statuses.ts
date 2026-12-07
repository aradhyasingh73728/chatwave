import { Router } from 'express';
import type { Profile } from '../../shared/types.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  applyViewerOverlayToProfile,
  loadViewerPrivacyContext,
} from '../services/privacyService.js';
import { runExpiredStatusCleanup } from '../services/statusCleanupService.js';
import { getSocketServer } from '../socket/emitter.js';
import { statusCreateSchema, uuidSchema } from '../validation/schemas.js';

export const statusesRouter = Router();

statusesRouter.use(requireAuth);

async function resolveStatusRecipients(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  ownerId: string,
  privacyMode: 'contacts' | 'except' | 'only',
  allowedUserIds: string[],
  excludedUserIds: string[]
): Promise<string[]> {
  if (privacyMode === 'only') {
    return Array.from(new Set(allowedUserIds.filter((id) => id !== ownerId)));
  }

  const { data: contacts } = await supabase
    .from('contacts')
    .select('contact_user_id')
    .eq('owner_id', ownerId)
    .not('contact_user_id', 'is', null);

  const contactIds = (contacts || [])
    .map((c) => c.contact_user_id as string)
    .filter((id) => Boolean(id) && id !== ownerId);

  if (privacyMode === 'except') {
    const excluded = new Set(excludedUserIds);
    return Array.from(new Set(contactIds.filter((id) => !excluded.has(id))));
  }

  return Array.from(new Set(contactIds));
}

statusesRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    await runExpiredStatusCleanup().catch(() => undefined);

    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;
    const nowIso = new Date().toISOString();

    const { data: contacts } = await supabase
      .from('contacts')
      .select('owner_id, contact_user_id')
      .or(`owner_id.eq.${userId},contact_user_id.eq.${userId}`);

    const mutualContactOwners = new Set<string>(
      (contacts || []).filter((c) => c.contact_user_id === userId).map((c) => c.owner_id as string)
    );

    const { data: rows, error } = await supabase
      .from('statuses')
      .select(`
        *,
        author:profiles!statuses_user_id_fkey(id, display_name, username, avatar_url)
      `)
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false });

    if (error) throw new HttpError(500, error.message);

    const visible = (rows || []).filter((st) => {
      if (st.user_id === userId) return true;
      if (st.privacy_mode === 'contacts') return mutualContactOwners.has(st.user_id as string);
      if (st.privacy_mode === 'except') {
        return (
          mutualContactOwners.has(st.user_id as string) &&
          !((st.excluded_user_ids as string[] | null) || []).includes(userId)
        );
      }
      if (st.privacy_mode === 'only') {
        return ((st.allowed_user_ids as string[] | null) || []).includes(userId);
      }
      return false;
    });

    const statusIds = visible.map((s) => s.id as string);
    const { data: views } = statusIds.length
      ? await supabase
          .from('status_views')
          .select(`
            status_id, viewer_id, reaction, viewed_at,
            profile:profiles!status_views_viewer_id_fkey(id, display_name, avatar_url)
          `)
          .in('status_id', statusIds)
          .order('viewed_at', { ascending: false })
      : { data: [] };

    const targetIds = [
      ...visible.map((st) => st.user_id as string),
      ...(views || []).map((v) => v.viewer_id as string),
    ];
    const privacyCtx = await loadViewerPrivacyContext(supabase, userId, targetIds);

    const enriched = await Promise.all(
      visible.map(async (st) => {
        let mediaUrl: string | null = null;
        if (st.media_path) {
          const { data: signed } = await supabase.storage
            .from('status-media')
            .createSignedUrl(st.media_path as string, 3600);
          mediaUrl = signed?.signedUrl || null;
        }
        const stViews = (views || [])
          .filter((v) => v.status_id === st.id)
          .map((v) => ({
            ...v,
            profile: v.profile
              ? applyViewerOverlayToProfile(v.profile as unknown as Profile, userId, privacyCtx)
              : v.profile,
          }));
        return {
          ...st,
          author: st.author
            ? applyViewerOverlayToProfile(st.author as unknown as Profile, userId, privacyCtx)
            : st.author,
          media_url: mediaUrl,
          views_count: stViews.length,
          viewed_by_me: stViews.some((v) => v.viewer_id === userId),
          viewers: st.user_id === userId ? stViews : undefined,
        };
      })
    );

    res.json({ statuses: enriched });
  } catch (err) {
    next(err);
  }
});

statusesRouter.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = statusCreateSchema.parse(req.body);
    const userId = req.user!.id;

    if (parsed.type !== 'text' && (!parsed.media_path || !parsed.media_path.startsWith(`${userId}/`))) {
      throw new HttpError(400, 'Invalid media upload reference for status.');
    }

    if (parsed.privacy_mode === 'only' && parsed.allowed_user_ids.length === 0) {
      throw new HttpError(400, 'Select at least one contact for "Only share with" privacy.');
    }

    const supabase = getSupabaseAdmin()!;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await supabase
      .from('statuses')
      .insert({
        user_id: userId,
        type: parsed.type,
        text_content: parsed.text_content ?? null,
        background_color: parsed.background_color,
        font_style: parsed.font_style,
        media_path: parsed.media_path ?? null,
        mime_type: parsed.mime_type ?? null,
        privacy_mode: parsed.privacy_mode,
        allowed_user_ids: parsed.allowed_user_ids,
        excluded_user_ids: parsed.excluded_user_ids,
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);

    const io = getSocketServer();
    if (io && data) {
      void resolveStatusRecipients(
        supabase,
        userId,
        parsed.privacy_mode,
        parsed.allowed_user_ids,
        parsed.excluded_user_ids
      )
        .then((recipientIds) => {
          for (const uid of recipientIds) {
            io.to(`user:${uid}`).emit('status:new', { statusId: data.id, userId });
          }
        })
        .catch(() => undefined);
    }

    res.status(201).json({ status: data });
  } catch (err) {
    next(err);
  }
});

statusesRouter.post('/:statusId/view', async (req: AuthenticatedRequest, res, next) => {
  try {
    const statusId = uuidSchema.parse(req.params.statusId);
    const reaction = typeof req.body?.reaction === 'string' ? req.body.reaction.slice(0, 16) : null;
    const supabase = getSupabaseAdmin()!;

    const { data: st } = await supabase
      .from('statuses')
      .select('id, user_id, expires_at')
      .eq('id', statusId)
      .maybeSingle();

    if (!st || new Date(st.expires_at as string).getTime() <= Date.now()) {
      throw new HttpError(404, 'Status has expired or was deleted.');
    }

    const { error } = await supabase
      .from('status_views')
      .upsert(
        {
          status_id: statusId,
          viewer_id: req.user!.id,
          reaction,
          viewed_at: new Date().toISOString(),
        },
        { onConflict: 'status_id,viewer_id' }
      );

    if (error) throw new HttpError(400, error.message);

    if (st.user_id && st.user_id !== req.user!.id) {
      getSocketServer()
        ?.to(`user:${st.user_id as string}`)
        .emit('status:viewed', { statusId, viewerId: req.user!.id, reaction });
    }

    res.json({ viewed: true });
  } catch (err) {
    next(err);
  }
});

statusesRouter.delete('/:statusId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const statusId = uuidSchema.parse(req.params.statusId);
    const supabase = getSupabaseAdmin()!;

    const { data: st } = await supabase
      .from('statuses')
      .select('id, user_id, media_path, privacy_mode, allowed_user_ids, excluded_user_ids')
      .eq('id', statusId)
      .maybeSingle();

    if (!st) throw new HttpError(404, 'Status not found.');
    if (st.user_id !== req.user!.id) throw new HttpError(403, 'Cannot delete another user status.');

    if (st.media_path) {
      await supabase.storage
        .from('status-media')
        .remove([st.media_path as string])
        .catch(() => undefined);
    }
    const { error: deleteErr } = await supabase.from('statuses').delete().eq('id', statusId);
    if (deleteErr) throw new HttpError(500, deleteErr.message);

    const io = getSocketServer();
    if (io) {
      void resolveStatusRecipients(
        supabase,
        req.user!.id,
        (st.privacy_mode as 'contacts' | 'except' | 'only') || 'contacts',
        ((st.allowed_user_ids as string[] | null) || []),
        ((st.excluded_user_ids as string[] | null) || [])
      )
        .then((recipientIds) => {
          for (const uid of recipientIds) {
            io.to(`user:${uid}`).emit('status:deleted', { statusId, userId: req.user!.id });
          }
        })
        .catch(() => undefined);
    }

    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
