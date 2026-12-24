import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { LogOut, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { TACTILE_SPRING } from '../configuration/motion';
import { useAdmin } from './AdminProvider';
import type { TransitionOrigin } from './ThemeTransition';
import type { ThemeMode } from '../configuration/theme';
import type { AuthSession } from '../services/session';

interface ProfileMenuProps {
  session: AuthSession;
  theme: ThemeMode;
  onSelectTheme: (target: ThemeMode, origin?: TransitionOrigin) => void;
  onSignOut: () => void;
}

export function ProfileMenu({
  session,
  theme,
  onSelectTheme,
  onSignOut,
}: ProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { isAdmin, disableAdmin } = useAdmin();

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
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
    <div className="portal-profile-menu" ref={containerRef}>
      <button
        type="button"
        className={`portal-profile-trigger pressable${open ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open profile menu"
        title={session.name}
        onClick={() => setOpen((prev) => !prev)}
      >
        {initials ? (
          <span className="portal-profile-initials">{initials}</span>
        ) : (
          <User size={15} />
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            className="portal-profile-popover"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={TACTILE_SPRING}
            style={{ transformOrigin: 'top right' }}
          >
            <div className="portal-profile-head">
              <div className="portal-profile-avatar" aria-hidden="true">
                {initials || <User size={16} />}
              </div>
              <div className="portal-profile-meta">
                <span className="portal-profile-name">{session.name}</span>
                <span className="portal-profile-sub">
                  {session.email || session.phone || 'Newton School'}
                </span>
              </div>
            </div>

            <div className="portal-profile-divider" />

            <div className="portal-profile-theme-block">
              <span className="portal-profile-section-label">Theme</span>
              <div className="portal-theme-segmented" role="group" aria-label="Select theme">
                <button
                  type="button"
                  className={`portal-theme-option${theme === 'dawn' ? ' is-active' : ''}`}
                  aria-pressed={theme === 'dawn'}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setOpen(false);
                    if (theme !== 'dawn') {
                      onSelectTheme('dawn', {
                        x: rect.left + rect.width / 2,
                        y: rect.top + rect.height / 2,
                      });
                    }
                  }}
                >
                  <Sun size={13} />
                  <span>Garden</span>
                </button>
                <button
                  type="button"
                  className={`portal-theme-option${theme === 'moonlit' ? ' is-active' : ''}`}
                  aria-pressed={theme === 'moonlit'}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setOpen(false);
                    if (theme !== 'moonlit') {
                      onSelectTheme('moonlit', {
                        x: rect.left + rect.width / 2,
                        y: rect.top + rect.height / 2,
                      });
                    }
                  }}
                >
                  <Moon size={13} />
                  <span>Abyss</span>
                </button>
              </div>
            </div>

            {isAdmin && (
              <>
                <div className="portal-profile-divider" />
                <button
                  type="button"
                  role="switch"
                  aria-checked="true"
                  className="portal-profile-admin-row"
                  onClick={() => disableAdmin()}
                >
                  <span className="portal-profile-admin-label">
                    <ShieldCheck size={14} />
                    <span>Admin</span>
                  </span>
                  <span className="portal-admin-switch is-on" aria-hidden="true">
                    <span className="portal-admin-thumb" />
                  </span>
                </button>
              </>
            )}

            <div className="portal-profile-divider" />

            <button
              type="button"
              role="menuitem"
              className="portal-profile-action is-danger"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
            >
              <span>Sign out</span>
              <LogOut size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
