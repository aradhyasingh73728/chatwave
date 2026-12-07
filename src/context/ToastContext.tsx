import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { toFriendlyErrorMessage } from '../lib/errorMessages';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
  showError: (err: unknown, fallback?: string) => void;
  showSuccess: (message: string) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DEDUPE_WINDOW_MS = 3500;
const AUTO_DISMISS_MS = 4200;
const MAX_TOASTS = 3;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const recentMessagesRef = useRef<Map<string, number>>(new Map());
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (rawMessage: string, type: ToastType = 'info') => {
      const message = rawMessage.trim();
      if (!message) return;

      const now = Date.now();
      const dedupeKey = `${type}:${message}`;
      const lastShown = recentMessagesRef.current.get(dedupeKey);
      if (lastShown && now - lastShown < DEDUPE_WINDOW_MS) {
        return;
      }
      recentMessagesRef.current.set(dedupeKey, now);

      const id = `toast-${now}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        const next = [...prev, { id, type, message }];
        return next.slice(-MAX_TOASTS);
      });

      const timer = setTimeout(() => {
        dismissToast(id);
      }, AUTO_DISMISS_MS);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  const showError = useCallback(
    (err: unknown, fallback?: string) => {
      const friendly = toFriendlyErrorMessage(err, fallback);
      if (friendly === 'Cancelled.') return;
      showToast(friendly, 'error');
    },
    [showToast]
  );

  const showSuccess = useCallback(
    (message: string) => {
      showToast(message, 'success');
    },
    [showToast]
  );

  return (
    <ToastContext.Provider value={{ showToast, showError, showSuccess, dismissToast }}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[120] w-[calc(100%-1.5rem)] max-w-md flex flex-col gap-2 pointer-events-none pt-safe"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border shadow-lg backdrop-blur-md text-xs font-medium transition-all ${
                t.type === 'error'
                  ? 'bg-red-950/90 border-red-700/70 text-red-100'
                  : t.type === 'success'
                    ? 'bg-emerald-950/90 border-emerald-700/70 text-emerald-100'
                    : 'bg-[var(--cw-surface)]/95 border-[var(--cw-border)] text-[var(--cw-text)]'
              }`}
            >
              {t.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              ) : t.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <Info className="w-4 h-4 text-[var(--cw-accent)] shrink-0" />
              )}
              <span className="flex-1 leading-snug">{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss alert"
                className="p-1 rounded-lg hover:bg-white/10 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: () => undefined,
      showError: () => undefined,
      showSuccess: () => undefined,
      dismissToast: () => undefined,
    };
  }
  return ctx;
}
