import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  Shield,
  Sun,
  Trash2,
} from 'lucide-react';
import type { DeviceSessionBundle, Profile } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../lib/api';
import { isNativeAndroid } from '../lib/capacitor';
import { rotateLocalDeviceKeys } from '../lib/e2ee';
import { isNativeFirebaseReady, openNativeNotificationSettings } from '../lib/nativePush';
import { subscribeBrowserWebPush } from '../lib/webPush';
import { Avatar } from './BrandLogo';

export function SettingsScreen() {
  const { profile, settings, configStatus, refreshProfile, signOut } = useAuth();
  const { resolvedDark, toggleDark } = useTheme();

  const [displayName, setDisplayName] = useState(profile?.display_name || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [devices, setDevices] = useState<DeviceSessionBundle[]>([]);
  const [blocked, setBlocked] = useState<Array<{ blocked_id: string; profile?: Profile }>>([]);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [nativeFirebaseBundled, setNativeFirebaseBundled] = useState<boolean | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name);
      setUsername(profile.username || '');
      setBio(profile.bio || '');
    }
    if (isNativeAndroid()) {
      isNativeFirebaseReady().then(setNativeFirebaseBundled).catch(() => setNativeFirebaseBundled(false));
    }
    apiRequest<{ devices: DeviceSessionBundle[] }>('/api/keys/devices/me')
      .then((res) => setDevices(res.devices))
      .catch(() => undefined);
    apiRequest<{ blocked: Array<{ blocked_id: string; profile?: Profile }> }>('/api/contacts/blocked')
      .then((res) => setBlocked(res.blocked))
      .catch(() => undefined);
  }, [profile]);

  if (!profile) return null;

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
      setStatusMsg(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file: File) => {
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
  };

  const updateSetting = async (patch: Record<string, unknown>) => {
    await apiRequest('/api/profiles/me/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await refreshProfile();
  };

  const enableNotifications = async () => {
    try {
      const result = await subscribeBrowserWebPush();
      setStatusMsg(result.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Web Push setup failed.');
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-6 pb-16">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-2xl font-bold">Settings & Privacy</h1>
          <button
            onClick={toggleDark}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            {resolvedDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {resolvedDark ? 'Light Mode' : 'Dark Mode'}
          </button>
        </div>

        {statusMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
            {statusMsg}
          </div>
        )}

        {/* Profile */}
        <form
          onSubmit={saveProfile}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-4">
            <Avatar src={profile.avatar_url} name={profile.display_name} size="xl" />
            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium cursor-pointer">
                <Camera className="w-3.5 h-3.5" /> Change Photo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadAvatar(f);
                  }}
                />
              </label>
              <p className="text-xs font-mono text-slate-500">ID: {profile.id.slice(0, 12)}...</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                placeholder="alex_chen"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">About / Bio</label>
            <input
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </form>

        {/* Privacy */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-bold flex items-center gap-2 text-base">
            <Shield className="w-4 h-4 text-emerald-600" /> Privacy
          </h2>
          <label className="flex items-center justify-between text-sm">
            <span>Read receipts</span>
            <input
              type="checkbox"
              checked={settings?.read_receipts ?? true}
              onChange={(e) => updateSetting({ read_receipts: e.target.checked })}
              className="accent-emerald-600 h-4 w-4"
            />
          </label>
          <div className="flex items-center justify-between text-sm">
            <span>Last seen visibility</span>
            <select
              value={settings?.last_seen_visibility || 'contacts'}
              onChange={(e) => updateSetting({ last_seen_visibility: e.target.value })}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              <option value="everyone">Everyone</option>
              <option value="contacts">My Contacts</option>
              <option value="nobody">Nobody</option>
            </select>
          </div>
          {blocked.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs font-semibold text-slate-500">Blocked Users</p>
              {blocked.map((b) => (
                <div key={b.blocked_id} className="flex items-center justify-between text-xs">
                  <span>{b.profile?.display_name || b.blocked_id}</span>
                  <button
                    onClick={async () => {
                      await apiRequest(`/api/contacts/block/${b.blocked_id}`, { method: 'DELETE' });
                      setBlocked((prev) => prev.filter((x) => x.blocked_id !== b.blocked_id));
                    }}
                    className="text-emerald-600 font-medium"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Notifications */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold flex items-center gap-2 text-base">
                <Bell className="w-4 h-4 text-emerald-600" /> Notifications
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isNativeAndroid()
                  ? configStatus?.fcmConfigured && nativeFirebaseBundled !== false
                    ? 'Android FCM background push delivery is active.'
                    : nativeFirebaseBundled === false
                      ? 'android/app/google-services.json is missing from this APK build; background FCM is unavailable until Firebase Android setup is completed.'
                      : 'Server FCM credentials are not configured yet; background push requires Render FCM environment variables and google-services.json.'
                  : configStatus?.vapidSource === 'generated_dev'
                    ? 'Development Web Push active via server-generated VAPID keypair.'
                    : configStatus?.vapidSource === 'env'
                      ? 'Persistent VAPID Web Push keys configured.'
                      : 'Background Web Push disabled; in-app Supabase Realtime alerts remain active.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isNativeAndroid() && (
                <button
                  onClick={() => {
                    void openNativeNotificationSettings();
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  Sound &amp; Channel Settings
                </button>
              )}
              <button
                onClick={enableNotifications}
                disabled={!isNativeAndroid() && Boolean(configStatus && !configStatus.webPushConfigured)}
                className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-medium disabled:opacity-50 shrink-0"
              >
                Register Push Device
              </button>
            </div>
          </div>
          <label className="flex items-center justify-between text-sm">
            <span>Direct message alerts</span>
            <input
              type="checkbox"
              checked={settings?.notify_messages ?? true}
              onChange={(e) => updateSetting({ notify_messages: e.target.checked })}
              className="accent-emerald-600 h-4 w-4"
            />
          </label>
          <label className="flex items-center justify-between text-sm">
            <span>Group message alerts</span>
            <input
              type="checkbox"
              checked={settings?.notify_groups ?? true}
              onChange={(e) => updateSetting({ notify_groups: e.target.checked })}
              className="accent-emerald-600 h-4 w-4"
            />
          </label>
          <label className="flex items-center justify-between text-sm">
            <span>Incoming call alerts</span>
            <input
              type="checkbox"
              checked={settings?.notify_calls ?? true}
              onChange={(e) => updateSetting({ notify_calls: e.target.checked })}
              className="accent-emerald-600 h-4 w-4"
            />
          </label>
          <label className="flex items-center justify-between text-sm">
            <span>Show message preview in notifications</span>
            <input
              type="checkbox"
              checked={settings?.notify_preview ?? true}
              onChange={(e) => updateSetting({ notify_preview: e.target.checked })}
              className="accent-emerald-600 h-4 w-4"
            />
          </label>
        </section>

        {/* E2EE Device Keys */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold flex items-center gap-2 text-base">
              <KeyRound className="w-4 h-4 text-emerald-600" /> Device Encryption Keys
            </h2>
            <button
              onClick={async () => {
                await rotateLocalDeviceKeys(profile.id, isNativeAndroid() ? 'android' : 'web');
                const res = await apiRequest<{ devices: DeviceSessionBundle[] }>('/api/keys/devices/me');
                setDevices(res.devices);
                setStatusMsg('Device X25519 + Ed25519 keys rotated locally.');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Rotate Keys
            </button>
          </div>
          {devices.map((d) => (
            <div
              key={d.id}
              className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
            >
              <div className="flex justify-between font-medium">
                <span>
                  {d.device_name} ({d.platform})
                </span>
                <span className="font-mono text-slate-400">{d.device_id.slice(0, 12)}</span>
              </div>
              <p className="font-mono text-[11px] text-slate-500 truncate">
                PubKey: {d.identity_public_key}
              </p>
            </div>
          ))}
        </section>

        {/* Session & Account Deletion */}
        <section className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <button
            onClick={signOut}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>

          {!confirmDelete ? (
            <button
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-red-600 text-sm font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <Trash2 className="w-4 h-4" /> Delete Account
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  await apiRequest('/api/profiles/me', { method: 'DELETE' });
                  await signOut();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-medium"
              >
                Confirm Permanent Deletion
              </button>
              <button
                onClick={() => setConfirmDelete(false)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                Cancel
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
