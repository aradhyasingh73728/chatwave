export type ThemeCategory =
  | 'cute_pink'
  | 'purple_pastel'
  | 'elegant_minimal'
  | 'nature'
  | 'modern_colorful';

export interface ThemeCategoryMeta {
  id: ThemeCategory;
  label: string;
  description: string;
}

export const THEME_CATEGORIES: ThemeCategoryMeta[] = [
  {
    id: 'cute_pink',
    label: 'Cute Pink Collection',
    description: 'Soft blushes, cherry blossoms, frosted rose glass, and strawberry pastels',
  },
  {
    id: 'purple_pastel',
    label: 'Purple & Pastel',
    description: 'Dreamy lavender, starry violet, lilac clouds, and warm peach cream',
  },
  {
    id: 'elegant_minimal',
    label: 'Elegant & Minimal',
    description: 'Signature emerald, crisp daylight paper, obsidian darks, and deep ocean tones',
  },
  {
    id: 'nature',
    label: 'Nature',
    description: 'Botanical forests, golden sunsets, coastal breezes, and mountain mist',
  },
  {
    id: 'modern_colorful',
    label: 'Modern & Colorful',
    description: 'High-contrast neon, cyberpunk highlights, aurora glows, and frosted glass',
  },
];

export interface ThemeTokens {
  bg: string;
  surface: string;
  surface2: string;
  surfaceHover: string;
  navBg: string;
  navActiveBg: string;
  navActiveText: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentText: string;
  onAccentText: string;
  sentBg: string;
  sentText: string;
  sentMeta: string;
  recvBg: string;
  recvText: string;
  recvBorder: string;
  inputBg: string;
  inputBorder: string;
  unreadBg: string;
  unreadText: string;
  canvasBg: string;
  canvasPatternColor: string;
}

export interface ChatWaveTheme {
  id: string;
  name: string;
  category: ThemeCategory;
  tagline: string;
  isDark: boolean;
  glass?: boolean;
  gradientHeader?: string;
  tokens: ThemeTokens;
}

function makeLightTheme(
  id: string,
  name: string,
  category: ThemeCategory,
  tagline: string,
  p: {
    bg: string;
    surface: string;
    surface2: string;
    hover: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    accentHover: string;
    accentSoft: string;
    accentText: string;
    onAccent?: string;
    sentBg: string;
    sentText?: string;
    sentMeta?: string;
    recvBg?: string;
    recvText?: string;
    canvasBg: string;
    pattern: string;
    glass?: boolean;
    gradientHeader?: string;
  }
): ChatWaveTheme {
  return {
    id,
    name,
    category,
    tagline,
    isDark: false,
    glass: p.glass,
    gradientHeader: p.gradientHeader,
    tokens: {
      bg: p.bg,
      surface: p.surface,
      surface2: p.surface2,
      surfaceHover: p.hover,
      navBg: p.surface,
      navActiveBg: p.accent,
      navActiveText: p.onAccent || '#FFFFFF',
      border: p.border,
      text: p.text,
      textMuted: p.muted,
      accent: p.accent,
      accentHover: p.accentHover,
      accentSoft: p.accentSoft,
      accentText: p.accentText,
      onAccentText: p.onAccent || '#FFFFFF',
      sentBg: p.sentBg,
      sentText: p.sentText || '#FFFFFF',
      sentMeta: p.sentMeta || 'rgba(255,255,255,0.82)',
      recvBg: p.recvBg || p.surface,
      recvText: p.recvText || p.text,
      recvBorder: p.border,
      inputBg: p.surface2,
      inputBorder: p.border,
      unreadBg: p.accent,
      unreadText: p.onAccent || '#FFFFFF',
      canvasBg: p.canvasBg,
      canvasPatternColor: p.pattern,
    },
  };
}

function makeDarkTheme(
  id: string,
  name: string,
  category: ThemeCategory,
  tagline: string,
  p: {
    bg: string;
    surface: string;
    surface2: string;
    hover: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    accentHover: string;
    accentSoft: string;
    accentText: string;
    onAccent?: string;
    sentBg: string;
    sentText?: string;
    sentMeta?: string;
    recvBg: string;
    recvText?: string;
    canvasBg: string;
    pattern: string;
    glass?: boolean;
    gradientHeader?: string;
  }
): ChatWaveTheme {
  return {
    id,
    name,
    category,
    tagline,
    isDark: true,
    glass: p.glass,
    gradientHeader: p.gradientHeader,
    tokens: {
      bg: p.bg,
      surface: p.surface,
      surface2: p.surface2,
      surfaceHover: p.hover,
      navBg: p.surface,
      navActiveBg: p.accent,
      navActiveText: p.onAccent || '#FFFFFF',
      border: p.border,
      text: p.text,
      textMuted: p.muted,
      accent: p.accent,
      accentHover: p.accentHover,
      accentSoft: p.accentSoft,
      accentText: p.accentText,
      onAccentText: p.onAccent || '#FFFFFF',
      sentBg: p.sentBg,
      sentText: p.sentText || '#FFFFFF',
      sentMeta: p.sentMeta || 'rgba(255,255,255,0.78)',
      recvBg: p.recvBg,
      recvText: p.recvText || p.text,
      recvBorder: p.border,
      inputBg: p.surface2,
      inputBorder: p.border,
      unreadBg: p.accent,
      unreadText: p.onAccent || '#FFFFFF',
      canvasBg: p.canvasBg,
      canvasPatternColor: p.pattern,
    },
  };
}

export const CHATWAVE_THEMES: ChatWaveTheme[] = [
  // =========================================================================
  // A. CUTE PINK COLLECTION (10)
  // =========================================================================
  makeLightTheme('baby_pink', 'Baby Pink', 'cute_pink', 'Powder blush warmth & gentle contrast', {
    bg: '#FFF6FA',
    surface: '#FFFFFF',
    surface2: '#FFF0F6',
    hover: '#FFE4F0',
    border: '#FBCFE8',
    text: '#3B1226',
    muted: '#834D66',
    accent: '#DB2777',
    accentHover: '#BE185D',
    accentSoft: '#FCE7F3',
    accentText: '#9D174D',
    sentBg: '#DB2777',
    canvasBg: '#FFF1F7',
    pattern: 'rgba(219, 39, 119, 0.08)',
  }),
  makeLightTheme('rose_pink', 'Rose Pink', 'cute_pink', 'Velvet tea-rose petals & berry ink', {
    bg: '#FFF5F7',
    surface: '#FFFFFF',
    surface2: '#FFEBF0',
    hover: '#FFE0E8',
    border: '#FECDD3',
    text: '#4C0519',
    muted: '#88394F',
    accent: '#E11D48',
    accentHover: '#BE123C',
    accentSoft: '#FFE4E6',
    accentText: '#9F1239',
    sentBg: '#BE123C',
    canvasBg: '#FFF0F3',
    pattern: 'rgba(225, 29, 72, 0.07)',
  }),
  makeLightTheme('cotton_candy', 'Cotton Candy', 'cute_pink', 'Sky mint whispers meet spun sugar', {
    bg: '#FDF7FF',
    surface: '#FFFFFF',
    surface2: '#F8EEFF',
    hover: '#FCE7F3',
    border: '#F3D1F4',
    text: '#32143E',
    muted: '#744C82',
    accent: '#EC4899',
    accentHover: '#DB2777',
    accentSoft: '#FDF2F8',
    accentText: '#BE185D',
    sentBg: '#C026D3',
    canvasBg: '#F9F2FF',
    pattern: 'rgba(192, 38, 211, 0.07)',
  }),
  makeLightTheme('cherry_blossom', 'Cherry Blossom', 'cute_pink', 'Soft sakura spring morning', {
    bg: '#FFF8F9',
    surface: '#FFFFFF',
    surface2: '#FFF0F2',
    hover: '#FFE4E8',
    border: '#FAD2DA',
    text: '#3D1520',
    muted: '#7F4D5A',
    accent: '#E84A7F',
    accentHover: '#D03167',
    accentSoft: '#FFE6EE',
    accentText: '#AD1C4D',
    sentBg: '#D03167',
    canvasBg: '#FFF2F5',
    pattern: 'rgba(232, 74, 127, 0.08)',
  }),
  makeLightTheme('pink_dream', 'Pink Dream', 'cute_pink', 'Peony clouds & smooth plum text', {
    bg: '#FDF2F8',
    surface: '#FFFBFD',
    surface2: '#FCE7F3',
    hover: '#FBCFE8',
    border: '#F9A8D4',
    text: '#3B0F2E',
    muted: '#7B3C63',
    accent: '#C02678',
    accentHover: '#9D175D',
    accentSoft: '#FBE4F2',
    accentText: '#861952',
    sentBg: '#A61C63',
    canvasBg: '#FCEAF4',
    pattern: 'rgba(192, 38, 120, 0.08)',
  }),
  makeLightTheme('barbie_pink', 'Barbie Pink', 'cute_pink', 'Bold magenta energy with crisp clarity', {
    bg: '#FFF4FA',
    surface: '#FFFFFF',
    surface2: '#FFE6F3',
    hover: '#FFD4EB',
    border: '#F9A8D4',
    text: '#2B081B',
    muted: '#7D2856',
    accent: '#E0218A',
    accentHover: '#B8136D',
    accentSoft: '#FFD9EE',
    accentText: '#9D0F5C',
    sentBg: '#D1177E',
    canvasBg: '#FFEAF5',
    pattern: 'rgba(224, 33, 138, 0.09)',
  }),
  makeLightTheme('pink_glass', 'Pink Glass', 'cute_pink', 'Translucent frosted rose panels', {
    bg: '#FCEBF3',
    surface: 'rgba(255, 255, 255, 0.86)',
    surface2: 'rgba(255, 238, 246, 0.82)',
    hover: '#FFE0EF',
    border: '#F6B8D6',
    text: '#381024',
    muted: '#7A425E',
    accent: '#D9387A',
    accentHover: '#B82360',
    accentSoft: '#FFE3EF',
    accentText: '#9E1B52',
    sentBg: '#C82B6B',
    canvasBg: '#F9E6F0',
    pattern: 'rgba(217, 56, 122, 0.08)',
    glass: true,
    gradientHeader: 'linear-gradient(135deg, rgba(255,255,255,0.92), rgba(252,231,243,0.88))',
  }),
  makeLightTheme('soft_lavender_pink', 'Soft Lavender Pink', 'cute_pink', 'Orchid-pink pastel balance', {
    bg: '#FAF3FC',
    surface: '#FFFFFF',
    surface2: '#F4E8F8',
    hover: '#EAD6F2',
    border: '#E9C6F0',
    text: '#2E1338',
    muted: '#6D497A',
    accent: '#B83280',
    accentHover: '#97266D',
    accentSoft: '#F6E0F5',
    accentText: '#851F5D',
    sentBg: '#9B2C7A',
    canvasBg: '#F6ECF9',
    pattern: 'rgba(184, 50, 128, 0.07)',
  }),
  makeLightTheme('pink_hearts', 'Pink Hearts', 'cute_pink', 'Sweet coral-pink affection', {
    bg: '#FFF3F6',
    surface: '#FFFFFF',
    surface2: '#FFE8EE',
    hover: '#FFD8E3',
    border: '#FDB9CB',
    text: '#420B1C',
    muted: '#873A50',
    accent: '#E6396B',
    accentHover: '#C82353',
    accentSoft: '#FFE2EA',
    accentText: '#AD1845',
    sentBg: '#D12659',
    canvasBg: '#FFEDF2',
    pattern: 'rgba(230, 57, 107, 0.09)',
  }),
  makeLightTheme('strawberry_milk', 'Strawberry Milk', 'cute_pink', 'Creamy berry yogurt & warm cocoa ink', {
    bg: '#FFF8FA',
    surface: '#FFFFFF',
    surface2: '#FFEDF1',
    hover: '#FFE0E7',
    border: '#F7C9D4',
    text: '#441B23',
    muted: '#85515B',
    accent: '#D9486E',
    accentHover: '#B93156',
    accentSoft: '#FFE5EC',
    accentText: '#A12547',
    sentBg: '#C43A5F',
    canvasBg: '#FFF0F4',
    pattern: 'rgba(217, 72, 110, 0.07)',
  }),

  // =========================================================================
  // B. PURPLE & PASTEL (6)
  // =========================================================================
  makeLightTheme('lavender_dream', 'Lavender Dream', 'purple_pastel', 'Soothing wisteria mist', {
    bg: '#F7F5FF',
    surface: '#FFFFFF',
    surface2: '#EFEAFF',
    hover: '#E4DBFF',
    border: '#DDD6FE',
    text: '#231645',
    muted: '#5E4D8A',
    accent: '#7C3AED',
    accentHover: '#6D28D9',
    accentSoft: '#EDE9FE',
    accentText: '#5B21B6',
    sentBg: '#6D28D9',
    canvasBg: '#F3EFFE',
    pattern: 'rgba(124, 58, 237, 0.07)',
  }),
  makeDarkTheme('purple_galaxy', 'Purple Galaxy', 'purple_pastel', 'Deep cosmos violet with starlit cards', {
    bg: '#0E0A1F',
    surface: '#171130',
    surface2: '#211942',
    hover: '#2B2154',
    border: '#352963',
    text: '#F5F3FF',
    muted: '#B4A9DF',
    accent: '#A855F7',
    accentHover: '#9333EA',
    accentSoft: '#2E1F4D',
    accentText: '#D8B4FE',
    sentBg: '#7E22CE',
    recvBg: '#1D163A',
    canvasBg: '#0B0819',
    pattern: 'rgba(168, 85, 247, 0.09)',
  }),
  makeLightTheme('lilac_soft', 'Lilac Soft', 'purple_pastel', 'Airy lilac petals & gentle shadows', {
    bg: '#FAF7FD',
    surface: '#FFFFFF',
    surface2: '#F3ECF9',
    hover: '#E9DCF4',
    border: '#E2D0F0',
    text: '#2B173B',
    muted: '#6B5080',
    accent: '#9333EA',
    accentHover: '#7E22CE',
    accentSoft: '#F3E8FF',
    accentText: '#6B21A8',
    sentBg: '#7E22CE',
    canvasBg: '#F6F0FA',
    pattern: 'rgba(147, 51, 234, 0.06)',
  }),
  makeLightTheme('blueberry', 'Blueberry', 'purple_pastel', 'Fresh periwinkle & indigo ink', {
    bg: '#F3F6FF',
    surface: '#FFFFFF',
    surface2: '#E8EEFF',
    hover: '#DBE4FF',
    border: '#C7D2FE',
    text: '#141B4D',
    muted: '#4B5591',
    accent: '#4F46E5',
    accentHover: '#4338CA',
    accentSoft: '#E0E7FF',
    accentText: '#3730A3',
    sentBg: '#4338CA',
    canvasBg: '#EDF1FF',
    pattern: 'rgba(79, 70, 229, 0.07)',
  }),
  makeLightTheme('pastel_rainbow', 'Pastel Rainbow', 'purple_pastel', 'Soft prism accents on airy ivory', {
    bg: '#FCF9FF',
    surface: '#FFFFFF',
    surface2: '#F6F2FB',
    hover: '#EFE7F8',
    border: '#E5D9F2',
    text: '#221C35',
    muted: '#61567D',
    accent: '#8B5CF6',
    accentHover: '#7C3AED',
    accentSoft: '#F3E8FF',
    accentText: '#6D28D9',
    sentBg: '#7C3AED',
    canvasBg: '#FAF5FF',
    pattern: 'rgba(139, 92, 246, 0.07)',
    gradientHeader: 'linear-gradient(90deg, rgba(252,231,243,0.45), rgba(237,233,254,0.45), rgba(224,242,254,0.45))',
  }),
  makeLightTheme('peach_cream', 'Peach & Cream', 'purple_pastel', 'Warm apricot cream & terracotta accent', {
    bg: '#FFF8F3',
    surface: '#FFFFFF',
    surface2: '#FFF0E5',
    hover: '#FFE4D1',
    border: '#FCD5B8',
    text: '#3D1D0F',
    muted: '#7F523D',
    accent: '#EA580C',
    accentHover: '#C2410C',
    accentSoft: '#FFEDD5',
    accentText: '#9A3412',
    sentBg: '#C2410C',
    canvasBg: '#FFF3EA',
    pattern: 'rgba(234, 88, 12, 0.07)',
  }),

  // =========================================================================
  // C. ELEGANT & MINIMAL (7)
  // =========================================================================
  makeLightTheme('emerald_green', 'Emerald Green', 'elegant_minimal', 'Signature ChatWave precision', {
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    surface2: '#F1F5F9',
    hover: '#E2E8F0',
    border: '#E2E8F0',
    text: '#0F172A',
    muted: '#475569',
    accent: '#059669',
    accentHover: '#047857',
    accentSoft: '#ECFDF5',
    accentText: '#047857',
    sentBg: '#047857',
    canvasBg: '#F3F7F4',
    pattern: 'rgba(5, 150, 105, 0.06)',
  }),
  makeLightTheme('pure_white', 'Pure White', 'elegant_minimal', 'Ultra-crisp monochrome studio paper', {
    bg: '#FFFFFF',
    surface: '#FFFFFF',
    surface2: '#F4F4F5',
    hover: '#E4E4E7',
    border: '#E4E4E7',
    text: '#09090B',
    muted: '#52525B',
    accent: '#18181B',
    accentHover: '#27272A',
    accentSoft: '#F4F4F5',
    accentText: '#18181B',
    sentBg: '#18181B',
    canvasBg: '#FAFAFA',
    pattern: 'rgba(24, 24, 27, 0.05)',
  }),
  makeLightTheme('minimal_grey', 'Minimal Grey', 'elegant_minimal', 'Nordic stone neutrals & slate focus', {
    bg: '#F1F3F5',
    surface: '#F8F9FA',
    surface2: '#E9ECEF',
    hover: '#DEE2E6',
    border: '#CED4DA',
    text: '#1E242B',
    muted: '#495057',
    accent: '#334155',
    accentHover: '#1E293B',
    accentSoft: '#E2E8F0',
    accentText: '#1E293B',
    sentBg: '#334155',
    canvasBg: '#ECEFF2',
    pattern: 'rgba(51, 65, 85, 0.06)',
  }),
  makeDarkTheme('midnight_black', 'Midnight Black', 'elegant_minimal', 'True AMOLED black with emerald clarity', {
    bg: '#000000',
    surface: '#0A0D10',
    surface2: '#14191F',
    hover: '#1D242C',
    border: '#1F2937',
    text: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#10B981',
    accentHover: '#059669',
    accentSoft: '#064E3B',
    accentText: '#34D399',
    onAccent: '#032219',
    sentBg: '#065F46',
    recvBg: '#12171D',
    canvasBg: '#030507',
    pattern: 'rgba(16, 185, 129, 0.06)',
  }),
  makeDarkTheme('premium_dark', 'Premium Dark', 'elegant_minimal', 'Deep slate charcoal & warm champagne', {
    bg: '#0D1017',
    surface: '#141923',
    surface2: '#1C2230',
    hover: '#242C3D',
    border: '#283142',
    text: '#F1F5F9',
    muted: '#9AA5B8',
    accent: '#D97706',
    accentHover: '#B45309',
    accentSoft: '#3B2811',
    accentText: '#FBBF24',
    onAccent: '#FFFFFF',
    sentBg: '#92400E',
    recvBg: '#19202D',
    canvasBg: '#0A0D13',
    pattern: 'rgba(245, 158, 11, 0.06)',
  }),
  makeLightTheme('ocean_blue', 'Ocean Blue', 'elegant_minimal', 'Clean cobalt waves & serene whites', {
    bg: '#F0F7FF',
    surface: '#FFFFFF',
    surface2: '#E3F0FF',
    hover: '#D2E7FF',
    border: '#BFDBFE',
    text: '#0C2340',
    muted: '#3D5A80',
    accent: '#0284C7',
    accentHover: '#0369A1',
    accentSoft: '#E0F2FE',
    accentText: '#0369A1',
    sentBg: '#0369A1',
    canvasBg: '#EBF4FF',
    pattern: 'rgba(2, 132, 199, 0.07)',
  }),
  makeDarkTheme('royal_navy', 'Royal Navy', 'elegant_minimal', 'Maritime deep navy & sapphire highlights', {
    bg: '#081229',
    surface: '#0F1C3A',
    surface2: '#16274D',
    hover: '#1E3361',
    border: '#233A6B',
    text: '#F1F5FF',
    muted: '#9AB0DC',
    accent: '#38BDF8',
    accentHover: '#0EA5E9',
    accentSoft: '#16355E',
    accentText: '#7DD3FC',
    onAccent: '#062138',
    sentBg: '#0369A1',
    recvBg: '#132245',
    canvasBg: '#060E21',
    pattern: 'rgba(56, 189, 248, 0.07)',
  }),

  // =========================================================================
  // D. NATURE (6)
  // =========================================================================
  makeDarkTheme('forest_green', 'Forest Green', 'nature', 'Deep pine canopy & sage glow', {
    bg: '#07140E',
    surface: '#0E2017',
    surface2: '#142B20',
    hover: '#1B382A',
    border: '#1E3F2F',
    text: '#ECFDF5',
    muted: '#99C7B0',
    accent: '#22C55E',
    accentHover: '#16A34A',
    accentSoft: '#123A24',
    accentText: '#4ADE80',
    onAccent: '#042410',
    sentBg: '#15803D',
    recvBg: '#12261C',
    canvasBg: '#05100B',
    pattern: 'rgba(34, 197, 94, 0.07)',
  }),
  makeLightTheme('sunset', 'Sunset', 'nature', 'Golden dusk coral & amber twilight', {
    bg: '#FFF6F1',
    surface: '#FFFFFF',
    surface2: '#FFECE2',
    hover: '#FFDDD0',
    border: '#FDBA9B',
    text: '#431407',
    muted: '#8A482F',
    accent: '#E1522F',
    accentHover: '#C23D1C',
    accentSoft: '#FFE6DC',
    accentText: '#9A2E14',
    sentBg: '#C2410C',
    canvasBg: '#FFF1EA',
    pattern: 'rgba(225, 82, 47, 0.07)',
  }),
  makeLightTheme('ocean_breeze', 'Ocean Breeze', 'nature', 'Crisp seafoam teal & coastal air', {
    bg: '#F0FDFA',
    surface: '#FFFFFF',
    surface2: '#E1FAF5',
    hover: '#CCFBF1',
    border: '#99F6E4',
    text: '#0F332F',
    muted: '#2D6A63',
    accent: '#0D9488',
    accentHover: '#0F766E',
    accentSoft: '#CCFBF1',
    accentText: '#0F766E',
    sentBg: '#0F766E',
    canvasBg: '#EBFBF8',
    pattern: 'rgba(13, 148, 136, 0.07)',
  }),
  makeLightTheme('sky_blue', 'Sky Blue', 'nature', 'Clear sunlit sky & cerulean accents', {
    bg: '#F2FAFF',
    surface: '#FFFFFF',
    surface2: '#E5F4FF',
    hover: '#D2ECFF',
    border: '#BAE6FD',
    text: '#0C2D48',
    muted: '#3B698C',
    accent: '#0EA5E9',
    accentHover: '#0284C7',
    accentSoft: '#E0F2FE',
    accentText: '#0369A1',
    sentBg: '#0284C7',
    canvasBg: '#ECF7FF',
    pattern: 'rgba(14, 165, 233, 0.07)',
  }),
  makeLightTheme('mountain_mist', 'Mountain Mist', 'nature', 'Cool alpine fog & eucalyptus slate', {
    bg: '#F3F7F6',
    surface: '#FCFEFD',
    surface2: '#E6EEEC',
    hover: '#D7E4E1',
    border: '#C5D6D2',
    text: '#1A2E2B',
    muted: '#4A6662',
    accent: '#2F6F65',
    accentHover: '#23574F',
    accentSoft: '#DCECE9',
    accentText: '#1F5149',
    sentBg: '#2F6F65',
    canvasBg: '#EDF3F1',
    pattern: 'rgba(47, 111, 101, 0.07)',
  }),
  makeLightTheme('sakura_garden', 'Sakura Garden', 'nature', 'Blossom pink over moss-sage garden', {
    bg: '#FCF7F9',
    surface: '#FFFFFF',
    surface2: '#F6ECEF',
    hover: '#FBE0E9',
    border: '#F0CED9',
    text: '#291D21',
    muted: '#6B515A',
    accent: '#C9426C',
    accentHover: '#A82F55',
    accentSoft: '#FDE8EF',
    accentText: '#962247',
    sentBg: '#B8345E',
    canvasBg: '#F9F0F4',
    pattern: 'rgba(201, 66, 108, 0.07)',
  }),

  // =========================================================================
  // E. MODERN & COLORFUL (6)
  // =========================================================================
  makeDarkTheme('neon', 'Neon', 'modern_colorful', 'Electric cyan & lime on deep carbon', {
    bg: '#07090F',
    surface: '#0F131F',
    surface2: '#171D2E',
    hover: '#202940',
    border: '#25314D',
    text: '#F0FDFF',
    muted: '#93B4CC',
    accent: '#06B6D4',
    accentHover: '#0891B2',
    accentSoft: '#103542',
    accentText: '#22D3EE',
    onAccent: '#032026',
    sentBg: '#0E7490',
    recvBg: '#141B2B',
    canvasBg: '#05070C',
    pattern: 'rgba(34, 211, 238, 0.08)',
  }),
  makeDarkTheme('cyberpunk', 'Cyberpunk', 'modern_colorful', 'Synthwave magenta & neon amber', {
    bg: '#0C0714',
    surface: '#150D24',
    surface2: '#1F1336',
    hover: '#2C1B4A',
    border: '#3D2263',
    text: '#FDF4FF',
    muted: '#C0A4DB',
    accent: '#F43F5E',
    accentHover: '#E11D48',
    accentSoft: '#3D1229',
    accentText: '#FB7185',
    sentBg: '#BE185D',
    recvBg: '#19102C',
    canvasBg: '#090510',
    pattern: 'rgba(244, 63, 94, 0.08)',
  }),
  makeDarkTheme('aurora', 'Aurora', 'modern_colorful', 'Northern lights emerald & teal sky', {
    bg: '#06131A',
    surface: '#0C1E28',
    surface2: '#132B38',
    hover: '#1A3A4B',
    border: '#1D4255',
    text: '#ECFEFF',
    muted: '#8CC0D1',
    accent: '#2DD4BF',
    accentHover: '#14B8A6',
    accentSoft: '#0F3B3A',
    accentText: '#5EEAD4',
    onAccent: '#032421',
    sentBg: '#0F766E',
    recvBg: '#102531',
    canvasBg: '#050F15',
    pattern: 'rgba(45, 212, 191, 0.07)',
    gradientHeader: 'linear-gradient(120deg, rgba(15,118,110,0.3), rgba(29,78,216,0.2))',
  }),
  makeLightTheme('gradient_glow', 'Gradient Glow', 'modern_colorful', 'Vibrant indigo-violet luminous sheen', {
    bg: '#F5F3FF',
    surface: '#FFFFFF',
    surface2: '#EDE9FE',
    hover: '#E0D7FF',
    border: '#D8CEF9',
    text: '#1E143B',
    muted: '#5A4A85',
    accent: '#6366F1',
    accentHover: '#4F46E5',
    accentSoft: '#E0E7FF',
    accentText: '#4338CA',
    sentBg: '#4F46E5',
    canvasBg: '#F1EEFF',
    pattern: 'rgba(99, 102, 241, 0.07)',
    gradientHeader: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(236,72,153,0.10))',
  }),
  makeLightTheme('glassmorphism', 'Glassmorphism', 'modern_colorful', 'Cool frosted prism panels & depth', {
    bg: '#E8F2F9',
    surface: 'rgba(255, 255, 255, 0.82)',
    surface2: 'rgba(241, 247, 252, 0.78)',
    hover: 'rgba(224, 238, 249, 0.9)',
    border: '#C7DCEB',
    text: '#0F2233',
    muted: '#44627A',
    accent: '#2563EB',
    accentHover: '#1D4ED8',
    accentSoft: '#DBEAFE',
    accentText: '#1D4ED8',
    sentBg: '#1D4ED8',
    canvasBg: '#E3EEF7',
    pattern: 'rgba(37, 99, 235, 0.07)',
    glass: true,
    gradientHeader: 'linear-gradient(135deg, rgba(255,255,255,0.88), rgba(224,242,254,0.8))',
  }),
  makeLightTheme('material_modern', 'Material Modern', 'modern_colorful', 'Tonal indigo-coral expressive daylight', {
    bg: '#F4F5FA',
    surface: '#FFFFFF',
    surface2: '#EAECEF',
    hover: '#DFE3EA',
    border: '#D4DAE6',
    text: '#161B26',
    muted: '#4C566A',
    accent: '#0D9488',
    accentHover: '#0F766E',
    accentSoft: '#D1FAF5',
    accentText: '#0F766E',
    sentBg: '#0F766E',
    canvasBg: '#ECEFF5',
    pattern: 'rgba(13, 148, 136, 0.07)',
  }),
];

export const DEFAULT_THEME_ID = 'emerald_green';

export function getThemeById(themeId: string | null | undefined): ChatWaveTheme {
  return CHATWAVE_THEMES.find((t) => t.id === themeId) || CHATWAVE_THEMES.find((t) => t.id === DEFAULT_THEME_ID)!;
}

export function isValidThemeId(themeId: string): boolean {
  return CHATWAVE_THEMES.some((t) => t.id === themeId);
}
