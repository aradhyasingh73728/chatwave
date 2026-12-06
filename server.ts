import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './server/app.js';
import { env } from './server/config/env.js';
import { buildViteMiddlewareConfig } from './server/config/viteHmr.js';
import { startStatusCleanupScheduler } from './server/services/statusCleanupService.js';
import { attachSocketServer } from './server/socket/index.js';

async function startServer() {
  const app = createApiApp();
  const httpServer = http.createServer(app);

  attachSocketServer(httpServer, {
    destroyUpgrade: env.nodeEnv === 'production',
  });
  startStatusCleanupScheduler();

  if (env.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const viteConfig = buildViteMiddlewareConfig({
      nodeEnv: env.nodeEnv,
      appUrl: env.appUrl,
      disableHmr,
      httpServer,
    });
    const vite = await createViteServer(viteConfig);
    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const patchedCode = transformed.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR disabled (DISABLE_HMR=true): WebSocket skipped */'
            )
            .replace(
              'else throw new SendBeforeConnectError("send was called before connect");',
              'else return;'
            )
            .replace(
              'else throw new SendBeforeConnectError("invoke was called before connect");',
              'else return;'
            );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(patchedCode);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);

    const wsInfo =
      disableHmr
        ? 'disabled (DISABLE_HMR=true)'
        : `attached to HTTP server at /__vite_hmr (appUrl=${env.appUrl})`;
    console.log(`[ChatWave] Vite middleware active; HMR WebSocket ${wsInfo}`);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      console.warn(
        `[ChatWave] Production static bundle not found at ${indexHtmlPath}. Run "npm run build" before starting in production.`
      );
    }
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  }

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`[ChatWave] Server listening on http://0.0.0.0:${env.port} (${env.nodeEnv})`);
  });
}

startServer().catch((err) => {
  console.error('[ChatWave] Fatal startup error:', err);
  process.exit(1);
});
