import { Router } from 'express';
import {
  buildPhoneMatchCandidates,
  normalizePhoneNumber,
  phonesLooselyMatch,
} from '../../shared/phone.js';
import type { Profile } from '../../shared/types.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  applyViewerOverlayToProfile,
  loadViewerPrivacyContext,
} from '../services/privacyService.js';
import {
  blockUserSchema,
  contactCreateSchema,
  contactSyncSchema,
  contactUpdateSchema,
  reportAccountSchema,
  uuidSchema,
} from '../validation/schemas.js';

export const contactsRouter = Router();

contactsRouter.use(requireAuth);

async function matchProfileByPhone(
  rawPhone: string,
  excludeUserId: string,
  defaultCountryCode = '+91'
): Promise<Profile | null> {
  const supabase = getSupabaseAdmin()!;
  const candidates = buildPhoneMatchCandidates(rawPhone, defaultCountryCode);
  if (candidates.length === 0) return null;

  const { data: exactMatches } = await supabase
    .from('profiles')
    .select(
      'id, phone_number, username, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at'
    )
    .eq('account_deleted', false)
    .neq('id', excludeUserId)
    .in('phone_number', candidates)
    .limit(1);

  if (exactMatches && exactMatches.length > 0) {
    return exactMatches[0] as unknown as Profile;
  }

  // Fallback loose tail match for formatting variants in legacy accounts
  const { data: phoneProfiles } = await supabase
    .from('profiles')
    .select(
      'id, phone_number, username, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at'
    )
    .eq('account_deleted', false)
    .neq('id', excludeUserId)
    .not('phone_number', 'is', null)
    .limit(500);

  const loose = (phoneProfiles || []).find((p) =>
    phonesLooselyMatch(rawPhone, p.phone_number as string)
  );
  return (loose as unknown as Profile) || null;
}

const CONTACT_PROFILE_SELECT = `
  *,
  profile:profiles!contacts_contact_user_id_fkey(
    id, phone_number, username, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at
  )
`;

contactsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    const { data, error } = await supabase
      .from('contacts')
      .select(CONTACT_PROFILE_SELECT)
      .eq('owner_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw new HttpError(500, error.message);
    const rows = data || [];

    // Re-match any unlinked phone contacts automatically if peer later joined ChatWave
    const unlinkedWithPhone = rows.filter(
      (r) => !r.contact_user_id && (r.normalized_phone || r.saved_phone)
    );
    if (unlinkedWithPhone.length > 0) {
      await Promise.all(
        unlinkedWithPhone.map(async (row) => {
          const phoneVal = (row.normalized_phone || row.saved_phone) as string;
          const matched = await matchProfileByPhone(phoneVal, userId);
          if (matched) {
            row.contact_user_id = matched.id;
            row.profile = matched;
            await supabase
              .from('contacts')
              .update({ contact_user_id: matched.id })
              .eq('id', row.id)
              .eq('owner_id', userId);
          }
        })
      );
    }

    const peerIds = rows
      .map((r) => r.contact_user_id as string | null)
      .filter((id): id is string => Boolean(id));
    const privacyCtx = await loadViewerPrivacyContext(supabase, userId, peerIds);

    const formatted = rows.map((row) => {
      const rawProfile = row.profile as unknown as Profile | null;
      const overlaidProfile = rawProfile
        ? applyViewerOverlayToProfile(rawProfile, userId, privacyCtx)
        : null;
      return {
        ...row,
        profile: overlaidProfile,
      };
    });

    res.json({ contacts: formatted });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = contactCreateSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    let resolvedContactUserId: string | null = parsed.contact_user_id || null;
    if (resolvedContactUserId === userId) {
      throw new HttpError(400, 'You cannot add yourself as a contact.');
    }

    const normalizedPhone = parsed.saved_phone
      ? normalizePhoneNumber(parsed.saved_phone, parsed.default_country_code || '+91')
      : null;

    if (parsed.saved_phone && !normalizedPhone) {
      throw new HttpError(400, 'Please enter a valid phone number with country code.');
    }

    // Match registered ChatWave user by normalized phone if not explicitly supplied
    if (!resolvedContactUserId && normalizedPhone) {
      const matched = await matchProfileByPhone(
        normalizedPhone,
        userId,
        parsed.default_country_code || '+91'
      );
      if (matched) {
        resolvedContactUserId = matched.id;
      }
    }

    // Prevent saving own phone number as contact
    if (!resolvedContactUserId && normalizedPhone) {
      const { data: myProfile } = await supabase
        .from('profiles')
        .select('phone_number')
        .eq('id', userId)
        .maybeSingle();
      if (myProfile?.phone_number && phonesLooselyMatch(myProfile.phone_number, normalizedPhone)) {
        throw new HttpError(400, 'You cannot add your own phone number as a contact.');
      }
    }

    // If contact already exists for this owner by contact_user_id or normalized_phone, update it cleanly
    let existingId: string | null = null;
    if (resolvedContactUserId) {
      const { data: ex } = await supabase
        .from('contacts')
        .select('id')
        .eq('owner_id', userId)
        .eq('contact_user_id', resolvedContactUserId)
        .maybeSingle();
      if (ex?.id) existingId = ex.id as string;
    }
    if (!existingId && normalizedPhone) {
      const { data: exPhone } = await supabase
        .from('contacts')
        .select('id')
        .eq('owner_id', userId)
        .eq('normalized_phone', normalizedPhone)
        .maybeSingle();
      if (exPhone?.id) existingId = exPhone.id as string;
    }

    const cleanEmail = parsed.email ? parsed.email.trim() : null;
    const cleanNotes = parsed.notes !== undefined ? parsed.notes?.trim() || null : undefined;

    if (existingId) {
      const patch: Record<string, unknown> = {};
      if (parsed.alias_name !== undefined) patch.alias_name = parsed.alias_name;
      if (parsed.saved_phone !== undefined) patch.saved_phone = parsed.saved_phone;
      if (normalizedPhone) patch.normalized_phone = normalizedPhone;
      if (resolvedContactUserId) patch.contact_user_id = resolvedContactUserId;
      if (cleanNotes !== undefined) patch.notes = cleanNotes;
      if (parsed.email !== undefined) patch.email = cleanEmail;

      const { data, error } = await supabase
        .from('contacts')
        .update(patch)
        .eq('id', existingId)
        .eq('owner_id', userId)
        .select(CONTACT_PROFILE_SELECT)
        .single();

      if (error) throw new HttpError(400, error.message);
      const privacyCtx = await loadViewerPrivacyContext(
        supabase,
        userId,
        data.contact_user_id ? [data.contact_user_id as string] : []
      );
      res.status(200).json({
        contact: {
          ...data,
          profile: data.profile
            ? applyViewerOverlayToProfile(data.profile as unknown as Profile, userId, privacyCtx)
            : null,
        },
      });
      return;
    }

    const insertRow: Record<string, unknown> = {
      owner_id: userId,
      contact_user_id: resolvedContactUserId,
      alias_name: parsed.alias_name || null,
      saved_phone: parsed.saved_phone || null,
      normalized_phone: normalizedPhone,
      notes: cleanNotes ?? null,
      email: cleanEmail,
    };

    const { data, error } = await supabase
      .from('contacts')
      .insert(insertRow)
      .select(CONTACT_PROFILE_SELECT)
      .single();

    if (error) throw new HttpError(400, error.message);
    const privacyCtx = await loadViewerPrivacyContext(
      supabase,
      userId,
      data.contact_user_id ? [data.contact_user_id as string] : []
    );

    res.status(201).json({
      contact: {
        ...data,
        profile: data.profile
          ? applyViewerOverlayToProfile(data.profile as unknown as Profile, userId, privacyCtx)
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

contactsRouter.patch('/:contactId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const contactId = uuidSchema.parse(req.params.contactId);
    const parsed = contactUpdateSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    const { data: existing } = await supabase
      .from('contacts')
      .select('*')
      .eq('id', contactId)
      .eq('owner_id', userId)
      .maybeSingle();

    if (!existing) {
      throw new HttpError(404, 'Contact not found.');
    }

    const patch: Record<string, unknown> = {};
    if (parsed.alias_name !== undefined) {
      patch.alias_name = parsed.alias_name?.trim() || null;
    }
    if (parsed.notes !== undefined) {
      patch.notes = parsed.notes?.trim() || null;
    }
    if (parsed.email !== undefined) {
      patch.email = parsed.email?.trim() || null;
    }
    if (parsed.saved_phone !== undefined) {
      if (parsed.saved_phone === null) {
        patch.saved_phone = null;
        patch.normalized_phone = null;
      } else {
        const normalized = normalizePhoneNumber(
          parsed.saved_phone,
          parsed.default_country_code || '+91'
        );
        if (!normalized) {
          throw new HttpError(400, 'Enter a valid phone number.');
        }
        patch.saved_phone = parsed.saved_phone.trim();
        patch.normalized_phone = normalized;
        if (!existing.contact_user_id) {
          const matched = await matchProfileByPhone(
            normalized,
            userId,
            parsed.default_country_code || '+91'
          );
          if (matched) patch.contact_user_id = matched.id;
        }
      }
    }

    const { data, error } = await supabase
      .from('contacts')
      .update(patch)
      .eq('id', contactId)
      .eq('owner_id', userId)
      .select(CONTACT_PROFILE_SELECT)
      .single();

    if (error) throw new HttpError(400, error.message);

    const privacyCtx = await loadViewerPrivacyContext(
      supabase,
      userId,
      data.contact_user_id ? [data.contact_user_id as string] : []
    );

    res.json({
      contact: {
        ...data,
        profile: data.profile
          ? applyViewerOverlayToProfile(data.profile as unknown as Profile, userId, privacyCtx)
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/sync', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = contactSyncSchema.parse(req.body);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    // Option A: Selective consented contact import with private custom names
    if (parsed.selected_contacts && parsed.selected_contacts.length > 0) {
      const savedList: unknown[] = [];
      for (const entry of parsed.selected_contacts) {
        const normalized = normalizePhoneNumber(entry.phone, '+91');
        if (!normalized) continue;
        const matched = await matchProfileByPhone(normalized, userId);

        const { data: ex } = await supabase
          .from('contacts')
          .select('id')
          .eq('owner_id', userId)
          .or(
            matched
              ? `normalized_phone.eq.${normalized},contact_user_id.eq.${matched.id}`
              : `normalized_phone.eq.${normalized}`
          )
          .maybeSingle();

        if (ex?.id) {
          const { data: updated } = await supabase
            .from('contacts')
            .update({
              alias_name: entry.name.trim(),
              saved_phone: entry.phone.trim(),
              normalized_phone: normalized,
              contact_user_id: matched?.id ?? null,
              synced_via_consent: true,
            })
            .eq('id', ex.id)
            .eq('owner_id', userId)
            .select(CONTACT_PROFILE_SELECT)
            .maybeSingle();
          if (updated) savedList.push(updated);
        } else {
          const { data: inserted } = await supabase
            .from('contacts')
            .insert({
              owner_id: userId,
              contact_user_id: matched?.id ?? null,
              alias_name: entry.name.trim(),
              saved_phone: entry.phone.trim(),
              normalized_phone: normalized,
              synced_via_consent: true,
            })
            .select(CONTACT_PROFILE_SELECT)
            .maybeSingle();
          if (inserted) savedList.push(inserted);
        }
      }
      res.json({ imported: savedList.length, contacts: savedList });
      return;
    }

    if (parsed.phone_hashes.length === 0) {
      res.json({ matched: [] });
      return;
    }

    // Match only against registered profiles whose phone hash matches, without exposing raw address book
    const { data: allProfiles } = await supabase
      .from('profiles')
      .select(
        'id, phone_number, username, display_name, avatar_url, bio, identity_public_key, is_online, last_seen, created_at'
      )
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

contactsRouter.delete('/:targetId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const targetId = uuidSchema.parse(req.params.targetId);
    const supabase = getSupabaseAdmin()!;
    const userId = req.user!.id;

    // Support deleting either by contact row `id` OR legacy `contact_user_id`
    const { error } = await supabase
      .from('contacts')
      .delete()
      .eq('owner_id', userId)
      .or(`id.eq.${targetId},contact_user_id.eq.${targetId}`);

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
