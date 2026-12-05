import type { NextFunction, Request, Response } from 'express';
import type { User } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '../config/supabase.js';

export interface AuthenticatedRequest extends Request {
  user?: User;
  accessToken?: string;
}

export async function verifySupabaseToken(token: string): Promise<User | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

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
