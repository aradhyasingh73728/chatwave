import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from '../server/app.js';
import { buildViteMiddlewareConfig } from '../server/config/viteHmr.js';
import { attachSocketServer } from '../server/socket/index.js';
import {
  isValidE164Phone,
  mapSupabasePhoneAuthError,
  normalizeE164Phone,
} from '../shared/phoneAuth.js';

test('AuthScreen: streamlined phone-only sign-in without Google login or System Setup clutter', () => {
  const authSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AuthScreen.tsx'),
    'utf8'
  );
  assert.equal(authSource.includes('Continue with Google'), false);
  assert.equal(authSource.includes('System Setup'), false);
  assert.equal(authSource.includes('Private messaging built for speed'), false);
  assert.equal(authSource.includes('chatwave_welcome_art'), false);
  assert.equal(authSource.includes('Supabase Credentials Required'), false);
  assert.ok(authSource.includes('signInWithOtp'));
});

test('Phone Auth: E.164 normalization and validation handles formatting cleanly', () => {
  assert.equal(normalizeE164Phone(' +1 (415) 555-2671 '), '+14155552671');
  assert.equal(isValidE164Phone('+14155552671'), true);
  assert.equal(isValidE164Phone('+919876543210'), true);
  assert.equal(isValidE164Phone('4155552671'), false);
  assert.equal(isValidE164Phone('+01234567'), false);
});

test('Phone Auth: maps Unsupported phone provider to actionable diagnostic without bypassing OTP', () => {
  const diag = mapSupabasePhoneAuthError('Unsupported phone provider');
  assert.equal(diag.diagnosticCode, 'UNSUPPORTED_PHONE_PROVIDER');
  assert.equal(diag.isProviderConfigIssue, true);
  assert.match(diag.userMessage, /Authentication -> Providers -> Phone/i);

  const invalidOtp = mapSupabasePhoneAuthError('Token has expired or is invalid');
  assert.equal(invalidOtp.diagnosticCode, 'INVALID_OR_EXPIRED_OTP');
  assert.equal(invalidOtp.isProviderConfigIssue, false);
});

test('Vite HMR: resolves ws config for local dev, HTTPS proxy, and DISABLE_HMR', () => {
  const dummyServer = http.createServer();

  const localCfg = buildViteMiddlewareConfig({
    nodeEnv: 'development',
    appUrl: 'http://localhost:3000',
    disableHmr: false,
    httpServer: dummyServer,
  });
  assert.equal(localCfg.server?.allowedHosts, true);
  assert.ok(typeof localCfg.server?.ws === 'object');
  assert.equal(localCfg.server.ws.path, '/__vite_hmr');
  assert.equal(localCfg.server.ws.clientPort, undefined);
  assert.equal(localCfg.server.ws.server, dummyServer);

  const proxyCfg = buildViteMiddlewareConfig({
    nodeEnv: 'development',
    appUrl: 'https://ais-dev-example.asia-northeast1.run.app',
    disableHmr: false,
    httpServer: dummyServer,
  });
  assert.ok(typeof proxyCfg.server?.ws === 'object');
  assert.equal(proxyCfg.server.ws.path, '/__vite_hmr');
  assert.equal(proxyCfg.server.ws.clientPort, 443);

  const disabledCfg = buildViteMiddlewareConfig({
    nodeEnv: 'development',
    appUrl: 'https://ais-dev-example.asia-northeast1.run.app',
    disableHmr: true,
    httpServer: dummyServer,
  });
  assert.equal(disabledCfg.server?.hmr, false);
  assert.equal(disabledCfg.server?.ws, false);
  assert.equal(disabledCfg.server?.watch, null);
});

test('Vite HMR: Express + Socket.IO + Vite middleware upgrades vite-hmr WebSocket cleanly without 24678', async () => {
  const app = createApiApp();
  const httpServer = http.createServer(app);
  attachSocketServer(httpServer, {
    destroyUpgrade: false,
    verifyToken: async () => ({ id: 'test-user' }),
  });

  const vite = await createViteServer(
    buildViteMiddlewareConfig({
      nodeEnv: 'development',
      appUrl: 'http://localhost:3000',
      disableHmr: false,
      httpServer,
    })
  );
  app.use(vite.middlewares);

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = httpServer.address() as { port: number };

  try {
    // 1. Verify /@vite/client does not target legacy port 24678 and uses /__vite_hmr
    const clientRes = await fetch(`http://127.0.0.1:${addr.port}/@vite/client`);
    assert.equal(clientRes.status, 200);
    const clientCode = await clientRes.text();
    assert.ok(clientCode.includes('/__vite_hmr'), 'Expected /__vite_hmr base path in @vite/client');
    assert.equal(clientCode.includes('24678'), false, 'Must not fall back to port 24678');

    // 2. Verify live HTTP -> WebSocket 101 upgrade handshake on /__vite_hmr
    const tokenMatch = clientCode.match(/const wsToken = "([^"]+)"/);
    const wsToken = tokenMatch?.[1] || '';
    const key = crypto.randomBytes(16).toString('base64');

    const upgradeRes = await new Promise<{ statusCode?: number; protocol?: string | string[] }>(
      (resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port: addr.port,
          path: `/__vite_hmr?token=${encodeURIComponent(wsToken)}`,
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Version': '13',
            'Sec-WebSocket-Key': key,
            'Sec-WebSocket-Protocol': 'vite-hmr',
          },
        });
        req.on('upgrade', (res, socket) => {
          const out = {
            statusCode: res.statusCode,
            protocol: res.headers['sec-websocket-protocol'],
          };
          socket.destroy();
          resolve(out);
        });
        req.on('response', (res) => {
          reject(new Error(`Expected 101 WebSocket upgrade, got HTTP ${res.statusCode}`));
        });
        req.on('error', reject);
        req.end();
      }
    );

    assert.equal(upgradeRes.statusCode, 101);
    assert.equal(upgradeRes.protocol, 'vite-hmr');
  } finally {
    await vite.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
});
