import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '../config/supabase.js';

export interface AuthenticatedRequest extends Request {
  user?: User;
  accessToken?: string;
}

const TOKEN_CACHE_TTL_MS = 30_000;
const MAX_CACHED_TOKENS = 500;
const tokenCacheByClient = new WeakMap<
  SupabaseClient,
  Map<string, { user: User; expiresAt: number }>
>();

function readJwtExpMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(json) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export async function verifySupabaseToken(token: string): Promise<User | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const now = Date.now();
  let cache = tokenCacheByClient.get(admin);
  if (!cache) {
    cache = new Map();
    tokenCacheByClient.set(admin, cache);
  }

  const cached = cache.get(token);
  if (cached) {
    if (cached.expiresAt > now) {
      return cached.user;
    }
    cache.delete(token);
  }

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }

  // Ensure account has not been soft-deleted
  const { data: profile } = await admin
    .from('profiles')
    .select('account_deleted')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profile?.account_deleted) {
    return null;
  }

  const jwtExpMs = readJwtExpMs(token);
  const ttlCap = jwtExpMs ? Math.min(now + TOKEN_CACHE_TTL_MS, jwtExpMs - 2000) : now + TOKEN_CACHE_TTL_MS;
  if (ttlCap > now) {
    if (cache.size >= MAX_CACHED_TOKENS) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
    cache.set(token, { user: data.user, expiresAt: ttlCap });
  }

  return data.user;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({
      error: 'Supabase backend is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      code: 'SUPABASE_UNCONFIGURED',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty access token.' });
    return;
  }

  try {
    const user = await verifySupabaseToken(token);
    if (!user) {
      res.status(401).json({ error: 'Invalid or expired authentication session.' });
      return;
    }
    req.user = user;
    req.accessToken = token;
    next();
  } catch (err) {
    next(err);
  }
}
