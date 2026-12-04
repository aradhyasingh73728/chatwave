import { Router } from 'express';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { assertConversationMember, assertNotBlockedPair, buildDirectPairKey } from '../services/chatService.js';
import { directConversationSchema, uuidSchema } from '../validation/schemas.js';

export const conversationsRouter = Router();

conversationsRouter.use(requireAuth);

conversationsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    const { data: memberships, error } = await supabase
      .from('conversation_members')
      .select(`
        conversation_id, role, unread_count, pinned, archived, muted_until,
        conversation:conversations(
          id, type, title, last_message_id, last_message_at, created_at
        )
      `)
      .eq('user_id', userId);

    if (error) throw new HttpError(500, error.message);
    if (!memberships || memberships.length === 0) {
      res.json({ conversations: [] });
      return;
    }

    const convIds = memberships.map((m) => m.conversation_id as string);
    const lastMsgIds = memberships
      .map((m) => (m.conversation as unknown as { last_message_id?: string | null })?.last_message_id)
      .filter((id): id is string => Boolean(id));

    const [{ data: allMembers }, { data: groups }, { data: lastMsgs }] = await Promise.all([
      supabase
        .from('conversation_members')
        .select(`
          conversation_id, user_id, role,
          profile:profiles(id, phone_number, username, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at)
        `)
        .in('conversation_id', convIds),
      supabase
        .from('groups')
        .select('*')
        .in('conversation_id', convIds),
      lastMsgIds.length > 0
        ? supabase
            .from('messages')
            .select('*, receipts:message_receipts(*)')
            .in('id', lastMsgIds)
        : Promise.resolve({ data: [] as unknown[] }),
    ]);

    const groupMap = new Map((groups || []).map((g) => [g.conversation_id as string, g]));
    const msgMap = new Map((lastMsgs || []).map((msg) => [msg.id as string, msg]));

    const summaries = memberships
      .map((m) => {
        const conv = m.conversation as unknown as {
          id: string;
          type: 'direct' | 'group';
          title: string | null;
          last_message_id: string | null;
          last_message_at: string;
        };
        if (!conv) return null;

        const convMembers = (allMembers || []).filter((cm) => cm.conversation_id === conv.id);
        const peerRow =
          conv.type === 'direct'
            ? convMembers.find((cm) => cm.user_id !== userId)
            : null;
        const groupInfo = conv.type === 'group' ? groupMap.get(conv.id) || null : null;

        return {
          id: conv.id,
          type: conv.type,
          title: conv.title,
          last_message_at: conv.last_message_at,
          unread_count: m.unread_count,
          pinned: m.pinned,
          archived: m.archived,
          muted_until: m.muted_until,
          my_role: m.role,
          peer: peerRow ? (peerRow.profile as unknown) : null,
          group: groupInfo
            ? {
                ...groupInfo,
                members: convMembers.map((cm) => ({
                  user_id: cm.user_id,
                  role: cm.role,
                  joined_at: '',
                  profile: cm.profile,
                })),
              }
            : null,
          last_message: conv.last_message_id ? msgMap.get(conv.last_message_id) || null : null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (a!.pinned !== b!.pinned) return a!.pinned ? -1 : 1;
        return new Date(b!.last_message_at).getTime() - new Date(a!.last_message_at).getTime();
      });

    res.json({ conversations: summaries });
  } catch (err) {
    next(err);
  }
});

conversationsRouter.post('/direct', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = directConversationSchema.parse(req.body);
    const userId = req.user!.id;
    const peerId = parsed.peer_user_id;

    if (userId === peerId) {
      throw new HttpError(400, 'Cannot create a direct conversation with yourself.');
    }

    await assertNotBlockedPair(userId, peerId);
    const supabase = getSupabaseAdmin()!;
    const pairKey = buildDirectPairKey(userId, peerId);

    const { data: existing } = await supabase
      .from('conversations')
      .select('*')
      .eq('direct_pair_key', pairKey)
      .maybeSingle();

    if (existing) {
      res.json({ conversation: existing, created: false });
      return;
    }

    const { data: created, error } = await supabase
      .from('conversations')
      .insert({
        type: 'direct',
        direct_pair_key: pairKey,
        created_by: userId,
      })
      .select('*')
      .single();

    if (error) throw new HttpError(500, error.message);

    await supabase.from('conversation_members').insert([
      { conversation_id: created.id, user_id: userId, role: 'member' },
      { conversation_id: created.id, user_id: peerId, role: 'member' },
    ]);

    res.status(201).json({ conversation: created, created: true });
  } catch (err) {
    next(err);
  }
});

conversationsRouter.patch('/:conversationId/preferences', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversationId = uuidSchema.parse(req.params.conversationId);
    await assertConversationMember(conversationId, req.user!.id);

    const update: Record<string, unknown> = {};
    if (typeof req.body.pinned === 'boolean') update.pinned = req.body.pinned;
    if (typeof req.body.archived === 'boolean') update.archived = req.body.archived;
    if (req.body.muted_until === null || typeof req.body.muted_until === 'string') {
      update.muted_until = req.body.muted_until;
    }

    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('conversation_members')
      .update(update)
      .eq('conversation_id', conversationId)
      .eq('user_id', req.user!.id)
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.json({ membership: data });
  } catch (err) {
    next(err);
  }
});
