import React from 'react';
import { ArrowLeft, CheckCircle2, AlertTriangle, Server, Shield, Bell, PhoneCall } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ChatWaveLogo } from './BrandLogo';

export function SetupScreen() {
  const { configStatus, refreshConfigStatus } = useAuth();

  const vapidSource = configStatus?.vapidSource || 'unconfigured';
  const pushBadge =
    vapidSource === 'env'
      ? { label: 'Configured (Env)', ok: true }
      : vapidSource === 'generated_dev'
        ? { label: 'Dev Keypair Active', ok: true }
        : { label: 'Disabled (Optional)', ok: false };

  const turnConfigured = Boolean(configStatus?.turnConfigured);

  const items = [
    {
      title: 'Supabase Client (Auth & Realtime)',
      badge: configStatus?.supabaseConfigured
        ? { label: 'Configured', ok: true }
        : { label: 'Required', ok: false },
      vars: 'VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY',
      detail: 'Required for Phone SMS OTP authentication, Google Sign-In, and Supabase Realtime.',
      icon: Shield,
    },
    {
      title: 'Supabase Server Admin (PostgreSQL & Storage)',
      badge: configStatus?.supabaseAdminConfigured
        ? { label: 'Configured', ok: true }
        : { label: 'Required', ok: false },
      vars: 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY',
      detail: 'Required for backend REST authorization, RLS-safe operations, and media bucket signed URLs.',
      icon: Server,
    },
    {
      title: 'Web Push API (VAPID — Browser)',
      badge: pushBadge,
      vars: 'VAPID_PUBLIC_KEY, VITE_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT',
      detail:
        vapidSource === 'generated_dev'
          ? 'Optional in development: server automatically generated a genuine EC P-256 VAPID keypair in memory via web-push. Add persistent VAPID env vars before production deployment.'
          : vapidSource === 'env'
            ? 'Persistent VAPID keys configured for background Service Worker push notifications.'
            : 'Background Web Push is disabled without breaking chat, groups, or Realtime notifications. Set VAPID keys to enable background browser push.',
      icon: Bell,
    },
    {
      title: 'Android Push Notifications (Capacitor FCM)',
      badge: configStatus?.fcmConfigured
        ? { label: 'FCM Configured', ok: true }
        : { label: 'Optional (Not Set)', ok: false },
      vars: 'FIREBASE_SERVICE_ACCOUNT_JSON (or FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY) + android/app/google-services.json',
      detail: configStatus?.fcmConfigured
        ? 'Server-side FCM HTTP v1 credentials are configured for native Android background push notifications.'
        : 'Required only for killed/background Android APK push delivery. Add google-services.json in android/app/ and server FCM credentials in Render/Secrets.',
      icon: Bell,
    },
    {
      title: 'WebRTC Calling (STUN Dev / TURN Prod)',
      badge: turnConfigured
        ? { label: 'STUN + TURN Active', ok: true }
        : { label: 'STUN Test Mode', ok: false },
      vars: 'TURN_SERVER_URL, TURN_USERNAME, TURN_CREDENTIAL (Production only)',
      detail:
        configStatus?.webrtcNotice ||
        'STUN servers are active for basic development WebRTC connectivity testing. Production calling requires a properly configured TURN server.',
      icon: PhoneCall,
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-6 px-4 sm:px-8 pt-safe pb-safe">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ChatWaveLogo size={36} />
            <div>
              <h1 className="text-xl font-bold tracking-tight">Environment & Infrastructure Setup</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Supabase-only backend, Web + Android APK readiness
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => refreshConfigStatus()}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Re-check Status
            </button>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to App
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h2 className="font-semibold text-sm">{item.title}</h2>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${
                      item.badge.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {item.badge.ok ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> {item.badge.label}
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" /> {item.badge.label}
                      </>
                    )}
                  </span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.detail}</p>
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 break-all">
                  {item.vars}
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-semibold">Supabase Phone Auth, Secrets & Production Checklist</h2>
          <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <li>
              <strong>Enable Supabase Phone OTP (fixes "Unsupported phone provider"):</strong> In Supabase Dashboard open <strong>Authentication → Providers → Phone</strong>, turn <strong>Enable Phone provider</strong> ON, choose your SMS provider (<strong>Twilio</strong>, <strong>MessageBird</strong>, <strong>Vonage</strong>, or <strong>Textlocal</strong>), enter its Account SID / Auth Token / Sender number, and click <strong>Save</strong>.
            </li>
            <li>
              <strong>Required immediately in Secrets:</strong> Add <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">VITE_SUPABASE_URL</code>, <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">VITE_SUPABASE_ANON_KEY</code>, <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">SUPABASE_URL</code>, and <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">SUPABASE_SERVICE_ROLE_KEY</code>.
            </li>
            <li>
              Apply SQL migrations in <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">supabase/migrations/</code> in order: <code className="font-mono text-xs">001</code> → <code className="font-mono text-xs">002</code> → <code className="font-mono text-xs">003</code> → <code className="font-mono text-xs">004</code> → <code className="font-mono text-xs">005</code> → <code className="font-mono text-xs">006_contacts_chats_personalization.sql</code>.
            </li>
            <li>
              <strong>Android Capacitor APK Backend URL:</strong> Set <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">VITE_API_BASE_URL=https://chatwave-n49p.onrender.com</code> before running <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm run android:sync</code> (native builds also default to Render automatically).
            </li>
            <li>
              <strong>Required for production calling:</strong> Configure real <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">TURN_SERVER_URL</code>, <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">TURN_USERNAME</code>, and <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">TURN_CREDENTIAL</code>.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
