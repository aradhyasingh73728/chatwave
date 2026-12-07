import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');

test('Migrations: ordered migration files exist with no destructive DROP TABLE / TRUNCATE statements', () => {
  const files = fs.readdirSync(migrationsDir).sort();
  assert.deepEqual(files, [
    '001_initial_schema.sql',
    '002_rls_and_storage.sql',
    '003_web_push_and_notifications.sql',
    '004_receipt_monotonic_and_fast_messaging.sql',
    '005_push_device_tokens.sql',
    '006_contacts_chats_personalization.sql',
    '007_performance_and_reliability.sql',
  ]);

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    assert.equal(/\bDROP\s+TABLE\b/i.test(sql), false, `${file} must not DROP TABLE`);
    assert.equal(/\bTRUNCATE\b/i.test(sql), false, `${file} must not TRUNCATE`);
    assert.equal(/\bDROP\s+SCHEMA\b/i.test(sql), false, `${file} must not DROP SCHEMA`);
  }
});

test('Migrations: every table in 001 has RLS enabled in 002', () => {
  const sql001 = fs.readFileSync(path.join(migrationsDir, '001_initial_schema.sql'), 'utf8');
  const sql002 = fs.readFileSync(path.join(migrationsDir, '002_rls_and_storage.sql'), 'utf8');

  const tables = Array.from(sql001.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z0-9_]+)/gi)).map(
    (m) => m[1]
  );
  assert.ok(tables.includes('profiles'));
  assert.ok(tables.length >= 20);

  for (const table of tables) {
    const rlsRegex = new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`, 'i');
    assert.ok(rlsRegex.test(sql002), `Missing RLS enablement for public.${table} in Migration 002`);
  }
});

test('Migrations: 003 verifies profiles prerequisite, protects web_push_subscriptions, and guards supabase_realtime publication', () => {
  const sql003 = fs.readFileSync(
    path.join(migrationsDir, '003_web_push_and_notifications.sql'),
    'utf8'
  );

  assert.ok(/to_regclass\('public\.profiles'\)/i.test(sql003));
  assert.ok(
    /REVOKE ALL ON TABLE public\.web_push_subscriptions FROM PUBLIC, anon, authenticated;/i.test(sql003)
  );
  assert.ok(/GRANT ALL ON TABLE public\.web_push_subscriptions TO service_role;/i.test(sql003));
  assert.equal(
    /CREATE POLICY[^\n]+ON public\.web_push_subscriptions/i.test(sql003),
    false,
    'web_push_subscriptions must not expose permissive frontend policies'
  );
  assert.ok(/FROM pg_publication WHERE pubname = 'supabase_realtime'/i.test(sql003));
  assert.ok(/CREATE PUBLICATION supabase_realtime;/i.test(sql003));
});

test('Migrations: 004 enforces monotonic receipts and restricts unread RPC to service_role', () => {
  const sql004 = fs.readFileSync(
    path.join(migrationsDir, '004_receipt_monotonic_and_fast_messaging.sql'),
    'utf8'
  );

  assert.ok(/to_regclass\('public\.messages'\)/i.test(sql004));
  assert.ok(/enforce_monotonic_receipt_status/i.test(sql004));
  assert.ok(/trg_message_receipts_monotonic/i.test(sql004));
  assert.ok(
    /REVOKE ALL ON FUNCTION public\.increment_unread_for_recipients\(uuid, uuid\) FROM PUBLIC, anon, authenticated;/i.test(
      sql004
    )
  );
  assert.ok(
    /GRANT EXECUTE ON FUNCTION public\.increment_unread_for_recipients\(uuid, uuid\) TO service_role;/i.test(
      sql004
    )
  );
});

test('Migrations: 005 creates device_push_tokens with RLS enabled and service_role-only privileges', () => {
  const sql005 = fs.readFileSync(path.join(migrationsDir, '005_push_device_tokens.sql'), 'utf8');
  assert.ok(/to_regclass\('public\.profiles'\)/i.test(sql005));
  assert.ok(/CREATE TABLE IF NOT EXISTS public\.device_push_tokens/i.test(sql005));
  assert.ok(/ALTER TABLE public\.device_push_tokens ENABLE ROW LEVEL SECURITY;/i.test(sql005));
  assert.ok(
    /REVOKE ALL ON TABLE public\.device_push_tokens FROM PUBLIC, anon, authenticated;/i.test(sql005)
  );
  assert.ok(/GRANT ALL ON TABLE public\.device_push_tokens TO service_role;/i.test(sql005));
});

test('Migrations: 006 extends contacts, chat clearing/hiding, user_settings personalization, and private wallpapers bucket', () => {
  const sql006 = fs.readFileSync(
    path.join(migrationsDir, '006_contacts_chats_personalization.sql'),
    'utf8'
  );

  assert.ok(/to_regclass\('public\.profiles'\)/i.test(sql006));
  assert.ok(/to_regclass\('public\.contacts'\)/i.test(sql006));
  assert.ok(/ALTER COLUMN contact_user_id DROP NOT NULL/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS saved_phone text/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS normalized_phone text/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS cleared_before_at timestamptz/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS hidden_for_user boolean NOT NULL DEFAULT false/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS wallpaper_config jsonb/i.test(sql006));
  assert.ok(/CREATE POLICY "messages_select_member" ON public\.messages/i.test(sql006));
  assert.ok(/cm\.cleared_before_at IS NULL OR created_at > cm\.cleared_before_at/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS theme_id text/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS font_family text/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS font_size_px integer/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS ui_text_scale text/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS bubble_style text/i.test(sql006));
  assert.ok(/ADD COLUMN IF NOT EXISTS custom_app_icon text/i.test(sql006));
  assert.ok(/INSERT INTO storage\.buckets[\s\S]*?'wallpapers'/i.test(sql006));
  assert.ok(/wallpapers_insert_own_folder/i.test(sql006));
  assert.ok(/wallpapers_select_own_folder/i.test(sql006));
  assert.ok(/wallpapers_delete_own_folder/i.test(sql006));
});


