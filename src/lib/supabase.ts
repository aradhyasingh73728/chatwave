import { createClient, type SupabaseClient } from '@supabase/supabase-js';
export {
  isValidE164Phone,
  mapSupabasePhoneAuthError,
  normalizeE164Phone,
} from '../../shared/phoneAuth';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseClientConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseClientConfigured) {
  console.warn(
    '[ChatWave Auth] Supabase browser client is not configured (missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY).'
  );
}

export const supabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
