export type ThemeMode = 'dawn' | 'moonlit';

const THEME_STORAGE_KEY = 'tohu_theme';

export function readInitialTheme(): ThemeMode {
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'moonlit' || attr === 'dawn') {
    return attr;
  }
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  return stored === 'moonlit' ? 'moonlit' : 'dawn';
}

export function applyTheme(theme: ThemeMode): void {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_STORAGE_KEY, theme);
}
