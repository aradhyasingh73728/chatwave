import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApiApp } from '../server/app.js';
import {
  getAllowedCorsOrigins,
  isCorsOriginAllowed,
  PRODUCTION_RENDER_ORIGIN,
} from '../server/config/cors.js';
import {
  PRODUCTION_RENDER_BACKEND_URL,
  resolveBackendConfig,
  resolveUrlWithBase,
} from '../src/lib/apiConfig.js';

const app = createApiApp();

test('Client API Config: uses same-origin on web and Render URL on native Capacitor Android', () => {
  const webConfig = resolveBackendConfig({ isNativePlatform: false, configuredBaseUrl: '' });
  assert.equal(webConfig.apiBaseUrl, '');
  assert.equal(webConfig.socketUrl, '/');
  assert.equal(webConfig.mode, 'same_origin_web');
  assert.equal(resolveUrlWithBase('/api/health', webConfig.apiBaseUrl), '/api/health');

  const nativeDefault = resolveBackendConfig({ isNativePlatform: true, configuredBaseUrl: '' });
  assert.equal(nativeDefault.apiBaseUrl, PRODUCTION_RENDER_BACKEND_URL);
  assert.equal(nativeDefault.socketUrl, PRODUCTION_RENDER_BACKEND_URL);
  assert.equal(nativeDefault.mode, 'capacitor_production');
  assert.equal(
    resolveUrlWithBase('/api/conversations', nativeDefault.apiBaseUrl),
    'https://chatwave-n49p.onrender.com/api/conversations'
  );

  // Absolute Supabase Storage signed URLs must never be rewritten
  const signedUrl = 'https://xyz.supabase.co/storage/v1/object/sign/chat-media/a.bin?token=123';
  assert.equal(resolveUrlWithBase(signedUrl, nativeDefault.apiBaseUrl), signedUrl);
});

test('Client API Config: respects explicit VITE_API_BASE_URL override', () => {
  const localDev = resolveBackendConfig({
    isNativePlatform: true,
    configuredBaseUrl: 'http://10.0.2.2:3000/',
  });
  assert.equal(localDev.apiBaseUrl, 'http://10.0.2.2:3000');
  assert.equal(localDev.socketUrl, 'http://10.0.2.2:3000');
  assert.equal(localDev.mode, 'explicit_env');
});

test('CORS: allows Capacitor WebView origins, Render production origin, and HTTPS run.app while rejecting untrusted origins', () => {
  const allowed = getAllowedCorsOrigins();
  assert.ok(allowed.includes('https://localhost'));
  assert.ok(allowed.includes('capacitor://localhost'));
  assert.ok(allowed.includes('http://localhost'));
  assert.ok(allowed.includes(PRODUCTION_RENDER_ORIGIN));

  assert.equal(isCorsOriginAllowed('https://localhost'), true);
  assert.equal(isCorsOriginAllowed('capacitor://localhost'), true);
  assert.equal(isCorsOriginAllowed('https://chatwave-n49p.onrender.com'), true);
  assert.equal(isCorsOriginAllowed('https://ais-dev-abc123.us-west2.run.app'), true);
  assert.equal(isCorsOriginAllowed(undefined), true);

  assert.equal(isCorsOriginAllowed('https://evil-phishing-site.com'), false);
  assert.equal(isCorsOriginAllowed('http://evil.run.app'), false);
});

test('CORS HTTP preflight: OPTIONS /api/profiles/me succeeds for Capacitor origin https://localhost', async () => {
  const res = await request(app)
    .options('/api/profiles/me')
    .set('Origin', 'https://localhost')
    .set('Access-Control-Request-Method', 'GET')
    .set('Access-Control-Request-Headers', 'authorization,content-type');

  assert.equal(res.status, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'https://localhost');
  assert.equal(res.headers['access-control-allow-credentials'], 'true');
});
