# ChatWave — Production Deployment & Android APK Guide

## 1. Supabase Setup & Ordered SQL Migrations
1. Use your existing Supabase project (all migrations are non-destructive and idempotent).
2. Open **SQL Editor** and run migrations in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_and_storage.sql`
   - `supabase/migrations/003_web_push_and_notifications.sql`
   - `supabase/migrations/004_receipt_monotonic_and_fast_messaging.sql`
   - `supabase/migrations/005_push_device_tokens.sql` (adds RLS-locked `device_push_tokens` for Android FCM)
   - `supabase/migrations/006_contacts_chats_personalization.sql` (contact persistence, chat clearing, custom wallpapers/themes)
   - `supabase/migrations/007_performance_and_reliability.sql` (pagination/receipt/status indexes + realtime check)
3. Under **Authentication -> Providers -> Phone**, enable Phone Auth and configure a supported SMS provider (Twilio, MessageBird, or Vonage).
4. Under **Authentication -> URL Configuration**:
   - Add your production web URL (`https://chatwave-n49p.onrender.com`)
   - Add the Android Capacitor OAuth deep link callback: `chatwave://auth-callback`
5. Set environment variables on Render / server:
   - `APP_URL=https://chatwave-n49p.onrender.com`
   - `VITE_SUPABASE_URL` & `SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` & `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only — never expose to client or bundle into APK)

## 2. Backend & Android CORS Architecture
- Express REST and Socket.IO share a unified CORS allowlist (`server/config/cors.ts`) permitting:
  - `https://chatwave-n49p.onrender.com` and `APP_URL`
  - Capacitor Android/iOS WebView origins (`https://localhost`, `capacitor://localhost`, `ionic://localhost`, `http://localhost`)
  - HTTPS `.run.app` preview URLs and optional `CORS_ALLOWED_ORIGINS`
- Web builds use same-origin relative `/api/...` and `/` Socket.IO.
- Native Capacitor Android builds automatically connect REST & Socket.IO to `VITE_API_BASE_URL` (defaulting to `https://chatwave-n49p.onrender.com`).

## 3. Push Notifications (Browser Web Push + Android FCM)
### Browser / Installed PWA (VAPID Web Push)
In development (`NODE_ENV !== production`), if `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are NOT set, the server generates an ephemeral in-memory EC P-256 VAPID keypair that resets on restart (causing closed-app browser push subscriptions to fail until re-synced). **Always set persistent VAPID keys** in `.env` / Render Secrets:
```bash
npx web-push generate-vapid-keys
```
Set `VAPID_PUBLIC_KEY`, `VITE_VAPID_PUBLIC_KEY` (exact same public key), `VAPID_PRIVATE_KEY` (server-only), and `VAPID_SUBJECT="mailto:admin@chatwave.app"`.

> **PWA vs Native APK Limitation on Android**: Even with valid persistent VAPID keys, aggressive OEM Android battery optimization (Xiaomi MIUI, Vivo, Oppo, Realme) and Chrome background freezing can delay browser Web Push when the browser is swiped away or on Doze. For WhatsApp-level instant wake-up when closed/locked, install the **Capacitor Android APK** backed by high-priority **Firebase Cloud Messaging (FCM)**.

### Android APK (Capacitor PushNotifications + FCM HTTP v1)
1. Create a Firebase project with Android App ID `com.chatwave.app`.
2. Download `google-services.json` and place it at `android/app/google-services.json` (do NOT commit secrets to public repos).
   - `android/app/build.gradle` applies `com.google.gms.google-services` automatically only when `android/app/google-services.json` exists.
3. Generate a Firebase Service Account key JSON and set on Render (server-only):
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (or `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`).
4. Without `google-services.json` / FCM credentials, ChatWave gracefully continues using Supabase Realtime + Socket.IO while the app is open, without crashing.

## 4. WebRTC Audio/Video Calling Limitations & TURN
- Google STUN servers are configured for basic connectivity testing.
- **Production Calling**: Mobile carrier networks and symmetric NATs require real TURN credentials (`TURN_SERVER_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`).
- **Android Background/Screen-Lock Caveat**: WebView-based WebRTC calls work reliably while ChatWave is in the foreground (with `CAMERA` & `RECORD_AUDIO` granted). Full locked-screen VoIP ring/wake (`ConnectionService` / native Foreground Service) requires additional native Android VoIP service integration beyond standard WebView WebRTC.

## 5. Production Web + Backend Build
```bash
npm install
npm run lint
npm test
npm run build
NODE_ENV=production npm start
```

## 6. Building & Signing the Android APK / AAB Locally
Prerequisites on your local machine: **JDK 21**, **Android Studio** (or Android SDK command-line tools with Platform 35 / Build-Tools 35).

1. Build the production frontend pointing to your Render backend and sync into `android/`:
```bash
VITE_API_BASE_URL=https://chatwave-n49p.onrender.com npm run build
npx cap sync android
```
2. Build a debug APK for USB/device testing:
```bash
cd android
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```
3. Generate a release keystore (once) and build signed Release APK / Play Store AAB:
```bash
keytool -genkey -v -keystore chatwave-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias chatwave
cd android
./gradlew assembleRelease
./gradlew bundleRelease
# Sign APK with apksigner / jarsigner + zipalign or configure signingConfigs in Android Studio
```
