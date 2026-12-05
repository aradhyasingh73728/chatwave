import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  applyReceiptUpdateToMessages,
  computeMessageDeliveryState,
  mergeMessagesChronologically,
} from '../shared/messaging.js';
import type { ChatMessage, ReceiptStatus } from '../shared/types.js';
import { createApiApp } from '../server/app.js';
import { attachSocketServer } from '../server/socket/index.js';

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function assertNoEvent(socket: Socket, event: string, waitMs = 150): Promise<void> {
  return new Promise((resolve, reject) => {
    const handler = (payload: unknown) => {
      clearTimeout(timer);
      reject(new Error(`Unexpected ${event} event: ${JSON.stringify(payload)}`));
    };
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, waitMs);
    socket.once(event, handler);
  });
}

// Lightweight in-memory Supabase query stub exercising real chatService & socket handlers
function createInMemorySupabaseStub() {
  const rank: Record<ReceiptStatus, number> = { sent: 1, delivered: 2, read: 3 };
  let msgSeq = 0;

  const tables: Record<string, Array<Record<string, unknown>>> = {
    profiles: [
      { id: '11111111-1111-4111-8111-111111111111', display_name: 'Alice', username: 'alice', avatar_url: null, is_online: false, last_seen: null },
      { id: '22222222-2222-4222-8222-222222222222', display_name: 'Bob', username: 'bob', avatar_url: null, is_online: false, last_seen: null },
      { id: '33333333-3333-4333-8333-333333333333', display_name: 'Charlie', username: 'charlie', avatar_url: null, is_online: false, last_seen: null },
    ],
    user_settings: [
      { user_id: '11111111-1111-4111-8111-111111111111', read_receipts: true },
      { user_id: '22222222-2222-4222-8222-222222222222', read_receipts: true },
      { user_id: '33333333-3333-4333-8333-333333333333', read_receipts: true },
    ],
    conversations: [
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', type: 'direct', last_message_id: null, last_message_at: null },
      { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', type: 'group', last_message_id: null, last_message_at: null },
    ],
    groups: [
      { conversation_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', only_admins_message: false },
    ],
    conversation_members: [
      { conversation_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', user_id: '11111111-1111-4111-8111-111111111111', role: 'member', unread_count: 0, last_read_at: null },
      { conversation_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', user_id: '22222222-2222-4222-8222-222222222222', role: 'member', unread_count: 0, last_read_at: null },
      { conversation_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', user_id: '11111111-1111-4111-8111-111111111111', role: 'owner', unread_count: 0, last_read_at: null },
      { conversation_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', user_id: '22222222-2222-4222-8222-222222222222', role: 'member', unread_count: 0, last_read_at: null },
      { conversation_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', user_id: '33333333-3333-4333-8333-333333333333', role: 'member', unread_count: 0, last_read_at: null },
    ],
    messages: [],
    message_receipts: [],
    message_reactions: [],
    attachments: [],
    deleted_messages_for_user: [],
  };

  function makeBuilder(table: string) {
    let op: 'select' | 'insert' | 'upsert' | 'update' = 'select';
    let payload: unknown = null;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitNum: number | null = null;
    let returnMode: 'many' | 'single' | 'maybeSingle' = 'many';

    const matchesAll = (row: Record<string, unknown>) => filters.every((fn) => fn(row));

    const hydrateMessage = (row: Record<string, unknown>) => ({
      ...row,
      sender: tables.profiles.find((p) => p.id === row.sender_id) || null,
      attachments: tables.attachments.filter((a) => a.message_id === row.id),
      reactions: tables.message_reactions.filter((r) => r.message_id === row.id),
      receipts: tables.message_receipts.filter((r) => r.message_id === row.id),
    });

    const execute = async (): Promise<{ data: unknown; error: { message: string; code?: string } | null }> => {
      const rows = tables[table] || [];

      if (op === 'insert' || op === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: Array<Record<string, unknown>> = [];

        for (const raw of items as Array<Record<string, unknown>>) {
          if (table === 'messages') {
            const dup = rows.find(
              (r) =>
                r.conversation_id === raw.conversation_id &&
                r.sender_id === raw.sender_id &&
                r.client_msg_id === raw.client_msg_id
            );
            if (dup) {
              return { data: null, error: { message: 'duplicate client_msg_id', code: '23505' } };
            }
            msgSeq += 1;
            const created: Record<string, unknown> = {
              id: `00000000-0000-4000-8000-${String(msgSeq).padStart(12, '0')}`,
              created_at: new Date(Date.now() + msgSeq).toISOString(),
              is_edited: false,
              edited_at: null,
              deleted_for_everyone: false,
              deleted_at: null,
              is_pinned: false,
              pinned_by: null,
              ...raw,
            };
            rows.push(created);
            inserted.push(created);
          } else if (table === 'message_receipts') {
            const existing = rows.find(
              (r) => r.message_id === raw.message_id && r.user_id === raw.user_id
            );
            if (!existing) {
              const created: Record<string, unknown> = {
                delivered_at: null,
                read_at: null,
                ...raw,
              };
              rows.push(created);
              inserted.push(created);
            }
          } else {
            rows.push({ ...raw });
            inserted.push({ ...raw });
          }
        }

        const out = returnMode === 'many' ? inserted : inserted[0] ?? null;
        return { data: out, error: null };
      }

      if (op === 'update') {
        const patch = payload as Record<string, unknown>;
        const updated: Array<Record<string, unknown>> = [];
        for (const row of rows) {
          if (!matchesAll(row)) continue;
          if (table === 'message_receipts' && typeof patch.status === 'string') {
            const cur = row.status as ReceiptStatus;
            const nxt = patch.status as ReceiptStatus;
            if (rank[nxt] < rank[cur]) continue;
          }
          Object.assign(row, patch);
          updated.push({ ...row });
        }
        const out = returnMode === 'many' ? updated : updated[0] ?? null;
        return { data: out, error: null };
      }

      let res = rows.filter(matchesAll).map((r) => (table === 'messages' ? hydrateMessage(r) : { ...r }));
      if (orderCol) {
        res.sort((a, b) => {
          const av = String((a as Record<string, unknown>)[orderCol!] || '');
          const bv = String((b as Record<string, unknown>)[orderCol!] || '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (limitNum !== null) res = res.slice(0, limitNum);
      if (returnMode === 'single') {
        return { data: res[0] ?? null, error: res[0] ? null : { message: 'Not found' } };
      }
      if (returnMode === 'maybeSingle') {
        return { data: res[0] ?? null, error: null };
      }
      return { data: res, error: null };
    };

    const builder: Record<string, unknown> = {
      select() {
        return builder;
      },
      insert(v: unknown) {
        op = 'insert';
        payload = v;
        return builder;
      },
      upsert(v: unknown) {
        op = 'upsert';
        payload = v;
        return builder;
      },
      update(v: unknown) {
        op = 'update';
        payload = v;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      gt(col: string, val: unknown) {
        filters.push((r) => String(r[col] || '') > String(val || ''));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        limitNum = n;
        return builder;
      },
      single() {
        returnMode = 'single';
        return execute();
      },
      maybeSingle() {
        returnMode = 'maybeSingle';
        return execute();
      },
      then(resolve: (val: unknown) => void, reject?: (err: unknown) => void) {
        return execute().then(resolve, reject);
      },
    };

    return builder;
  }

  const stub = {
    from(table: string) {
      return makeBuilder(table);
    },
    async rpc(fnName: string, args: Record<string, unknown>) {
      if (fnName === 'increment_unread_for_recipients') {
        for (const row of tables.conversation_members) {
          if (row.conversation_id === args.p_conversation_id && row.user_id !== args.p_sender_id) {
            row.unread_count = ((row.unread_count as number) || 0) + 1;
          }
        }
        return { data: null, error: null };
      }
      return { data: null, error: { message: 'Unknown RPC' } };
    },
    _tables: tables,
  };

  return stub as unknown as SupabaseClient & { _tables: typeof tables };
}

test('Messaging state helpers: tick computation, monotonic receipt protection, and Socket+Realtime deduplication', () => {
  const me = 'user-1';
  const peer = 'user-2';
  const baseMsg: ChatMessage = {
    id: 'msg-1',
    conversation_id: 'conv-1',
    sender_id: me,
    client_msg_id: 'client-1',
    type: 'text',
    body: 'Hi',
    ciphertext: null,
    iv: null,
    sender_key_id: null,
    encrypted_keys: {},
    encryption_status: 'transport_only',
    reply_to_id: null,
    forwarded_from_id: null,
    is_edited: false,
    edited_at: null,
    deleted_for_everyone: false,
    deleted_at: null,
    is_pinned: false,
    pinned_by: null,
    created_at: '2026-01-01T10:00:00.000Z',
    receipts: [{ message_id: 'msg-1', user_id: peer, status: 'sent', delivered_at: null, read_at: null }],
  };

  assert.equal(computeMessageDeliveryState({ ...baseMsg, local_status: 'sending' }, me), 'sending');
  assert.equal(computeMessageDeliveryState({ ...baseMsg, local_status: 'failed' }, me), 'failed');
  assert.equal(computeMessageDeliveryState(baseMsg, me), 'sent');
  assert.equal(computeMessageDeliveryState(baseMsg, peer), null);

  // Delivered
  const deliveredList = applyReceiptUpdateToMessages([baseMsg], {
    messageId: 'msg-1',
    userId: peer,
    status: 'delivered',
    deliveredAt: '2026-01-01T10:00:02.000Z',
  });
  assert.equal(computeMessageDeliveryState(deliveredList[0], me), 'delivered');

  // Read
  const readList = applyReceiptUpdateToMessages(deliveredList, {
    messageId: 'msg-1',
    userId: peer,
    status: 'read',
    readAt: '2026-01-01T10:00:05.000Z',
  });
  assert.equal(computeMessageDeliveryState(readList[0], me), 'read');

  // Monotonic protection: out-of-order delivered/sent MUST NOT downgrade read
  const attemptedDowngrade = applyReceiptUpdateToMessages(readList, {
    messageId: 'msg-1',
    userId: peer,
    status: 'delivered',
  });
  assert.equal(computeMessageDeliveryState(attemptedDowngrade[0], me), 'read');

  // Optimistic replacement + duplicate Socket/Realtime deduplication + chronological ordering
  const optimistic: ChatMessage = {
    ...baseMsg,
    id: 'temp-client-1',
    local_status: 'sending',
    receipts: [],
    created_at: '2026-01-01T10:00:00.000Z',
  };
  const merged = mergeMessagesChronologically([optimistic], [readList[0], readList[0]]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'msg-1');
  assert.equal(merged[0].local_status, undefined);
  assert.equal(computeMessageDeliveryState(merged[0], me), 'read');
});

test('Socket.IO message lifecycle: offline->sent, online unacked!=delivered, delivered->read, read_receipts privacy, anti-spoofing, and group partial reads', async () => {
  const ALICE = '11111111-1111-4111-8111-111111111111';
  const BOB = '22222222-2222-4222-8222-222222222222';
  const CHARLIE = '33333333-3333-4333-8333-333333333333';
  const DIRECT_CONV = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const GROUP_CONV = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  const stub = createInMemorySupabaseStub();
  const app = createApiApp();
  const server = http.createServer(app);

  attachSocketServer(server, {
    supabaseClient: stub,
    verifyToken: async (token: string) => {
      if (token === 'alice') return { id: ALICE, displayName: 'Alice' };
      if (token === 'bob') return { id: BOB, displayName: 'Bob' };
      if (token === 'charlie') return { id: CHARLIE, displayName: 'Charlie' };
      return null;
    },
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const alice = createClient(baseUrl, { auth: { token: 'alice' }, transports: ['websocket'] });
  await waitForEvent(alice, 'connect');
  await new Promise((r) => setTimeout(r, 40));

  // 1. Bob is OFFLINE: Alice sends a message -> saved as 'sent' (single grey tick), no auto-delivery
  const sendAck1 = await new Promise<{ ok: boolean; message: ChatMessage }>((resolve) => {
    alice.emit(
      'message:send',
      {
        conversationId: DIRECT_CONV,
        client_msg_id: 'msg-offline-1',
        type: 'text',
        body: 'Hey Bob while offline',
      },
      (res: { ok: boolean; message: ChatMessage }) => resolve(res)
    );
  });
  assert.equal(sendAck1.ok, true);
  assert.equal(computeMessageDeliveryState(sendAck1.message, ALICE), 'sent');

  // Idempotent retry with same client_msg_id must deduplicate without creating a 2nd message
  const retryAck = await new Promise<{ ok: boolean; deduplicated?: boolean; message: ChatMessage }>(
    (resolve) => {
      alice.emit(
        'message:send',
        {
          conversationId: DIRECT_CONV,
          client_msg_id: 'msg-offline-1',
          type: 'text',
          body: 'Hey Bob while offline',
        },
        (res: { ok: boolean; deduplicated?: boolean; message: ChatMessage }) => resolve(res)
      );
    }
  );
  assert.equal(retryAck.ok, true);
  assert.equal(retryAck.deduplicated, true);
  assert.equal(retryAck.message.id, sendAck1.message.id);

  // 2. Security: Alice cannot spoof delivered/read on her own message
  const spoofCheck = assertNoEvent(alice, 'message:status', 120);
  alice.emit('message:delivered', { conversationId: DIRECT_CONV, messageId: sendAck1.message.id });
  alice.emit('message:ack', {
    conversationId: DIRECT_CONV,
    messageId: sendAck1.message.id,
    status: 'read',
  });
  await spoofCheck;

  // 3. Bob comes ONLINE: connecting alone MUST NOT mark the message delivered
  const bob = createClient(baseUrl, { auth: { token: 'bob' }, transports: ['websocket'] });
  await waitForEvent(bob, 'connect');
  await new Promise((r) => setTimeout(r, 50));
  const receiptBeforeSync = stub._tables.message_receipts.find(
    (r) => r.message_id === sendAck1.message.id && r.user_id === BOB
  );
  assert.equal(receiptBeforeSync?.status, 'sent');

  // Bob syncs missed messages and explicitly confirms delivery -> Alice receives 'delivered'
  const missedRes = await new Promise<{ ok: boolean; messages: ChatMessage[] }>((resolve) => {
    bob.emit('sync:missed', {}, (res: { ok: boolean; messages: ChatMessage[] }) => resolve(res));
  });
  assert.equal(missedRes.ok, true);
  assert.equal(missedRes.messages.length, 1);

  const deliveredEvtPromise = waitForEvent<{ messageId: string; status: ReceiptStatus }>(
    alice,
    'message:status'
  );
  bob.emit('message:delivered', {
    conversationId: DIRECT_CONV,
    messageId: sendAck1.message.id,
  });
  const deliveredEvt = await deliveredEvtPromise;
  assert.equal(deliveredEvt.messageId, sendAck1.message.id);
  assert.equal(deliveredEvt.status, 'delivered');

  // 4. Bob opens & reads -> Alice receives 'read' (blue tick) and Bob unread becomes 0
  const readEvtPromise = waitForEvent<{ messageId: string; status: ReceiptStatus }>(
    alice,
    'message:status'
  );
  bob.emit('conversation:read', {
    conversationId: DIRECT_CONV,
    messageIds: [sendAck1.message.id],
  });
  const readEvt = await readEvtPromise;
  assert.equal(readEvt.status, 'read');
  const bobMember = stub._tables.conversation_members.find(
    (m) => m.conversation_id === DIRECT_CONV && m.user_id === BOB
  );
  assert.equal(bobMember?.unread_count, 0);

  // 5. Privacy setting: Bob disables read_receipts -> 1:1 direct chat read stays 'delivered'
  const bobSettings = stub._tables.user_settings.find((s) => s.user_id === BOB)!;
  bobSettings.read_receipts = false;

  const incomingPromise = waitForEvent<ChatMessage>(bob, 'message:new');
  const sendAck2 = await new Promise<{ ok: boolean; message: ChatMessage }>((resolve) => {
    alice.emit(
      'message:send',
      {
        conversationId: DIRECT_CONV,
        client_msg_id: 'msg-privacy-2',
        type: 'text',
        body: 'Check privacy',
      },
      (res: { ok: boolean; message: ChatMessage }) => resolve(res)
    );
  });
  const bobReceived2 = await incomingPromise;
  assert.equal(bobReceived2.id, sendAck2.message.id);

  const privacyStatusPromise = waitForEvent<{ messageId: string; status: ReceiptStatus }>(
    alice,
    'message:status'
  );
  bob.emit('conversation:read', {
    conversationId: DIRECT_CONV,
    messageIds: [sendAck2.message.id],
  });
  const privacyStatus = await privacyStatusPromise;
  assert.equal(privacyStatus.status, 'delivered');
  assert.equal(bobMember?.unread_count, 0);
  bobSettings.read_receipts = true;

  // 6. Group multi-recipient rule: stays 'delivered' until ALL recipients read
  const charlie = createClient(baseUrl, { auth: { token: 'charlie' }, transports: ['websocket'] });
  await waitForEvent(charlie, 'connect');
  await new Promise((r) => setTimeout(r, 50));

  const groupAck = await new Promise<{ ok: boolean; message: ChatMessage }>((resolve) => {
    alice.emit(
      'message:send',
      {
        conversationId: GROUP_CONV,
        client_msg_id: 'msg-group-1',
        type: 'text',
        body: 'Hello team',
      },
      (res: { ok: boolean; message: ChatMessage }) => resolve(res)
    );
  });
  assert.equal(groupAck.ok, true);

  const bobGroupReadPromise = waitForEvent<{ messageId: string; userId: string; status: ReceiptStatus }>(
    alice,
    'message:status'
  );
  bob.emit('message:read', { conversationId: GROUP_CONV, messageId: groupAck.message.id });
  await bobGroupReadPromise;

  // Bob read, Charlie has NOT even delivered yet -> group aggregate tick must still be 'delivered'
  const receiptsAfterBobOnly = stub._tables.message_receipts.filter(
    (r) => r.message_id === groupAck.message.id
  ) as unknown as ChatMessage['receipts'];
  assert.equal(
    computeMessageDeliveryState({ sender_id: ALICE, receipts: receiptsAfterBobOnly }, ALICE),
    'delivered'
  );

  // Now Charlie reads -> all recipients read -> 'read' (double blue tick)
  const charlieGroupReadPromise = waitForEvent<{ messageId: string; userId: string; status: ReceiptStatus }>(
    alice,
    'message:status'
  );
  charlie.emit('message:read', { conversationId: GROUP_CONV, messageId: groupAck.message.id });
  await charlieGroupReadPromise;

  const receiptsAfterBoth = stub._tables.message_receipts.filter(
    (r) => r.message_id === groupAck.message.id
  ) as unknown as ChatMessage['receipts'];
  assert.equal(
    computeMessageDeliveryState({ sender_id: ALICE, receipts: receiptsAfterBoth }, ALICE),
    'read'
  );

  alice.close();
  bob.close();
  charlie.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
