import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, LogOut, Moon, Sun, User } from 'lucide-react';
import { TACTILE_SPRING } from '../configuration/motion';
import type { TransitionOrigin } from './ThemeTransition';
import type { ThemeMode } from '../configuration/theme';
import { detectSemester, type DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

interface ProfileMenuProps {
  session: AuthSession;
  theme: ThemeMode;
  batches: DegreeBatch[];
  selectedBatchHash: string | null;
  loadingBatches: boolean;
  onSelectBatch: (batch: DegreeBatch) => void;
  onToggleTheme: (origin?: TransitionOrigin) => void;
  onSignOut: () => void;
}

export function ProfileMenu({
  session,
  theme,
  batches,
  selectedBatchHash,
  loadingBatches,
  onSelectBatch,
  onToggleTheme,
  onSignOut,
}: ProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const [semestersExpanded, setSemestersExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedBatch = batches.find((b) => b.hash === selectedBatchHash) ?? batches[0] ?? null;

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setSemestersExpanded(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        setSemestersExpanded(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const initials = session.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="profile-menu" ref={containerRef}>
      <button
        type="button"
        className="profile-trigger pressable"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open profile menu"
        onClick={() => {
          setOpen((prev) => !prev);
          if (open) setSemestersExpanded(false);
        }}
      >
        {initials ? (
          <span className="profile-initials">{initials}</span>
        ) : (
          <User size={15} />
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            className="profile-popover"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={TACTILE_SPRING}
            style={{ transformOrigin: 'top right' }}
          >
            <div className="profile-header">
              <span className="profile-name">{session.name}</span>
              <span className="profile-sub">
                {session.email || session.phone || 'Newton School'}
              </span>
            </div>

            <div className="profile-divider" />

            <div className="profile-section">
              <button
                type="button"
                className="profile-row"
                disabled={loadingBatches || batches.length === 0}
                onClick={() => setSemestersExpanded((prev) => !prev)}
              >
                <div className="profile-row-copy">
                  <span className="profile-row-label">Semester</span>
                  <span className="profile-row-value">
                    {loadingBatches
                      ? 'Loading...'
                      : selectedBatch
                        ? selectedBatch.label
                        : 'Unavailable'}
                  </span>
                </div>
                <ChevronDown
                  size={15}
                  className={`profile-chevron${semestersExpanded ? ' is-open' : ''}`}
                />
              </button>

              <AnimatePresence initial={false}>
                {semestersExpanded && batches.length > 0 && (
                  <motion.div
                    className="profile-sem-list"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={TACTILE_SPRING}
                  >
                    {batches.map((batch) => {
                      const isSelected = batch.hash === selectedBatch?.hash;
                      const semNumber = detectSemester(batch.label || batch.fullLabel);
                      const statusText = batch.isOngoing || batch.isActive ? 'Ongoing' : 'Past';

                      return (
                        <button
                          key={batch.hash}
                          type="button"
                          className={`profile-sem-option${isSelected ? ' is-selected' : ''}`}
                          onClick={() => {
                            onSelectBatch(batch);
                            setSemestersExpanded(false);
                          }}
                        >
                          <div className="profile-sem-copy">
                            <span className="profile-sem-title">{batch.label}</span>
                            <span className="profile-sem-meta">
                              Semester {semNumber} · {statusText}
                            </span>
                          </div>
                          {isSelected && <Check size={14} className="profile-sem-check" />}
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="profile-divider" />

            <div className="profile-section">
              <button
                type="button"
                role="menuitem"
                className="profile-row"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const origin = {
                    x: rect.left + rect.width / 2,
                    y: rect.top + rect.height / 2,
                  };
                  setOpen(false);
                  setSemestersExpanded(false);
                  onToggleTheme(origin);
                }}
              >
                <div className="profile-row-copy">
                  <span className="profile-row-label">Appearance</span>
                  <span className="profile-row-value">
                    {theme === 'dawn' ? 'Light (Dawn)' : 'Dark (Moonlit)'}
                  </span>
                </div>
                <span className="profile-row-icon">
                  {theme === 'dawn' ? <Sun size={15} /> : <Moon size={15} />}
                </span>
              </button>
            </div>

            <div className="profile-divider" />

            <div className="profile-section">
              <button
                type="button"
                role="menuitem"
                className="profile-row is-danger"
                onClick={() => {
                  setOpen(false);
                  onSignOut();
                }}
              >
                <span className="profile-row-label">Sign out</span>
                <LogOut size={15} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
