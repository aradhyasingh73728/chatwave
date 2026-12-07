import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Ban,
  Edit3,
  Eraser,
  Image as ImageIcon,
  Info,
  Lock,
  MoreVertical,
  Phone,
  Pin,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Video,
  Volume2,
  VolumeX,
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
  WallpaperConfig,
} from '../../shared/types';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { ApiError, apiRequest } from '../lib/api';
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
import { toFriendlyErrorMessage } from '../lib/errorMessages';
import {
  audioExtensionForMime,
  compressImageFile,
  pickSupportedAudioMimeType,
  uploadFormDataWithProgress,
} from '../lib/mediaUpload';
import {
  ensureChatSocketConnected,
  getChatSocket,
  subscribeSocketReady,
} from '../lib/socket';
import { supabase } from '../lib/supabase';
import { resolveWallpaperVisuals } from '../lib/wallpapers';
import { Avatar } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { ContactModal } from './ContactModal';
import { ForwardModal, GroupInfoDrawer, MessageInfoModal } from './GroupModals';
import {
  MessageComposer,
  type MediaUploadProgressState,
  type StagedAttachmentItem,
  type VoicePreviewItem,
} from './MessageComposer';
import { MessageRow } from './MessageRow';
import { WallpaperStudio } from './WallpaperStudio';

const PARTICIPANT_CACHE_TTL_MS = 5 * 60_000;
const SOCKET_SEND_TIMEOUT_MS = 1200;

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
  onConversationDeleted,
  onViewPhoto,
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
  onConversationDeleted?: (conversationId: string) => void;
  onViewPhoto?: (payload: { src: string | null | undefined; name: string; subtitle?: string }) => void;
}) {
  const { defaultWallpaper, resolvedDark } = useTheme();
  const { showError, showSuccess } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [decryptedMediaUrls, setDecryptedMediaUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [infoMsg, setInfoMsg] = useState<ChatMessage | null>(null);
  const [activeMenuMsgId, setActiveMenuMsgId] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showGroupDrawer, setShowGroupDrawer] = useState(false);
  const [showContactDrawer, setShowContactDrawer] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [showWallpaperModal, setShowWallpaperModal] = useState(false);
  const [savingWallpaper, setSavingWallpaper] = useState(false);
  const [confirmChatAction, setConfirmChatAction] = useState<'clear' | 'delete' | null>(null);
  const [busyChatAction, setBusyChatAction] = useState(false);
  const [editContactModalOpen, setEditContactModalOpen] = useState(false);
  const [safetyNumber, setSafetyNumber] = useState<string | null>(null);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordLevelBars, setRecordLevelBars] = useState<number[]>([]);
  const [voicePreview, setVoicePreview] = useState<VoicePreviewItem | null>(null);
  const [stagedFile, setStagedFile] = useState<StagedAttachmentItem | null>(null);
  const [uploadState, setUploadState] = useState<MediaUploadProgressState | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordAudioCtxRef = useRef<AudioContext | null>(null);
  const recordMeterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordCancelledRef = useRef(false);
  const recordSecondsRef = useRef(0);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadLockRef = useRef(false);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollOnNextRenderRef = useRef<boolean>(true);
  const participantCacheRef = useRef<Record<string, { ids: string[]; expiresAt: number }>>({});
  const plainTextByClientIdRef = useRef<Record<string, string>>({});
  const messagesRef = useRef<ChatMessage[]>([]);
  const unreadCountRef = useRef<number>(conversation.unread_count);
  const decryptedMediaUrlsRef = useRef<Record<string, string>>(decryptedMediaUrls);
  const conversationRef = useRef(conversation);
  const replyToRef = useRef(replyTo);
  const onLocalMessageSentRef = useRef(onLocalMessageSent);
  const onLocalMessageConfirmedRef = useRef(onLocalMessageConfirmed);
  const onConversationUpdatedRef = useRef(onConversationUpdated);
  const pendingOfflineQueueRef = useRef<
    Map<
      string,
      {
        convId: string;
        optimisticMsg: ChatMessage;
        type: ChatMessage['type'];
        text?: string;
        attachmentIds: string[];
        forwardedFromId: string | null;
        replyToId: string | null;
      }
    >
  >(new Map());
  const flushingQueueRef = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    unreadCountRef.current = conversation.unread_count;
  }, [conversation.unread_count]);

  useEffect(() => {
    decryptedMediaUrlsRef.current = decryptedMediaUrls;
  }, [decryptedMediaUrls]);

  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);

  useEffect(() => {
    replyToRef.current = replyTo;
  }, [replyTo]);

  useEffect(() => {
    onLocalMessageSentRef.current = onLocalMessageSent;
  }, [onLocalMessageSent]);

  useEffect(() => {
    onLocalMessageConfirmedRef.current = onLocalMessageConfirmed;
  }, [onLocalMessageConfirmed]);

  useEffect(() => {
    onConversationUpdatedRef.current = onConversationUpdated;
  }, [onConversationUpdated]);

  const title =
    conversation.type === 'group'
      ? conversation.group?.name || conversation.title || 'Group'
      : conversation.peer?.display_name || 'User';

  const avatar =
    conversation.type === 'group' ? conversation.group?.avatar_url : conversation.peer?.avatar_url;

  const matchedContact = useMemo(() => {
    if (conversation.type !== 'direct' || !conversation.peer?.id) return null;
    return contacts.find((c) => c.contact_user_id === conversation.peer!.id) || null;
  }, [contacts, conversation.peer, conversation.type]);

  const effectiveWallpaper = conversation.wallpaper_config || defaultWallpaper;
  const wallpaperVisuals = useMemo(
    () => resolveWallpaperVisuals(effectiveWallpaper, resolvedDark),
    [effectiveWallpaper, resolvedDark]
  );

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
        const params = new URLSearchParams({ limit: '60' });
        if (q) params.set('q', q);
        const res = await apiRequest<{ messages: ChatMessage[]; hasMore?: boolean }>(
          `/api/messages/${conversation.id}?${params.toString()}`
        );
        if (!silent) {
          shouldScrollOnNextRenderRef.current = true;
          setHasMoreOlder(Boolean(res.hasMore));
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
        if (!silent) {
          const friendly = toFriendlyErrorMessage(err, 'Unable to load messages.');
          setError(friendly);
          showError(friendly);
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [conversation.id, currentUser.id, markVisibleMessagesRead, searchQuery, showError]
  );

  const loadOlderMessages = useCallback(async () => {
    if (loadingOlder || !hasMoreOlder || messagesRef.current.length === 0) return;
    const oldest = messagesRef.current.find((m) => !m.local_status) || messagesRef.current[0];
    if (!oldest?.created_at) return;

    const container = messageListRef.current;
    const prevScrollHeight = container?.scrollHeight || 0;
    const prevScrollTop = container?.scrollTop || 0;

    setLoadingOlder(true);
    try {
      const q = searchQuery.trim();
      const params = new URLSearchParams({ limit: '60', before: oldest.created_at });
      if (q) params.set('q', q);

      const res = await apiRequest<{ messages: ChatMessage[]; hasMore?: boolean }>(
        `/api/messages/${conversation.id}?${params.toString()}`
      );
      setHasMoreOlder(Boolean(res.hasMore));

      if (res.messages.length > 0) {
        const dec: Record<string, string> = {};
        await Promise.all(
          res.messages.map(async (m) => {
            dec[m.id] =
              (m.client_msg_id ? plainTextByClientIdRef.current[m.client_msg_id] : undefined) ??
              (await decryptIncomingMessageText(m, currentUser.id));
          })
        );
        setDecryptedMap((prev) => ({ ...prev, ...dec }));
        shouldScrollOnNextRenderRef.current = false;
        setMessages((prev) => mergeMessagesChronologically(prev, res.messages));
        requestAnimationFrame(() => {
          if (container) {
            const delta = container.scrollHeight - prevScrollHeight;
            container.scrollTop = prevScrollTop + delta;
          }
        });
      }
    } catch (err) {
      showError(err, 'Could not load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [conversation.id, currentUser.id, hasMoreOlder, loadingOlder, searchQuery, showError]);

  const getParticipantUserIds = useCallback(
    async (convId: string): Promise<string[]> => {
      const conv = conversationRef.current;
      if (convId === conv.id && conv.type === 'direct' && conv.peer) {
        return [currentUser.id, conv.peer.id];
      }

      const now = Date.now();
      const cached = participantCacheRef.current[convId];
      if (cached && cached.expiresAt > now) {
        return cached.ids;
      }

      if (convId === conv.id && conv.group?.members && conv.group.members.length > 0) {
        const ids = conv.group.members.map((m) => m.user_id);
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
    [currentUser.id]
  );

  useEffect(() => {
    setMessages([]);
    setHasMoreOlder(false);
    setReplyTo(null);
    setEditingMsg(null);
    setShowGroupDrawer(false);
    setShowContactDrawer(false);
    setShowHeaderMenu(false);
    setActiveMenuMsgId(null);
    setStagedFile((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setVoicePreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    shouldScrollOnNextRenderRef.current = true;
    loadMessages({ silent: false, queryOverride: '' });
    ensureChatSocketConnected();
    getChatSocket()?.emit('conversation:join', conversation.id);

    getParticipantUserIds(conversation.id)
      .then((ids) => prefetchConversationBundles(ids))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  const loadMessagesRef = useRef(loadMessages);
  const markVisibleReadRef = useRef(markVisibleMessagesRead);
  useEffect(() => {
    loadMessagesRef.current = loadMessages;
  }, [loadMessages]);
  useEffect(() => {
    markVisibleReadRef.current = markVisibleMessagesRead;
  }, [markVisibleMessagesRead]);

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

  const executeSendJobRef = useRef<(job: {
    convId: string;
    optimisticMsg: ChatMessage;
    type: ChatMessage['type'];
    text?: string;
    attachmentIds: string[];
    forwardedFromId: string | null;
    replyToId: string | null;
  }) => Promise<void>>(async () => undefined);

  const flushPendingOfflineQueue = useCallback(async () => {
    if (flushingQueueRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (pendingOfflineQueueRef.current.size === 0) return;

    flushingQueueRef.current = true;
    try {
      const jobs = Array.from(pendingOfflineQueueRef.current.values());
      for (const job of jobs) {
        pendingOfflineQueueRef.current.delete(job.optimisticMsg.client_msg_id);
        await executeSendJobRef.current(job);
      }
    } finally {
      flushingQueueRef.current = false;
    }
  }, []);

  useEffect(() => {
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

    let boundSocket: ReturnType<typeof getChatSocket> = null;
    const handleSocketConnect = () => {
      boundSocket?.emit('conversation:join', conversation.id);
      void flushPendingOfflineQueue();
    };

    const attachSocketListeners = (socket: NonNullable<ReturnType<typeof getChatSocket>>) => {
      if (boundSocket === socket) return;
      if (boundSocket) {
        boundSocket.off('connect', handleSocketConnect);
        boundSocket.off('message:new', mergeAndDecryptIncoming);
        boundSocket.off('message:status', handleReceipt);
        boundSocket.off('message:receipt', handleReceipt);
        boundSocket.off('conversation:read', handleConversationRead);
        boundSocket.off('message:mutated', handleMutated);
      }
      boundSocket = socket;
      socket.on('connect', handleSocketConnect);
      socket.on('message:new', mergeAndDecryptIncoming);
      socket.on('message:status', handleReceipt);
      socket.on('message:receipt', handleReceipt);
      socket.on('conversation:read', handleConversationRead);
      socket.on('message:mutated', handleMutated);

      if (socket.connected) {
        socket.emit('conversation:join', conversation.id);
      }
    };

    const unsubSocketReady = subscribeSocketReady((socket) => {
      attachSocketListeners(socket);
    });

    const handleNetworkOnline = () => {
      ensureChatSocketConnected();
      void flushPendingOfflineQueue();
    };

    window.addEventListener('online', handleNetworkOnline);
    window.addEventListener('chatwave:sync-missed', handleSyncMissed);
    const retryFlushTimer = setInterval(() => {
      if (pendingOfflineQueueRef.current.size > 0) {
        void flushPendingOfflineQueue();
      }
    }, 2500);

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
      unsubSocketReady();
      if (boundSocket) {
        boundSocket.off('connect', handleSocketConnect);
        boundSocket.off('message:new', mergeAndDecryptIncoming);
        boundSocket.off('message:status', handleReceipt);
        boundSocket.off('message:receipt', handleReceipt);
        boundSocket.off('conversation:read', handleConversationRead);
        boundSocket.off('message:mutated', handleMutated);
      }
      window.removeEventListener('online', handleNetworkOnline);
      window.removeEventListener('chatwave:sync-missed', handleSyncMissed);
      clearInterval(retryFlushTimer);
      if (realtimeChannel && supabase) {
        supabase.removeChannel(realtimeChannel);
      }
    };
  }, [conversation.id, currentUser.id, flushPendingOfflineQueue, isNearBottom]);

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
              let settled = false;
              const cleanup = () => {
                clearTimeout(timeout);
                socket.off('disconnect', onDisconnect);
              };
              const onDisconnect = () => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error('SOCKET_SEND_TIMEOUT'));
              };
              const timeout = setTimeout(() => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error('SOCKET_SEND_TIMEOUT'));
              }, SOCKET_SEND_TIMEOUT_MS);

              socket.once('disconnect', onDisconnect);
              socket.emit(
                'message:send',
                { conversationId: convId, ...payload },
                (res: { ok?: boolean; message?: ChatMessage; error?: string }) => {
                  if (settled) return;
                  settled = true;
                  cleanup();
                  resolve(res || {});
                }
              );
            }
          );

          if (ackRes.ok && ackRes.message) {
            return ackRes.message;
          }
          if (ackRes.error) {
            if (/expired|invalid|authentication|session/i.test(ackRes.error)) {
              throw new Error('SOCKET_SEND_TIMEOUT');
            }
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

  const executeSendJob = useCallback(
    async (job: {
      convId: string;
      optimisticMsg: ChatMessage;
      type: ChatMessage['type'];
      text?: string;
      attachmentIds: string[];
      forwardedFromId: string | null;
      replyToId: string | null;
    }) => {
      const { convId, optimisticMsg } = job;
      const clientMsgId = optimisticMsg.client_msg_id;
      const isCurrentConv = convId === conversationRef.current.id;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        pendingOfflineQueueRef.current.set(clientMsgId, job);
        return;
      }

      try {
        const participantIds = await getParticipantUserIds(convId);
        const enc = job.text
          ? await encryptOutgoingText(job.text, participantIds)
          : { payload: null, senderKeyId: null, encryptionStatus: 'transport_only' as const };

        const serverMsg = await persistViaSocketWithRestFallback(convId, {
          client_msg_id: clientMsgId,
          type: job.type,
          body: enc.encryptionStatus === 'e2ee_verified' ? null : job.text || null,
          ciphertext: enc.payload?.ciphertext || null,
          iv: enc.payload?.iv || null,
          sender_key_id: enc.senderKeyId,
          encrypted_keys: enc.payload?.encryptedKeys || {},
          encryption_status: enc.encryptionStatus,
          reply_to_id: job.replyToId,
          forwarded_from_id: job.forwardedFromId,
          attachment_ids: job.attachmentIds,
        });

        pendingOfflineQueueRef.current.delete(clientMsgId);

        if (isCurrentConv) {
          if (job.text) {
            setDecryptedMap((prev) =>
              prev[serverMsg.id] === job.text
                ? prev
                : { ...prev, [serverMsg.id]: job.text! }
            );
          }
          setMessages((prev) => mergeMessagesChronologically(prev, [serverMsg]));
          onLocalMessageConfirmedRef.current?.(serverMsg);
        } else {
          onConversationUpdatedRef.current();
        }
      } catch (err) {
        if (
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          (err instanceof ApiError && err.status === 0)
        ) {
          pendingOfflineQueueRef.current.set(clientMsgId, job);
          return;
        }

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
    [currentUser.id, getParticipantUserIds, persistViaSocketWithRestFallback]
  );

  useEffect(() => {
    executeSendJobRef.current = executeSendJob;
  }, [executeSendJob]);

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
      const replyTargetId =
        opts.replyToId !== undefined ? opts.replyToId : replyToRef.current?.id || null;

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
        onLocalMessageSentRef.current?.(optimisticMsg);
      }

      await executeSendJob({
        convId,
        optimisticMsg,
        type: opts.type,
        text: opts.text,
        attachmentIds: opts.attachmentIds || [],
        forwardedFromId: opts.forwardedFromId || null,
        replyToId: replyTargetId,
      });
    },
    [conversation.id, currentUser, executeSendJob]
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
      const activeReplyId = replyToRef.current?.id || null;
      if (activeReplyId) setReplyTo(null);
      void sendPayload({ type: 'text', text, replyToId: activeReplyId });
    },
    [sendPayload]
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
    async (
      file: File,
      forcedType?: ChatMessage['type'],
      durationMs?: number,
      captionText?: string
    ): Promise<boolean> => {
      if (uploadLockRef.current) return false;
      uploadLockRef.current = true;
      setUploadingMedia(true);
      setError(null);

      const controller = new AbortController();
      uploadAbortRef.current = controller;

      try {
        setUploadState({
          active: true,
          stage: 'preparing',
          percent: 5,
          fileName: file.name,
        });

        const preparedFile =
          forcedType !== 'audio' && file.type.startsWith('image/')
            ? await compressImageFile(file, { maxDimension: 1600, quality: 0.84 })
            : file;

        if (controller.signal.aborted) {
          throw new DOMException('Cancelled', 'AbortError');
        }

        const rawBytes = new Uint8Array(await preparedFile.arrayBuffer());
        const encrypted = await encryptAttachmentBytes(rawBytes);

        const blob = new Blob([encrypted.encryptedBytes as Uint8Array<ArrayBuffer>], {
          type: 'application/octet-stream',
        });
        const fd = new FormData();
        fd.append('file', blob, preparedFile.name);
        fd.append('bucket', forcedType === 'audio' ? 'voice-notes' : 'chat-media');
        fd.append('is_encrypted', 'true');
        fd.append('original_mime', preparedFile.type || 'application/octet-stream');
        fd.append('encrypted_file_key', encrypted.fileKeyB64);
        fd.append('file_iv', encrypted.ivB64);
        fd.append('sha256_hash', encrypted.sha256Hex);
        if (durationMs) fd.append('duration_ms', String(durationMs));

        setUploadState({
          active: true,
          stage: 'uploading',
          percent: 10,
          fileName: preparedFile.name,
        });

        const up = await uploadFormDataWithProgress<{ attachment: { id: string } }>(
          '/api/media/upload',
          fd,
          {
            signal: controller.signal,
            onProgress: (pct) => {
              setUploadState({
                active: true,
                stage: 'uploading',
                percent: pct,
                fileName: preparedFile.name,
              });
            },
          }
        );

        const msgType: ChatMessage['type'] =
          forcedType ||
          (preparedFile.type.startsWith('image/')
            ? 'image'
            : preparedFile.type.startsWith('video/')
              ? 'video'
              : preparedFile.type.startsWith('audio/')
                ? 'audio'
                : 'document');

        setUploadState({
          active: true,
          stage: 'sending',
          percent: 100,
          fileName: preparedFile.name,
        });

        await sendPayload({
          type: msgType,
          text: captionText?.trim() || preparedFile.name,
          attachmentIds: [up.attachment.id],
        });
        return true;
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          showError(err, 'Could not upload attachment. Tap Send to retry.');
        }
        return false;
      } finally {
        uploadAbortRef.current = null;
        uploadLockRef.current = false;
        setUploadingMedia(false);
        setUploadState(null);
      }
    },
    [sendPayload, showError]
  );

  const stageFileForSend = useCallback((file: File) => {
    const kind: StagedAttachmentItem['kind'] = file.type.startsWith('image/')
      ? 'image'
      : file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'document';
    const previewUrl = kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : null;
    setStagedFile((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return { file, previewUrl, kind };
    });
  }, []);

  const clearStagedFile = useCallback(() => {
    setStagedFile((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const sendStagedFile = useCallback(
    async (caption: string): Promise<boolean> => {
      if (!stagedFile) return false;
      const ok = await uploadEncryptedFile(stagedFile.file, stagedFile.kind, undefined, caption);
      if (ok) {
        clearStagedFile();
      }
      return ok;
    },
    [clearStagedFile, stagedFile, uploadEncryptedFile]
  );

  const cancelCurrentUpload = useCallback(() => {
    uploadAbortRef.current?.abort();
  }, []);

  const resolveAttachmentUrl = useCallback(
    async (att: Attachment) => {
      if (decryptedMediaUrlsRef.current[att.id]) return;
      try {
        const res = await apiRequest<{ signed_url: string }>(`/api/media/signed-url/${att.id}`);
        const response = await fetch(res.signed_url);
        if (!response.ok) {
          throw new Error('Could not download attachment.');
        }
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
      } catch (err) {
        showError(err, 'Unable to load attachment.');
      }
    },
    [showError]
  );

  const cleanupRecordingHandles = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recordMeterTimerRef.current) {
      clearInterval(recordMeterTimerRef.current);
      recordMeterTimerRef.current = null;
    }
    if (recordStreamRef.current) {
      recordStreamRef.current.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    }
    if (recordAudioCtxRef.current) {
      void recordAudioCtxRef.current.close().catch(() => undefined);
      recordAudioCtxRef.current = null;
    }
    setRecordLevelBars([]);
  }, []);

  useEffect(() => {
    return () => {
      cleanupRecordingHandles();
    };
  }, [cleanupRecordingHandles]);

  const startVoiceRecording = useCallback(async () => {
    if (recording || uploadingMedia) return;
    try {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        showError('Microphone recording is unavailable in this browser.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      recordCancelledRef.current = false;
      recordSecondsRef.current = 0;
      setRecordSeconds(0);
      setRecordLevelBars(Array(16).fill(0.2));

      const mimeType = pickSupportedAudioMimeType();
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordChunksRef.current = [];

      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      mr.onstop = () => {
        const finalMime = mr.mimeType || mimeType || 'audio/webm';
        const durationSec = Math.max(1, recordSecondsRef.current);
        const wasCancelled = recordCancelledRef.current;
        cleanupRecordingHandles();

        if (!wasCancelled && recordChunksRef.current.length > 0) {
          const blob = new Blob(recordChunksRef.current, { type: finalMime });
          if (blob.size > 0) {
            const ext = audioExtensionForMime(finalMime);
            const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: finalMime });
            const url = URL.createObjectURL(blob);
            setVoicePreview((prev) => {
              if (prev?.url) URL.revokeObjectURL(prev.url);
              return { file, url, durationSec };
            });
          }
        }
        setRecordSeconds(0);
      };

      // Live Web Audio amplitude visualization
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          recordAudioCtxRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const bins = new Uint8Array(analyser.frequencyBinCount);
          recordMeterTimerRef.current = setInterval(() => {
            analyser.getByteFrequencyData(bins);
            let sum = 0;
            for (let i = 0; i < bins.length; i += 1) sum += bins[i];
            const level = Math.min(1, Math.max(0.18, sum / Math.max(1, bins.length) / 140));
            setRecordLevelBars((prev) => [...prev.slice(-15), level]);
          }, 95);
        }
      } catch {
        // Fallback visual bars if Web Audio API is restricted
      }

      mr.start(250);
      mediaRecorderRef.current = mr;
      setRecording(true);
      recordTimerRef.current = setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
      }, 1000);
    } catch (err) {
      cleanupRecordingHandles();
      showError(err, 'Microphone permission is required to record voice notes.');
    }
  }, [cleanupRecordingHandles, recording, showError, uploadingMedia]);

  const stopVoiceRecording = useCallback(() => {
    recordCancelledRef.current = false;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    mediaRecorderRef.current?.stop();
    setRecording(false);
  }, []);

  const cancelVoiceRecording = useCallback(() => {
    recordCancelledRef.current = true;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    mediaRecorderRef.current?.stop();
    setRecording(false);
    setRecordSeconds(0);
  }, []);

  const discardVoicePreview = useCallback(() => {
    setVoicePreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, []);

  const sendVoicePreview = useCallback(async () => {
    if (!voicePreview) return;
    const ok = await uploadEncryptedFile(
      voicePreview.file,
      'audio',
      voicePreview.durationSec * 1000,
      'Voice note'
    );
    if (ok) {
      discardVoicePreview();
    }
  }, [discardVoicePreview, uploadEncryptedFile, voicePreview]);

  const handlePickAttachment = useCallback(async (): Promise<boolean> => {
    const nativeFile = await pickNativeCameraPhoto();
    if (nativeFile) {
      stageFileForSend(nativeFile);
      return true;
    }
    return false;
  }, [stageFileForSend]);

  const handleToggleMenu = useCallback((msgId: string) => {
    setActiveMenuMsgId((prev) => (prev === msgId ? null : msgId));
  }, []);

  const handleReact = useCallback(
    async (msgId: string, emoji: string) => {
      try {
        await apiRequest(`/api/messages/${msgId}/reaction`, {
          method: 'POST',
          body: JSON.stringify({ emoji }),
        });
        setActiveMenuMsgId(null);
        loadMessagesRef.current({ silent: true });
      } catch (err) {
        showError(err, 'Could not add reaction.');
      }
    },
    [showError]
  );

  const handleReply = useCallback((msg: ChatMessage) => {
    setReplyTo(msg);
    setActiveMenuMsgId(null);
  }, []);

  const handleForward = useCallback((msg: ChatMessage) => {
    setForwardMsg(msg);
    setActiveMenuMsgId(null);
  }, []);

  const handleCopy = useCallback(
    (text: string) => {
      void navigator.clipboard.writeText(text).then(() => showSuccess('Copied to clipboard'));
      setActiveMenuMsgId(null);
    },
    [showSuccess]
  );

  const handleStar = useCallback(
    async (msgId: string) => {
      try {
        await apiRequest(`/api/messages/${msgId}/star`, { method: 'POST' });
        setActiveMenuMsgId(null);
        loadMessagesRef.current({ silent: true });
      } catch (err) {
        showError(err, 'Could not update starred message.');
      }
    },
    [showError]
  );

  const handlePin = useCallback(
    async (msgId: string) => {
      try {
        await apiRequest(`/api/messages/${msgId}/pin`, { method: 'POST' });
        setActiveMenuMsgId(null);
        loadMessagesRef.current({ silent: true });
      } catch (err) {
        showError(err, 'Could not update pinned message.');
      }
    },
    [showError]
  );

  const handleReadInfo = useCallback((msg: ChatMessage) => {
    setInfoMsg(msg);
    setActiveMenuMsgId(null);
  }, []);

  const handleEditSelect = useCallback((msg: ChatMessage, text: string) => {
    setEditingMsg({ id: msg.id, text });
    setActiveMenuMsgId(null);
  }, []);

  const handleDeleteForMe = useCallback(
    async (msgId: string) => {
      try {
        await apiRequest(`/api/messages/${msgId}?scope=me`, { method: 'DELETE' });
        setActiveMenuMsgId(null);
        setMessages((prev) => prev.filter((m) => m.id !== msgId));
      } catch (err) {
        showError(err, 'Could not delete message.');
      }
    },
    [showError]
  );

  const handleDeleteForEveryone = useCallback(
    async (msgId: string) => {
      try {
        await apiRequest(`/api/messages/${msgId}?scope=everyone`, { method: 'DELETE' });
        setActiveMenuMsgId(null);
        loadMessagesRef.current({ silent: true });
      } catch (err) {
        showError(err, 'Could not delete message for everyone.');
      }
    },
    [showError]
  );

  const handleCancelContext = useCallback(() => {
    setReplyTo(null);
    setEditingMsg(null);
  }, []);

  const replyPreviewText = useMemo(() => {
    if (!replyTo) return '';
    return decryptedMap[replyTo.id] || replyTo.body || replyTo.type;
  }, [decryptedMap, replyTo]);

  const toggleConversationMeta = async (patch: {
    pinned?: boolean;
    archived?: boolean;
    muted_until?: string | null;
  }) => {
    setShowHeaderMenu(false);
    try {
      await apiRequest(`/api/conversations/${conversation.id}/meta`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onConversationUpdated();
    } catch (err) {
      showError(err, 'Could not update chat settings.');
    }
  };

  const handleApplyConversationWallpaper = async (cfg: WallpaperConfig) => {
    setSavingWallpaper(true);
    try {
      await apiRequest(`/api/conversations/${conversation.id}/wallpaper`, {
        method: 'PATCH',
        body: JSON.stringify({ wallpaper_config: cfg }),
      });
      onConversationUpdated();
      setShowWallpaperModal(false);
    } catch (err) {
      showError(err, 'Could not apply wallpaper.');
    } finally {
      setSavingWallpaper(false);
    }
  };

  const handleResetConversationWallpaper = async () => {
    setSavingWallpaper(true);
    try {
      await apiRequest(`/api/conversations/${conversation.id}/wallpaper`, {
        method: 'PATCH',
        body: JSON.stringify({ wallpaper_config: null }),
      });
      onConversationUpdated();
      setShowWallpaperModal(false);
    } catch (err) {
      showError(err, 'Could not reset wallpaper.');
    } finally {
      setSavingWallpaper(false);
    }
  };

  const handleExecuteChatAction = async () => {
    if (!confirmChatAction) return;
    setBusyChatAction(true);
    try {
      if (confirmChatAction === 'clear') {
        await apiRequest(`/api/conversations/${conversation.id}/clear`, { method: 'POST' });
        setMessages([]);
        onConversationUpdated();
      } else {
        await apiRequest(`/api/conversations/${conversation.id}/for-me`, { method: 'DELETE' });
        onConversationDeleted?.(conversation.id);
        onConversationUpdated();
      }
      setConfirmChatAction(null);
    } catch (err) {
      showError(err, 'Could not complete chat action.');
    } finally {
      setBusyChatAction(false);
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div className="relative flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        {/* Wallpaper Canvas + Readability Scrim */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none transition-all duration-200"
          style={wallpaperVisuals.layerStyle}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none transition-all duration-200"
          style={wallpaperVisuals.scrimStyle}
        />

        {/* Conversation Header */}
        <header className="relative z-20 h-16 px-3 sm:px-4 bg-[var(--cw-surface)] border-b border-[var(--cw-border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Back to chats"
              className="lg:hidden min-h-[42px] min-w-[42px] -ml-1 rounded-xl flex items-center justify-center text-[var(--cw-text)] hover:bg-[var(--cw-surface-hover)]"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <Avatar
              src={avatar}
              name={title}
              isOnline={conversation.type === 'direct' ? conversation.peer?.is_online : undefined}
              onClick={() =>
                onViewPhoto?.({
                  src: avatar,
                  name: title,
                  subtitle:
                    conversation.type === 'direct'
                      ? conversation.peer?.phone_number ||
                        (conversation.peer?.username ? `@${conversation.peer.username}` : undefined)
                      : 'Group photo',
                })
              }
            />

            <button
              type="button"
              onClick={() => {
                setShowHeaderMenu(false);
                if (conversation.type === 'group') {
                  setShowGroupDrawer((v) => !v);
                } else {
                  setShowContactDrawer((v) => !v);
                }
              }}
              className="min-w-0 text-left py-1"
            >
              <h2 className="font-display font-semibold text-sm sm:text-base truncate text-[var(--cw-text)]">
                {title}
              </h2>
              <p className="text-xs text-[var(--cw-text-muted)] truncate">
                {typingUserIds.length > 0
                  ? 'Typing...'
                  : conversation.type === 'group'
                    ? 'Tap for group info'
                    : conversation.peer?.is_online
                      ? 'Online'
                      : conversation.peer?.last_seen
                        ? `Last seen ${new Date(conversation.peer.last_seen).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`
                        : 'Tap for contact info'}
              </p>
            </button>
          </div>

          <div className="relative flex items-center gap-0.5 shrink-0">
            {conversation.type === 'direct' && (
              <>
                <button
                  type="button"
                  onClick={() => onStartCall('audio')}
                  title="Audio call"
                  aria-label="Audio call"
                  className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)] hover:text-[var(--cw-text)]"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartCall('video')}
                  title="Video call"
                  aria-label="Video call"
                  className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)] hover:text-[var(--cw-text)]"
                >
                  <Video className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowSearch((s) => !s)}
              title="Search messages"
              aria-label="Search messages"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)] hover:text-[var(--cw-text)]"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowHeaderMenu((v) => !v)}
              title="Conversation menu"
              aria-label="Conversation menu"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)] hover:text-[var(--cw-text)]"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showHeaderMenu && (
              <div className="absolute right-0 top-14 z-40 w-56 rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] shadow-xl p-1.5 text-xs text-[var(--cw-text)] space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    if (conversation.type === 'group') setShowGroupDrawer(true);
                    else setShowContactDrawer(true);
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2.5"
                >
                  <Info className="w-4 h-4 text-[var(--cw-accent)]" />
                  {conversation.type === 'group' ? 'Group Info' : 'Contact Info'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setShowWallpaperModal(true);
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2.5"
                >
                  <ImageIcon className="w-4 h-4 text-[var(--cw-accent)]" />
                  Chat Wallpaper
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    void openSafetyVerification();
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2.5"
                >
                  <Lock className="w-4 h-4 text-[var(--cw-accent)]" />
                  Encryption Info
                </button>
                <button
                  type="button"
                  onClick={() => void toggleConversationMeta({ pinned: !conversation.pinned })}
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2.5"
                >
                  <Pin className="w-4 h-4" />
                  {conversation.pinned ? 'Unpin Chat' : 'Pin Chat'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void toggleConversationMeta({
                      muted_until: conversation.muted_until
                        ? null
                        : new Date(Date.now() + 365 * 24 * 60 * 60_000).toISOString(),
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2.5"
                >
                  {conversation.muted_until ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                  {conversation.muted_until ? 'Unmute Chat' : 'Mute Chat'}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleConversationMeta({ archived: !conversation.archived })}
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2.5"
                >
                  <Archive className="w-4 h-4" />
                  {conversation.archived ? 'Unarchive Chat' : 'Archive Chat'}
                </button>
                <div className="my-1 border-t border-[var(--cw-border)]" />
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setConfirmChatAction('clear');
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2.5"
                >
                  <Eraser className="w-4 h-4" />
                  Clear Chat History
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setConfirmChatAction('delete');
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-red-500/10 text-red-500 flex items-center gap-2.5"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete Chat for Me
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Search Bar */}
        {showSearch && (
          <div className="relative z-10 px-4 py-2.5 bg-[var(--cw-surface)] border-b border-[var(--cw-border)] flex items-center gap-2 shrink-0">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search in conversation..."
              className="flex-1 h-9 px-3 rounded-lg bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-sm text-[var(--cw-text)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => loadMessages()}
              className="h-9 px-3 rounded-lg bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-medium"
            >
              Search
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setShowSearch(false);
                loadMessages({ queryOverride: '' });
              }}
              className="p-2 text-[var(--cw-text-muted)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Pinned Message Banner */}
        {pinnedMessages.length > 0 && (
          <div
            style={{ backgroundColor: 'var(--cw-accent-soft)', color: 'var(--cw-accent-text)' }}
            className="relative z-10 px-4 py-2 border-b border-[var(--cw-border)] flex items-center justify-between text-xs shrink-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Pin className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate font-medium">
                Pinned: {decryptedMap[pinnedMessages[pinnedMessages.length - 1].id] || 'Message'}
              </span>
            </div>
          </div>
        )}

        {error && (
          <div className="relative z-10 mx-4 mt-2 p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500 shrink-0">
            {error}
          </div>
        )}

        {/* Message List */}
        <div
          ref={messageListRef}
          className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-4 py-4 space-y-2.5"
        >
          {hasMoreOlder && !loading && (
            <div className="flex justify-center pb-2">
              <button
                type="button"
                disabled={loadingOlder}
                onClick={() => void loadOlderMessages()}
                className="px-4 py-1.5 rounded-full bg-[var(--cw-surface)]/95 border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] hover:bg-[var(--cw-surface-hover)] shadow-xs disabled:opacity-50"
              >
                {loadingOlder ? 'Loading older messages...' : 'Load older messages'}
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--cw-text-muted)]">
              Loading messages...
            </div>
          ) : messages.length === 0 ? (
            <div className="max-w-sm mx-auto my-12 p-5 rounded-2xl bg-[var(--cw-surface)]/95 border border-[var(--cw-border)] text-center space-y-2 shadow-xs">
              <ShieldCheck className="w-6 h-6 mx-auto text-[var(--cw-accent)]" />
              <p className="text-sm font-semibold text-[var(--cw-text)]">
                End-to-End Encrypted Space
              </p>
              <p className="text-xs text-[var(--cw-text-muted)]">
                Messages and attachments are encrypted between your verified devices.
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
                  onPreviewImage={(src, fileName) => onViewPhoto?.({ src, name: fileName })}
                />
              );
            })
          )}
        </div>

        <div className="relative z-20 shrink-0">
          <MessageComposer
            conversationId={conversation.id}
            replyTo={replyTo}
            replyPreviewText={replyPreviewText}
            editingMsg={editingMsg}
            uploadingMedia={uploadingMedia}
            uploadState={uploadState}
            stagedFile={stagedFile}
            voicePreview={voicePreview}
            recording={recording}
            recordSeconds={recordSeconds}
            recordLevelBars={recordLevelBars}
            onSendText={handleSendText}
            onSaveEdit={handleSaveEdit}
            onCancelContext={handleCancelContext}
            onPickAttachment={handlePickAttachment}
            onUploadFile={stageFileForSend}
            onClearStagedFile={clearStagedFile}
            onSendStagedFile={sendStagedFile}
            onCancelUpload={cancelCurrentUpload}
            onStartRecording={startVoiceRecording}
            onStopRecording={stopVoiceRecording}
            onCancelRecording={cancelVoiceRecording}
            onDiscardVoicePreview={discardVoicePreview}
            onSendVoicePreview={sendVoicePreview}
          />
        </div>
      </div>

      {/* Contact Info Drawer for Direct Chats */}
      {showContactDrawer && conversation.type === 'direct' && conversation.peer && (
        <div className="fixed inset-0 z-40 sm:static sm:z-auto w-full sm:w-88 border-l border-[var(--cw-border)] bg-[var(--cw-surface)] flex flex-col h-full overflow-y-auto pt-safe pb-safe">
          <div className="p-4 border-b border-[var(--cw-border)] flex items-center justify-between">
            <h3 className="font-display font-bold text-[var(--cw-text)]">Contact Info</h3>
            <button
              type="button"
              onClick={() => setShowContactDrawer(false)}
              className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 space-y-5">
            <div className="flex flex-col items-center text-center gap-2.5">
              <Avatar
                src={conversation.peer.avatar_url}
                name={title}
                size="xl"
                onClick={() =>
                  onViewPhoto?.({
                    src: conversation.peer?.avatar_url,
                    name: title,
                    subtitle: conversation.peer?.phone_number || undefined,
                  })
                }
              />
              <div>
                <h4 className="font-display text-lg font-bold text-[var(--cw-text)]">{title}</h4>
                {conversation.peer.original_display_name &&
                  conversation.peer.original_display_name !== title && (
                    <p className="text-xs text-[var(--cw-text-muted)]">
                      Profile name: {conversation.peer.original_display_name}
                    </p>
                  )}
                {(conversation.peer.phone_number || matchedContact?.saved_phone) && (
                  <p className="text-xs font-mono text-[var(--cw-text-muted)] mt-0.5">
                    {conversation.peer.phone_number || matchedContact?.saved_phone}
                  </p>
                )}
              </div>
              {conversation.peer.bio && (
                <p className="text-xs text-[var(--cw-text-muted)] px-3 py-2 rounded-xl bg-[var(--cw-surface-2)] w-full">
                  {conversation.peer.bio}
                </p>
              )}
              {matchedContact?.notes && (
                <p className="text-xs text-[var(--cw-text-muted)] italic">
                  Note: {matchedContact.notes}
                </p>
              )}
            </div>

            <div className="space-y-2">
              {matchedContact ? (
                <button
                  type="button"
                  onClick={() => setEditContactModalOpen(true)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--cw-surface-2)] hover:bg-[var(--cw-surface-hover)] border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] flex items-center gap-2.5"
                >
                  <Edit3 className="w-4 h-4 text-[var(--cw-accent)]" />
                  Rename or Edit Contact
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditContactModalOpen(true)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-semibold flex items-center gap-2.5 justify-center"
                >
                  <UserPlus className="w-4 h-4" />
                  Save to My Contacts with Custom Name
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowWallpaperModal(true)}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--cw-surface-2)] hover:bg-[var(--cw-surface-hover)] border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] flex items-center gap-2.5"
              >
                <ImageIcon className="w-4 h-4 text-[var(--cw-accent)]" />
                Chat Wallpaper
              </button>

              <button
                type="button"
                onClick={() => void openSafetyVerification()}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--cw-surface-2)] hover:bg-[var(--cw-surface-hover)] border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] flex items-center gap-2.5"
              >
                <ShieldCheck className="w-4 h-4 text-[var(--cw-accent)]" />
                Verify Encryption Keys
              </button>
            </div>

            <div className="pt-2 border-t border-[var(--cw-border)] space-y-2">
              <button
                type="button"
                onClick={() => setConfirmChatAction('clear')}
                className="w-full min-h-[40px] px-3.5 rounded-xl border border-[var(--cw-border)] hover:bg-[var(--cw-surface-hover)] text-xs font-medium text-[var(--cw-text)] flex items-center gap-2.5"
              >
                <Eraser className="w-4 h-4" />
                Clear Chat History
              </button>
              <button
                type="button"
                onClick={() => setConfirmChatAction('delete')}
                className="w-full min-h-[40px] px-3.5 rounded-xl hover:bg-red-500/10 text-xs font-medium text-red-500 flex items-center gap-2.5"
              >
                <Trash2 className="w-4 h-4" />
                Delete Chat for Me
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiRequest('/api/contacts/block', {
                      method: 'POST',
                      body: JSON.stringify({ blocked_id: conversation.peer!.id }),
                    });
                    showSuccess(`${title} blocked.`);
                    onConversationUpdated();
                  } catch (err) {
                    showError(err, 'Could not block user.');
                  }
                }}
                className="w-full min-h-[40px] px-3.5 rounded-xl hover:bg-red-500/10 text-xs font-medium text-red-500 flex items-center gap-2.5"
              >
                <Ban className="w-4 h-4" />
                Block User
              </button>
            </div>
          </div>
        </div>
      )}

      {showGroupDrawer && conversation.type === 'group' && (
        <GroupInfoDrawer
          groupId={conversation.id}
          currentUserId={currentUser.id}
          contacts={contacts}
          onClose={() => setShowGroupDrawer(false)}
          onUpdated={onConversationUpdated}
          onViewPhoto={onViewPhoto}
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
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold flex items-center gap-2 text-[var(--cw-text)]">
                <ShieldCheck className="w-5 h-5 text-[var(--cw-accent)]" />
                Verify Safety Number
              </h3>
              <button
                type="button"
                onClick={() => setShowSafetyModal(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--cw-text-muted)] leading-relaxed">
              Compare this 60-digit fingerprint with your contact to confirm end-to-end encryption keys on both devices.
            </p>
            {safetyNumber ? (
              <div className="p-4 rounded-xl bg-[var(--cw-surface-2)] font-mono text-sm text-center tracking-wider leading-7 text-[var(--cw-text)]">
                {safetyNumber}
              </div>
            ) : (
              <p className="text-xs text-amber-600 dark:text-amber-300 bg-amber-500/10 p-3 rounded-lg">
                Peer device identity key is not published yet. Messages use encrypted transport until both devices publish keys.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Per-Chat Wallpaper Studio Modal */}
      {showWallpaperModal && (
        <div className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--cw-text-muted)]">
                Customizing wallpaper for {title}
              </span>
              <button
                type="button"
                onClick={() => setShowWallpaperModal(false)}
                className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <WallpaperStudio
              initialConfig={effectiveWallpaper}
              title={`Wallpaper for ${title}`}
              subtitle="Overrides your global wallpaper for this conversation only."
              saving={savingWallpaper}
              compact
              onApply={handleApplyConversationWallpaper}
              onReset={handleResetConversationWallpaper}
            />
          </div>
        </div>
      )}

      <ContactModal
        open={editContactModalOpen}
        editingContact={matchedContact}
        prefillPeer={!matchedContact ? conversation.peer : null}
        onClose={() => setEditContactModalOpen(false)}
        onSaved={async () => {
          await onConversationUpdated();
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmChatAction)}
        title={confirmChatAction === 'clear' ? 'Clear chat history?' : 'Delete chat for you?'}
        description={
          confirmChatAction === 'clear'
            ? 'All messages in this chat will be cleared from your view only. Your contact stays saved and keeps their copy.'
            : 'This chat will be cleared and removed from your chat list. Your contact keeps their messages and can message you again anytime.'
        }
        confirmLabel={confirmChatAction === 'clear' ? 'Clear Chat' : 'Delete for Me'}
        destructive
        busy={busyChatAction}
        onCancel={() => setConfirmChatAction(null)}
        onConfirm={handleExecuteChatAction}
      />
    </div>
  );
}
