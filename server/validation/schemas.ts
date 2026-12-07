import { z } from 'zod';

export const uuidSchema = z.string().uuid();


export const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(1).max(80).optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,32}$/, 'Username must be 3-32 lowercase letters, numbers, or underscores')
    .optional(),
  bio: z.string().trim().max(240).optional(),
  avatar_url: z.string().url().max(1024).nullable().optional(),
  identity_public_key: z.string().min(16).max(512).optional(),
  signed_prekey: z.string().min(16).max(512).optional(),
});

export const wallpaperConfigSchema = z.object({
  kind: z.enum(['preset', 'custom']),
  id: z.string().trim().min(1).max(80),
  storagePath: z.string().trim().max(512).nullable().optional(),
  imageUrl: z.string().max(2048).nullable().optional(),
  brightness: z.number().min(30).max(100).default(100),
  overlayOpacity: z.number().min(0).max(80).default(0),
});

export const settingsUpdateSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  theme_id: z.string().trim().min(1).max(64).optional(),
  font_family: z.string().trim().min(1).max(64).optional(),
  font_size_px: z.number().int().min(12).max(22).optional(),
  ui_text_scale: z.enum(['compact', 'normal', 'large']).optional(),
  bubble_style: z.enum(['rounded', 'soft', 'sharp']).optional(),
  enter_to_send: z.boolean().optional(),
  default_wallpaper: wallpaperConfigSchema.nullable().optional(),
  custom_app_icon: z.string().trim().min(1).max(40).optional(),
  read_receipts: z.boolean().optional(),
  last_seen_visibility: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  profile_photo_visibility: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  status_privacy: z.enum(['contacts', 'except', 'only']).optional(),
  notify_messages: z.boolean().optional(),
  notify_groups: z.boolean().optional(),
  notify_calls: z.boolean().optional(),
  notify_preview: z.boolean().optional(),
});

export const contactCreateSchema = z
  .object({
    contact_user_id: z.string().uuid().optional(),
    saved_phone: z.string().trim().min(6).max(32).optional(),
    default_country_code: z.string().trim().max(6).optional(),
    alias_name: z.string().trim().min(1).max(80).optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    email: z.string().trim().email().max(160).nullable().or(z.literal('')).optional(),
  })
  .refine((v) => Boolean(v.contact_user_id || v.saved_phone), {
    message: 'Provide a user ID or phone number.',
  });

export const contactUpdateSchema = z.object({
  alias_name: z.string().trim().min(1).max(80).nullable().optional(),
  saved_phone: z.string().trim().min(6).max(32).nullable().optional(),
  default_country_code: z.string().trim().max(6).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  email: z.string().trim().email().max(160).nullable().or(z.literal('')).optional(),
});

export const contactSyncSchema = z.object({
  consent_granted: z.literal(true, {
    message: 'Explicit user consent is required before syncing phone hashes.',
  }),
  phone_hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(500).optional().default([]),
  selected_contacts: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        phone: z.string().trim().min(6).max(32),
      })
    )
    .max(250)
    .optional(),
});

export const conversationWallpaperUpdateSchema = z.object({
  wallpaper: wallpaperConfigSchema.nullable(),
});

export const blockUserSchema = z.object({
  blocked_id: z.string().uuid(),
  reason: z.string().trim().max(240).optional(),
});

export const reportAccountSchema = z.object({
  reported_user_id: z.string().uuid(),
  reported_message_id: z.string().uuid().optional(),
  reason: z.string().trim().min(2).max(120),
  details: z.string().trim().max(1000).optional(),
});

export const directConversationSchema = z.object({
  peer_user_id: z.string().uuid(),
});

export const groupCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional().default(''),
  avatar_url: z.string().url().max(1024).nullable().optional(),
  member_ids: z.array(z.string().uuid()).min(1).max(250),
});

export const groupUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  avatar_url: z.string().url().max(1024).nullable().optional(),
  only_admins_message: z.boolean().optional(),
  only_admins_edit: z.boolean().optional(),
});

export const groupMemberAddSchema = z.object({
  user_ids: z.array(z.string().uuid()).min(1).max(100),
});

export const groupRoleSchema = z.object({
  role: z.enum(['admin', 'member']),
});

export const sendMessageSchema = z.object({
  client_msg_id: z.string().min(4).max(120),
  type: z.enum(['text', 'image', 'video', 'audio', 'document', 'system', 'call']),
  body: z.string().max(10000).nullable().optional(),
  ciphertext: z.string().max(50000).nullable().optional(),
  iv: z.string().max(256).nullable().optional(),
  sender_key_id: z.string().max(256).nullable().optional(),
  encrypted_keys: z
    .record(
      z.string(),
      z.object({
        wrappedKey: z.string(),
        ephemeralPubKey: z.string(),
        iv: z.string(),
      })
    )
    .optional()
    .default({}),
  encryption_status: z.enum(['e2ee_verified', 'transport_only']).optional().default('transport_only'),
  reply_to_id: z.string().uuid().nullable().optional(),
  forwarded_from_id: z.string().uuid().nullable().optional(),
  attachment_ids: z.array(z.string().uuid()).max(10).optional().default([]),
});

export const editMessageSchema = z.object({
  body: z.string().max(10000).nullable().optional(),
  ciphertext: z.string().max(50000).nullable().optional(),
  iv: z.string().max(256).nullable().optional(),
  encrypted_keys: z
    .record(
      z.string(),
      z.object({
        wrappedKey: z.string(),
        ephemeralPubKey: z.string(),
        iv: z.string(),
      })
    )
    .optional(),
});

export const reactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const statusCreateSchema = z
  .object({
    type: z.enum(['text', 'image', 'video']),
    text_content: z.string().trim().max(700).nullable().optional(),
    background_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#059669'),
    font_style: z.enum(['sans', 'serif', 'mono']).optional().default('sans'),
    media_path: z.string().max(512).nullable().optional(),
    mime_type: z.string().max(120).nullable().optional(),
    privacy_mode: z.enum(['contacts', 'except', 'only']).optional().default('contacts'),
    allowed_user_ids: z.array(z.string().uuid()).optional().default([]),
    excluded_user_ids: z.array(z.string().uuid()).optional().default([]),
  })
  .refine(
    (data) => {
      if (data.type === 'text') {
        return Boolean(data.text_content && data.text_content.trim().length > 0);
      }
      return Boolean(data.media_path && data.media_path.trim().length > 0);
    },
    {
      message: 'Text status requires text content, and photo/video status requires uploaded media.',
    }
  );

export const webPushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(16).max(512),
    auth: z.string().min(8).max(256),
  }),
});

export const devicePushRegisterSchema = z.object({
  device_id: z.string().trim().min(4).max(160),
  platform: z.enum(['android', 'ios', 'web']).default('android'),
  provider: z.literal('fcm').default('fcm'),
  token: z.string().trim().min(20).max(4096),
});

export const devicePushUnregisterSchema = z.object({
  device_id: z.string().trim().min(4).max(160).optional(),
  token: z.string().trim().min(10).max(4096).optional(),
});

export const deviceKeyRegisterSchema = z.object({
  device_id: z.string().min(4).max(128),
  device_name: z.string().trim().min(1).max(100),
  platform: z.enum(['web', 'android', 'ios']),
  identity_public_key: z.string().min(16).max(512),
  signed_prekey: z.string().min(16).max(512),
  prekey_signature: z.string().min(16).max(512),
  one_time_prekeys: z.array(z.string()).max(100).optional().default([]),
});

export const callInitiateSchema = z.object({
  conversation_id: z.string().uuid().nullable().optional(),
  callee_id: z.string().uuid().nullable().optional(),
  call_type: z.enum(['audio', 'video', 'group_audio', 'group_video']),
});

export const callUpdateSchema = z.object({
  status: z.enum(['ringing', 'accepted', 'rejected', 'missed', 'ended', 'failed']),
  duration_seconds: z.number().int().min(0).max(86400).optional(),
});

export const socketMessageSendSchema = sendMessageSchema.extend({
  conversationId: z.string().uuid(),
});

export const deliveryAckSchema = z.object({
  conversationId: z.string().uuid(),
  messageId: z.string().uuid().optional(),
  messageIds: z.array(z.string().uuid()).max(200).optional(),
});

export const readAckSchema = z.object({
  conversationId: z.string().uuid(),
  messageId: z.string().uuid().optional(),
  messageIds: z.array(z.string().uuid()).max(200).optional(),
});

