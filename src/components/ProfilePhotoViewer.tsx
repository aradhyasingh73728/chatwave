import React, { useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';

export interface ProfilePhotoViewerProps {
  open: boolean;
  src?: string | null;
  name: string;
  subtitle?: string | null;
  canEdit?: boolean;
  onUploadNew?: (file: File) => void;
  onRemovePhoto?: () => void;
  onClose: () => void;
}

export function ProfilePhotoViewer({
  open,
  src,
  name,
  subtitle,
  canEdit,
  onUploadNew,
  onRemovePhoto,
  onClose,
}: ProfilePhotoViewerProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const draggingRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const pinchDistRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      setScale(1);
      setOffset({ x: 0, y: 0 });
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const initials = (name || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  const resetZoom = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const adjustZoom = (delta: number) => {
    setScale((prev) => {
      const next = Math.min(3.5, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Profile photo of ${name}`}
      className="fixed inset-0 z-[70] bg-black/92 backdrop-blur-md flex flex-col pt-safe pb-safe select-none animate-cw-fade"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Top Bar */}
      <header className="px-4 py-3 flex items-center justify-between gap-3 text-white bg-gradient-to-b from-black/60 to-transparent shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-base truncate">{name}</h2>
            {subtitle && (
              <p className="text-xs text-white/70 truncate">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {src && (
            <>
              <button
                type="button"
                onClick={() => adjustZoom(-0.5)}
                disabled={scale <= 1}
                aria-label="Zoom out"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-white/10 disabled:opacity-40"
              >
                <ZoomOut className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(0.5)}
                disabled={scale >= 3.5}
                aria-label="Zoom in"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-white/10 disabled:opacity-40"
              >
                <ZoomIn className="w-5 h-5" />
              </button>
              {scale > 1 && (
                <button
                  type="button"
                  onClick={resetZoom}
                  aria-label="Reset zoom"
                  className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-white/10"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Center Stage */}
      <div
        className="flex-1 flex items-center justify-center overflow-hidden p-4 touch-none"
        onWheel={(e) => {
          if (!src) return;
          e.preventDefault();
          adjustZoom(e.deltaY < 0 ? 0.25 : -0.25);
        }}
        onPointerDown={(e) => {
          if (!src || scale <= 1) return;
          draggingRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            origX: offset.x,
            origY: offset.y,
          };
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current.active) return;
          setOffset({
            x: draggingRef.current.origX + (e.clientX - draggingRef.current.startX),
            y: draggingRef.current.origY + (e.clientY - draggingRef.current.startY),
          });
        }}
        onPointerUp={() => {
          draggingRef.current.active = false;
        }}
        onPointerCancel={() => {
          draggingRef.current.active = false;
        }}
        onTouchMove={(e) => {
          if (!src || e.touches.length !== 2) return;
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          if (pinchDistRef.current !== null) {
            const diff = dist - pinchDistRef.current;
            adjustZoom(diff * 0.008);
          }
          pinchDistRef.current = dist;
        }}
        onTouchEnd={() => {
          pinchDistRef.current = null;
        }}
      >
        {src ? (
          <img
            src={src}
            alt={name}
            referrerPolicy="no-referrer"
            onDoubleClick={() => (scale > 1 ? resetZoom() : setScale(2))}
            style={{
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
              transition: draggingRef.current.active ? 'none' : 'transform 160ms ease-out',
            }}
            className="max-h-[78dvh] max-w-[92vw] rounded-2xl object-contain cursor-grab active:cursor-grabbing"
          />
        ) : (
          <div className="flex flex-col items-center gap-4 text-center">
            <div
              className="w-44 h-44 rounded-full flex items-center justify-center font-display text-5xl font-bold text-white border border-white/20"
              style={{ background: 'var(--cw-accent)' }}
            >
              {initials}
            </div>
            <p className="text-sm text-white/70">No profile photo available</p>
          </div>
        )}
      </div>

      {/* Optional Own Profile Controls */}
      {canEdit && (
        <footer className="px-4 py-4 flex items-center justify-center gap-3 shrink-0">
          {onUploadNew && (
            <label className="min-h-[44px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer">
              <Camera className="w-4 h-4" />
              {src ? 'Change Photo' : 'Upload Photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadNew(file);
                  e.target.value = '';
                }}
              />
            </label>
          )}
          {src && onRemovePhoto && (
            <button
              type="button"
              onClick={onRemovePhoto}
              className="min-h-[44px] px-4 rounded-xl bg-red-600/80 hover:bg-red-600 text-white text-sm font-medium inline-flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Remove Photo
            </button>
          )}
        </footer>
      )}
    </div>
  );
}
