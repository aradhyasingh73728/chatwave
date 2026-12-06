import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeMessageDeliveryState,
  mergeMessagesChronologically,
} from '../shared/messaging.js';
import type { ChatMessage } from '../shared/types.js';
import { persistIncomingMessage } from '../server/services/chatService.js';
import { retainComposerFocus } from '../src/components/MessageComposer.js';

function makeOptimisticMsg(
  idx: number,
  clientMsgId: string,
  senderId = 'user-1',
  convId = 'conv-1'
): ChatMessage {
  return {
    id: `temp-${clientMsgId}`,
    conversation_id: convId,
    sender_id: senderId,
    client_msg_id: clientMsgId,
    type: 'text',
    body: `Message #${idx}`,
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
    created_at: new Date(1_700_000_000_000 + idx * 10).toISOString(),
    receipts: [],
    reactions: [],
    attachments: [],
    local_status: 'sending',
  };
}

test('Keyboard Focus Persistence: retainComposerFocus focuses unfocused input with preventScroll without stealing active focus', () => {
  const calls: Array<FocusOptions | undefined> = [];
  const fakeInput = {
    focus(opts?: FocusOptions) {
      calls.push(opts);
    },
  } as unknown as HTMLInputElement;

  const prevDoc = globalThis.document;
  try {
    (globalThis as unknown as { document: { activeElement: unknown } }).document = {
      activeElement: null,
    };
    retainComposerFocus(fakeInput);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { preventScroll: true });

    (globalThis as unknown as { document: { activeElement: unknown } }).document = {
      activeElement: fakeInput,
    };
    retainComposerFocus(fakeInput);
    assert.equal(calls.length, 1, 'Should not call focus() redundantly when input already focused');
  } finally {
    (globalThis as unknown as { document: Document }).document = prevDoc;
  }
});

test('Keyboard Focus Persistence: MessageComposer uses persistent primary action button, preventFocusLoss, and enterKeyHint=send without artificial setTimeout focus hacks', () => {
  const composerSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/MessageComposer.tsx'),
    'utf8'
  );
  assert.match(composerSource, /key="composer-primary-action"/);
  assert.match(composerSource, /enterKeyHint="send"/);
  assert.match(composerSource, /onPointerDown=\{preventFocusLoss\}/);
  assert.match(composerSource, /onMouseDown=\{preventFocusLoss\}/);
  assert.match(composerSource, /retainComposerFocus\(composerInputRef\.current\)/);
  assert.doesNotMatch(composerSource, /Keyboard\.hide\(/);
  assert.doesNotMatch(composerSource, /\.blur\(/);
});

test('Optimistic Messaging: 10 rapid consecutive messages reconcile cleanly without duplicates, handle failure+retry, and preserve chronological order', () => {
  let state: ChatMessage[] = [];
  const clientIds = Array.from({ length: 10 }, (_, i) => `client-${i + 1}`);

  // 1. Add all 10 optimistically right away (non-blocking consecutive sends)
  for (let i = 0; i < 10; i += 1) {
    const opt = makeOptimisticMsg(i + 1, clientIds[i]);
    state = mergeMessagesChronologically(state, [opt]);
  }
  assert.equal(state.length, 10);
  for (const m of state) {
    assert.equal(computeMessageDeliveryState(m, 'user-1'), 'sending');
  }

  // 2. Simulate message #4 failing, then retrying with the exact same client_msg_id
  const failed4: ChatMessage = {
    ...state[3],
    local_status: 'failed',
    local_error: 'Temporary timeout',
  };
  state = mergeMessagesChronologically(state, [failed4]);
  assert.equal(computeMessageDeliveryState(state[3], 'user-1'), 'failed');

  // Retry puts #4 back into sending with the same client_msg_id
  const retrying4: ChatMessage = {
    ...state[3],
    local_status: 'sending',
    local_error: undefined,
  };
  state = mergeMessagesChronologically(state, [retrying4]);
  assert.equal(computeMessageDeliveryState(state[3], 'user-1'), 'sending');

  // 3. Reconcile out-of-order Socket acks + duplicate Supabase Realtime inserts
  const ackOrder = [0, 2, 1, 5, 4, 3, 7, 6, 9, 8];
  for (const i of ackOrder) {
    const confirmed: ChatMessage = {
      ...makeOptimisticMsg(i + 1, clientIds[i]),
      id: `srv-uuid-${i + 1}`,
      local_status: undefined,
      receipts: [
        {
          message_id: `srv-uuid-${i + 1}`,
          user_id: 'user-2',
          status: 'sent',
          delivered_at: null,
          read_at: null,
        },
      ],
    };
    state = mergeMessagesChronologically(state, [confirmed]);
    // Duplicate arrival from Supabase Realtime
    state = mergeMessagesChronologically(state, [confirmed]);
  }

  assert.equal(state.length, 10, 'Must never create duplicate messages');
  for (let i = 0; i < 10; i += 1) {
    assert.equal(state[i].id, `srv-uuid-${i + 1}`);
    assert.equal(state[i].client_msg_id, clientIds[i]);
    assert.equal(computeMessageDeliveryState(state[i], 'user-1'), 'sent');
  }
});

test('Server Performance: persistIncomingMessage queries conversation_members once and groups in parallel Batch 1', async () => {
  const tableCalls: Array<{ table: string; op: string }> = [];
  const convId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const senderId = '11111111-1111-4111-8111-111111111111';
  const recipientId = '22222222-2222-4222-8222-222222222222';

  const stubSupabase = {
    from(table: string) {
      let op = 'select';
      const builder = {
        select() {
          return builder;
        },
        insert() {
          op = 'insert';
          return builder;
        },
        upsert() {
          op = 'upsert';
          return builder;
        },
        update() {
          op = 'update';
          return builder;
        },
        eq() {
          return builder;
        },
        neq() {
          return builder;
        },
        in() {
          return builder;
        },
        async single() {
          tableCalls.push({ table, op });
          if (table === 'messages' && op === 'insert') {
            return {
              data: {
                id: 'msg-1',
                conversation_id: convId,
                sender_id: senderId,
                client_msg_id: 'c-1',
                type: 'text',
                body: 'Hello fast',
                created_at: new Date().toISOString(),
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        async maybeSingle() {
          tableCalls.push({ table, op });
          if (table === 'conversations') {
            return { data: { id: convId, type: 'group' }, error: null };
          }
          if (table === 'groups') {
            return { data: { only_admins_message: false }, error: null };
          }
          if (table === 'profiles') {
            return {
              data: { id: senderId, display_name: 'Alice', username: 'alice', avatar_url: null },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        then(resolve: (val: { data: unknown; error: null }) => void) {
          tableCalls.push({ table, op });
          if (table === 'conversation_members' && op === 'select') {
            resolve({
              data: [
                { user_id: senderId, role: 'owner' },
                { user_id: recipientId, role: 'member' },
              ],
              error: null,
            });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return builder;
    },
    async rpc() {
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;

  const result = await persistIncomingMessage({
    conversationId: convId,
    senderId,
    payload: {
      client_msg_id: 'c-1',
      type: 'text',
      body: 'Hello fast',
    },
    supabase: stubSupabase,
  });

  assert.equal(result.deduplicated, false);
  assert.equal(result.message.id, 'msg-1');
  assert.deepEqual(result.recipients, [recipientId]);

  const memberSelects = tableCalls.filter(
    (c) => c.table === 'conversation_members' && c.op === 'select'
  );
  assert.equal(memberSelects.length, 1, 'Should only query conversation_members once per send');
});

test('Socket.IO Startup Race Fix: message:send succeeds immediately after connect even when initial Supabase presence/membership takes 250ms', async () => {
  const http = await import('node:http');
  const { io: createClient } = await import('socket.io-client');
  const { attachSocketServer } = await import('../server/socket/index.js');

  const convId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const senderId = '11111111-1111-4111-8111-111111111111';
  const recipientId = '22222222-2222-4222-8222-222222222222';
  let slowConnectMembershipDone = false;

  const slowSupabase = {
    from(table: string) {
      let op = 'select';
      const builder = {
        select() {
          return builder;
        },
        insert() {
          op = 'insert';
          return builder;
        },
        upsert() {
          op = 'upsert';
          return builder;
        },
        update() {
          op = 'update';
          return builder;
        },
        eq() {
          return builder;
        },
        neq() {
          return builder;
        },
        in() {
          return builder;
        },
        async single() {
          if (table === 'messages' && op === 'insert') {
            return {
              data: {
                id: 'instant-msg-1',
                conversation_id: convId,
                sender_id: senderId,
                client_msg_id: 'instant-c-1',
                type: 'text',
                body: 'Instant ping',
                created_at: new Date().toISOString(),
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        async maybeSingle() {
          if (table === 'conversations') return { data: { id: convId, type: 'direct' }, error: null };
          if (table === 'groups') return { data: null, error: null };
          if (table === 'profiles') {
            return {
              data: { id: senderId, display_name: 'Alice', username: 'alice', avatar_url: null },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        then(resolve: (val: { data: unknown; error: null }) => void) {
          if (table === 'conversation_members' && op === 'select') {
            // Simulate slow initial connect query when selecting only conversation_id
            setTimeout(() => {
              slowConnectMembershipDone = true;
              resolve({
                data: [
                  { conversation_id: convId, user_id: senderId, role: 'member', muted_until: null },
                  { conversation_id: convId, user_id: recipientId, role: 'member', muted_until: null },
                ],
                error: null,
              });
            }, 250);
            return;
          }
          if (table === 'profiles' && op === 'update') {
            setTimeout(() => resolve({ data: [], error: null }), 250);
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return builder;
    },
    async rpc() {
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;

  const httpServer = http.createServer();
  attachSocketServer(httpServer, {
    supabaseClient: slowSupabase,
    verifyToken: async (token) => (token === 'alice' ? { id: senderId, displayName: 'Alice' } : null),
  });

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = httpServer.address() as { port: number };
  const client = createClient(`http://127.0.0.1:${addr.port}`, {
    auth: { token: 'alice' },
    transports: ['websocket'],
  });

  try {
    await new Promise<void>((resolve) => client.on('connect', () => resolve()));
    assert.equal(
      slowConnectMembershipDone,
      false,
      'Socket connected before slow Supabase initial query finished'
    );

    const ack = await Promise.race([
      new Promise<{ ok?: boolean; message?: ChatMessage }>((resolve) => {
        client.emit(
          'message:send',
          {
            conversationId: convId,
            client_msg_id: 'instant-c-1',
            type: 'text',
            body: 'Instant ping',
          },
          (res: { ok?: boolean; message?: ChatMessage }) => resolve(res || {})
        );
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('message:send timed out while initial query pending')), 1200)
      ),
    ]);

    assert.equal(ack.ok, true);
    assert.equal(ack.message?.id, 'instant-msg-1');
  } finally {
    client.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
});

test('Parallel E2EE Key Wrapping: multi-device encryptMessageForDevices decrypts cleanly on every recipient device', async () => {
  const {
    decryptMessageForDevice,
    encryptMessageForDevices,
    generateDeviceKeyBundle,
  } = await import('../shared/crypto-core.js');

  const devices = [
    generateDeviceKeyBundle('dev-1'),
    generateDeviceKeyBundle('dev-2'),
    generateDeviceKeyBundle('dev-3'),
    generateDeviceKeyBundle('dev-4'),
  ];

  const payload = await encryptMessageForDevices(
    'Fast parallel ChatWave E2EE',
    devices.map((d) => ({ deviceKeyId: d.deviceId, publicKeyB64: d.identityPublicKeyB64 }))
  );

  for (const d of devices) {
    const plain = await decryptMessageForDevice(payload, d.deviceId, d.identityPrivateKeyB64);
    assert.equal(plain, 'Fast parallel ChatWave E2EE');
  }
});

test('Client Messaging Pipeline: ConversationPane subscribes to socket readiness and uses 1200ms send timeout + offline queue', () => {
  const paneSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ConversationPane.tsx'),
    'utf8'
  );
  assert.match(paneSource, /subscribeSocketReady/);
  assert.match(paneSource, /SOCKET_SEND_TIMEOUT_MS = 1200/);
  assert.match(paneSource, /pendingOfflineQueueRef/);
  assert.match(paneSource, /flushPendingOfflineQueue/);
});

test('Instant Tick UI & Fast E2EE: MessageRow and ChatListPane never render Clock icon and cold E2EE fetch timeout stays fast', () => {
  const rowSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/MessageRow.tsx'),
    'utf8'
  );
  const listSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ChatListPane.tsx'),
    'utf8'
  );
  const e2eeSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/e2ee.ts'),
    'utf8'
  );
  assert.doesNotMatch(rowSource, /<Clock\b/);
  assert.doesNotMatch(listSource, /<Clock\b/);
  const match = e2eeSource.match(/KEY_BUNDLE_FETCH_TIMEOUT_MS\s*=\s*(\d+)/);
  assert.ok(match && Number(match[1]) <= 500, 'KEY_BUNDLE_FETCH_TIMEOUT_MS should be <= 500ms');
});

