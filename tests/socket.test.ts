import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { io as createClient, type Socket } from 'socket.io-client';
import { createApiApp } from '../server/app.js';
import { attachSocketServer } from '../server/socket/index.js';

function waitForEvent<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event, (data: T) => resolve(data));
  });
}

test('Socket.IO: enforces handshake authentication, room messaging, typing, and WebRTC signaling', async () => {
  const app = createApiApp();
  const server = http.createServer(app);

  attachSocketServer(server, {
    verifyToken: async (token: string) => {
      if (token === 'token-alice') return { id: 'user-alice', displayName: 'Alice' };
      if (token === 'token-bob') return { id: 'user-bob', displayName: 'Bob' };
      return null;
    },
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  // 1. Unauthenticated connection must fail
  const badSocket = createClient(baseUrl, {
    auth: { token: 'invalid-token' },
    transports: ['websocket'],
  });
  await new Promise<void>((resolve) => {
    badSocket.on('connect_error', (err) => {
      assert.match(err.message, /Invalid|Authentication/);
      badSocket.close();
      resolve();
    });
  });

  // 2. Connect Alice & Bob
  const alice = createClient(baseUrl, { auth: { token: 'token-alice' }, transports: ['websocket'] });
  const bob = createClient(baseUrl, { auth: { token: 'token-bob' }, transports: ['websocket'] });

  await Promise.all([waitForEvent(alice, 'connect'), waitForEvent(bob, 'connect')]);

  // 3. Join conversation room and test message broadcast + typing indicator
  alice.emit('conversation:join', 'conv-1');
  bob.emit('conversation:join', 'conv-1');

  await new Promise((r) => setTimeout(r, 50));

  const typingPromise = waitForEvent<{ conversationId: string; userId: string; isTyping: boolean }>(
    bob,
    'typing:update'
  );
  alice.emit('typing:start', { conversationId: 'conv-1' });
  const typingEv = await typingPromise;
  assert.equal(typingEv.conversationId, 'conv-1');
  assert.equal(typingEv.userId, 'user-alice');
  assert.equal(typingEv.isTyping, true);

  const msgPromise = waitForEvent<{ id: string; body: string }>(bob, 'message:new');
  alice.emit('message:broadcast', {
    conversationId: 'conv-1',
    message: { id: 'msg-1', body: 'Hello Bob!' },
  });
  const msgEv = await msgPromise;
  assert.equal(msgEv.id, 'msg-1');
  assert.equal(msgEv.body, 'Hello Bob!');

  // 4. WebRTC call offer/answer/ICE relay
  const incomingCallPromise = waitForEvent<{ callId: string; callerId: string; callType: string }>(
    bob,
    'call:incoming'
  );
  alice.emit('call:offer', {
    callId: 'call-99',
    targetUserId: 'user-bob',
    callType: 'video',
    sdp: { type: 'offer', sdp: 'v=0...' },
  });
  const incomingCall = await incomingCallPromise;
  assert.equal(incomingCall.callId, 'call-99');
  assert.equal(incomingCall.callerId, 'user-alice');
  assert.equal(incomingCall.callType, 'video');

  const answeredPromise = waitForEvent<{ callId: string; responderId: string }>(
    alice,
    'call:answered'
  );
  bob.emit('call:answer', {
    callId: 'call-99',
    targetUserId: 'user-alice',
    sdp: { type: 'answer', sdp: 'v=0...' },
  });
  const answered = await answeredPromise;
  assert.equal(answered.callId, 'call-99');
  assert.equal(answered.responderId, 'user-bob');

  // 5. Reconnection sync acknowledgement
  const syncAck = await new Promise<{ ok: boolean }>((resolve) => {
    alice.emit('sync:missed', { since: new Date().toISOString() }, (ack: { ok: boolean }) =>
      resolve(ack)
    );
  });
  assert.equal(syncAck.ok, true);

  alice.close();
  bob.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
