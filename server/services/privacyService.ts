import type { SupabaseClient } from '@supabase/supabase-js';
import type { Profile, VisibilityScope, WallpaperConfig } from '../../shared/types.js';

export interface ViewerPrivacyContext {
  aliasByUserId: Map<string, string>;
  savedIds: Set<string>;
  visibilityByUserId: Map<
    string,
    {
      profile_photo_visibility: VisibilityScope;
      last_seen_visibility: VisibilityScope;
    }
  >;
  viewerIsContactOfTarget: Set<string>;
}

/**
 * Loads ONLY:
 * - viewer's own saved contact aliases (`owner_id = viewerId`)
 * - target users' privacy visibility preferences (`profile_photo_visibility`, `last_seen_visibility`)
 * - boolean membership check of whether each target saved `viewerId` in their contacts (no aliases read!)
 */
export async function loadViewerPrivacyContext(
  supabase: SupabaseClient,
  viewerId: string,
  targetUserIds: string[]
): Promise<ViewerPrivacyContext> {
  const uniqueTargets = Array.from(new Set(targetUserIds.filter((id) => id && id !== viewerId)));

  const aliasByUserId = new Map<string, string>();
  const savedIds = new Set<string>();
  const visibilityByUserId = new Map<
    string,
    { profile_photo_visibility: VisibilityScope; last_seen_visibility: VisibilityScope }
  >();
  const viewerIsContactOfTarget = new Set<string>();

  const [{ data: myContacts }, { data: targetSettings }, { data: reverseContacts }] =
    await Promise.all([
      supabase
        .from('contacts')
        .select('contact_user_id, alias_name')
        .eq('owner_id', viewerId)
        .not('contact_user_id', 'is', null),
      uniqueTargets.length > 0
        ? supabase
            .from('user_settings')
            .select('user_id, profile_photo_visibility, last_seen_visibility')
            .in('user_id', uniqueTargets)
        : Promise.resolve({ data: [] }),
      uniqueTargets.length > 0
        ? supabase
            .from('contacts')
            .select('owner_id')
            .in('owner_id', uniqueTargets)
            .eq('contact_user_id', viewerId)
        : Promise.resolve({ data: [] }),
    ]);

  for (const row of myContacts || []) {
    const cid = row.contact_user_id as string | null;
    if (!cid) continue;
    savedIds.add(cid);
    const alias = typeof row.alias_name === 'string' ? row.alias_name.trim() : '';
    if (alias) {
      aliasByUserId.set(cid, alias);
    }
  }

  for (const row of targetSettings || []) {
    visibilityByUserId.set(row.user_id as string, {
      profile_photo_visibility:
        (row.profile_photo_visibility as VisibilityScope) || 'everyone',
      last_seen_visibility: (row.last_seen_visibility as VisibilityScope) || 'contacts',
    });
  }

  for (const row of reverseContacts || []) {
    viewerIsContactOfTarget.add(row.owner_id as string);
  }

  return {
    aliasByUserId,
    savedIds,
    visibilityByUserId,
    viewerIsContactOfTarget,
  };
}

function canViewerSee(
  scope: VisibilityScope | undefined,
  viewerIsContact: boolean,
  defaultScope: VisibilityScope
): boolean {
  const effective = scope || defaultScope;
  if (effective === 'everyone') return true;
  if (effective === 'nobody') return false;
  return viewerIsContact;
}

/**
 * Applies owner-local custom contact names AND enforces peer DP/last-seen privacy rules
 * without ever mutating database records or leaking private contact aliases.
 */
export function applyViewerOverlayToProfile<T extends Partial<Profile> & { id: string }>(
  profile: T | null | undefined,
  viewerId: string,
  ctx: ViewerPrivacyContext
): T | null {
  if (!profile) return null;
  if (profile.id === viewerId) {
    return { ...profile };
  }

  const vis = ctx.visibilityByUserId.get(profile.id);
  const viewerIsContact = ctx.viewerIsContactOfTarget.has(profile.id);

  const allowAvatar = canViewerSee(vis?.profile_photo_visibility, viewerIsContact, 'everyone');
  const allowLastSeen = canViewerSee(vis?.last_seen_visibility, viewerIsContact, 'contacts');

  const customName = ctx.aliasByUserId.get(profile.id) || null;
  const originalName = profile.display_name || '';

  return {
    ...profile,
    original_display_name: originalName,
    custom_contact_name: customName,
    is_saved_contact: ctx.savedIds.has(profile.id),
    display_name: customName || originalName,
    avatar_url: allowAvatar ? profile.avatar_url ?? null : null,
    is_online: allowLastSeen ? Boolean(profile.is_online) : false,
    last_seen: allowLastSeen ? profile.last_seen || '' : '',
  };
}

/**
 * Refreshes short-lived signed URL for private owner wallpapers stored in `wallpapers` bucket.
 */
export async function resolveWallpaperSignedUrl(
  supabase: SupabaseClient,
  userId: string,
  wallpaper: WallpaperConfig | null | undefined
): Promise<WallpaperConfig | null | undefined> {
  if (!wallpaper) return wallpaper;
  if (wallpaper.kind !== 'custom' || !wallpaper.storagePath) {
    return wallpaper;
  }
  if (!wallpaper.storagePath.startsWith(`${userId}/`)) {
    return { kind: 'preset', id: 'minimal_canvas', brightness: 100, overlayOpacity: 0 };
  }

  const { data } = await supabase.storage
    .from('wallpapers')
    .createSignedUrl(wallpaper.storagePath, 3600);

  return {
    ...wallpaper,
    imageUrl: data?.signedUrl || wallpaper.imageUrl || null,
  };
}
