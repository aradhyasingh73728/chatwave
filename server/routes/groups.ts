import crypto from 'node:crypto';
import { Router } from 'express';
import type { Profile } from '../../shared/types.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { assertConversationMember, invalidateConversationContextCache } from '../services/chatService.js';
import {
  applyViewerOverlayToProfile,
  loadViewerPrivacyContext,
} from '../services/privacyService.js';
import {
  groupCreateSchema,
  groupMemberAddSchema,
  groupRoleSchema,
  groupUpdateSchema,
  uuidSchema,
} from '../validation/schemas.js';

export const groupsRouter = Router();

groupsRouter.use(requireAuth);

groupsRouter.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = groupCreateSchema.parse(req.body);
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .insert({
        type: 'group',
        title: parsed.name,
        created_by: userId,
      })
      .select('*')
      .single();

    if (convErr) throw new HttpError(500, convErr.message);

    const inviteCode = crypto.randomBytes(12).toString('base64url');
    const { data: group, error: grpErr } = await supabase
      .from('groups')
      .insert({
        conversation_id: conv.id,
        name: parsed.name,
        description: parsed.description,
        avatar_url: parsed.avatar_url || null,
        invite_code: inviteCode,
        invite_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        created_by: userId,
      })
      .select('*')
      .single();

    if (grpErr) throw new HttpError(500, grpErr.message);

    const uniqueMembers = Array.from(new Set(parsed.member_ids.filter((id) => id !== userId)));
    const convMembers = [
      { conversation_id: conv.id, user_id: userId, role: 'owner' },
      ...uniqueMembers.map((uid) => ({ conversation_id: conv.id, user_id: uid, role: 'member' })),
    ];
    const grpMembers = [
      { group_id: conv.id, user_id: userId, role: 'owner', added_by: userId },
      ...uniqueMembers.map((uid) => ({ group_id: conv.id, user_id: uid, role: 'member', added_by: userId })),
    ];

    await supabase.from('conversation_members').insert(convMembers);
    await supabase.from('group_members').insert(grpMembers);

    res.status(201).json({ conversation: conv, group });
  } catch (err) {
    next(err);
  }
});

groupsRouter.get('/:groupId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const groupId = uuidSchema.parse(req.params.groupId);
    const userId = req.user!.id;
    await assertConversationMember(groupId, userId);

    const supabase = getSupabaseAdmin()!;
    const [{ data: group }, { data: members }] = await Promise.all([
      supabase.from('groups').select('*').eq('conversation_id', groupId).single(),
      supabase
        .from('group_members')
        .select(`
          user_id, role, joined_at,
          profile:profiles!group_members_user_id_fkey(id, phone_number, username, display_name, bio, avatar_url, identity_public_key, is_online, last_seen, created_at)
        `)
        .eq('group_id', groupId),
    ]);

    if (!group) throw new HttpError(404, 'Group not found.');
    const privacyCtx = await loadViewerPrivacyContext(
      supabase,
      userId,
      (members || []).map((m) => m.user_id as string)
    );
    const overlaidMembers = (members || []).map((m) => ({
      ...m,
      profile: applyViewerOverlayToProfile(m.profile as unknown as Profile, userId, privacyCtx),
    }));
    res.json({ group: { ...group, members: overlaidMembers } });
  } catch (err) {
    next(err);
  }
});

groupsRouter.patch('/:groupId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const groupId = uuidSchema.parse(req.params.groupId);
    const parsed = groupUpdateSchema.parse(req.body);
    const membership = await assertConversationMember(groupId, req.user!.id);
    const supabase = getSupabaseAdmin()!;

    const { data: group } = await supabase
      .from('groups')
      .select('only_admins_edit')
      .eq('conversation_id', groupId)
      .single();

    if (group?.only_admins_edit && !['owner', 'admin'].includes(membership.role as string)) {
      throw new HttpError(403, 'Only group admins can update group settings.');
    }

    const { data, error } = await supabase
      .from('groups')
      .update(parsed)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error) throw new HttpError(400, error.message);

    if (parsed.name) {
      await supabase.from('conversations').update({ title: parsed.name }).eq('id', groupId);
    }

    invalidateConversationContextCache(groupId);
    res.json({ group: data });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post('/:groupId/members', async (req: AuthenticatedRequest, res, next) => {
  try {
    const groupId = uuidSchema.parse(req.params.groupId);
    const parsed = groupMemberAddSchema.parse(req.body);
    const membership = await assertConversationMember(groupId, req.user!.id);

    if (!['owner', 'admin'].includes(membership.role as string)) {
      throw new HttpError(403, 'Only group admins can add members.');
    }

    const supabase = getSupabaseAdmin()!;
    await supabase.from('conversation_members').upsert(
      parsed.user_ids.map((uid) => ({ conversation_id: groupId, user_id: uid, role: 'member' })),
      { onConflict: 'conversation_id,user_id' }
    );
    await supabase.from('group_members').upsert(
      parsed.user_ids.map((uid) => ({ group_id: groupId, user_id: uid, role: 'member', added_by: req.user!.id })),
      { onConflict: 'group_id,user_id' }
    );

    invalidateConversationContextCache(groupId);
    res.status(201).json({ added: parsed.user_ids.length });
  } catch (err) {
    next(err);
  }
});

groupsRouter.patch('/:groupId/members/:memberId/role', async (req: AuthenticatedRequest, res, next) => {
  try {
    const groupId = uuidSchema.parse(req.params.groupId);
    const memberId = uuidSchema.parse(req.params.memberId);
    const parsed = groupRoleSchema.parse(req.body);
    const membership = await assertConversationMember(groupId, req.user!.id);

    if (!['owner', 'admin'].includes(membership.role as string)) {
      throw new HttpError(403, 'Only group admins can change member roles.');
    }

    const supabase = getSupabaseAdmin()!;
    await supabase
      .from('group_members')
      .update({ role: parsed.role })
      .eq('group_id', groupId)
      .eq('user_id', memberId)
      .neq('role', 'owner');

    await supabase
      .from('conversation_members')
      .update({ role: parsed.role })
      .eq('conversation_id', groupId)
      .eq('user_id', memberId)
      .neq('role', 'owner');

    invalidateConversationContextCache(groupId);
    res.json({ updated: true });
  } catch (err) {
    next(err);
  }
});

groupsRouter.delete('/:groupId/members/:memberId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const groupId = uuidSchema.parse(req.params.groupId);
    const memberId = uuidSchema.parse(req.params.memberId);
    const userId = req.user!.id;
    const membership = await assertConversationMember(groupId, userId);

    if (memberId !== userId && !['owner', 'admin'].includes(membership.role as string)) {
      throw new HttpError(403, 'Only admins can remove other members.');
    }

    const supabase = getSupabaseAdmin()!;
    await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', memberId);
    await supabase.from('conversation_members').delete().eq('conversation_id', groupId).eq('user_id', memberId);

    invalidateConversationContextCache(groupId);
    res.json({ removed: true });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post('/:groupId/invite/rotate', async (req: AuthenticatedRequest, res, next) => {
  try {
    const groupId = uuidSchema.parse(req.params.groupId);
    const membership = await assertConversationMember(groupId, req.user!.id);
    if (!['owner', 'admin'].includes(membership.role as string)) {
      throw new HttpError(403, 'Only group admins can manage invite links.');
    }

    const hours = Math.min(Math.max(Number(req.body?.expires_in_hours || 168), 1), 720);
    const inviteCode = crypto.randomBytes(12).toString('base64url');
    const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

    const supabase = getSupabaseAdmin()!;
    const { data, error } = await supabase
      .from('groups')
      .update({
        invite_code: inviteCode,
        invite_expires_at: expiresAt,
        invite_revoked: false,
      })
      .eq('conversation_id', groupId)
      .select('invite_code, invite_expires_at, invite_revoked')
      .single();

    if (error) throw new HttpError(400, error.message);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

groupsRouter.post('/:groupId/invite/revoke', async (req: AuthenticatedRequest, res, next) => {
  try {
    const groupId = uuidSchema.parse(req.params.groupId);
    const membership = await assertConversationMember(groupId, req.user!.id);
    if (!['owner', 'admin'].includes(membership.role as string)) {
      throw new HttpError(403, 'Only group admins can revoke invite links.');
    }

    const supabase = getSupabaseAdmin()!;
    await supabase
      .from('groups')
      .update({ invite_revoked: true })
      .eq('conversation_id', groupId);

    res.json({ invite_revoked: true });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post('/join/:inviteCode', async (req: AuthenticatedRequest, res, next) => {
  try {
    const inviteCode = String(req.params.inviteCode || '').trim();
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin()!;

    const { data: group } = await supabase
      .from('groups')
      .select('*')
      .eq('invite_code', inviteCode)
      .maybeSingle();

    if (!group || group.invite_revoked) {
      throw new HttpError(404, 'Group invite link is invalid or revoked.');
    }

    if (group.invite_expires_at && new Date(group.invite_expires_at as string) < new Date()) {
      throw new HttpError(410, 'This group invite link has expired.');
    }

    await supabase.from('conversation_members').upsert(
      { conversation_id: group.conversation_id, user_id: userId, role: 'member' },
      { onConflict: 'conversation_id,user_id' }
    );
    await supabase.from('group_members').upsert(
      { group_id: group.conversation_id, user_id: userId, role: 'member' },
      { onConflict: 'group_id,user_id' }
    );

    invalidateConversationContextCache(group.conversation_id as string);
    res.json({ joined: true, conversation_id: group.conversation_id, group });
  } catch (err) {
    next(err);
  }
});
