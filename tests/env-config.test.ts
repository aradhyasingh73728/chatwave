import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getRuntimeVapidConfig,
  getServiceConfigStatus,
  resetDevVapidCacheForTests,
  resolveValidVapidSubject,
} from '../server/config/env.js';
import { getWebRtcIceServers } from '../server/services/webrtcService.js';

function withEnvOverrides(overrides: Record<string, string | undefined>, fn: () => void) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(prev)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
    resetDevVapidCacheForTests();
  }
}

test('VAPID: generates genuine web-push EC keypair in dev when env keys are omitted', () => {
  withEnvOverrides(
    {
      NODE_ENV: 'development',
      VAPID_PUBLIC_KEY: undefined,
      VITE_VAPID_PUBLIC_KEY: undefined,
      VAPID_PRIVATE_KEY: undefined,
      VAPID_SUBJECT: undefined,
    },
    () => {
      resetDevVapidCacheForTests();
      const vapid = getRuntimeVapidConfig();
      assert.equal(vapid.configured, true);
      assert.equal(vapid.source, 'generated_dev');
      assert.ok(vapid.publicKey && vapid.publicKey.length > 40);
      assert.ok(vapid.privateKey && vapid.privateKey.length > 20);
      assert.equal(vapid.subject, 'mailto:admin@chatwave.app');
    }
  );
});

test('VAPID: gracefully disables in production when VAPID keys are missing', () => {
  withEnvOverrides(
    {
      NODE_ENV: 'production',
      VAPID_PUBLIC_KEY: undefined,
      VITE_VAPID_PUBLIC_KEY: undefined,
      VAPID_PRIVATE_KEY: undefined,
    },
    () => {
      resetDevVapidCacheForTests();
      const vapid = getRuntimeVapidConfig();
      assert.equal(vapid.configured, false);
      assert.equal(vapid.source, 'unconfigured');
      assert.equal(vapid.publicKey, null);
      assert.equal(vapid.privateKey, null);
    }
  );
});

test('VAPID: validates mailto subject email format and rejects invalid subjects', () => {
  assert.equal(resolveValidVapidSubject('mailto:team@chatwave.app'), 'mailto:team@chatwave.app');
  assert.equal(resolveValidVapidSubject('https://example.com'), 'mailto:admin@chatwave.app');
  assert.equal(resolveValidVapidSubject('not-an-email'), 'mailto:admin@chatwave.app');
});

test('WebRTC: uses STUN-only mode without generating fake TURN credentials when TURN env vars are unset', () => {
  withEnvOverrides(
    {
      TURN_SERVER_URL: undefined,
      TURN_USERNAME: undefined,
      TURN_CREDENTIAL: undefined,
    },
    () => {
      const rtc = getWebRtcIceServers();
      assert.equal(rtc.turnConfigured, false);
      assert.equal(rtc.mode, 'stun_only_dev');
      assert.ok(rtc.iceServers.every((s) => String(s.urls).startsWith('stun:')));
      assert.ok(rtc.iceServers.every((s) => !s.username && !s.credential));
      assert.match(rtc.notice, /production calling requires/i);
    }
  );
});

test('Config status: does not mark optional dev VAPID or TURN as required missing vars', () => {
  withEnvOverrides(
    {
      NODE_ENV: 'development',
      VAPID_PUBLIC_KEY: undefined,
      VITE_VAPID_PUBLIC_KEY: undefined,
      VAPID_PRIVATE_KEY: undefined,
      TURN_SERVER_URL: undefined,
      TURN_USERNAME: undefined,
      TURN_CREDENTIAL: undefined,
    },
    () => {
      resetDevVapidCacheForTests();
      const status = getServiceConfigStatus();
      assert.equal(status.vapidSource, 'generated_dev');
      assert.equal(status.turnConfigured, false);
      assert.equal(status.webrtcMode, 'stun_only_dev');
      assert.ok(!status.requiredMissingEnvVars.some((v) => v.includes('VAPID') || v.includes('TURN')));
      assert.ok(status.optionalMissingEnvVars.some((v) => v.includes('TURN_SERVER_URL')));
    }
  );
});
