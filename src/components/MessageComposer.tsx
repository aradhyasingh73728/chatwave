import React, { useEffect, useRef, useState } from 'react';
import { Mic, Paperclip, Send, Smile, Square, X } from 'lucide-react';
import type { ChatMessage } from '../../shared/types';
import { getChatSocket } from '../lib/socket';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '✨', '💚', '🚀'];

export interface MessageComposerProps {
  conversationId: string;
  replyTo: ChatMessage | null;
  replyPreviewText: string;
  editingMsg: { id: string; text: string } | null;
  uploadingMedia: boolean;
  recording: boolean;
  recordSeconds: number;
  onSendText: (text: string) => void;
  onSaveEdit: (messageId: string, text: string) => Promise<boolean>;
  onCancelContext: () => void;
  onPickAttachment: () => Promise<boolean>;
  onUploadFile: (file: File) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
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
  recording,
  recordSeconds,
  onSendText,
  onSaveEdit,
  onCancelContext,
  onPickAttachment,
  onUploadFile,
  onStartRecording,
  onStopRecording,
}: MessageComposerProps) {
  const [draft, setDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
    prevEditingIdRef.current = null;
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, [conversationId]);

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

  const hasDraft = Boolean(draft.trim());

  return (
    <>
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
          onClick={async () => {
            const handled = await onPickAttachment();
            if (!handled && !recording) {
              fileInputRef.current?.click();
            }
          }}
          aria-label="Attach media or document"
          className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)] shrink-0"
        >
          <Paperclip className="w-5 h-5" />
        </button>

        {recording ? (
          <div className="flex-1 h-11 px-4 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-between text-sm text-red-500">
            <span className="font-mono tabular-nums">Recording voice note... {recordSeconds}s</span>
            <button
              type="button"
              onClick={onStopRecording}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-600 text-white text-xs font-medium"
            >
              <Square className="w-3 h-3 fill-white" /> Send
            </button>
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
              placeholder="Write a message..."
              className="flex-1 min-w-0 h-11 px-3.5 sm:px-4 rounded-xl bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] focus:border-[var(--cw-accent)] text-sm text-[var(--cw-text)] placeholder:text-[var(--cw-text-muted)] focus:outline-none"
            />
            <button
              key="composer-primary-action"
              type={hasDraft ? 'submit' : 'button'}
              tabIndex={-1}
              disabled={uploadingMedia}
              onPointerDown={preventFocusLoss}
              onMouseDown={preventFocusLoss}
              onClick={hasDraft ? undefined : onStartRecording}
              aria-label={hasDraft ? 'Send message' : 'Record voice note'}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
            >
              {hasDraft ? <Send className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          </>
        )}
      </form>
    </>
  );
});
