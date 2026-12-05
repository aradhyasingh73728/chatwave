import dotenv from 'dotenv';
import { generateVAPIDKeys } from 'web-push';
import type { ServiceConfigStatus } from '../../shared/types.js';

dotenv.config();

const DEFAULT_VAPID_SUBJECT = 'mailto:admin@chatwave.app';
const MAILTO_SUBJECT_REGEX = /^mailto:[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/i;

export interface ResolvedVapidConfig {
  configured: boolean;
  publicKey: string | null;
  privateKey: string | null;
  subject: string;
  source: 'env' | 'generated_dev' | 'unconfigured';
}

let cachedDevVapidKeys: { publicKey: string; privateKey: string } | null = null;

export function resolveValidVapidSubject(rawSubject?: string): string {
  const trimmed = (rawSubject || '').trim();
  if (MAILTO_SUBJECT_REGEX.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_VAPID_SUBJECT;
}

export function isProductionEnv(): boolean {
  return (process.env.NODE_ENV || 'development').toLowerCase() === 'production';
}

export const env = {
  get port(): number {
    return Number(process.env.PORT || 3000);
  },
  get nodeEnv(): string {
    return process.env.NODE_ENV || 'development';
  },
  get appUrl(): string {
    return process.env.APP_URL || 'http://localhost:3000';
  },
  get supabaseUrl(): string {
    return process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  },
  get supabaseAnonKey(): string {
    return process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  },
  get supabaseServiceRoleKey(): string {
    return process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  },
  get vapidPublicKey(): string {
    return process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '';
  },
  get vapidPrivateKey(): string {
    return process.env.VAPID_PRIVATE_KEY || '';
  },
  get vapidSubject(): string {
    return resolveValidVapidSubject(process.env.VAPID_SUBJECT);
  },
  get turnServerUrl(): string {
    return (process.env.TURN_SERVER_URL || '').trim();
  },
  get turnUsername(): string {
    return (process.env.TURN_USERNAME || '').trim();
  },
  get turnCredential(): string {
    return (process.env.TURN_CREDENTIAL || '').trim();
  },
};

/**
 * Resolves VAPID credentials for Web Push:
 * - Uses configured VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY when both are present.
 * - During non-production development, generates a genuine in-memory EC P-256 keypair
 *   using official `web-push` if keys are omitted (never writes or logs private keys).
 * - In production without explicit VAPID keys, gracefully disables Web Push without crashing.
 */
export function getRuntimeVapidConfig(): ResolvedVapidConfig {
  const serverPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const vitePub = (process.env.VITE_VAPID_PUBLIC_KEY || '').trim();
  const envPublicKey = serverPub || vitePub;
  const envPrivateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = resolveValidVapidSubject(process.env.VAPID_SUBJECT);

  if (envPublicKey && envPrivateKey) {
    return {
      configured: true,
      publicKey: envPublicKey,
      privateKey: envPrivateKey,
      subject,
      source: 'env',
    };
  }

  if (!isProductionEnv()) {
    if (!cachedDevVapidKeys) {
      cachedDevVapidKeys = generateVAPIDKeys();
    }
    return {
      configured: true,
      publicKey: cachedDevVapidKeys.publicKey,
      privateKey: cachedDevVapidKeys.privateKey,
      subject,
      source: 'generated_dev',
    };
  }

  return {
    configured: false,
    publicKey: null,
    privateKey: null,
    subject,
    source: 'unconfigured',
  };
}

export interface ResolvedFcmConfig {
  configured: boolean;
  projectId: string | null;
  clientEmail: string | null;
  privateKey: string | null;
}

/**
 * Resolves Firebase Cloud Messaging (FCM HTTP v1) credentials strictly on the server.
 * Supports either FIREBASE_SERVICE_ACCOUNT_JSON or FCM_PROJECT_ID + FCM_CLIENT_EMAIL + FCM_PRIVATE_KEY.
 * Returns configured: false cleanly when omitted so browser chat & Web Push continue unaffected.
 */
export function getRuntimeFcmConfig(): ResolvedFcmConfig {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      const projectId = (parsed.project_id || '').trim();
      const clientEmail = (parsed.client_email || '').trim();
      const privateKey = (parsed.private_key || '').replace(/\\n/g, '\n').trim();
      if (projectId && clientEmail && privateKey) {
        return { configured: true, projectId, clientEmail, privateKey };
      }
    } catch {
      // Ignore malformed JSON and fall through to individual env vars
    }
  }

  const projectId = (process.env.FCM_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = (
    process.env.FCM_CLIENT_EMAIL ||
    process.env.FIREBASE_CLIENT_EMAIL ||
    ''
  ).trim();
  const privateKey = (
    process.env.FCM_PRIVATE_KEY ||
    process.env.FIREBASE_PRIVATE_KEY ||
    ''
  )
    .replace(/\\n/g, '\n')
    .trim();

  if (projectId && clientEmail && privateKey) {
    return { configured: true, projectId, clientEmail, privateKey };
  }

  return {
    configured: false,
    projectId: null,
    clientEmail: null,
    privateKey: null,
  };
}

export function resetDevVapidCacheForTests(): void {
  cachedDevVapidKeys = null;
}

export function getServiceConfigStatus(): ServiceConfigStatus {
  const requiredMissingEnvVars: string[] = [];
  const optionalMissingEnvVars: string[] = [];

  if (!env.supabaseUrl) requiredMissingEnvVars.push('VITE_SUPABASE_URL / SUPABASE_URL');
  if (!env.supabaseAnonKey) requiredMissingEnvVars.push('VITE_SUPABASE_ANON_KEY');
  if (!env.supabaseServiceRoleKey) requiredMissingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');

  const vapid = getRuntimeVapidConfig();
  if (vapid.source !== 'env') {
    optionalMissingEnvVars.push('VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VITE_VAPID_PUBLIC_KEY');
  }

  const fcm = getRuntimeFcmConfig();
  if (!fcm.configured) {
    optionalMissingEnvVars.push('FIREBASE_SERVICE_ACCOUNT_JSON (or FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY)');
  }

  const turnConfigured = Boolean(env.turnServerUrl && env.turnUsername && env.turnCredential);
  if (!turnConfigured) {
    optionalMissingEnvVars.push('TURN_SERVER_URL, TURN_USERNAME, TURN_CREDENTIAL');
  }

  const webrtcMode = turnConfigured ? 'stun_and_turn' : 'stun_only_dev';
  const webrtcNotice = turnConfigured
    ? 'STUN and authenticated TURN relay servers are active for production WebRTC calls.'
    : 'STUN-only mode is active for basic WebRTC connectivity testing. Production calling requires a properly configured TURN server.';

  return {
    supabaseConfigured: Boolean(env.supabaseUrl && env.supabaseAnonKey),
    supabaseAdminConfigured: Boolean(env.supabaseUrl && env.supabaseServiceRoleKey),
    webPushConfigured: vapid.configured,
    fcmConfigured: fcm.configured,
    vapidSource: vapid.source,
    turnConfigured,
    webrtcMode,
    webrtcNotice,
    appUrl: env.appUrl,
    iceServersCount: turnConfigured ? 3 : 2,
    missingEnvVars: requiredMissingEnvVars,
    requiredMissingEnvVars,
    optionalMissingEnvVars,
  };
}
