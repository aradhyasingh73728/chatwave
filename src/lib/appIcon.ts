import { registerPlugin } from '@capacitor/core';
import { isNativeAndroid } from './capacitor';

export type AppIconId =
  | 'default'
  | 'pink'
  | 'pastel'
  | 'midnight'
  | 'ocean'
  | 'sunset'
  | 'violet'
  | 'minimal';

export type CustomIconShape = 'rounded' | 'squircle' | 'circle';

export interface CustomPhotoIconConfig {
  dataUrl: string;
  shape: CustomIconShape;
  label: string;
}

export interface AppIconVariant {
  id: AppIconId;
  name: string;
  subtitle: string;
  aliasClass: string;
  gradientFrom: string;
  gradientTo: string;
  primaryWaveColor: string;
  secondaryWaveColor: string;
  dotColor: string;
  borderLight?: boolean;
}

export const CHATWAVE_APP_ICONS: AppIconVariant[] = [
  {
    id: 'default',
    name: 'Emerald Classic',
    subtitle: 'Signature ChatWave look',
    aliasClass: '.MainActivityDefault',
    gradientFrom: '#10B981',
    gradientTo: '#047857',
    primaryWaveColor: '#FFFFFF',
    secondaryWaveColor: '#A7F3D0',
    dotColor: '#ECFDF5',
  },
  {
    id: 'pink',
    name: 'Cute Pink',
    subtitle: 'Rose-berry pop gradient',
    aliasClass: '.MainActivityPink',
    gradientFrom: '#F472B6',
    gradientTo: '#DB2777',
    primaryWaveColor: '#FFFFFF',
    secondaryWaveColor: '#FCE7F3',
    dotColor: '#FFF1F2',
  },
  {
    id: 'pastel',
    name: 'Soft Pastel',
    subtitle: 'Blush pink & lavender dream',
    aliasClass: '.MainActivityPastel',
    gradientFrom: '#FBCFE8',
    gradientTo: '#C4B5FD',
    primaryWaveColor: '#831843',
    secondaryWaveColor: '#6D28D9',
    dotColor: '#BE185D',
    borderLight: true,
  },
  {
    id: 'midnight',
    name: 'Midnight Neon',
    subtitle: 'Deep obsidian with emerald glow',
    aliasClass: '.MainActivityMidnight',
    gradientFrom: '#1E293B',
    gradientTo: '#090D16',
    primaryWaveColor: '#10B981',
    secondaryWaveColor: '#6EE7B7',
    dotColor: '#34D399',
  },
  {
    id: 'ocean',
    name: 'Ocean Pulse',
    subtitle: 'Cool teal to deep cyan',
    aliasClass: '.MainActivityOcean',
    gradientFrom: '#14B8A6',
    gradientTo: '#0284C7',
    primaryWaveColor: '#FFFFFF',
    secondaryWaveColor: '#E2E8F0',
    dotColor: '#FFFFFF',
  },
  {
    id: 'sunset',
    name: 'Sunset Coral',
    subtitle: 'Vibrant coral-amber blend',
    aliasClass: '.MainActivitySunset',
    gradientFrom: '#F43F5E',
    gradientTo: '#F59E0B',
    primaryWaveColor: '#FFFFFF',
    secondaryWaveColor: '#E2E8F0',
    dotColor: '#FFFFFF',
  },
  {
    id: 'violet',
    name: 'Electric Violet',
    subtitle: 'Rich indigo to purple',
    aliasClass: '.MainActivityViolet',
    gradientFrom: '#6366F1',
    gradientTo: '#9333EA',
    primaryWaveColor: '#FFFFFF',
    secondaryWaveColor: '#E2E8F0',
    dotColor: '#FFFFFF',
  },
  {
    id: 'minimal',
    name: 'Crisp Minimal',
    subtitle: 'Frosted light surface',
    aliasClass: '.MainActivityMinimal',
    gradientFrom: '#FFFFFF',
    gradientTo: '#ECFDF5',
    primaryWaveColor: '#059669',
    secondaryWaveColor: '#10B981',
    dotColor: '#047857',
    borderLight: true,
  },
];

const APP_ICON_STORAGE_KEY = 'cw_selected_app_icon';
const CUSTOM_PHOTO_ICON_KEY = 'cw_custom_photo_icon';

interface NativeAppIconPlugin {
  getAvailableIcons(): Promise<{ icons: string[]; currentIcon: string }>;
  getCurrentIcon(): Promise<{ icon: string; supported: boolean }>;
  setAppIcon(options: { icon: string }): Promise<{ ok: boolean; icon: string }>;
  resetAppIcon(): Promise<{ ok: boolean; icon: string }>;
  createCustomPhotoShortcut(options: {
    imageBase64: string;
    label: string;
    shape: CustomIconShape;
  }): Promise<{ ok: boolean; mode?: string; message?: string }>;
}

const NativeAppIcon = registerPlugin<NativeAppIconPlugin>('AppIcon');

export function isValidAppIconId(value: string): value is AppIconId {
  return CHATWAVE_APP_ICONS.some((item) => item.id === value);
}

export function getAppIconVariant(id: string): AppIconVariant {
  return CHATWAVE_APP_ICONS.find((item) => item.id === id) || CHATWAVE_APP_ICONS[0];
}

function readStoredIcon(): AppIconId {
  try {
    const raw = localStorage.getItem(APP_ICON_STORAGE_KEY);
    if (raw && isValidAppIconId(raw)) return raw;
  } catch {
    // Ignore storage restriction
  }
  return 'default';
}

function writeStoredIcon(icon: AppIconId): void {
  try {
    localStorage.setItem(APP_ICON_STORAGE_KEY, icon);
  } catch {
    // Ignore storage restriction
  }
}

export function loadCustomPhotoIcon(): CustomPhotoIconConfig | null {
  try {
    const raw = localStorage.getItem(CUSTOM_PHOTO_ICON_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomPhotoIconConfig>;
    if (typeof parsed.dataUrl === 'string' && parsed.dataUrl.startsWith('data:image/')) {
      return {
        dataUrl: parsed.dataUrl,
        shape:
          parsed.shape === 'circle' || parsed.shape === 'squircle' ? parsed.shape : 'rounded',
        label:
          typeof parsed.label === 'string' && parsed.label.trim()
            ? parsed.label.trim().slice(0, 24)
            : 'ChatWave',
      };
    }
  } catch {
    // Ignore storage restriction
  }
  return null;
}

export function saveCustomPhotoIcon(config: CustomPhotoIconConfig): void {
  try {
    localStorage.setItem(CUSTOM_PHOTO_ICON_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota errors
  }
}

export function clearCustomPhotoIcon(): void {
  try {
    localStorage.removeItem(CUSTOM_PHOTO_ICON_KEY);
  } catch {
    // Ignore storage restriction
  }
}

/**
 * Center-crops and scales any user-selected image file to a crisp 256x256 PNG data URL
 * ready for live icon preview and Android Home Screen shortcut pinning.
 */
export async function processPhotoForAppIcon(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not load selected image.'));
      el.src = objectUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to process image on this device.');
    }

    const crop = Math.min(img.width, img.height);
    const sx = (img.width - crop) / 2;
    const sy = (img.height - crop) / 2;
    ctx.drawImage(img, sx, sy, crop, crop, 0, 0, size, size);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function pinCustomPhotoIconToAndroid(
  config: CustomPhotoIconConfig
): Promise<{ ok: boolean; message: string }> {
  saveCustomPhotoIcon(config);

  if (!isNativeAndroid()) {
    return {
      ok: true,
      message:
        'Custom photo icon saved! On the Android app, tapping this creates a real Home Screen icon with your photo.',
    };
  }

  try {
    const res = await NativeAppIcon.createCustomPhotoShortcut({
      imageBase64: config.dataUrl,
      label: config.label.trim() || 'ChatWave',
      shape: config.shape,
    });
    return {
      ok: Boolean(res.ok),
      message:
        res.message ||
        (res.ok
          ? 'Custom photo icon sent to your Android Home Screen.'
          : 'Your launcher declined adding the custom icon.'),
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : 'Could not add custom photo icon on this Android launcher.',
    };
  }
}

export async function getCurrentAppIcon(): Promise<{
  icon: AppIconId;
  supported: boolean;
}> {
  if (!isNativeAndroid()) {
    return { icon: readStoredIcon(), supported: false };
  }

  try {
    const res = await NativeAppIcon.getCurrentIcon();
    const resolved = isValidAppIconId(res.icon) ? res.icon : 'default';
    writeStoredIcon(resolved);
    return { icon: resolved, supported: res.supported !== false };
  } catch {
    return { icon: readStoredIcon(), supported: false };
  }
}

export async function applyCustomAppIcon(icon: AppIconId): Promise<{
  ok: boolean;
  icon: AppIconId;
  message: string;
}> {
  if (!isNativeAndroid()) {
    return {
      ok: false,
      icon: readStoredIcon(),
      message: 'Built-in launcher icon switching applies inside the ChatWave Android app.',
    };
  }

  try {
    const res = await NativeAppIcon.setAppIcon({ icon });
    const active = isValidAppIconId(res.icon) ? res.icon : icon;
    writeStoredIcon(active);
    const label = getAppIconVariant(active).name;
    return {
      ok: true,
      icon: active,
      message: `Applied "${label}" launcher icon. Your Android home screen may take a moment to refresh its shortcut icon.`,
    };
  } catch (err) {
    const fallbackMsg =
      err instanceof Error
        ? err.message
        : 'Your device launcher prevented dynamic app icon changes.';
    return {
      ok: false,
      icon: await getCurrentAppIcon().then((r) => r.icon),
      message: fallbackMsg,
    };
  }
}

export async function resetCustomAppIcon(): Promise<{
  ok: boolean;
  icon: AppIconId;
  message: string;
}> {
  if (!isNativeAndroid()) {
    writeStoredIcon('default');
    return {
      ok: false,
      icon: 'default',
      message: 'Default icon preview restored. Launcher switching applies on Android devices.',
    };
  }

  try {
    const res = await NativeAppIcon.resetAppIcon();
    const active = isValidAppIconId(res.icon) ? res.icon : 'default';
    writeStoredIcon(active);
    return {
      ok: true,
      icon: active,
      message: 'Restored default Emerald Classic launcher icon.',
    };
  } catch (err) {
    return {
      ok: false,
      icon: await getCurrentAppIcon().then((r) => r.icon),
      message: err instanceof Error ? err.message : 'Unable to reset Android app icon.',
    };
  }
}
