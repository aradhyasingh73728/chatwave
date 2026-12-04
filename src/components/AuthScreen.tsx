import React, { useEffect, useState } from 'react';
import { ArrowRight, Lock, Phone, ShieldCheck, AlertCircle, Settings2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  getOAuthRedirectUrl,
  isSupabaseClientConfigured,
  isValidE164Phone,
  mapSupabasePhoneAuthError,
  normalizeE164Phone,
  supabase,
} from '../lib/supabase';
import { ChatWaveLogo } from './BrandLogo';

export function AuthScreen() {
  const { configStatus, refreshProfile } = useAuth();
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [providerHelp, setProviderHelp] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const supabaseReady = isSupabaseClientConfigured && Boolean(supabase);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const id = setTimeout(() => setCooldownSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldownSeconds]);

  const sendOtpRequest = async (targetPhone: string) => {
    if (!supabaseReady || !supabase) {
      setError(
        'Supabase Auth is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in AI Studio Secrets.'
      );
      return;
    }

    const normalized = normalizeE164Phone(targetPhone);
    if (!isValidE164Phone(normalized)) {
      setError('Enter a valid phone number in E.164 format with country code (e.g., +14155552671).');
      return;
    }

    setError(null);
    setProviderHelp(false);
    setInfo(null);
    setBusy(true);

    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        phone: normalized,
        options: {
          shouldCreateUser: true,
        },
      });

      if (otpError) {
        const diag = mapSupabasePhoneAuthError(otpError.message);
        console.warn(`[ChatWave Auth] Phone OTP request failed (${diag.diagnosticCode}): ${otpError.message}`);
        setError(diag.userMessage);
        setProviderHelp(diag.isProviderConfigIssue);
        return;
      }

      setNormalizedPhone(normalized);
      setPhone(normalized);
      setStep('otp');
      setCooldownSeconds(60);
      setInfo(`Verification code sent via SMS to ${normalized}.`);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Failed to send verification code.';
      const diag = mapSupabasePhoneAuthError(raw);
      console.warn(`[ChatWave Auth] Unexpected Phone OTP exception (${diag.diagnosticCode})`);
      setError(diag.userMessage);
      setProviderHelp(diag.isProviderConfigIssue);
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendOtpRequest(phone);
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setProviderHelp(false);

    if (!supabase) {
      setError('Supabase Auth client is unavailable.');
      return;
    }

    const targetPhone = normalizedPhone || normalizeE164Phone(phone);
    if (!isValidE164Phone(targetPhone)) {
      setError('Phone number must be in E.164 format (e.g., +14155552671).');
      return;
    }

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit SMS verification code.');
      return;
    }

    setBusy(true);
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        phone: targetPhone,
        token: cleanOtp,
        type: 'sms',
      });

      if (verifyError) {
        const diag = mapSupabasePhoneAuthError(verifyError.message);
        console.warn(`[ChatWave Auth] Phone OTP verification failed (${diag.diagnosticCode})`);
        setError(diag.userMessage);
        setProviderHelp(diag.isProviderConfigIssue);
        return;
      }

      if (!data.session) {
        setError('OTP verification did not establish a session. Request a new code and try again.');
        return;
      }

      setInfo('Phone number verified. Loading your ChatWave workspace...');
      await refreshProfile();
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'OTP verification failed.';
      const diag = mapSupabasePhoneAuthError(raw);
      setError(diag.userMessage);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setProviderHelp(false);
    if (!supabase) {
      setError('Supabase Auth is not configured yet.');
      return;
    }
    setBusy(true);
    try {
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getOAuthRedirectUrl(),
        },
      });
      if (oauthErr) {
        console.warn('[ChatWave Auth] Google OAuth error:', oauthErr.message);
        setError(oauthErr.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col pt-safe pb-safe">
      <header className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <ChatWaveLogo size={34} />
          <span className="font-display text-xl font-bold tracking-tight">ChatWave</span>
        </div>
        <Link
          to="/setup"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Settings2 className="w-4 h-4" />
          System Setup
        </Link>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-4">
            <h1
              className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Private messaging built for speed and device ownership.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Real-time conversations, group spaces, 24-hour status updates, and WebRTC audio and video calls backed by PostgreSQL and X25519 end-to-end encryption.
            </p>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <img
              src="/src/assets/images/chatwave_welcome_art_1796288811393.jpg"
              alt="ChatWave emerald architectural glass waves"
              referrerPolicy="no-referrer"
              className="w-full h-56 sm:h-64 object-cover"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-emerald-600" />
              X25519 + AES-256-GCM E2EE
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Supabase SMS OTP & RLS
            </span>
          </div>
        </section>

        <section className="lg:col-span-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="font-display text-xl font-bold">Sign in to ChatWave</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Verify your phone number via SMS OTP or continue with Google.
              </p>
            </div>

            {(!supabaseReady || (configStatus && !configStatus.supabaseAdminConfigured)) && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-sm space-y-2">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Supabase Credentials Required</span>
                </div>
                <p className="text-xs leading-relaxed">
                  Real SMS OTP authentication and PostgreSQL persistence require your Supabase URL, Anon Key, and Service Role Key. OTP verification is never bypassed.
                </p>
                <Link
                  to="/setup"
                  className="inline-flex items-center gap-1 text-xs font-semibold underline hover:no-underline"
                >
                  View Configuration Checklist <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            )}

            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                {providerHelp && (
                  <div className="pl-6">
                    <Link
                      to="/setup"
                      className="inline-flex items-center gap-1 text-xs font-semibold underline hover:no-underline"
                    >
                      Open Supabase Phone Provider Setup Guide <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                )}
              </div>
            )}

            {info && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm">
                {info}
              </div>
            )}

            {step === 'phone' ? (
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label htmlFor="phone-input" className="block text-sm font-medium mb-1.5">
                    Phone Number (E.164 format)
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="phone-input"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+14155552671"
                      autoComplete="tel"
                      required
                      className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                    Include leading + and country code (e.g., +919876543210 or +14155552671).
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2"
                >
                  {busy ? 'Sending Verification Code...' : 'Send SMS Code'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <label htmlFor="otp-input" className="block text-sm font-medium mb-1.5">
                    6-Digit SMS Code for {normalizedPhone || phone}
                  </label>
                  <input
                    id="otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    required
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-lg tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium text-sm transition-colors"
                >
                  {busy ? 'Verifying...' : 'Verify & Continue'}
                </button>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy || cooldownSeconds > 0}
                    onClick={() => sendOtpRequest(normalizedPhone || phone)}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 disabled:text-slate-400"
                  >
                    {cooldownSeconds > 0 ? `Resend code in ${cooldownSeconds}s` : 'Resend SMS code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('phone');
                      setOtp('');
                      setError(null);
                      setInfo(null);
                      setProviderHelp(false);
                    }}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    Change phone number
                  </button>
                </div>
              </form>
            )}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white dark:bg-slate-900 px-3 text-slate-500">or</span>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium transition-colors"
            >
              Continue with Google
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
