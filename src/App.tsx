import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CircleDot,
  MessageSquare,
  Moon,
  Phone,
  Settings,
  Star,
  Sun,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  BrowserRouter,
  Link,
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
import { CallsScreen } from './components/CallsScreen';
import { ChatListPane } from './components/ChatListPane';
import { ContactsScreen } from './components/ContactsScreen';
import { ConversationPane } from './components/ConversationPane';
import { CreateGroupModal } from './components/GroupModals';
import { SettingsScreen } from './components/SettingsScreen';
import { SetupScreen } from './components/SetupScreen';
import { StatusScreen } from './components/StatusScreen';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { apiRequest } from './lib/api';
import {
  initCapacitorLifecycle,
  initRootNativeAuthDeepLinks,
  isNativeAndroid,
} from './lib/capacitor';
import {
  clearDeliveredNotificationsForConversation,
  initNativePushStartupListeners,
  setActivePushConversationId,
  setPushNotificationNavigationHandler,
  syncNativePushRegistration,
} from './lib/nativePush';
import { connectChatSocket, ensureChatSocketConnected } from './lib/socket';
import { supabase } from './lib/supabase';

const EMPTY_TYPING_USERS: string[] = [];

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
        setError(err instanceof Error ? err.message : 'Unable to join group.');
      });
  }, [inviteCode, navigate, onJoined]);

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 pt-safe pb-safe">
      <div className="max-w-sm w-full p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
        <ChatWaveLogo size={40} />
        <h2 className="font-display font-bold text-lg">
          {error ? 'Invite Link Issue' : 'Joining Group...'}
        </h2>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}

function ChatWaveWorkspace() {
  const { profile, profileError, refreshProfile, signOut } = useAuth();
  const { resolvedDark, toggleDark } = useTheme();
  const navigate = useNavigate();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [typingByConv, setTypingByConv] = useState<Record<string, string[]>>({});
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [showNewChat, setShowNewChat] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showStarred, setShowStarred] = useState(false);
  const [starredMsgs, setStarredMsgs] = useState<ChatMessage[]>([]);
  const [isOnlineNetwork, setIsOnlineNetwork] = useState(navigator.onLine);
  const selectedConvIdRef = useRef<string | null>(selectedConvId);
  const activeCallRef = useRef<ActiveCallState | null>(activeCall);
  const profileRef = useRef<Profile | null>(profile);

  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
    setActivePushConversationId(selectedConvId);
    if (selectedConvId) {
      void clearDeliveredNotificationsForConversation(selectedConvId);
    }
  }, [selectedConvId]);

  useEffect(() => {
    activeCallRef.current = activeCall;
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
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  useEffect(() => {
    if (!profile) return;
    loadWorkspaceData();
  }, [profile, loadWorkspaceData]);

  const loadWorkspaceDataRef = useRef(loadWorkspaceData);
  useEffect(() => {
    loadWorkspaceDataRef.current = loadWorkspaceData;
  }, [loadWorkspaceData]);

  // Capacitor Android lifecycle, hardware back button, notification tap navigation & network/socket recovery
  useEffect(() => {
    setPushNotificationNavigationHandler((convId) => {
      setSelectedConvId(convId);
      navigate('/');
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
        if (activeCallRef.current) return true;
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
          loadWorkspaceDataRef.current();
        }
      },
      onAppStateChange: (isActive) => {
        if (isActive && profileRef.current) {
          ensureChatSocketConnected();
          void syncNativePushRegistration();
        }
      },
      onDeepLink: (path) => {
        navigate(path);
      },
    }).then((fn) => {
      cleanupFn = fn;
    });
    return () => {
      setPushNotificationNavigationHandler(null);
      window.removeEventListener('chatwave:open-conversation', handleOpenConv);
      cleanupFn?.();
    };
  }, [navigate]);

  // Socket.IO connection, presence, typing, delivery acks, missed-message sync & WebRTC call offers
  useEffect(() => {
    if (!profile) return;
    let active = true;
    let attachedSocket: Awaited<ReturnType<typeof connectChatSocket>> = null;

    const onConnect = () => {
      if (!attachedSocket) return;
      const lastSync = localStorage.getItem(`cw_last_sync:${profile.id}`) || undefined;
      attachedSocket.emit(
        'sync:missed',
        { since: lastSync },
        (res?: { ok?: boolean; messages?: ChatMessage[] }) => {
          localStorage.setItem(`cw_last_sync:${profile.id}`, new Date().toISOString());
          const missed = res?.messages || [];
          if (missed.length > 0) {
            // Acknowledge real delivery for any missed incoming messages across all chats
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
          loadWorkspaceData();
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
          ct.contact_user_id === userId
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

      // Confirm actual device delivery as soon as recipient receives the payload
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

    // Supabase Realtime subscription for live in-app notifications (no Firebase)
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
            (payload) => {
              const row = payload.new as { title?: string; body?: string; category?: string };
              if (
                !isNativeAndroid() &&
                document.visibilityState === 'hidden' &&
                'Notification' in window &&
                Notification.permission === 'granted' &&
                row.title
              ) {
                try {
                  new Notification(row.title, { body: row.body || 'New update' });
                } catch {
                  // WebView environments require ServiceWorker notifications
                }
              }
            }
          )
          .subscribe()
      : null;

    return () => {
      active = false;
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

  const initiateCall = useCallback(
    async (peer: Profile, callType: 'audio' | 'video', conversationId?: string) => {
      const res = await apiRequest<{ call: { id: string } }>('/api/calls', {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: conversationId || null,
          callee_id: peer.id,
          call_type: callType,
        }),
      });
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
    },
    []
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

  if (!profile) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 pt-safe pb-safe">
        <div className="max-w-md w-full text-center space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex justify-center">
            <ChatWaveLogo size={42} />
          </div>
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {profileError ? 'Workspace setup incomplete' : 'Preparing your workspace...'}
          </p>
          {profileError && (
            <p className="text-xs text-red-600 dark:text-red-400 leading-relaxed">
              {profileError}
            </p>
          )}
          <div className="flex items-center justify-center gap-4 pt-1">
            {profileError && (
              <>
                <button
                  onClick={() => refreshProfile()}
                  className="text-xs font-semibold text-emerald-600 hover:underline"
                >
                  Retry
                </button>
                <Link to="/setup" className="text-xs font-semibold text-slate-600 dark:text-slate-300 underline">
                  System Setup
                </Link>
              </>
            )}
            <button onClick={signOut} className="text-xs text-slate-500 underline">
              Return to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const startDirectChatWith = async (peerUserId: string) => {
    const res = await apiRequest<{ conversation: { id: string } }>('/api/conversations/direct', {
      method: 'POST',
      body: JSON.stringify({ peer_user_id: peerUserId }),
    });
    await loadWorkspaceData();
    setSelectedConvId(res.conversation.id);
    setShowNewChat(false);
    navigate('/');
  };

  const navItems = [
    { to: '/', label: 'Chats', icon: MessageSquare },
    { to: '/status', label: 'Status', icon: CircleDot },
    { to: '/calls', label: 'Calls', icon: Phone },
    { to: '/contacts', label: 'Contacts', icon: Users },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pt-safe">
      {!isOnlineNetwork && (
        <div className="bg-amber-600 text-white text-xs py-1.5 px-4 flex items-center justify-center gap-2 shrink-0">
          <WifiOff className="w-3.5 h-3.5" />
          Offline — messages will synchronize automatically when reconnected.
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        {/* Desktop Navigation Rail */}
        <aside className="hidden lg:flex flex-col items-center justify-between w-[72px] py-4 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shrink-0">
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
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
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
            <button
              onClick={toggleDark}
              title={resolvedDark ? 'Light mode' : 'Dark mode'}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {resolvedDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button onClick={() => navigate('/settings')} title={profile.display_name}>
              <Avatar src={profile.avatar_url} name={profile.display_name} size="sm" isOnline />
            </button>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className={`flex-1 flex overflow-hidden min-w-0 ${selectedConv ? '' : 'pb-16 lg:pb-0'}`}>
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
                        const res = await apiRequest<{ starred: ChatMessage[] }>('/api/messages/starred/all');
                        setStarredMsgs(res.starred);
                        setShowStarred(true);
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
                      />
                    ) : (
                      <div className="flex-1 flex items-center justify-center chat-canvas-bg p-8">
                        <div className="max-w-md text-center space-y-4">
                          <img
                            src="/src/assets/images/chatwave_welcome_art_1796288811393.jpg"
                            alt="ChatWave workspace"
                            referrerPolicy="no-referrer"
                            className="w-64 h-44 mx-auto rounded-2xl object-cover border border-slate-200 dark:border-slate-800"
                          />
                          <h2 className="font-display text-2xl font-bold">ChatWave for Web & Android</h2>
                          <p className="text-sm text-slate-600 dark:text-slate-400">
                            Select a conversation from the left or start a new encrypted chat with your contacts.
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
                  onReplyToUser={(uid) => startDirectChatWith(uid)}
                />
              }
            />
            <Route
              path="/calls"
              element={
                <CallsScreen
                  currentUser={profile}
                  onStartCallWithPeer={(peer, callType) => initiateCall(peer, callType)}
                />
              }
            />
            <Route
              path="/contacts"
              element={
                <ContactsScreen
                  contacts={contacts}
                  onRefreshContacts={loadWorkspaceData}
                  onStartChat={startDirectChatWith}
                />
              }
            />
            <Route path="/settings" element={<SettingsScreen />} />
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
        </main>
      </div>

      {/* Mobile Thumb-Zone Bottom Navigation Bar (hidden when inside active chat) */}
      {!selectedConv && (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center pb-safe">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center py-1 text-[10px] font-medium ${
                    isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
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
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold">Start New Chat</h3>
              <button onClick={() => setShowNewChat(false)} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            {contacts.length === 0 ? (
              <div className="space-y-3 text-center py-4">
                <p className="text-xs text-slate-500">No saved contacts yet.</p>
                <button
                  onClick={() => {
                    setShowNewChat(false);
                    navigate('/contacts');
                  }}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium"
                >
                  Find Users in Contacts
                </button>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {contacts.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => startDirectChatWith(c.contact_user_id)}
                    className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg"
                  >
                    <Avatar src={c.profile.avatar_url} name={c.profile.display_name} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{c.profile.display_name}</p>
                      <p className="text-xs text-slate-500 truncate">{c.profile.bio}</p>
                    </div>
                  </button>
                ))}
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
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500 fill-amber-500" /> Starred Messages
              </h3>
              <button onClick={() => setShowStarred(false)} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2">
              {starredMsgs.length === 0 ? (
                <p className="text-xs text-slate-500">No starred messages yet.</p>
              ) : (
                starredMsgs.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 text-xs space-y-1">
                    <div className="flex justify-between font-medium text-slate-500">
                      <span>{m.sender?.display_name}</span>
                      <span>{new Date(m.created_at).toLocaleDateString()}</span>
                    </div>
                    <p className="text-sm text-slate-900 dark:text-slate-100">
                      {m.body || '[Encrypted / Media Message]'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active WebRTC Call Overlay */}
      {activeCall && (
        <CallOverlay
          call={activeCall}
          currentUser={profile}
          onClose={() => setActiveCall(null)}
        />
      )}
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
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 dark:bg-slate-950">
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
      <AuthProvider>
        <BrowserRouter>
          <AppRouter />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
