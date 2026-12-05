import type { Server as HttpServer } from 'node:http';
import type { InlineConfig } from 'vite';

export interface ViteMiddlewareOptions {
  nodeEnv: string;
  appUrl: string;
  disableHmr: boolean;
  httpServer?: HttpServer;
}

/**
 * Resolves Vite middleware configuration for both local development and
 * HTTPS reverse proxies (such as Cloud Run *.run.app).
 * Never hardcodes hostnames; derives clientPort only when APP_URL is an
 * external HTTPS proxy origin so the browser uses the proxy's TLS port (443)
 * while attaching Vite's WebSocket listener directly to Express's httpServer.
 */
export function buildViteMiddlewareConfig(options: ViteMiddlewareOptions): InlineConfig {
  const isHttpsProxy = (() => {
    if (!options.appUrl.startsWith('https://')) return false;
    try {
      const parsed = new URL(options.appUrl);
      return parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1';
    } catch {
      return false;
    }
  })();

  let clientPort: number | undefined;
  if (isHttpsProxy) {
    try {
      const parsed = new URL(options.appUrl);
      clientPort = parsed.port ? Number(parsed.port) : 443;
    } catch {
      clientPort = 443;
    }
  }

  return {
    appType: 'spa',
    server: {
      middlewareMode: true,
      allowedHosts: true,
      hmr: options.disableHmr ? false : true,
      watch: options.disableHmr ? null : {},
      ws: options.disableHmr
        ? false
        : {
            server: options.httpServer,
            path: '/__vite_hmr',
            ...(clientPort ? { clientPort } : {}),
          },
    },
  };
}
