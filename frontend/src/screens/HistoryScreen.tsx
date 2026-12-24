import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { ErrorBanner } from '../components/ErrorBanner';
import { readAttendanceThreshold } from '../services/attendanceMath';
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

function parseDateKeyLocal(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

function addDaysKey(key: string, delta: number): string {
  const date = parseDateKeyLocal(key);
  date.setDate(date.getDate() + delta);
  return formatDateKey(date);
}

function diffDays(fromKey: string, toKey: string): number {
  const a = parseDateKeyLocal(fromKey).getTime();
  const b = parseDateKeyLocal(toKey).getTime();
  return Math.round((b - a) / 86_400_000);
}

function formatDateHeading(key: string, todayKey: string): string {
  const date = parseDateKeyLocal(key);
  const label = date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (key === todayKey) return `Today · ${label}`;
  if (key === addDaysKey(todayKey, -1)) return `Yesterday · ${label}`;
  return label;
}

function formatShortDate(key: string): string {
  return parseDateKeyLocal(key).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

function handleGlassMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
  e.currentTarget.style.setProperty('--spot-opacity', '1');
}

function handleGlassLeave(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.style.setProperty('--spot-opacity', '0');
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
  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    const syncFullscreen = () => {
      getCurrentWindow()
        .isFullscreen()
        .then((full) => {
          if (!cancelled) setIsFullscreen(full);
        })
        .catch(() => {});
    };
    syncFullscreen();
    window.addEventListener('resize', syncFullscreen);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', syncFullscreen);
    };
  }, [isTauri]);

  const threshold = useMemo(() => readAttendanceThreshold(), []);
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

  const minDateKey = useMemo(() => {
    if (!lectures || lectures.length === 0) return todayKey;
    let earliest = todayKey;
    for (const lec of lectures) {
      const key = lec.start_timestamp?.slice(0, 10);
      if (key && /^\d{4}-\d{2}-\d{2}$/.test(key) && key < earliest) {
        earliest = key;
      }
    }
    return earliest;
  }, [lectures, todayKey]);

  const sliderMax = useMemo(
    () => Math.max(0, diffDays(minDateKey, todayKey)),
    [minDateKey, todayKey]
  );

  const sliderValue = useMemo(() => {
    if (!selectedDate) return sliderMax;
    return Math.max(0, Math.min(sliderMax, diffDays(minDateKey, selectedDate)));
  }, [selectedDate, minDateKey, sliderMax]);

  const clampDate = useCallback(
    (key: string) => {
      if (key < minDateKey) return minDateKey;
      if (key > todayKey) return todayKey;
      return key;
    },
    [minDateKey, todayKey]
  );

  const stepSelectedDate = useCallback(
    (delta: number) => {
      setSelectedDate((prev) => {
        if (!prev) {
          return delta < 0 ? clampDate(addDaysKey(todayKey, -1)) : todayKey;
        }
        return clampDate(addDaysKey(prev, delta));
      });
    },
    [clampDate, todayKey]
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSelectedDate(-1);
      } else if (e.key === 'ArrowRight' && selectedDate && selectedDate < todayKey) {
        e.preventDefault();
        stepSelectedDate(1);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, stepSelectedDate, selectedDate, todayKey]);

  const quickPicks = useMemo(() => {
    const picks: { id: string; label: string; date: string }[] = [
      { id: 'today', label: 'Today', date: todayKey },
    ];
    if (sliderMax >= 7) {
      picks.push({ id: '7d', label: '7d ago', date: clampDate(addDaysKey(todayKey, -7)) });
    }
    if (sliderMax >= 14) {
      picks.push({ id: '14d', label: '14d ago', date: clampDate(addDaysKey(todayKey, -14)) });
    }
    if (sliderMax >= 30) {
      picks.push({ id: '30d', label: '30d ago', date: clampDate(addDaysKey(todayKey, -30)) });
    }
    if (sliderMax > 30) {
      picks.push({ id: 'start', label: 'Start', date: minDateKey });
    }
    return picks;
  }, [todayKey, minDateKey, sliderMax, clampDate]);

  const { rows, overallSelected, overallToday } = useMemo(() => {
    const list = lectures ?? [];
    const selectedCounts = new Map<string, { attended: number; total: number }>();
    const todayCounts = new Map<string, { attended: number; total: number }>();

    for (const lec of list) {
      const hash = lec.course?.hash;
      if (!hash) continue;
      const dateKey = lec.start_timestamp?.slice(0, 10) ?? '';
      const present = isLecturePresent(lec);

      if (dateKey <= todayKey) {
        const t = todayCounts.get(hash) ?? { attended: 0, total: 0 };
        t.total += 1;
        if (present) t.attended += 1;
        todayCounts.set(hash, t);
      }

      if (selectedDate && dateKey <= selectedDate) {
        const s = selectedCounts.get(hash) ?? { attended: 0, total: 0 };
        s.total += 1;
        if (present) s.attended += 1;
        selectedCounts.set(hash, s);
      }
    }

    const items =
      displaySubjects.length > 0
        ? displaySubjects.map((sub) => ({
            key: sub.id,
            title: sub.name,
            subtitle: sub.isCombined ? sub.fullName : null,
            isCombined: sub.isCombined,
            hashes: sub.hashes,
          }))
        : (() => {
            const uniqueCourses = new Map<string, string>();
            for (const lec of list) {
              if (lec.course?.hash && !uniqueCourses.has(lec.course.hash)) {
                uniqueCourses.set(
                  lec.course.hash,
                  lec.course.short_display_name || lec.course.title
                );
              }
            }
            return Array.from(uniqueCourses.entries()).map(([hash, name]) => ({
              key: hash,
              title: name,
              subtitle: null,
              isCombined: false,
              hashes: [hash],
            }));
          })();

    let selAtt = 0;
    let selTot = 0;
    let todAtt = 0;
    let todTot = 0;

    const builtRows = items.map((item) => {
      let attended = 0;
      let total = 0;
      for (const h of item.hashes) {
        const c = selectedCounts.get(h);
        if (c) {
          attended += c.attended;
          total += c.total;
        }
        const tc = todayCounts.get(h);
        if (tc) {
          todAtt += tc.attended;
          todTot += tc.total;
        }
      }
      selAtt += attended;
      selTot += total;
      return {
        key: item.key,
        title: item.title,
        subtitle: item.subtitle,
        isCombined: item.isCombined,
        attended,
        total,
        pct: total > 0 ? (attended / total) * 100 : null,
      };
    });

    return {
      rows: builtRows,
      overallSelected: {
        attended: selAtt,
        total: selTot,
        pct: selTot > 0 ? (selAtt / selTot) * 100 : null,
      },
      overallToday: {
        attended: todAtt,
        total: todTot,
        pct: todTot > 0 ? (todAtt / todTot) * 100 : null,
      },
    };
  }, [lectures, displaySubjects, selectedDate, todayKey]);

  const sliderProgress = sliderMax > 0 ? (sliderValue / sliderMax) * 100 : 100;
  const overallDelta =
    selectedDate &&
    selectedDate < todayKey &&
    overallSelected.pct !== null &&
    overallToday.pct !== null
      ? overallSelected.pct - overallToday.pct
      : null;

  return (
    <motion.div
      className="predict-overlay omen-shell"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={FLUID_SPRING}
    >
      <header
        className={`predict-topbar${isTauri ? ' is-tauri' : ''}${isFullscreen ? ' is-fullscreen' : ''}`}
        data-tauri-drag-region
      >
        <div className="predict-topbar-left">
          <button
            type="button"
            className="predict-back-btn pressable"
            onClick={onClose}
          >
            <ArrowLeft size={14} />
            <span>Back to Omen</span>
          </button>
          <span className="predict-topbar-divider" aria-hidden="true" />
          <span className="predict-topbar-title">History</span>
        </div>

        <div className="predict-topbar-right">
          <span className="predict-cutoff-label">{threshold}% target</span>
          <AnimatePresence initial={false}>
            {selectedDate && (
              <motion.button
                key="history-clear"
                type="button"
                className="predict-reset-btn pressable"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                transition={TACTILE_SPRING}
                onClick={() => setSelectedDate('')}
              >
                <RotateCcw size={12} />
                <span>Clear</span>
              </motion.button>
            )}
          </AnimatePresence>
          <button
            type="button"
            className="predict-close-btn pressable"
            aria-label="Refresh lecture history"
            title="Refresh lecture history"
            disabled={loading}
            onClick={loadLectures}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </header>

      <div className="predict-scroll">
        <div className="hist-container">
          <header className="predict-setup-head">
            <span className="predict-kicker">OMEN / BY DATE</span>
            <h1 className="predict-setup-title">Historical Standing</h1>
            <p className="predict-setup-sub">
              Scrub the timeline or pick a date to inspect cumulative attendance up to that day.
            </p>
          </header>

          {error && (
            <ErrorBanner
              message={error}
              retrying={loading}
              onRetry={loadLectures}
            />
          )}

          <section
            className="predict-glass-card hist-console-card"
            onMouseMove={handleGlassMove}
            onMouseLeave={handleGlassLeave}
          >
            <div className="hist-console-top">
              <div className="hist-date-summary">
                <span className="predict-micro-label">
                  {selectedDate ? 'AS OF' : 'SELECT A DATE'}
                </span>
                <span className="hist-date-heading">
                  {selectedDate
                    ? formatDateHeading(selectedDate, todayKey)
                    : 'Choose or scrub a date'}
                </span>
              </div>

              <div className="hist-picker-controls">
                <div className="predict-nav-group">
                  <button
                    type="button"
                    className="predict-nav-arrow pressable"
                    aria-label="Previous day"
                    title="Previous day (←)"
                    disabled={Boolean(selectedDate && selectedDate <= minDateKey)}
                    onClick={() => stepSelectedDate(-1)}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <label className="hist-date-pill">
                    <CalendarIcon size={13} aria-hidden="true" />
                    <input
                      type="date"
                      min={minDateKey}
                      max={todayKey}
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      aria-label="Select date for historical attendance"
                      className="hist-date-input"
                    />
                  </label>
                  <button
                    type="button"
                    className="predict-nav-arrow pressable"
                    aria-label="Next day"
                    title="Next day (→)"
                    disabled={!selectedDate || selectedDate >= todayKey}
                    onClick={() => stepSelectedDate(1)}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            </div>

            {sliderMax > 0 && (
              <div className="hist-scrubber-wrap">
                <div className="hist-scrubber-track">
                  <div
                    className={`hist-scrubber-fill${selectedDate ? '' : ' is-idle'}`}
                    style={{ width: `${sliderProgress}%` }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={sliderMax}
                    value={sliderValue}
                    aria-label="Scrub attendance history timeline"
                    className={`hist-scrubber-input${selectedDate ? '' : ' is-idle'}`}
                    onChange={(e) => {
                      const next = addDaysKey(minDateKey, Number(e.target.value));
                      setSelectedDate(next);
                    }}
                  />
                </div>
                <div className="hist-scrubber-labels">
                  <span>{formatShortDate(minDateKey)}</span>
                  <span>Today</span>
                </div>
              </div>
            )}

            <div className="hist-chips-row">
              {quickPicks.map((pick) => {
                const isActive = selectedDate === pick.date;
                return (
                  <button
                    key={pick.id}
                    type="button"
                    aria-pressed={isActive}
                    className={`hist-chip pressable${isActive ? ' is-active' : ''}`}
                    onClick={() =>
                      setSelectedDate((curr) => (curr === pick.date ? '' : pick.date))
                    }
                  >
                    {pick.label}
                  </button>
                );
              })}
            </div>

            {selectedDate && overallSelected.total > 0 && (
              <div className="hist-overall-strip">
                <div className="hist-overall-left">
                  <span className="predict-micro-label">OVERALL</span>
                  <div className="hist-overall-val-row">
                    <span
                      className={`hist-overall-pct${
                        (overallSelected.pct ?? 0) < threshold ? ' is-need' : ' is-merit'
                      }`}
                    >
                      {overallSelected.pct?.toFixed(1)}%
                    </span>
                    <span className="hist-overall-ratio">
                      {overallSelected.attended} / {overallSelected.total}
                    </span>
                    {overallDelta !== null && Math.abs(overallDelta) >= 0.05 && (
                      <span
                        className={`predict-delta-pill is-compact${
                          overallDelta >= 0 ? ' is-up' : ' is-down'
                        }`}
                      >
                        {overallDelta >= 0 ? '+' : ''}
                        {overallDelta.toFixed(1)}% vs today
                      </span>
                    )}
                  </div>
                </div>

                <div className="hist-overall-rail" aria-hidden="true">
                  <motion.div
                    className={`predict-rail-fill${
                      (overallSelected.pct ?? 0) < threshold ? ' is-need' : ''
                    }`}
                    initial={false}
                    animate={{
                      width: `${Math.max(0, Math.min(100, overallSelected.pct ?? 0))}%`,
                    }}
                    transition={FLUID_SPRING}
                  />
                  <span
                    className="predict-rail-cutoff"
                    style={{ left: `${threshold}%` }}
                  />
                </div>
              </div>
            )}
          </section>

          <section
            className="predict-glass-card hist-ledger-card"
            aria-label="Attendance by date"
            onMouseMove={handleGlassMove}
            onMouseLeave={handleGlassLeave}
          >
            <div className="hist-ledger-head">
              <span>SUBJECT</span>
              <span>{selectedDate ? `AS OF ${selectedDate}` : 'ATTENDANCE'}</span>
            </div>

            {loading && lectures === null ? (
              <div className="omen-empty">Loading lecture history…</div>
            ) : rows.length === 0 ? (
              <div className="omen-empty">No subjects available.</div>
            ) : (
              <div className="hist-rows">
                {rows.map((row) => {
                  const hasData = Boolean(selectedDate) && row.total > 0;
                  const isShort = row.pct !== null && row.pct < threshold;
                  const clamped =
                    row.pct !== null ? Math.max(0, Math.min(100, row.pct)) : 0;

                  return (
                    <div key={row.key} className="hist-row">
                      <div className="hist-row-top">
                        <div className="hist-row-copy">
                          <span className="hist-row-title">
                            {row.isCombined && (
                              <span className="omen-combined-dot" aria-hidden="true" />
                            )}
                            <span>{row.title}</span>
                          </span>
                          {row.subtitle && (
                            <span className="predict-muted-sub">{row.subtitle}</span>
                          )}
                        </div>

                        {!selectedDate ? (
                          <span className="hist-row-empty">—</span>
                        ) : row.total === 0 ? (
                          <span className="hist-row-ratio">0 / 0</span>
                        ) : (
                          <div className="hist-row-stats">
                            <span className="hist-row-ratio">
                              {row.attended} / {row.total}
                            </span>
                            <span
                              className={`hist-row-pct${isShort ? ' is-need' : ' is-merit'}`}
                            >
                              {row.pct?.toFixed(1)}%
                            </span>
                          </div>
                        )}
                      </div>

                      {hasData && (
                        <div className="predict-mini-rail" aria-hidden="true">
                          <motion.div
                            className={`predict-rail-fill${isShort ? ' is-need' : ''}`}
                            initial={false}
                            animate={{ width: `${clamped}%` }}
                            transition={FLUID_SPRING}
                          />
                          <span
                            className="predict-rail-cutoff"
                            style={{ left: `${threshold}%` }}
                          />
                        </div>
                      )}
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
