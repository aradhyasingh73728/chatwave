import { resolveApiUrl } from './apiConfig';
import { supabase } from './supabase';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let cachedAccessToken: string | null = null;
let authListenerInitialized = false;

function ensureTokenCacheSubscription(): void {
  if (authListenerInitialized || !supabase) return;
  authListenerInitialized = true;
  supabase.auth.onAuthStateChange((_event, session) => {
    cachedAccessToken = session?.access_token ?? null;
  });
}

async function getAccessToken(forceRefresh = false): Promise<string | null> {
  if (!supabase) return null;
  ensureTokenCacheSubscription();
  if (!forceRefresh && cachedAccessToken) {
    return cachedAccessToken;
  }
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error) {
      cachedAccessToken = null;
      return null;
    }
    cachedAccessToken = data.session?.access_token ?? null;
    return cachedAccessToken;
  }
  const { data } = await supabase.auth.getSession();
  cachedAccessToken = data.session?.access_token ?? null;
  return cachedAccessToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  requireToken = true
): Promise<T> {
  const targetUrl = resolveApiUrl(path);

  const executeFetch = async (token: string | null) => {
    const headers = new Headers(options.headers || {});
    const isFormData = options.body instanceof FormData;
    if (!isFormData && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const timeoutMs = isFormData ? 60_000 : 12_000;
    const controller = new AbortController();
    const externalSignal = options.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      return await fetch(targetUrl, {
        ...options,
        headers,
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && !externalSignal?.aborted) {
        throw new ApiError(0, 'Request timed out. Retrying automatically when connection stabilizes.');
      }
      const baseMsg = err instanceof Error ? err.message : 'Network request failed';
      if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(baseMsg)) {
        let originHint = window.location.origin;
        try {
          originHint = targetUrl.startsWith('http')
            ? new URL(targetUrl).origin
            : window.location.origin;
        } catch {
          // keep fallback
        }
        throw new ApiError(
          0,
          `Cannot reach server (${originHint}). Check internet connection, wait 30s if backend is waking up, or verify the latest backend is deployed with Capacitor CORS support.`
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  let token: string | null = null;
  if (requireToken) {
    token = await getAccessToken(false);
    if (!token) {
      throw new ApiError(401, 'Authentication session is missing.');
    }
  }

  let response = await executeFetch(token);

  // Retry once on expired mobile/backgrounded JWT via Supabase session refresh
  if (response.status === 401 && requireToken && supabase) {
    const refreshedToken = await getAccessToken(true);
    if (refreshedToken && refreshedToken !== token) {
      response = await executeFetch(refreshedToken);
    }
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      payload.error || `Request failed (${response.status})`,
      payload.code
    );
  }

  return payload as T;
}
