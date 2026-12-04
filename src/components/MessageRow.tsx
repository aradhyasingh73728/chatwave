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
    return <Clock className="w-3.5 h-3.5 text-emerald-100/80" aria-label="Sending" />;
  }
  if (tickState === 'failed') {
    return <AlertCircle className="w-3.5 h-3.5 text-red-200" aria-label="Failed to send" />;
  }
  if (tickState === 'read') {
    return <CheckCheck className="w-3.5 h-3.5 text-sky-300" aria-label="Read" />;
  }
  if (tickState === 'delivered') {
    return <CheckCheck className="w-3.5 h-3.5 text-slate-200/95" aria-label="Delivered" />;
  }
  return <Check className="w-3.5 h-3.5 text-slate-200/80" aria-label="Sent" />;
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
        className={`group relative max-w-[82%] sm:max-w-[68%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
          mine
            ? 'bg-emerald-700 text-white rounded-br-md'
            : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 rounded-bl-md'
        }`}
      >
        {!mine && isGroup && (
          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mb-0.5">
            {msg.sender?.display_name || 'Member'}
          </p>
        )}

        {msg.forwarded_from_id && (
          <p className={`text-[11px] italic mb-1 ${mine ? 'text-emerald-100' : 'text-slate-400'}`}>
            Forwarded
          </p>
        )}

        {replyPreviewText && (
          <div
            className={`mb-1.5 px-2.5 py-1.5 rounded-lg text-xs ${
              mine
                ? 'bg-emerald-800/70 text-emerald-50'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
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
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium ${
                    mine
                      ? 'bg-emerald-800 hover:bg-emerald-900 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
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
          <p className={`italic text-xs ${mine ? 'text-emerald-100' : 'text-slate-400'}`}>
            This message was deleted
          </p>
        ) : (
          text && <p className="whitespace-pre-wrap break-words leading-relaxed">{text}</p>
        )}

        <div
          className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] font-mono tabular-nums ${
            mine ? 'text-emerald-100/80' : 'text-slate-400'
          }`}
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
              className="ml-1 opacity-70 hover:opacity-100"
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
                className="px-1.5 py-0.5 rounded-full bg-white/90 dark:bg-slate-800 text-xs shadow-xs"
              >
                {r.emoji}
              </span>
            ))}
          </div>
        )}

        {isMenuOpen && !msg.deleted_for_everyone && (
          <div className="absolute right-0 top-full mt-1 z-30 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg p-1.5 text-slate-800 dark:text-slate-100 text-xs space-y-0.5">
            <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 dark:border-slate-800">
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
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <Reply className="w-3.5 h-3.5" /> Reply
            </button>
            <button
              type="button"
              onClick={() => onForward(msg)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <Forward className="w-3.5 h-3.5" /> Forward
            </button>
            <button
              type="button"
              onClick={() => onCopy(text)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>
            <button
              type="button"
              onClick={() => onStar(msg.id)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <Star className="w-3.5 h-3.5" /> {msg.is_starred ? 'Unstar' : 'Star'}
            </button>
            <button
              type="button"
              onClick={() => onPin(msg.id)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <Pin className="w-3.5 h-3.5" /> {msg.is_pinned ? 'Unpin' : 'Pin'}
            </button>
            {isGroup && mine && (
              <button
                type="button"
                onClick={() => onReadInfo(msg)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
              >
                <Info className="w-3.5 h-3.5" /> Read Info
              </button>
            )}
            {mine && msg.type === 'text' && (
              <button
                type="button"
                onClick={() => onEdit(msg, text)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => onDeleteForMe(msg.id)}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 flex items-center gap-2"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete for me
            </button>
            {mine && (
              <button
                type="button"
                onClick={() => onDeleteForEveryone(msg.id)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 flex items-center gap-2"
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
