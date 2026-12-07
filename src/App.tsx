import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CircleDot,
  MessageSquare,
  Moon,
  Phone,
  RefreshCw,
  Settings,
  Star,
  Sun,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  BrowserRouter,
  Navigate,
  NavLink,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { applyReceiptUpdateToMessages } from '../shared/messaging';
import type { ChatMessage, ContactItem, ConversationSummary, Profile, ReceiptStatus } from '../shared/types';
import { AuthScreen } from './components/AuthScreen';
import { Avatar, ChatWaveLogo } from './components/BrandLogo';
import { CallOverlay, type ActiveCallState } from './components/CallOverlay';
import { ChatListPane } from './components/ChatListPane';
import { ConversationPane } from './components/ConversationPane';
import { CreateGroupModal } from './components/GroupModals';
import { ProfilePhotoViewer } from './components/ProfilePhotoViewer';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SetupScreen } from './components/SetupScreen';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { apiRequest } from './lib/api';
import {
  initCapacitorLifecycle,
  initRootNativeAuthDeepLinks,
  isNativeAndroid,
} from './lib/capacitor';
import { prefetchConversationBundles } from './lib/e2ee';
import { toFriendlyErrorMessage } from './lib/errorMessages';
import {
  clearDeliveredNotificationsForConversation,
  initNativePushStartupListeners,
  setActivePushConversationId,
  setPushNotificationNavigationHandler,
  syncNativePushRegistration,
} from './lib/nativePush';
import { applyPwaUpdate, subscribePwaUpdateState } from './lib/pwa';
import { connectChatSocket, ensureChatSocketConnected, getChatSocket } from './lib/socket';
import { supabase } from './lib/supabase';
import {
  isWebPushSupported,
  subscribeBrowserWebPush,
  syncActiveConversationToServiceWorker,
  syncBrowserWebPushSilent,
} from './lib/webPush';

const StatusScreen = React.lazy(() =>
  import('./components/StatusScreen').then((m) => ({ default: m.StatusScreen }))
);
const CallsScreen = React.lazy(() =>
  import('./components/CallsScreen').then((m) => ({ default: m.CallsScreen }))
);
const ContactsScreen = React.lazy(() =>
  import('./components/ContactsScreen').then((m) => ({ default: m.ContactsScreen }))
);
const SettingsScreen = React.lazy(() =>
  import('./components/SettingsScreen').then((m) => ({ default: m.SettingsScreen }))
);

const EMPTY_TYPING_USERS: string[] = [];

interface PhotoViewerPayload {
  src: string | null | undefined;
  name: string;
  subtitle?: string;
  canEdit?: boolean;
  onUploadNew?: (file: File) => void;
  onRemovePhoto?: () => void;
}

function JoinInviteHandler({ onJoined }: { onJoined: (convId: string) => void }) {
  const { inviteCode } = useParams<{ inviteCode: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!inviteCode) return;
    apiRequest<{ conversation_id: string }>(`/api/groups/join/${inviteCode}`, {
      method: 'POST',
    })
      .then((res) => {
        onJoined(res.conversation_id);
        navigate('/', { replace: true });
      })
      .catch((err) => {
        setError(toFriendlyErrorMessage(err, 'Unable to join group.'));
      });
  }, [inviteCode, navigate, onJoined]);

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-[var(--cw-bg)] text-[var(--cw-text)] pt-safe pb-safe">
      <div className="max-w-sm w-full p-6 rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] text-center space-y-3">
        <ChatWaveLogo size={40} />
        <h2 className="font-display font-bold text-lg">
          {error ? 'Invite Link Issue' : 'Joining Group...'}
        </h2>
        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>
    </div>
  );
}

function ChatWaveWorkspace() {
  const { profile, settings, configStatus, profileError, refreshProfile, signOut } = useAuth();
  const { resolvedDark, toggleDark, syncFromServerSettings } = useTheme();
  const { showError, showSuccess } = useToast();
  const navigate = useNavigate();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [typingByConv, setTypingByConv] = useState<Record<string, string[]>>({});
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showStarred, setShowStarred] = useState(false);
  const [starredMsgs, setStarredMsgs] = useState<ChatMessage[]>([]);
  const [isOnlineNetwork, setIsOnlineNetwork] = useState(navigator.onLine);
  const [photoViewer, setPhotoViewer] = useState<PhotoViewerPayload | null>(null);
  const [pwaNeedRefresh, setPwaNeedRefresh] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    isWebPushSupported() ? Notification.permission : 'unsupported'
  );
  const [enablingPush, setEnablingPush] = useState(false);
  const [dismissedNotifPrompt, setDismissedNotifPrompt] = useState(false);

  const selectedConvIdRef = useRef<string | null>(selectedConvId);
  const activeCallRef = useRef<ActiveCallState | null>(activeCall);
  const profileRef = useRef<Profile | null>(profile);
  const syncedSettingsForUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (profile && settings && syncedSettingsForUserRef.current !== profile.id) {
      syncedSettingsForUserRef.current = profile.id;
      syncFromServerSettings(settings);
    }
    if (!profile) {
      syncedSettingsForUserRef.current = null;
    }
  }, [profile, settings, syncFromServerSettings]);

  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
    setActivePushConversationId(selectedConvId);
    syncActiveConversationToServiceWorker(selectedConvId);
    if (selectedConvId) {
      void clearDeliveredNotificationsForConversation(selectedConvId);
    }
  }, [selectedConvId]);

  useEffect(() => {
    activeCallRef.current = activeCall;
    if (!activeCall) {
      setCallMinimized(false);
    }
  }, [activeCall]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const sortConversations = useCallback((list: ConversationSummary[]) => {
    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime();
    });
  }, []);

  const applyConversationMessage = useCallback(
    (incoming: ChatMessage, opts?: { isLocalOptimistic?: boolean }) => {
      if (!profile) return;
      let missingConv = false;

      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.id === incoming.conversation_id);
        if (idx === -1) {
          missingConv = true;
          return prev;
        }
        const target = prev[idx];
        const alreadyCounted =
          target.last_message?.id === incoming.id ||
          (Boolean(incoming.client_msg_id) &&
            target.last_message?.client_msg_id === incoming.client_msg_id);

        const shouldIncrementUnread =
          !opts?.isLocalOptimistic &&
          !alreadyCounted &&
          incoming.sender_id !== profile.id &&
          selectedConvIdRef.current !== incoming.conversation_id;

        const nextConv: ConversationSummary = {
          ...target,
          last_message: incoming,
          last_message_at: incoming.created_at || target.last_message_at,
          unread_count: shouldIncrementUnread ? target.unread_count + 1 : target.unread_count,
        };

        const nextList = [...prev];
        nextList[idx] = nextConv;
        return sortConversations(nextList);
      });

      if (missingConv && !opts?.isLocalOptimistic) {
        apiRequest<{ conversations: ConversationSummary[] }>('/api/conversations')
          .then((res) => setConversations(res.conversations))
          .catch(() => undefined);
      }
    },
    [profile, sortConversations]
  );

  const applyReceiptToConversations = useCallback(
    (payload: {
      conversationId: string;
      messageId: string;
      userId: string;
      status: ReceiptStatus;
      timestamp?: string;
    }) => {
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== payload.conversationId || !c.last_message) return c;
          if (c.last_message.id !== payload.messageId) return c;
          const [updatedLast] = applyReceiptUpdateToMessages([c.last_message], {
            messageId: payload.messageId,
            userId: payload.userId,
            status: payload.status,
            deliveredAt: payload.status === 'delivered' ? payload.timestamp || null : null,
            readAt: payload.status === 'read' ? payload.timestamp || null : null,
          });
          return { ...c, last_message: updatedLast };
        })
      );
    },
    []
  );

  const clearConversationUnread = useCallback((conversationId: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, unread_count: 0 } : c))
    );
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [convRes, contactRes] = await Promise.all([
        apiRequest<{ conversations: ConversationSummary[] }>('/api/conversations'),
        apiRequest<{ contacts: ContactItem[] }>('/api/contacts'),
      ]);
      setConversations(convRes.conversations);
      setContacts(contactRes.contacts);

      const selfId = profileRef.current?.id;
      if (selfId) {
        for (const conv of convRes.conversations.slice(0, 25)) {
          if (conv.type === 'direct' && conv.peer?.id) {
            prefetchConversationBundles([selfId, conv.peer.id]);
          }
        }
      }
    } catch (err) {
      showError(err, 'Unable to refresh chats right now.');
    } finally {
      setLoadingConvs(false);
    }
  }, [showError]);

  useEffect(() => {
    if (!profile) return;
    void loadWorkspaceData();
  }, [profile, loadWorkspaceData]);

  const loadWorkspaceDataRef = useRef(loadWorkspaceData);
  useEffect(() => {
    loadWorkspaceDataRef.current = loadWorkspaceData;
  }, [loadWorkspaceData]);

  useEffect(() => {
    setPushNotificationNavigationHandler((convId) => {
      setSelectedConvId(convId);
      navigate('/');
    });

    const searchParams = new URLSearchParams(window.location.search);
    const notifConvId = searchParams.get('conversationId');
    if (notifConvId) {
      setSelectedConvId(notifConvId);
      searchParams.delete('conversationId');
      const nextSearch = searchParams.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
      );
    }

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; conversationId?: string } | undefined;
      if (data?.type === 'CHATWAVE_NOTIFICATION_CLICK' && data.conversationId) {
        setSelectedConvId(data.conversationId);
        navigate('/');
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    const unsubscribePwaUpdate = subscribePwaUpdateState((snap) => {
      setPwaNeedRefresh(snap.needRefresh);
    });

    const handleOpenConv = (ev: Event) => {
      const convId = (ev as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (convId) {
        setSelectedConvId(convId);
        navigate('/');
      }
    };
    window.addEventListener('chatwave:open-conversation', handleOpenConv);

    let cleanupFn: (() => void) | undefined;
    initCapacitorLifecycle({
      onBackButton: () => {
        if (photoViewer) {
          setPhotoViewer(null);
          return true;
        }
        if (activeCallRef.current) {
          setCallMinimized(true);
          return true;
        }
        if (selectedConvIdRef.current) {
          setSelectedConvId(null);
          return true;
        }
        return false;
      },
      onNetworkChange: (connected) => {
        setIsOnlineNetwork(connected);
        if (connected && profileRef.current) {
          ensureChatSocketConnected();
          void loadWorkspaceDataRef.current();
        }
      },
      onAppStateChange: (isActive) => {
        if (isActive && profileRef.current) {
          ensureChatSocketConnected();
          void syncNativePushRegistration();
        }
        getChatSocket()?.emit('presence:visibility', isActive);
      },
      onDeepLink: (path) => {
        navigate(path);
      },
    }).then((fn) => {
      cleanupFn = fn;
    });
    return () => {
      setPushNotificationNavigationHandler(null);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      unsubscribePwaUpdate();
      window.removeEventListener('chatwave:open-conversation', handleOpenConv);
      cleanupFn?.();
    };
  }, [navigate, photoViewer]);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    let attachedSocket: Awaited<ReturnType<typeof connectChatSocket>> = null;

    const handleVisibilitySync = () => {
      const visible = document.visibilityState === 'visible';
      attachedSocket?.emit('presence:visibility', visible);
      syncActiveConversationToServiceWorker(visible ? selectedConvIdRef.current : null);
      if (visible && profileRef.current && !isNativeAndroid()) {
        if (isWebPushSupported()) {
          setNotifPermission(Notification.permission);
          void syncBrowserWebPushSilent();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilitySync);

    const onConnect = () => {
      if (!attachedSocket) return;
      attachedSocket.emit('presence:visibility', document.visibilityState === 'visible');
      syncActiveConversationToServiceWorker(selectedConvIdRef.current);
      if (!isNativeAndroid()) {
        void syncBrowserWebPushSilent();
      }
      const lastSync = localStorage.getItem(`cw_last_sync:${profile.id}`) || undefined;
      attachedSocket.emit(
        'sync:missed',
        { since: lastSync },
        (res?: { ok?: boolean; messages?: ChatMessage[] }) => {
          localStorage.setItem(`cw_last_sync:${profile.id}`, new Date().toISOString());
          const missed = res?.messages || [];
          if (missed.length > 0) {
            const byConv = new Map<string, string[]>();
            for (const m of missed) {
              applyConversationMessage(m);
              if (m.sender_id !== profile.id) {
                const myReceipt = (m.receipts || []).find((r) => r.user_id === profile.id);
                if (!myReceipt || myReceipt.status === 'sent') {
                  const arr = byConv.get(m.conversation_id) || [];
                  arr.push(m.id);
                  byConv.set(m.conversation_id, arr);
                }
              }
            }
            for (const [conversationId, messageIds] of byConv.entries()) {
              attachedSocket?.emit('message:delivered', { conversationId, messageIds });
            }
            window.dispatchEvent(new CustomEvent('chatwave:sync-missed', { detail: missed }));
          }
          void loadWorkspaceData();
        }
      );
    };

    const onPresenceUpdate = ({
      userId,
      isOnline,
      lastSeen,
    }: {
      userId: string;
      isOnline: boolean;
      lastSeen: string;
    }) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.peer?.id === userId
            ? { ...c, peer: { ...c.peer, is_online: isOnline, last_seen: lastSeen } }
            : c
        )
      );
      setContacts((prev) =>
        prev.map((ct) =>
          ct.contact_user_id === userId && ct.profile
            ? { ...ct, profile: { ...ct.profile, is_online: isOnline, last_seen: lastSeen } }
            : ct
        )
      );
    };

    const onTypingUpdate = ({
      conversationId,
      userId,
      isTyping,
    }: {
      conversationId: string;
      userId: string;
      isTyping: boolean;
    }) => {
      if (userId === profile.id) return;
      setTypingByConv((prev) => {
        const current = new Set(prev[conversationId] || []);
        if (isTyping) current.add(userId);
        else current.delete(userId);
        return { ...prev, [conversationId]: Array.from(current) };
      });
    };

    const onMessageNew = (incoming: ChatMessage) => {
      if (!incoming?.id) return;
      localStorage.setItem(`cw_last_sync:${profile.id}`, new Date().toISOString());

      if (incoming.sender_id !== profile.id && attachedSocket) {
        attachedSocket.emit('message:delivered', {
          conversationId: incoming.conversation_id,
          messageId: incoming.id,
        });
      }

      applyConversationMessage(incoming);
    };

    const onMessageStatus = (payload: {
      conversationId: string;
      messageId: string;
      userId: string;
      status: ReceiptStatus;
      timestamp?: string;
    }) => {
      applyReceiptToConversations(payload);
    };

    const onConversationRead = (payload: {
      conversationId: string;
      userId: string;
      messageIds?: string[];
      timestamp?: string;
    }) => {
      if (payload.userId === profile.id) {
        clearConversationUnread(payload.conversationId);
      }
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== payload.conversationId || !c.last_message) return c;
          if (
            payload.messageIds &&
            payload.messageIds.length > 0 &&
            !payload.messageIds.includes(c.last_message.id)
          ) {
            return c;
          }
          const [updatedLast] = applyReceiptUpdateToMessages([c.last_message], {
            messageId: c.last_message.id,
            userId: payload.userId,
            status: 'read',
            readAt: payload.timestamp || null,
          });
          return { ...c, last_message: updatedLast };
        })
      );
    };

    const onCallIncoming = (payload: {
      callId: string;
      callerId: string;
      callerName: string;
      conversationId: string | null;
      callType: 'audio' | 'video' | 'group_audio' | 'group_video';
      sdp: RTCSessionDescriptionInit;
    }) => {
      attachedSocket?.emit('call:ringing-ack', { callId: payload.callId });
      setCallMinimized(false);
      setActiveCall({
        callId: payload.callId,
        direction: 'incoming',
        callType: payload.callType,
        peerId: payload.callerId,
        peerName: payload.callerName,
        conversationId: payload.conversationId,
        remoteOffer: payload.sdp,
        status: 'ringing',
      });
    };

    connectChatSocket().then((socket) => {
      if (!socket || !active) return;
      attachedSocket = socket;

      socket.on('connect', onConnect);
      socket.on('presence:update', onPresenceUpdate);
      socket.on('typing:update', onTypingUpdate);
      socket.on('message:new', onMessageNew);
      socket.on('message:status', onMessageStatus);
      socket.on('message:receipt', onMessageStatus);
      socket.on('conversation:read', onConversationRead);
      socket.on('call:incoming', onCallIncoming);

      if (socket.connected) {
        onConnect();
      }
    });

    const notifChannel = supabase
      ? supabase
          .channel(`notifications:${profile.id}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'notifications',
              filter: `user_id=eq.${profile.id}`,
            },
            () => {
              // Background tray alerts are delivered via Service Worker Web Push / FCM
            }
          )
          .subscribe()
      : null;

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilitySync);
      if (attachedSocket) {
        attachedSocket.off('connect', onConnect);
        attachedSocket.off('presence:update', onPresenceUpdate);
        attachedSocket.off('typing:update', onTypingUpdate);
        attachedSocket.off('message:new', onMessageNew);
        attachedSocket.off('message:status', onMessageStatus);
        attachedSocket.off('message:receipt', onMessageStatus);
        attachedSocket.off('conversation:read', onConversationRead);
        attachedSocket.off('call:incoming', onCallIncoming);
      }
      if (notifChannel && supabase) {
        supabase.removeChannel(notifChannel);
      }
    };
  }, [
    profile,
    loadWorkspaceData,
    applyConversationMessage,
    applyReceiptToConversations,
    clearConversationUnread,
  ]);

  const handleBackMobile = useCallback(() => {
    setSelectedConvId(null);
  }, []);

  const handleLocalMessageSent = useCallback(
    (msg: ChatMessage) => {
      applyConversationMessage(msg, { isLocalOptimistic: true });
    },
    [applyConversationMessage]
  );

  const handleLocalMessageConfirmed = useCallback(
    (msg: ChatMessage) => {
      applyConversationMessage(msg, { isLocalOptimistic: true });
    },
    [applyConversationMessage]
  );

  const handleConversationDeleted = useCallback((convId: string) => {
    setSelectedConvId((prev) => (prev === convId ? null : prev));
    setConversations((prev) => prev.filter((c) => c.id !== convId));
  }, []);

  const initiateCall = useCallback(
    async (peer: Profile, callType: 'audio' | 'video', conversationId?: string) => {
      try {
        const res = await apiRequest<{ call: { id: string } }>('/api/calls', {
          method: 'POST',
          body: JSON.stringify({
            conversation_id: conversationId || null,
            callee_id: peer.id,
            call_type: callType,
          }),
        });
        setCallMinimized(false);
        setActiveCall({
          callId: res.call.id,
          direction: 'outgoing',
          callType,
          peerId: peer.id,
          peerName: peer.display_name,
          peerAvatar: peer.avatar_url,
          conversationId: conversationId || null,
          status: 'ringing',
        });
      } catch (err) {
        showError(err, 'Could not start call.');
      }
    },
    [showError]
  );

  const selectedConv = conversations.find((c) => c.id === selectedConvId) || null;
  const selectedConvRef = useRef<ConversationSummary | null>(selectedConv);
  selectedConvRef.current = selectedConv;

  const handleStartSelectedCall = useCallback(
    (type: 'audio' | 'video') => {
      const conv = selectedConvRef.current;
      if (conv?.peer) {
        void initiateCall(conv.peer, type, conv.id);
      }
    },
    [initiateCall]
  );

  const linkedContacts = useMemo(
    () =>
      contacts.filter(
        (c): c is ContactItem & { contact_user_id: string } =>
          Boolean(c.contact_user_id && c.profile)
      ),
    [contacts]
  );

  if (!profile) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--cw-bg)] text-[var(--cw-text)] p-6 pt-safe pb-safe">
        <div className="max-w-md w-full text-center space-y-4 bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-6">
          <div className="flex justify-center">
            <ChatWaveLogo size={42} />
          </div>
          <p className="text-sm font-medium text-[var(--cw-text)]">
            {profileError ? 'Unable to load your workspace' : 'Preparing your workspace...'}
          </p>
          {profileError && (
            <p className="text-xs text-red-500 leading-relaxed">
              {toFriendlyErrorMessage(profileError, 'Unable to load your profile.')}
            </p>
          )}
          <div className="flex items-center justify-center gap-4 pt-1">
            {profileError && (
              <button
                type="button"
                onClick={() => void refreshProfile()}
                className="text-xs font-semibold text-[var(--cw-accent-text)] hover:underline"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              className="text-xs text-[var(--cw-text-muted)] underline"
            >
              Return to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const startDirectChatWith = async (peerUserId: string) => {
    try {
      const res = await apiRequest<{ conversation: { id: string } }>('/api/conversations/direct', {
        method: 'POST',
        body: JSON.stringify({ peer_user_id: peerUserId }),
      });
      await loadWorkspaceData();
      setSelectedConvId(res.conversation.id);
      setShowNewChat(false);
      navigate('/');
    } catch (err) {
      showError(err, 'Could not open conversation.');
    }
  };

  const navItems = [
    { to: '/', label: 'Chats', icon: MessageSquare },
    { to: '/status', label: 'Status', icon: CircleDot },
    { to: '/calls', label: 'Calls', icon: Phone },
    { to: '/contacts', label: 'Contacts', icon: Users },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[var(--cw-bg)] text-[var(--cw-text)] pt-safe">
      {!isOnlineNetwork && (
        <div className="bg-amber-600 text-white text-xs py-1.5 px-4 flex items-center justify-center gap-2 shrink-0">
          <WifiOff className="w-3.5 h-3.5" />
          Offline — messages will synchronize automatically when reconnected.
        </div>
      )}

      {pwaNeedRefresh && (
        <div className="bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs py-1.5 px-4 flex items-center justify-center gap-3 shrink-0">
          <span>A new version of ChatWave is available.</span>
          <button
            type="button"
            onClick={() => void applyPwaUpdate()}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 font-semibold transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            Update
          </button>
          <button
            type="button"
            onClick={() => setPwaNeedRefresh(false)}
            aria-label="Dismiss update"
            className="p-0.5 rounded hover:bg-white/20"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!isNativeAndroid() &&
        configStatus?.webPushConfigured !== false &&
        notifPermission === 'default' &&
        !dismissedNotifPrompt && (
          <div className="bg-[var(--cw-accent-soft)] border-b border-[var(--cw-border)] text-[var(--cw-text)] text-xs py-2 px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-4 h-4 text-[var(--cw-accent)] shrink-0" />
              <span className="truncate sm:whitespace-normal">
                Turn on background notifications to get message alerts even when the app or screen is closed.
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={enablingPush}
                onClick={async () => {
                  setEnablingPush(true);
                  try {
                    const result = await subscribeBrowserWebPush();
                    if (isWebPushSupported()) {
                      setNotifPermission(Notification.permission);
                    }
                    if (result.ok) {
                      showSuccess(result.message);
                    } else {
                      showError(result.message);
                    }
                  } catch (err) {
                    showError(err, 'Could not enable notifications.');
                  } finally {
                    setEnablingPush(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] font-semibold transition-colors disabled:opacity-50"
              >
                {enablingPush ? 'Enabling...' : 'Enable'}
              </button>
              <button
                type="button"
                onClick={() => setDismissedNotifPrompt(true)}
                aria-label="Dismiss notification prompt"
                className="p-1 rounded-lg hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      <div className="flex-1 flex overflow-hidden">
        {/* Desktop Navigation Rail */}
        <aside className="hidden lg:flex flex-col items-center justify-between w-[72px] py-4 bg-[var(--cw-nav-bg)] border-r border-[var(--cw-border)] shrink-0">
          <div className="flex flex-col items-center gap-5">
            <ChatWaveLogo size={36} />
            <nav className="flex flex-col items-center gap-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    title={item.label}
                    className={({ isActive }) =>
                      `w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
                        isActive
                          ? 'bg-[var(--cw-nav-active)] text-[var(--cw-nav-active-text)]'
                          : 'text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)] hover:text-[var(--cw-text)]'
                      }`
                    }
                  >
                    <Icon className="w-5 h-5" />
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-col items-center gap-3">
            <PWAInstallButton variant="icon" showFallbackGuide />
            <button
              type="button"
              onClick={toggleDark}
              title={resolvedDark ? 'Light mode' : 'Dark mode'}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)]"
            >
              {resolvedDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Avatar
              src={profile.avatar_url}
              name={profile.display_name}
              size="sm"
              isOnline
              onClick={() => navigate('/settings')}
            />
          </div>
        </aside>

        {/* Main Viewport */}
        <main className={`flex-1 flex overflow-hidden min-w-0 ${selectedConv ? '' : 'pb-16 lg:pb-0'}`}>
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--cw-text-muted)]">
                Loading...
              </div>
            }
          >
            <Routes>
              <Route
                path="/"
                element={
                  <div className="flex-1 flex h-full overflow-hidden">
                    <div
                      className={`${
                        selectedConv ? 'hidden lg:block' : 'block'
                      } w-full lg:w-[360px] shrink-0 h-full`}
                    >
                      <ChatListPane
                        conversations={conversations}
                        selectedId={selectedConvId}
                        currentUserId={profile.id}
                        typingUsersByConv={typingByConv}
                        loading={loadingConvs}
                        onSelect={(c) => setSelectedConvId(c.id)}
                        onNewChat={() => setShowNewChat(true)}
                        onNewGroup={() => setShowNewGroup(true)}
                        onOpenStarred={async () => {
                          try {
                            const res = await apiRequest<{ starred: ChatMessage[] }>(
                              '/api/messages/starred/all'
                            );
                            setStarredMsgs(res.starred);
                            setShowStarred(true);
                          } catch (err) {
                            showError(err, 'Could not load starred messages.');
                          }
                        }}
                        onViewPhoto={(payload) => setPhotoViewer(payload)}
                        onConversationChanged={loadWorkspaceData}
                        onClearLocalSelection={(cid) => {
                          if (selectedConvId === cid) setSelectedConvId(null);
                        }}
                      />
                    </div>

                    <div className={`${selectedConv ? 'flex' : 'hidden lg:flex'} flex-1 h-full min-w-0`}>
                      {selectedConv ? (
                        <ConversationPane
                          conversation={selectedConv}
                          allConversations={conversations}
                          contacts={contacts}
                          currentUser={profile}
                          typingUserIds={typingByConv[selectedConv.id] || EMPTY_TYPING_USERS}
                          onBackMobile={handleBackMobile}
                          onStartCall={handleStartSelectedCall}
                          onLocalMessageSent={handleLocalMessageSent}
                          onLocalMessageConfirmed={handleLocalMessageConfirmed}
                          onLocalConversationRead={clearConversationUnread}
                          onConversationUpdated={loadWorkspaceData}
                          onConversationDeleted={handleConversationDeleted}
                          onViewPhoto={(payload) => setPhotoViewer(payload)}
                        />
                      ) : (
                        <div className="flex-1 flex items-center justify-center chat-canvas-bg p-8">
                          <div className="max-w-sm text-center space-y-3">
                            <div className="flex justify-center">
                              <ChatWaveLogo size={52} />
                            </div>
                            <h2 className="font-display text-2xl font-bold text-[var(--cw-text)]">
                              ChatWave
                            </h2>
                            <p className="text-sm text-[var(--cw-text-muted)]">
                              Select a conversation from the left or start a new chat.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                }
              />
              <Route
                path="/status"
                element={
                  <StatusScreen
                    currentUser={profile}
                    contacts={contacts}
                    onReplyToUser={(uid) => void startDirectChatWith(uid)}
                    onViewPhoto={(payload) => setPhotoViewer(payload)}
                  />
                }
              />
              <Route
                path="/calls"
                element={
                  <CallsScreen
                    currentUser={profile}
                    onStartCallWithPeer={(peer, callType) => void initiateCall(peer, callType)}
                    onViewPhoto={(payload) => setPhotoViewer(payload)}
                  />
                }
              />
              <Route
                path="/contacts"
                element={
                  <ContactsScreen
                    contacts={contacts}
                    onRefreshContacts={loadWorkspaceData}
                    onStartChat={(uid) => void startDirectChatWith(uid)}
                    onStartCallWithPeer={(peer, callType) => void initiateCall(peer, callType)}
                    onViewPhoto={(payload) => setPhotoViewer(payload)}
                  />
                }
              />
              <Route
                path="/settings"
                element={
                  <SettingsScreen
                    contacts={contacts}
                    conversations={conversations}
                    onWorkspaceChanged={loadWorkspaceData}
                    onViewPhoto={(payload) => setPhotoViewer(payload)}
                  />
                }
              />
              <Route
                path="/join/:inviteCode"
                element={
                  <JoinInviteHandler
                    onJoined={async (convId) => {
                      await loadWorkspaceData();
                      setSelectedConvId(convId);
                    }}
                  />
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (hidden inside active chat) */}
      {!selectedConv && (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[var(--cw-nav-bg)]/95 backdrop-blur-md border-t border-[var(--cw-border)] grid grid-cols-5 items-center pb-safe">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center py-1 text-[10px] font-medium ${
                    isActive
                      ? 'text-[var(--cw-accent-text)] font-semibold'
                      : 'text-[var(--cw-text-muted)]'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                <span className="mt-1">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      )}

      {/* New Chat Picker */}
      {showNewChat && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-[var(--cw-text)]">Start New Chat</h3>
              <button
                type="button"
                onClick={() => setShowNewChat(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[var(--cw-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {linkedContacts.length === 0 ? (
              <div className="space-y-3 text-center py-4">
                <p className="text-xs text-[var(--cw-text-muted)]">
                  No registered ChatWave contacts yet.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewChat(false);
                    navigate('/contacts');
                  }}
                  className="px-4 py-2 rounded-xl bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-semibold"
                >
                  Open Contacts Manager
                </button>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--cw-border)]">
                {linkedContacts.map((c) => {
                  const label = c.alias_name || c.profile?.display_name || 'Contact';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void startDirectChatWith(c.contact_user_id)}
                      className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-[var(--cw-surface-hover)] rounded-lg"
                    >
                      <Avatar src={c.profile?.avatar_url} name={label} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate text-[var(--cw-text)]">{label}</p>
                        <p className="text-xs text-[var(--cw-text-muted)] truncate">
                          {c.saved_phone || c.profile?.bio || ''}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Group Modal */}
      {showNewGroup && (
        <CreateGroupModal
          contacts={contacts}
          onClose={() => setShowNewGroup(false)}
          onCreated={async (convId) => {
            setShowNewGroup(false);
            await loadWorkspaceData();
            setSelectedConvId(convId);
          }}
        />
      )}

      {/* Starred Messages Modal */}
      {showStarred && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold flex items-center gap-2 text-[var(--cw-text)]">
                <Star className="w-4 h-4 text-amber-500 fill-amber-500" /> Starred Messages
              </h3>
              <button
                type="button"
                onClick={() => setShowStarred(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[var(--cw-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2">
              {starredMsgs.length === 0 ? (
                <p className="text-xs text-[var(--cw-text-muted)]">No starred messages yet.</p>
              ) : (
                starredMsgs.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] text-xs space-y-1"
                  >
                    <div className="flex justify-between font-medium text-[var(--cw-text-muted)]">
                      <span>{m.sender?.display_name}</span>
                      <span>{new Date(m.created_at).toLocaleDateString()}</span>
                    </div>
                    <p className="text-sm text-[var(--cw-text)]">
                      {m.body || '[Encrypted / Media Message]'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active WebRTC Call Overlay (persists across route changes when minimized) */}
      {activeCall && (
        <CallOverlay
          call={activeCall}
          currentUser={profile}
          minimized={callMinimized}
          onMinimize={() => setCallMinimized(true)}
          onExpand={() => setCallMinimized(false)}
          onClose={() => {
            setCallMinimized(false);
            setActiveCall(null);
          }}
        />
      )}

      {/* Global Full-Screen Profile Photo Viewer */}
      <ProfilePhotoViewer
        open={Boolean(photoViewer)}
        src={photoViewer?.src}
        name={photoViewer?.name || ''}
        subtitle={photoViewer?.subtitle}
        canEdit={photoViewer?.canEdit}
        onUploadNew={(file) => {
          photoViewer?.onUploadNew?.(file);
          setPhotoViewer(null);
        }}
        onRemovePhoto={() => {
          photoViewer?.onRemovePhoto?.();
          setPhotoViewer(null);
        }}
        onClose={() => setPhotoViewer(null)}
      />
    </div>
  );
}

function AppRouter() {
  const { session, loading } = useAuth();

  useEffect(() => {
    void initNativePushStartupListeners();
    let cleanup: (() => void) | undefined;
    initRootNativeAuthDeepLinks().then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, []);

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--cw-bg)]">
        <ChatWaveLogo size={44} />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/setup" element={<SetupScreen />} />
      <Route path="/*" element={session ? <ChatWaveWorkspace /> : <AuthScreen />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRouter />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
