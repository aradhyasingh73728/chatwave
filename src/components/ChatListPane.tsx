import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  CheckCheck,
  Eraser,
  MessageSquarePlus,
  MoreVertical,
  Pin,
  Search,
  Star,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { computeMessageDeliveryState } from '../../shared/messaging';
import type { ConversationSummary } from '../../shared/types';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { Avatar } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { PWAInstallButton } from './PWAInstallButton';

export function ChatListPane({
  conversations,
  selectedId,
  currentUserId,
  typingUsersByConv,
  loading,
  onSelect,
  onNewChat,
  onNewGroup,
  onOpenStarred,
  onViewPhoto,
  onConversationChanged,
  onClearLocalSelection,
}: {
  conversations: ConversationSummary[];
  selectedId: string | null;
  currentUserId?: string;
  typingUsersByConv: Record<string, string[]>;
  loading: boolean;
  onSelect: (conv: ConversationSummary) => void;
  onNewChat: () => void;
  onNewGroup: () => void;
  onOpenStarred: () => void;
  onViewPhoto?: (payload: { src: string | null | undefined; name: string; subtitle?: string }) => void;
  onConversationChanged?: () => void | Promise<void>;
  onClearLocalSelection?: (convId: string) => void;
}) {
  const { showError } = useToast();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'groups' | 'archived'>('all');
  const [menuConvId, setMenuConvId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'clear' | 'delete';
    conv: ConversationSummary;
  } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digitsOnlyQ = q.replace(/\D/g, '');
    return conversations.filter((c) => {
      if (filter === 'archived' && !c.archived) return false;
      if (filter !== 'archived' && c.archived) return false;
      if (filter === 'unread' && c.unread_count === 0) return false;
      if (filter === 'groups' && c.type !== 'group') return false;
      if (!q) return true;

      const haystack = [
        c.type === 'group' ? c.group?.name || c.title || '' : c.peer?.display_name || '',
        c.peer?.custom_contact_name || '',
        c.peer?.original_display_name || '',
        c.peer?.username || '',
        c.peer?.phone_number || '',
        c.last_message?.body || '',
      ]
        .join(' ')
        .toLowerCase();

      if (haystack.includes(q)) return true;
      if (digitsOnlyQ.length >= 4 && c.peer?.phone_number) {
        return c.peer.phone_number.replace(/\D/g, '').includes(digitsOnlyQ);
      }
      return false;
    });
  }, [conversations, filter, search]);

  const formatTime = (iso: string) => {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const toggleMeta = async (
    conv: ConversationSummary,
    patch: { pinned?: boolean; archived?: boolean; muted_until?: string | null }
  ) => {
    setMenuConvId(null);
    try {
      await apiRequest(`/api/conversations/${conv.id}/meta`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await onConversationChanged?.();
    } catch (err) {
      showError(err, 'Could not update chat options.');
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setBusyAction(true);
    try {
      if (confirmAction.type === 'clear') {
        await apiRequest(`/api/conversations/${confirmAction.conv.id}/clear`, {
          method: 'POST',
        });
      } else {
        await apiRequest(`/api/conversations/${confirmAction.conv.id}/for-me`, {
          method: 'DELETE',
        });
        if (selectedId === confirmAction.conv.id) {
          onClearLocalSelection?.(confirmAction.conv.id);
        }
      }
      setConfirmAction(null);
      await onConversationChanged?.();
    } catch (err) {
      showError(err, 'Could not complete chat action.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--cw-surface)] border-r border-[var(--cw-border)]">
      <div className="p-4 space-y-3 border-b border-[var(--cw-border)]">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-xl font-bold tracking-tight text-[var(--cw-text)]">
            Chats
          </h1>
          <div className="flex items-center gap-1">
            <PWAInstallButton variant="compact" showFallbackGuide />
            <button
              type="button"
              onClick={onOpenStarred}
              title="Starred messages"
              aria-label="Starred messages"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)] hover:text-[var(--cw-text)] transition-colors"
            >
              <Star className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNewGroup}
              title="Create group"
              aria-label="Create group"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)] hover:text-[var(--cw-text)] transition-colors"
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNewChat}
              title="New conversation"
              aria-label="New conversation"
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] transition-colors"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--cw-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, or message..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] focus:border-[var(--cw-accent)] text-sm text-[var(--cw-text)] placeholder:text-[var(--cw-text-muted)] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
          {(['all', 'unread', 'groups', 'archived'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-lg capitalize transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-[var(--cw-surface)] text-[var(--cw-text)] shadow-xs'
                  : 'text-[var(--cw-text-muted)] hover:text-[var(--cw-text)]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[var(--cw-border)]">
        {loading ? (
          <div className="p-4 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 animate-pulse">
                <div className="w-11 h-11 rounded-full bg-[var(--cw-surface-2)]" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-32 bg-[var(--cw-surface-2)] rounded" />
                  <div className="h-3 w-48 bg-[var(--cw-surface-2)] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm font-medium text-[var(--cw-text)]">
              {search ? 'No matching conversations' : filter === 'archived' ? 'No archived chats' : 'No conversations yet'}
            </p>
            <p className="text-xs text-[var(--cw-text-muted)]">
              Start a direct message from your contacts or create a group.
            </p>
            {filter !== 'archived' && (
              <button
                type="button"
                onClick={onNewChat}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] transition-colors"
              >
                Start a Chat
              </button>
            )}
          </div>
        ) : (
          filtered.map((conv) => {
            const name =
              conv.type === 'group'
                ? conv.group?.name || conv.title || 'Group'
                : conv.peer?.display_name || 'User';
            const avatar = conv.type === 'group' ? conv.group?.avatar_url : conv.peer?.avatar_url;
            const typingCount = typingUsersByConv[conv.id]?.length || 0;
            const previewText =
              typingCount > 0
                ? 'Typing...'
                : conv.last_message?.deleted_for_everyone
                  ? 'Message deleted'
                  : conv.last_message?.encryption_status === 'e2ee_verified' && !conv.last_message?.body
                    ? 'Encrypted message'
                    : conv.last_message?.body ||
                      (conv.last_message ? `Sent ${conv.last_message.type}` : 'No messages yet');

            const isSelected = selectedId === conv.id;
            const isMenuOpen = menuConvId === conv.id;

            return (
              <div
                key={conv.id}
                className={`relative group flex items-center transition-colors ${
                  isSelected
                    ? 'bg-[var(--cw-accent-soft)]'
                    : 'hover:bg-[var(--cw-surface-hover)]'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setMenuConvId(null);
                    onSelect(conv);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setMenuConvId(null);
                      onSelect(conv);
                    }
                  }}
                  className="flex-1 min-w-0 px-4 py-3.5 flex items-center gap-3 text-left cursor-pointer"
                >
                  <Avatar
                    src={avatar}
                    name={name}
                    isOnline={conv.type === 'direct' ? conv.peer?.is_online : undefined}
                    onClick={
                      onViewPhoto
                        ? (e) => {
                            e.stopPropagation();
                            onViewPhoto({
                              src: avatar,
                              name,
                              subtitle:
                                conv.type === 'direct'
                                  ? conv.peer?.phone_number ||
                                    (conv.peer?.username ? `@${conv.peer.username}` : undefined)
                                  : 'Group photo',
                            });
                          }
                        : undefined
                    }
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate text-[var(--cw-text)]">
                        {name}
                      </span>
                      <span className="text-[11px] text-[var(--cw-text-muted)] font-mono tabular-nums shrink-0">
                        {formatTime(conv.last_message_at)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <div className="flex items-center gap-1 min-w-0">
                        {typingCount === 0 &&
                          conv.last_message &&
                          currentUserId &&
                          conv.last_message.sender_id === currentUserId &&
                          (() => {
                            const tick = computeMessageDeliveryState(conv.last_message, currentUserId);
                            if (tick === 'sending') {
                              return (
                                <Check
                                  className="w-3.5 h-3.5 text-[var(--cw-text-muted)] shrink-0"
                                  aria-label="Sent"
                                />
                              );
                            }
                            if (tick === 'failed') {
                              return (
                                <AlertCircle
                                  className="w-3.5 h-3.5 text-red-500 shrink-0"
                                  aria-label="Failed"
                                />
                              );
                            }
                            if (tick === 'read') {
                              return (
                                <CheckCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-label="Read" />
                              );
                            }
                            if (tick === 'delivered') {
                              return (
                                <CheckCheck
                                  className="w-3.5 h-3.5 text-[var(--cw-text-muted)] shrink-0"
                                  aria-label="Delivered"
                                />
                              );
                            }
                            return (
                              <Check
                                className="w-3.5 h-3.5 text-[var(--cw-text-muted)] shrink-0"
                                aria-label="Sent"
                              />
                            );
                          })()}
                        <p
                          style={typingCount > 0 ? { color: 'var(--cw-accent-text)' } : undefined}
                          className={`text-xs truncate ${
                            typingCount > 0 ? 'font-medium' : 'text-[var(--cw-text-muted)]'
                          }`}
                        >
                          {previewText}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {conv.pinned && <Pin className="w-3 h-3 text-[var(--cw-text-muted)]" />}
                        {conv.archived && <Archive className="w-3 h-3 text-[var(--cw-text-muted)]" />}
                        {conv.muted_until && <VolumeX className="w-3 h-3 text-[var(--cw-text-muted)]" />}
                        {conv.unread_count > 0 && (
                          <span
                            style={{
                              backgroundColor: 'var(--cw-unread-bg)',
                              color: 'var(--cw-unread-text)',
                            }}
                            className="min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold font-mono tabular-nums flex items-center justify-center"
                          >
                            {conv.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={`Chat options for ${name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuConvId((prev) => (prev === conv.id ? null : conv.id));
                  }}
                  className="mr-2 min-h-[38px] min-w-[34px] rounded-lg flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-2)] hover:text-[var(--cw-text)] opacity-80 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {isMenuOpen && (
                  <div className="absolute right-3 top-12 z-30 w-48 rounded-xl bg-[var(--cw-surface)] border border-[var(--cw-border)] shadow-xl p-1.5 text-xs text-[var(--cw-text)] space-y-0.5">
                    <button
                      type="button"
                      onClick={() => void toggleMeta(conv, { pinned: !conv.pinned })}
                      className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
                    >
                      <Pin className="w-3.5 h-3.5" />
                      {conv.pinned ? 'Unpin chat' : 'Pin chat'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void toggleMeta(conv, {
                          muted_until: conv.muted_until
                            ? null
                            : new Date(Date.now() + 365 * 24 * 60 * 60_000).toISOString(),
                        })
                      }
                      className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
                    >
                      {conv.muted_until ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                      {conv.muted_until ? 'Unmute notifications' : 'Mute notifications'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleMeta(conv, { archived: !conv.archived })}
                      className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      {conv.archived ? 'Unarchive chat' : 'Archive chat'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuConvId(null);
                        setConfirmAction({ type: 'clear', conv });
                      }}
                      className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      Clear chat history
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuConvId(null);
                        setConfirmAction({ type: 'delete', conv });
                      }}
                      className="w-full px-2.5 py-2 rounded-lg hover:bg-red-500/10 text-red-500 flex items-center gap-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete chat for me
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'clear' ? 'Clear chat history?' : 'Delete chat for you?'
        }
        description={
          confirmAction?.type === 'clear'
            ? 'Messages in this conversation will be cleared on your account only. Your contact and their copy of the chat remain untouched.'
            : 'This conversation will be cleared and removed from your chat list. Your contact keeps their copy, and the chat will reopen if they message you again.'
        }
        confirmLabel={confirmAction?.type === 'clear' ? 'Clear Chat' : 'Delete for Me'}
        destructive
        busy={busyAction}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeConfirmedAction}
      />
    </div>
  );
}
