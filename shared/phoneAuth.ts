export const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

export function normalizeE164Phone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  return cleaned;
}

export function isValidE164Phone(phone: string): boolean {
  return E164_PHONE_REGEX.test(phone);
}

export interface PhoneAuthErrorDiagnostic {
  userMessage: string;
  isProviderConfigIssue: boolean;
  diagnosticCode: string;
}

/**
 * Translates Supabase Auth GoTrue SMS/OTP error messages into clear,
 * actionable user diagnostics without exposing credentials or bypassing OTP.
 */
export function mapSupabasePhoneAuthError(rawMessage: string): PhoneAuthErrorDiagnostic {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (lower.includes('unsupported phone provider')) {
    return {
      diagnosticCode: 'UNSUPPORTED_PHONE_PROVIDER',
      isProviderConfigIssue: true,
      userMessage:
        'Supabase returned "Unsupported phone provider". Phone Auth is not configured with an SMS provider in your Supabase project yet. Enable Authentication -> Providers -> Phone and add Twilio, MessageBird, Vonage, or Textlocal credentials (or configure Supabase Test OTPs for development).',
    };
  }

  if (
    lower.includes('phone_provider_disabled') ||
    lower.includes('phone logins are disabled') ||
    lower.includes('phone signups are disabled')
  ) {
    return {
      diagnosticCode: 'PHONE_PROVIDER_DISABLED',
      isProviderConfigIssue: true,
      userMessage:
        'Phone authentication is disabled in Supabase. Open Supabase Dashboard -> Authentication -> Providers -> Phone and enable Phone sign-in with an SMS provider.',
    };
  }

  if (
    lower.includes('rate limit') ||
    lower.includes('too many') ||
    lower.includes('over_sms_send_rate_limit')
  ) {
    return {
      diagnosticCode: 'OTP_RATE_LIMITED',
      isProviderConfigIssue: false,
      userMessage: 'Too many SMS OTP requests. Wait a minute before requesting another code.',
    };
  }

  if (
    (lower.includes('token') || lower.includes('otp')) &&
    (lower.includes('expired') || lower.includes('invalid'))
  ) {
    return {
      diagnosticCode: 'INVALID_OR_EXPIRED_OTP',
      isProviderConfigIssue: false,
      userMessage: 'Invalid or expired 6-digit SMS code. Check the code or request a new one.',
    };
  }

  if (lower.includes('invalid') && lower.includes('phone')) {
    return {
      diagnosticCode: 'INVALID_PHONE_FORMAT',
      isProviderConfigIssue: false,
      userMessage: 'Invalid phone number. Include country code in E.164 format (e.g., +14155552671).',
    };
  }

  return {
    diagnosticCode: 'SUPABASE_AUTH_ERROR',
    isProviderConfigIssue: false,
    userMessage: msg || 'Authentication failed. Check your Supabase configuration.',
  };
}
