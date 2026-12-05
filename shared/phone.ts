/**
 * Phone normalization & country-code matching utilities shared by frontend and backend.
 */

export const COMMON_COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'US / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+81', label: 'Japan (+81)' },
] as const;

export function stripPhonePunctuation(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[\s().-]+/g, '');
}

/**
 * Normalizes a user-supplied phone string into canonical E.164 when possible.
 * Handles spaces, hyphens, parentheses, leading "00" international prefix,
 * and optional national leading zero when paired with a default dial code.
 */
export function normalizePhoneNumber(raw: string, defaultCountryCode = '+91'): string {
  const cleaned = stripPhonePunctuation(raw);
  if (!cleaned) return '';

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    return digits.length >= 6 && digits.length <= 15 ? `+${digits}` : '';
  }

  if (cleaned.startsWith('00')) {
    const digits = cleaned.slice(2).replace(/\D/g, '');
    return digits.length >= 6 && digits.length <= 15 ? `+${digits}` : '';
  }

  const digitsOnly = cleaned.replace(/\D/g, '');
  if (!digitsOnly) return '';

  const dialDigits = defaultCountryCode.replace(/\D/g, '') || '91';

  // Local national number starting with 0 (e.g., 09163997421 -> +919163997421)
  if (digitsOnly.startsWith('0') && digitsOnly.length >= 10 && digitsOnly.length <= 12) {
    return `+${dialDigits}${digitsOnly.slice(1)}`;
  }

  // Exact 10-digit local number (India / US common mobile length)
  if (digitsOnly.length === 10) {
    return `+${dialDigits}${digitsOnly}`;
  }

  // Already includes country code without '+' (e.g., 919163997421 or 14155550123)
  if (digitsOnly.length >= 11 && digitsOnly.length <= 15) {
    return `+${digitsOnly}`;
  }

  // Shorter regional/test numbers
  if (digitsOnly.length >= 7 && digitsOnly.length <= 15) {
    return `+${digitsOnly}`;
  }

  return '';
}

/**
 * Produces normalized lookup candidates to match profiles stored with or without '+',
 * leading national zero, or with/without default country prefix.
 */
export function buildPhoneMatchCandidates(raw: string, defaultCountryCode = '+91'): string[] {
  const candidates = new Set<string>();
  const trimmed = stripPhonePunctuation(raw);
  const digits = trimmed.replace(/\D/g, '');

  const add = (val: string) => {
    if (val && val.length >= 7) candidates.add(val);
  };

  if (trimmed) add(trimmed);
  const primary = normalizePhoneNumber(raw, defaultCountryCode);
  if (primary) {
    add(primary);
    add(primary.slice(1));
  }

  if (digits.length === 10) {
    add(`+91${digits}`);
    add(`91${digits}`);
    add(`+1${digits}`);
    add(`1${digits}`);
    add(digits);
    add(`0${digits}`);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    const tail = digits.slice(1);
    add(`+91${tail}`);
    add(`91${tail}`);
    add(`+1${tail}`);
    add(tail);
  } else if (digits.length >= 11 && digits.length <= 15) {
    add(`+${digits}`);
    add(digits);
    const tail10 = digits.slice(-10);
    add(`+91${tail10}`);
    add(`+1${tail10}`);
    add(tail10);
  }

  return Array.from(candidates);
}

/**
 * Extracts a canonical digit tail key (last 10 digits when >=10 digits) for
 * comparing two phone numbers that may differ only by formatting or country prefix.
 */
export function phonesLooselyMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const da = a.replace(/\D/g, '');
  const db = b.replace(/\D/g, '');
  if (!da || !db) return false;
  if (da === db) return true;
  if (da.length >= 10 && db.length >= 10) {
    return da.slice(-10) === db.slice(-10);
  }
  return false;
}
