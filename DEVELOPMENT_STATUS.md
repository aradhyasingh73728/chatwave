# ChatWave — Development Status

Last updated: 2026-12-03

## Architecture Decision: Supabase-Only Backend (Zero Firebase)
ChatWave uses **Supabase** (Auth, PostgreSQL, Storage, Realtime) + **Node.js / Express / Socket.IO** as the sole backend platform. All Firebase packages (`firebase-admin`, `@capacitor/push-notifications`), `google-services.json` Gradle hooks, and Firebase environment variables have been completely removed.

---

## Implemented & Verified in Codebase

### 1. Project Architecture & Responsive UI
- [x] Full-stack Express + Socket.IO + Vite + React + TypeScript architecture (`server.ts`, `server/app.ts`)
- [x] Proxy-safe Vite HMR WebSocket (`server/config/viteHmr.ts` attaching `server.ws` to Express `httpServer` on `/__vite_hmr` with dynamic HTTPS reverse-proxy `clientPort`, while isolating Vite completely from `NODE_ENV=production`)
- [x] Emerald & crisp white theme + full Light/Dark mode (`@custom-variant dark`)
- [x] Desktop 3-column workspace rail + mobile-first thumb-zone navigation
- [x] Loading, empty, offline, and error states across all screens

### 2. Supabase Database Schema, Migrations & RLS (`supabase/migrations/`)
- [x] Relational tables for `profiles`, `user_settings`, `contacts`, `conversations`, `conversation_members`, `groups`, `group_members`, `messages`, `starred_messages`, `deleted_messages_for_user`, `message_receipts`, `message_reactions`, `attachments`, `statuses`, `status_views`, `calls`, `blocked_users`, `reports`, `device_sessions`, `notifications`, `web_push_subscriptions`
- [x] Non-destructive additive migration `003_web_push_and_notifications.sql` enabling `supabase_realtime` on `notifications` with `service_role`-only isolation on `web_push_subscriptions`
- [x] Indexes, foreign keys, constraints, idempotency unique index, `updated_at` triggers, and RLS policies on all tables
- [x] Automated 24-hour expired status cleanup SQL function + periodic backend cleanup job

### 3. Authentication & Profiles (Supabase Auth)
- [x] Phone number SMS OTP registration & verification via Supabase Auth (`signInWithOtp` / `verifyOtp`, E.164 normalization, resend cooldown, and `"Unsupported phone provider"` diagnostic mapping) — never bypassed
- [x] Optional Google Sign-In via Supabase OAuth (`signInWithOAuth`)
- [x] Session persistence, Bearer token server verification, profile editing, avatar upload, account deletion

### 4. Personal & Group Messaging
- [x] Real-time Socket.IO messaging with PostgreSQL persistence & `client_msg_id` idempotency
- [x] Reconnection missed-message synchronization (`sync:missed`)
- [x] Text, emoji picker, image, video, PDF/document, and `MediaRecorder` voice note messages
- [x] Reply, Forward, Edit, Delete for me, Delete for everyone, Reactions, Star, Pin, Copy, In-chat Search
- [x] Sent / Delivered / Read receipts, typing indicators, online & last-seen presence, unread counters
- [x] Groups: create, group photo/description, Owner/Admin/Member roles, permissions, expiring & revocable invite links (`/join/:inviteCode`), per-message read info

### 5. Notifications Without Firebase
- [x] **Supabase `notifications` table + Supabase Realtime**: Persists message, group, and call alerts and streams them to connected clients
- [x] **Web Push API + VAPID (`web-push` + `public/sw.js`)**: Real background push notifications for supported desktop and mobile browsers without Firebase. Optional in development (server generates a genuine EC P-256 keypair in memory via `web-push`); gracefully disabled in production if VAPID keys are unset
- [x] User notification preferences (`notify_messages`, `notify_groups`, `notify_calls`, `notify_preview`)

### 6. WebRTC Audio & Video Calling
- [x] Real `RTCPeerConnection` audio & video calling over Node.js + Socket.IO signaling (`call:offer`, `call:answer`, `call:ice-candidate`, `call:reject`, `call:end`)
- [x] ICE restart on connection drop, mute/unmute, camera on/off, front/rear camera switch, speaker output toggle, call history logs
- [x] STUN servers enabled by default for basic development testing; explicit UI notice that production calling requires a properly configured TURN server (never uses fake TURN credentials)

### 7. Security, Privacy & E2EE
- [x] Rate limiting (`express-rate-limit`), Helmet headers, Zod input validation, upload MIME + magic-byte signature validation
- [x] Audited X25519 + Ed25519 + HKDF-SHA256 + AES-256-GCM end-to-end encryption (`shared/crypto-core.ts`, `src/lib/e2ee.ts`) with device keys in IndexedDB and 60-digit safety number verification

### 8. Capacitor Android Integration (Firebase-Free)
- [x] Clean Capacitor Android project (`android/`) with zero `google-services` / Firebase dependencies
- [x] Native lifecycle handling: hardware back button, network recovery, deep links, camera picker (`src/lib/capacitor.ts`)

---

## Limitations & External Configuration Notes
1. **Supabase Phone Auth SMS Provider Required**:
   - Calling `supabase.auth.signInWithOtp({ phone })` returns `"Unsupported phone provider"` until Phone Auth and an SMS provider (Twilio, MessageBird, Vonage, or Textlocal — or Supabase Test OTPs for development) are configured in **Supabase Dashboard -> Authentication -> Providers -> Phone**.
2. **Android Background Push When App Is Completely Closed (Without Firebase)**:
   - Standard Android background push requires a system-level push transport. Because Firebase (FCM) is excluded, Socket.IO and Supabase Realtime **cannot** wake a completely terminated Android app process.
   - **While app is open/foregrounded**: Alerts arrive in real time via Supabase Realtime + Socket.IO.
   - **Alternatives for closed-app Android push without Firebase**:
     - **UnifiedPush + `ntfy` / self-hosted distributor** (fully open-source, works over WebPush/UnifiedPush without Google/Firebase)
     - **Android Foreground Service** keeping a persistent notification/socket alive (higher battery usage).
3. **Environment Configuration (Dev vs Production)**:
   - **Required immediately**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
   - **Optional in development / Required before production**: Persistent `VAPID_PUBLIC_KEY` + `VITE_VAPID_PUBLIC_KEY` (identical public key), `VAPID_PRIVATE_KEY`, valid `mailto:` `VAPID_SUBJECT`, and real `TURN_SERVER_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`. Missing optional services degrade only background push or TURN relay without affecting chat, auth, groups, status, or STUN calls.
