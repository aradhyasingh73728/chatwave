import React, { useEffect, useState } from 'react';
import { Eye, Image as ImageIcon, Plus, Send, Trash2, Type, X } from 'lucide-react';
import type { ContactItem, Profile, StatusItem, StatusPrivacyMode } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { Avatar } from './BrandLogo';

const BG_PALETTE = ['#059669', '#EC4899', '#7C3AED', '#0369A1', '#B45309', '#9F1239'];

export function StatusScreen({
  currentUser,
  contacts,
  onReplyToUser,
  onViewPhoto,
}: {
  currentUser: Profile;
  contacts: ContactItem[];
  onReplyToUser: (userId: string) => void;
  onViewPhoto?: (payload: { src: string | null | undefined; name: string; subtitle?: string }) => void;
}) {
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState<'text' | 'media'>('text');
  const [textContent, setTextContent] = useState('');
  const [bgColor, setBgColor] = useState(BG_PALETTE[0]);
  const [privacyMode, setPrivacyMode] = useState<StatusPrivacyMode>('contacts');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [viewing, setViewing] = useState<StatusItem | null>(null);
  const [busy, setBusy] = useState(false);

  const loadStatuses = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ statuses: StatusItem[] }>('/api/statuses');
      setStatuses(res.statuses);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatuses();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      let mediaPath: string | null = null;
      let mimeType: string | null = null;
      let type: 'text' | 'image' | 'video' = 'text';

      if (mode === 'media' && mediaFile) {
        const fd = new FormData();
        fd.append('file', mediaFile);
        fd.append('bucket', 'status-media');
        const up = await apiRequest<{ attachment: { storage_path: string; mime_type: string } }>(
          '/api/media/upload',
          { method: 'POST', body: fd }
        );
        mediaPath = up.attachment.storage_path;
        mimeType = up.attachment.mime_type;
        type = mediaFile.type.startsWith('video/') ? 'video' : 'image';
      }

      const linkedIds = contacts
        .map((c) => c.contact_user_id)
        .filter((v): v is string => Boolean(v));

      await apiRequest('/api/statuses', {
        method: 'POST',
        body: JSON.stringify({
          type,
          text_content: textContent.trim() || null,
          background_color: bgColor,
          media_path: mediaPath,
          mime_type: mimeType,
          privacy_mode: privacyMode,
          allowed_user_ids: privacyMode === 'only' ? linkedIds : [],
        }),
      });

      setTextContent('');
      setMediaFile(null);
      setCreating(false);
      await loadStatuses();
    } finally {
      setBusy(false);
    }
  };

  const openViewer = async (st: StatusItem) => {
    setViewing(st);
    if (st.user_id !== currentUser.id) {
      await apiRequest(`/api/statuses/${st.id}/view`, { method: 'POST' }).catch(() => undefined);
      void loadStatuses();
    }
  };

  const myStatuses = statuses.filter((s) => s.user_id === currentUser.id);
  const contactStatuses = statuses.filter((s) => s.user_id !== currentUser.id);

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--cw-bg)] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-6 pb-16">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--cw-text)]">Status</h1>
            <p className="text-xs text-[var(--cw-text-muted)]">
              Updates expire automatically after 24 hours
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex items-center gap-2 px-4 min-h-[42px] rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" /> Add Status
          </button>
        </div>

        {/* My Statuses */}
        <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--cw-text)]">My Status</h2>
          {myStatuses.length === 0 ? (
            <p className="text-xs text-[var(--cw-text-muted)]">
              You have not posted any active status in the last 24 hours.
            </p>
          ) : (
            <div className="divide-y divide-[var(--cw-border)]">
              {myStatuses.map((st) => (
                <div key={st.id} className="py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void openViewer(st)}
                    className="flex items-center gap-3 text-left flex-1 min-w-0"
                  >
                    <div
                      className="w-11 h-11 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 ring-2 ring-[var(--cw-accent)] ring-offset-2"
                      style={{ backgroundColor: st.background_color || '#059669' }}
                    >
                      {st.type === 'text' ? 'Aa' : st.type.toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate text-[var(--cw-text)]">
                        {st.text_content || `${st.type} update`}
                      </p>
                      <p className="text-xs text-[var(--cw-text-muted)] font-mono tabular-nums">
                        {st.views_count || 0} views · Expires{' '}
                        {new Date(st.expires_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/statuses/${st.id}`, { method: 'DELETE' });
                      void loadStatuses();
                    }}
                    className="p-2 text-red-500 hover:bg-red-500/10 rounded-lg"
                    title="Delete status"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Contact Statuses */}
        <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--cw-text)]">Recent Updates</h2>
          {loading ? (
            <p className="text-xs text-[var(--cw-text-muted)]">Loading updates...</p>
          ) : contactStatuses.length === 0 ? (
            <p className="text-xs text-[var(--cw-text-muted)]">No recent updates from your contacts.</p>
          ) : (
            <div className="divide-y divide-[var(--cw-border)]">
              {contactStatuses.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => void openViewer(st)}
                  className="w-full py-3 flex items-center gap-3 text-left hover:bg-[var(--cw-surface-hover)] rounded-xl px-2"
                >
                  <div
                    className={`p-0.5 rounded-full ${
                      st.viewed_by_me ? 'ring-2 ring-[var(--cw-border)]' : 'ring-2 ring-[var(--cw-accent)]'
                    }`}
                  >
                    <Avatar
                      src={st.author?.avatar_url}
                      name={st.author?.display_name || 'Contact'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onViewPhoto?.({
                          src: st.author?.avatar_url,
                          name: st.author?.display_name || 'Contact',
                        });
                      }}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate text-[var(--cw-text)]">
                      {st.author?.display_name}
                    </p>
                    <p className="text-xs text-[var(--cw-text-muted)] font-mono tabular-nums">
                      {new Date(st.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Create Status Modal */}
      {creating && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-[var(--cw-text)]">New Status</h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMode('text')}
                className={`flex-1 py-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                  mode === 'text'
                    ? 'bg-[var(--cw-accent)] text-[var(--cw-on-accent)]'
                    : 'bg-[var(--cw-surface-2)] text-[var(--cw-text)]'
                }`}
              >
                <Type className="w-3.5 h-3.5" /> Text
              </button>
              <button
                type="button"
                onClick={() => setMode('media')}
                className={`flex-1 py-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                  mode === 'media'
                    ? 'bg-[var(--cw-accent)] text-[var(--cw-on-accent)]'
                    : 'bg-[var(--cw-surface-2)] text-[var(--cw-text)]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" /> Photo / Video
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              {mode === 'text' ? (
                <>
                  <textarea
                    rows={4}
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    placeholder="Share a 24-hour update..."
                    required
                    style={{ backgroundColor: bgColor }}
                    className="w-full p-4 rounded-2xl text-white placeholder:text-white/70 text-base font-medium focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    {BG_PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setBgColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-7 h-7 rounded-full ${
                          bgColor === c ? 'ring-2 ring-offset-2 ring-[var(--cw-text)]' : ''
                        }`}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <input
                    type="file"
                    accept="image/*,video/mp4,video/webm"
                    required
                    onChange={(e) => setMediaFile(e.target.files?.[0] || null)}
                    className="text-xs text-[var(--cw-text-muted)]"
                  />
                  <input
                    type="text"
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    placeholder="Add a caption (optional)"
                    className="w-full h-10 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">Privacy</label>
                <select
                  value={privacyMode}
                  onChange={(e) => setPrivacyMode(e.target.value as StatusPrivacyMode)}
                  className="w-full h-10 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
                >
                  <option value="contacts">My Contacts</option>
                  <option value="except">Contacts Except...</option>
                  <option value="only">Only Share With Contacts</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-sm font-semibold disabled:opacity-50"
              >
                {busy ? 'Publishing...' : 'Publish Status'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Story Viewer */}
      {viewing && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-between p-4 sm:p-6 pt-safe pb-safe text-white"
          style={{
            backgroundColor:
              viewing.type === 'text' ? viewing.background_color || '#059669' : '#09090b',
          }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Avatar src={viewing.author?.avatar_url} name={viewing.author?.display_name || 'User'} />
              <div>
                <p className="font-semibold text-sm">{viewing.author?.display_name || 'My Status'}</p>
                <p className="text-xs text-white/75 font-mono">
                  {new Date(viewing.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setViewing(null)}
              className="p-2 rounded-full bg-black/30 hover:bg-black/50"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center my-6 text-center">
            {viewing.type === 'image' && viewing.media_url && (
              <img
                src={viewing.media_url}
                alt="Status"
                className="max-h-[70vh] rounded-2xl object-contain"
              />
            )}
            {viewing.type === 'video' && viewing.media_url && (
              <video src={viewing.media_url} controls autoPlay className="max-h-[70vh] rounded-2xl" />
            )}
            {viewing.text_content && (
              <p className="text-2xl sm:text-3xl font-display font-bold max-w-xl leading-snug mt-4">
                {viewing.text_content}
              </p>
            )}
          </div>

          {viewing.user_id === currentUser.id ? (
            <div className="bg-black/30 rounded-2xl p-4 max-w-md mx-auto w-full space-y-2">
              <p className="text-xs font-semibold flex items-center gap-1.5">
                <Eye className="w-4 h-4" /> Viewed by {viewing.views_count || 0}
              </p>
              {(viewing.viewers || []).map((v) => (
                <div key={v.viewer_id} className="flex items-center justify-between text-xs">
                  <span>{v.profile?.display_name || v.viewer_id}</span>
                  <span>{v.reaction || ''}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-3">
              {['❤️', '😂', '🔥', '👏'].map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/statuses/${viewing.id}/view`, {
                      method: 'POST',
                      body: JSON.stringify({ reaction: em }),
                    });
                    setViewing(null);
                  }}
                  className="text-2xl bg-black/30 hover:bg-black/50 w-11 h-11 rounded-full flex items-center justify-center"
                >
                  {em}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  const uid = viewing.user_id;
                  setViewing(null);
                  onReplyToUser(uid);
                }}
                className="px-4 h-11 rounded-full bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-sm font-medium inline-flex items-center gap-2"
              >
                <Send className="w-4 h-4" /> Reply
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
