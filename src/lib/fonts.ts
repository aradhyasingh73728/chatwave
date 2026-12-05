export type FontCategory =
  | 'modern_rounded'
  | 'minimal'
  | 'elegant_serif'
  | 'playful'
  | 'high_readability';

export interface FontPreset {
  id: string;
  name: string;
  category: FontCategory;
  categoryLabel: string;
  sansStack: string;
  displayStack: string;
  description: string;
}

export const FONT_PRESETS: FontPreset[] = [
  {
    id: 'plus_jakarta',
    name: 'Plus Jakarta & Devanagari',
    category: 'modern_rounded',
    categoryLabel: 'Modern Rounded',
    sansStack: "'DM Sans', 'Noto Sans Devanagari', system-ui, -apple-system, sans-serif",
    displayStack: "'Plus Jakarta Sans', 'Noto Sans Devanagari', system-ui, sans-serif",
    description: 'Signature crisp geometric UI with full Hindi & English clarity',
  },
  {
    id: 'poppins_hind',
    name: 'Poppins Soft',
    category: 'modern_rounded',
    categoryLabel: 'Modern Rounded',
    sansStack: "'Poppins', 'Hind', 'Noto Sans Devanagari', system-ui, sans-serif",
    displayStack: "'Poppins', 'Hind', 'Noto Sans Devanagari', system-ui, sans-serif",
    description: 'Friendly rounded strokes tailored for Hinglish & Devanagari chats',
  },
  {
    id: 'nunito_mukta',
    name: 'Nunito Playful',
    category: 'playful',
    categoryLabel: 'Playful',
    sansStack: "'Nunito', 'Mukta', 'Noto Sans Devanagari', system-ui, sans-serif",
    displayStack: "'Nunito', 'Mukta', 'Noto Sans Devanagari', system-ui, sans-serif",
    description: 'Warm pillowy curves suited for pastel & cute themes',
  },
  {
    id: 'bricolage',
    name: 'Bricolage Studio',
    category: 'playful',
    categoryLabel: 'Playful',
    sansStack: "'DM Sans', 'Noto Sans Devanagari', system-ui, sans-serif",
    displayStack: "'Bricolage Grotesque', 'Noto Sans Devanagari', system-ui, sans-serif",
    description: 'Expressive editorial headers with clean chat legibility',
  },
  {
    id: 'system_minimal',
    name: 'Native System Minimal',
    category: 'minimal',
    categoryLabel: 'Minimal',
    sansStack: "system-ui, -apple-system, 'Noto Sans Devanagari', sans-serif",
    displayStack: "system-ui, -apple-system, 'Noto Sans Devanagari', sans-serif",
    description: 'Zero-weight native Android & desktop system typography',
  },
  {
    id: 'playfair_serif',
    name: 'Playfair Editorial',
    category: 'elegant_serif',
    categoryLabel: 'Elegant Serif',
    sansStack: "'Merriweather', 'Noto Sans Devanagari', Georgia, serif",
    displayStack: "'Playfair Display', 'Noto Sans Devanagari', Georgia, serif",
    description: 'Refined classic serif headings & comfortable storybook body text',
  },
  {
    id: 'hind_readability',
    name: 'Hind High-Readability',
    category: 'high_readability',
    categoryLabel: 'High Readability',
    sansStack: "'Hind', 'Noto Sans Devanagari', 'DM Sans', system-ui, sans-serif",
    displayStack: "'Mukta', 'Hind', 'Noto Sans Devanagari', system-ui, sans-serif",
    description: 'Wide open apertures engineered for effortless English, Hindi & Hinglish',
  },
  {
    id: 'mukta_balanced',
    name: 'Mukta Bilingual',
    category: 'high_readability',
    categoryLabel: 'High Readability',
    sansStack: "'Mukta', 'Noto Sans Devanagari', system-ui, sans-serif",
    displayStack: "'Mukta', 'Noto Sans Devanagari', system-ui, sans-serif",
    description: 'Harmonized Latin and Devanagari x-heights for long chats',
  },
];

export const DEFAULT_FONT_ID = 'plus_jakarta';

export function getFontPreset(id: string | null | undefined): FontPreset {
  return FONT_PRESETS.find((f) => f.id === id) || FONT_PRESETS[0];
}

export const MULTILINGUAL_FONT_PREVIEW =
  'Namaste! Kal 7 PM milte hain? नमस्ते, सब बढ़िया है ✨';
