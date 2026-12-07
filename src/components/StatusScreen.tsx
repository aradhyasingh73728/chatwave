import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Image as ImageIcon,
  Plus,
  Send,
  Trash2,
  Type,
  Users,
  X,
} from 'lucide-react';
import type { ContactItem, Profile, StatusItem, StatusPrivacyMode } from '../../shared/types';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { compressImageFile, formatBytes, uploadFormDataWithProgress } from '../lib/mediaUpload';
import { subscribeSocketReady } from '../lib/socket';
import { Avatar } from './BrandLogo';

const BG_PALETTE = ['#059669', '#EC4899', '#7C3AED', '#0369A1', '#B45309', '#9F1239'];
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
const STORY_DURATION_MS = 5500;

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
  const { showError, showSuccess } = useToast();
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState<'text' | 'media'>('text');
  const [textContent, setTextContent] = useState('');
  const [bgColor, setBgColor] = useState(BG_PALETTE[0]);
  const [privacyMode, setPrivacyMode] = useState<StatusPrivacyMode>('contacts');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadStage, setUploadStage] = useState<'preparing' | 'uploading' | 'publishing' | null>(null);
  const [uploadPercent, setUploadPercent] = useState(0);

  const [viewerQueue, setViewerQueue] = useState<StatusItem[]>([]);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [storyProgress, setStoryProgress] = useState(0);
  const [paused, setPaused] = useState(false);

  const uploadAbortRef = useRef<AbortController | null>(null);
  const publishingRef = useRef(false);

  const linkedContacts = useMemo(
    () =>
      contacts.filter(
        (c): c is ContactItem & { contact_user_id: string } =>
          Boolean(c.contact_user_id && c.profile)
      ),
    [contacts]
  );

  useEffect(() => {
    if (!mediaFile) {
      setMediaPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(mediaFile);
    setMediaPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [mediaFile]);

  const loadStatuses = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiRequest<{ statuses: StatusItem[] }>('/api/statuses');
        setStatuses(res.statuses);
      } catch (err) {
        if (!silent) {
          showError(err, 'Could not load status updates right now.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [showError]
  );

  useEffect(() => {
    void loadStatuses(false);
  }, [loadStatuses]);

  // Real-time status updates over Socket.IO
  useEffect(() => {
    let boundSocket: ReturnType<typeof subscribeSocketReady> | null = null;
    let currentSocket: Parameters<Parameters<typeof subscribeSocketReady>[0]>[0] | null = null;

    const refresh = () => {
      void loadStatuses(true);
    };

    boundSocket = subscribeSocketReady((socket) => {
      if (currentSocket === socket) return;
      if (currentSocket) {
        currentSocket.off('status:new', refresh);
        currentSocket.off('status:deleted', refresh);
        currentSocket.off('status:viewed', refresh);
      }
      currentSocket = socket;
      socket.on('status:new', refresh);
      socket.on('status:deleted', refresh);
      socket.on('status:viewed', refresh);
    });

    return () => {
      boundSocket?.();
      if (currentSocket) {
        currentSocket.off('status:new', refresh);
        currentSocket.off('status:deleted', refresh);
        currentSocket.off('status:viewed', refresh);
      }
    };
  }, [loadStatuses]);

  const viewing = viewerQueue[viewerIndex] || null;

  const markViewed = useCallback(
    (st: StatusItem) => {
      if (st.user_id === currentUser.id) return;
      apiRequest(`/api/statuses/${st.id}/view`, { method: 'POST' })
        .then(() => {
          setStatuses((prev) =>
            prev.map((item) => (item.id === st.id ? { ...item, viewed_by_me: true } : item))
          );
        })
        .catch(() => undefined);
    },
    [currentUser.id]
  );

  useEffect(() => {
    if (!viewing) return;
    markViewed(viewing);
  }, [markViewed, viewing]);

  // Auto-advance timer for text and image statuses
  useEffect(() => {
    if (!viewing || paused || viewing.type === 'video') return;
    setStoryProgress(0);
    const startedAt = Date.now();
    const interval = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - startedAt) / STORY_DURATION_MS) * 100);
      setStoryProgress(pct);
      if (pct >= 100) {
        clearInterval(interval);
        setViewerIndex((idx) => {
          if (idx + 1 < viewerQueue.length) {
            return idx + 1;
          }
          setViewerQueue([]);
          return 0;
        });
      }
    }, 60);

    return () => clearInterval(interval);
  }, [paused, viewerIndex, viewerQueue.length, viewing]);

  const handleToggleContactChoice = (uid: string) => {
    setSelectedContactIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const resetCreateForm = () => {
    setTextContent('');
    setMediaFile(null);
    setUploadStage(null);
    setUploadPercent(0);
    setSelectedContactIds([]);
    setPrivacyMode('contacts');
    setCreating(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishingRef.current) return;

    if (mode === 'text' && !textContent.trim()) {
      showError('Please write something for your status.');
      return;
    }
    if (mode === 'media' && !mediaFile) {
      showError('Please select a photo or video to upload.');
      return;
    }
    if (mode === 'media' && mediaFile && mediaFile.type.startsWith('video/') && mediaFile.size > MAX_VIDEO_BYTES) {
      showError('Status video must be under 30 MB.');
      return;
    }
    if (privacyMode === 'only' && selectedContactIds.length === 0) {
      showError('Please choose at least one contact for "Only share with".');
      return;
    }

    publishingRef.current = true;
    setBusy(true);
    setUploadPercent(0);
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      let mediaPath: string | null = null;
      let mimeType: string | null = null;
      let type: 'text' | 'image' | 'video' = 'text';

      if (mode === 'media' && mediaFile) {
        setUploadStage('preparing');
        const preparedFile = mediaFile.type.startsWith('image/')
          ? await compressImageFile(mediaFile, { maxDimension: 1600, quality: 0.85 })
          : mediaFile;

        if (controller.signal.aborted) {
          throw new DOMException('Cancelled', 'AbortError');
        }

        setUploadStage('uploading');
        const fd = new FormData();
        fd.append('file', preparedFile, preparedFile.name);
        fd.append('bucket', 'status-media');

        const up = await uploadFormDataWithProgress<{
          attachment: { storage_path: string; mime_type: string };
        }>('/api/media/upload', fd, {
          signal: controller.signal,
          onProgress: (pct) => setUploadPercent(pct),
        });

        mediaPath = up.attachment.storage_path;
        mimeType = up.attachment.mime_type || preparedFile.type;
        type = preparedFile.type.startsWith('video/') ? 'video' : 'image';
      }

      setUploadStage('publishing');
      await apiRequest('/api/statuses', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          type,
          text_content: textContent.trim() || null,
          background_color: bgColor,
          media_path: mediaPath,
          mime_type: mimeType,
          privacy_mode: privacyMode,
          allowed_user_ids: privacyMode === 'only' ? selectedContactIds : [],
          excluded_user_ids: privacyMode === 'except' ? selectedContactIds : [],
        }),
      });

      resetCreateForm();
      showSuccess('Status published!');
      await loadStatuses(true);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        showError(err, 'Could not publish status. Please try again.');
      }
    } finally {
      uploadAbortRef.current = null;
      publishingRef.current = false;
      setBusy(false);
      setUploadStage(null);
    }
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleDeleteStatus = async (statusId: string) => {
    try {
      await apiRequest(`/api/statuses/${statusId}`, { method: 'DELETE' });
      setStatuses((prev) => prev.filter((s) => s.id !== statusId));
      setViewerQueue((prev) => prev.filter((s) => s.id !== statusId));
      showSuccess('Status deleted.');
    } catch (err) {
      showError(err, 'Unable to delete status.');
    }
  };

  const openViewerForItem = (st: StatusItem) => {
    const ownerGroup = statuses
      .filter((item) => item.user_id === st.user_id)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const idx = Math.max(0, ownerGroup.findIndex((item) => item.id === st.id));
    setStoryProgress(0);
    setPaused(false);
    setViewerQueue(ownerGroup.length > 0 ? ownerGroup : [st]);
    setViewerIndex(idx);
  };

  const stepViewer = (delta: number) => {
    setStoryProgress(0);
    const next = viewerIndex + delta;
    if (next < 0) {
      setViewerIndex(0);
      return;
    }
    if (next >= viewerQueue.length) {
      setViewerQueue([]);
      setViewerIndex(0);
      return;
    }
    setViewerIndex(next);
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
                    onClick={() => openViewerForItem(st)}
                    className="flex items-center gap-3 text-left flex-1 min-w-0"
                  >
                    <div
                      className="w-11 h-11 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 ring-2 ring-[var(--cw-accent)] ring-offset-2 overflow-hidden"
                      style={{ backgroundColor: st.background_color || '#059669' }}
                    >
                      {st.type === 'image' && st.media_url ? (
                        <img src={st.media_url} alt="" className="w-full h-full object-cover" />
                      ) : st.type === 'text' ? (
                        'Aa'
                      ) : (
                        st.type.toUpperCase()
                      )}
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
                    onClick={() => void handleDeleteStatus(st.id)}
                    className="p-2 text-red-500 hover:bg-red-500/10 rounded-lg"
                    title="Delete status"
                    aria-label="Delete status"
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
                  onClick={() => openViewerForItem(st)}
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
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate text-[var(--cw-text)]">
                      {st.author?.display_name}
                    </p>
                    <p className="text-xs text-[var(--cw-text-muted)] truncate">
                      {st.text_content || (st.type === 'image' ? 'Photo update' : 'Video update')}
                    </p>
                  </div>
                  <span className="text-xs text-[var(--cw-text-muted)] font-mono tabular-nums shrink-0">
                    {new Date(st.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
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
                onClick={() => {
                  if (busy) handleCancelUpload();
                  else resetCreateForm();
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)]"
                aria-label="Close new status modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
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
                disabled={busy}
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
                  <label className="block w-full cursor-pointer rounded-xl border border-dashed border-[var(--cw-border)] bg-[var(--cw-surface-2)] p-4 text-center hover:border-[var(--cw-accent)] transition-colors">
                    <input
                      type="file"
                      accept="image/*,video/mp4,video/webm"
                      disabled={busy}
                      onChange={(e) => setMediaFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                    <span className="text-xs font-medium text-[var(--cw-text)]">
                      {mediaFile
                        ? `${mediaFile.name} (${formatBytes(mediaFile.size)})`
                        : 'Tap to choose a photo or video (max 30 MB)'}
                    </span>
                  </label>

                  {mediaFile && mediaPreviewUrl && (
                    <div className="relative rounded-xl overflow-hidden bg-black/90 border border-[var(--cw-border)] max-h-52 flex items-center justify-center">
                      {mediaFile.type.startsWith('video/') ? (
                        <video src={mediaPreviewUrl} controls playsInline className="max-h-52 w-full object-contain" />
                      ) : (
                        <img src={mediaPreviewUrl} alt="Preview" className="max-h-52 w-full object-contain" />
                      )}
                      {!busy && (
                        <button
                          type="button"
                          onClick={() => setMediaFile(null)}
                          className="absolute top-2 right-2 p-1 rounded-full bg-black/60 text-white"
                          aria-label="Remove media"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  <input
                    type="text"
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    placeholder="Add a caption (optional)"
                    disabled={busy}
                    className="w-full h-10 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
                  />
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--cw-text)]">Privacy</label>
                <select
                  value={privacyMode}
                  disabled={busy}
                  onChange={(e) => {
                    const next = e.target.value as StatusPrivacyMode;
                    setPrivacyMode(next);
                    setSelectedContactIds([]);
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
                >
                  <option value="contacts">My Contacts</option>
                  <option value="except">Contacts Except...</option>
                  <option value="only">Only Share With...</option>
                </select>

                {(privacyMode === 'except' || privacyMode === 'only') && (
                  <div className="rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--cw-text)] flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[var(--cw-accent)]" />
                        {privacyMode === 'except'
                          ? `Hide from (${selectedContactIds.length})`
                          : `Share only with (${selectedContactIds.length})`}
                      </span>
                      {linkedContacts.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedContactIds((prev) =>
                              prev.length === linkedContacts.length
                                ? []
                                : linkedContacts.map((c) => c.contact_user_id)
                            )
                          }
                          className="text-[11px] font-medium text-[var(--cw-accent-text)] hover:underline"
                        >
                          {selectedContactIds.length === linkedContacts.length ? 'Clear all' : 'Select all'}
                        </button>
                      )}
                    </div>

                    {linkedContacts.length === 0 ? (
                      <p className="text-[11px] text-[var(--cw-text-muted)]">
                        No registered ChatWave contacts available.
                      </p>
                    ) : (
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {linkedContacts.map((c) => {
                          const checked = selectedContactIds.includes(c.contact_user_id);
                          const label = c.alias_name || c.profile?.display_name || 'Contact';
                          return (
                            <label
                              key={c.id}
                              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--cw-surface)] cursor-pointer text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Avatar src={c.profile?.avatar_url} name={label} size="sm" />
                                <span className="truncate text-[var(--cw-text)]">{label}</span>
                              </div>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleContactChoice(c.contact_user_id)}
                                className="rounded border-[var(--cw-border)] accent-[var(--cw-accent)]"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {uploadStage && (
                <div className="p-3 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--cw-text)]">
                    <span>
                      {uploadStage === 'preparing'
                        ? 'Optimizing media...'
                        : uploadStage === 'uploading'
                          ? `Uploading... ${uploadPercent}%`
                          : 'Publishing status...'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelUpload}
                      className="text-red-500 font-medium hover:underline"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--cw-border)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--cw-accent)] transition-all duration-150"
                      style={{
                        width: `${
                          uploadStage === 'preparing'
                            ? 15
                            : uploadStage === 'uploading'
                              ? Math.max(15, uploadPercent)
                              : 100
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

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
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          className="fixed inset-0 z-50 flex flex-col justify-between p-4 sm:p-6 pt-safe pb-safe text-white select-none"
          style={{
            backgroundColor:
              viewing.type === 'text' ? viewing.background_color || '#059669' : '#09090b',
          }}
        >
          {/* Segmented Progress Bars */}
          <div className="space-y-3 relative z-20">
            <div className="flex items-center gap-1.5">
              {viewerQueue.map((item, idx) => (
                <div key={item.id} className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-75"
                    style={{
                      width:
                        idx < viewerIndex
                          ? '100%'
                          : idx > viewerIndex
                            ? '0%'
                            : `${viewing.type === 'video' ? storyProgress : storyProgress}%`,
                    }}
                  />
                </div>
              ))}
            </div>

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
              <div className="flex items-center gap-2">
                {viewing.user_id === currentUser.id && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteStatus(viewing.id)}
                    className="p-2 rounded-full bg-black/30 hover:bg-red-600/80"
                    title="Delete status"
                    aria-label="Delete status"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewerQueue([])}
                  className="p-2 rounded-full bg-black/30 hover:bg-black/50"
                  aria-label="Close status viewer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>

          <div className="relative flex-1 flex flex-col items-center justify-center my-6 text-center">
            {viewerIndex > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepViewer(-1);
                }}
                aria-label="Previous status"
                className="absolute left-0 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/35 hover:bg-black/55"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {viewerIndex + 1 < viewerQueue.length && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepViewer(1);
                }}
                aria-label="Next status"
                className="absolute right-0 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/35 hover:bg-black/55"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            {viewing.type === 'image' && viewing.media_url && (
              <img
                src={viewing.media_url}
                alt="Status"
                className="max-h-[68vh] rounded-2xl object-contain"
              />
            )}
            {viewing.type === 'video' && viewing.media_url && (
              <video
                src={viewing.media_url}
                controls
                autoPlay
                playsInline
                onTimeUpdate={(e) => {
                  const vid = e.currentTarget;
                  if (vid.duration > 0) {
                    setStoryProgress(Math.min(100, (vid.currentTime / vid.duration) * 100));
                  }
                }}
                onEnded={() => stepViewer(1)}
                className="max-h-[68vh] rounded-2xl"
              />
            )}
            {viewing.text_content && (
              <p className="text-xl sm:text-3xl font-display font-bold max-w-xl leading-snug mt-4 px-8">
                {viewing.text_content}
              </p>
            )}
          </div>

          {viewing.user_id === currentUser.id ? (
            <div className="bg-black/35 rounded-2xl p-4 max-w-md mx-auto w-full space-y-2 max-h-40 overflow-y-auto">
              <p className="text-xs font-semibold flex items-center gap-1.5">
                <Eye className="w-4 h-4" /> Viewed by {viewing.views_count || 0}
              </p>
              {(viewing.viewers || []).length === 0 ? (
                <p className="text-xs text-white/65">No views yet.</p>
              ) : (
                (viewing.viewers || []).map((v) => (
                  <div key={v.viewer_id} className="flex items-center justify-between text-xs">
                    <span>{v.profile?.display_name || 'Contact'}</span>
                    <span className="text-white/75">{v.reaction || 'Viewed'}</span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-3 relative z-20">
              {['❤️', '😂', '🔥', '👏'].map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/statuses/${viewing.id}/view`, {
                        method: 'POST',
                        body: JSON.stringify({ reaction: em }),
                      });
                      showSuccess(`Sent ${em} reaction`);
                      stepViewer(1);
                    } catch (err) {
                      showError(err, 'Could not send reaction.');
                    }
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
                  setViewerQueue([]);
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
