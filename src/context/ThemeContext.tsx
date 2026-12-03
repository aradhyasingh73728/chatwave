import React, { createContext, useContext, useEffect, useState } from 'react';
import type { ThemeMode } from '../../shared/types';

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedDark: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleDark: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('chatwave_theme') as ThemeMode | null;
    return saved && ['light', 'dark', 'system'].includes(saved) ? saved : 'light';
  });

  const [systemDark, setSystemDark] = useState<boolean>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const resolvedDark = theme === 'dark' || (theme === 'system' && systemDark);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [resolvedDark]);

  const setTheme = (mode: ThemeMode) => {
    localStorage.setItem('chatwave_theme', mode);
    setThemeState(mode);
  };

  const toggleDark = () => {
    setTheme(resolvedDark ? 'light' : 'dark');
  };

  return (
    <ThemeContext.Provider value={{ theme, resolvedDark, setTheme, toggleDark }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
