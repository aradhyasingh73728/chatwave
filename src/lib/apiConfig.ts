import { Capacitor } from '@capacitor/core';

export const PRODUCTION_RENDER_BACKEND_URL = 'https://chatwave-n49p.onrender.com';

export interface BackendResolutionInput {
  isNativePlatform: boolean;
  configuredBaseUrl?: string | null;
}

export function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

export function resolveBackendConfig(input: BackendResolutionInput): {
  apiBaseUrl: string;
  socketUrl: string;
  mode: 'explicit_env' | 'capacitor_production' | 'same_origin_web';
} {
  const explicit = normalizeBaseUrl(input.configuredBaseUrl);
  if (explicit) {
    return {
      apiBaseUrl: explicit,
      socketUrl: explicit,
      mode: 'explicit_env',
    };
  }

  if (input.isNativePlatform) {
    return {
      apiBaseUrl: PRODUCTION_RENDER_BACKEND_URL,
      socketUrl: PRODUCTION_RENDER_BACKEND_URL,
      mode: 'capacitor_production',
    };
  }

  return {
    apiBaseUrl: '',
    socketUrl: '/',
    mode: 'same_origin_web',
  };
}

export function resolveUrlWithBase(pathOrUrl: string, apiBaseUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  if (!apiBaseUrl) {
    return normalizedPath;
  }
  return `${apiBaseUrl.replace(/\/+$/, '')}${normalizedPath}`;
}

export function getApiBaseUrl(): string {
  return resolveBackendConfig({
    isNativePlatform: Capacitor.isNativePlatform(),
    configuredBaseUrl: import.meta.env?.VITE_API_BASE_URL,
  }).apiBaseUrl;
}

export function getSocketBaseUrl(): string {
  return resolveBackendConfig({
    isNativePlatform: Capacitor.isNativePlatform(),
    configuredBaseUrl: import.meta.env?.VITE_API_BASE_URL,
  }).socketUrl;
}

export function resolveApiUrl(pathOrUrl: string): string {
  return resolveUrlWithBase(pathOrUrl, getApiBaseUrl());
}
