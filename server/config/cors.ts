import { env, isProductionEnv } from './env.js';

export const PRODUCTION_RENDER_ORIGIN = 'https://chatwave-n49p.onrender.com';

const CAPACITOR_WEBVIEW_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
];

const LOCAL_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

function normalizeOrigin(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return null;

  // Allow custom Capacitor schemes like capacitor://localhost
  if (/^(capacitor|ionic):\/\/[a-z0-9.-]+(:\d+)?$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function getAllowedCorsOrigins(extraOrigins?: string[]): string[] {
  const set = new Set<string>(CAPACITOR_WEBVIEW_ORIGINS);
  set.add(PRODUCTION_RENDER_ORIGIN);

  const normalizedAppUrl = normalizeOrigin(env.appUrl);
  if (normalizedAppUrl) {
    set.add(normalizedAppUrl);
  }

  const envExtra = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => normalizeOrigin(item))
    .filter((item): item is string => Boolean(item));
  for (const origin of envExtra) {
    set.add(origin);
  }

  if (!isProductionEnv()) {
    for (const devOrigin of LOCAL_DEV_ORIGINS) {
      set.add(devOrigin);
    }
  }

  for (const extra of extraOrigins || []) {
    const normalized = normalizeOrigin(extra);
    if (normalized) set.add(normalized);
  }

  return Array.from(set);
}

export function isCorsOriginAllowed(
  origin: string | undefined,
  extraOrigins?: string[]
): boolean {
  // Requests without Origin (native Android system requests, health checks, server-to-server)
  if (!origin) return true;

  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;

  const allowed = getAllowedCorsOrigins(extraOrigins);
  if (allowed.includes(normalized)) {
    return true;
  }

  // Allow HTTPS Cloud Run / AI Studio preview hosts
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app')) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function createCorsOriginCallback(extraOrigins?: string[]) {
  return (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    if (isCorsOriginAllowed(origin, extraOrigins)) {
      cb(null, true);
      return;
    }
    cb(null, false);
  };
}
