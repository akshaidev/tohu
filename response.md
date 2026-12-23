No backend changes are needed—this reuses `fetchAllLectures` and inherits your Academics subject combinations directly, following the same neutral monochrome **By Date** logic from Void'd (empty date picker showing `—`, then `XX.X% (A/H)` or `0/0` up to and including the selected date).

---

### 1. `frontend/src/screens/HistoryScreen.tsx`

```tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Calendar as CalendarIcon, RefreshCw, X } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';
import { ErrorBanner } from '../components/ErrorBanner';
import { fetchAllLectures, type LectureItem } from '../services/bridge';
import { formatDateKey } from '../services/calendar';
import type { DisplaySubjectItem } from '../services/combinations';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

interface HistoryScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch;
  displaySubjects: DisplaySubjectItem[];
  onClose: () => void;
  onSessionExpired: () => void;
}

function isLecturePresent(lecture: LectureItem): boolean {
  return Boolean(lecture.attended || lecture.attendance_waived);
}

export function HistoryScreen({
  session,
  activeBatch,
  displaySubjects,
  onClose,
  onSessionExpired,
}: HistoryScreenProps) {
  const [selectedDate, setSelectedDate] = useState('');
  const [lectures, setLectures] = useState<LectureItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const todayKey = useMemo(() => formatDateKey(new Date()), []);

  const loadLectures = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAllLectures(session.access_token, activeBatch.hash);
      setLectures(data);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onSessionExpired();
        return;
      }
      setError(formatDisplayError(err));
    } finally {
      setLoading(false);
    }
  }, [session.access_token, activeBatch.hash, onSessionExpired]);

  useEffect(() => {
    setLectures(null);
    setSelectedDate('');
    loadLectures();
  }, [loadLectures]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const rows = useMemo(() => {
    const list = lectures ?? [];
    const filtered = selectedDate
      ? list.filter((lec) => lec.start_timestamp.slice(0, 10) <= selectedDate)
      : [];

    const countsByCourse = new Map<string, { attended: number; total: number }>();
    for (const lec of filtered) {
      const hash = lec.course?.hash;
      if (!hash) continue;
      const entry = countsByCourse.get(hash) ?? { attended: 0, total: 0 };
      entry.total += 1;
      if (isLecturePresent(lec)) {
        entry.attended += 1;
      }
      countsByCourse.set(hash, entry);
    }

    if (displaySubjects.length > 0) {
      return displaySubjects.map((sub) => {
        let attended = 0;
        let total = 0;
        for (const h of sub.hashes) {
          const c = countsByCourse.get(h);
          if (c) {
            attended += c.attended;
            total += c.total;
          }
        }
        return {
          key: sub.id,
          title: sub.name,
          subtitle: sub.isCombined ? sub.fullName : null,
          isCombined: sub.isCombined,
          attended,
          total,
        };
      });
    }

    const uniqueCourses = new Map<string, string>();
    for (const lec of list) {
      if (lec.course?.hash && !uniqueCourses.has(lec.course.hash)) {
        uniqueCourses.set(lec.course.hash, lec.course.short_display_name || lec.course.title);
      }
    }
    return Array.from(uniqueCourses.entries()).map(([hash, name]) => {
      const c = countsByCourse.get(hash) ?? { attended: 0, total: 0 };
      return {
        key: hash,
        title: name,
        subtitle: null,
        isCombined: false,
        attended: c.attended,
        total: c.total,
      };
    });
  }, [lectures, displaySubjects, selectedDate]);

  return (
    <motion.div
      className="predict-overlay omen-shell"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 14 }}
      transition={FLUID_SPRING}
    >
      <div className="predict-topbar">
        <div className="predict-topbar-left">
          <button
            type="button"
            className="detail-back pressable"
            onClick={onClose}
          >
            <ArrowLeft size={15} />
            <span>Back to Omen</span>
          </button>
          <span className="predict-topbar-divider" aria-hidden="true" />
          <span className="predict-topbar-title">Attendance History</span>
        </div>

        <div className="predict-topbar-right">
          <button
            type="button"
            className="omen-refresh-btn pressable"
            aria-label="Refresh lecture history"
            title="Refresh lecture history"
            disabled={loading}
            onClick={loadLectures}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="omen-refresh-btn pressable"
            aria-label="Close history"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="predict-scroll">
        <div className="omen-history-container">
          <header className="omen-heading-copy">
            <span className="omen-kicker">OMEN / BY DATE</span>
            <h2 className="omen-title">Historical Standing</h2>
            <p className="omen-subtitle">
              Pick any past date to see cumulative attendance for every subject up to that day.
            </p>
          </header>

          <div className="omen-glass-card omen-history-picker">
            <CalendarIcon size={16} className="omen-history-picker-icon" aria-hidden="true" />
            <input
              type="date"
              max={todayKey}
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              aria-label="Select date for historical attendance"
              className="omen-history-date-input"
            />
            {selectedDate && (
              <button
                type="button"
                className="omen-history-clear pressable"
                aria-label="Clear selected date"
                onClick={() => setSelectedDate('')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {error && (
            <ErrorBanner
              message={error}
              retrying={loading}
              onRetry={loadLectures}
            />
          )}

          <section className="omen-glass-card omen-history-ledger" aria-label="Attendance by date">
            <div className="omen-history-head">
              <span>SUBJECT</span>
              <span>{selectedDate ? `AS OF ${selectedDate}` : 'ATTENDANCE'}</span>
            </div>

            {loading && lectures === null ? (
              <div className="omen-empty">Loading lecture history…</div>
            ) : rows.length === 0 ? (
              <div className="omen-empty">No subjects available.</div>
            ) : (
              <div className="omen-rows">
                {rows.map((row) => {
                  let metricText = '—';
                  if (selectedDate) {
                    if (row.total === 0) {
                      metricText = '0 / 0';
                    } else {
                      const pct = ((row.attended / row.total) * 100).toFixed(1);
                      metricText = `${pct}% (${row.attended}/${row.total})`;
                    }
                  }

                  return (
                    <div key={row.key} className="omen-history-row">
                      <div className="omen-subject-cell">
                        <span className="omen-history-subject">
                          {row.isCombined && (
                            <span className="omen-combined-dot" aria-hidden="true" />
                          )}
                          <span>{row.title}</span>
                        </span>
                        {row.subtitle && (
                          <span className="omen-subject-sub">{row.subtitle}</span>
                        )}
                      </div>

                      <span className="omen-history-metric">{metricText}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </motion.div>
  );
}

```

---

### 2. `frontend/src/screens/OmenScreen.tsx`

1. Update imports at the top:

```tsx
import {
  ArrowRight,
  Calendar as CalendarIcon,
  ChevronDown,
  History,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { HistoryScreen } from './HistoryScreen';

```

2. Add `historyOpen` state next to `predictOpen`:

```tsx
  const [historyOpen, setHistoryOpen] = useState(false);

```

3. Inside `.omen-controls`, add the **History** button right beside **Predict**:

```tsx
              <button
                type="button"
                className="omen-history-btn pressable"
                disabled={!activeBatch}
                onClick={() => setHistoryOpen(true)}
              >
                <History size={14} />
                <span>History</span>
              </button>

```

4. Right beside the `PredictScreen` `<AnimatePresence>` block at the bottom of `OmenScreen.tsx`, render `HistoryScreen`:

```tsx
      <AnimatePresence>
        {historyOpen && activeBatch && (
          <HistoryScreen
            session={session}
            activeBatch={activeBatch}
            displaySubjects={displaySubjects}
            onClose={() => setHistoryOpen(false)}
            onSessionExpired={onSessionExpired}
          />
        )}
      </AnimatePresence>

```

---

### 3. `frontend/src/styling/omen.css` (append)

```css
.omen-history-btn {
  height: 34px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--om-border);
  background: var(--om-surface);
  color: var(--om-ink-secondary);
  font-size: 0.78rem;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  backdrop-filter: blur(14px) saturate(140%);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease;
}

.omen-history-btn:hover:not(:disabled) {
  color: var(--om-ink);
  background: var(--om-accent-soft);
  border-color: var(--om-accent-line);
}

.omen-history-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.omen-history-container {
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.omen-history-picker {
  padding: 0.75rem 1.1rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.omen-history-picker-icon {
  color: var(--om-ink-tertiary);
  flex-shrink: 0;
}

.omen-history-date-input {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--om-ink);
  font-family: var(--font-sans);
  font-size: 0.92rem;
  font-weight: 500;
  outline: none;
  cursor: pointer;
}

.omen-history-clear {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--om-border);
  background: var(--om-surface-input);
  color: var(--om-ink-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.omen-history-clear:hover {
  color: var(--om-ink);
  border-color: var(--om-border-strong);
}

.omen-history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.95rem 1.5rem;
  border-bottom: 1px solid var(--om-border);
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  color: var(--om-ink-tertiary);
}

.omen-history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.25rem;
  padding: 1.05rem 1.5rem;
  border-bottom: 1px solid var(--om-border);
}

.omen-history-row:last-child {
  border-bottom: none;
}

.omen-history-subject {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.98rem;
  font-weight: 600;
  color: var(--om-ink);
}

.omen-history-metric {
  font-size: 0.94rem;
  font-weight: 600;
  color: var(--om-ink);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}

```
