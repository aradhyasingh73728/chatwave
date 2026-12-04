import React, { useEffect, useRef, useState } from 'react';
import { Mic, Paperclip, Send, Smile, Square, X } from 'lucide-react';
import type { ChatMessage } from '../../shared/types';
import { getChatSocket } from '../lib/socket';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '✅', '💚', '🚀'];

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

  // Sync draft only when entering/exiting edit mode or switching conversations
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
      {/* Reply / Edit Banner */}
      {(replyTo || editingMsg) && (
        <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs shrink-0">
          <div className="min-w-0">
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">
              {editingMsg
                ? 'Editing message'
                : `Replying to ${replyTo?.sender?.display_name || 'message'}`}
            </p>
            <p className="truncate text-slate-500">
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
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cancel reply or edit"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Emoji Bar */}
      {showEmojiPicker && (
        <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 shrink-0">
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

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 pb-safe shrink-0"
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
          className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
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
          className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
        >
          <Paperclip className="w-5 h-5" />
        </button>

        {recording ? (
          <div className="flex-1 h-11 px-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between text-sm text-red-700 dark:text-red-300">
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
              placeholder="Write an encrypted message..."
              className="flex-1 min-w-0 h-11 px-3.5 sm:px-4 rounded-xl bg-slate-100 dark:bg-slate-950 border border-transparent focus:border-emerald-600 text-sm focus:outline-none"
            />
            {/* Persistent single DOM button node prevents focus drop & Android IME dismissal on draft clear */}
            <button
              key="composer-primary-action"
              type={hasDraft ? 'submit' : 'button'}
              tabIndex={-1}
              disabled={uploadingMedia}
              onPointerDown={preventFocusLoss}
              onMouseDown={preventFocusLoss}
              onClick={hasDraft ? undefined : onStartRecording}
              aria-label={hasDraft ? 'Send message' : 'Record voice note'}
              className="min-h-[42px] min-w-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
            >
              {hasDraft ? <Send className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          </>
        )}
      </form>
    </>
  );
});
