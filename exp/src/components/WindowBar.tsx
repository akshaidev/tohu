import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { ProfileMenu } from './ProfileMenu';
import type { TransitionOrigin } from './ThemeTransition';
import type { ThemeMode } from '../configuration/theme';
import { TACTILE_SPRING } from '../configuration/motion';
import { detectSemester, type DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';
import {
  DEFAULT_BATCH_LABEL,
  type HomeSectionId,
  type PortalTab,
} from '../data/portalData';

interface WindowBarProps {
  activeTab: PortalTab;
  homeSection: HomeSectionId | null;
  onSelectTab: (tab: PortalTab) => void;
  session: AuthSession | null;
  theme: ThemeMode;
  batches: DegreeBatch[];
  selectedBatchHash: string | null;
  loadingBatches: boolean;
  onSelectBatch: (batch: DegreeBatch) => void;
  onSelectTheme: (target: ThemeMode, origin?: TransitionOrigin) => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: PortalTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'academics', label: 'Academics' },
  { id: 'activity', label: 'Activity' },
  { id: 'void', label: 'Void' },
];

export function WindowBar({
  activeTab,
  homeSection,
  onSelectTab,
  session,
  theme,
  batches,
  selectedBatchHash,
  loadingBatches,
  onSelectBatch,
  onSelectTheme,
  onSignOut,
}: WindowBarProps) {
  const [batchOpen, setBatchOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);

  const selectedBatch =
    batches.find((b) => b.hash === selectedBatchHash) ?? batches[0] ?? null;

  useEffect(() => {
    if (!batchOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setBatchOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setBatchOpen(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [batchOpen]);

  // Preserve LoginScreen's floating frameless header untouched
  if (!session) {
    return (
      <header className="window-bar" data-tauri-drag-region>
        <div className="window-brand" data-tauri-drag-region>
          <BrandMark size={18} />
          <span>tohu</span>
        </div>
        <div className="window-actions" />
      </header>
    );
  }

  const batchLabel = loadingBatches
    ? 'Loading...'
    : selectedBatch?.label || DEFAULT_BATCH_LABEL;

  const canOpenBatches = !loadingBatches && batches.length > 0;
  const showHomeBreadcrumb = activeTab === 'home' && homeSection !== null;

  return (
    <>
      <header
        className={`window-bar${isTauri ? ' is-tauri' : ''}`}
        data-tauri-drag-region
      >
        <div className="portal-brand-cluster">
          <button
            type="button"
            className="window-brand pressable"
            onClick={() => onSelectTab('home')}
            aria-label="Go to Home"
          >
            <BrandMark size={20} />
            <span className="portal-brand-text">
              <span>tohu</span>
              {!showHomeBreadcrumb && (
                <span className="portal-brand-dot" aria-hidden="true" />
              )}
            </span>
          </button>

          {showHomeBreadcrumb && (
            <nav className="portal-crumb-trail" aria-label="Breadcrumb">
              <span className="portal-crumb-sep" aria-hidden="true">/</span>
              <button
                type="button"
                className="portal-crumb-link"
                onClick={() => onSelectTab('home')}
              >
                home
              </button>
              <span className="portal-crumb-sep" aria-hidden="true">/</span>
              <span className="portal-crumb-current">{homeSection}</span>
            </nav>
          )}
        </div>

        <nav className="portal-nav" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`portal-nav-link${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="portal-top-nav-indicator"
                    className="portal-nav-indicator"
                    transition={TACTILE_SPRING}
                  />
                )}
                <span className="portal-nav-label">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="window-actions">
          <div className="portal-batch-picker" ref={dropdownRef}>
            <button
              type="button"
              className="portal-batch-pill pressable"
              aria-haspopup="listbox"
              aria-expanded={batchOpen}
              aria-label="Select batch"
              disabled={!canOpenBatches}
              onClick={() => setBatchOpen((prev) => !prev)}
              title={selectedBatch?.fullLabel || batchLabel}
            >
              <span className="portal-batch-dot" aria-hidden="true" />
              <span className="portal-batch-pill-text">{batchLabel}</span>
              <ChevronDown
                size={14}
                className={`portal-batch-chevron${batchOpen ? ' is-open' : ''}`}
              />
            </button>

            <AnimatePresence>
              {batchOpen && canOpenBatches && (
                <motion.div
                  role="listbox"
                  aria-label="Enrolled batches"
                  className="portal-dropdown-menu"
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={TACTILE_SPRING}
                  style={{ transformOrigin: 'top right' }}
                >
                  <div className="portal-dropdown-header">Active Batch</div>
                  <div className="portal-dropdown-list portal-sidebar-scroll">
                    {batches.map((batch) => {
                      const isSelected = batch.hash === selectedBatch?.hash;
                      const sem = detectSemester(batch.label || batch.fullLabel);
                      const status = batch.isOngoing || batch.isActive ? 'Ongoing' : 'Past';
                      return (
                        <button
                          key={batch.hash}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`portal-dropdown-item${isSelected ? ' is-selected' : ''}`}
                          onClick={() => {
                            onSelectBatch(batch);
                            setBatchOpen(false);
                          }}
                        >
                          <div className="portal-dropdown-item-copy">
                            <span className="portal-dropdown-item-title">{batch.label}</span>
                            <span className="portal-dropdown-item-meta">
                              Semester {sem} · {status}
                            </span>
                          </div>
                          {isSelected && <Check size={14} />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <ProfileMenu
            session={session}
            theme={theme}
            onSelectTheme={onSelectTheme}
            onSignOut={onSignOut}
          />
        </div>
      </header>

      <nav className="portal-mobile-nav" aria-label="Primary mobile">
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`portal-nav-link${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
            >
              {isActive && (
                <motion.span
                  layoutId="portal-mobile-nav-indicator"
                  className="portal-nav-indicator"
                  transition={TACTILE_SPRING}
                />
              )}
              <span className="portal-nav-label">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
