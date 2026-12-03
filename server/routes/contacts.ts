import { Router } from 'express';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  blockUserSchema,
  contactCreateSchema,
  contactSyncSchema,
  reportAccountSchema,
  uuidSchema,
} from '../validation/schemas.js';

export const contactsRouter = Router();

contactsRouter.use(requireAuth);

contactsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    const { data, error } = await supabase
      .from('contacts')
      .select(`
        id, owner_id, contact_user_id, alias_name, synced_via_consent, created_at,
        profile:profiles!contacts_contact_user_id_fkey(
          id, phone_number, username, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at
        )
      `)
      .eq('owner_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw new HttpError(500, error.message);
    res.json({ contacts: data || [] });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = contactCreateSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    if (parsed.contact_user_id === userId) {
      throw new HttpError(400, 'You cannot add yourself as a contact.');
    }

    const { data, error } = await supabase
      .from('contacts')
      .upsert(
        {
          owner_id: userId,
          contact_user_id: parsed.contact_user_id,
          alias_name: parsed.alias_name || null,
        },
        { onConflict: 'owner_id,contact_user_id' }
      )
      .select(`
        id, owner_id, contact_user_id, alias_name, synced_via_consent, created_at,
        profile:profiles!contacts_contact_user_id_fkey(
          id, phone_number, username, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at
        )
      `)
      .single();

    if (error) throw new HttpError(400, error.message);
    res.status(201).json({ contact: data });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/sync', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = contactSyncSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    if (parsed.phone_hashes.length === 0) {
      res.json({ matched: [] });
      return;
    }

    // Match only against registered profiles whose phone hash matches, without exposing raw address book
    const { data: allProfiles } = await supabase
      .from('profiles')
      .select('id, phone_number, username, display_name, avatar_url, bio, identity_public_key, is_online, last_seen, created_at')
      .eq('account_deleted', false)
      .not('phone_number', 'is', null)
      .neq('id', userId);

    const crypto = await import('node:crypto');
    const hashSet = new Set(parsed.phone_hashes);
    const matched = (allProfiles || []).filter((p) => {
      const normalized = String(p.phone_number || '').replace(/[^\d+]/g, '');
      const hash = crypto.createHash('sha256').update(normalized).digest('hex');
      return hashSet.has(hash);
    });

    for (const m of matched) {
      await supabase
        .from('contacts')
        .upsert(
          {
            owner_id: userId,
            contact_user_id: m.id,
            synced_via_consent: true,
          },
          { onConflict: 'owner_id,contact_user_id' }
        );
    }

    res.json({ matched });
  } catch (err) {
    next(err);
  }
});

contactsRouter.delete('/:contactUserId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const contactUserId = uuidSchema.parse(req.params.contactUserId);
    const supabase = getSupabaseAdmin()!;

    const { error } = await supabase
      .from('contacts')
      .delete()
      .eq('owner_id', req.user!.id)
      .eq('contact_user_id', contactUserId);

    if (error) throw new HttpError(400, error.message);
    res.json({ removed: true });
  } catch (err) {
    next(err);
  }
});

contactsRouter.get('/blocked', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('blocked_users')
      .select(`
        blocker_id, blocked_id, reason, created_at,
        profile:profiles!blocked_users_blocked_id_fkey(id, display_name, username, avatar_url)
      `)
      .eq('blocker_id', req.user!.id);

    if (error) throw new HttpError(500, error.message);
    res.json({ blocked: data || [] });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/block', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = blockUserSchema.parse(req.body);
    if (parsed.blocked_id === req.user!.id) {
      throw new HttpError(400, 'You cannot block yourself.');
    }
    const supabase = getSupabaseAdmin()!;
    const { error } = await supabase
      .from('blocked_users')
      .upsert({
        blocker_id: req.user!.id,
        blocked_id: parsed.blocked_id,
        reason: parsed.reason || null,
      });

    if (error) throw new HttpError(400, error.message);
    res.status(201).json({ blocked: true });
  } catch (err) {
    next(err);
  }
});

contactsRouter.delete('/block/:blockedId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const blockedId = uuidSchema.parse(req.params.blockedId);
    const supabase = getSupabaseAdmin()!;
    const { error } = await supabase
      .from('blocked_users')
      .delete()
      .eq('blocker_id', req.user!.id)
      .eq('blocked_id', blockedId);

    if (error) throw new HttpError(400, error.message);
    res.json({ unblocked: true });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/report', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = reportAccountSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('reports')
      .insert({
        reporter_id: req.user!.id,
        reported_user_id: parsed.reported_user_id,
        reported_message_id: parsed.reported_message_id || null,
        reason: parsed.reason,
        details: parsed.details || null,
      })
      .select('id, status, created_at')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.status(201).json({ report: data });
  } catch (err) {
    next(err);
  }
});
