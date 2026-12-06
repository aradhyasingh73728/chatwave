import React, { useEffect, useState } from 'react';
import { ArrowRight, Phone, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { COMMON_COUNTRY_CODES, normalizePhoneNumber } from '../../shared/phone';
import { useAuth } from '../context/AuthContext';
import {
  isValidE164Phone,
  mapSupabasePhoneAuthError,
  normalizeE164Phone,
  supabase,
} from '../lib/supabase';
import { ChatWaveLogo } from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';

export function AuthScreen() {
  const { refreshProfile, supabaseReady: contextSupabaseReady } = useAuth();
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const supabaseReady = contextSupabaseReady && Boolean(supabase);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const id = setTimeout(() => setCooldownSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldownSeconds]);

  const resolvePhoneForAuth = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
      return normalizeE164Phone(normalizePhoneNumber(trimmed, countryCode));
    }
    return normalizeE164Phone(normalizePhoneNumber(trimmed, countryCode));
  };

  const sendOtpRequest = async (targetPhone: string) => {
    if (!supabaseReady || !supabase) {
      setError(
        'Phone verification requires Supabase credentials (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) in Secrets.'
      );
      return;
    }

    const normalized = resolvePhoneForAuth(targetPhone);
    if (!isValidE164Phone(normalized)) {
      setError('Enter a valid mobile number with country code.');
      return;
    }

    setError(null);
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
        return;
      }

      setNormalizedPhone(normalized);
      setStep('otp');
      setCooldownSeconds(60);
      setInfo(`Verification code sent via SMS to ${normalized}.`);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Failed to send verification code.';
      const diag = mapSupabasePhoneAuthError(raw);
      console.warn(`[ChatWave Auth] Unexpected Phone OTP exception (${diag.diagnosticCode})`);
      setError(diag.userMessage);
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendOtpRequest(phoneInput);
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!supabase) {
      setError('Verification service is temporarily unavailable.');
      return;
    }

    const targetPhone = normalizedPhone || resolvePhoneForAuth(phoneInput);
    if (!isValidE164Phone(targetPhone)) {
      setError('Enter a valid phone number.');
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
        return;
      }

      if (!data.session) {
        setError('OTP verification could not complete. Request a new code and try again.');
        return;
      }

      setInfo('Verified. Signing you in...');
      await refreshProfile();
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'OTP verification failed.';
      const diag = mapSupabasePhoneAuthError(raw);
      setError(diag.userMessage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--cw-bg)] text-[var(--cw-text)] flex items-center justify-center p-4 sm:p-6 pt-safe pb-safe">
      <div className="w-full max-w-md bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-3xl p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex flex-col items-center text-center space-y-3">
          <ChatWaveLogo size={46} />
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--cw-text)]">
              ChatWave
            </h1>
            <p className="text-sm text-[var(--cw-text-muted)] mt-1">
              {step === 'phone'
                ? 'Enter your phone number to sign in or register'
                : `Enter the 6-digit SMS code sent to ${normalizedPhone || phoneInput}`}
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300 text-sm space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {!supabaseReady && (
              <div className="pl-6">
                <Link to="/setup" className="text-xs font-semibold underline hover:opacity-80">
                  Check Setup Status
                </Link>
              </div>
            )}
          </div>
        )}

        {info && (
          <div
            style={{
              backgroundColor: 'var(--cw-accent-soft)',
              color: 'var(--cw-accent-text)',
            }}
            className="p-3.5 rounded-xl border border-[var(--cw-border)] text-sm"
          >
            {info}
          </div>
        )}

        {step === 'phone' ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div>
              <label htmlFor="phone-input" className="block text-xs font-semibold text-[var(--cw-text)] mb-1.5">
                Phone Number
              </label>
              <div className="flex gap-2">
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  aria-label="Country code"
                  className="h-12 px-2.5 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-xs font-mono text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
                >
                  {COMMON_COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <div className="relative flex-1 min-w-0">
                  <Phone className="w-4 h-4 text-[var(--cw-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="phone-input"
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="9876543210"
                    autoComplete="tel"
                    required
                    className="w-full h-12 pl-10 pr-4 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm font-mono text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[var(--cw-text-muted)] mt-1.5">
                We will send a one-time verification code via SMS.
              </p>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] disabled:opacity-50 text-[var(--cw-on-accent)] font-semibold text-sm transition-colors flex items-center justify-center gap-2"
            >
              {busy ? 'Sending Code...' : 'Send Verification Code'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label htmlFor="otp-input" className="block text-xs font-semibold text-[var(--cw-text)] mb-1.5">
                6-Digit SMS Code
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
                className="w-full h-12 px-4 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] font-mono text-lg tracking-widest text-center text-[var(--cw-text)] focus:outline-none focus:border-[var(--cw-accent)]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] disabled:opacity-50 text-[var(--cw-on-accent)] font-semibold text-sm transition-colors"
            >
              {busy ? 'Verifying...' : 'Verify & Continue'}
            </button>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={busy || cooldownSeconds > 0}
                onClick={() => sendOtpRequest(normalizedPhone || phoneInput)}
                className="text-xs font-semibold text-[var(--cw-accent-text)] disabled:text-[var(--cw-text-muted)]"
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
                }}
                className="text-xs font-medium text-[var(--cw-text-muted)] hover:text-[var(--cw-text)]"
              >
                Change number
              </button>
            </div>
          </form>
        )}

        <div className="pt-2 border-t border-[var(--cw-border)] flex justify-center">
          <PWAInstallButton variant="button" showFallbackGuide />
        </div>
      </div>
    </div>
  );
}
