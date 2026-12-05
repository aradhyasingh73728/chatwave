import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHATWAVE_THEMES,
  DEFAULT_THEME_ID,
  THEME_CATEGORIES,
  getThemeById,
  isValidThemeId,
} from '../src/lib/themes.js';
import {
  BUILTIN_WALLPAPERS,
  DEFAULT_WALLPAPER_CONFIG,
  WALLPAPER_CATEGORIES,
  resolveWallpaperVisuals,
} from '../src/lib/wallpapers.js';
import {
  DEFAULT_FONT_ID,
  FONT_PRESETS,
  MULTILINGUAL_FONT_PREVIEW,
  getFontPreset,
} from '../src/lib/fonts.js';

test('Theme catalog: provides 35 unique themes across all 5 categories with complete semantic tokens', () => {
  assert.equal(THEME_CATEGORIES.length, 5);
  assert.equal(CHATWAVE_THEMES.length, 35);

  const ids = new Set(CHATWAVE_THEMES.map((t) => t.id));
  assert.equal(ids.size, 35, 'Every theme ID must be unique');

  for (const cat of THEME_CATEGORIES) {
    const count = CHATWAVE_THEMES.filter((t) => t.category === cat.id).length;
    assert.ok(count >= 5, `Category ${cat.id} should include multiple curated themes (found ${count})`);
  }

  assert.equal(isValidThemeId(DEFAULT_THEME_ID), true);
  assert.equal(getThemeById('nonexistent_theme').id, DEFAULT_THEME_ID);

  for (const theme of CHATWAVE_THEMES) {
    assert.ok(theme.name.length > 0);
    assert.ok(theme.tokens.bg.startsWith('#'));
    assert.ok(theme.tokens.surface.length > 0);
    assert.ok(theme.tokens.accent.startsWith('#'));
    assert.ok(theme.tokens.sentBg.startsWith('#'));
    assert.ok(theme.tokens.sentText.startsWith('#'));
    assert.ok(theme.tokens.recvText.startsWith('#'));
  }
});

test('Wallpapers catalog: covers all 9 collections and clamps brightness & scrim safely', () => {
  assert.equal(WALLPAPER_CATEGORIES.length, 9);
  const presetIds = new Set(BUILTIN_WALLPAPERS.map((w) => w.id));
  assert.equal(presetIds.size, BUILTIN_WALLPAPERS.length);

  for (const category of WALLPAPER_CATEGORIES) {
    const count = BUILTIN_WALLPAPERS.filter((w) => w.category === category.id).length;
    assert.ok(count >= 2, `Wallpaper category ${category.id} must have presets`);
  }

  const defaultVisuals = resolveWallpaperVisuals(DEFAULT_WALLPAPER_CONFIG, false);
  assert.equal(defaultVisuals.scrimStyle.backgroundColor, 'transparent');

  const clampedVisuals = resolveWallpaperVisuals(
    {
      kind: 'custom',
      id: 'user_photo',
      imageUrl: 'https://example.com/photo.jpg',
      brightness: 10, // clamped to 30
      overlayOpacity: 95, // clamped to 80
    },
    true
  );
  assert.equal(clampedVisuals.layerStyle.filter, 'brightness(0.3)');
  assert.equal(clampedVisuals.scrimStyle.backgroundColor, 'rgba(0, 0, 0, 0.8)');
});

test('Font presets: includes 8 presets with Devanagari support and bilingual preview text', () => {
  assert.equal(FONT_PRESETS.length, 8);
  const ids = new Set(FONT_PRESETS.map((f) => f.id));
  assert.equal(ids.size, 8);

  for (const preset of FONT_PRESETS) {
    assert.ok(
      preset.sansStack.includes('Noto Sans Devanagari'),
      `Font ${preset.id} sansStack must include Noto Sans Devanagari fallback`
    );
    assert.ok(
      preset.displayStack.includes('Noto Sans Devanagari'),
      `Font ${preset.id} displayStack must include Noto Sans Devanagari fallback`
    );
  }

  assert.equal(getFontPreset('missing').id, DEFAULT_FONT_ID);
  assert.match(MULTILINGUAL_FONT_PREVIEW, /[\u0900-\u097F]/); // Contains Devanagari characters
});
