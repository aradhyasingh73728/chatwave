import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({
  variant = 'button',
  showUnavailableNotice = false,
  className = '',
}: {
  variant?: 'button' | 'icon' | 'card';
  showUnavailableNotice?: boolean;
  className?: string;
}) {
  const { isInstallable, isInstalled, isIOS, isNative, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Never show web install prompt inside native Capacitor APK or when already installed in standalone mode
  if (isNative || isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    setInstalling(true);
    setFeedback(null);
    try {
      const outcome = await install();
      if (outcome === 'dismissed') {
        setFeedback('Installation was dismissed. You can install ChatWave anytime from your browser menu or here.');
      } else if (outcome === 'unavailable') {
        setFeedback('Browser install prompt is not available right now. Use your browser menu → Install App.');
      }
    } finally {
      setInstalling(false);
    }
  };

  if (variant === 'icon') {
    if (!isInstallable) return null;
    return (
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        disabled={installing}
        title="Install ChatWave"
        aria-label="Install ChatWave"
        className={`w-10 h-10 rounded-xl flex items-center justify-center text-[var(--cw-accent-text)] bg-[var(--cw-accent-soft)] hover:opacity-90 transition-opacity ${className}`}
      >
        <Download className="w-4 h-4" />
      </button>
    );
  }

  if (variant === 'button') {
    if (isInstallable) {
      return (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          disabled={installing}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold transition-colors disabled:opacity-50 ${className}`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>{installing ? 'Opening...' : 'Install ChatWave'}</span>
        </button>
      );
    }

    if (isIOS) {
      return (
        <>
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--cw-border)] bg-[var(--cw-surface-2)] text-xs font-semibold text-[var(--cw-text)] hover:bg-[var(--cw-surface-hover)] transition-colors ${className}`}
          >
            <Share className="w-3.5 h-3.5 text-[var(--cw-accent)]" />
            <span>Install ChatWave</span>
          </button>
          {showIOSGuide && <IOSInstallModal onClose={() => setShowIOSGuide(false)} />}
        </>
      );
    }

    return null;
  }

  // Card variant for Settings screen
  return (
    <div className={`p-4 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--cw-accent-soft)] text-[var(--cw-accent-text)] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--cw-text)]">Install ChatWave App</h3>
            <p className="text-xs text-[var(--cw-text-muted)]">
              {isInstallable
                ? 'Install ChatWave on your home screen or desktop for a standalone app experience.'
                : isIOS
                  ? 'Add ChatWave to your iPhone or iPad Home Screen via Safari.'
                  : 'Installable via supported browsers (Android Chrome, Desktop Chrome, Edge) over HTTPS.'}
            </p>
          </div>
        </div>

        {isInstallable ? (
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            disabled={installing}
            className="min-h-[38px] px-4 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {installing ? 'Installing...' : 'Install ChatWave'}
          </button>
        ) : isIOS ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="min-h-[38px] px-4 rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <Share className="w-3.5 h-3.5" />
            How to Install
          </button>
        ) : showUnavailableNotice ? (
          <span className="text-[11px] font-medium text-[var(--cw-text-muted)] shrink-0">
            Use browser menu → Install
          </span>
        ) : null}
      </div>

      {feedback && (
        <p className="text-xs text-[var(--cw-text-muted)]">{feedback}</p>
      )}

      {showIOSGuide && <IOSInstallModal onClose={() => setShowIOSGuide(false)} />}
    </div>
  );
}

function IOSInstallModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display font-bold text-base text-[var(--cw-text)]">
            Install ChatWave on iOS
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <ol className="list-decimal list-inside space-y-2 text-xs text-[var(--cw-text-muted)] leading-relaxed">
          <li>
            Open this page in <strong className="text-[var(--cw-text)]">Safari</strong>.
          </li>
          <li>
            Tap the <strong className="text-[var(--cw-text)]">Share</strong> button in Safari&apos;s toolbar.
          </li>
          <li>
            Scroll down and tap <strong className="text-[var(--cw-text)]">Add to Home Screen</strong>, then tap <strong className="text-[var(--cw-text)]">Add</strong>.
          </li>
        </ol>
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[40px] rounded-xl bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] text-xs font-semibold"
        >
          Got It
        </button>
      </div>
    </div>
  );
}
