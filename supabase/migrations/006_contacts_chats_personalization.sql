-- ============================================================================
-- ChatWave Migration 006: Contacts Management, Chat Clear/Delete, Themes,
-- Custom Wallpapers, Typography & Privacy Extensions
-- Prerequisite: Migrations 001..005 applied.
-- Non-destructive & idempotent.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.contacts') IS NULL THEN
    RAISE EXCEPTION 'Migration 006 prerequisite missing: run migrations 001..005 first.';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. PRIVATE CONTACTS: Support saving phone numbers with custom names, notes,
--    emails, and optional matching to registered ChatWave accounts.
-- ----------------------------------------------------------------------------
ALTER TABLE public.contacts
  ALTER COLUMN contact_user_id DROP NOT NULL;

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS saved_phone text,
  ADD COLUMN IF NOT EXISTS normalized_phone text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'contacts_notes_len' AND conrelid = 'public.contacts'::regclass
  ) THEN
    ALTER TABLE public.contacts
      ADD CONSTRAINT contacts_notes_len CHECK (notes IS NULL OR char_length(notes) <= 500);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'contacts_email_len' AND conrelid = 'public.contacts'::regclass
  ) THEN
    ALTER TABLE public.contacts
      ADD CONSTRAINT contacts_email_len CHECK (email IS NULL OR char_length(email) <= 160);
  END IF;
END $$;

ALTER TABLE public.contacts
  DROP CONSTRAINT IF EXISTS contacts_not_self;

ALTER TABLE public.contacts
  ADD CONSTRAINT contacts_not_self
  CHECK (contact_user_id IS NULL OR owner_id <> contact_user_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_owner_normalized_phone
  ON public.contacts (owner_id, normalized_phone)
  WHERE normalized_phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_normalized_phone
  ON public.contacts (normalized_phone)
  WHERE normalized_phone IS NOT NULL;

DROP TRIGGER IF EXISTS trg_contacts_updated_at ON public.contacts;
CREATE TRIGGER trg_contacts_updated_at
  BEFORE UPDATE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. CHAT MANAGEMENT & PER-CHAT WALLPAPER ON conversation_members
-- ----------------------------------------------------------------------------
ALTER TABLE public.conversation_members
  ADD COLUMN IF NOT EXISTS cleared_before_at timestamptz,
  ADD COLUMN IF NOT EXISTS hidden_for_user boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS wallpaper_config jsonb;

CREATE INDEX IF NOT EXISTS idx_conv_members_visible
  ON public.conversation_members (user_id, hidden_for_user, archived, pinned);

-- Ensure direct RLS SELECT on messages also respects per-user cleared_before_at
DROP POLICY IF EXISTS "messages_select_member" ON public.messages;
CREATE POLICY "messages_select_member" ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversation_members cm
      WHERE cm.conversation_id = conversation_id
        AND cm.user_id = auth.uid()
        AND (cm.cleared_before_at IS NULL OR created_at > cm.cleared_before_at)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.deleted_messages_for_user d
      WHERE d.message_id = id AND d.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 3. USER SETTINGS: Multi-theme personalization, Devanagari-ready typography,
--    default chat wallpaper, bubble appearance, and app icon sync.
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS theme_id text NOT NULL DEFAULT 'emerald_green',
  ADD COLUMN IF NOT EXISTS font_family text NOT NULL DEFAULT 'plus_jakarta',
  ADD COLUMN IF NOT EXISTS font_size_px integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS ui_text_scale text NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS bubble_style text NOT NULL DEFAULT 'rounded',
  ADD COLUMN IF NOT EXISTS enter_to_send boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_wallpaper jsonb NOT NULL DEFAULT '{"kind":"preset","id":"minimal_canvas","brightness":100,"overlayOpacity":0}'::jsonb,
  ADD COLUMN IF NOT EXISTS custom_app_icon text NOT NULL DEFAULT 'default';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_settings_font_size_range' AND conrelid = 'public.user_settings'::regclass
  ) THEN
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_font_size_range CHECK (font_size_px BETWEEN 12 AND 22);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_settings_ui_scale_enum' AND conrelid = 'public.user_settings'::regclass
  ) THEN
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_ui_scale_enum CHECK (ui_text_scale IN ('compact', 'normal', 'large'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_settings_bubble_style_enum' AND conrelid = 'public.user_settings'::regclass
  ) THEN
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_bubble_style_enum CHECK (bubble_style IN ('rounded', 'soft', 'sharp'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. STORAGE BUCKET & STRICT OWNER-ONLY RLS FOR CUSTOM CHAT WALLPAPERS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('wallpapers', 'wallpapers', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "wallpapers_insert_own_folder" ON storage.objects;
CREATE POLICY "wallpapers_insert_own_folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'wallpapers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "wallpapers_select_own_folder" ON storage.objects;
CREATE POLICY "wallpapers_select_own_folder" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'wallpapers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "wallpapers_delete_own_folder" ON storage.objects;
CREATE POLICY "wallpapers_delete_own_folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'wallpapers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
