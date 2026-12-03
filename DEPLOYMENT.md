# ChatWave — Deployment & Android Build Guide (Supabase-Only)

## 1. Supabase Setup & Additive Migrations
1. Use your existing Supabase project (do not wipe or recreate existing tables).
2. Open **SQL Editor** and ensure migrations are applied in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_and_storage.sql`
   - `supabase/migrations/003_web_push_and_notifications.sql` (adds `notifications`, `web_push_subscriptions`, and enables Supabase Realtime on `notifications`)
3. Under **Authentication -> Providers -> Phone**, enable Phone Auth and configure a supported SMS provider (Twilio, MessageBird, or Vonage).
4. Set environment variables:
   - `VITE_SUPABASE_URL` & `SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` & `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only — never expose to client)

## 2. Browser Web Push Notifications (VAPID — No Firebase)
During development (`NODE_ENV !== production`), the server automatically generates a genuine in-memory EC P-256 VAPID keypair via `web-push`, so no VAPID secrets are needed to test locally.

Before deploying to production, generate persistent VAPID keys:
```bash
npx web-push generate-vapid-keys
```
Set in Secrets:
- `VAPID_PUBLIC_KEY` (server-side)
- `VITE_VAPID_PUBLIC_KEY` (must match `VAPID_PUBLIC_KEY`)
- `VAPID_PRIVATE_KEY` (server-only — never expose to frontend)
- `VAPID_SUBJECT="mailto:admin@chatwave.app"` (must be a valid `mailto:` email)

If omitted in production, only background Web Push is disabled gracefully; chat, auth, groups, and in-app Realtime notifications continue working normally.

## 3. Android Push Notification Limitation Without Firebase
- Android does not allow standard Web Push Service Workers to wake a killed native APK without an external push distributor.
- **Foreground/Active**: Notifications work immediately via Supabase Realtime + Socket.IO.
- **Closed-App Background Push Alternatives (No Firebase)**:
  - Integrate **UnifiedPush** (e.g., `ntfy` self-hosted server + UnifiedPush Android library) in `android/`
  - Or run a dedicated Android **Foreground Service** for persistent socket delivery.

## 4. WebRTC TURN Server (Production Calling)
Google STUN servers are enabled by default for basic development connectivity testing. Production calling behind symmetric NATs and mobile carrier networks requires a properly configured TURN server (e.g., Coturn, Cloudflare Calls, Metered, or Twilio Network Traversal):
- `TURN_SERVER_URL`
- `TURN_USERNAME`
- `TURN_CREDENTIAL`

Never generate or use fake TURN credentials. When TURN variables are absent, calls run in STUN-only test mode and display a clear notice.

## 5. Production Web + Backend Build
```bash
npm install
npm run lint
npm test
npm run build
NODE_ENV=production npm start
```

## 6. Android APK & Play Store AAB Build (Capacitor — No Firebase)
Prerequisites: JDK 17+, Android Studio / Android SDK Platform 34+.

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleRelease
# Or for Play Store AAB:
./gradlew bundleRelease
```
Sign the release APK with your keystore (`keytool`, `jarsigner`, `zipalign`).
