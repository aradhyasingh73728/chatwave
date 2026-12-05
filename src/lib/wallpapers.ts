import type React from 'react';
import type { WallpaperConfig } from '../../shared/types';

export type WallpaperCategory =
  | 'cute_pink'
  | 'pastel_gradients'
  | 'floral_designs'
  | 'minimal_aesthetic'
  | 'nature_sky'
  | 'dark_wallpapers'
  | 'abstract_patterns'
  | 'romantic_soft'
  | 'modern_geometric';

export interface WallpaperPreset {
  id: string;
  name: string;
  category: WallpaperCategory;
  isDark?: boolean;
  backgroundColor: string;
  backgroundImage: string;
  backgroundSize?: string;
}

export const WALLPAPER_CATEGORIES: Array<{ id: WallpaperCategory; label: string }> = [
  { id: 'minimal_aesthetic', label: 'Minimal Aesthetic' },
  { id: 'cute_pink', label: 'Cute Pink' },
  { id: 'pastel_gradients', label: 'Pastel Gradients' },
  { id: 'floral_designs', label: 'Floral Designs' },
  { id: 'nature_sky', label: 'Nature & Sky' },
  { id: 'dark_wallpapers', label: 'Dark Wallpapers' },
  { id: 'abstract_patterns', label: 'Abstract Patterns' },
  { id: 'romantic_soft', label: 'Romantic Soft' },
  { id: 'modern_geometric', label: 'Modern Geometric' },
];

const svgUri = (svg: string) =>
  `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;

export const BUILTIN_WALLPAPERS: WallpaperPreset[] = [
  // Minimal Aesthetic
  {
    id: 'minimal_canvas',
    name: 'Theme Canvas',
    category: 'minimal_aesthetic',
    backgroundColor: 'var(--cw-canvas-bg)',
    backgroundImage: 'radial-gradient(var(--cw-canvas-pattern) 1.25px, transparent 1.25px)',
    backgroundSize: '22px 22px',
  },
  {
    id: 'minimal_linen',
    name: 'Warm Linen',
    category: 'minimal_aesthetic',
    backgroundColor: '#F7F4EF',
    backgroundImage:
      'repeating-linear-gradient(0deg, rgba(120,113,108,0.03) 0px, rgba(120,113,108,0.03) 1px, transparent 1px, transparent 14px), repeating-linear-gradient(90deg, rgba(120,113,108,0.03) 0px, rgba(120,113,108,0.03) 1px, transparent 1px, transparent 14px)',
  },
  {
    id: 'minimal_mist_paper',
    name: 'Soft Paper',
    category: 'minimal_aesthetic',
    backgroundColor: '#F2F5F8',
    backgroundImage: 'radial-gradient(circle at 20% 20%, rgba(148,163,184,0.16), transparent 60%)',
  },

  // Cute Pink
  {
    id: 'pink_blush',
    name: 'Strawberry Blush',
    category: 'cute_pink',
    backgroundColor: '#FFF0F6',
    backgroundImage:
      'radial-gradient(circle at 15% 15%, rgba(244,114,182,0.22), transparent 50%), radial-gradient(circle at 85% 80%, rgba(251,113,133,0.18), transparent 50%)',
  },
  {
    id: 'pink_hearts_pattern',
    name: 'Tiny Pink Hearts',
    category: 'cute_pink',
    backgroundColor: '#FFEBF3',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'><path d='M32 41c-6.5-4.8-12-9.2-12-14.5A6.5 6.5 0 0 1 32 23a6.5 6.5 0 0 1 12 3.5C44 31.8 38.5 36.2 32 41z' fill='none' stroke='%23ec4899' stroke-opacity='0.18' stroke-width='1.8'/></svg>`
    ),
    backgroundSize: '64px 64px',
  },
  {
    id: 'pink_sakura_petal',
    name: 'Cherry Petal Glow',
    category: 'cute_pink',
    backgroundColor: '#FFF3F6',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80' viewBox='0 0 80 80'><circle cx='24' cy='24' r='4' fill='%23f472b6' fill-opacity='0.14'/><circle cx='58' cy='52' r='3' fill='%23fb7185' fill-opacity='0.16'/><path d='M52 20c3-4 8-3 9 2-5 1-8 0-9-2z' fill='%23f472b6' fill-opacity='0.18'/></svg>`
    ),
    backgroundSize: '80px 80px',
  },

  // Pastel Gradients
  {
    id: 'pastel_cotton',
    name: 'Cotton Candy Sky',
    category: 'pastel_gradients',
    backgroundColor: '#FDF2F8',
    backgroundImage: 'linear-gradient(135deg, #FCE7F3 0%, #EDE9FE 52%, #E0F2FE 100%)',
  },
  {
    id: 'pastel_peach_lavender',
    name: 'Peach & Lavender',
    category: 'pastel_gradients',
    backgroundColor: '#FFF7ED',
    backgroundImage: 'linear-gradient(150deg, #FFEDD5 0%, #FCE7F3 50%, #F3E8FF 100%)',
  },
  {
    id: 'pastel_mint_sky',
    name: 'Mint Sorbet',
    category: 'pastel_gradients',
    backgroundColor: '#ECFDF5',
    backgroundImage: 'linear-gradient(140deg, #D1FAE5 0%, #E0F2FE 55%, #F5F3FF 100%)',
  },

  // Floral Designs
  {
    id: 'floral_botanical',
    name: 'Botanical Leaves',
    category: 'floral_designs',
    backgroundColor: '#F3FAF5',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='88' height='88' viewBox='0 0 88 88'><path d='M22 44c0-10 8-18 18-18 0 10-8 18-18 18zM64 26c-8 0-14 6-14 14 8 0 14-6 14-14z' fill='none' stroke='%23059669' stroke-opacity='0.16' stroke-width='1.5'/><circle cx='62' cy='66' r='5' fill='none' stroke='%2310b981' stroke-opacity='0.16' stroke-width='1.5'/></svg>`
    ),
    backgroundSize: '88px 88px',
  },
  {
    id: 'floral_rose_vine',
    name: 'Soft Rose Buds',
    category: 'floral_designs',
    backgroundColor: '#FFF6F8',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='90' height='90' viewBox='0 0 90 90'><circle cx='30' cy='30' r='9' fill='none' stroke='%23e11d48' stroke-opacity='0.13' stroke-width='1.4'/><path d='M26 30a4 4 0 1 1 8 0' fill='none' stroke='%23e11d48' stroke-opacity='0.18' stroke-width='1.3'/><path d='M58 62c6-6 14-4 14-4s-2 8-8 10' fill='none' stroke='%23059669' stroke-opacity='0.14' stroke-width='1.4'/></svg>`
    ),
    backgroundSize: '90px 90px',
  },

  // Nature & Sky
  {
    id: 'nature_twilight',
    name: 'Golden Sunset Horizon',
    category: 'nature_sky',
    backgroundColor: '#FFF7ED',
    backgroundImage:
      'linear-gradient(180deg, #E0F2FE 0%, #FDE68A 48%, #FECDD3 100%)',
  },
  {
    id: 'nature_meadow',
    name: 'Sage Meadow',
    category: 'nature_sky',
    backgroundColor: '#ECFDF5',
    backgroundImage:
      'radial-gradient(circle at 80% 10%, rgba(16,185,129,0.18), transparent 45%), linear-gradient(160deg, #F0FDF4 0%, #DCFCE7 60%, #CCFBF1 100%)',
  },
  {
    id: 'nature_ocean_wave',
    name: 'Calm Lagoon',
    category: 'nature_sky',
    backgroundColor: '#ECFEFF',
    backgroundImage:
      'linear-gradient(165deg, #E0F2FE 0%, #CFFAFE 55%, #CCFBF1 100%)',
  },

  // Dark Wallpapers
  {
    id: 'dark_obsidian_mesh',
    name: 'Obsidian Mesh',
    category: 'dark_wallpapers',
    isDark: true,
    backgroundColor: '#090D12',
    backgroundImage:
      'radial-gradient(rgba(16,185,129,0.11) 1px, transparent 1px), radial-gradient(circle at 75% 20%, rgba(16,185,129,0.12), transparent 45%)',
    backgroundSize: '24px 24px, cover',
  },
  {
    id: 'dark_midnight_stars',
    name: 'Midnight Stars',
    category: 'dark_wallpapers',
    isDark: true,
    backgroundColor: '#0A0818',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96' viewBox='0 0 96 96'><circle cx='18' cy='24' r='1.2' fill='%23e9d5ff' fill-opacity='0.35'/><circle cx='70' cy='18' r='1.5' fill='%23a78bfa' fill-opacity='0.35'/><circle cx='48' cy='68' r='1.1' fill='%23ffffff' fill-opacity='0.28'/><circle cx='82' cy='78' r='1' fill='%2338bdf8' fill-opacity='0.3'/></svg>`
    ),
    backgroundSize: '96px 96px',
  },
  {
    id: 'dark_forest_night',
    name: 'Night Canopy',
    category: 'dark_wallpapers',
    isDark: true,
    backgroundColor: '#06120D',
    backgroundImage:
      'linear-gradient(165deg, #06120D 0%, #0A1F17 50%, #07161B 100%)',
  },

  // Abstract Patterns
  {
    id: 'abstract_aurora_waves',
    name: 'Aurora Silk',
    category: 'abstract_patterns',
    isDark: true,
    backgroundColor: '#08141E',
    backgroundImage:
      'radial-gradient(ellipse at 10% 20%, rgba(45,212,191,0.28), transparent 55%), radial-gradient(ellipse at 85% 80%, rgba(139,92,246,0.26), transparent 55%)',
  },
  {
    id: 'abstract_terrazzo',
    name: 'Warm Confetti',
    category: 'abstract_patterns',
    backgroundColor: '#FAF7F5',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='76' height='76' viewBox='0 0 76 76'><polygon points='16,12 24,18 14,24' fill='%23f43f5e' fill-opacity='0.14'/><polygon points='54,24 62,28 56,36' fill='%230ea5e9' fill-opacity='0.14'/><circle cx='34' cy='54' r='4' fill='%23f59e0b' fill-opacity='0.14'/></svg>`
    ),
    backgroundSize: '76px 76px',
  },

  // Romantic & Soft Gradients
  {
    id: 'romantic_sunset_silk',
    name: 'Silk Dusk',
    category: 'romantic_soft',
    backgroundColor: '#FFF1F2',
    backgroundImage: 'linear-gradient(135deg, #FFE4E6 0%, #FCE7F3 45%, #FDE68A 100%)',
  },
  {
    id: 'romantic_velvet_rose',
    name: 'Velvet Rose Mist',
    category: 'romantic_soft',
    backgroundColor: '#FDF2F8',
    backgroundImage:
      'radial-gradient(circle at 25% 25%, rgba(236,72,153,0.20), transparent 50%), radial-gradient(circle at 75% 75%, rgba(168,85,247,0.16), transparent 50%)',
  },

  // Modern Geometric
  {
    id: 'geo_isometric_grid',
    name: 'Blueprint Grid',
    category: 'modern_geometric',
    backgroundColor: '#F4F7FB',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48'><path d='M48 0H0v48' fill='none' stroke='%2364748b' stroke-opacity='0.12' stroke-width='1'/></svg>`
    ),
    backgroundSize: '48px 48px',
  },
  {
    id: 'geo_hex_subtle',
    name: 'Subtle Hexagons',
    category: 'modern_geometric',
    backgroundColor: '#F3F6FA',
    backgroundImage: svgUri(
      `<svg xmlns='http://www.w3.org/2000/svg' width='56' height='48' viewBox='0 0 56 48'><polygon points='28,2 52,14 52,34 28,46 4,34 4,14' fill='none' stroke='%23334155' stroke-opacity='0.09' stroke-width='1'/></svg>`
    ),
    backgroundSize: '56px 48px',
  },
];

export const DEFAULT_WALLPAPER_CONFIG: WallpaperConfig = {
  kind: 'preset',
  id: 'minimal_canvas',
  brightness: 100,
  overlayOpacity: 0,
};

export function getWallpaperPreset(id: string | null | undefined): WallpaperPreset {
  return BUILTIN_WALLPAPERS.find((w) => w.id === id) || BUILTIN_WALLPAPERS[0];
}

export function resolveWallpaperVisuals(
  config: WallpaperConfig | null | undefined,
  themeIsDark: boolean
): {
  layerStyle: React.CSSProperties;
  scrimStyle: React.CSSProperties;
} {
  const effective: WallpaperConfig = config || DEFAULT_WALLPAPER_CONFIG;
  const brightness = Math.min(100, Math.max(30, effective.brightness ?? 100));
  const overlayOpacity = Math.min(80, Math.max(0, effective.overlayOpacity ?? 0));

  if (effective.kind === 'custom' && effective.imageUrl) {
    return {
      layerStyle: {
        backgroundImage: `url("${effective.imageUrl.replace(/"/g, '\\"')}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        filter: `brightness(${brightness / 100})`,
      },
      scrimStyle: {
        backgroundColor: themeIsDark
          ? `rgba(0, 0, 0, ${overlayOpacity / 100})`
          : `rgba(255, 255, 255, ${overlayOpacity / 100})`,
      },
    };
  }

  const preset = getWallpaperPreset(effective.id);
  return {
    layerStyle: {
      backgroundColor: preset.backgroundColor,
      backgroundImage: preset.backgroundImage,
      backgroundSize: preset.backgroundSize || 'cover',
      filter: brightness < 100 ? `brightness(${brightness / 100})` : undefined,
    },
    scrimStyle: {
      backgroundColor:
        overlayOpacity > 0
          ? themeIsDark
            ? `rgba(0, 0, 0, ${overlayOpacity / 100})`
            : `rgba(255, 255, 255, ${overlayOpacity / 100})`
          : 'transparent',
    },
  };
}
