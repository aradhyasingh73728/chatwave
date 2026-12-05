-- ============================================================================
-- ChatWave Migration 005: Native Android/iOS Push Device Tokens (FCM)
-- Prerequisite: Run Migrations 001 -> 002 -> 003 -> 004 first.
-- Non-destructive & idempotent.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Migration 005 prerequisite missing: public.profiles does not exist. Run Migrations 001 and 002 first.';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.device_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  provider text NOT NULL DEFAULT 'fcm' CHECK (provider IN ('fcm')),
  token text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, device_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_user_active
  ON public.device_push_tokens(user_id, is_active)
  WHERE is_active = true;

ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;

-- Restrict device push tokens strictly to server-side service_role so FCM tokens
-- cannot be read or enumerated from browser/client Supabase queries.
DROP POLICY IF EXISTS "device_push_tokens_own" ON public.device_push_tokens;
REVOKE ALL ON TABLE public.device_push_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.device_push_tokens TO service_role;
