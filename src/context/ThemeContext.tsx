import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  BubbleStyle,
  ThemeMode,
  UiTextScale,
  UserSettings,
  WallpaperConfig,
} from '../../shared/types';
import { getFontPreset, DEFAULT_FONT_ID } from '../lib/fonts';
import { setStatusBarThemeColor } from '../lib/capacitor';
import { CHATWAVE_THEMES, DEFAULT_THEME_ID, getThemeById, type ChatWaveTheme } from '../lib/themes';
import { DEFAULT_WALLPAPER_CONFIG } from '../lib/wallpapers';

const STORAGE_KEY = 'chatwave_appearance_v2';

interface StoredAppearance {
  themeMode: ThemeMode;
  themeId: string;
  fontFamily: string;
  fontSizePx: number;
  uiTextScale: UiTextScale;
  bubbleStyle: BubbleStyle;
  enterToSend: boolean;
  defaultWallpaper: WallpaperConfig;
}

const DEFAULT_APPEARANCE: StoredAppearance = {
  themeMode: 'light',
  themeId: DEFAULT_THEME_ID,
  fontFamily: DEFAULT_FONT_ID,
  fontSizePx: 15,
  uiTextScale: 'normal',
  bubbleStyle: 'rounded',
  enterToSend: true,
  defaultWallpaper: DEFAULT_WALLPAPER_CONFIG,
};

function readStoredAppearance(): StoredAppearance {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredAppearance>;
      return {
        themeMode:
          parsed.themeMode && ['light', 'dark', 'system'].includes(parsed.themeMode)
            ? parsed.themeMode
            : 'light',
        themeId: parsed.themeId || DEFAULT_THEME_ID,
        fontFamily: parsed.fontFamily || DEFAULT_FONT_ID,
        fontSizePx:
          typeof parsed.fontSizePx === 'number'
            ? Math.min(22, Math.max(12, parsed.fontSizePx))
            : 15,
        uiTextScale:
          parsed.uiTextScale && ['compact', 'normal', 'large'].includes(parsed.uiTextScale)
            ? parsed.uiTextScale
            : 'normal',
        bubbleStyle:
          parsed.bubbleStyle && ['rounded', 'soft', 'sharp'].includes(parsed.bubbleStyle)
            ? parsed.bubbleStyle
            : 'rounded',
        enterToSend: parsed.enterToSend !== false,
        defaultWallpaper: parsed.defaultWallpaper || DEFAULT_WALLPAPER_CONFIG,
      };
    }
    const legacyMode = localStorage.getItem('chatwave_theme') as ThemeMode | null;
    if (legacyMode === 'dark') {
      return { ...DEFAULT_APPEARANCE, themeMode: 'dark', themeId: 'midnight_black' };
    }
  } catch {
    // Ignore storage read issues
  }
  return DEFAULT_APPEARANCE;
}

function writeStoredAppearance(next: StoredAppearance): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem('chatwave_theme', next.themeMode);
  } catch {
    // Ignore storage write issues
  }
}

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedDark: boolean;
  themeId: string;
  activeTheme: ChatWaveTheme;
  fontFamily: string;
  fontSizePx: number;
  uiTextScale: UiTextScale;
  bubbleStyle: BubbleStyle;
  enterToSend: boolean;
  defaultWallpaper: WallpaperConfig;
  setTheme: (mode: ThemeMode) => void;
  toggleDark: () => void;
  setThemeId: (id: string) => void;
  setFontFamily: (id: string) => void;
  setFontSizePx: (px: number) => void;
  setUiTextScale: (scale: UiTextScale) => void;
  setBubbleStyle: (style: BubbleStyle) => void;
  setEnterToSend: (val: boolean) => void;
  setDefaultWallpaper: (wp: WallpaperConfig) => void;
  syncFromServerSettings: (settings: UserSettings | null) => void;
  resetAppearanceToDefaults: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StoredAppearance>(readStoredAppearance);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const activeTheme = getThemeById(state.themeId);
  const resolvedDark = activeTheme.isDark || state.themeMode === 'dark' || (state.themeMode === 'system' && systemDark);

  // If user toggled dark/light polarity manually while on a mismatched theme, select sensible counterpart
  const effectiveTheme: ChatWaveTheme =
    resolvedDark && !activeTheme.isDark
      ? getThemeById('midnight_black')
      : !resolvedDark && activeTheme.isDark
        ? activeTheme
        : activeTheme;

  useEffect(() => {
    const root = document.documentElement;
    if (effectiveTheme.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    const t = effectiveTheme.tokens;
    root.dataset.cwTheme = effectiveTheme.id;
    root.style.setProperty('--cw-bg', t.bg);
    root.style.setProperty('--cw-surface', t.surface);
    root.style.setProperty('--cw-surface-2', t.surface2);
    root.style.setProperty('--cw-surface-hover', t.surfaceHover);
    root.style.setProperty('--cw-nav-bg', t.navBg);
    root.style.setProperty('--cw-nav-active', t.navActiveBg);
    root.style.setProperty('--cw-nav-active-text', t.navActiveText);
    root.style.setProperty('--cw-border', t.border);
    root.style.setProperty('--cw-text', t.text);
    root.style.setProperty('--cw-text-muted', t.textMuted);
    root.style.setProperty('--cw-accent', t.accent);
    root.style.setProperty('--cw-accent-hover', t.accentHover);
    root.style.setProperty('--cw-accent-soft', t.accentSoft);
    root.style.setProperty('--cw-accent-text', t.accentText);
    root.style.setProperty('--cw-on-accent', t.onAccentText);
    root.style.setProperty('--cw-sent-bg', t.sentBg);
    root.style.setProperty('--cw-sent-text', t.sentText);
    root.style.setProperty('--cw-sent-meta', t.sentMeta);
    root.style.setProperty('--cw-recv-bg', t.recvBg);
    root.style.setProperty('--cw-recv-text', t.recvText);
    root.style.setProperty('--cw-recv-border', t.recvBorder);
    root.style.setProperty('--cw-input-bg', t.inputBg);
    root.style.setProperty('--cw-input-border', t.inputBorder);
    root.style.setProperty('--cw-unread-bg', t.unreadBg);
    root.style.setProperty('--cw-unread-text', t.unreadText);
    root.style.setProperty('--cw-canvas-bg', t.canvasBg);
    root.style.setProperty('--cw-canvas-pattern', t.canvasPatternColor);
    root.style.setProperty('--cw-header-bg', effectiveTheme.gradientHeader || t.surface);

    const font = getFontPreset(state.fontFamily);
    root.style.setProperty('--font-sans', font.sansStack);
    root.style.setProperty('--font-display', font.displayStack);
    root.style.setProperty('--cw-msg-size', `${state.fontSizePx}px`);

    const scaleMultiplier =
      state.uiTextScale === 'compact' ? '0.94' : state.uiTextScale === 'large' ? '1.08' : '1';
    root.style.setProperty('--cw-ui-scale', scaleMultiplier);

    const radiusMap: Record<BubbleStyle, string> = {
      rounded: '1.15rem',
      soft: '0.85rem',
      sharp: '0.45rem',
    };
    root.style.setProperty('--cw-bubble-radius', radiusMap[state.bubbleStyle]);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', t.accent);
    }
    void setStatusBarThemeColor(t.accent, effectiveTheme.isDark);
  }, [effectiveTheme, state.fontFamily, state.fontSizePx, state.uiTextScale, state.bubbleStyle]);

  const updateState = useCallback((updater: (prev: StoredAppearance) => StoredAppearance) => {
    setState((prev) => {
      const next = updater(prev);
      writeStoredAppearance(next);
      return next;
    });
  }, []);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      updateState((prev) => {
        const current = getThemeById(prev.themeId);
        let nextThemeId = prev.themeId;
        if (mode === 'dark' && !current.isDark) {
          nextThemeId = 'midnight_black';
        } else if (mode === 'light' && current.isDark) {
          nextThemeId = DEFAULT_THEME_ID;
        }
        return { ...prev, themeMode: mode, themeId: nextThemeId };
      });
    },
    [updateState]
  );

  const toggleDark = useCallback(() => {
    setTheme(effectiveTheme.isDark ? 'light' : 'dark');
  }, [effectiveTheme.isDark, setTheme]);

  const setThemeId = useCallback(
    (id: string) => {
      const target = CHATWAVE_THEMES.find((t) => t.id === id) || getThemeById(DEFAULT_THEME_ID);
      updateState((prev) => ({
        ...prev,
        themeId: target.id,
        themeMode: target.isDark ? 'dark' : 'light',
      }));
    },
    [updateState]
  );

  const setFontFamily = useCallback(
    (id: string) => updateState((prev) => ({ ...prev, fontFamily: id })),
    [updateState]
  );

  const setFontSizePx = useCallback(
    (px: number) =>
      updateState((prev) => ({ ...prev, fontSizePx: Math.min(22, Math.max(12, Math.round(px))) })),
    [updateState]
  );

  const setUiTextScale = useCallback(
    (uiTextScale: UiTextScale) => updateState((prev) => ({ ...prev, uiTextScale })),
    [updateState]
  );

  const setBubbleStyle = useCallback(
    (bubbleStyle: BubbleStyle) => updateState((prev) => ({ ...prev, bubbleStyle })),
    [updateState]
  );

  const setEnterToSend = useCallback(
    (enterToSend: boolean) => updateState((prev) => ({ ...prev, enterToSend })),
    [updateState]
  );

  const setDefaultWallpaper = useCallback(
    (defaultWallpaper: WallpaperConfig) => updateState((prev) => ({ ...prev, defaultWallpaper })),
    [updateState]
  );

  const syncFromServerSettings = useCallback(
    (settings: UserSettings | null) => {
      if (!settings) return;
      updateState((prev) => ({
        themeMode: settings.theme || prev.themeMode,
        themeId: settings.theme_id || prev.themeId,
        fontFamily: settings.font_family || prev.fontFamily,
        fontSizePx:
          typeof settings.font_size_px === 'number' ? settings.font_size_px : prev.fontSizePx,
        uiTextScale: settings.ui_text_scale || prev.uiTextScale,
        bubbleStyle: settings.bubble_style || prev.bubbleStyle,
        enterToSend: settings.enter_to_send ?? prev.enterToSend,
        defaultWallpaper: settings.default_wallpaper || prev.defaultWallpaper,
      }));
    },
    [updateState]
  );

  const resetAppearanceToDefaults = useCallback(() => {
    writeStoredAppearance(DEFAULT_APPEARANCE);
    setState(DEFAULT_APPEARANCE);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme: state.themeMode,
        resolvedDark: effectiveTheme.isDark,
        themeId: effectiveTheme.id,
        activeTheme: effectiveTheme,
        fontFamily: state.fontFamily,
        fontSizePx: state.fontSizePx,
        uiTextScale: state.uiTextScale,
        bubbleStyle: state.bubbleStyle,
        enterToSend: state.enterToSend,
        defaultWallpaper: state.defaultWallpaper,
        setTheme,
        toggleDark,
        setThemeId,
        setFontFamily,
        setFontSizePx,
        setUiTextScale,
        setBubbleStyle,
        setEnterToSend,
        setDefaultWallpaper,
        syncFromServerSettings,
        resetAppearanceToDefaults,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
