import { Router } from 'express';
import type { Profile } from '../../shared/types.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { assertNotBlockedPair } from '../services/chatService.js';
import {
  applyViewerOverlayToProfile,
  loadViewerPrivacyContext,
} from '../services/privacyService.js';
import { getWebRtcIceServers } from '../services/webrtcService.js';
import { callInitiateSchema, callUpdateSchema, uuidSchema } from '../validation/schemas.js';

export const callsRouter = Router();

callsRouter.use(requireAuth);

callsRouter.get('/ice-servers', (_req, res) => {
  res.json(getWebRtcIceServers());
});

callsRouter.get('/history', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    const { data, error } = await supabase
      .from('calls')
      .select(`
        *,
        caller:profiles!calls_caller_id_fkey(id, display_name, username, avatar_url),
        callee:profiles!calls_callee_id_fkey(id, display_name, username, avatar_url)
      `)
      .or(`caller_id.eq.${userId},callee_id.eq.${userId}`)
      .order('started_at', { ascending: false })
      .limit(50);

    if (error) throw new HttpError(500, error.message);

    const rows = data || [];
    const targetIds = rows.flatMap((c) => [c.caller_id as string, c.callee_id as string]).filter(Boolean);
    const privacyCtx = await loadViewerPrivacyContext(supabase, userId, targetIds);

    const overlaid = rows.map((c) => ({
      ...c,
      caller: c.caller
        ? applyViewerOverlayToProfile(c.caller as unknown as Profile, userId, privacyCtx)
        : c.caller,
      callee: c.callee
        ? applyViewerOverlayToProfile(c.callee as unknown as Profile, userId, privacyCtx)
        : c.callee,
    }));

    res.json({ calls: overlaid });
  } catch (err) {
    next(err);
  }
});

callsRouter.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = callInitiateSchema.parse(req.body);
    const userId = req.user!.id;

    if (parsed.callee_id) {
      await assertNotBlockedPair(userId, parsed.callee_id);
    }

    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('calls')
      .insert({
        conversation_id: parsed.conversation_id ?? null,
        caller_id: userId,
        callee_id: parsed.callee_id ?? null,
        call_type: parsed.call_type,
        status: 'initiated',
      })
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.status(201).json({ call: data });
  } catch (err) {
    next(err);
  }
});

callsRouter.patch('/:callId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const callId = uuidSchema.parse(req.params.callId);
    const parsed = callUpdateSchema.parse(req.body);
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data: call } = await supabase.from('calls').select('*').eq('id', callId).single();
    if (!call) throw new HttpError(404, 'Call record not found.');
    if (call.caller_id !== userId && call.callee_id !== userId) {
      throw new HttpError(403, 'Unauthorized call state update.');
    }

    const patch: Record<string, unknown> = { status: parsed.status };
    if (parsed.status === 'accepted' && !call.answered_at) {
      patch.answered_at = new Date().toISOString();
    }
    if (['rejected', 'missed', 'ended', 'failed'].includes(parsed.status)) {
      patch.ended_at = new Date().toISOString();
      if (typeof parsed.duration_seconds === 'number') {
        patch.duration_seconds = parsed.duration_seconds;
      }
    }

    const { data, error } = await supabase
      .from('calls')
      .update(patch)
      .eq('id', callId)
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.json({ call: data });
  } catch (err) {
    next(err);
  }
});
