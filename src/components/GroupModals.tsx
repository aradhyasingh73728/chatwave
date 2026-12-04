import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { ChatMessage, ContactItem, ConversationSummary, GroupInfo } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { Avatar } from './BrandLogo';

export function CreateGroupModal({
  contacts,
  onClose,
  onCreated,
}: {
  contacts: ContactItem[];
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleMember = (uid: string) => {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedIds.length === 0) {
      setError('Enter a group name and select at least 1 member.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let avatarUrl: string | null = null;
      if (avatarFile) {
        const fd = new FormData();
        fd.append('file', avatarFile);
        fd.append('bucket', 'group-avatars');
        const up = await apiRequest<{ url: string }>('/api/media/upload', {
          method: 'POST',
          body: fd,
        });
        avatarUrl = up.url;
      }

      const res = await apiRequest<{ conversation: { id: string } }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          avatar_url: avatarUrl,
          member_ids: selectedIds,
        }),
      });
      onCreated(res.conversation.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">New Group</h2>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Group Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Design & Product Team"
              required
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Purpose and topics for this group"
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Group Photo (optional)</label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
              className="text-xs text-slate-500"
            />
          </div>

          <div>
            <p className="text-xs font-medium mb-2">
              Select Members ({selectedIds.length} selected)
            </p>
            <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              {contacts.length === 0 ? (
                <p className="p-3 text-xs text-slate-500">Add contacts first before creating a group.</p>
              ) : (
                contacts.map((c) => {
                  const checked = selectedIds.includes(c.contact_user_id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleMember(c.contact_user_id)}
                      className="w-full px-3 py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar src={c.profile.avatar_url} name={c.profile.display_name} size="sm" />
                        <span className="text-sm">{c.profile.display_name}</span>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                          checked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-50"
          >
            {busy ? 'Creating Group...' : 'Create Group'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function GroupInfoDrawer({
  groupId,
  currentUserId,
  contacts,
  onClose,
  onUpdated,
}: {
  groupId: string;
  currentUserId: string;
  contacts: ContactItem[];
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [group, setGroup] = useState<GroupInfo | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [copied, setCopied] = useState(false);
  const [addUserId, setAddUserId] = useState('');

  const loadGroup = async () => {
    const res = await apiRequest<{ group: GroupInfo }>(`/api/groups/${groupId}`);
    setGroup(res.group);
    setName(res.group.name);
    setDescription(res.group.description || '');
  };

  useEffect(() => {
    loadGroup();
  }, [groupId]);

  if (!group) {
    return (
      <div className="fixed inset-0 z-40 sm:static sm:z-auto w-full sm:w-96 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 pt-safe">
        <p className="text-sm text-slate-500">Loading group info...</p>
      </div>
    );
  }

  const myRole = group.members?.find((m) => m.user_id === currentUserId)?.role || 'member';
  const isAdmin = myRole === 'owner' || myRole === 'admin';
  const inviteUrl =
    group.invite_code && !group.invite_revoked
      ? `${window.location.origin}/join/${group.invite_code}`
      : null;

  const existingIds = new Set((group.members || []).map((m) => m.user_id));
  const addableContacts = contacts.filter((c) => !existingIds.has(c.contact_user_id));

  const saveMeta = async () => {
    await apiRequest(`/api/groups/${groupId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: name.trim(), description: description.trim() }),
    });
    await loadGroup();
    onUpdated();
  };

  const toggleSetting = async (field: 'only_admins_message' | 'only_admins_edit', value: boolean) => {
    await apiRequest(`/api/groups/${groupId}`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: value }),
    });
    await loadGroup();
  };

  return (
    <div className="fixed inset-0 z-40 sm:static sm:z-auto w-full sm:w-96 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-y-auto pt-safe pb-safe">
      <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
        <h3 className="font-display font-bold">Group Info</h3>
        <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <Avatar src={group.avatar_url} name={group.name} size="xl" />
          <h4 className="font-display text-lg font-bold">{group.name}</h4>
          <p className="text-xs text-slate-500">
            Group · {(group.members || []).length} members
          </p>
        </div>

        {isAdmin ? (
          <div className="space-y-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
            <button
              onClick={saveMeta}
              className="w-full h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
            >
              Save Group Details
            </button>
          </div>
        ) : (
          group.description && (
            <p className="text-sm text-slate-600 dark:text-slate-400">{group.description}</p>
          )
        )}

        {isAdmin && (
          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h5 className="text-xs font-semibold text-slate-500">Group Permissions</h5>
            <label className="flex items-center justify-between text-sm">
              <span>Only admins can send messages</span>
              <input
                type="checkbox"
                checked={group.only_admins_message}
                onChange={(e) => toggleSetting('only_admins_message', e.target.checked)}
                className="accent-emerald-600 h-4 w-4"
              />
            </label>
            <label className="flex items-center justify-between text-sm">
              <span>Only admins can edit info</span>
              <input
                type="checkbox"
                checked={group.only_admins_edit}
                onChange={(e) => toggleSetting('only_admins_edit', e.target.checked)}
                className="accent-emerald-600 h-4 w-4"
              />
            </label>
          </div>
        )}

        {isAdmin && (
          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h5 className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5" /> Invite Link
            </h5>
            {inviteUrl ? (
              <div className="space-y-2">
                <div className="text-[11px] font-mono break-all p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950">
                  {inviteUrl}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(inviteUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="flex-1 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    onClick={async () => {
                      await apiRequest(`/api/groups/${groupId}/invite/rotate`, { method: 'POST' });
                      await loadGroup();
                    }}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Rotate
                  </button>
                  <button
                    onClick={async () => {
                      await apiRequest(`/api/groups/${groupId}/invite/revoke`, { method: 'POST' });
                      await loadGroup();
                    }}
                    className="h-8 px-2.5 rounded-lg text-red-600 border border-red-200 dark:border-red-900 text-xs"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={async () => {
                  await apiRequest(`/api/groups/${groupId}/invite/rotate`, { method: 'POST' });
                  await loadGroup();
                }}
                className="w-full h-9 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 text-xs font-medium"
              >
                Generate New 7-Day Invite Link
              </button>
            )}
          </div>
        )}

        <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-semibold text-slate-500">Members</h5>
          </div>

          {isAdmin && addableContacts.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={addUserId}
                onChange={(e) => setAddUserId(e.target.value)}
                className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              >
                <option value="">Add contact to group...</option>
                {addableContacts.map((c) => (
                  <option key={c.contact_user_id} value={c.contact_user_id}>
                    {c.profile.display_name}
                  </option>
                ))}
              </select>
              <button
                disabled={!addUserId}
                onClick={async () => {
                  if (!addUserId) return;
                  await apiRequest(`/api/groups/${groupId}/members`, {
                    method: 'POST',
                    body: JSON.stringify({ user_ids: [addUserId] }),
                  });
                  setAddUserId('');
                  await loadGroup();
                }}
                className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          )}

          <div className="space-y-2">
            {(group.members || []).map((m) => (
              <div key={m.user_id} className="flex items-center justify-between gap-2 py-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar src={m.profile.avatar_url} name={m.profile.display_name} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{m.profile.display_name}</p>
                    <p className="text-[11px] text-slate-500 capitalize">{m.role}</p>
                  </div>
                </div>
                {isAdmin && m.user_id !== currentUserId && m.role !== 'owner' && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={async () => {
                        await apiRequest(`/api/groups/${groupId}/members/${m.user_id}/role`, {
                          method: 'PATCH',
                          body: JSON.stringify({ role: m.role === 'admin' ? 'member' : 'admin' }),
                        });
                        await loadGroup();
                      }}
                      title={m.role === 'admin' ? 'Demote to member' : 'Promote to admin'}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                    >
                      <Shield className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={async () => {
                        await apiRequest(`/api/groups/${groupId}/members/${m.user_id}`, {
                          method: 'DELETE',
                        });
                        await loadGroup();
                      }}
                      title="Remove member"
                      className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ForwardModal({
  conversations,
  onForwardTo,
  onClose,
}: {
  conversations: ConversationSummary[];
  onForwardTo: (conversationId: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold">Forward Message</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {conversations.map((c) => {
            const title = c.type === 'group' ? c.group?.name || 'Group' : c.peer?.display_name || 'User';
            return (
              <button
                key={c.id}
                onClick={() => onForwardTo(c.id)}
                className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg"
              >
                <Avatar src={c.type === 'group' ? c.group?.avatar_url : c.peer?.avatar_url} name={title} size="sm" />
                <span className="text-sm font-medium truncate">{title}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function MessageInfoModal({
  message,
  onClose,
}: {
  message: ChatMessage;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold">Message Delivery Info</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {(message.receipts || []).length === 0 ? (
            <p className="text-xs text-slate-500">No recipient receipt logs yet.</p>
          ) : (
            (message.receipts || []).map((r) => (
              <div
                key={r.user_id}
                className="flex items-center justify-between text-xs py-2 border-b border-slate-100 dark:border-slate-800"
              >
                <span className="font-mono text-slate-600 dark:text-slate-300">{r.user_id.slice(0, 8)}...</span>
                <span className="capitalize font-medium text-emerald-700 dark:text-emerald-400">
                  {r.status}
                  {r.read_at
                    ? ` · ${new Date(r.read_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : r.delivered_at
                      ? ` · ${new Date(r.delivered_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : ''}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
