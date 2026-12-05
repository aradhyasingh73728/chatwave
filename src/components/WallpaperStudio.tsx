import React, { useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { WallpaperConfig } from '../../shared/types';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../lib/api';
import {
  BUILTIN_WALLPAPERS,
  DEFAULT_WALLPAPER_CONFIG,
  resolveWallpaperVisuals,
  WALLPAPER_CATEGORIES,
  type WallpaperCategory,
} from '../lib/wallpapers';

export function WallpaperStudio({
  initialConfig,
  title = 'Chat Wallpaper',
  subtitle = 'Choose a curated backdrop or upload a photo from your device.',
  saving = false,
  onApply,
  onReset,
  compact = false,
}: {
  initialConfig: WallpaperConfig | null | undefined;
  title?: string;
  subtitle?: string;
  saving?: boolean;
  onApply: (config: WallpaperConfig) => Promise<void> | void;
  onReset?: () => Promise<void> | void;
  compact?: boolean;
}) {
  const { resolvedDark } = useTheme();
  const [draft, setDraft] = useState<WallpaperConfig>(
    initialConfig || DEFAULT_WALLPAPER_CONFIG
  );
  const [activeCategory, setActiveCategory] = useState<WallpaperCategory>(() => {
    if (initialConfig?.kind === 'preset' && initialConfig.id) {
      const found = BUILTIN_WALLPAPERS.find((w) => w.id === initialConfig.id);
      if (found) return found.category;
    }
    return 'minimal_aesthetic';
  });
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categoryWallpapers = useMemo(
    () => BUILTIN_WALLPAPERS.filter((w) => w.category === activeCategory),
    [activeCategory]
  );

  const previewVisuals = useMemo(
    () => resolveWallpaperVisuals(draft, resolvedDark),
    [draft, resolvedDark]
  );

  const handleUploadCustomImage = async (file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFeedback('Please choose a JPG, PNG, or WebP image under 10 MB.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFeedback('Wallpaper image must be 10 MB or smaller.');
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('bucket', 'wallpapers');
      const res = await apiRequest<{
        url: string;
        storage_path?: string;
        attachment?: { storage_path: string };
      }>('/api/media/upload', {
        method: 'POST',
        body: fd,
      });
      const storagePath = res.storage_path || res.attachment?.storage_path;
      setDraft((prev) => ({
        kind: 'custom',
        id: 'custom_upload',
        storagePath: storagePath || null,
        imageUrl: res.url,
        brightness: prev.brightness ?? 100,
        overlayOpacity: prev.overlayOpacity ?? 15,
      }));
      setFeedback('Photo uploaded. Adjust brightness/dimming below and click Apply.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to upload wallpaper image.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-base text-[var(--cw-text)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--cw-accent)]" />
            {title}
          </h3>
          <p className="text-xs text-[var(--cw-text-muted)] mt-0.5">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadCustomImage(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[40px] px-3.5 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] hover:bg-[var(--cw-surface-hover)] text-xs font-medium text-[var(--cw-text)] inline-flex items-center gap-1.5"
          >
            <ImagePlus className="w-4 h-4 text-[var(--cw-accent)]" />
            {uploading ? 'Uploading...' : 'Choose Photo'}
          </button>
          {onReset && (
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setDraft(DEFAULT_WALLPAPER_CONFIG);
                await onReset();
                setFeedback('Wallpaper reset to default.');
              }}
              className="min-h-[40px] px-3 rounded-xl border border-[var(--cw-border)] text-xs font-medium text-[var(--cw-text-muted)] hover:text-[var(--cw-text)] inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>
      </div>

      {/* Live Preview Canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--cw-border)] h-44 flex flex-col justify-between p-4">
        <div
          aria-hidden="true"
          className="absolute inset-0 transition-all duration-200"
          style={previewVisuals.layerStyle}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 transition-all duration-200 pointer-events-none"
          style={previewVisuals.scrimStyle}
        />
        <div className="relative z-10 flex justify-start">
          <div
            style={{
              backgroundColor: 'var(--cw-recv-bg)',
              color: 'var(--cw-recv-text)',
              borderColor: 'var(--cw-recv-border)',
            }}
            className="max-w-[75%] px-3.5 py-2 border text-xs cw-bubble-radius rounded-bl-sm shadow-xs"
          >
            <p className="cw-msg-text">Namaste! Wallpaper live preview ✨</p>
          </div>
        </div>
        <div className="relative z-10 flex justify-end">
          <div
            style={{
              backgroundColor: 'var(--cw-sent-bg)',
              color: 'var(--cw-sent-text)',
            }}
            className="max-w-[75%] px-3.5 py-2 text-xs cw-bubble-radius rounded-br-sm shadow-xs"
          >
            <p className="cw-msg-text">Looks clean and super readable!</p>
            <p className="text-[10px] text-right mt-0.5 font-mono" style={{ color: 'var(--cw-sent-meta)' }}>
              10:42 AM ✓✓
            </p>
          </div>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {WALLPAPER_CATEGORIES.map((cat) => {
          const active = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-medium whitespace-nowrap transition-colors border ${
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

      {/* Built-in Wallpaper Swatches */}
      <div className={`grid ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'} gap-2.5`}>
        {categoryWallpapers.map((wp) => {
          const selected = draft.kind === 'preset' && draft.id === wp.id;
          return (
            <button
              key={wp.id}
              type="button"
              onClick={() =>
                setDraft((prev) => ({
                  kind: 'preset',
                  id: wp.id,
                  storagePath: null,
                  imageUrl: null,
                  brightness: prev.brightness ?? 100,
                  overlayOpacity: prev.overlayOpacity ?? 0,
                }))
              }
              className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
                selected
                  ? 'border-[var(--cw-accent)] ring-2 ring-[var(--cw-accent)]/30'
                  : 'border-[var(--cw-border)] hover:opacity-95'
              }`}
            >
              <div
                className="h-20 w-full"
                style={{
                  backgroundColor: wp.backgroundColor,
                  backgroundImage: wp.backgroundImage,
                  backgroundSize: wp.backgroundSize || 'cover',
                }}
              />
              {selected && (
                <span
                  style={{ backgroundColor: 'var(--cw-accent)', color: 'var(--cw-on-accent)' }}
                  className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center"
                >
                  <Check className="w-3 h-3" />
                </span>
              )}
              <div className="px-2.5 py-2 bg-[var(--cw-surface)] border-t border-[var(--cw-border)]">
                <p className="text-xs font-medium truncate text-[var(--cw-text)]">{wp.name}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Brightness & Dim Overlay Controls */}
      <div className="p-3.5 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--cw-text)]">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--cw-accent)]" />
          Brightness &amp; Readability Scrim
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1 text-xs">
            <div className="flex justify-between text-[var(--cw-text-muted)]">
              <span>Brightness</span>
              <span className="font-mono tabular-nums">{draft.brightness ?? 100}%</span>
            </div>
            <input
              type="range"
              min={30}
              max={100}
              step={5}
              value={draft.brightness ?? 100}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, brightness: Number(e.target.value) }))
              }
              className="w-full accent-[var(--cw-accent)]"
            />
          </label>
          <label className="space-y-1 text-xs">
            <div className="flex justify-between text-[var(--cw-text-muted)]">
              <span>Soft Overlay</span>
              <span className="font-mono tabular-nums">{draft.overlayOpacity ?? 0}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={80}
              step={5}
              value={draft.overlayOpacity ?? 0}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, overlayOpacity: Number(e.target.value) }))
              }
              className="w-full accent-[var(--cw-accent)]"
            />
          </label>
        </div>
      </div>

      {feedback && (
        <p className="text-xs text-[var(--cw-accent-text)] bg-[var(--cw-accent-soft)] px-3 py-2 rounded-xl">
          {feedback}
        </p>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            await onApply(draft);
            setFeedback('Wallpaper applied.');
          }}
          className="min-h-[42px] px-5 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold disabled:opacity-50"
        >
          {saving ? 'Applying...' : 'Apply Wallpaper'}
        </button>
      </div>
    </div>
  );
}
