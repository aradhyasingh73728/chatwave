import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Profile, ServiceConfigStatus, UserSettings } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { isNativeAndroid } from '../lib/capacitor';
import { ensureLocalDeviceKeys } from '../lib/e2ee';
import {
  registerNativePushNotifications,
  unregisterNativePushNotifications,
} from '../lib/nativePush';
import { disconnectChatSocket } from '../lib/socket';
import { isSupabaseClientConfigured, supabase } from '../lib/supabase';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  settings: UserSettings | null;
  loading: boolean;
  profileError: string | null;
  configStatus: ServiceConfigStatus | null;
  refreshProfile: () => Promise<void>;
  refreshConfigStatus: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [configStatus, setConfigStatus] = useState<ServiceConfigStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshConfigStatus = useCallback(async () => {
    try {
      const status = await apiRequest<ServiceConfigStatus>('/api/health/config', {}, false);
      setConfigStatus(status);
    } catch {
      // Backend unreachable or restarting
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      setProfile(null);
      setSettings(null);
      setProfileError(null);
      return;
    }

    try {
      setProfileError(null);
      const res = await apiRequest<{ profile: Profile; settings: UserSettings | null }>(
        '/api/profiles/me'
      );
      setProfile(res.profile);
      setSettings(res.settings);

      // Register device E2EE public key bundle locally & on server
      ensureLocalDeviceKeys(
        res.profile.id,
        isNativeAndroid() ? 'android' : 'web'
      ).catch(() => undefined);

      // Register native Android FCM token when signed in on Capacitor Android
      if (isNativeAndroid()) {
        registerNativePushNotifications({ promptIfNeeded: true }).catch(() => undefined);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load your ChatWave profile from Supabase.';
      console.warn('[ChatWave Auth] Profile bootstrap error:', msg);
      setProfileError(msg);
    }
  }, []);

  useEffect(() => {
    refreshConfigStatus();

    if (!isSupabaseClientConfigured || !supabase) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) {
        refreshProfile().finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession) {
        refreshProfile();
      } else {
        setProfile(null);
        setSettings(null);
        setProfileError(null);
        disconnectChatSocket();
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [refreshConfigStatus, refreshProfile]);

  const signOut = async () => {
    await unregisterNativePushNotifications().catch(() => undefined);
    disconnectChatSocket();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setProfile(null);
    setSettings(null);
    setProfileError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        settings,
        loading,
        profileError,
        configStatus,
        refreshProfile,
        refreshConfigStatus,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
