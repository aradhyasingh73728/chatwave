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

  const linkableContacts = contacts.filter(
    (c): c is ContactItem & { contact_user_id: string } => Boolean(c.contact_user_id && c.profile)
  );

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
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-[var(--cw-text)]">New Group</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && <p className="text-xs text-red-500">{error}</p>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">Group Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Design & Product Team"
              required
              className="w-full h-10 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Purpose and topics for this group"
              className="w-full p-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
              Group Photo (optional)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
              className="text-xs text-[var(--cw-text-muted)]"
            />
          </div>

          <div>
            <p className="text-xs font-medium text-[var(--cw-text)] mb-2">
              Select Members ({selectedIds.length} selected)
            </p>
            <div className="max-h-48 overflow-y-auto border border-[var(--cw-border)] rounded-xl divide-y divide-[var(--cw-border)]">
              {linkableContacts.length === 0 ? (
                <p className="p-3 text-xs text-[var(--cw-text-muted)]">
                  Add registered ChatWave contacts first before creating a group.
                </p>
              ) : (
                linkableContacts.map((c) => {
                  const checked = selectedIds.includes(c.contact_user_id);
                  const label = c.alias_name || c.profile?.display_name || 'User';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleMember(c.contact_user_id)}
                      className="w-full px-3 py-2.5 flex items-center justify-between text-left hover:bg-[var(--cw-surface-hover)]"
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar src={c.profile?.avatar_url} name={label} size="sm" />
                        <span className="text-sm text-[var(--cw-text)]">{label}</span>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                          checked
                            ? 'bg-[var(--cw-accent)] border-transparent text-[var(--cw-on-accent)]'
                            : 'border-[var(--cw-border)]'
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
            className="w-full h-10 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-sm font-semibold disabled:opacity-50"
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
  onViewPhoto,
}: {
  groupId: string;
  currentUserId: string;
  contacts: ContactItem[];
  onClose: () => void;
  onUpdated: () => void;
  onViewPhoto?: (payload: { src: string | null | undefined; name: string; subtitle?: string }) => void;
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
    void loadGroup();
  }, [groupId]);

  if (!group) {
    return (
      <div className="fixed inset-0 z-40 sm:static sm:z-auto w-full sm:w-96 border-l border-[var(--cw-border)] bg-[var(--cw-surface)] p-6 pt-safe">
        <p className="text-sm text-[var(--cw-text-muted)]">Loading group info...</p>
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
  const addableContacts = contacts.filter(
    (c): c is ContactItem & { contact_user_id: string } =>
      Boolean(c.contact_user_id && c.profile && !existingIds.has(c.contact_user_id))
  );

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
    <div className="fixed inset-0 z-40 sm:static sm:z-auto w-full sm:w-96 border-l border-[var(--cw-border)] bg-[var(--cw-surface)] flex flex-col h-full overflow-y-auto pt-safe pb-safe">
      <div className="p-4 border-b border-[var(--cw-border)] flex items-center justify-between">
        <h3 className="font-display font-bold text-[var(--cw-text)]">Group Info</h3>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-lg hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <Avatar
            src={group.avatar_url}
            name={group.name}
            size="xl"
            onClick={() =>
              onViewPhoto?.({
                src: group.avatar_url,
                name: group.name,
                subtitle: `${(group.members || []).length} members`,
              })
            }
          />
          <h4 className="font-display text-lg font-bold text-[var(--cw-text)]">{group.name}</h4>
          <p className="text-xs text-[var(--cw-text-muted)]">
            Group · {(group.members || []).length} members
          </p>
        </div>

        {isAdmin ? (
          <div className="space-y-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
            />
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-xs text-[var(--cw-text)]"
            />
            <button
              type="button"
              onClick={() => void saveMeta()}
              className="w-full h-9 rounded-lg bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold"
            >
              Save Group Details
            </button>
          </div>
        ) : (
          group.description && (
            <p className="text-sm text-[var(--cw-text-muted)]">{group.description}</p>
          )
        )}

        {isAdmin && (
          <div className="space-y-2.5 pt-2 border-t border-[var(--cw-border)]">
            <h5 className="text-xs font-semibold text-[var(--cw-text-muted)]">Group Permissions</h5>
            <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
              <span>Only admins can send messages</span>
              <input
                type="checkbox"
                checked={group.only_admins_message}
                onChange={(e) => void toggleSetting('only_admins_message', e.target.checked)}
                className="accent-[var(--cw-accent)] h-4 w-4"
              />
            </label>
            <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
              <span>Only admins can edit info</span>
              <input
                type="checkbox"
                checked={group.only_admins_edit}
                onChange={(e) => void toggleSetting('only_admins_edit', e.target.checked)}
                className="accent-[var(--cw-accent)] h-4 w-4"
              />
            </label>
          </div>
        )}

        {isAdmin && (
          <div className="space-y-2.5 pt-2 border-t border-[var(--cw-border)]">
            <h5 className="text-xs font-semibold text-[var(--cw-text-muted)] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5" /> Invite Link
            </h5>
            {inviteUrl ? (
              <div className="space-y-2">
                <div className="text-[11px] font-mono break-all p-2.5 rounded-lg bg-[var(--cw-surface-2)] text-[var(--cw-text)]">
                  {inviteUrl}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(inviteUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="flex-1 h-8 rounded-lg border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] inline-flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/groups/${groupId}/invite/rotate`, { method: 'POST' });
                      await loadGroup();
                    }}
                    className="h-8 px-2.5 rounded-lg border border-[var(--cw-border)] text-xs text-[var(--cw-text)] inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Rotate
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/groups/${groupId}/invite/revoke`, { method: 'POST' });
                      await loadGroup();
                    }}
                    className="h-8 px-2.5 rounded-lg text-red-500 border border-red-500/30 text-xs"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await apiRequest(`/api/groups/${groupId}/invite/rotate`, { method: 'POST' });
                  await loadGroup();
                }}
                className="w-full h-9 rounded-lg border border-[var(--cw-accent)] text-[var(--cw-accent-text)] text-xs font-medium"
              >
                Generate New 7-Day Invite Link
              </button>
            )}
          </div>
        )}

        <div className="space-y-3 pt-2 border-t border-[var(--cw-border)]">
          <h5 className="text-xs font-semibold text-[var(--cw-text-muted)]">Members</h5>

          {isAdmin && addableContacts.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={addUserId}
                onChange={(e) => setAddUserId(e.target.value)}
                className="flex-1 h-9 px-2.5 rounded-lg border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-xs text-[var(--cw-text)]"
              >
                <option value="">Add contact to group...</option>
                {addableContacts.map((c) => (
                  <option key={c.contact_user_id} value={c.contact_user_id}>
                    {c.alias_name || c.profile?.display_name}
                  </option>
                ))}
              </select>
              <button
                type="button"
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
                className="h-9 px-3 rounded-lg bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          )}

          <div className="space-y-2">
            {(group.members || []).map((m) => (
              <div key={m.user_id} className="flex items-center justify-between gap-2 py-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar
                    src={m.profile.avatar_url}
                    name={m.profile.display_name}
                    size="sm"
                    onClick={() =>
                      onViewPhoto?.({
                        src: m.profile.avatar_url,
                        name: m.profile.display_name,
                        subtitle: m.profile.phone_number || undefined,
                      })
                    }
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate text-[var(--cw-text)]">
                      {m.profile.display_name}
                    </p>
                    <p className="text-[11px] text-[var(--cw-text-muted)] capitalize">{m.role}</p>
                  </div>
                </div>
                {isAdmin && m.user_id !== currentUserId && m.role !== 'owner' && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/groups/${groupId}/members/${m.user_id}/role`, {
                          method: 'PATCH',
                          body: JSON.stringify({ role: m.role === 'admin' ? 'member' : 'admin' }),
                        });
                        await loadGroup();
                      }}
                      title={m.role === 'admin' ? 'Demote to member' : 'Promote to admin'}
                      className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)]"
                    >
                      <Shield className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/groups/${groupId}/members/${m.user_id}`, {
                          method: 'DELETE',
                        });
                        await loadGroup();
                      }}
                      title="Remove member"
                      className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-500"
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
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-[var(--cw-text)]">Forward Message</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-[var(--cw-border)]">
          {conversations.map((c) => {
            const title = c.type === 'group' ? c.group?.name || 'Group' : c.peer?.display_name || 'User';
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onForwardTo(c.id)}
                className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-[var(--cw-surface-hover)] rounded-lg"
              >
                <Avatar
                  src={c.type === 'group' ? c.group?.avatar_url : c.peer?.avatar_url}
                  name={title}
                  size="sm"
                />
                <span className="text-sm font-medium truncate text-[var(--cw-text)]">{title}</span>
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
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-[var(--cw-text)]">Message Delivery Info</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {(message.receipts || []).length === 0 ? (
            <p className="text-xs text-[var(--cw-text-muted)]">No recipient receipt logs yet.</p>
          ) : (
            (message.receipts || []).map((r) => (
              <div
                key={r.user_id}
                className="flex items-center justify-between text-xs py-2 border-b border-[var(--cw-border)]"
              >
                <span className="font-mono text-[var(--cw-text-muted)]">{r.user_id.slice(0, 8)}...</span>
                <span className="capitalize font-medium text-[var(--cw-accent-text)]">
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
