import React, { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({
  variant = 'button',
  showUnavailableNotice = false,
  showFallbackGuide = false,
  className = '',
}: {
  variant?: 'button' | 'compact' | 'icon' | 'card';
  showUnavailableNotice?: boolean;
  showFallbackGuide?: boolean;
  className?: string;
}) {
  const { isInstallable, isInstalled, isIOS, isAndroid, isNative, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showBrowserGuide, setShowBrowserGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Never show web install UI inside native Capacitor APK or when already installed in standalone mode
  if (isNative || isInstalled) {
    return null;
  }

  const handleInstallAction = async () => {
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }

    if (!isInstallable) {
      setShowBrowserGuide(true);
      return;
    }

    setInstalling(true);
    setFeedback(null);
    try {
      const outcome = await install();
      if (outcome === 'dismissed') {
        setFeedback('Installation was cancelled. Tap Install anytime or use your browser menu.');
      } else if (outcome === 'unavailable') {
        setShowBrowserGuide(true);
      }
    } finally {
      setInstalling(false);
    }
  };

  if (variant === 'icon') {
    if (!isInstallable && !isIOS && !showFallbackGuide) return null;
    return (
      <>
        <button
          type="button"
          onClick={() => void handleInstallAction()}
          disabled={installing}
          title="Install ChatWave App"
          aria-label="Install ChatWave App"
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
            isInstallable
              ? 'text-[var(--cw-on-accent)] bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] shadow-xs'
              : 'text-[var(--cw-accent-text)] bg-[var(--cw-accent-soft)] hover:opacity-90'
          } ${className}`}
        >
          <Download className="w-4 h-4" />
        </button>
        {showIOSGuide && <IOSInstallModal onClose={() => setShowIOSGuide(false)} />}
        {showBrowserGuide && (
          <BrowserInstallModal isAndroid={isAndroid} onClose={() => setShowBrowserGuide(false)} />
        )}
      </>
    );
  }

  if (variant === 'compact') {
    if (!isInstallable && !isIOS && !showFallbackGuide) return null;
    return (
      <>
        <button
          type="button"
          onClick={() => void handleInstallAction()}
          disabled={installing}
          title="Install ChatWave App"
          aria-label="Install ChatWave App"
          className={`h-[38px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors disabled:opacity-50 shrink-0 ${
            isInstallable
              ? 'bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)] shadow-xs'
              : 'bg-[var(--cw-accent-soft)] text-[var(--cw-accent-text)] hover:opacity-90'
          } ${className}`}
        >
          {isIOS ? <Share className="w-3.5 h-3.5 shrink-0" /> : <Download className="w-3.5 h-3.5 shrink-0" />}
          <span>{installing ? '...' : 'Install'}</span>
        </button>
        {showIOSGuide && <IOSInstallModal onClose={() => setShowIOSGuide(false)} />}
        {showBrowserGuide && (
          <BrowserInstallModal isAndroid={isAndroid} onClose={() => setShowBrowserGuide(false)} />
        )}
      </>
    );
  }

  if (variant === 'button') {
    if (!isInstallable && !isIOS && !showFallbackGuide) return null;
    return (
      <>
        <button
          type="button"
          onClick={() => void handleInstallAction()}
          disabled={installing}
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
            isInstallable
              ? 'bg-[var(--cw-accent)] hover:bg-[var(--cw-accent-hover)] text-[var(--cw-on-accent)]'
              : 'border border-[var(--cw-border)] bg-[var(--cw-surface-2)] text-[var(--cw-text)] hover:bg-[var(--cw-surface-hover)]'
          } ${className}`}
        >
          {isIOS ? (
            <Share className="w-3.5 h-3.5 text-[var(--cw-accent)]" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>{installing ? 'Opening...' : 'Install ChatWave App'}</span>
        </button>
        {showIOSGuide && <IOSInstallModal onClose={() => setShowIOSGuide(false)} />}
        {showBrowserGuide && (
          <BrowserInstallModal isAndroid={isAndroid} onClose={() => setShowBrowserGuide(false)} />
        )}
      </>
    );
  }

  // Card variant for Settings screen
  return (
    <div className={`p-4 rounded-xl bg-[var(--cw-surface-2)] border border-[var(--cw-border)] space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/icons/icon-192.png"
            alt="ChatWave App Icon"
            className="w-11 h-11 rounded-xl border border-[var(--cw-border)] object-cover shrink-0"
          />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--cw-text)]">Install ChatWave App</h3>
            <p className="text-xs text-[var(--cw-text-muted)]">
              {isInstallable
                ? 'Install ChatWave on your home screen for a fast, full-screen standalone app experience.'
                : isIOS
                  ? 'Add ChatWave to your iPhone or iPad Home Screen via Safari.'
                  : isAndroid
                    ? 'Install ChatWave on your Android home screen directly from Chrome or Edge.'
                    : 'Install ChatWave as a standalone app from Chrome, Edge, or your mobile browser.'}
            </p>
          </div>
        </div>

        {isInstallable ? (
          <button
            type="button"
            onClick={() => void handleInstallAction()}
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
        ) : showFallbackGuide || showUnavailableNotice ? (
          <button
            type="button"
            onClick={() => setShowBrowserGuide(true)}
            className="min-h-[38px] px-4 rounded-xl bg-[var(--cw-accent-soft)] text-[var(--cw-accent-text)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <Smartphone className="w-3.5 h-3.5" />
            Install Guide
          </button>
        ) : null}
      </div>

      {feedback && (
        <p className="text-xs text-[var(--cw-text-muted)]">{feedback}</p>
      )}

      {showIOSGuide && <IOSInstallModal onClose={() => setShowIOSGuide(false)} />}
      {showBrowserGuide && (
        <BrowserInstallModal isAndroid={isAndroid} onClose={() => setShowBrowserGuide(false)} />
      )}
    </div>
  );
}

function IOSInstallModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4 shadow-xl text-left">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/apple-touch-icon.png"
              alt="ChatWave"
              className="w-9 h-9 rounded-xl border border-[var(--cw-border)]"
            />
            <h3 className="font-display font-bold text-base text-[var(--cw-text)]">
              Install ChatWave on iOS
            </h3>
          </div>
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
            Open ChatWave in <strong className="text-[var(--cw-text)]">Safari</strong>.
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

function BrowserInstallModal({
  isAndroid,
  onClose,
}: {
  isAndroid: boolean;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--cw-surface)] border border-[var(--cw-border)] p-5 space-y-4 shadow-xl text-left">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/icon-192.png"
              alt="ChatWave"
              className="w-9 h-9 rounded-xl border border-[var(--cw-border)]"
            />
            <h3 className="font-display font-bold text-base text-[var(--cw-text)]">
              Install ChatWave App
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center hover:bg-[var(--cw-surface-hover)] text-[var(--cw-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isAndroid ? (
          <ol className="list-decimal list-inside space-y-2 text-xs text-[var(--cw-text-muted)] leading-relaxed">
            <li>
              Make sure you opened ChatWave in <strong className="text-[var(--cw-text)]">Google Chrome</strong> or <strong className="text-[var(--cw-text)]">Edge</strong> (if inside WhatsApp/Instagram, tap &ldquo;Open in Chrome&rdquo; first).
            </li>
            <li>
              Tap the <strong className="text-[var(--cw-text)] inline-flex items-center gap-0.5"><MoreVertical className="w-3.5 h-3.5 inline" /> browser menu</strong> in the top-right corner.
            </li>
            <li>
              Tap <strong className="text-[var(--cw-text)]">Install app</strong> or <strong className="text-[var(--cw-text)]">Add to Home screen</strong>, then confirm <strong className="text-[var(--cw-text)]">Install</strong>.
            </li>
          </ol>
        ) : (
          <ol className="list-decimal list-inside space-y-2 text-xs text-[var(--cw-text-muted)] leading-relaxed">
            <li>
              Open ChatWave in <strong className="text-[var(--cw-text)]">Google Chrome</strong>, <strong className="text-[var(--cw-text)]">Edge</strong>, or a supported mobile browser over HTTPS.
            </li>
            <li>
              Click the <strong className="text-[var(--cw-text)]">Install</strong> icon in the address bar or open the browser menu (<strong className="text-[var(--cw-text)]">⋮</strong>).
            </li>
            <li>
              Choose <strong className="text-[var(--cw-text)]">Install ChatWave</strong> / <strong className="text-[var(--cw-text)]">Add to Home screen</strong>.
            </li>
          </ol>
        )}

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
