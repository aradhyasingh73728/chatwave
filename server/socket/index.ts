import type { Server as HttpServer } from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { createCorsOriginCallback } from '../config/cors.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { verifySupabaseToken } from '../middleware/auth.js';
import {
  acknowledgeMessageDelivery,
  markConversationMessagesRead,
  persistIncomingMessage,
  syncMissedMessages,
} from '../services/chatService.js';
import { sendPushNotification } from '../services/pushService.js';
import {
  deliveryAckSchema,
  readAckSchema,
  socketMessageSendSchema,
} from '../validation/schemas.js';
import { setSocketServer } from './emitter.js';

export interface SocketUser {
  id: string;
  displayName?: string;
}

export type SocketTokenVerifier = (token: string) => Promise<SocketUser | null>;

interface AuthedSocket extends Socket {
  data: {
    user: SocketUser;
  };
}

export function attachSocketServer(
  httpServer: HttpServer,
  options?: {
    corsOrigins?: string[];
    verifyToken?: SocketTokenVerifier;
    destroyUpgrade?: boolean;
    supabaseClient?: SupabaseClient | null;
  }
): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: createCorsOriginCallback(options?.corsOrigins),
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    destroyUpgrade: options?.destroyUpgrade ?? true,
  });

  setSocketServer(io);

  const activeUserSockets = new Map<string, Set<string>>();

  const verifyToken: SocketTokenVerifier =
    options?.verifyToken ||
    (async (token: string) => {
      const user = await verifySupabaseToken(token);
      if (!user) return null;
      return {
        id: user.id,
        displayName: (user.user_metadata?.full_name as string) || user.phone || 'ChatWave User',
      };
    });

  io.use(async (socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string) ||
        (socket.handshake.headers.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7)
          : '');

      if (!token) {
        next(new Error('Authentication token required'));
        return;
      }

      const user = await verifyToken(token);
      if (!user) {
        next(new Error('Invalid or expired session token'));
        return;
      }

      (socket as AuthedSocket).data.user = user;
      next();
    } catch {
      next(new Error('Socket authentication error'));
    }
  });

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as AuthedSocket;
    const userId = socket.data.user.id;

    // Track multi-device sockets per user immediately so push fallback knows user is online
    let sockets = activeUserSockets.get(userId);
    if (!sockets) {
      sockets = new Set();
      activeUserSockets.set(userId, sockets);
    }
    sockets.add(socket.id);

    socket.join(`user:${userId}`);

    const supabase =
      options?.supabaseClient !== undefined ? options.supabaseClient : getSupabaseAdmin();

    // Run presence update and room membership joins asynchronously WITHOUT blocking
    // event listener registration; otherwise early message:send / conversation:join
    // events emitted right after connect get dropped and stall client ACKs.
    const initialMembershipReady: Promise<void> = supabase
      ? Promise.all([
          supabase
            .from('profiles')
            .update({ is_online: true, last_seen: new Date().toISOString() })
            .eq('id', userId),
          supabase
            .from('conversation_members')
            .select('conversation_id')
            .eq('user_id', userId)
            .then(({ data: memberships }) => {
              for (const m of memberships || []) {
                socket.join(`conv:${m.conversation_id}`);
              }
            }),
        ])
          .then(() => undefined)
          .catch(() => undefined)
      : Promise.resolve();

    io.emit('presence:update', {
      userId,
      isOnline: true,
      lastSeen: new Date().toISOString(),
    });

    socket.on('conversation:join', async (conversationId: string) => {
      if (typeof conversationId !== 'string' || !conversationId) return;
      if (socket.rooms.has(`conv:${conversationId}`)) return;
      if (supabase) {
        const { data } = await supabase
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', conversationId)
          .eq('user_id', userId)
          .maybeSingle();
        if (!data) return;
      }
      socket.join(`conv:${conversationId}`);
    });

    socket.on('typing:start', async ({ conversationId }: { conversationId: string }) => {
      if (!conversationId) return;
      if (!socket.rooms.has(`conv:${conversationId}`)) {
        await initialMembershipReady;
      }
      if (!socket.rooms.has(`conv:${conversationId}`)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        isTyping: true,
      });
    });

    socket.on('typing:stop', async ({ conversationId }: { conversationId: string }) => {
      if (!conversationId) return;
      if (!socket.rooms.has(`conv:${conversationId}`)) {
        await initialMembershipReady;
      }
      if (!socket.rooms.has(`conv:${conversationId}`)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        isTyping: false,
      });
    });

    // Real-time fast message send over Socket.IO with immediate DB persistence + ack
    socket.on('message:send', async (rawPayload: unknown, ack?: (res: unknown) => void) => {
      const parsed = socketMessageSendSchema.safeParse(rawPayload);
      if (!parsed.success) {
        ack?.({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid message payload' });
        return;
      }

      if (!supabase) {
        ack?.({ ok: false, error: 'Database unavailable' });
        return;
      }

      try {
        socket.join(`conv:${parsed.data.conversationId}`);
        const result = await persistIncomingMessage({
          conversationId: parsed.data.conversationId,
          senderId: userId,
          payload: parsed.data,
          supabase,
          io,
          excludeSocketId: socket.id,
        });
        ack?.({ ok: true, message: result.message, deduplicated: result.deduplicated });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to send message.',
        });
      }
    });

    // Backward-compatible relay for clients that persisted via HTTP without Socket emitter
    socket.on('message:broadcast', async (payload: { conversationId: string; message: unknown }) => {
      if (!payload?.conversationId) return;
      if (!socket.rooms.has(`conv:${payload.conversationId}`)) {
        await initialMembershipReady;
      }
      if (!socket.rooms.has(`conv:${payload.conversationId}`)) return;
      socket.to(`conv:${payload.conversationId}`).emit('message:new', payload.message);
    });

    // Recipient confirms real delivery upon receiving message payload on an active device
    socket.on('message:delivered', async (rawPayload: unknown, ack?: (res: unknown) => void) => {
      const parsed = deliveryAckSchema.safeParse(rawPayload);
      if (!parsed.success) {
        ack?.({ ok: false, error: 'Invalid delivery ack payload' });
        return;
      }

      const ids = [
        ...(parsed.data.messageId ? [parsed.data.messageId] : []),
        ...(parsed.data.messageIds || []),
      ];

      if (!supabase || ids.length === 0) {
        ack?.({ ok: true, updatedIds: [] });
        return;
      }

      try {
        const res = await acknowledgeMessageDelivery({
          conversationId: parsed.data.conversationId,
          messageIds: ids,
          userId,
          supabase,
          io,
        });
        ack?.({ ok: true, updatedIds: res.updatedIds });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Delivery ack failed' });
      }
    });

    // Recipient confirms they opened & actively viewed the message(s) (requires visible screen)
    const handleReadAck = async (rawPayload: unknown, ack?: (res: unknown) => void) => {
      const parsed = readAckSchema.safeParse(rawPayload);
      if (!parsed.success) {
        ack?.({ ok: false, error: 'Invalid read ack payload' });
        return;
      }

      const ids = [
        ...(parsed.data.messageId ? [parsed.data.messageId] : []),
        ...(parsed.data.messageIds || []),
      ];

      if (!supabase) {
        ack?.({ ok: true, updatedIds: [] });
        return;
      }

      try {
        const res = await markConversationMessagesRead({
          conversationId: parsed.data.conversationId,
          userId,
          messageIds: ids.length > 0 ? ids : undefined,
          supabase,
          io,
        });
        ack?.({ ok: true, ...res });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Read ack failed' });
      }
    };

    socket.on('message:read', handleReadAck);
    socket.on('conversation:read', handleReadAck);

    // Backward-compatible message:ack (enforces authorization, non-sender, & monotonic transition)
    socket.on(
      'message:ack',
      async (payload: {
        conversationId: string;
        messageId: string;
        status: 'delivered' | 'read';
      }) => {
        if (!payload?.conversationId || !payload?.messageId) return;
        if (payload.status !== 'delivered' && payload.status !== 'read') return;
        if (!supabase) return;

        try {
          if (payload.status === 'delivered') {
            await acknowledgeMessageDelivery({
              conversationId: payload.conversationId,
              messageIds: [payload.messageId],
              userId,
              supabase,
              io,
            });
          } else {
            await markConversationMessagesRead({
              conversationId: payload.conversationId,
              userId,
              messageIds: [payload.messageId],
              supabase,
              io,
            });
          }
        } catch {
          // Ignore unauthorized receipt spoofing attempts
        }
      }
    );

    socket.on(
      'message:updated',
      async (payload: { conversationId: string; action: 'edit' | 'delete' | 'react' | 'pin'; data: unknown }) => {
        if (!payload?.conversationId) return;
        if (!socket.rooms.has(`conv:${payload.conversationId}`)) {
          await initialMembershipReady;
        }
        if (!socket.rooms.has(`conv:${payload.conversationId}`)) return;
        socket.to(`conv:${payload.conversationId}`).emit('message:mutated', payload);
      }
    );

    socket.on('sync:missed', async (payload: { since?: string } = {}, ack?: (res: unknown) => void) => {
      if (!supabase) {
        ack?.({ ok: true, messages: [] });
        return;
      }

      try {
        const missed = await syncMissedMessages({
          userId,
          since: payload?.since,
          supabase,
        });
        ack?.({ ok: true, messages: missed });
      } catch (err) {
        ack?.({
          ok: false,
          messages: [],
          error: err instanceof Error ? err.message : 'Failed to sync missed messages',
        });
      }
    });

    // ------------------------------------------------------------------------
    // WebRTC Signaling Events (Audio / Video / Group Calling)
    // ------------------------------------------------------------------------
    socket.on('presence:visibility', (visible: boolean) => {
      (socket.data as { isVisible?: boolean }).isVisible = Boolean(visible);
    });

    socket.on('call:ringing-ack', (payload: { callId: string }) => {
      if (payload?.callId) {
        io.emit(`internal:ringing:${payload.callId}`);
      }
    });

    socket.on(
      'call:offer',
      async (payload: {
        callId: string;
        targetUserId: string;
        conversationId?: string;
        callType: 'audio' | 'video' | 'group_audio' | 'group_video';
        sdp: unknown;
      }) => {
        if (!payload?.targetUserId || !payload?.callId) return;

        io.to(`user:${payload.targetUserId}`).emit('call:incoming', {
          callId: payload.callId,
          callerId: userId,
          callerName: socket.data.user.displayName || 'ChatWave Caller',
          conversationId: payload.conversationId || null,
          callType: payload.callType,
          sdp: payload.sdp,
        });

        const targetSockets = activeUserSockets.get(payload.targetUserId);
        const hasAnyVisibleSocket = targetSockets
          ? Array.from(targetSockets).some((sid) => {
              const s = io.sockets.sockets.get(sid);
              return s && (s.data as { isVisible?: boolean }).isVisible !== false;
            })
          : false;

        if (!hasAnyVisibleSocket && supabase) {
          sendPushNotification({
            recipientUserIds: [payload.targetUserId],
            senderUserId: userId,
            category: 'call',
            title: socket.data.user.displayName || 'Incoming Call',
            body: `Incoming ${payload.callType.includes('video') ? 'video' : 'audio'} call`,
            timestamp: new Date().toISOString(),
            data: {
              callId: payload.callId,
              callType: payload.callType,
              ...(payload.conversationId ? { conversationId: payload.conversationId } : {}),
            },
          }).catch(() => undefined);
        }
      }
    );

    socket.on('call:answer', (payload: { callId: string; targetUserId: string; sdp: unknown }) => {
      if (!payload?.targetUserId || !payload?.callId) return;
      io.to(`user:${payload.targetUserId}`).emit('call:answered', {
        callId: payload.callId,
        responderId: userId,
        sdp: payload.sdp,
      });
    });

    socket.on(
      'call:ice-candidate',
      (payload: { callId: string; targetUserId: string; candidate: unknown }) => {
        if (!payload?.targetUserId || !payload?.callId) return;
        io.to(`user:${payload.targetUserId}`).emit('call:ice-candidate', {
          callId: payload.callId,
          fromUserId: userId,
          candidate: payload.candidate,
        });
      }
    );

    socket.on('call:reject', (payload: { callId: string; targetUserId: string; reason?: string }) => {
      if (!payload?.targetUserId || !payload?.callId) return;
      io.to(`user:${payload.targetUserId}`).emit('call:rejected', {
        callId: payload.callId,
        byUserId: userId,
        reason: payload.reason || 'declined',
      });
    });

    socket.on('call:end', (payload: { callId: string; targetUserId: string }) => {
      if (!payload?.targetUserId || !payload?.callId) return;
      io.to(`user:${payload.targetUserId}`).emit('call:ended', {
        callId: payload.callId,
        byUserId: userId,
      });
    });

    socket.on('disconnect', async () => {
      const set = activeUserSockets.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          activeUserSockets.delete(userId);
          const lastSeen = new Date().toISOString();
          if (supabase) {
            await supabase
              .from('profiles')
              .update({ is_online: false, last_seen: lastSeen })
              .eq('id', userId);
          }
          io.emit('presence:update', {
            userId,
            isOnline: false,
            lastSeen,
          });
        }
      }
    });
  });

  return io;
}
