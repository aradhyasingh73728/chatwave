import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPhoneMatchCandidates,
  normalizePhoneNumber,
  phonesLooselyMatch,
} from '../shared/phone.js';
import {
  applyViewerOverlayToProfile,
  type ViewerPrivacyContext,
} from '../server/services/privacyService.js';
import type { Profile } from '../shared/types.js';
import {
  contactCreateSchema,
  contactSyncSchema,
  contactUpdateSchema,
  settingsUpdateSchema,
  wallpaperConfigSchema,
} from '../server/validation/schemas.js';

test('Phone normalization: normalizes India, US, national zero, and formatted numbers into E.164', () => {
  assert.equal(normalizePhoneNumber('9163997421', '+91'), '+919163997421');
  assert.equal(normalizePhoneNumber('09163997421', '+91'), '+919163997421');
  assert.equal(normalizePhoneNumber('+91 91639-97421'), '+919163997421');
  assert.equal(normalizePhoneNumber('0091 9163997421'), '+919163997421');
  assert.equal(normalizePhoneNumber('(415) 555-2671', '+1'), '+14155552671');
  assert.equal(normalizePhoneNumber('+1 415 555 2671'), '+14155552671');
  assert.equal(normalizePhoneNumber('   '), '');
});

test('Phone matching: builds E.164 & local lookup candidates and loosely matches equivalent numbers', () => {
  const candidates = buildPhoneMatchCandidates('9876543210', '+91');
  assert.ok(candidates.includes('+919876543210'));
  assert.ok(candidates.includes('919876543210'));
  assert.ok(candidates.includes('09876543210'));
  assert.ok(candidates.includes('9876543210'));

  assert.equal(phonesLooselyMatch('+91 98765-43210', '09876543210'), true);
  assert.equal(phonesLooselyMatch('+14155552671', '+919876543210'), false);
});

test('Privacy overlay: owner sees private custom alias while other users see original display name and DP visibility is enforced', () => {
  const peerId = '11111111-1111-4111-8111-111111111111';
  const ownerId = '22222222-2222-4222-8222-222222222222';
  const strangerId = '33333333-3333-4333-8333-333333333333';

  const rawPeer: Partial<Profile> & { id: string } = {
    id: peerId,
    display_name: 'Rahul Sharma',
    avatar_url: 'https://cdn.example.com/rahul.jpg',
    is_online: true,
    last_seen: '2026-12-04T10:00:00Z',
  };

  // Owner saved peer with custom alias "Best Friend", while peer set DP visibility to "contacts" and only added owner
  const ownerCtx: ViewerPrivacyContext = {
    aliasByUserId: new Map([[peerId, 'Best Friend']]),
    savedIds: new Set([peerId]),
    visibilityByUserId: new Map([
      [peerId, { profile_photo_visibility: 'contacts', last_seen_visibility: 'nobody' }],
    ]),
    viewerIsContactOfTarget: new Set([peerId]),
  };

  const ownerView = applyViewerOverlayToProfile(rawPeer, ownerId, ownerCtx);
  assert.ok(ownerView);
  assert.equal(ownerView.display_name, 'Best Friend');
  assert.equal(ownerView.original_display_name, 'Rahul Sharma');
  assert.equal(ownerView.custom_contact_name, 'Best Friend');
  assert.equal(ownerView.is_saved_contact, true);
  assert.equal(ownerView.avatar_url, 'https://cdn.example.com/rahul.jpg');
  assert.equal(ownerView.is_online, false); // last_seen_visibility = nobody
  assert.equal(ownerView.last_seen, '');

  // Stranger did NOT receive owner's private alias and cannot view contacts-only DP
  const strangerCtx: ViewerPrivacyContext = {
    aliasByUserId: new Map(),
    savedIds: new Set(),
    visibilityByUserId: new Map([
      [peerId, { profile_photo_visibility: 'contacts', last_seen_visibility: 'contacts' }],
    ]),
    viewerIsContactOfTarget: new Set(),
  };

  const strangerView = applyViewerOverlayToProfile(rawPeer, strangerId, strangerCtx);
  assert.ok(strangerView);
  assert.equal(strangerView.display_name, 'Rahul Sharma');
  assert.equal(strangerView.custom_contact_name, null);
  assert.equal(strangerView.is_saved_contact, false);
  assert.equal(strangerView.avatar_url, null);
});

test('Validation schemas: contacts, consent sync, wallpapers, and personalization settings validate accurately', () => {
  const validPhoneContact = contactCreateSchema.safeParse({
    saved_phone: '+91 9876543210',
    alias_name: 'Aarav',
    notes: 'College friend',
    email: 'aarav@example.com',
  });
  assert.equal(validPhoneContact.success, true);

  const missingIdentifier = contactCreateSchema.safeParse({ alias_name: 'No Number' });
  assert.equal(missingIdentifier.success, false);

  const validUpdate = contactUpdateSchema.safeParse({
    alias_name: 'Bestie',
    saved_phone: '9876543210',
    email: '',
  });
  assert.equal(validUpdate.success, true);

  const deniedConsent = contactSyncSchema.safeParse({
    consent_granted: false,
    phone_hashes: [],
  });
  assert.equal(deniedConsent.success, false);

  const grantedConsent = contactSyncSchema.safeParse({
    consent_granted: true,
    selected_contacts: [{ name: 'Neha', phone: '+919988776655' }],
  });
  assert.equal(grantedConsent.success, true);

  assert.equal(
    wallpaperConfigSchema.safeParse({
      kind: 'preset',
      id: 'pink_blush',
      brightness: 95,
      overlayOpacity: 15,
    }).success,
    true
  );

  assert.equal(
    wallpaperConfigSchema.safeParse({
      kind: 'preset',
      id: 'pink_blush',
      brightness: 10, // below min 30
    }).success,
    false
  );

  assert.equal(
    settingsUpdateSchema.safeParse({
      theme_id: 'sakura_blush',
      font_family: 'poppins_hind',
      font_size_px: 16,
      ui_text_scale: 'normal',
      bubble_style: 'rounded',
      custom_app_icon: 'pink',
    }).success,
    true
  );
});
