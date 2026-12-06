import type { Server as SocketIOServer } from 'socket.io';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatMessage, MessageReceipt, ReceiptStatus } from '../../shared/types.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { HttpError } from '../middleware/errorHandler.js';
import { sendPushNotification } from './pushService.js';

export type AdminSupabaseClient = SupabaseClient;

interface CachedSendContext {
  memberRows: Array<{ user_id: string; role?: string; muted_until?: string | null }>;
  conv: { id: string; type: 'direct' | 'group' } | null;
  grp: { name?: string | null; only_admins_message?: boolean } | null;
  profilesById: Map<string, ChatMessage['sender']>;
  expiresAt: number;
}

const SEND_CONTEXT_TTL_MS = 120_000;
const sendContextCacheByClient = new WeakMap<AdminSupabaseClient, Map<string, CachedSendContext>>();
const pendingSideEffectsByConv = new Map<string, Set<Promise<unknown>>>();

function getContextCache(supabase: AdminSupabaseClient): Map<string, CachedSendContext> {
  let cache = sendContextCacheByClient.get(supabase);
  if (!cache) {
    cache = new Map();
    sendContextCacheByClient.set(supabase, cache);
  }
  return cache;
}

export function invalidateConversationContextCache(conversationId?: string): void {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const cache = sendContextCacheByClient.get(admin);
  if (!cache) return;
  if (conversationId) cache.delete(conversationId);
  else cache.clear();
}

function trackConversationSideEffect(conversationId: string, promise: Promise<unknown>): void {
  let set = pendingSideEffectsByConv.get(conversationId);
  if (!set) {
    set = new Set();
    pendingSideEffectsByConv.set(conversationId, set);
  }
  set.add(promise);
  promise.finally(() => {
    set?.delete(promise);
    if (set && set.size === 0) {
      pendingSideEffectsByConv.delete(conversationId);
    }
  });
}

async function flushPendingSideEffects(conversationId: string): Promise<void> {
  const set = pendingSideEffectsByConv.get(conversationId);
  if (!set || set.size === 0) return;
  await Promise.allSettled(Array.from(set));
}

function resolveSupabase(client?: AdminSupabaseClient | null): AdminSupabaseClient {
  const supabase = client ?? getSupabaseAdmin();
  if (!supabase) throw new HttpError(503, 'Database unavailable', 'SUPABASE_UNCONFIGURED');
  return supabase;
}

export async function assertConversationMember(
  conversationId: string,
  userId: string,
  client?: AdminSupabaseClient | null
) {
  const supabase = resolveSupabase(client);

  const { data, error } = await supabase
    .from('conversation_members')
    .select('*')
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw new HttpError(500, error.message);
  if (!data) throw new HttpError(403, 'You are not a member of this conversation.');
  return data;
}

export async function assertNotBlockedPair(
  userA: string,
  userB: string,
  client?: AdminSupabaseClient | null
) {
  const supabase = resolveSupabase(client);

  const { data } = await supabase
    .from('blocked_users')
    .select('blocker_id, blocked_id')
    .or(`and(blocker_id.eq.${userA},blocked_id.eq.${userB}),and(blocker_id.eq.${userB},blocked_id.eq.${userA})`)
    .limit(1);

  if (data && data.length > 0) {
    throw new HttpError(403, 'Messaging is unavailable because one user has blocked the other.');
  }
}

export async function getConversationMemberIds(
  conversationId: string,
  client?: AdminSupabaseClient | null
): Promise<string[]> {
  const supabase = client ?? getSupabaseAdmin();
  if (!supabase) return [];

  const { data } = await supabase
    .from('conversation_members')
    .select('user_id')
    .eq('conversation_id', conversationId);

  return (data || []).map((row) => row.user_id as string);
}

export function buildDirectPairKey(userA: string, userB: string): string {
  return userA < userB ? `${userA}:${userB}` : `${userB}:${userA}`;
}

export interface PersistMessagePayload {
  client_msg_id: string;
  type: ChatMessage['type'];
  body?: string | null;
  ciphertext?: string | null;
  iv?: string | null;
  sender_key_id?: string | null;
  encrypted_keys?: Record<string, { wrappedKey: string; ephemeralPubKey: string; iv: string }>;
  encryption_status?: 'e2ee_verified' | 'transport_only';
  reply_to_id?: string | null;
  forwarded_from_id?: string | null;
  attachment_ids?: string[];
}

export function isConversationMemberMuted(
  mutedUntil?: string | null,
  nowMs = Date.now()
): boolean {
  if (!mutedUntil) return false;
  const mutedMs = new Date(mutedUntil).getTime();
  return !Number.isNaN(mutedMs) && mutedMs > nowMs;
}

export function buildNotificationContentForMessage(params: {
  senderName: string;
  conversationType: 'direct' | 'group';
  groupName?: string | null;
  payload: Pick<PersistMessagePayload, 'type' | 'body' | 'ciphertext' | 'encryption_status'>;
}): {
  title: string;
  body: string;
  isEncrypted: boolean;
} {
  const cleanSender = (params.senderName || '').trim() || 'ChatWave';
  const cleanGroup = (params.groupName || '').trim();
  const title =
    params.conversationType === 'group' && cleanGroup
      ? `${cleanSender} • ${cleanGroup}`
      : cleanSender;

  const isEncrypted =
    params.payload.encryption_status === 'e2ee_verified' ||
    Boolean(params.payload.ciphertext);

  if (isEncrypted) {
    return {
      title,
      body: 'You have a new message',
      isEncrypted: true,
    };
  }

  const trimmedBody = (params.payload.body || '').trim();
  if (trimmedBody) {
    return {
      title,
      body: trimmedBody.length > 160 ? `${trimmedBody.slice(0, 157)}...` : trimmedBody,
      isEncrypted: false,
    };
  }

  const fallbackByType: Record<ChatMessage['type'], string> = {
    text: 'You have a new message',
    image: 'Sent a photo',
    video: 'Sent a video',
    audio: 'Sent a voice message',
    document: 'Sent a document',
    system: 'New chat update',
    call: 'Call update',
  };

  return {
    title,
    body: fallbackByType[params.payload.type] || 'Sent an attachment',
    isEncrypted: false,
  };
}

export async function persistIncomingMessage(params: {
  conversationId: string;
  senderId: string;
  payload: PersistMessagePayload;
  supabase?: AdminSupabaseClient | null;
  io?: SocketIOServer | null;
  excludeSocketId?: string;
  pushNotifier?: typeof sendPushNotification;
}): Promise<{
  message: ChatMessage;
  deduplicated: boolean;
  recipients: string[];
}> {
  const supabase = resolveSupabase(params.supabase);
  const { conversationId, senderId, payload } = params;
  const nowMs = Date.now();
  const contextCache = getContextCache(supabase);
  const cachedCtx = contextCache.get(conversationId);

  let memberRows: CachedSendContext['memberRows'];
  let conv: CachedSendContext['conv'];
  let grp: CachedSendContext['grp'];
  let senderProfile: ChatMessage['sender'] | undefined;

  if (cachedCtx && cachedCtx.expiresAt > nowMs && cachedCtx.profilesById.has(senderId)) {
    memberRows = cachedCtx.memberRows;
    conv = cachedCtx.conv;
    grp = cachedCtx.grp;
    senderProfile = cachedCtx.profilesById.get(senderId);
  } else {
    // Batch 1: Fetch all members (membership + mute status + recipients), conversation, group metadata, and sender profile in parallel
    const [membersRes, convRes, groupRes, senderProfileRes] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('user_id, role, muted_until')
        .eq('conversation_id', conversationId),
      supabase
        .from('conversations')
        .select('id, type')
        .eq('id', conversationId)
        .maybeSingle(),
      supabase
        .from('groups')
        .select('name, only_admins_message')
        .eq('conversation_id', conversationId)
        .maybeSingle(),
      supabase
        .from('profiles')
        .select('id, display_name, username, avatar_url')
        .eq('id', senderId)
        .maybeSingle(),
    ]);

    if (membersRes.error) throw new HttpError(500, membersRes.error.message);
    memberRows = (membersRes.data || []) as CachedSendContext['memberRows'];
    conv = (convRes.data as CachedSendContext['conv']) || null;
    grp = (groupRes.data as CachedSendContext['grp']) || null;
    senderProfile = (senderProfileRes.data as ChatMessage['sender']) || undefined;

    const profilesById = cachedCtx?.profilesById || new Map<string, ChatMessage['sender']>();
    profilesById.set(senderId, senderProfile);
    contextCache.set(conversationId, {
      memberRows,
      conv,
      grp,
      profilesById,
      expiresAt: nowMs + SEND_CONTEXT_TTL_MS,
    });
  }

  const senderMembership = memberRows.find((m) => m.user_id === senderId);
  if (!senderMembership) {
    throw new HttpError(403, 'You are not a member of this conversation.');
  }

  if (conv?.type === 'group') {
    if (grp?.only_admins_message && !['owner', 'admin'].includes(senderMembership.role || '')) {
      throw new HttpError(403, 'Only group admins can send messages in this group.');
    }
  }

  const memberIds = memberRows.map((m) => m.user_id);
  const recipients = memberIds.filter((id) => id !== senderId);
  const pushRecipients = memberRows
    .filter((m) => m.user_id !== senderId && !isConversationMemberMuted(m.muted_until, nowMs))
    .map((m) => m.user_id);

  // Batch 2: Insert directly; rely on UNIQUE (conversation_id, sender_id, client_msg_id) for idempotency
  const { data: inserted, error: insertError } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      client_msg_id: payload.client_msg_id,
      type: payload.type,
      body: payload.body ?? null,
      ciphertext: payload.ciphertext ?? null,
      iv: payload.iv ?? null,
      sender_key_id: payload.sender_key_id ?? null,
      encrypted_keys: payload.encrypted_keys ?? {},
      encryption_status: payload.encryption_status ?? 'transport_only',
      reply_to_id: payload.reply_to_id ?? null,
      forwarded_from_id: payload.forwarded_from_id ?? null,
    })
    .select('*')
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      const { data: duplicate } = await supabase
        .from('messages')
        .select(
          '*, sender:profiles!messages_sender_id_fkey(id, display_name, username, avatar_url), attachments(*), reactions:message_reactions(*), receipts:message_receipts(*)'
        )
        .eq('conversation_id', conversationId)
        .eq('sender_id', senderId)
        .eq('client_msg_id', payload.client_msg_id)
        .maybeSingle();

      if (duplicate) {
        return {
          message: duplicate as unknown as ChatMessage,
          deduplicated: true,
          recipients,
        };
      }
    }
    throw new HttpError(400, insertError.message);
  }

  const initialReceipts: MessageReceipt[] = recipients.map((uid) => ({
    message_id: inserted.id as string,
    user_id: uid,
    status: 'sent',
    delivered_at: null,
    read_at: null,
  }));

  const attachmentIds = payload.attachment_ids || [];

  let attachments: ChatMessage['attachments'] = [];

  if (attachmentIds.length > 0) {
    const { data: attRows } = await supabase
      .from('attachments')
      .update({ message_id: inserted.id })
      .in('id', attachmentIds)
      .eq('uploader_id', senderId)
      .select('*');
    attachments = (attRows || []) as ChatMessage['attachments'];
  }

  // Batch 3: Run post-insert bookkeeping (last_message, initial 'sent' receipts, unread_count)
  // asynchronously after INSERT succeeds so the sender gets single grey tick (✓) in 1 roundtrip.
  const backgroundSideEffects: Array<PromiseLike<unknown>> = [
    supabase
      .from('conversations')
      .update({
        last_message_id: inserted.id,
        last_message_at: inserted.created_at,
      })
      .eq('id', conversationId),
    // Ensure a previously deleted-for-me conversation reappears cleanly when new activity arrives
    supabase
      .from('conversation_members')
      .update({ hidden_for_user: false })
      .eq('conversation_id', conversationId)
      .eq('hidden_for_user', true),
  ];

  if (recipients.length > 0) {
    backgroundSideEffects.push(
      supabase.from('message_receipts').upsert(
        recipients.map((uid) => ({
          message_id: inserted.id,
          user_id: uid,
          status: 'sent',
        })),
        { onConflict: 'message_id,user_id', ignoreDuplicates: true }
      )
    );

    const unreadPromise = (async () => {
      try {
        const { error: rpcError } = await supabase.rpc('increment_unread_for_recipients', {
          p_conversation_id: conversationId,
          p_sender_id: senderId,
        });
        if (!rpcError) return;
      } catch {
        // Fallback when Migration 004 RPC is not yet applied
      }
      const { data: rows } = await supabase
        .from('conversation_members')
        .select('user_id, unread_count')
        .eq('conversation_id', conversationId)
        .neq('user_id', senderId);

      await Promise.all(
        (rows || []).map((row) =>
          supabase
            .from('conversation_members')
            .update({ unread_count: ((row.unread_count as number) || 0) + 1 })
            .eq('conversation_id', conversationId)
            .eq('user_id', row.user_id)
        )
      );
    })();
    backgroundSideEffects.push(unreadPromise);
  }

  trackConversationSideEffect(
    conversationId,
    Promise.allSettled(backgroundSideEffects).catch(() => undefined)
  );

  const fullMessage: ChatMessage = {
    ...(inserted as unknown as ChatMessage),
    sender: senderProfile,
    attachments,
    reactions: [],
    receipts: initialReceipts,
  };

  // Real-time Socket.IO delivery to recipients + sender's other devices (both conv room and personal user rooms)
  if (params.io) {
    let target = params.io.to(`conv:${conversationId}`);
    for (const uid of memberIds) {
      target = target.to(`user:${uid}`);
    }
    if (params.excludeSocketId) {
      target.except(params.excludeSocketId).emit('message:new', fullMessage);
    } else {
      target.emit('message:new', fullMessage);
    }
  }

  // Non-blocking push notification for eligible unmuted recipients (never sent to sender)
  if (pushRecipients.length > 0) {
    const convType = conv?.type === 'group' ? 'group' : 'direct';
    const notifContent = buildNotificationContentForMessage({
      senderName: (senderProfile?.display_name as string | undefined) || 'ChatWave',
      conversationType: convType,
      groupName: grp?.name,
      payload,
    });
    const dispatchPush = params.pushNotifier || sendPushNotification;
    dispatchPush({
      recipientUserIds: pushRecipients,
      senderUserId: senderId,
      category: convType === 'group' ? 'group' : 'message',
      title: notifContent.title,
      body: notifContent.body,
      isEncrypted: notifContent.isEncrypted,
      timestamp: String(inserted.created_at),
      data: {
        conversationId,
        messageId: String(inserted.id),
        senderId,
        sentAt: String(inserted.created_at),
      },
    }).catch(() => undefined);
  }

  return {
    message: fullMessage,
    deduplicated: false,
    recipients,
  };
}

function emitReceiptEvent(
  io: SocketIOServer | null | undefined,
  eventPayload: {
    conversationId: string;
    messageId: string;
    userId: string;
    status: ReceiptStatus;
    timestamp: string;
  },
  senderId?: string | null
) {
  if (!io) return;
  io.to(`conv:${eventPayload.conversationId}`).emit('message:status', eventPayload);
  // Emit legacy event name for backward compatibility
  io.to(`conv:${eventPayload.conversationId}`).emit('message:receipt', eventPayload);
  if (senderId && senderId !== eventPayload.userId) {
    io.to(`user:${senderId}`).emit('message:status', eventPayload);
  }
}

export async function acknowledgeMessageDelivery(params: {
  conversationId: string;
  messageIds: string[];
  userId: string;
  supabase?: AdminSupabaseClient | null;
  io?: SocketIOServer | null;
}): Promise<{ updatedIds: string[] }> {
  const uniqueIds = Array.from(new Set(params.messageIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { updatedIds: [] };

  const supabase = resolveSupabase(params.supabase);
  await flushPendingSideEffects(params.conversationId);
  await assertConversationMember(params.conversationId, params.userId, supabase);

  // Only acknowledge messages in this conversation that were NOT sent by this user
  const { data: targetMessages, error: msgError } = await supabase
    .from('messages')
    .select('id, sender_id')
    .eq('conversation_id', params.conversationId)
    .in('id', uniqueIds)
    .neq('sender_id', params.userId);

  if (msgError) throw new HttpError(500, msgError.message);
  if (!targetMessages || targetMessages.length === 0) return { updatedIds: [] };

  const validIds = targetMessages.map((m) => m.id as string);
  const senderByMsgId = new Map(targetMessages.map((m) => [m.id as string, m.sender_id as string]));
  const nowIso = new Date().toISOString();

  // Strictly monotonic: only transition 'sent' -> 'delivered' (never downgrade 'read')
  const { data: updatedRows, error: updateError } = await supabase
    .from('message_receipts')
    .update({ status: 'delivered', delivered_at: nowIso })
    .in('message_id', validIds)
    .eq('user_id', params.userId)
    .eq('status', 'sent')
    .select('message_id, status');

  if (updateError) throw new HttpError(500, updateError.message);

  const updatedIds = (updatedRows || []).map((r) => r.message_id as string);
  for (const messageId of updatedIds) {
    emitReceiptEvent(
      params.io,
      {
        conversationId: params.conversationId,
        messageId,
        userId: params.userId,
        status: 'delivered',
        timestamp: nowIso,
      },
      senderByMsgId.get(messageId)
    );
  }

  return { updatedIds };
}

export async function markConversationMessagesRead(params: {
  conversationId: string;
  userId: string;
  messageIds?: string[];
  supabase?: AdminSupabaseClient | null;
  io?: SocketIOServer | null;
}): Promise<{ statusApplied: 'delivered' | 'read'; updatedIds: string[] }> {
  const supabase = resolveSupabase(params.supabase);
  await flushPendingSideEffects(params.conversationId);
  await assertConversationMember(params.conversationId, params.userId, supabase);

  const nowIso = new Date().toISOString();

  // Parallel: reset unread count, check conversation type, and check recipient's read_receipts preference
  const [, convRes, settingsRes] = await Promise.all([
    supabase
      .from('conversation_members')
      .update({ unread_count: 0, last_read_at: nowIso })
      .eq('conversation_id', params.conversationId)
      .eq('user_id', params.userId),
    supabase
      .from('conversations')
      .select('id, type')
      .eq('id', params.conversationId)
      .maybeSingle(),
    supabase
      .from('user_settings')
      .select('read_receipts')
      .eq('user_id', params.userId)
      .maybeSingle(),
  ]);

  const convType = (convRes.data?.type as 'direct' | 'group' | undefined) || 'direct';
  const readReceiptsEnabled = settingsRes.data?.read_receipts !== false;
  // WhatsApp rule: if read_receipts is disabled in a 1:1 direct chat, keep receipts at 'delivered' (never blue ticks)
  const targetStatus: 'delivered' | 'read' =
    convType === 'direct' && !readReceiptsEnabled ? 'delivered' : 'read';

  let msgsQuery = supabase
    .from('messages')
    .select('id, sender_id')
    .eq('conversation_id', params.conversationId)
    .neq('sender_id', params.userId);

  if (params.messageIds && params.messageIds.length > 0) {
    msgsQuery = msgsQuery.in('id', Array.from(new Set(params.messageIds)));
  }

  const { data: targetMessages, error: msgError } = await msgsQuery;
  if (msgError) throw new HttpError(500, msgError.message);
  if (!targetMessages || targetMessages.length === 0) {
    return { statusApplied: targetStatus, updatedIds: [] };
  }

  const validIds = targetMessages.map((m) => m.id as string);
  const senderByMsgId = new Map(targetMessages.map((m) => [m.id as string, m.sender_id as string]));

  let updatedRows: Array<{ message_id: string }> | null = null;
  if (targetStatus === 'delivered') {
    const { data, error } = await supabase
      .from('message_receipts')
      .update({ status: 'delivered', delivered_at: nowIso })
      .in('message_id', validIds)
      .eq('user_id', params.userId)
      .eq('status', 'sent')
      .select('message_id');
    if (error) throw new HttpError(500, error.message);
    updatedRows = data as Array<{ message_id: string }> | null;
  } else {
    const { data, error } = await supabase
      .from('message_receipts')
      .update({ status: 'read', delivered_at: nowIso, read_at: nowIso })
      .in('message_id', validIds)
      .eq('user_id', params.userId)
      .neq('status', 'read')
      .select('message_id');
    if (error) throw new HttpError(500, error.message);
    updatedRows = data as Array<{ message_id: string }> | null;
  }

  const updatedIds = (updatedRows || []).map((r) => r.message_id);
  for (const messageId of updatedIds) {
    emitReceiptEvent(
      params.io,
      {
        conversationId: params.conversationId,
        messageId,
        userId: params.userId,
        status: targetStatus,
        timestamp: nowIso,
      },
      senderByMsgId.get(messageId)
    );
  }

  if (targetStatus === 'read' && updatedIds.length > 0 && params.io) {
    params.io.to(`conv:${params.conversationId}`).emit('conversation:read', {
      conversationId: params.conversationId,
      userId: params.userId,
      messageIds: updatedIds,
      timestamp: nowIso,
    });
  }

  return { statusApplied: targetStatus, updatedIds };
}

export async function syncMissedMessages(params: {
  userId: string;
  since?: string;
  supabase?: AdminSupabaseClient | null;
}): Promise<ChatMessage[]> {
  const supabase = params.supabase ?? getSupabaseAdmin();
  if (!supabase) return [];

  const [membershipsRes, hiddenRes] = await Promise.all([
    supabase.from('conversation_members').select('*').eq('user_id', params.userId),
    supabase.from('deleted_messages_for_user').select('message_id').eq('user_id', params.userId),
  ]);

  const memberships = membershipsRes.data || [];
  const convIds = memberships.map((m) => m.conversation_id as string);
  if (convIds.length === 0) return [];

  const clearedByConv = new Map<string, number>();
  for (const m of memberships) {
    const cleared = (m as { cleared_before_at?: string | null }).cleared_before_at;
    if (cleared) {
      clearedByConv.set(m.conversation_id as string, new Date(cleared).getTime());
    }
  }

  const hiddenSet = new Set((hiddenRes.data || []).map((r) => r.message_id as string));

  let query = supabase
    .from('messages')
    .select(`
      *,
      sender:profiles!messages_sender_id_fkey(id, display_name, username, avatar_url),
      attachments(*),
      reactions:message_reactions(*),
      receipts:message_receipts(*)
    `)
    .in('conversation_id', convIds)
    .order('created_at', { ascending: true })
    .limit(150);

  if (params.since) {
    query = query.gt('created_at', params.since);
  }

  const { data: missed } = await query;
  return ((missed || []) as unknown as ChatMessage[]).filter((m) => {
    if (hiddenSet.has(m.id)) return false;
    const clearedTs = clearedByConv.get(m.conversation_id);
    if (clearedTs && new Date(m.created_at).getTime() <= clearedTs) return false;
    return true;
  });
}

