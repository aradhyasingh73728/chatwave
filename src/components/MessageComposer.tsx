import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Mic,
  Paperclip,
  Pause,
  Play,
  Send,
  Smile,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatMessage } from '../../shared/types';
import { formatBytes, formatDurationClock } from '../lib/mediaUpload';
import { getChatSocket } from '../lib/socket';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '✨', '💚', '🚀'];

export interface StagedAttachmentItem {
  file: File;
  previewUrl: string | null;
  kind: 'image' | 'video' | 'audio' | 'document';
}

export interface MediaUploadProgressState {
  active: boolean;
  stage: 'preparing' | 'uploading' | 'sending';
  percent: number;
  fileName: string;
}

export interface VoicePreviewItem {
  file: File;
  url: string;
  durationSec: number;
}

export interface MessageComposerProps {
  conversationId: string;
  replyTo: ChatMessage | null;
  replyPreviewText: string;
  editingMsg: { id: string; text: string } | null;
  uploadingMedia: boolean;
  uploadState?: MediaUploadProgressState | null;
  stagedFile?: StagedAttachmentItem | null;
  voicePreview?: VoicePreviewItem | null;
  recording: boolean;
  recordSeconds: number;
  recordLevelBars?: number[];
  onSendText: (text: string) => void;
  onSaveEdit: (messageId: string, text: string) => Promise<boolean>;
  onCancelContext: () => void;
  onPickAttachment: () => Promise<boolean>;
  onUploadFile: (file: File) => void;
  onClearStagedFile?: () => void;
  onSendStagedFile?: (caption: string) => Promise<boolean>;
  onCancelUpload?: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onCancelRecording?: () => void;
  onDiscardVoicePreview?: () => void;
  onSendVoicePreview?: () => Promise<void>;
}

export function retainComposerFocus(input: HTMLInputElement | null): void {
  if (!input) return;
  if (typeof document !== 'undefined' && document.activeElement !== input) {
    input.focus({ preventScroll: true });
  }
}

export const MessageComposer = React.memo(function MessageComposer({
  conversationId,
  replyTo,
  replyPreviewText,
  editingMsg,
  uploadingMedia,
  uploadState,
  stagedFile,
  voicePreview,
  recording,
  recordSeconds,
  recordLevelBars = [],
  onSendText,
  onSaveEdit,
  onCancelContext,
  onPickAttachment,
  onUploadFile,
  onClearStagedFile,
  onSendStagedFile,
  onCancelUpload,
  onStartRecording,
  onStopRecording,
  onCancelRecording,
  onDiscardVoicePreview,
  onSendVoicePreview,
}: MessageComposerProps) {
  const [draft, setDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [playingVoicePreview, setPlayingVoicePreview] = useState(false);

  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevEditingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (editingMsg && editingMsg.id !== prevEditingIdRef.current) {
      prevEditingIdRef.current = editingMsg.id;
      setDraft(editingMsg.text);
      retainComposerFocus(composerInputRef.current);
    } else if (!editingMsg && prevEditingIdRef.current !== null) {
      prevEditingIdRef.current = null;
    }
  }, [editingMsg]);

  useEffect(() => {
    setDraft('');
    setShowEmojiPicker(false);
    setPlayingVoicePreview(false);
    prevEditingIdRef.current = null;
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, [conversationId]);

  useEffect(() => {
    setPlayingVoicePreview(false);
  }, [voicePreview?.url]);

  const preventFocusLoss = (e: React.PointerEvent | React.MouseEvent) => {
    e.preventDefault();
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    const socket = getChatSocket();
    if (!socket?.connected) return;
    socket.emit('typing:start', { conversationId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { conversationId });
    }, 1500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();

    if (stagedFile && onSendStagedFile) {
      const ok = await onSendStagedFile(text);
      if (ok) {
        setDraft('');
        setShowEmojiPicker(false);
      }
      retainComposerFocus(composerInputRef.current);
      return;
    }

    if (!text) {
      retainComposerFocus(composerInputRef.current);
      return;
    }

    if (editingMsg) {
      const ok = await onSaveEdit(editingMsg.id, text);
      if (ok) {
        setDraft('');
        setShowEmojiPicker(false);
      }
      retainComposerFocus(composerInputRef.current);
      return;
    }

    // Clear input synchronously and retain focus BEFORE async network work
    setDraft('');
    setShowEmojiPicker(false);
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    getChatSocket()?.emit('typing:stop', { conversationId });
    retainComposerFocus(composerInputRef.current);
    onSendText(text);
  };

  const toggleVoicePreviewPlayback = () => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (playingVoicePreview) {
      audio.pause();
      setPlayingVoicePreview(false);
    } else {
      void audio.play().then(() => setPlayingVoicePreview(true)).catch(() => undefined);
    }
  };

  const hasSendableInput = Boolean(draft.trim()) || Boolean(stagedFile);

  return (
    <>
      {uploadState?.active && (
        <div className="px-4 py-2.5 bg-[var(--cw-surface)] border-t border-[var(--cw-border)] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between text-xs">
            <span className="truncate font-medium text-[var(--cw-text)]">
              {uploadState.stage === 'preparing'
                ? `Encrypting ${uploadState.fileName}...`
                : uploadState.stage === 'uploading'
                  ? `Uploading ${uploadState.fileName} (${uploadState.percent}%)`
                  : `Delivering ${uploadState.fileName}...`}
            </span>
            {onCancelUpload && uploadState.stage !== 'sending' && (
              <button
                type="button"
                onClick={onCancelUpload}
                className="text-red-500 font-semibold hover:underline ml-2 shrink-0"
              >
                Cancel
              </button>
            )}
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--cw-surface-2)] overflow-hidden">
            <div
              className="h-full bg-[var(--cw-accent)] transition-all duration-150"
              style={{
                width: `${
                  uploadState.stage === 'preparing'
                    ? 15
                    : uploadState.stage === 'uploading'
                      ? Math.max(15, uploadState.percent)
                      : 100
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {stagedFile && !uploadState?.active && (
        <div className="px-4 py-2.5 bg-[var(--cw-surface)] border-t border-[var(--cw-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {stagedFile.kind === 'image' && stagedFile.previewUrl ? (
              <img
                src={stagedFile.previewUrl}
                alt={stagedFile.file.name}
                className="w-12 h-12 rounded-xl object-cover border border-[var(--cw-border)] shrink-0"
              />
            ) : stagedFile.kind === 'video' && stagedFile.previewUrl ? (
              <video
                src={stagedFile.previewUrl}
                className="w-12 h-12 rounded-xl object-cover border border-[var(--cw-border)] shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 text-[var(--cw-accent)]" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate text-[var(--cw-text)]">
                {stagedFile.file.name}
              </p>
              <p className="text-[11px] text-[var(--cw-text-muted)]">
                {formatBytes(stagedFile.file.size)} · Ready to send
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearStagedFile}
            aria-label="Remove attachment"
            className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {(replyTo || editingMsg) && (
        <div className="px-4 py-2 bg-[var(--cw-surface)] border-t border-[var(--cw-border)] flex items-center justify-between text-xs shrink-0">
          <div className="min-w-0">
            <p className="font-semibold" style={{ color: 'var(--cw-accent-text)' }}>
              {editingMsg
                ? 'Editing message'
                : `Replying to ${replyTo?.sender?.display_name || 'message'}`}
            </p>
            <p className="truncate text-[var(--cw-text-muted)]">
              {editingMsg ? editingMsg.text : replyPreviewText}
            </p>
          </div>
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={preventFocusLoss}
            onMouseDown={preventFocusLoss}
            onClick={() => {
              if (editingMsg) setDraft('');
              onCancelContext();
            }}
            className="p-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text-muted)]"
            aria-label="Cancel reply or edit"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showEmojiPicker && (
        <div className="px-4 py-2 bg-[var(--cw-surface)] border-t border-[var(--cw-border)] flex flex-wrap gap-2 shrink-0">
          {QUICK_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              tabIndex={-1}
              onPointerDown={preventFocusLoss}
              onMouseDown={preventFocusLoss}
              onClick={() => {
                setDraft((d) => d + em);
                retainComposerFocus(composerInputRef.current);
              }}
              className="text-xl hover:scale-110 transition-transform p-1"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-2.5 sm:p-3 bg-[var(--cw-surface)] border-t border-[var(--cw-border)] flex items-center gap-2 pb-safe shrink-0"
      >
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          accept="image/*,video/*,audio/*,application/pdf,.doc,.docx,.txt"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadFile(f);
            e.target.value = '';
          }}
        />

        {!recording && !voicePreview && (
          <>
            <button
              type="button"
              tabIndex={-1}
              onPointerDown={preventFocusLoss}
              onMouseDown={preventFocusLoss}
              onClick={() => {
                setShowEmojiPicker((v) => !v);
                retainComposerFocus(composerInputRef.current);
              }}
              aria-label="Emoji picker"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)] shrink-0"
            >
              <Smile className="w-5 h-5" />
            </button>

            <button
              type="button"
              disabled={uploadingMedia}
              onClick={async () => {
                const handled = await onPickAttachment();
                if (!handled && !recording) {
                  fileInputRef.current?.click();
                }
              }}
              aria-label="Attach media or document"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)] shrink-0 disabled:opacity-50"
            >
              <Paperclip className="w-5 h-5" />
            </button>
          </>
        )}

        {recording ? (
          <div className="flex-1 h-11 px-3 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-2 text-sm text-red-500">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
              <span className="font-mono tabular-nums text-xs font-semibold shrink-0">
                {formatDurationClock(recordSeconds)}
              </span>
              <div className="flex items-center gap-0.5 h-6 flex-1 max-w-[160px] overflow-hidden">
                {(recordLevelBars.length > 0 ? recordLevelBars : Array(16).fill(0.3)).map((lvl, i) => (
                  <span
                    key={i}
                    className="flex-1 rounded-full bg-red-500/80 transition-all duration-75"
                    style={{ height: `${Math.max(20, Math.round(lvl * 100))}%` }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onCancelRecording && (
                <button
                  type="button"
                  onClick={onCancelRecording}
                  aria-label="Discard recording"
                  className="p-2 rounded-lg hover:bg-red-500/15 text-red-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onStopRecording}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                <Square className="w-3 h-3 fill-white" /> Stop
              </button>
            </div>
          </div>
        ) : voicePreview ? (
          <div className="flex-1 h-11 px-3 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] flex items-center justify-between gap-2">
            <audio
              ref={previewAudioRef}
              src={voicePreview.url}
              onEnded={() => setPlayingVoicePreview(false)}
              className="hidden"
            />
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={toggleVoicePreviewPlayback}
                aria-label={playingVoicePreview ? 'Pause voice preview' : 'Play voice preview'}
                className="w-8 h-8 rounded-full bg-[var(--cw-accent)] text-[var(--cw-on-accent)] flex items-center justify-center shrink-0"
              >
                {playingVoicePreview ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </button>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--cw-text)]">Voice note ready</p>
                <p className="text-[10px] font-mono text-[var(--cw-text-muted)]">
                  {formatDurationClock(voicePreview.durationSec)} · {formatBytes(voicePreview.file.size)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={uploadingMedia}
                onClick={onDiscardVoicePreview}
                aria-label="Discard voice note"
                className="p-2 rounded-lg hover:bg-red-500/10 text-red-500"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={uploadingMedia}
                onClick={() => void onSendVoicePreview?.()}
                aria-label="Send voice note"
                className="min-h-[36px] px-3 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </div>
          </div>
        ) : (
          <>
            <input
              ref={composerInputRef}
              type="text"
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect="on"
              placeholder={stagedFile ? 'Add a caption...' : 'Write a message...'}
              className="flex-1 min-w-0 h-11 px-3.5 sm:px-4 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] focus:border-[var(--cw-accent)] text-sm text-[var(--cw-text)] placeholder:text-[var(--cw-text-muted)] focus:outline-none"
            />
            <button
              key="composer-primary-action"
              type={hasSendableInput ? 'submit' : 'button'}
              tabIndex={-1}
              disabled={uploadingMedia}
              onPointerDown={preventFocusLoss}
              onMouseDown={preventFocusLoss}
              onClick={hasSendableInput ? undefined : onStartRecording}
              aria-label={hasSendableInput ? 'Send message' : 'Record voice note'}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
            >
              {hasSendableInput ? <Send className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          </>
        )}
      </form>
    </>
  );
});
