export type ThemeMode = 'light' | 'dark' | 'system';
export type UiTextScale = 'compact' | 'normal' | 'large';
export type BubbleStyle = 'rounded' | 'soft' | 'sharp';
export type VisibilityScope = 'everyone' | 'contacts' | 'nobody';
export type StatusPrivacyMode = 'contacts' | 'except' | 'only';
export type ConversationType = 'direct' | 'group';
export type MemberRole = 'owner' | 'admin' | 'member';
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'document' | 'system' | 'call';
export type ReceiptStatus = 'sent' | 'delivered' | 'read';
export type EncryptionStatus = 'e2ee_verified' | 'transport_only';
export type CallType = 'audio' | 'video' | 'group_audio' | 'group_video';
export type CallStatus = 'initiated' | 'ringing' | 'accepted' | 'rejected' | 'missed' | 'ended' | 'failed';

export interface WallpaperConfig {
  kind: 'preset' | 'custom';
  id: string;
  storagePath?: string | null;
  imageUrl?: string | null;
  brightness: number; // 30 to 100
  overlayOpacity: number; // 0 to 80
}

export interface Profile {
  id: string;
  phone_number: string | null;
  username: string | null;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  identity_public_key: string | null;
  signed_prekey: string | null;
  is_online: boolean;
  last_seen: string;
  created_at: string;
  /** Owner-local custom contact metadata resolved only for the signed-in user */
  custom_contact_name?: string | null;
  original_display_name?: string | null;
  is_saved_contact?: boolean;
}

export interface UserSettings {
  user_id: string;
  theme: ThemeMode;
  theme_id?: string;
  font_family?: string;
  font_size_px?: number;
  ui_text_scale?: UiTextScale;
  bubble_style?: BubbleStyle;
  enter_to_send?: boolean;
  default_wallpaper?: WallpaperConfig | null;
  custom_app_icon?: string;
  read_receipts: boolean;
  last_seen_visibility: VisibilityScope;
  profile_photo_visibility: VisibilityScope;
  status_privacy: StatusPrivacyMode;
  notify_messages: boolean;
  notify_groups: boolean;
  notify_calls: boolean;
  notify_preview: boolean;
}

export interface ContactItem {
  id: string;
  owner_id: string;
  contact_user_id: string | null;
  alias_name: string | null;
  saved_phone?: string | null;
  normalized_phone?: string | null;
  notes?: string | null;
  email?: string | null;
  synced_via_consent: boolean;
  created_at: string;
  updated_at?: string;
  profile: Profile | null;
}

export interface Attachment {
  id: string;
  message_id: string | null;
  uploader_id: string;
  storage_bucket: string;
  storage_path: string;
  mime_type: string;
  file_name: string;
  file_size: number;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  encrypted_file_key: string | null;
  file_iv: string | null;
  sha256_hash: string | null;
  signed_url?: string;
}

export interface MessageReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface MessageReceipt {
  message_id: string;
  user_id: string;
  status: ReceiptStatus;
  delivered_at: string | null;
  read_at: string | null;
  user?: Pick<Profile, 'id' | 'display_name' | 'avatar_url'>;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  client_msg_id: string;
  type: MessageType;
  body: string | null;
  ciphertext: string | null;
  iv: string | null;
  sender_key_id: string | null;
  encrypted_keys: Record<string, { wrappedKey: string; ephemeralPubKey: string; iv: string }>;
  encryption_status: EncryptionStatus;
  reply_to_id: string | null;
  reply_to?: Pick<ChatMessage, 'id' | 'sender_id' | 'type' | 'body' | 'deleted_for_everyone'> & {
    sender_name?: string;
  };
  forwarded_from_id: string | null;
  is_edited: boolean;
  edited_at: string | null;
  deleted_for_everyone: boolean;
  deleted_at: string | null;
  is_pinned: boolean;
  pinned_by: string | null;
  created_at: string;
  sender?: Pick<Profile, 'id' | 'display_name' | 'username' | 'avatar_url'>;
  attachments?: Attachment[];
  reactions?: MessageReaction[];
  receipts?: MessageReceipt[];
  is_starred?: boolean;
  local_status?: 'sending' | 'failed';
  local_error?: string;
}

export interface GroupInfo {
  conversation_id: string;
  name: string;
  description: string;
  avatar_url: string | null;
  only_admins_message: boolean;
  only_admins_edit: boolean;
  invite_code: string | null;
  invite_expires_at: string | null;
  invite_revoked: boolean;
  created_by: string | null;
  members?: Array<{
    user_id: string;
    role: MemberRole;
    joined_at: string;
    profile: Profile;
  }>;
}

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  title: string | null;
  last_message_at: string;
  unread_count: number;
  pinned: boolean;
  archived: boolean;
  muted_until: string | null;
  cleared_before_at?: string | null;
  wallpaper_config?: WallpaperConfig | null;
  my_role: MemberRole;
  peer?: Profile | null;
  group?: GroupInfo | null;
  last_message?: ChatMessage | null;
}

export interface StatusItem {
  id: string;
  user_id: string;
  type: 'text' | 'image' | 'video';
  text_content: string | null;
  background_color: string | null;
  font_style: string | null;
  media_path: string | null;
  media_url?: string | null;
  mime_type: string | null;
  privacy_mode: StatusPrivacyMode;
  expires_at: string;
  created_at: string;
  author?: Profile;
  views_count?: number;
  viewed_by_me?: boolean;
  viewers?: Array<{
    viewer_id: string;
    reaction: string | null;
    viewed_at: string;
    profile?: Profile;
  }>;
}

export interface CallRecord {
  id: string;
  conversation_id: string | null;
  caller_id: string;
  callee_id: string | null;
  call_type: CallType;
  status: CallStatus;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  duration_seconds: number;
  caller?: Profile;
  callee?: Profile;
}

export interface DeviceSessionBundle {
  id: string;
  user_id: string;
  device_id: string;
  device_name: string;
  platform: string;
  identity_public_key: string;
  signed_prekey: string;
  prekey_signature: string;
  last_active_at: string;
}

export interface ServiceConfigStatus {
  supabaseConfigured: boolean;
  supabaseAdminConfigured: boolean;
  webPushConfigured: boolean;
  fcmConfigured: boolean;
  vapidSource: 'env' | 'generated_dev' | 'unconfigured';
  turnConfigured: boolean;
  webrtcMode: 'stun_and_turn' | 'stun_only_dev';
  webrtcNotice: string;
  appUrl: string;
  iceServersCount: number;
  missingEnvVars: string[];
  requiredMissingEnvVars: string[];
  optionalMissingEnvVars: string[];
}
