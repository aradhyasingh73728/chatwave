import { Router } from 'express';
import type { Profile } from '../../shared/types.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { messageRateLimiter } from '../middleware/rateLimit.js';
import {
  assertConversationMember,
  markConversationMessagesRead,
  persistIncomingMessage,
} from '../services/chatService.js';
import {
  applyViewerOverlayToProfile,
  loadViewerPrivacyContext,
} from '../services/privacyService.js';
import { getSocketServer } from '../socket/emitter.js';
import { editMessageSchema, reactionSchema, sendMessageSchema, uuidSchema } from '../validation/schemas.js';

export const messagesRouter = Router();

messagesRouter.use(requireAuth);

messagesRouter.get('/:conversationId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversationId = uuidSchema.parse(req.params.conversationId);
    const userId = req.user!.id;
    const membership = await assertConversationMember(conversationId, userId);

    const limit = Math.min(Number(req.query.limit || 60), 150);
    const before = req.query.before ? String(req.query.before) : null;
    const searchQuery = req.query.q ? String(req.query.q).trim() : '';

    const supabase = getSupabaseAdmin()!;

    const { data: hiddenRows } = await supabase
      .from('deleted_messages_for_user')
      .select('message_id')
      .eq('user_id', userId);
    const hiddenSet = new Set((hiddenRows || []).map((r) => r.message_id as string));

    let query = supabase
      .from('messages')
      .select(`
        *,
        sender:profiles!messages_sender_id_fkey(id, display_name, username, avatar_url),
        attachments(*),
        reactions:message_reactions(*),
        receipts:message_receipts(*)
      `)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(limit + 1);

    const clearedBeforeAt = (membership as { cleared_before_at?: string | null }).cleared_before_at;
    if (clearedBeforeAt) {
      query = query.gt('created_at', clearedBeforeAt);
    }
    if (before) {
      query = query.lt('created_at', before);
    }
    if (searchQuery) {
      query = query.ilike('body', `%${searchQuery}%`);
    }

    const { data: rows, error } = await query;
    if (error) throw new HttpError(500, error.message);

    const fetchedRows = rows || [];
    const hasMore = fetchedRows.length > limit;
    const pagedRows = hasMore ? fetchedRows.slice(0, limit) : fetchedRows;

    const { data: starredRows } = await supabase
      .from('starred_messages')
      .select('message_id')
      .eq('user_id', userId);
    const starredSet = new Set((starredRows || []).map((r) => r.message_id as string));

    const rawMessages = pagedRows.filter((m) => !hiddenSet.has(m.id as string));
    const senderIds = rawMessages.map((m) => m.sender_id as string);
    const privacyCtx = await loadViewerPrivacyContext(supabase, userId, senderIds);

    const visibleMessages = rawMessages
      .map((m) => ({
        ...m,
        sender: m.sender
          ? applyViewerOverlayToProfile(m.sender as unknown as Profile, userId, privacyCtx)
          : m.sender,
        is_starred: starredSet.has(m.id as string),
      }))
      .reverse();

    res.json({ messages: visibleMessages, hasMore });
  } catch (err) {
    next(err);
  }
});

messagesRouter.get('/starred/all', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('starred_messages')
      .select(`
        created_at,
        message:messages(
          *,
          sender:profiles!messages_sender_id_fkey(id, display_name, username, avatar_url),
          attachments(*)
        )
      `)
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });

    if (error) throw new HttpError(500, error.message);
    res.json({ starred: (data || []).map((r) => r.message).filter(Boolean) });
  } catch (err) {
    next(err);
  }
});

messagesRouter.post('/:conversationId', messageRateLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversationId = uuidSchema.parse(req.params.conversationId);
    const userId = req.user!.id;
    const parsed = sendMessageSchema.parse(req.body);

    const result = await persistIncomingMessage({
      conversationId,
      senderId: userId,
      payload: parsed,
      io: getSocketServer(),
    });

    if (result.deduplicated) {
      res.json({ message: result.message, deduplicated: true });
      return;
    }

    res.status(201).json({ message: result.message });
  } catch (err) {
    next(err);
  }
});

messagesRouter.patch('/:messageId/edit', async (req: AuthenticatedRequest, res, next) => {
  try {
    const messageId = uuidSchema.parse(req.params.messageId);
    const parsed = editMessageSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;

    const { data: existing } = await supabase
      .from('messages')
      .select('id, sender_id, deleted_for_everyone')
      .eq('id', messageId)
      .single();

    if (!existing) throw new HttpError(404, 'Message not found.');
    if (existing.sender_id !== req.user!.id) throw new HttpError(403, 'You can only edit your own messages.');
    if (existing.deleted_for_everyone) throw new HttpError(400, 'Cannot edit a deleted message.');

    const { data, error } = await supabase
      .from('messages')
      .update({
        body: parsed.body ?? null,
        ciphertext: parsed.ciphertext ?? null,
        iv: parsed.iv ?? null,
        encrypted_keys: parsed.encrypted_keys,
        is_edited: true,
        edited_at: new Date().toISOString(),
      })
      .eq('id', messageId)
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.json({ message: data });
  } catch (err) {
    next(err);
  }
});

messagesRouter.delete('/:messageId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const messageId = uuidSchema.parse(req.params.messageId);
    const scope = req.query.scope === 'everyone' ? 'everyone' : 'me';
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data: msg } = await supabase
      .from('messages')
      .select('id, sender_id, conversation_id')
      .eq('id', messageId)
      .single();

    if (!msg) throw new HttpError(404, 'Message not found.');
    await assertConversationMember(msg.conversation_id as string, userId);

    if (scope === 'everyone') {
      if (msg.sender_id !== userId) {
        throw new HttpError(403, 'Only the sender can delete this message for everyone.');
      }
      await supabase
        .from('messages')
        .update({
          deleted_for_everyone: true,
          deleted_at: new Date().toISOString(),
          body: null,
          ciphertext: null,
          encrypted_keys: {},
        })
        .eq('id', messageId);

      res.json({ deleted: true, scope: 'everyone' });
      return;
    }

    await supabase
      .from('deleted_messages_for_user')
      .upsert({ user_id: userId, message_id: messageId });

    res.json({ deleted: true, scope: 'me' });
  } catch (err) {
    next(err);
  }
});

messagesRouter.post('/:messageId/reaction', async (req: AuthenticatedRequest, res, next) => {
  try {
    const messageId = uuidSchema.parse(req.params.messageId);
    const parsed = reactionSchema.parse(req.body);
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data: msg } = await supabase
      .from('messages')
      .select('conversation_id')
      .eq('id', messageId)
      .single();
    if (!msg) throw new HttpError(404, 'Message not found.');
    await assertConversationMember(msg.conversation_id as string, userId);

    const { data, error } = await supabase
      .from('message_reactions')
      .upsert({ message_id: messageId, user_id: userId, emoji: parsed.emoji }, { onConflict: 'message_id,user_id' })
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.json({ reaction: data });
  } catch (err) {
    next(err);
  }
});

messagesRouter.post('/:messageId/star', async (req: AuthenticatedRequest, res, next) => {
  try {
    const messageId = uuidSchema.parse(req.params.messageId);
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data: existing } = await supabase
      .from('starred_messages')
      .select('message_id')
      .eq('user_id', userId)
      .eq('message_id', messageId)
      .maybeSingle();

    if (existing) {
      await supabase.from('starred_messages').delete().eq('user_id', userId).eq('message_id', messageId);
      res.json({ starred: false });
      return;
    }

    await supabase.from('starred_messages').insert({ user_id: userId, message_id: messageId });
    res.json({ starred: true });
  } catch (err) {
    next(err);
  }
});

messagesRouter.post('/:messageId/pin', async (req: AuthenticatedRequest, res, next) => {
  try {
    const messageId = uuidSchema.parse(req.params.messageId);
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data: msg } = await supabase
      .from('messages')
      .select('conversation_id, is_pinned')
      .eq('id', messageId)
      .single();
    if (!msg) throw new HttpError(404, 'Message not found.');
    await assertConversationMember(msg.conversation_id as string, userId);

    const nextPinned = !msg.is_pinned;
    const { data, error } = await supabase
      .from('messages')
      .update({ is_pinned: nextPinned, pinned_by: nextPinned ? userId : null })
      .eq('id', messageId)
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.json({ message: data });
  } catch (err) {
    next(err);
  }
});

messagesRouter.post('/:conversationId/read', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversationId = uuidSchema.parse(req.params.conversationId);
    const userId = req.user!.id;
    const messageIds = Array.isArray(req.body?.messageIds)
      ? (req.body.messageIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : undefined;

    const result = await markConversationMessagesRead({
      conversationId,
      userId,
      messageIds,
      io: getSocketServer(),
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});
