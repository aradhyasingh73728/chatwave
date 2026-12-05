import React from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Edit3,
  FileText,
  Forward,
  Info,
  MoreVertical,
  Pin,
  Reply,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import { computeMessageDeliveryState } from '../../shared/messaging';
import type { Attachment, ChatMessage } from '../../shared/types';

export interface MessageRowProps {
  msg: ChatMessage;
  currentUserId: string;
  isGroup: boolean;
  text: string;
  replySenderName?: string;
  replyPreviewText?: string;
  isMenuOpen: boolean;
  decryptedMediaUrls: Record<string, string>;
  onToggleMenu: (msgId: string) => void;
  onReact: (msgId: string, emoji: string) => void;
  onReply: (msg: ChatMessage) => void;
  onForward: (msg: ChatMessage) => void;
  onCopy: (text: string) => void;
  onStar: (msgId: string) => void;
  onPin: (msgId: string) => void;
  onReadInfo: (msg: ChatMessage) => void;
  onEdit: (msg: ChatMessage, text: string) => void;
  onDeleteForMe: (msgId: string) => void;
  onDeleteForEveryone: (msgId: string) => void;
  onRetry: (msg: ChatMessage) => void;
  onResolveAttachment: (att: Attachment) => void;
}

function ReceiptTicks({ msg, currentUserId }: { msg: ChatMessage; currentUserId: string }) {
  const tickState = computeMessageDeliveryState(msg, currentUserId);
  if (!tickState) return null;
  if (tickState === 'sending') {
    return (
      <Clock
        className="w-3.5 h-3.5 opacity-80"
        style={{ color: 'var(--cw-sent-meta)' }}
        aria-label="Sending"
      />
    );
  }
  if (tickState === 'failed') {
    return <AlertCircle className="w-3.5 h-3.5 text-red-200" aria-label="Failed to send" />;
  }
  if (tickState === 'read') {
    return <CheckCheck className="w-3.5 h-3.5 text-sky-300" aria-label="Read" />;
  }
  if (tickState === 'delivered') {
    return (
      <CheckCheck
        className="w-3.5 h-3.5"
        style={{ color: 'var(--cw-sent-meta)' }}
        aria-label="Delivered"
      />
    );
  }
  return (
    <Check
      className="w-3.5 h-3.5"
      style={{ color: 'var(--cw-sent-meta)' }}
      aria-label="Sent"
    />
  );
}

export const MessageRow = React.memo(function MessageRow({
  msg,
  currentUserId,
  isGroup,
  text,
  replySenderName,
  replyPreviewText,
  isMenuOpen,
  decryptedMediaUrls,
  onToggleMenu,
  onReact,
  onReply,
  onForward,
  onCopy,
  onStar,
  onPin,
  onReadInfo,
  onEdit,
  onDeleteForMe,
  onDeleteForEveryone,
  onRetry,
  onResolveAttachment,
}: MessageRowProps) {
  const mine = msg.sender_id === currentUserId;

  return (
    <div className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
      <div
        style={
          mine
            ? {
                backgroundColor: 'var(--cw-sent-bg)',
                color: 'var(--cw-sent-text)',
              }
            : {
                backgroundColor: 'var(--cw-recv-bg)',
                color: 'var(--cw-recv-text)',
                borderColor: 'var(--cw-recv-border)',
              }
        }
        className={`group relative max-w-[84%] sm:max-w-[68%] cw-bubble-radius px-3.5 py-2.5 shadow-xs ${
          mine ? 'rounded-br-sm' : 'border rounded-bl-sm'
        }`}
      >
        {!mine && isGroup && (
          <p className="text-[11px] font-semibold mb-0.5" style={{ color: 'var(--cw-accent-text)' }}>
            {msg.sender?.display_name || 'Member'}
          </p>
        )}

        {msg.forwarded_from_id && (
          <p
            className="text-[11px] italic mb-1"
            style={{ color: mine ? 'var(--cw-sent-meta)' : 'var(--cw-text-muted)' }}
          >
            Forwarded
          </p>
        )}

        {replyPreviewText && (
          <div
            style={
              mine
                ? {
                    backgroundColor: 'rgba(0,0,0,0.16)',
                    color: 'var(--cw-sent-text)',
                  }
                : {
                    backgroundColor: 'var(--cw-surface-2)',
                    color: 'var(--cw-text-muted)',
                  }
            }
            className="mb-1.5 px-2.5 py-1.5 rounded-lg text-xs border-l-2 border-[var(--cw-accent)]"
          >
            <p className="font-semibold text-[11px]">{replySenderName || 'Reply'}</p>
            <p className="truncate">{replyPreviewText}</p>
          </div>
        )}

        {(msg.attachments || []).map((att) => {
          const resolvedUrl = decryptedMediaUrls[att.id];
          return (
            <div key={att.id} className="mb-2">
              {resolvedUrl ? (
                att.mime_type.startsWith('image/') ? (
                  <img
                    src={resolvedUrl}
                    alt={att.file_name}
                    className="max-h-72 rounded-xl object-cover"
                  />
                ) : att.mime_type.startsWith('video/') ? (
                  <video src={resolvedUrl} controls className="max-h-72 rounded-xl" />
                ) : att.mime_type.startsWith('audio/') ? (
                  <audio src={resolvedUrl} controls className="max-w-full" />
                ) : (
                  <a
                    href={resolvedUrl}
                    download={att.file_name}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-black/10 text-xs underline"
                  >
                    <FileText className="w-4 h-4" />
                    Download {att.file_name}
                  </a>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => onResolveAttachment(att)}
                  style={
                    mine
                      ? { backgroundColor: 'rgba(0,0,0,0.18)', color: 'var(--cw-sent-text)' }
                      : { backgroundColor: 'var(--cw-surface-2)', color: 'var(--cw-text)' }
                  }
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:opacity-90"
                >
                  <FileText className="w-4 h-4" />
                  <span>
                    {att.encrypted_file_key ? 'Decrypt & Load' : 'Load'} {att.file_name}
                  </span>
                </button>
              )}
            </div>
          );
        })}

        {msg.deleted_for_everyone ? (
          <p
            className="italic text-xs"
            style={{ color: mine ? 'var(--cw-sent-meta)' : 'var(--cw-text-muted)' }}
          >
            This message was deleted
          </p>
        ) : (
          text && <p className="whitespace-pre-wrap break-words cw-msg-text">{text}</p>
        )}

        <div
          style={{ color: mine ? 'var(--cw-sent-meta)' : 'var(--cw-text-muted)' }}
          className="mt-1 flex items-center justify-end gap-1.5 text-[10px] font-mono tabular-nums"
        >
          {msg.is_starred && <Star className="w-3 h-3 fill-amber-400 text-amber-400" />}
          {msg.is_pinned && <Pin className="w-3 h-3" />}
          {msg.is_edited && <span>edited</span>}
          <span>
            {new Date(msg.created_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          <ReceiptTicks msg={msg} currentUserId={currentUserId} />
          {!msg.local_status && (
            <button
              type="button"
              onClick={() => onToggleMenu(msg.id)}
              aria-label="Message options"
              className="ml-0.5 opacity-75 hover:opacity-100"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {msg.local_status === 'failed' && (
          <div className="mt-1.5 flex items-center justify-end gap-2">
            <span className="text-[11px] text-red-200 truncate max-w-[180px]">
              {msg.local_error || 'Failed to send'}
            </span>
            <button
              type="button"
              onClick={() => onRetry(msg)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/20 hover:bg-white/30 text-[11px] font-semibold text-white transition-colors"
            >
              <RotateCcw className="w-3 h-3" /> Retry
            </button>
          </div>
        )}

        {(msg.reactions || []).length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {(msg.reactions || []).map((r) => (
              <span
                key={r.id}
                className="px-1.5 py-0.5 rounded-full bg-[var(--cw-surface)] border border-[var(--cw-border)] text-xs shadow-xs"
              >
                {r.emoji}
              </span>
            ))}
          </div>
        )}

        {isMenuOpen && !msg.deleted_for_everyone && (
          <div className="absolute right-0 top-full mt-1 z-30 w-48 rounded-xl bg-[var(--cw-surface)] border border-[var(--cw-border)] shadow-lg p-1.5 text-[var(--cw-text)] text-xs space-y-0.5">
            <div className="flex items-center justify-between px-2 py-1 border-b border-[var(--cw-border)]">
              {['👍', '❤️', '😂', '😮', '🙏'].map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onReact(msg.id, emoji)}
                  className="hover:scale-125 transition-transform"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onReply(msg)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
            >
              <Reply className="w-3.5 h-3.5" /> Reply
            </button>
            <button
              type="button"
              onClick={() => onForward(msg)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
            >
              <Forward className="w-3.5 h-3.5" /> Forward
            </button>
            <button
              type="button"
              onClick={() => onCopy(text)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>
            <button
              type="button"
              onClick={() => onStar(msg.id)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
            >
              <Star className="w-3.5 h-3.5" /> {msg.is_starred ? 'Unstar' : 'Star'}
            </button>
            <button
              type="button"
              onClick={() => onPin(msg.id)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
            >
              <Pin className="w-3.5 h-3.5" /> {msg.is_pinned ? 'Unpin' : 'Pin'}
            </button>
            {isGroup && mine && (
              <button
                type="button"
                onClick={() => onReadInfo(msg)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
              >
                <Info className="w-3.5 h-3.5" /> Read Info
              </button>
            )}
            {mine && msg.type === 'text' && (
              <button
                type="button"
                onClick={() => onEdit(msg, text)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--cw-surface-hover)] flex items-center gap-2"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => onDeleteForMe(msg.id)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-red-500/10 text-red-500 flex items-center gap-2"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete for me
            </button>
            {mine && (
              <button
                type="button"
                onClick={() => onDeleteForEveryone(msg.id)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-red-500/10 text-red-500 flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete for everyone
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
