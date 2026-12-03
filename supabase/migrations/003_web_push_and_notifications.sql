-- ============================================================================
-- ChatWave Migration 003: Optional Notifications & Web Push (VAPID)
-- Prerequisite: Run 001_initial_schema.sql and 002_rls_and_storage.sql first.
-- Non-destructive additive migration (preserves all existing database tables).
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Missing prerequisite table public.profiles. Execute 001_initial_schema.sql and 002_rls_and_storage.sql before 003_web_push_and_notifications.sql.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('message', 'group', 'call', 'system')),
  title text NOT NULL,
  body text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.web_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_web_push_user_active
  ON public.web_push_subscriptions (user_id) WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_web_push_updated_at ON public.web_push_subscriptions;
CREATE TRIGGER trg_web_push_updated_at
  BEFORE UPDATE ON public.web_push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable RLS on both optional notification tables
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Security Hardening: notifications
-- Clients receive live notifications via Supabase Realtime (SELECT only).
-- Inserts/updates/deletes occur strictly via server-side service_role routes.
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;

DROP POLICY IF EXISTS "notifications_own_all" ON public.notifications;
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- Security Hardening: web_push_subscriptions
-- Stores sensitive push endpoints + VAPID p256dh/auth secrets.
-- Strictly server-side only (service_role); blocked from all frontend/PostgREST queries.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "web_push_own_all" ON public.web_push_subscriptions;
REVOKE ALL ON TABLE public.web_push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.web_push_subscriptions TO service_role;

-- ----------------------------------------------------------------------------
-- Supabase Realtime Publication Check & Registration
-- Creates supabase_realtime if absent, then safely registers public.notifications.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;
