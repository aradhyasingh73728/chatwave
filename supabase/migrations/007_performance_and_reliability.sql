-- ============================================================================
-- ChatWave Migration 007: Performance Indexes & Real-Time Reliability
-- Prerequisite: Migrations 001..006 applied.
-- Non-destructive & idempotent (preserves all existing data & RLS).
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL
     OR to_regclass('public.messages') IS NULL
     OR to_regclass('public.statuses') IS NULL THEN
    RAISE EXCEPTION 'Migration 007 prerequisite missing: run migrations 001..006 first.';
  END IF;
END $$;

-- Fast reverse-chronological pagination & unread/receipt lookups
CREATE INDEX IF NOT EXISTS idx_message_receipts_msg_user_status
  ON public.message_receipts (message_id, user_id, status);

CREATE INDEX IF NOT EXISTS idx_messages_conv_sender_created
  ON public.messages (conversation_id, sender_id, created_at DESC);

-- Fast active status queries & viewer list lookups
CREATE INDEX IF NOT EXISTS idx_statuses_user_expires_created
  ON public.statuses (user_id, expires_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_status_views_status_viewed
  ON public.status_views (status_id, viewed_at DESC);

-- Fast active subscription lookup & notifications feed lookup
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contacts_contact_user_id
  ON public.contacts (contact_user_id)
  WHERE contact_user_id IS NOT NULL;

-- Safe non-destructive realtime publication check for statuses
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'statuses'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.statuses;
    END IF;
  END IF;
END $$;
