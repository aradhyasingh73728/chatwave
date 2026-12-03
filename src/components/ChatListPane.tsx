import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  CheckCheck,
  Clock,
  MessageSquarePlus,
  Pin,
  Search,
  Star,
  Users,
  VolumeX,
} from 'lucide-react';
import { computeMessageDeliveryState } from '../../shared/messaging';
import type { ConversationSummary } from '../../shared/types';
import { Avatar } from './BrandLogo';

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
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'groups' | 'archived'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'archived' && !c.archived) return false;
      if (filter !== 'archived' && c.archived) return false;
      if (filter === 'unread' && c.unread_count === 0) return false;
      if (filter === 'groups' && c.type !== 'group') return false;
      if (!q) return true;
      const name =
        c.type === 'group'
          ? c.group?.name || c.title || ''
          : c.peer?.display_name || c.peer?.username || '';
      const preview = c.last_message?.body || '';
      return name.toLowerCase().includes(q) || preview.toLowerCase().includes(q);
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

  return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="p-4 space-y-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-xl font-bold tracking-tight">Chats</h1>
          <div className="flex items-center gap-1">
            <button
              onClick={onOpenStarred}
              title="Starred messages"
              aria-label="Starred messages"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Star className="w-4 h-4" />
            </button>
            <button
              onClick={onNewGroup}
              title="Create group"
              aria-label="Create group"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              onClick={onNewChat}
              title="New conversation"
              aria-label="New conversation"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations"
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-slate-950 border border-transparent focus:border-emerald-600 text-sm focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950">
          {(['all', 'unread', 'groups', 'archived'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-lg capitalize transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
        {loading ? (
          <div className="p-4 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 animate-pulse">
                <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
                  <div className="h-3 w-48 bg-slate-100 dark:bg-slate-800/60 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {search ? 'No matching conversations' : 'No conversations yet'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Start a direct message from your contacts or create a group.
            </p>
            <button
              onClick={onNewChat}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
            >
              Start a Chat
            </button>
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

            return (
              <button
                key={conv.id}
                onClick={() => onSelect(conv)}
                className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors ${
                  selectedId === conv.id
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <Avatar
                  src={avatar}
                  name={name}
                  isOnline={conv.type === 'direct' ? conv.peer?.is_online : undefined}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{name}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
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
                            return <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label="Sending" />;
                          }
                          if (tick === 'failed') {
                            return <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" aria-label="Failed" />;
                          }
                          if (tick === 'read') {
                            return <CheckCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-label="Read" />;
                          }
                          if (tick === 'delivered') {
                            return <CheckCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label="Delivered" />;
                          }
                          return <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label="Sent" />;
                        })()}
                      <p
                        className={`text-xs truncate ${
                          typingCount > 0
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {previewText}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {conv.pinned && <Pin className="w-3 h-3 text-slate-400" />}
                      {conv.archived && <Archive className="w-3 h-3 text-slate-400" />}
                      {conv.muted_until && <VolumeX className="w-3 h-3 text-slate-400" />}
                      {conv.unread_count > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-600 text-white text-[11px] font-semibold font-mono tabular-nums flex items-center justify-center">
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
