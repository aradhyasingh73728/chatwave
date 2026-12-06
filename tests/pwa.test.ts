import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();

test('PWA Manifest: manifest.webmanifest has required installability fields and exact icon paths', () => {
  const manifestPath = path.resolve(ROOT, 'public/manifest.webmanifest');
  assert.equal(fs.existsSync(manifestPath), true, 'public/manifest.webmanifest must exist');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    id?: string;
    name?: string;
    short_name?: string;
    start_url?: string;
    scope?: string;
    display?: string;
    orientation?: string;
    theme_color?: string;
    background_color?: string;
    icons?: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
  };

  assert.equal(manifest.id, '/');
  assert.equal(manifest.name, 'ChatWave');
  assert.equal(manifest.short_name, 'ChatWave');
  assert.ok((manifest.short_name || '').length <= 12);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.ok(manifest.orientation?.includes('portrait'));
  assert.ok(manifest.theme_color);
  assert.ok(manifest.background_color);

  const icons = manifest.icons || [];
  assert.equal(icons.length, 3);
  assert.deepEqual(
    icons.find((i) => i.src === '/icons/icon-192.png'),
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }
  );
  assert.deepEqual(
    icons.find((i) => i.src === '/icons/icon-512.png'),
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }
  );
  assert.deepEqual(
    icons.find((i) => i.src === '/icons/icon-maskable-512.png'),
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  );
});

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(buf.subarray(0, 8).equals(pngMagic), true, `${path.basename(filePath)} must be a valid PNG`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `${path.basename(filePath)} missing IHDR chunk`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test('PWA Icons & HTML Head: all 4 PNG icons have exact dimensions, index.html captures beforeinstallprompt, and offline.html exists', () => {
  assert.equal(fs.existsSync(path.resolve(ROOT, 'public/icons')), true);
  assert.equal(fs.existsSync(path.resolve(ROOT, 'public/offline.html')), true);

  assert.deepEqual(readPngDimensions(path.resolve(ROOT, 'public/icons/icon-192.png')), {
    width: 192,
    height: 192,
  });
  assert.deepEqual(readPngDimensions(path.resolve(ROOT, 'public/icons/icon-512.png')), {
    width: 512,
    height: 512,
  });
  assert.deepEqual(readPngDimensions(path.resolve(ROOT, 'public/icons/icon-maskable-512.png')), {
    width: 512,
    height: 512,
  });
  assert.deepEqual(readPngDimensions(path.resolve(ROOT, 'public/icons/apple-touch-icon.png')), {
    width: 180,
    height: 180,
  });

  const html = fs.readFileSync(path.resolve(ROOT, 'index.html'), 'utf8');
  assert.match(html, /rel="manifest"\s+href="\/manifest\.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon"[^>]*href="\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /rel="icon"[^>]*href="\/icons\/icon-192\.png"/);
  assert.match(html, /name="apple-mobile-web-app-capable"\s+content="yes"/);
  assert.match(html, /name="mobile-web-app-capable"\s+content="yes"/);
  assert.match(html, /beforeinstallprompt/);
});

test('Service Worker: unified src/sw.ts handles push, offline fallback, safe updates, and avoids duplicate registrations', () => {
  assert.equal(
    fs.existsSync(path.resolve(ROOT, 'public/sw.js')),
    false,
    'Legacy public/sw.js must be replaced by unified src/sw.ts to avoid duplicate SW files'
  );

  const swSource = fs.readFileSync(path.resolve(ROOT, 'src/sw.ts'), 'utf8');
  assert.match(swSource, /precacheAndRoute/);
  assert.match(swSource, /SKIP_WAITING/);
  assert.match(swSource, /NetworkOnly/);
  assert.match(swSource, /\/api\//);
  assert.match(swSource, /firebase-messaging-sw\.js/);
  assert.match(swSource, /\/offline\.html/);
  assert.match(swSource, /addEventListener\('push'/);
  assert.match(swSource, /addEventListener\('notificationclick'/);
  assert.match(swSource, /CHATWAVE_NOTIFICATION_CLICK/);

  const webPushSource = fs.readFileSync(path.resolve(ROOT, 'src/lib/webPush.ts'), 'utf8');
  assert.equal(
    webPushSource.includes("navigator.serviceWorker.register('/sw.js')"),
    false,
    'webPush.ts must reuse ensurePwaServiceWorkerRegistered instead of registering a duplicate SW'
  );
  assert.match(webPushSource, /ensurePwaServiceWorkerRegistered/);
});
