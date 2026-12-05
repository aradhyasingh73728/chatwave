import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApiApp } from '../server/app.js';
import {
  devicePushRegisterSchema,
  webPushSubscriptionSchema,
} from '../server/validation/schemas.js';

const app = createApiApp();

test('API: GET /api/health returns healthy service payload', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.service, 'chatwave-api');
});

test('API: GET /api/health/config reports Supabase, Web Push, FCM, and TURN status without exposing secrets', async () => {
  const res = await request(app).get('/api/health/config');
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.supabaseConfigured, 'boolean');
  assert.equal(typeof res.body.webPushConfigured, 'boolean');
  assert.equal(typeof res.body.fcmConfigured, 'boolean');
  assert.equal(typeof res.body.turnConfigured, 'boolean');
  assert.equal('vapidPrivateKey' in res.body, false);
  assert.equal('supabaseServiceRoleKey' in res.body, false);
  assert.equal('turnCredential' in res.body, false);
  assert.equal('fcmPrivateKey' in res.body, false);
  assert.equal('fcmClientEmail' in res.body, false);
  assert.equal('firebaseServiceAccountJson' in res.body, false);
  assert.ok(Array.isArray(res.body.missingEnvVars));
});

test('API: GET /api/notifications/vapid-public-key returns VAPID readiness without exposing private key', async () => {
  const res = await request(app).get('/api/notifications/vapid-public-key');
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.configured, 'boolean');
  assert.equal('privateKey' in res.body, false);
});

test('API: protected endpoints reject unauthenticated requests (401 or 503 when unconfigured)', async () => {
  const res = await request(app).get('/api/conversations');
  assert.ok([401, 503].includes(res.status), `Expected 401 or 503, got ${res.status}`);
});

test('Validation: Web Push VAPID and Android FCM device token schemas validate inputs cleanly', () => {
  assert.equal(
    webPushSubscriptionSchema.safeParse({
      endpoint: 'https://push.example.com/sub/123',
      keys: {
        p256dh: 'B'.repeat(40),
        auth: 'A'.repeat(16),
      },
    }).success,
    true
  );

  assert.equal(
    webPushSubscriptionSchema.safeParse({
      endpoint: 'not-a-url',
      keys: { p256dh: 'short', auth: 'x' },
    }).success,
    false
  );

  assert.equal(
    devicePushRegisterSchema.safeParse({
      device_id: 'android-device-1234',
      platform: 'android',
      provider: 'fcm',
      token: 'fcm_token_example_1234567890abcdef',
    }).success,
    true
  );

  assert.equal(
    devicePushRegisterSchema.safeParse({
      device_id: 'ab',
      platform: 'android',
      provider: 'fcm',
      token: 'short',
    }).success,
    false
  );
});

test('API: unknown /api routes return structured 404 JSON', async () => {
  const res = await request(app).get('/api/nonexistent-route');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'API endpoint not found.');
});
