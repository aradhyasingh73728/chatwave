import { Capacitor } from '@capacitor/core';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
export {
  isValidE164Phone,
  mapSupabasePhoneAuthError,
  normalizeE164Phone,
} from '../../shared/phoneAuth';

const supabaseUrl = (import.meta.env?.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim();

export let isSupabaseClientConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export let supabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function configureSupabaseClient(urlRaw: string, anonKeyRaw: string): boolean {
  const url = urlRaw.trim();
  const anonKey = anonKeyRaw.trim();
  if (!url || !anonKey) return false;
  if (supabase && isSupabaseClientConfigured) return true;

  supabase = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  isSupabaseClientConfigured = true;
  return true;
}

export function getOAuthRedirectUrl(): string {
  if (Capacitor.isNativePlatform()) {
    return 'chatwave://auth-callback';
  }
  return window.location.origin;
}

export async function handleSupabaseDeepLinkUrl(rawUrl: string): Promise<boolean> {
  if (!rawUrl) return false;
  const isAuthCallback =
    rawUrl.startsWith('chatwave://auth-callback') ||
    rawUrl.includes('access_token=') ||
    rawUrl.includes('code=');

  if (!isAuthCallback || !supabase) {
    return rawUrl.startsWith('chatwave://auth-callback');
  }

  try {
    const parsed = new URL(rawUrl);
    const code = parsed.searchParams.get('code');
    if (code) {
      await supabase.auth.exchangeCodeForSession(code);
      return true;
    }

    const hash = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
    if (hash) {
      const hashParams = new URLSearchParams(hash);
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      if (accessToken && refreshToken) {
        await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        return true;
      }
    }
  } catch {
    return true;
  }

  return true;
}
