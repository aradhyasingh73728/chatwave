import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Bell,
  Camera,
  Check,
  Database,
  HardDrive,
  Info,
  KeyRound,
  LogOut,
  MessageSquare,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Upload,
  User,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type {
  BubbleStyle,
  ContactItem,
  ConversationSummary,
  DeviceSessionBundle,
  Profile,
  UiTextScale,
  WallpaperConfig,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../lib/api';
import { toFriendlyErrorMessage } from '../lib/errorMessages';
import {
  applyCustomAppIcon,
  CHATWAVE_APP_ICONS,
  clearCustomPhotoIcon,
  getAppIconVariant,
  getCurrentAppIcon,
  loadCustomPhotoIcon,
  pinCustomPhotoIconToAndroid,
  processPhotoForAppIcon,
  resetCustomAppIcon,
  saveCustomPhotoIcon,
  type AppIconId,
  type AppIconVariant,
  type CustomIconShape,
  type CustomPhotoIconConfig,
} from '../lib/appIcon';
import { isNativeAndroid } from '../lib/capacitor';
import { rotateLocalDeviceKeys } from '../lib/e2ee';
import {
  DEFAULT_FONT_ID,
  FONT_PRESETS,
  getFontPreset,
  MULTILINGUAL_FONT_PREVIEW,
} from '../lib/fonts';
import { isNativeFirebaseReady, openNativeNotificationSettings } from '../lib/nativePush';
import {
  CHATWAVE_THEMES,
  DEFAULT_THEME_ID,
  THEME_CATEGORIES,
  type ChatWaveTheme,
  type ThemeCategory,
} from '../lib/themes';
import {
  isWebPushSupported,
  sendTestWebPushNotification,
  subscribeBrowserWebPush,
} from '../lib/webPush';
import { Avatar, ChatWaveLogo } from './BrandLogo';
import { ConfirmDialog } from './ConfirmDialog';
import { PWAInstallButton } from './PWAInstallButton';
import { WallpaperStudio } from './WallpaperStudio';

type SettingsSectionId =
  | 'account'
  | 'privacy'
  | 'contacts'
  | 'chats'
  | 'wallpapers'
  | 'themes'
  | 'fonts'
  | 'app_icon'
  | 'notifications'
  | 'storage'
  | 'about';

const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'account', label: 'Account & Profile', icon: User },
  { id: 'privacy', label: 'Privacy & Security', icon: Shield },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'chats', label: 'Chats', icon: MessageSquare },
  { id: 'wallpapers', label: 'Chat Wallpapers', icon: Sparkles },
  { id: 'themes', label: 'Themes & Appearance', icon: Palette },
  { id: 'fonts', label: 'Fonts & Text Size', icon: Type },
  { id: 'app_icon', label: 'App Icon', icon: Smartphone },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'storage', label: 'Storage & Data', icon: HardDrive },
  { id: 'about', label: 'About ChatWave', icon: Info },
];

function LauncherIconArtwork({
  variant,
  size = 48,
}: {
  variant: AppIconVariant;
  size?: number;
}) {
  const gradId = `cw-icon-grad-${variant.id}-${size}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 rounded-[24%] ${
        variant.borderLight ? 'border border-[var(--cw-border)]' : ''
      }`}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={variant.gradientFrom} />
          <stop offset="100%" stopColor={variant.gradientTo} />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill={`url(#${gradId})`} />
      <path
        d="M10 21.5C12.4 17.8 15.2 17.8 17.5 21.5C19.8 25.2 22.6 25.2 25 21.5C26.5 19.1 28.2 18.2 30 18.8"
        stroke={variant.primaryWaveColor}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 15.5C12.4 12.2 15.2 12.2 17.5 15.5C19.8 18.8 22.6 18.8 25 15.5"
        stroke={variant.secondaryWaveColor}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29" cy="25.5" r="2.5" fill={variant.dotColor} />
    </svg>
  );
}

function ThemeLivePreviewCard({ theme }: { theme: ChatWaveTheme }) {
  const t = theme.tokens;
  return (
    <div
      style={{
        backgroundColor: t.canvasBg,
        borderColor: t.border,
        backgroundImage: `radial-gradient(${t.canvasPatternColor} 1.25px, transparent 1.25px)`,
        backgroundSize: '18px 18px',
      }}
      className="rounded-2xl border overflow-hidden shadow-xs"
    >
      <div
        style={{
          background: theme.gradientHeader || t.surface,
          borderColor: t.border,
          color: t.text,
        }}
        className="px-3.5 py-2.5 border-b flex items-center justify-between"
      >
        <div className="flex items-center gap-2">
          <span
            style={{ backgroundColor: t.accent, color: t.onAccentText }}
            className="w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center"
          >
            R
          </span>
          <div>
            <p className="text-xs font-semibold">Rahul</p>
            <p className="text-[10px]" style={{ color: t.textMuted }}>
              Online
            </p>
          </div>
        </div>
        <span
          style={{ backgroundColor: t.accentSoft, color: t.accentText }}
          className="px-2 py-0.5 rounded-lg text-[10px] font-medium"
        >
          {theme.name}
        </span>
      </div>
      <div className="p-3 space-y-2">
        <div className="flex justify-start">
          <div
            style={{
              backgroundColor: t.recvBg,
              color: t.recvText,
              borderColor: t.recvBorder,
            }}
            className="px-3 py-1.5 rounded-xl rounded-bl-sm border text-xs max-w-[75%]"
          >
            Haan bhai! Naya theme mast lag raha hai 🌸
          </div>
        </div>
        <div className="flex justify-end">
          <div
            style={{ backgroundColor: t.sentBg, color: t.sentText }}
            className="px-3 py-1.5 rounded-xl rounded-br-sm text-xs max-w-[75%]"
          >
            Thank you! ChatWave feels super smooth now ✨
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsScreen({
  contacts = [],
  conversations = [],
  onWorkspaceChanged,
  onViewPhoto,
}: {
  contacts?: ContactItem[];
  conversations?: ConversationSummary[];
  onWorkspaceChanged?: () => void | Promise<void>;
  onViewPhoto?: (payload: {
    src: string | null | undefined;
    name: string;
    subtitle?: string;
    canEdit?: boolean;
    onUploadNew?: (file: File) => void;
    onRemovePhoto?: () => void;
  }) => void;
}) {
  const { profile, settings, configStatus, refreshProfile, signOut } = useAuth();
  const {
    resolvedDark,
    toggleDark,
    themeId,
    activeTheme,
    setThemeId,
    fontFamily,
    setFontFamily,
    fontSizePx,
    setFontSizePx,
    uiTextScale,
    setUiTextScale,
    bubbleStyle,
    setBubbleStyle,
    enterToSend,
    setEnterToSend,
    defaultWallpaper,
    setDefaultWallpaper,
    resetAppearanceToDefaults,
  } = useTheme();
  const navigate = useNavigate();

  const [activeSection, setActiveSection] = useState<SettingsSectionId>('account');
  const [displayName, setDisplayName] = useState(profile?.display_name || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [devices, setDevices] = useState<DeviceSessionBundle[]>([]);
  const [blocked, setBlocked] = useState<Array<{ blocked_id: string; profile?: Profile }>>([]);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [nativeFirebaseBundled, setNativeFirebaseBundled] = useState<boolean | null>(null);

  const [activeThemeCat, setActiveThemeCat] = useState<ThemeCategory>(activeTheme.category);
  const [previewThemeId, setPreviewThemeId] = useState<string>(themeId);
  const [savingAppearance, setSavingAppearance] = useState(false);

  const [activeAppIcon, setActiveAppIcon] = useState<AppIconId>('default');
  const [selectedAppIcon, setSelectedAppIcon] = useState<AppIconId>('default');
  const [appIconSupported, setAppIconSupported] = useState<boolean>(isNativeAndroid());
  const [applyingAppIcon, setApplyingAppIcon] = useState(false);
  const [appIconFeedback, setAppIconFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [customPhotoIcon, setCustomPhotoIcon] = useState<CustomPhotoIconConfig | null>(() =>
    loadCustomPhotoIcon()
  );
  const [customIconShape, setCustomIconShape] = useState<CustomIconShape>(
    () => loadCustomPhotoIcon()?.shape || 'rounded'
  );
  const [customIconLabel, setCustomIconLabel] = useState<string>(
    () => loadCustomPhotoIcon()?.label || 'ChatWave'
  );
  const [processingPhotoIcon, setProcessingPhotoIcon] = useState(false);

  const [storageStats, setStorageStats] = useState({ keys: 0, kb: 0 });

  const recomputeStorageStats = () => {
    try {
      let bytes = 0;
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i) || '';
        const v = localStorage.getItem(k) || '';
        bytes += (k.length + v.length) * 2;
      }
      setStorageStats({ keys: localStorage.length, kb: Math.max(1, Math.round(bytes / 1024)) });
    } catch {
      setStorageStats({ keys: 0, kb: 0 });
    }
  };

  useEffect(() => {
    setPreviewThemeId(themeId);
  }, [themeId]);

  useEffect(() => {
    recomputeStorageStats();
    if (profile) {
      setDisplayName(profile.display_name);
      setUsername(profile.username || '');
      setBio(profile.bio || '');
    }
    if (isNativeAndroid()) {
      isNativeFirebaseReady()
        .then(setNativeFirebaseBundled)
        .catch(() => setNativeFirebaseBundled(false));
    }
    getCurrentAppIcon()
      .then(({ icon, supported }) => {
        setActiveAppIcon(icon);
        setSelectedAppIcon(icon);
        setAppIconSupported(supported);
      })
      .catch(() => undefined);
    apiRequest<{ devices: DeviceSessionBundle[] }>('/api/keys/devices/me')
      .then((res) => setDevices(res.devices))
      .catch(() => undefined);
    apiRequest<{ blocked: Array<{ blocked_id: string; profile?: Profile }> }>('/api/contacts/blocked')
      .then((res) => setBlocked(res.blocked))
      .catch(() => undefined);
  }, [profile]);

  const previewTheme = useMemo(
    () => CHATWAVE_THEMES.find((t) => t.id === previewThemeId) || activeTheme,
    [previewThemeId, activeTheme]
  );

  const categoryThemes = useMemo(
    () => CHATWAVE_THEMES.filter((t) => t.category === activeThemeCat),
    [activeThemeCat]
  );

  const archivedConversations = useMemo(
    () => conversations.filter((c) => c.archived),
    [conversations]
  );

  if (!profile) return null;

  const updateSetting = async (patch: Record<string, unknown>, silent = false) => {
    try {
      await apiRequest('/api/profiles/me/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await refreshProfile();
    } catch (err) {
      if (!silent) {
        setStatusMsg(toFriendlyErrorMessage(err, 'Unable to save setting.'));
      }
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      await apiRequest('/api/profiles/me', {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: displayName.trim(),
          username: username.trim() || undefined,
          bio: bio.trim(),
        }),
      });
      await refreshProfile();
      setStatusMsg('Profile updated.');
    } catch (err) {
      setStatusMsg(toFriendlyErrorMessage(err, 'Failed to update profile.'));
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('bucket', 'avatars');
      const up = await apiRequest<{ url: string }>('/api/media/upload', { method: 'POST', body: fd });
      await apiRequest('/api/profiles/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatar_url: up.url }),
      });
      await refreshProfile();
      setStatusMsg('Profile photo updated.');
    } catch (err) {
      setStatusMsg(toFriendlyErrorMessage(err, 'Could not update profile photo.'));
    }
  };

  const removeAvatar = async () => {
    try {
      await apiRequest('/api/profiles/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatar_url: null }),
      });
      await refreshProfile();
      setStatusMsg('Profile photo removed.');
    } catch (err) {
      setStatusMsg(toFriendlyErrorMessage(err, 'Could not remove profile photo.'));
    }
  };

  const handleApplyTheme = async (targetId: string) => {
    setSavingAppearance(true);
    setThemeId(targetId);
    const chosen = CHATWAVE_THEMES.find((t) => t.id === targetId);
    await updateSetting(
      {
        theme_id: targetId,
        theme: chosen?.isDark ? 'dark' : 'light',
      },
      true
    );
    setSavingAppearance(false);
    setStatusMsg(`Applied "${chosen?.name || targetId}" theme.`);
  };

  const handleApplyTypography = async (next: {
    font_family?: string;
    font_size_px?: number;
    ui_text_scale?: UiTextScale;
    bubble_style?: BubbleStyle;
  }) => {
    if (next.font_family) setFontFamily(next.font_family);
    if (next.font_size_px !== undefined) setFontSizePx(next.font_size_px);
    if (next.ui_text_scale) setUiTextScale(next.ui_text_scale);
    if (next.bubble_style) setBubbleStyle(next.bubble_style);
    await updateSetting(next, true);
  };

  const handleApplyDefaultWallpaper = async (cfg: WallpaperConfig) => {
    setSavingAppearance(true);
    setDefaultWallpaper(cfg);
    await updateSetting({ default_wallpaper: cfg }, true);
    setSavingAppearance(false);
    setStatusMsg('Default chat wallpaper updated.');
  };

  const handleResetDefaultWallpaper = async () => {
    setSavingAppearance(true);
    const fallback = { kind: 'preset' as const, id: 'minimal_canvas', brightness: 100, overlayOpacity: 0 };
    setDefaultWallpaper(fallback);
    await updateSetting({ default_wallpaper: fallback }, true);
    setSavingAppearance(false);
  };

  const [testingPush, setTestingPush] = useState(false);

  const enableNotifications = async () => {
    try {
      const result = await subscribeBrowserWebPush();
      setStatusMsg(result.message);
    } catch (err) {
      setStatusMsg(toFriendlyErrorMessage(err, 'Notification setup failed.'));
    }
  };

  const handleTestBackgroundPush = async () => {
    setTestingPush(true);
    try {
      const result = await sendTestWebPushNotification();
      setStatusMsg(result.message);
    } catch (err) {
      setStatusMsg(toFriendlyErrorMessage(err, 'Test notification failed.'));
    } finally {
      setTestingPush(false);
    }
  };

  const handleApplyAppIcon = async () => {
    setApplyingAppIcon(true);
    setAppIconFeedback(null);
    try {
      const result = await applyCustomAppIcon(selectedAppIcon);
      setActiveAppIcon(result.icon);
      setSelectedAppIcon(result.icon);
      await updateSetting({ custom_app_icon: result.icon }, true);
      setAppIconFeedback({
        type: result.ok ? 'success' : 'error',
        text: result.message,
      });
    } finally {
      setApplyingAppIcon(false);
    }
  };

  const handleResetAppIcon = async () => {
    setApplyingAppIcon(true);
    setAppIconFeedback(null);
    try {
      const result = await resetCustomAppIcon();
      setActiveAppIcon(result.icon);
      setSelectedAppIcon(result.icon);
      await updateSetting({ custom_app_icon: result.icon }, true);
      setAppIconFeedback({
        type: result.ok ? 'success' : 'info',
        text: result.message,
      });
    } finally {
      setApplyingAppIcon(false);
    }
  };

  const handleSelectPhotoForIcon = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingPhotoIcon(true);
    setAppIconFeedback(null);
    try {
      const dataUrl = await processPhotoForAppIcon(file);
      const next: CustomPhotoIconConfig = {
        dataUrl,
        shape: customIconShape,
        label: customIconLabel.trim() || 'ChatWave',
      };
      setCustomPhotoIcon(next);
      saveCustomPhotoIcon(next);
      setAppIconFeedback({
        type: 'info',
        text: 'Photo loaded! Choose your preferred shape and tap "Add Photo Icon to Home Screen".',
      });
    } catch (err) {
      setAppIconFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process selected photo.',
      });
    } finally {
      setProcessingPhotoIcon(false);
    }
  };

  const handleCreateCustomPhotoIcon = async () => {
    if (!customPhotoIcon) return;
    setApplyingAppIcon(true);
    setAppIconFeedback(null);
    try {
      const next: CustomPhotoIconConfig = {
        dataUrl: customPhotoIcon.dataUrl,
        shape: customIconShape,
        label: customIconLabel.trim() || 'ChatWave',
      };
      setCustomPhotoIcon(next);
      const res = await pinCustomPhotoIconToAndroid(next);
      setAppIconFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setApplyingAppIcon(false);
    }
  };

  const handleClearCustomPhotoIcon = () => {
    clearCustomPhotoIcon();
    setCustomPhotoIcon(null);
    setCustomIconLabel('ChatWave');
    setAppIconFeedback({ type: 'info', text: 'Custom photo icon removed.' });
  };

  const selectedIconVariant = getAppIconVariant(selectedAppIcon);
  const activeIconVariant = getAppIconVariant(activeAppIcon);
  const previewFontPreset = getFontPreset(fontFamily);

  return (
    <div className="flex-1 h-full flex flex-col lg:flex-row overflow-hidden bg-[var(--cw-bg)]">
      {/* Left Navigation Index (Desktop) / Horizontal Scroll Tabs (Mobile) */}
      <aside className="lg:w-68 shrink-0 bg-[var(--cw-surface)] border-b lg:border-b-0 lg:border-r border-[var(--cw-border)] flex flex-col">
        <div className="p-4 border-b border-[var(--cw-border)] flex items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-xl font-bold text-[var(--cw-text)]">Settings</h1>
            <p className="text-[11px] text-[var(--cw-text-muted)]">
              Personalize ChatWave
            </p>
          </div>
          <div className="flex items-center gap-2">
            <PWAInstallButton variant="icon" showFallbackGuide />
            <button
              type="button"
              onClick={() => {
                toggleDark();
                void updateSetting({ theme: resolvedDark ? 'light' : 'dark' }, true);
              }}
              title={resolvedDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] text-xs font-medium text-[var(--cw-text)] inline-flex items-center gap-1.5"
            >
              {resolvedDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{resolvedDark ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>

        <nav className="flex lg:flex-col overflow-x-auto lg:overflow-y-auto p-2 gap-1 no-scrollbar">
          {SETTINGS_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => {
                  setActiveSection(sec.id);
                  setStatusMsg(null);
                }}
                className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-[var(--cw-nav-active)] text-[var(--cw-nav-active-text)] font-semibold'
                    : 'text-[var(--cw-text-muted)] hover:bg-[var(--cw-surface-hover)] hover:text-[var(--cw-text)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Active Settings Pane */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-3xl mx-auto space-y-5 pb-20">
          {statusMsg && (
            <div
              style={{
                backgroundColor: 'var(--cw-accent-soft)',
                color: 'var(--cw-accent-text)',
              }}
              className="p-3 rounded-xl border border-[var(--cw-border)] text-xs font-medium"
            >
              {statusMsg}
            </div>
          )}

          {/* 1. Account & Profile */}
          {activeSection === 'account' && (
            <div className="space-y-4">
              <PWAInstallButton variant="card" showUnavailableNotice showFallbackGuide />
              <form
                onSubmit={saveProfile}
                className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-5"
              >
              <div className="flex flex-wrap items-center gap-4">
                <Avatar
                  src={profile.avatar_url}
                  name={profile.display_name}
                  size="xl"
                  onClick={() =>
                    onViewPhoto?.({
                      src: profile.avatar_url,
                      name: profile.display_name,
                      subtitle: profile.phone_number || (profile.username ? `@${profile.username}` : undefined),
                      canEdit: true,
                      onUploadNew: (file) => void uploadAvatar(file),
                      onRemovePhoto: () => void removeAvatar(),
                    })
                  }
                />
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold cursor-pointer">
                      <Camera className="w-3.5 h-3.5" /> Change Photo
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void uploadAvatar(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {profile.avatar_url && (
                      <button
                        type="button"
                        onClick={() => void removeAvatar()}
                        className="min-h-[38px] px-3 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-red-500 hover:bg-red-500/10"
                      >
                        Remove Photo
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[var(--cw-text-muted)]">
                    Tap your photo to preview full-screen. {profile.phone_number ? `Phone: ${profile.phone_number}` : ''}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                    className="w-full h-11 px-3.5 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                    Username
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) =>
                      setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                    }
                    placeholder="rahul_sharma"
                    className="w-full h-11 px-3.5 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                  About / Bio
                </label>
                <input
                  type="text"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-sm text-[var(--cw-text)]"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-sm font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Profile'}
              </button>
              </form>
            </div>
          )}

          {/* 2. Privacy & Security */}
          {activeSection === 'privacy' && (
            <div className="space-y-5">
              <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-4">
                <h2 className="font-display font-bold flex items-center gap-2 text-base text-[var(--cw-text)]">
                  <Shield className="w-4 h-4 text-[var(--cw-accent)]" /> Privacy Controls
                </h2>
                <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
                  <span>Read receipts (blue checkmarks)</span>
                  <input
                    type="checkbox"
                    checked={settings?.read_receipts ?? true}
                    onChange={(e) => void updateSetting({ read_receipts: e.target.checked })}
                    className="accent-[var(--cw-accent)] h-4 w-4"
                  />
                </label>

                <div className="flex items-center justify-between text-sm text-[var(--cw-text)] gap-3">
                  <span>Profile photo visibility</span>
                  <select
                    value={settings?.profile_photo_visibility || 'everyone'}
                    onChange={(e) =>
                      void updateSetting({ profile_photo_visibility: e.target.value })
                    }
                    className="h-9 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-xs text-[var(--cw-text)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">My Contacts</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <div className="flex items-center justify-between text-sm text-[var(--cw-text)] gap-3">
                  <span>Last seen visibility</span>
                  <select
                    value={settings?.last_seen_visibility || 'contacts'}
                    onChange={(e) => void updateSetting({ last_seen_visibility: e.target.value })}
                    className="h-9 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-xs text-[var(--cw-text)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">My Contacts</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <div className="flex items-center justify-between text-sm text-[var(--cw-text)] gap-3">
                  <span>Status default visibility</span>
                  <select
                    value={settings?.status_privacy || 'contacts'}
                    onChange={(e) => void updateSetting({ status_privacy: e.target.value })}
                    className="h-9 px-3 rounded-xl border border-[var(--cw-input-border)] bg-[var(--cw-input-bg)] text-xs text-[var(--cw-text)]"
                  >
                    <option value="contacts">My Contacts</option>
                    <option value="except">My Contacts Except...</option>
                    <option value="only">Only Share With...</option>
                  </select>
                </div>

                {blocked.length > 0 && (
                  <div className="pt-3 border-t border-[var(--cw-border)] space-y-2">
                    <p className="text-xs font-semibold text-[var(--cw-text-muted)]">
                      Blocked Users ({blocked.length})
                    </p>
                    {blocked.map((b) => (
                      <div key={b.blocked_id} className="flex items-center justify-between text-xs">
                        <span className="text-[var(--cw-text)]">
                          {b.profile?.display_name || b.blocked_id}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/contacts/block/${b.blocked_id}`, {
                              method: 'DELETE',
                            });
                            setBlocked((prev) =>
                              prev.filter((x) => x.blocked_id !== b.blocked_id)
                            );
                          }}
                          className="text-[var(--cw-accent-text)] font-medium hover:underline"
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display font-bold flex items-center gap-2 text-base text-[var(--cw-text)]">
                    <KeyRound className="w-4 h-4 text-[var(--cw-accent)]" /> Device Encryption Keys
                  </h2>
                  <button
                    type="button"
                    onClick={async () => {
                      await rotateLocalDeviceKeys(
                        profile.id,
                        isNativeAndroid() ? 'android' : 'web'
                      );
                      const res = await apiRequest<{ devices: DeviceSessionBundle[] }>(
                        '/api/keys/devices/me'
                      );
                      setDevices(res.devices);
                      setStatusMsg('Device encryption keys rotated locally.');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cw-accent-text)]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Rotate Keys
                  </button>
                </div>
                {devices.map((d) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] text-xs space-y-1"
                  >
                    <div className="flex justify-between font-medium text-[var(--cw-text)]">
                      <span>
                        {d.device_name} ({d.platform})
                      </span>
                      <span className="font-mono text-[var(--cw-text-muted)]">
                        {d.device_id.slice(0, 12)}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-[var(--cw-text-muted)] truncate">
                      PubKey: {d.identity_public_key}
                    </p>
                  </div>
                ))}
              </section>
            </div>
          )}

          {/* 3. Contacts */}
          {activeSection === 'contacts' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-base text-[var(--cw-text)] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[var(--cw-accent)]" /> Contacts &amp; Custom Names
                  </h2>
                  <p className="text-xs text-[var(--cw-text-muted)] mt-0.5">
                    Custom contact names are private to your device and account.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/contacts')}
                  className="min-h-[40px] px-4 rounded-xl bg-[var(--cw-accent)] text-[var(--cw-on-accent)] text-xs font-semibold"
                >
                  Open Contacts
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-4 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
                  <p className="text-2xl font-display font-bold text-[var(--cw-text)] font-mono tabular-nums">
                    {contacts.length}
                  </p>
                  <p className="text-xs text-[var(--cw-text-muted)]">Saved contacts</p>
                </div>
                <div className="p-4 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
                  <p className="text-2xl font-display font-bold text-[var(--cw-accent)] font-mono tabular-nums">
                    {contacts.filter((c) => Boolean(c.contact_user_id)).length}
                  </p>
                  <p className="text-xs text-[var(--cw-text-muted)]">On ChatWave</p>
                </div>
              </div>
            </section>
          )}

          {/* 4. Chats */}
          {activeSection === 'chats' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-5">
              <h2 className="font-display font-bold text-base text-[var(--cw-text)] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[var(--cw-accent)]" /> Chat Preferences
              </h2>

              <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
                <div>
                  <p className="font-medium">Enter key sends message</p>
                  <p className="text-xs text-[var(--cw-text-muted)]">
                    Pressing Enter/Send on keyboard submits messages instantly
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={enterToSend}
                  onChange={(e) => {
                    setEnterToSend(e.target.checked);
                    void updateSetting({ enter_to_send: e.target.checked }, true);
                  }}
                  className="accent-[var(--cw-accent)] h-4 w-4"
                />
              </label>

              <div className="pt-3 border-t border-[var(--cw-border)] space-y-2.5">
                <h3 className="text-xs font-semibold text-[var(--cw-text)] flex items-center gap-1.5">
                  <Archive className="w-3.5 h-3.5 text-[var(--cw-accent)]" />
                  Archived Chats ({archivedConversations.length})
                </h3>
                {archivedConversations.length === 0 ? (
                  <p className="text-xs text-[var(--cw-text-muted)]">No archived conversations.</p>
                ) : (
                  <div className="divide-y divide-[var(--cw-border)] border border-[var(--cw-border)] rounded-xl">
                    {archivedConversations.map((c) => {
                      const label =
                        c.type === 'group' ? c.group?.name || 'Group' : c.peer?.display_name || 'Chat';
                      return (
                        <div key={c.id} className="px-3 py-2.5 flex items-center justify-between">
                          <span className="text-xs font-medium text-[var(--cw-text)]">{label}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/conversations/${c.id}/meta`, {
                                method: 'PATCH',
                                body: JSON.stringify({ archived: false }),
                              });
                              await onWorkspaceChanged?.();
                            }}
                            className="text-xs font-semibold text-[var(--cw-accent-text)]"
                          >
                            Unarchive
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] text-xs text-[var(--cw-text-muted)] space-y-1">
                <p className="font-semibold text-[var(--cw-text)]">How Clear &amp; Delete Chat Work</p>
                <p>• Clear Chat removes messages for your view only while keeping the contact and conversation open.</p>
                <p>• Delete Chat for Me clears your messages and hides the thread until you message again or receive a new message.</p>
              </div>
            </section>
          )}

          {/* 5. Chat Wallpapers */}
          {activeSection === 'wallpapers' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6">
              <WallpaperStudio
                initialConfig={defaultWallpaper}
                title="Default Chat Wallpaper"
                subtitle="Applies across all chats unless overridden for an individual conversation."
                saving={savingAppearance}
                onApply={handleApplyDefaultWallpaper}
                onReset={handleResetDefaultWallpaper}
              />
            </section>
          )}

          {/* 6. Themes & Appearance (35 Curated Themes in 5 Categories) */}
          {activeSection === 'themes' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-base text-[var(--cw-text)] flex items-center gap-2">
                    <Palette className="w-4 h-4 text-[var(--cw-accent)]" /> Themes &amp; Appearance
                  </h2>
                  <p className="text-xs text-[var(--cw-text-muted)] mt-0.5">
                    {CHATWAVE_THEMES.length} curated themes across 5 aesthetic collections
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewThemeId(DEFAULT_THEME_ID);
                    void handleApplyTheme(DEFAULT_THEME_ID);
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text-muted)] hover:text-[var(--cw-text)] inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Theme
                </button>
              </div>

              <ThemeLivePreviewCard theme={previewTheme} />

              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
                <div>
                  <p className="text-xs font-semibold text-[var(--cw-text)]">
                    Selected: {previewTheme.name}
                  </p>
                  <p className="text-[11px] text-[var(--cw-text-muted)]">
                    {previewTheme.isDark ? 'Dark palette' : 'Light palette'} · {previewTheme.id === themeId ? 'Currently Active' : 'Ready to apply'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingAppearance || previewTheme.id === themeId}
                  onClick={() => void handleApplyTheme(previewTheme.id)}
                  className="min-h-[38px] px-4 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold disabled:opacity-45"
                >
                  {previewTheme.id === themeId ? 'Applied' : 'Apply Theme'}
                </button>
              </div>

              {/* 5 Category Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {THEME_CATEGORIES.map((cat) => {
                  const active = activeThemeCat === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveThemeCat(cat.id)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-medium whitespace-nowrap border transition-colors ${
                        active
                          ? 'bg-[var(--cw-accent)] text-[var(--cw-on-accent)] border-transparent'
                          : 'bg-[var(--cw-surface-2)] text-[var(--cw-text-muted)] border-[var(--cw-border)] hover:text-[var(--cw-text)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {categoryThemes.map((item) => {
                  const isSelected = previewThemeId === item.id;
                  const isActive = themeId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPreviewThemeId(item.id)}
                      className={`relative p-3 rounded-2xl border text-left transition-all ${
                        isSelected
                          ? 'border-[var(--cw-accent)] ring-2 ring-[var(--cw-accent)]/30 bg-[var(--cw-surface-2)]'
                          : 'border-[var(--cw-border)] bg-[var(--cw-surface)] hover:bg-[var(--cw-surface-hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-2">
                        <span
                          className="w-5 h-5 rounded-full border border-black/10"
                          style={{ backgroundColor: item.tokens.bg }}
                        />
                        <span
                          className="w-5 h-5 rounded-full border border-black/10"
                          style={{ backgroundColor: item.tokens.accent }}
                        />
                        <span
                          className="w-5 h-5 rounded-full border border-black/10"
                          style={{ backgroundColor: item.tokens.sentBg }}
                        />
                        {isActive && (
                          <span
                            style={{
                              backgroundColor: 'var(--cw-accent)',
                              color: 'var(--cw-on-accent)',
                            }}
                            className="ml-auto w-5 h-5 rounded-full flex items-center justify-center"
                          >
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold truncate text-[var(--cw-text)]">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-[var(--cw-text-muted)] truncate">
                        {item.isDark ? 'Dark theme' : 'Light theme'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 7. Fonts & Text Size */}
          {activeSection === 'fonts' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-base text-[var(--cw-text)] flex items-center gap-2">
                    <Type className="w-4 h-4 text-[var(--cw-accent)]" /> Fonts &amp; Text Size
                  </h2>
                  <p className="text-xs text-[var(--cw-text-muted)]">
                    Includes Devanagari support for Hindi, Hinglish &amp; English chat readability
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleApplyTypography({
                      font_family: DEFAULT_FONT_ID,
                      font_size_px: 15,
                      ui_text_scale: 'normal',
                      bubble_style: 'rounded',
                    })
                  }
                  className="min-h-[38px] px-3 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text-muted)] inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Typography
                </button>
              </div>

              {/* Live Bilingual Typography Preview */}
              <div className="p-4 rounded-2xl bg-[var(--cw-canvas-bg)] border border-[var(--cw-border)] space-y-2">
                <p className="text-[11px] font-semibold text-[var(--cw-text-muted)]">
                  Live Preview ({previewFontPreset.name} · {fontSizePx}px)
                </p>
                <div
                  style={{
                    backgroundColor: 'var(--cw-sent-bg)',
                    color: 'var(--cw-sent-text)',
                    fontFamily: previewFontPreset.sansStack,
                    fontSize: `${fontSizePx}px`,
                  }}
                  className="cw-bubble-radius rounded-br-sm px-4 py-2.5 max-w-md shadow-xs"
                >
                  {MULTILINGUAL_FONT_PREVIEW}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {FONT_PRESETS.map((preset) => {
                  const selected = fontFamily === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => void handleApplyTypography({ font_family: preset.id })}
                      className={`p-3.5 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[var(--cw-accent)] bg-[var(--cw-accent-soft)]'
                          : 'border-[var(--cw-border)] bg-[var(--cw-surface-2)] hover:bg-[var(--cw-surface-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p
                          style={{ fontFamily: preset.displayStack }}
                          className="text-sm font-semibold text-[var(--cw-text)]"
                        >
                          {preset.name}
                        </p>
                        <span className="text-[10px] text-[var(--cw-text-muted)]">
                          {preset.categoryLabel}
                        </span>
                      </div>
                      <p
                        style={{ fontFamily: preset.sansStack }}
                        className="text-xs text-[var(--cw-text-muted)] mt-1"
                      >
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[var(--cw-border)]">
                <label className="space-y-1.5 text-xs">
                  <div className="flex justify-between font-medium text-[var(--cw-text)]">
                    <span>Message Font Size</span>
                    <span className="font-mono tabular-nums">{fontSizePx}px</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={22}
                    step={1}
                    value={fontSizePx}
                    onChange={(e) =>
                      void handleApplyTypography({ font_size_px: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--cw-accent)]"
                  />
                </label>

                <div className="space-y-1.5 text-xs">
                  <span className="block font-medium text-[var(--cw-text)]">UI Text Scale</span>
                  <div className="flex gap-1">
                    {(['compact', 'normal', 'large'] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => void handleApplyTypography({ ui_text_scale: sc })}
                        className={`flex-1 py-1.5 rounded-lg capitalize border text-xs ${
                          uiTextScale === sc
                            ? 'bg-[var(--cw-accent)] text-[var(--cw-on-accent)] border-transparent'
                            : 'bg-[var(--cw-surface-2)] text-[var(--cw-text)] border-[var(--cw-border)]'
                        }`}
                      >
                        {sc}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 text-xs">
                  <span className="block font-medium text-[var(--cw-text)]">Bubble Corners</span>
                  <div className="flex gap-1">
                    {(['rounded', 'soft', 'sharp'] as const).map((bs) => (
                      <button
                        key={bs}
                        type="button"
                        onClick={() => void handleApplyTypography({ bubble_style: bs })}
                        className={`flex-1 py-1.5 rounded-lg capitalize border text-xs ${
                          bubbleStyle === bs
                            ? 'bg-[var(--cw-accent)] text-[var(--cw-on-accent)] border-transparent'
                            : 'bg-[var(--cw-surface-2)] text-[var(--cw-text)] border-[var(--cw-border)]'
                        }`}
                      >
                        {bs}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 8. Custom Android App Icon (8 Variants) */}
          {activeSection === 'app_icon' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold flex items-center gap-2 text-base text-[var(--cw-text)]">
                    <Smartphone className="w-4 h-4 text-[var(--cw-accent)]" /> App Icon
                  </h2>
                  <p className="text-xs text-[var(--cw-text-muted)] mt-0.5">
                    {isNativeAndroid()
                      ? appIconSupported
                        ? `Current launcher icon: ${activeIconVariant.name}`
                        : 'Launcher icon switching may be restricted on this custom Android ROM.'
                      : 'Preview all 8 ChatWave launcher icon styles. Dynamic launcher switching runs natively on Android devices.'}
                  </p>
                </div>
                {activeAppIcon !== 'default' && (
                  <button
                    type="button"
                    onClick={() => void handleResetAppIcon()}
                    disabled={applyingAppIcon || !isNativeAndroid()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--cw-border)] text-xs font-medium disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset to Default
                  </button>
                )}
              </div>

              {appIconFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    appIconFeedback.type === 'success'
                      ? 'bg-[var(--cw-accent-soft)] border-[var(--cw-border)] text-[var(--cw-accent-text)]'
                      : appIconFeedback.type === 'error'
                        ? 'bg-red-500/10 border-red-500/30 text-red-500'
                        : 'bg-[var(--cw-surface-2)] border-[var(--cw-border)] text-[var(--cw-text)]'
                  }`}
                >
                  {appIconFeedback.text}
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
                <div className="flex items-center gap-4">
                  <div className="flex flex-col items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--cw-surface)] border border-[var(--cw-border)]">
                    <LauncherIconArtwork variant={selectedIconVariant} size={52} />
                    <span className="text-[11px] font-medium text-[var(--cw-text)]">ChatWave</span>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[var(--cw-text)]">
                      {selectedIconVariant.name}
                    </p>
                    <p className="text-xs text-[var(--cw-text-muted)]">
                      {selectedIconVariant.subtitle}
                    </p>
                    <p className="text-[11px] font-medium text-[var(--cw-accent-text)]">
                      {selectedAppIcon === activeAppIcon
                        ? isNativeAndroid()
                          ? 'Currently active on device'
                          : 'Selected preview'
                        : 'Ready to apply'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleResetAppIcon()}
                    disabled={
                      applyingAppIcon ||
                      (!isNativeAndroid() && selectedAppIcon === 'default') ||
                      (isNativeAndroid() &&
                        activeAppIcon === 'default' &&
                        selectedAppIcon === 'default')
                    }
                    className="px-3.5 h-9 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)] disabled:opacity-45"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApplyAppIcon()}
                    disabled={
                      applyingAppIcon || !isNativeAndroid() || selectedAppIcon === activeAppIcon
                    }
                    className="px-4 h-9 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold disabled:opacity-50"
                  >
                    {applyingAppIcon ? 'Applying...' : 'Apply Icon'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {CHATWAVE_APP_ICONS.map((variant) => {
                  const isSelected = selectedAppIcon === variant.id;
                  const isActive = activeAppIcon === variant.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => {
                        setSelectedAppIcon(variant.id);
                        setAppIconFeedback(null);
                      }}
                      className={`relative flex flex-col items-center gap-2 p-3.5 rounded-xl border text-center transition-colors ${
                        isSelected
                          ? 'border-[var(--cw-accent)] bg-[var(--cw-accent-soft)] ring-2 ring-[var(--cw-accent)]/30'
                          : 'border-[var(--cw-border)] bg-[var(--cw-surface-2)] hover:bg-[var(--cw-surface-hover)]'
                      }`}
                    >
                      {isActive && (
                        <span
                          style={{
                            backgroundColor: 'var(--cw-accent)',
                            color: 'var(--cw-on-accent)',
                          }}
                          className="absolute top-2 right-2 inline-flex items-center justify-center w-5 h-5 rounded-full"
                        >
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                      <LauncherIconArtwork variant={variant} size={44} />
                      <div className="min-w-0 w-full">
                        <p className="text-xs font-semibold truncate text-[var(--cw-text)]">
                          {variant.name}
                        </p>
                        <p className="text-[11px] text-[var(--cw-text-muted)] truncate">
                          {variant.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Custom Photo Icon Maker from Phone / Files */}
              <div className="pt-4 border-t border-[var(--cw-border)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display font-bold text-sm text-[var(--cw-text)]">
                      Use Your Own Photo as App Icon
                    </h3>
                    <p className="text-xs text-[var(--cw-text-muted)] mt-0.5">
                      Pick any image from your phone or files to create a custom ChatWave Home Screen icon.
                    </p>
                  </div>
                  <label className="cursor-pointer inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[var(--cw-accent-soft)] text-[var(--cw-accent-text)] text-xs font-semibold">
                    <Upload className="w-3.5 h-3.5" />
                    {processingPhotoIcon ? 'Loading...' : 'Choose Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={processingPhotoIcon}
                      onChange={handleSelectPhotoForIcon}
                      className="hidden"
                    />
                  </label>
                </div>

                {customPhotoIcon && (
                  <div className="p-4 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <div className="flex flex-col items-center gap-1.5 px-4 py-3 rounded-xl bg-[var(--cw-surface)] border border-[var(--cw-border)] shrink-0">
                        <img
                          src={customPhotoIcon.dataUrl}
                          alt="Custom app icon preview"
                          className={`w-14 h-14 object-cover border border-[var(--cw-border)] ${
                            customIconShape === 'circle'
                              ? 'rounded-full'
                              : customIconShape === 'squircle'
                                ? 'rounded-[32%]'
                                : 'rounded-[22%]'
                          }`}
                        />
                        <span className="text-[11px] font-medium text-[var(--cw-text)] max-w-[84px] truncate">
                          {customIconLabel.trim() || 'ChatWave'}
                        </span>
                      </div>

                      <div className="flex-1 space-y-3 min-w-0">
                        <div>
                          <span className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                            Icon Shape
                          </span>
                          <div className="flex gap-1.5">
                            {(['rounded', 'squircle', 'circle'] as const).map((sh) => (
                              <button
                                key={sh}
                                type="button"
                                onClick={() => {
                                  setCustomIconShape(sh);
                                  const updated = {
                                    ...customPhotoIcon,
                                    shape: sh,
                                    label: customIconLabel.trim() || 'ChatWave',
                                  };
                                  setCustomPhotoIcon(updated);
                                  saveCustomPhotoIcon(updated);
                                }}
                                className={`flex-1 py-1.5 rounded-lg capitalize border text-xs ${
                                  customIconShape === sh
                                    ? 'bg-[var(--cw-accent)] text-[var(--cw-on-accent)] border-transparent font-semibold'
                                    : 'bg-[var(--cw-surface)] text-[var(--cw-text)] border-[var(--cw-border)]'
                                }`}
                              >
                                {sh}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-[var(--cw-text)] mb-1">
                            Home Screen Label
                          </label>
                          <input
                            type="text"
                            maxLength={24}
                            value={customIconLabel}
                            onChange={(e) => setCustomIconLabel(e.target.value)}
                            placeholder="ChatWave"
                            className="w-full h-9 px-3 rounded-lg bg-[var(--cw-input-bg)] border border-[var(--cw-input-border)] text-xs text-[var(--cw-text)]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleClearCustomPhotoIcon}
                        className="px-3.5 h-9 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text-muted)]"
                      >
                        Remove Photo
                      </button>
                      <button
                        type="button"
                        disabled={applyingAppIcon}
                        onClick={() => void handleCreateCustomPhotoIcon()}
                        className="px-4 h-9 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold disabled:opacity-50"
                      >
                        {isNativeAndroid() ? 'Add Photo Icon to Home Screen' : 'Save Custom Photo Icon'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 9. Notifications */}
          {activeSection === 'notifications' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold flex items-center gap-2 text-base text-[var(--cw-text)]">
                    <Bell className="w-4 h-4 text-[var(--cw-accent)]" /> Notifications
                  </h2>
                  <p className="text-xs text-[var(--cw-text-muted)] mt-0.5">
                    {isNativeAndroid()
                      ? configStatus?.fcmConfigured && nativeFirebaseBundled !== false
                        ? 'Background push notifications are active on this device.'
                        : 'Enable push notifications to receive message alerts when the app is closed.'
                      : !configStatus?.webPushConfigured
                        ? 'Server VAPID keys are missing in production; only in-app alerts are active.'
                        : isWebPushSupported() && Notification.permission === 'granted'
                          ? 'Background notifications are allowed. Messages alert you even when the app is closed.'
                          : isWebPushSupported() && Notification.permission === 'denied'
                            ? 'Notifications are blocked in your browser/app site settings. Allow Notifications to receive alerts when closed.'
                            : 'Tap Enable Notifications to receive alerts when ChatWave is closed or your phone is locked.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isNativeAndroid() && (
                    <button
                      type="button"
                      onClick={() => void openNativeNotificationSettings()}
                      className="px-3 py-2 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text)]"
                    >
                      Sound &amp; Channel Settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void enableNotifications()}
                    disabled={!isNativeAndroid() && Boolean(configStatus && !configStatus.webPushConfigured)}
                    style={{
                      backgroundColor: 'var(--cw-accent)',
                      color: 'var(--cw-on-accent)',
                    }}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
                  >
                    {!isNativeAndroid() && isWebPushSupported() && Notification.permission === 'granted'
                      ? 'Sync Push Device'
                      : 'Enable Notifications'}
                  </button>
                  {!isNativeAndroid() && isWebPushSupported() && Notification.permission === 'granted' && (
                    <button
                      type="button"
                      disabled={testingPush}
                      onClick={() => void handleTestBackgroundPush()}
                      className="px-3 py-2 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] text-xs font-medium text-[var(--cw-text)] disabled:opacity-50"
                    >
                      {testingPush ? 'Sending...' : 'Test Notification'}
                    </button>
                  )}
                </div>
              </div>

              <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
                <span>Direct message alerts</span>
                <input
                  type="checkbox"
                  checked={settings?.notify_messages ?? true}
                  onChange={(e) => void updateSetting({ notify_messages: e.target.checked })}
                  className="accent-[var(--cw-accent)] h-4 w-4"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
                <span>Group message alerts</span>
                <input
                  type="checkbox"
                  checked={settings?.notify_groups ?? true}
                  onChange={(e) => void updateSetting({ notify_groups: e.target.checked })}
                  className="accent-[var(--cw-accent)] h-4 w-4"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
                <span>Incoming call alerts</span>
                <input
                  type="checkbox"
                  checked={settings?.notify_calls ?? true}
                  onChange={(e) => void updateSetting({ notify_calls: e.target.checked })}
                  className="accent-[var(--cw-accent)] h-4 w-4"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-[var(--cw-text)]">
                <span>Show message preview in notifications</span>
                <input
                  type="checkbox"
                  checked={settings?.notify_preview ?? true}
                  onChange={(e) => void updateSetting({ notify_preview: e.target.checked })}
                  className="accent-[var(--cw-accent)] h-4 w-4"
                />
              </label>
            </section>
          )}

          {/* 10. Storage & Data */}
          {activeSection === 'storage' && (
            <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="font-display font-bold flex items-center gap-2 text-base text-[var(--cw-text)]">
                <Database className="w-4 h-4 text-[var(--cw-accent)]" /> Storage &amp; Data
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
                  <p className="text-lg font-display font-bold font-mono text-[var(--cw-text)]">
                    {storageStats.kb} KB
                  </p>
                  <p className="text-xs text-[var(--cw-text-muted)]">Local app preferences</p>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
                  <p className="text-lg font-display font-bold font-mono text-[var(--cw-text)]">
                    {conversations.length}
                  </p>
                  <p className="text-xs text-[var(--cw-text-muted)]">Active threads</p>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)]">
                  <p className="text-lg font-display font-bold font-mono text-[var(--cw-text)]">
                    {devices.length}
                  </p>
                  <p className="text-xs text-[var(--cw-text-muted)]">Registered devices</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      localStorage.removeItem(`cw_last_sync:${profile.id}`);
                    } catch {
                      // ignore
                    }
                    recomputeStorageStats();
                    void onWorkspaceChanged?.();
                    setStatusMsg('Sync cursor refreshed and workspace reloaded.');
                  }}
                  className="min-h-[40px] px-4 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] text-xs font-medium text-[var(--cw-text)]"
                >
                  Refresh Message Sync Cache
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAppearanceToDefaults();
                    recomputeStorageStats();
                    setStatusMsg('Appearance preferences reset to defaults.');
                  }}
                  className="min-h-[40px] px-4 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] text-xs font-medium text-[var(--cw-text)]"
                >
                  Reset Theme &amp; Font Defaults
                </button>
              </div>
            </section>
          )}

          {/* 11. About ChatWave + Account Session */}
          {activeSection === 'about' && (
            <div className="space-y-4">
              <section className="bg-[var(--cw-surface)] border border-[var(--cw-border)] rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-3.5">
                  <ChatWaveLogo size={46} />
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--cw-text)]">
                      ChatWave Messenger
                    </h2>
                    <p className="text-xs text-[var(--cw-text-muted)]">
                      Private end-to-end encrypted messaging for {isNativeAndroid() ? 'Android' : 'Web'}
                    </p>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-[var(--cw-text-muted)]">
                  ChatWave combines fast private messaging, voice and video calling, custom themes, chat wallpapers, Devanagari-ready typography, and private contact naming.
                </p>
                <PWAInstallButton variant="card" showUnavailableNotice />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="min-h-[40px] px-4 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] text-xs font-medium text-[var(--cw-text)] inline-flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="min-h-[40px] px-4 rounded-xl text-red-500 border border-red-500/30 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Account
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete your ChatWave account?"
        description="This permanently deletes your profile, contacts, and device keys from ChatWave. This cannot be undone."
        confirmLabel="Delete Account Permanently"
        destructive
        busy={deletingAccount}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setDeletingAccount(true);
          try {
            await apiRequest('/api/profiles/me', { method: 'DELETE' });
            await signOut();
          } finally {
            setDeletingAccount(false);
          }
        }}
      />
    </div>
  );
}
