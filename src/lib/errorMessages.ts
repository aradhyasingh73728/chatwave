import { ApiError } from './api';

const TECHNICAL_PATTERNS = [
  /https?:\/\/[^\s)]+/gi,
  /socket\.io/i,
  /postgres|pg_|pgrst\d+/i,
  /violates row-level security/i,
  /duplicate key value violates/i,
  /null value in column/i,
  /econnrefused|enotfound|etimedout|err_network/i,
  /typeerror:|referenceerror:|syntaxerror:/i,
];

export function toFriendlyErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!err) return fallback;

  if (err instanceof ApiError) {
    if (err.status === 0) {
      if (/timed out/i.test(err.message)) {
        return 'The request took too long. Please check your connection and try again.';
      }
      return 'Unable to connect right now. Please check your internet connection.';
    }
    if (err.status === 401) {
      return 'Your session expired. Please sign in again.';
    }
    if (err.status === 403) {
      return err.message && !TECHNICAL_PATTERNS.some((p) => p.test(err.message))
        ? err.message
        : 'You do not have permission to do that.';
    }
    if (err.status === 404) {
      return 'The requested item was not found.';
    }
    if (err.status === 413) {
      return 'That file is too large to upload. Please choose a smaller file.';
    }
    if (err.status === 429) {
      return 'Too many requests right now. Please wait a moment and try again.';
    }
    if (err.status >= 500) {
      return 'ChatWave service is temporarily busy. Please try again shortly.';
    }
  }

  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (/aborted|abort/i.test(trimmed)) {
    return 'Cancelled.';
  }
  if (/failed to fetch|networkerror|load failed|cannot reach server/i.test(trimmed)) {
    return 'Unable to connect right now. Please check your internet connection.';
  }
  if (/timed out/i.test(trimmed)) {
    return 'The request took too long. Please try again.';
  }
  if (/jwt|token.*expired|session.*missing|invalid.*session/i.test(trimmed)) {
    return 'Your session expired. Please sign in again.';
  }

  if (TECHNICAL_PATTERNS.some((p) => p.test(trimmed))) {
    return fallback;
  }

  // Strip overly long server traces cleanly
  if (trimmed.length > 180) {
    return `${trimmed.slice(0, 177)}...`;
  }

  return trimmed;
}
