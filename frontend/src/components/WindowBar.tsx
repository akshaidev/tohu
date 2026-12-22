import { BrandMark } from './BrandMark';
import { ProfileMenu } from './ProfileMenu';
import type { TransitionOrigin } from './ThemeTransition';
import type { ThemeMode } from '../configuration/theme';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

interface WindowBarProps {
  screenName?: string | null;
  session: AuthSession | null;
  theme: ThemeMode;
  batches: DegreeBatch[];
  selectedBatchHash: string | null;
  loadingBatches: boolean;
  onSelectBatch: (batch: DegreeBatch) => void;
  onToggleTheme: (origin?: TransitionOrigin) => void;
  onSignOut: () => void;
}

export function WindowBar({
  screenName,
  session,
  theme,
  batches,
  selectedBatchHash,
  loadingBatches,
  onSelectBatch,
  onToggleTheme,
  onSignOut,
}: WindowBarProps) {
  return (
    <header className="window-bar" data-tauri-drag-region>
      <div className="window-brand" data-tauri-drag-region>
        <BrandMark size={18} />
        <span>tohu</span>
        {session && screenName && (
          <span className="window-crumb" data-tauri-drag-region>
            <span className="window-crumb-slash">/</span>
            <span className="window-crumb-label">{screenName}</span>
          </span>
        )}
      </div>

      <div className="window-actions">
        {session && (
          <ProfileMenu
            session={session}
            theme={theme}
            batches={batches}
            selectedBatchHash={selectedBatchHash}
            loadingBatches={loadingBatches}
            onSelectBatch={onSelectBatch}
            onToggleTheme={onToggleTheme}
            onSignOut={onSignOut}
          />
        )}
      </div>
    </header>
  );
}
