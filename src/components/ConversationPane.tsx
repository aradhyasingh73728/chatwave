import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Info,
  Lock,
  Phone,
  Pin,
  Search,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import {
  applyReceiptUpdateToMessages,
  mergeMessagesChronologically,
} from '../../shared/messaging';
import type {
  Attachment,
  ChatMessage,
  ContactItem,
  ConversationSummary,
  Profile,
  ReceiptStatus,
} from '../../shared/types';
import { apiRequest } from '../lib/api';
import { pickNativeCameraPhoto } from '../lib/capacitor';
import {
  computeSafetyNumber,
  decryptAttachmentBytes,
  decryptIncomingMessageText,
  encryptAttachmentBytes,
  encryptOutgoingText,
  prefetchConversationBundles,
  readBundleFromIdb,
} from '../lib/e2ee';
import { ensureChatSocketConnected, getChatSocket } from '../lib/socket';
import { supabase } from '../lib/supabase';
import { Avatar } from './BrandLogo';
import { ForwardModal, GroupInfoDrawer, MessageInfoModal } from './GroupModals';
import { MessageComposer } from './MessageComposer';
import { MessageRow } from './MessageRow';

const PARTICIPANT_CACHE_TTL_MS = 5 * 60_000;
const SOCKET_SEND_TIMEOUT_MS = 6000;

function generateClientMsgId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cw-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export function ConversationPane({
  conversation,
  allConversations,
  contacts,
  currentUser,
  typingUserIds,
  onBackMobile,
  onStartCall,
  onLocalMessageSent,
  onLocalMessageConfirmed,
  onLocalConversationRead,
  onConversationUpdated,
}: {
  conversation: ConversationSummary;
  allConversations: ConversationSummary[];
  contacts: ContactItem[];
  currentUser: Profile;
  typingUserIds: string[];
  onBackMobile: () => void;
  onStartCall: (type: 'audio' | 'video') => void;
  onLocalMessageSent?: (msg: ChatMessage) => void;
  onLocalMessageConfirmed?: (msg: ChatMessage) => void;
  onLocalConversationRead?: (conversationId: string) => void;
  onConversationUpdated: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [decryptedMediaUrls, setDecryptedMediaUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [infoMsg, setInfoMsg] = useState<ChatMessage | null>(null);
  const [activeMenuMsgId, setActiveMenuMsgId] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showGroupDrawer, setShowGroupDrawer] = useState(false);
  const [safetyNumber, setSafetyNumber] = useState<string | null>(null);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollOnNextRenderRef = useRef<boolean>(true);
  const participantCacheRef = useRef<Record<string, { ids: string[]; expiresAt: number }>>({});
  const plainTextByClientIdRef = useRef<Record<string, string>>({});
  const messagesRef = useRef<ChatMessage[]>([]);
  const unreadCountRef = useRef<number>(conversation.unread_count);
  const decryptedMediaUrlsRef = useRef<Record<string, string>>(decryptedMediaUrls);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    unreadCountRef.current = conversation.unread_count;
  }, [conversation.unread_count]);

  useEffect(() => {
    decryptedMediaUrlsRef.current = decryptedMediaUrls;
  }, [decryptedMediaUrls]);

  const title =
    conversation.type === 'group'
      ? conversation.group?.name || conversation.title || 'Group'
      : conversation.peer?.display_name || 'User';

  const avatar =
    conversation.type === 'group' ? conversation.group?.avatar_url : conversation.peer?.avatar_url;

  const scrollMessagesToBottom = useCallback(() => {
    const el = messageListRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  const isNearBottom = useCallback(() => {
    const el = messageListRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 180;
  }, []);

  const markVisibleMessagesRead = useCallback(
    async (candidateMessages?: ChatMessage[]) => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }

      const list = candidateMessages || messagesRef.current;
      const unreadIncomingIds = list
        .filter((m) => {
          if (m.sender_id === currentUser.id || m.local_status) return false;
          const myReceipt = (m.receipts || []).find((r) => r.user_id === currentUser.id);
          return !myReceipt || myReceipt.status !== 'read';
        })
        .map((m) => m.id);

      if (unreadIncomingIds.length === 0 && unreadCountRef.current === 0) {
        return;
      }

      const nowIso = new Date().toISOString();
      setMessages((prev) =>
        unreadIncomingIds.reduce(
          (acc, messageId) =>
            applyReceiptUpdateToMessages(acc, {
              messageId,
              userId: currentUser.id,
              status: 'read',
              readAt: nowIso,
            }),
          prev
        )
      );
      onLocalConversationRead?.(conversation.id);

      const socket = getChatSocket();
      if (socket?.connected) {
        socket.emit('conversation:read', {
          conversationId: conversation.id,
          messageIds: unreadIncomingIds.length > 0 ? unreadIncomingIds : undefined,
        });
      } else {
        apiRequest(`/api/messages/${conversation.id}/read`, {
          method: 'POST',
          body: JSON.stringify({
            messageIds: unreadIncomingIds.length > 0 ? unreadIncomingIds : undefined,
          }),
        }).catch(() => undefined);
      }
    },
    [conversation.id, currentUser.id, onLocalConversationRead]
  );

  const loadMessages = useCallback(
    async (opts?: { silent?: boolean; queryOverride?: string }) => {
      const silent = opts?.silent ?? false;
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const q = (opts?.queryOverride !== undefined ? opts.queryOverride : searchQuery).trim();
        const qParam = q ? `?q=${encodeURIComponent(q)}` : '';
        const res = await apiRequest<{ messages: ChatMessage[] }>(
          `/api/messages/${conversation.id}${qParam}`
        );
        if (!silent) {
          shouldScrollOnNextRenderRef.current = true;
        }
        setMessages((prev) =>
          mergeMessagesChronologically(
            prev.filter((m) => m.conversation_id === conversation.id && m.local_status),
            res.messages
          )
        );

        const dec: Record<string, string> = {};
        await Promise.all(
          res.messages.map(async (m) => {
            dec[m.id] =
              (m.client_msg_id ? plainTextByClientIdRef.current[m.client_msg_id] : undefined) ??
              (await decryptIncomingMessageText(m, currentUser.id));
          })
        );
        setDecryptedMap((prev) => ({ ...prev, ...dec }));

        if (document.visibilityState === 'visible') {
          await markVisibleMessagesRead(res.messages);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load messages.');
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [conversation.id, currentUser.id, markVisibleMessagesRead, searchQuery]
  );

  const getParticipantUserIds = useCallback(
    async (convId: string): Promise<string[]> => {
      if (convId === conversation.id && conversation.type === 'direct' && conversation.peer) {
        return [currentUser.id, conversation.peer.id];
      }

      const now = Date.now();
      const cached = participantCacheRef.current[convId];
      if (cached && cached.expiresAt > now) {
        return cached.ids;
      }

      if (
        convId === conversation.id &&
        conversation.group?.members &&
        conversation.group.members.length > 0
      ) {
        const ids = conversation.group.members.map((m) => m.user_id);
        participantCacheRef.current[convId] = { ids, expiresAt: now + PARTICIPANT_CACHE_TTL_MS };
        return ids;
      }

      try {
        const grp = await apiRequest<{ group: { members?: Array<{ user_id: string }> } }>(
          `/api/groups/${convId}`
        );
        const ids = (grp.group.members || []).map((m) => m.user_id);
        participantCacheRef.current[convId] = { ids, expiresAt: now + PARTICIPANT_CACHE_TTL_MS };
        return ids;
      } catch {
        return [currentUser.id];
      }
    },
    [conversation.id, conversation.type, conversation.peer, conversation.group, currentUser.id]
  );

  // Open conversation: reset transient state, load messages, join room, and prefetch E2EE keys
  useEffect(() => {
    setMessages([]);
    setReplyTo(null);
    setEditingMsg(null);
    setShowGroupDrawer(false);
    setActiveMenuMsgId(null);
    shouldScrollOnNextRenderRef.current = true;
    loadMessages({ silent: false, queryOverride: '' });
    getChatSocket()?.emit('conversation:join', conversation.id);

    getParticipantUserIds(conversation.id)
      .then((ids) => prefetchConversationBundles(ids))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  // Keep latest callbacks in refs so real-time channel never tears down on unread/search changes
  const loadMessagesRef = useRef(loadMessages);
  const markVisibleReadRef = useRef(markVisibleMessagesRead);
  useEffect(() => {
    loadMessagesRef.current = loadMessages;
  }, [loadMessages]);
  useEffect(() => {
    markVisibleReadRef.current = markVisibleMessagesRead;
  }, [markVisibleMessagesRead]);

  // Mark messages read whenever tab/window returns to foreground
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        markVisibleReadRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  // Listen for real-time Socket.IO, reconnect sync, and Supabase Realtime events (deduplicated)
  useEffect(() => {
    const socket = getChatSocket();

    const mergeAndDecryptIncoming = async (incoming: ChatMessage) => {
      if (incoming.conversation_id !== conversation.id) return;

      const cachedPlain = incoming.client_msg_id
        ? plainTextByClientIdRef.current[incoming.client_msg_id]
        : undefined;
      const text = cachedPlain ?? (await decryptIncomingMessageText(incoming, currentUser.id));

      if (incoming.sender_id === currentUser.id || isNearBottom()) {
        shouldScrollOnNextRenderRef.current = true;
      }

      setDecryptedMap((prev) => {
        if (
          prev[incoming.id] === text &&
          (!incoming.client_msg_id || prev[`temp-${incoming.client_msg_id}`] === text)
        ) {
          return prev;
        }
        return {
          ...prev,
          [incoming.id]: text,
          ...(incoming.client_msg_id ? { [`temp-${incoming.client_msg_id}`]: text } : {}),
        };
      });
      setMessages((prev) => mergeMessagesChronologically(prev, [incoming]));

      if (incoming.sender_id !== currentUser.id && document.visibilityState === 'visible') {
        markVisibleReadRef.current([incoming]);
      }
    };

    const handleReceipt = (payload: {
      conversationId: string;
      messageId: string;
      userId: string;
      status: ReceiptStatus;
      timestamp?: string;
    }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) =>
        applyReceiptUpdateToMessages(prev, {
          messageId: payload.messageId,
          userId: payload.userId,
          status: payload.status,
          deliveredAt: payload.status === 'delivered' ? payload.timestamp || null : null,
          readAt: payload.status === 'read' ? payload.timestamp || null : null,
        })
      );
    };

    const handleConversationRead = (payload: {
      conversationId: string;
      userId: string;
      messageIds?: string[];
      timestamp?: string;
    }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) => {
        const targetIds =
          payload.messageIds && payload.messageIds.length > 0
            ? new Set(payload.messageIds)
            : null;
        return prev.reduce((acc, m) => {
          if (targetIds && !targetIds.has(m.id)) return acc;
          return applyReceiptUpdateToMessages(acc, {
            messageId: m.id,
            userId: payload.userId,
            status: 'read',
            readAt: payload.timestamp || null,
          });
        }, prev);
      });
    };

    const handleMutated = (payload: { conversationId: string }) => {
      if (payload.conversationId === conversation.id) {
        loadMessagesRef.current({ silent: true });
      }
    };

    const handleSyncMissed = (ev: Event) => {
      const missed = (ev as CustomEvent<ChatMessage[]>).detail || [];
      const inConv = missed.filter((m) => m.conversation_id === conversation.id);
      if (inConv.length === 0) return;
      inConv.forEach((m) => {
        mergeAndDecryptIncoming(m);
      });
    };

    if (socket) {
      socket.on('message:new', mergeAndDecryptIncoming);
      socket.on('message:status', handleReceipt);
      socket.on('message:receipt', handleReceipt);
      socket.on('conversation:read', handleConversationRead);
      socket.on('message:mutated', handleMutated);
    }
    window.addEventListener('chatwave:sync-missed', handleSyncMissed);

    const realtimeChannel = supabase
      ? supabase
          .channel(`conv-realtime:${conversation.id}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'messages',
              filter: `conversation_id=eq.${conversation.id}`,
            },
            (payload) => {
              const row = payload.new as ChatMessage;
              if (!row?.id) return;
              mergeAndDecryptIncoming(row);
            }
          )
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'messages',
              filter: `conversation_id=eq.${conversation.id}`,
            },
            (payload) => {
              const row = payload.new as ChatMessage;
              if (!row?.id) return;
              setMessages((prev) => mergeMessagesChronologically(prev, [row]));
            }
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'message_receipts',
            },
            (payload) => {
              const row = payload.new as {
                message_id?: string;
                user_id?: string;
                status?: ReceiptStatus;
                delivered_at?: string | null;
                read_at?: string | null;
              };
              if (!row?.message_id || !row?.user_id || !row?.status) return;
              setMessages((prev) =>
                applyReceiptUpdateToMessages(prev, {
                  messageId: row.message_id!,
                  userId: row.user_id!,
                  status: row.status!,
                  deliveredAt: row.delivered_at || null,
                  readAt: row.read_at || null,
                })
              );
            }
          )
          .subscribe()
      : null;

    return () => {
      if (socket) {
        socket.off('message:new', mergeAndDecryptIncoming);
        socket.off('message:status', handleReceipt);
        socket.off('message:receipt', handleReceipt);
        socket.off('conversation:read', handleConversationRead);
        socket.off('message:mutated', handleMutated);
      }
      window.removeEventListener('chatwave:sync-missed', handleSyncMissed);
      if (realtimeChannel && supabase) {
        supabase.removeChannel(realtimeChannel);
      }
    };
  }, [conversation.id, currentUser.id, isNearBottom]);

  // Scroll only the message container (never outer viewport / keyboard) when needed
  useEffect(() => {
    if (shouldScrollOnNextRenderRef.current) {
      shouldScrollOnNextRenderRef.current = false;
      scrollMessagesToBottom();
    }
  }, [messages.length, scrollMessagesToBottom]);

  const messageById = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const m of messages) {
      map.set(m.id, m);
    }
    return map;
  }, [messages]);

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.is_pinned && !m.deleted_for_everyone),
    [messages]
  );

  const openSafetyVerification = async () => {
    const myBundle = await readBundleFromIdb(currentUser.id);
    if (myBundle && conversation.peer?.identity_public_key) {
      setSafetyNumber(
        computeSafetyNumber(myBundle.identityPublicKeyB64, conversation.peer.identity_public_key)
      );
    } else {
      setSafetyNumber(null);
    }
    setShowSafetyModal(true);
  };

  const persistViaSocketWithRestFallback = useCallback(
    async (
      convId: string,
      payload: {
        client_msg_id: string;
        type: ChatMessage['type'];
        body: string | null;
        ciphertext: string | null;
        iv: string | null;
        sender_key_id: string | null;
        encrypted_keys: Record<string, { wrappedKey: string; ephemeralPubKey: string; iv: string }>;
        encryption_status: 'e2ee_verified' | 'transport_only';
        reply_to_id: string | null;
        forwarded_from_id: string | null;
        attachment_ids: string[];
      }
    ): Promise<ChatMessage> => {
      const socket = getChatSocket();
      if (socket?.connected) {
        try {
          const ackRes = await new Promise<{ ok?: boolean; message?: ChatMessage; error?: string }>(
            (resolve, reject) => {
              const timeout = setTimeout(
                () => reject(new Error('SOCKET_SEND_TIMEOUT')),
                SOCKET_SEND_TIMEOUT_MS
              );
              socket.emit(
                'message:send',
                { conversationId: convId, ...payload },
                (res: { ok?: boolean; message?: ChatMessage; error?: string }) => {
                  clearTimeout(timeout);
                  resolve(res || {});
                }
              );
            }
          );

          if (ackRes.ok && ackRes.message) {
            return ackRes.message;
          }
          if (ackRes.error) {
            throw new Error(ackRes.error);
          }
        } catch (err) {
          if (!(err instanceof Error) || err.message !== 'SOCKET_SEND_TIMEOUT') {
            throw err;
          }
        }
      } else {
        ensureChatSocketConnected();
      }

      const res = await apiRequest<{ message: ChatMessage }>(`/api/messages/${convId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return res.message;
    },
    []
  );

  const sendPayload = useCallback(
    async (opts: {
      type: ChatMessage['type'];
      text?: string;
      attachmentIds?: string[];
      forwardedFromId?: string;
      targetConvId?: string;
      existingClientMsgId?: string;
      replyToId?: string | null;
    }) => {
      const convId = opts.targetConvId || conversation.id;
      const isCurrentConv = convId === conversation.id;
      const clientMsgId = opts.existingClientMsgId || generateClientMsgId();
      const tempId = `temp-${clientMsgId}`;
      const replyTargetId = opts.replyToId !== undefined ? opts.replyToId : replyTo?.id || null;

      if (opts.text) {
        plainTextByClientIdRef.current[clientMsgId] = opts.text;
      }

      const optimisticMsg: ChatMessage = {
        id: tempId,
        conversation_id: convId,
        sender_id: currentUser.id,
        client_msg_id: clientMsgId,
        type: opts.type,
        body: opts.text || null,
        ciphertext: null,
        iv: null,
        sender_key_id: null,
        encrypted_keys: {},
        encryption_status: 'transport_only',
        reply_to_id: replyTargetId,
        forwarded_from_id: opts.forwardedFromId || null,
        is_edited: false,
        edited_at: null,
        deleted_for_everyone: false,
        deleted_at: null,
        is_pinned: false,
        pinned_by: null,
        created_at: new Date().toISOString(),
        sender: {
          id: currentUser.id,
          display_name: currentUser.display_name,
          username: currentUser.username,
          avatar_url: currentUser.avatar_url,
        },
        attachments: [],
        reactions: [],
        receipts: [],
        local_status: 'sending',
      };

      if (isCurrentConv) {
        shouldScrollOnNextRenderRef.current = true;
        if (opts.text) {
          setDecryptedMap((prev) => ({ ...prev, [tempId]: opts.text! }));
        }
        setMessages((prev) => mergeMessagesChronologically(prev, [optimisticMsg]));
        onLocalMessageSent?.(optimisticMsg);
      }

      try {
        const participantIds = await getParticipantUserIds(convId);
        const enc = opts.text
          ? await encryptOutgoingText(opts.text, participantIds)
          : { payload: null, senderKeyId: null, encryptionStatus: 'transport_only' as const };

        const serverMsg = await persistViaSocketWithRestFallback(convId, {
          client_msg_id: clientMsgId,
          type: opts.type,
          body: enc.encryptionStatus === 'e2ee_verified' ? null : opts.text || null,
          ciphertext: enc.payload?.ciphertext || null,
          iv: enc.payload?.iv || null,
          sender_key_id: enc.senderKeyId,
          encrypted_keys: enc.payload?.encryptedKeys || {},
          encryption_status: enc.encryptionStatus,
          reply_to_id: replyTargetId,
          forwarded_from_id: opts.forwardedFromId || null,
          attachment_ids: opts.attachmentIds || [],
        });

        if (isCurrentConv) {
          if (opts.text) {
            setDecryptedMap((prev) =>
              prev[serverMsg.id] === opts.text
                ? prev
                : { ...prev, [serverMsg.id]: opts.text! }
            );
          }
          setMessages((prev) => mergeMessagesChronologically(prev, [serverMsg]));
          onLocalMessageConfirmed?.(serverMsg);
        } else {
          onConversationUpdated();
        }
      } catch (err) {
        const errMessage = err instanceof Error ? err.message : 'Failed to send message.';
        if (isCurrentConv) {
          const failedMsg: ChatMessage = {
            ...optimisticMsg,
            local_status: 'failed',
            local_error: errMessage,
          };
          setMessages((prev) =>
            prev.map((m) =>
              m.client_msg_id === clientMsgId && m.sender_id === currentUser.id ? failedMsg : m
            )
          );
        } else {
          setError(errMessage);
        }
      }
    },
    [
      conversation.id,
      currentUser,
      getParticipantUserIds,
      onConversationUpdated,
      onLocalMessageConfirmed,
      onLocalMessageSent,
      persistViaSocketWithRestFallback,
      replyTo?.id,
    ]
  );

  const retryFailedMessage = useCallback(
    (failedMsg: ChatMessage) => {
      const plainText =
        decryptedMap[failedMsg.id] ??
        plainTextByClientIdRef.current[failedMsg.client_msg_id] ??
        failedMsg.body ??
        '';
      setError(null);
      void sendPayload({
        type: failedMsg.type,
        text: plainText || undefined,
        attachmentIds: (failedMsg.attachments || []).map((a) => a.id),
        forwardedFromId: failedMsg.forwarded_from_id || undefined,
        existingClientMsgId: failedMsg.client_msg_id,
        replyToId: failedMsg.reply_to_id,
      });
    },
    [decryptedMap, sendPayload]
  );

  const handleSendText = useCallback(
    (text: string) => {
      setError(null);
      const activeReplyId = replyTo?.id || null;
      if (activeReplyId) setReplyTo(null);
      void sendPayload({ type: 'text', text, replyToId: activeReplyId });
    },
    [replyTo?.id, sendPayload]
  );

  const handleSaveEdit = useCallback(
    async (messageId: string, text: string): Promise<boolean> => {
      setError(null);
      try {
        const participantIds = await getParticipantUserIds(conversation.id);
        const enc = await encryptOutgoingText(text, participantIds);
        await apiRequest(`/api/messages/${messageId}/edit`, {
          method: 'PATCH',
          body: JSON.stringify({
            body: enc.encryptionStatus === 'e2ee_verified' ? null : text,
            ciphertext: enc.payload?.ciphertext || null,
            iv: enc.payload?.iv || null,
            encrypted_keys: enc.payload?.encryptedKeys || {},
          }),
        });
        setDecryptedMap((prev) => ({ ...prev, [messageId]: text }));
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, is_edited: true, body: text } : m))
        );
        getChatSocket()?.emit('message:updated', {
          conversationId: conversation.id,
          action: 'edit',
          data: { messageId },
        });
        setEditingMsg(null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update message.');
        return false;
      }
    },
    [conversation.id, getParticipantUserIds]
  );

  const uploadEncryptedFile = useCallback(
    async (file: File, forcedType?: ChatMessage['type'], durationMs?: number) => {
      setUploadingMedia(true);
      setError(null);
      try {
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        const encrypted = await encryptAttachmentBytes(rawBytes);

        const blob = new Blob([encrypted.encryptedBytes as Uint8Array<ArrayBuffer>], {
          type: 'application/octet-stream',
        });
        const fd = new FormData();
        fd.append('file', blob, file.name);
        fd.append('bucket', forcedType === 'audio' ? 'voice-notes' : 'chat-media');
        fd.append('is_encrypted', 'true');
        fd.append('original_mime', file.type || 'application/octet-stream');
        fd.append('encrypted_file_key', encrypted.fileKeyB64);
        fd.append('file_iv', encrypted.ivB64);
        fd.append('sha256_hash', encrypted.sha256Hex);
        if (durationMs) fd.append('duration_ms', String(durationMs));

        const up = await apiRequest<{ attachment: { id: string } }>('/api/media/upload', {
          method: 'POST',
          body: fd,
        });

        const msgType: ChatMessage['type'] =
          forcedType ||
          (file.type.startsWith('image/')
            ? 'image'
            : file.type.startsWith('video/')
              ? 'video'
              : file.type.startsWith('audio/')
                ? 'audio'
                : 'document');

        await sendPayload({
          type: msgType,
          text: file.name,
          attachmentIds: [up.attachment.id],
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload failed.');
      } finally {
        setUploadingMedia(false);
      }
    },
    [sendPayload]
  );

  const resolveAttachmentUrl = useCallback(async (att: Attachment) => {
    if (decryptedMediaUrlsRef.current[att.id]) return;

    const res = await apiRequest<{ signed_url: string }>(`/api/media/signed-url/${att.id}`);
    const response = await fetch(res.signed_url);
    const bytes = new Uint8Array(await response.arrayBuffer());

    let finalBlob: Blob;
    if (att.encrypted_file_key && att.file_iv) {
      const plain = await decryptAttachmentBytes(
        bytes,
        att.encrypted_file_key,
        att.file_iv,
        att.sha256_hash
      );
      finalBlob = new Blob([plain as Uint8Array<ArrayBuffer>], { type: att.mime_type });
    } else {
      finalBlob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: att.mime_type });
    }

    const url = URL.createObjectURL(finalBlob);
    setDecryptedMediaUrls((prev) => ({ ...prev, [att.id]: url }));
  }, []);

  const startVoiceRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      recordChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordChunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) {
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
          await uploadEncryptedFile(file, 'audio', recordSeconds * 1000);
        }
        setRecordSeconds(0);
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setRecording(true);
      recordTimerRef.current = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      setError('Microphone permission is required for voice notes.');
    }
  }, [recordSeconds, uploadEncryptedFile]);

  const stopVoiceRecording = useCallback(() => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    mediaRecorderRef.current?.stop();
    setRecording(false);
  }, []);

  const handlePickAttachment = useCallback(async (): Promise<boolean> => {
    const nativeFile = await pickNativeCameraPhoto();
    if (nativeFile) {
      await uploadEncryptedFile(nativeFile, 'image');
      return true;
    }
    return false;
  }, [uploadEncryptedFile]);

  const handleToggleMenu = useCallback((msgId: string) => {
    setActiveMenuMsgId((prev) => (prev === msgId ? null : msgId));
  }, []);

  const handleReact = useCallback(async (msgId: string, emoji: string) => {
    await apiRequest(`/api/messages/${msgId}/reaction`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    setActiveMenuMsgId(null);
    loadMessagesRef.current({ silent: true });
  }, []);

  const handleReply = useCallback((msg: ChatMessage) => {
    setReplyTo(msg);
    setActiveMenuMsgId(null);
  }, []);

  const handleForward = useCallback((msg: ChatMessage) => {
    setForwardMsg(msg);
    setActiveMenuMsgId(null);
  }, []);

  const handleCopy = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
    setActiveMenuMsgId(null);
  }, []);

  const handleStar = useCallback(async (msgId: string) => {
    await apiRequest(`/api/messages/${msgId}/star`, { method: 'POST' });
    setActiveMenuMsgId(null);
    loadMessagesRef.current({ silent: true });
  }, []);

  const handlePin = useCallback(async (msgId: string) => {
    await apiRequest(`/api/messages/${msgId}/pin`, { method: 'POST' });
    setActiveMenuMsgId(null);
    loadMessagesRef.current({ silent: true });
  }, []);

  const handleReadInfo = useCallback((msg: ChatMessage) => {
    setInfoMsg(msg);
    setActiveMenuMsgId(null);
  }, []);

  const handleEditSelect = useCallback((msg: ChatMessage, text: string) => {
    setEditingMsg({ id: msg.id, text });
    setActiveMenuMsgId(null);
  }, []);

  const handleDeleteForMe = useCallback(async (msgId: string) => {
    await apiRequest(`/api/messages/${msgId}?scope=me`, { method: 'DELETE' });
    setActiveMenuMsgId(null);
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  }, []);

  const handleDeleteForEveryone = useCallback(async (msgId: string) => {
    await apiRequest(`/api/messages/${msgId}?scope=everyone`, { method: 'DELETE' });
    setActiveMenuMsgId(null);
    loadMessagesRef.current({ silent: true });
  }, []);

  const handleCancelContext = useCallback(() => {
    setReplyTo(null);
    setEditingMsg(null);
  }, []);

  const replyPreviewText = useMemo(() => {
    if (!replyTo) return '';
    return decryptedMap[replyTo.id] || replyTo.body || replyTo.type;
  }, [decryptedMap, replyTo]);

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div className="flex-1 flex flex-col h-full chat-canvas-bg min-w-0">
        {/* Conversation Header */}
        <header className="h-16 px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={onBackMobile}
              aria-label="Back to chats"
              className="lg:hidden min-h-[40px] min-w-[40px] -ml-2 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <button
              onClick={() =>
                conversation.type === 'group' ? setShowGroupDrawer((v) => !v) : openSafetyVerification()
              }
              className="flex items-center gap-3 min-w-0 text-left"
            >
              <Avatar
                src={avatar}
                name={title}
                isOnline={conversation.type === 'direct' ? conversation.peer?.is_online : undefined}
              />
              <div className="min-w-0">
                <h2 className="font-display font-semibold text-sm sm:text-base truncate">{title}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {typingUserIds.length > 0
                    ? 'Typing...'
                    : conversation.type === 'group'
                      ? 'Tap for group info & permissions'
                      : conversation.peer?.is_online
                        ? 'Online'
                        : conversation.peer?.last_seen
                          ? `Last seen ${new Date(conversation.peer.last_seen).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : 'End-to-end encrypted'}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setShowSearch((s) => !s)}
              title="Search messages"
              aria-label="Search messages"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Search className="w-4 h-4" />
            </button>
            {conversation.type === 'direct' && (
              <>
                <button
                  onClick={() => onStartCall('audio')}
                  title="Audio call"
                  aria-label="Audio call"
                  className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onStartCall('video')}
                  title="Video call"
                  aria-label="Video call"
                  className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                >
                  <Video className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              onClick={openSafetyVerification}
              title="Encryption info"
              aria-label="Encryption info"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-600"
            >
              <Lock className="w-4 h-4" />
            </button>
            {conversation.type === 'group' && (
              <button
                onClick={() => setShowGroupDrawer((v) => !v)}
                title="Group settings"
                aria-label="Group settings"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <Info className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Search Bar */}
        {showSearch && (
          <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search in conversation..."
              className="flex-1 h-9 px-3 rounded-lg bg-slate-100 dark:bg-slate-950 text-sm focus:outline-none"
            />
            <button
              onClick={() => loadMessages()}
              className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-xs font-medium"
            >
              Search
            </button>
            <button
              onClick={() => {
                setSearchQuery('');
                setShowSearch(false);
                loadMessages({ queryOverride: '' });
              }}
              className="p-2 text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Pinned Message Banner */}
        {pinnedMessages.length > 0 && (
          <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-900 flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Pin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate font-medium text-emerald-900 dark:text-emerald-200">
                Pinned: {decryptedMap[pinnedMessages[pinnedMessages.length - 1].id] || 'Message'}
              </span>
            </div>
          </div>
        )}

        {error && (
          <div className="mx-4 mt-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 shrink-0">
            {error}
          </div>
        )}

        {/* Message List */}
        <div ref={messageListRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading messages...</div>
          ) : messages.length === 0 ? (
            <div className="max-w-sm mx-auto my-12 p-5 rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <ShieldCheck className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-sm font-semibold">End-to-End Encrypted Space</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Messages and attachments are encrypted using X25519 + AES-256-GCM when participant device keys are active.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const text = decryptedMap[msg.id] ?? msg.body ?? '';
              const replyTarget = msg.reply_to_id ? messageById.get(msg.reply_to_id) : undefined;
              const replyPreview = replyTarget
                ? decryptedMap[replyTarget.id] || replyTarget.body || replyTarget.type
                : undefined;

              return (
                <MessageRow
                  key={msg.client_msg_id ? `${msg.sender_id}:${msg.client_msg_id}` : msg.id}
                  msg={msg}
                  currentUserId={currentUser.id}
                  isGroup={conversation.type === 'group'}
                  text={text}
                  replySenderName={replyTarget?.sender?.display_name || undefined}
                  replyPreviewText={replyPreview}
                  isMenuOpen={activeMenuMsgId === msg.id}
                  decryptedMediaUrls={decryptedMediaUrls}
                  onToggleMenu={handleToggleMenu}
                  onReact={handleReact}
                  onReply={handleReply}
                  onForward={handleForward}
                  onCopy={handleCopy}
                  onStar={handleStar}
                  onPin={handlePin}
                  onReadInfo={handleReadInfo}
                  onEdit={handleEditSelect}
                  onDeleteForMe={handleDeleteForMe}
                  onDeleteForEveryone={handleDeleteForEveryone}
                  onRetry={retryFailedMessage}
                  onResolveAttachment={resolveAttachmentUrl}
                />
              );
            })
          )}
        </div>

        <MessageComposer
          conversationId={conversation.id}
          replyTo={replyTo}
          replyPreviewText={replyPreviewText}
          editingMsg={editingMsg}
          uploadingMedia={uploadingMedia}
          recording={recording}
          recordSeconds={recordSeconds}
          onSendText={handleSendText}
          onSaveEdit={handleSaveEdit}
          onCancelContext={handleCancelContext}
          onPickAttachment={handlePickAttachment}
          onUploadFile={uploadEncryptedFile}
          onStartRecording={startVoiceRecording}
          onStopRecording={stopVoiceRecording}
        />
      </div>

      {showGroupDrawer && conversation.type === 'group' && (
        <GroupInfoDrawer
          groupId={conversation.id}
          currentUserId={currentUser.id}
          contacts={contacts}
          onClose={() => setShowGroupDrawer(false)}
          onUpdated={onConversationUpdated}
        />
      )}

      {forwardMsg && (
        <ForwardModal
          conversations={allConversations}
          onClose={() => setForwardMsg(null)}
          onForwardTo={async (targetConvId) => {
            await sendPayload({
              type: 'text',
              text: decryptedMap[forwardMsg.id] || forwardMsg.body || '',
              forwardedFromId: forwardMsg.id,
              targetConvId,
            });
            setForwardMsg(null);
          }}
        />
      )}

      {infoMsg && <MessageInfoModal message={infoMsg} onClose={() => setInfoMsg(null)} />}

      {showSafetyModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                Verify Safety Number
              </h3>
              <button
                onClick={() => setShowSafetyModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Compare this 60-digit X25519 fingerprint with your contact to verify end-to-end encryption keys on both devices.
            </p>
            {safetyNumber ? (
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-950 font-mono text-sm text-center tracking-wider leading-7">
                {safetyNumber}
              </div>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 p-3 rounded-lg">
                Peer device identity key is not published yet. Messages fall back to TLS transport security until both users register device keys.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
