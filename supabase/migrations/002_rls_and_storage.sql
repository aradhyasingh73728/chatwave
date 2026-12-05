-- ============================================================================
-- ChatWave Migration 002: Row Level Security (RLS) Policies & Storage Buckets
-- Prerequisite: Run 001_initial_schema.sql first.
-- Non-destructive & idempotent (safe to re-run without dropping tables).
-- ============================================================================

-- Helper functions (SECURITY DEFINER to avoid recursive RLS evaluation)
CREATE OR REPLACE FUNCTION public.is_conversation_member(conv_id uuid, uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_members
    WHERE conversation_id = conv_id AND user_id = uid
  );
$$;

CREATE OR REPLACE FUNCTION public.is_group_admin(grp_id uuid, uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = grp_id AND user_id = uid AND role IN ('owner', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_blocked_pair(uid_a uuid, uid_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_users
    WHERE (blocker_id = uid_a AND blocked_id = uid_b)
       OR (blocker_id = uid_b AND blocked_id = uid_a)
  );
$$;

-- Enable RLS on every core table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.starred_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deleted_messages_for_user ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.status_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_sessions ENABLE ROW LEVEL SECURITY;

-- 1. PROFILES
DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
CREATE POLICY "profiles_select_authenticated" ON public.profiles
  FOR SELECT TO authenticated
  USING (account_deleted = false AND NOT public.is_blocked_pair(auth.uid(), id));

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- 2. USER SETTINGS
DROP POLICY IF EXISTS "settings_own_all" ON public.user_settings;
CREATE POLICY "settings_own_all" ON public.user_settings
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 3. CONTACTS
DROP POLICY IF EXISTS "contacts_own_all" ON public.contacts;
CREATE POLICY "contacts_own_all" ON public.contacts
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- 4. BLOCKED USERS
DROP POLICY IF EXISTS "blocked_own_all" ON public.blocked_users;
CREATE POLICY "blocked_own_all" ON public.blocked_users
  FOR ALL TO authenticated
  USING (blocker_id = auth.uid())
  WITH CHECK (blocker_id = auth.uid());

-- 5. REPORTS
DROP POLICY IF EXISTS "reports_insert_own" ON public.reports;
CREATE POLICY "reports_insert_own" ON public.reports
  FOR INSERT TO authenticated
  WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "reports_select_own" ON public.reports;
CREATE POLICY "reports_select_own" ON public.reports
  FOR SELECT TO authenticated
  USING (reporter_id = auth.uid());

-- 6. CONVERSATIONS & MEMBERS
DROP POLICY IF EXISTS "conversations_select_member" ON public.conversations;
CREATE POLICY "conversations_select_member" ON public.conversations
  FOR SELECT TO authenticated
  USING (public.is_conversation_member(id, auth.uid()));

DROP POLICY IF EXISTS "conversations_insert_creator" ON public.conversations;
CREATE POLICY "conversations_insert_creator" ON public.conversations
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS "conv_members_select_member" ON public.conversation_members;
CREATE POLICY "conv_members_select_member" ON public.conversation_members
  FOR SELECT TO authenticated
  USING (public.is_conversation_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "conv_members_update_own" ON public.conversation_members;
CREATE POLICY "conv_members_update_own" ON public.conversation_members
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 7. GROUPS & GROUP MEMBERS
DROP POLICY IF EXISTS "groups_select_member" ON public.groups;
CREATE POLICY "groups_select_member" ON public.groups
  FOR SELECT TO authenticated
  USING (public.is_conversation_member(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "groups_update_admin" ON public.groups;
CREATE POLICY "groups_update_admin" ON public.groups
  FOR UPDATE TO authenticated
  USING (public.is_group_admin(conversation_id, auth.uid()))
  WITH CHECK (public.is_group_admin(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "group_members_select_member" ON public.group_members;
CREATE POLICY "group_members_select_member" ON public.group_members
  FOR SELECT TO authenticated
  USING (public.is_conversation_member(group_id, auth.uid()));

DROP POLICY IF EXISTS "group_members_manage_admin" ON public.group_members;
CREATE POLICY "group_members_manage_admin" ON public.group_members
  FOR ALL TO authenticated
  USING (public.is_group_admin(group_id, auth.uid()))
  WITH CHECK (public.is_group_admin(group_id, auth.uid()));

-- 8. MESSAGES, STARRED, DELETED, RECEIPTS, REACTIONS, ATTACHMENTS
DROP POLICY IF EXISTS "messages_select_member" ON public.messages;
CREATE POLICY "messages_select_member" ON public.messages
  FOR SELECT TO authenticated
  USING (
    public.is_conversation_member(conversation_id, auth.uid())
    AND NOT EXISTS (
      SELECT 1 FROM public.deleted_messages_for_user d
      WHERE d.message_id = id AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "messages_insert_member" ON public.messages;
CREATE POLICY "messages_insert_member" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.is_conversation_member(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "messages_update_sender_or_pin" ON public.messages;
DROP POLICY IF EXISTS "messages_update_sender_own" ON public.messages;
CREATE POLICY "messages_update_sender_own" ON public.messages
  FOR UPDATE TO authenticated
  USING (
    sender_id = auth.uid()
    AND public.is_conversation_member(conversation_id, auth.uid())
  )
  WITH CHECK (
    sender_id = auth.uid()
    AND public.is_conversation_member(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "starred_own_all" ON public.starred_messages;
CREATE POLICY "starred_own_all" ON public.starred_messages
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "deleted_for_me_own_all" ON public.deleted_messages_for_user;
CREATE POLICY "deleted_for_me_own_all" ON public.deleted_messages_for_user
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "receipts_select_member" ON public.message_receipts;
CREATE POLICY "receipts_select_member" ON public.message_receipts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "receipts_upsert_own" ON public.message_receipts;
CREATE POLICY "receipts_upsert_own" ON public.message_receipts
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "reactions_select_member" ON public.message_reactions;
CREATE POLICY "reactions_select_member" ON public.message_reactions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "reactions_own_write" ON public.message_reactions;
CREATE POLICY "reactions_own_write" ON public.message_reactions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "attachments_select_member" ON public.attachments;
CREATE POLICY "attachments_select_member" ON public.attachments
  FOR SELECT TO authenticated
  USING (
    uploader_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "attachments_insert_own" ON public.attachments;
CREATE POLICY "attachments_insert_own" ON public.attachments
  FOR INSERT TO authenticated
  WITH CHECK (uploader_id = auth.uid());

-- 9. STATUSES & VIEWS
DROP POLICY IF EXISTS "statuses_select_permitted" ON public.statuses;
CREATE POLICY "statuses_select_permitted" ON public.statuses
  FOR SELECT TO authenticated
  USING (
    expires_at > now()
    AND NOT public.is_blocked_pair(auth.uid(), user_id)
    AND (
      user_id = auth.uid()
      OR (
        privacy_mode = 'contacts'
        AND EXISTS (SELECT 1 FROM public.contacts c WHERE c.owner_id = user_id AND c.contact_user_id = auth.uid())
      )
      OR (
        privacy_mode = 'except'
        AND EXISTS (SELECT 1 FROM public.contacts c WHERE c.owner_id = user_id AND c.contact_user_id = auth.uid())
        AND NOT (auth.uid() = ANY(excluded_user_ids))
      )
      OR (
        privacy_mode = 'only'
        AND auth.uid() = ANY(allowed_user_ids)
      )
    )
  );

DROP POLICY IF EXISTS "statuses_own_write" ON public.statuses;
CREATE POLICY "statuses_own_write" ON public.statuses
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "status_views_insert_viewer" ON public.status_views;
CREATE POLICY "status_views_insert_viewer" ON public.status_views
  FOR INSERT TO authenticated
  WITH CHECK (viewer_id = auth.uid());

DROP POLICY IF EXISTS "status_views_select_owner_or_viewer" ON public.status_views;
CREATE POLICY "status_views_select_owner_or_viewer" ON public.status_views
  FOR SELECT TO authenticated
  USING (
    viewer_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.statuses s WHERE s.id = status_id AND s.user_id = auth.uid())
  );

-- 10. CALLS
DROP POLICY IF EXISTS "calls_select_participant" ON public.calls;
CREATE POLICY "calls_select_participant" ON public.calls
  FOR SELECT TO authenticated
  USING (
    caller_id = auth.uid()
    OR callee_id = auth.uid()
    OR (conversation_id IS NOT NULL AND public.is_conversation_member(conversation_id, auth.uid()))
  );

DROP POLICY IF EXISTS "calls_insert_caller" ON public.calls;
CREATE POLICY "calls_insert_caller" ON public.calls
  FOR INSERT TO authenticated
  WITH CHECK (caller_id = auth.uid());

DROP POLICY IF EXISTS "calls_update_participant" ON public.calls;
CREATE POLICY "calls_update_participant" ON public.calls
  FOR UPDATE TO authenticated
  USING (caller_id = auth.uid() OR callee_id = auth.uid())
  WITH CHECK (caller_id = auth.uid() OR callee_id = auth.uid());

-- 11. LEGACY PUSH TOKENS (server-only) & E2EE DEVICE SESSIONS
DROP POLICY IF EXISTS "push_tokens_own_all" ON public.push_tokens;
REVOKE ALL ON TABLE public.push_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.push_tokens TO service_role;

DROP POLICY IF EXISTS "device_sessions_select_authenticated" ON public.device_sessions;
CREATE POLICY "device_sessions_select_authenticated" ON public.device_sessions
  FOR SELECT TO authenticated
  USING (NOT public.is_blocked_pair(auth.uid(), user_id));

DROP POLICY IF EXISTS "device_sessions_manage_own" ON public.device_sessions;
CREATE POLICY "device_sessions_manage_own" ON public.device_sessions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ============================================================================
-- STORAGE BUCKETS & POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('group-avatars', 'group-avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 52428800, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'application/pdf', 'application/octet-stream', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('voice-notes', 'voice-notes', false, 15728640, ARRAY['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'application/octet-stream']),
  ('status-media', 'status-media', false, 31457280, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "public_avatars_read" ON storage.objects;
CREATE POLICY "public_avatars_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id IN ('avatars', 'group-avatars'));

DROP POLICY IF EXISTS "authenticated_upload_own_folder" ON storage.objects;
CREATE POLICY "authenticated_upload_own_folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('avatars', 'group-avatars', 'chat-media', 'voice-notes', 'status-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "authenticated_read_private_media" ON storage.objects;
CREATE POLICY "authenticated_read_private_media" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('chat-media', 'voice-notes', 'status-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "authenticated_delete_own_files" ON storage.objects;
CREATE POLICY "authenticated_delete_own_files" ON storage.objects
  FOR DELETE TO authenticated
  USING ((storage.foldername(name))[1] = auth.uid()::text);
