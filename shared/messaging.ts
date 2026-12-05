import type { ChatMessage, MessageReceipt, ReceiptStatus } from './types.js';

export type MessageTickState = 'sending' | 'failed' | 'sent' | 'delivered' | 'read';

const RECEIPT_RANK: Record<ReceiptStatus, number> = {
  sent: 1,
  delivered: 2,
  read: 3,
};

export function isMonotonicReceiptUpgrade(
  current: ReceiptStatus | undefined,
  next: ReceiptStatus
): boolean {
  if (!current) return true;
  return RECEIPT_RANK[next] > RECEIPT_RANK[current];
}

export function pickHigherReceiptStatus(a: ReceiptStatus, b: ReceiptStatus): ReceiptStatus {
  return RECEIPT_RANK[a] >= RECEIPT_RANK[b] ? a : b;
}

/**
 * Computes WhatsApp-style tick state for an outgoing message:
 * - sending: optimistic client send in progress
 * - failed: send failed (retryable)
 * - sent: persisted by server; recipient offline or unacknowledged (single grey tick)
 * - delivered: at least one recipient device confirmed delivery (double grey tick)
 * - read: all recipients have read (double blue tick)
 */
export function computeMessageDeliveryState(
  msg: Pick<ChatMessage, 'sender_id' | 'receipts' | 'local_status'>,
  currentUserId: string
): MessageTickState | null {
  if (msg.sender_id !== currentUserId) return null;
  if (msg.local_status === 'sending') return 'sending';
  if (msg.local_status === 'failed') return 'failed';

  const recipientReceipts = (msg.receipts || []).filter((r) => r.user_id !== currentUserId);
  if (recipientReceipts.length === 0) return 'sent';

  if (recipientReceipts.every((r) => r.status === 'read')) {
    return 'read';
  }
  if (recipientReceipts.some((r) => r.status === 'delivered' || r.status === 'read')) {
    return 'delivered';
  }
  return 'sent';
}

function mergeReceiptArrays(
  existing: MessageReceipt[] = [],
  incoming: MessageReceipt[] = []
): MessageReceipt[] {
  const map = new Map<string, MessageReceipt>();
  for (const r of existing) {
    map.set(r.user_id, r);
  }
  for (const r of incoming) {
    const prev = map.get(r.user_id);
    if (!prev) {
      map.set(r.user_id, r);
    } else {
      const winner = pickHigherReceiptStatus(prev.status, r.status);
      map.set(r.user_id, {
        ...prev,
        ...r,
        status: winner,
        delivered_at: prev.delivered_at || r.delivered_at || null,
        read_at: prev.read_at || r.read_at || null,
      });
    }
  }
  return Array.from(map.values());
}

/**
 * Deduplicates by server message ID or (sender_id + client_msg_id),
 * replaces optimistic entries when server message arrives, preserves higher
 * monotonic receipt states, and orders messages chronologically.
 */
export function mergeMessagesChronologically(
  existing: ChatMessage[],
  incoming: ChatMessage[]
): ChatMessage[] {
  const byKey = new Map<string, ChatMessage>();

  const getKey = (m: ChatMessage) =>
    m.client_msg_id ? `${m.sender_id}:${m.client_msg_id}` : m.id;

  const insertOrMerge = (msg: ChatMessage) => {
    const key = getKey(msg);
    let prev = byKey.get(key);
    if (!prev && msg.id) {
      for (const candidate of byKey.values()) {
        if (candidate.id === msg.id) {
          prev = candidate;
          break;
        }
      }
    }

    if (!prev) {
      byKey.set(key, msg);
      return;
    }

    // Prefer persisted server message (without local_status) over optimistic placeholder;
    // when both are optimistic, prefer the incoming status update (e.g., sending <-> failed).
    const incomingIsServer = !msg.local_status;
    const prevIsOptimistic = Boolean(prev.local_status);
    const primary = incomingIsServer || prevIsOptimistic ? msg : prev;
    const secondary = primary === msg ? prev : msg;

    byKey.set(key, {
      ...secondary,
      ...primary,
      local_status: primary.local_status,
      local_error: primary.local_error,
      receipts: mergeReceiptArrays(secondary.receipts, primary.receipts),
      reactions: primary.reactions ?? secondary.reactions,
      attachments: primary.attachments ?? secondary.attachments,
      sender: primary.sender ?? secondary.sender,
    });
  };

  for (const m of existing) insertOrMerge(m);
  for (const m of incoming) insertOrMerge(m);

  return Array.from(byKey.values()).sort((a, b) => {
    const ta = new Date(a.created_at).getTime();
    const tb = new Date(b.created_at).getTime();
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
}

export function applyReceiptUpdateToMessages(
  messages: ChatMessage[],
  update: {
    messageId: string;
    userId: string;
    status: ReceiptStatus;
    deliveredAt?: string | null;
    readAt?: string | null;
  }
): ChatMessage[] {
  return messages.map((m) => {
    if (m.id !== update.messageId) return m;
    const existing = m.receipts || [];
    const prev = existing.find((r) => r.user_id === update.userId);
    if (prev && !isMonotonicReceiptUpgrade(prev.status, update.status)) {
      return m;
    }

    const updatedReceipt: MessageReceipt = prev
      ? {
          ...prev,
          status: update.status,
          delivered_at: prev.delivered_at || update.deliveredAt || null,
          read_at: prev.read_at || update.readAt || null,
        }
      : {
          message_id: m.id,
          user_id: update.userId,
          status: update.status,
          delivered_at: update.deliveredAt || null,
          read_at: update.readAt || null,
        };

    const nextReceipts = prev
      ? existing.map((r) => (r.user_id === update.userId ? updatedReceipt : r))
      : [...existing, updatedReceipt];

    return { ...m, receipts: nextReceipts };
  });
}
