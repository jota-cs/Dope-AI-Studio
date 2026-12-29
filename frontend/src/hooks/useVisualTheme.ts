import { useCallback, useLayoutEffect, useState } from 'react';

export type VisualTheme = 'default' | 'steam_vgui2';

const STORAGE_KEY = 'dope_studio_visual_theme';

function readInitialTheme(): VisualTheme {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'steam_vgui2' || stored === 'default') {
      return stored;
    }
  } catch {
    // Ignore storage access errors (private browsing, disabled storage, etc.).
  }
  return 'default';
}

export function useVisualTheme() {
  const [theme, setThemeState] = useState<VisualTheme>(readInitialTheme);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (theme === 'steam_vgui2') {
      root.setAttribute('data-theme', 'steam-vgui2');
    } else {
      root.removeAttribute('data-theme');
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage persistence errors.
    }
  }, [theme]);

  const setTheme = useCallback((next: VisualTheme) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'steam_vgui2' ? 'default' : 'steam_vgui2'));
  }, []);

  return {
    theme,
    isSteamVgui2: theme === 'steam_vgui2',
    setTheme,
    toggleTheme,
  };
}
