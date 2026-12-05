-- ============================================================================
-- ChatWave Migration 004: Monotonic Message Receipts & Atomic Unread Counts
-- Prerequisite: Run 001_initial_schema.sql and 002_rls_and_storage.sql first.
-- Non-destructive additive migration (preserves all existing data & RLS).
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.messages') IS NULL OR to_regclass('public.message_receipts') IS NULL THEN
    RAISE EXCEPTION 'Missing prerequisite tables public.messages / public.message_receipts. Execute Migrations 001 and 002 first.';
  END IF;
END $$;

-- Helpful composite lookup indexes (idempotent)
CREATE INDEX IF NOT EXISTS idx_message_receipts_msg_status
  ON public.message_receipts (message_id, status);

CREATE INDEX IF NOT EXISTS idx_messages_sender_client_id
  ON public.messages (conversation_id, sender_id, client_msg_id);

-- Enforce strictly monotonic receipt transitions: sent (1) -> delivered (2) -> read (3)
-- Prevents out-of-order network/socket events from moving status backwards.
CREATE OR REPLACE FUNCTION public.enforce_monotonic_receipt_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  old_rank integer;
  new_rank integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'delivered' AND NEW.delivered_at IS NULL THEN
      NEW.delivered_at := now();
    ELSIF NEW.status = 'read' THEN
      NEW.delivered_at := COALESCE(NEW.delivered_at, now());
      NEW.read_at := COALESCE(NEW.read_at, now());
    END IF;
    RETURN NEW;
  END IF;

  old_rank := CASE OLD.status
    WHEN 'sent' THEN 1
    WHEN 'delivered' THEN 2
    WHEN 'read' THEN 3
    ELSE 0
  END;

  new_rank := CASE NEW.status
    WHEN 'sent' THEN 1
    WHEN 'delivered' THEN 2
    WHEN 'read' THEN 3
    ELSE 0
  END;

  IF new_rank < old_rank THEN
    NEW.status := OLD.status;
    NEW.delivered_at := OLD.delivered_at;
    NEW.read_at := OLD.read_at;
    RETURN NEW;
  END IF;

  IF NEW.status = 'delivered' THEN
    NEW.delivered_at := COALESCE(OLD.delivered_at, NEW.delivered_at, now());
    NEW.read_at := OLD.read_at;
  ELSIF NEW.status = 'read' THEN
    NEW.delivered_at := COALESCE(OLD.delivered_at, NEW.delivered_at, now());
    NEW.read_at := COALESCE(OLD.read_at, NEW.read_at, now());
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_message_receipts_monotonic ON public.message_receipts;
CREATE TRIGGER trg_message_receipts_monotonic
  BEFORE INSERT OR UPDATE ON public.message_receipts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_monotonic_receipt_status();

-- Atomic single-query unread count increment for all recipients in a conversation
CREATE OR REPLACE FUNCTION public.increment_unread_for_recipients(
  p_conversation_id uuid,
  p_sender_id uuid
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.conversation_members
  SET unread_count = unread_count + 1
  WHERE conversation_id = p_conversation_id
    AND user_id <> p_sender_id;
$$;

REVOKE ALL ON FUNCTION public.increment_unread_for_recipients(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_unread_for_recipients(uuid, uuid) TO service_role;

-- Ensure Realtime publication tracks messages and message_receipts if needed
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'message_receipts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.message_receipts;
  END IF;
END $$;
