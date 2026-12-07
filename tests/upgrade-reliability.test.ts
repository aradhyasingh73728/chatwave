import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ApiError } from '../src/lib/api.js';
import { toFriendlyErrorMessage } from '../src/lib/errorMessages.js';
import { WebRtcCallSession } from '../src/lib/webrtc.js';
import { statusCreateSchema } from '../server/validation/schemas.js';

test('Friendly Errors: strips raw URLs, Postgres internals, and server codes cleanly', () => {
  assert.equal(
    toFriendlyErrorMessage(new ApiError(0, 'Failed to fetch https://chatwave-n49p.onrender.com/api/messages')),
    'Unable to connect right now. Please check your internet connection.'
  );
  assert.equal(
    toFriendlyErrorMessage(new ApiError(500, 'PGRST116 duplicate key value violates unique constraint')),
    'ChatWave service is temporarily busy. Please try again shortly.'
  );
  assert.equal(
    toFriendlyErrorMessage('TypeError: Cannot read properties of undefined at https://example.com/app.js:12'),
    'Something went wrong. Please try again.'
  );
  assert.equal(
    toFriendlyErrorMessage('Status video must be under 30 MB.'),
    'Status video must be under 30 MB.'
  );
});

test('Status Validation: rejects empty text status and empty-media photo/video status', () => {
  const emptyText = statusCreateSchema.safeParse({
    type: 'text',
    text_content: '   ',
  });
  assert.equal(emptyText.success, false);

  const missingMedia = statusCreateSchema.safeParse({
    type: 'image',
    media_path: null,
  });
  assert.equal(missingMedia.success, false);

  const validOnly = statusCreateSchema.safeParse({
    type: 'image',
    media_path: '11111111-1111-4111-8111-111111111111/photo.webp',
    privacy_mode: 'only',
    allowed_user_ids: ['22222222-2222-4222-8222-222222222222'],
  });
  assert.equal(validOnly.success, true);
});

test('WebRTC Session: queues remote ICE candidates until remoteDescription is ready', async () => {
  const prevMediaStream = (globalThis as unknown as { MediaStream?: unknown }).MediaStream;
  (globalThis as unknown as { MediaStream: unknown }).MediaStream = class {
    getTracks() {
      return [];
    }
  };
  const session = new WebRtcCallSession();
  const added: RTCIceCandidateInit[] = [];

  session.peerConnection = {
    remoteDescription: null,
    async addIceCandidate(c: RTCIceCandidateInit) {
      added.push(c);
    },
    close() {},
  } as unknown as RTCPeerConnection;

  const candidate: RTCIceCandidateInit = { candidate: 'candidate:1 1 UDP 2122260223 127.0.0.1 50000 typ host' };
  await session.addRemoteIceCandidate(candidate);
  assert.equal(added.length, 0, 'Should queue candidate before setRemoteDescription');
  assert.equal(session.pendingRemoteCandidates.length, 1);

  session.peerConnection.setRemoteDescription = async () => {
    (session.peerConnection as unknown as { remoteDescription: object }).remoteDescription = {};
  };
  const prevRtcSessionDesc = globalThis.RTCSessionDescription;
  const prevRtcIce = globalThis.RTCIceCandidate;
  try {
    (globalThis as unknown as { RTCSessionDescription: unknown }).RTCSessionDescription = class {
      constructor(init: Record<string, unknown>) {
        Object.assign(this, init);
      }
    };
    (globalThis as unknown as { RTCIceCandidate: unknown }).RTCIceCandidate = class {
      constructor(init: Record<string, unknown>) {
        Object.assign(this, init);
      }
    };

    await session.applyRemoteAnswer({ type: 'answer', sdp: 'v=0' });
    assert.equal(added.length, 1, 'Queued candidate should flush immediately after remote description');
    assert.equal(session.pendingRemoteCandidates.length, 0);
  } finally {
    (globalThis as unknown as { RTCSessionDescription: unknown }).RTCSessionDescription = prevRtcSessionDesc;
    (globalThis as unknown as { RTCIceCandidate: unknown }).RTCIceCandidate = prevRtcIce;
    session.cleanup();
    (globalThis as unknown as { MediaStream?: unknown }).MediaStream = prevMediaStream;
  }
});

test('Service Worker & Push: active conversation duplicate suppression and call priority rules remain intact', () => {
  const swSource = fs.readFileSync(path.resolve(process.cwd(), 'src/sw.ts'), 'utf8');
  assert.match(swSource, /CHATWAVE_ACTIVE_CONVERSATION/);
  assert.match(swSource, /activeConversationIdInUi/);
  assert.match(swSource, /!isTestPush/);
  assert.match(swSource, /!isCall/);

  const pushServiceSource = fs.readFileSync(
    path.resolve(process.cwd(), 'server/services/pushService.ts'),
    'utf8'
  );
  assert.match(pushServiceSource, /sendWebPushWithRetry/);
  assert.match(pushServiceSource, /Promise\.allSettled/);
});

test('Android Capacitor PiP: manifest, MainActivity, and PipPlugin.java are wired for native PiP', () => {
  const manifest = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  const mainActivity = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/chatwave/app/MainActivity.java'),
    'utf8'
  );
  const pipPlugin = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/chatwave/app/PipPlugin.java'),
    'utf8'
  );

  assert.match(manifest, /android:supportsPictureInPicture="true"/);
  assert.match(mainActivity, /registerPlugin\(PipPlugin\.class\)/);
  assert.match(mainActivity, /onUserLeaveHint\(\)/);
  assert.match(pipPlugin, /@CapacitorPlugin\(name\s*=\s*"PipMode"\)/);
  assert.match(pipPlugin, /enterPictureInPictureMode/);
});
