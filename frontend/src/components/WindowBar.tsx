import { BrandMark } from './BrandMark';
import { ThemeSwitch } from './ThemeSwitch';
import type { ThemeMode } from '../configuration/theme';

interface WindowBarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function WindowBar({ theme, onToggleTheme }: WindowBarProps) {
  return (
    <header className="window-bar" data-tauri-drag-region>
      <div className="window-brand" data-tauri-drag-region>
        <BrandMark size={18} />
        <span>Tohu</span>
      </div>
      <div className="window-actions">
        <ThemeSwitch theme={theme} onToggle={onToggleTheme} />
      </div>
    </header>
  );
}
