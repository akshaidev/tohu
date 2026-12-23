import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Crosshair,
  ExternalLink,
  LifeBuoy,
  Plus,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { ErrorBanner } from '../components/ErrorBanner';
import { formatDisplayError, isUnauthorizedError } from '../services/errors';
import {
  fetchManifest,
  fetchNewtonLeaderboard,
  openSupportRequestsWindow,
  type LeaderboardEntry,
} from '../services/bridge';
import {
  buildHolidayMap,
  detectManifestCampus,
  formatDateKey,
  isDateInEvent,
  readCachedManifest,
  readCustomEvents,
  saveCachedManifest,
  saveCustomEvents,
  type CustomCalendarEvent,
  type EventCategory,
} from '../services/calendar';
import { detectSemester, type DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

type CampusSection = 'calendar' | 'support' | 'leaderboard';
type LeaderboardPeriod = 'monthly' | 'all_time';

interface MonthOption {
  key: string;
  label: string;
  startTimestamp: number;
  endTimestamp: number | null;
}

interface CampusScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  onSessionExpired: () => void;
}

function buildRecentMonths(count = 6): MonthOption[] {
  const now = new Date();
  return Array.from({ length: count }, (_, idx) => {
    const start = new Date(now.getFullYear(), now.getMonth() - idx, 1, 0, 0, 0, 0);
    const end =
      idx === 0
        ? null
        : new Date(now.getFullYear(), now.getMonth() - idx + 1, 0, 23, 59, 59, 999).getTime();
    const label = start.toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });
    return {
      key: `${start.getFullYear()}-${start.getMonth()}`,
      label,
      startTimestamp: start.getTime(),
      endTimestamp: end,
    };
  });
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
const EVENT_CATEGORIES: EventCategory[] = ['Personal', 'IA', 'Mid-Sem', 'End-Sem', 'Holiday'];

export function CampusScreen({
  session,
  activeBatch,
  onSessionExpired,
}: CampusScreenProps) {
  const [section, setSection] = useState<CampusSection>('calendar');
  const [manifest, setManifest] = useState<Record<string, unknown> | null>(readCachedManifest);
  const [customEvents, setCustomEvents] = useState<CustomCalendarEvent[]>(readCustomEvents);

  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => formatDateKey(today), [today]);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);

  const [modalOpen, setModalOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftStart, setDraftStart] = useState(todayKey);
  const [draftEnd, setDraftEnd] = useState(todayKey);
  const [draftCategory, setDraftCategory] = useState<EventCategory>('Personal');
  const [draftHasClasses, setDraftHasClasses] = useState(true);

  const monthOptions = useMemo(() => buildRecentMonths(6), []);
  const [lbPeriod, setLbPeriod] = useState<LeaderboardPeriod>('monthly');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(monthOptions[0].key);
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [lbUser, setLbUser] = useState<LeaderboardEntry | null>(null);
  const [lbCount, setLbCount] = useState(0);
  const [lbHasNext, setLbHasNext] = useState(false);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbLoadingMore, setLbLoadingMore] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const lbOffsetRef = useRef(0);
  const lbInFlightRef = useRef(false);
  const lbRequestIdRef = useRef(0);

  const selectedMonth =
    monthOptions.find((m) => m.key === selectedMonthKey) ?? monthOptions[0];

  const loadLeaderboardPage = useCallback(
    async (reset: boolean) => {
      if (!activeBatch || (!reset && lbInFlightRef.current)) return;
      const reqId = ++lbRequestIdRef.current;
      lbInFlightRef.current = true;

      const offset = reset ? 0 : lbOffsetRef.current;
      if (reset) {
        setLbLoading(true);
        setLbLoadingMore(false);
        setLbError(null);
      } else {
        setLbLoadingMore(true);
      }

      try {
        const page = await fetchNewtonLeaderboard(
          session.access_token,
          activeBatch.hash,
          lbPeriod,
          lbPeriod === 'monthly' ? selectedMonth.startTimestamp : null,
          lbPeriod === 'monthly' ? selectedMonth.endTimestamp : null,
          15,
          offset
        );

        if (reqId !== lbRequestIdRef.current) return;

        setLbCount(page.count);
        setLbHasNext(page.has_next);
        if (page.user_data) {
          setLbUser(page.user_data);
        }

        if (reset) {
          setLbEntries(page.results);
          lbOffsetRef.current = page.results.length;
        } else {
          setLbEntries((prev) => {
            const seen = new Set(prev.map((e) => e.username));
            const fresh = page.results.filter((e) => !seen.has(e.username));
            const merged = [...prev, ...fresh];
            lbOffsetRef.current = merged.length;
            return merged;
          });
        }
      } catch (err) {
        if (reqId === lbRequestIdRef.current) {
          if (isUnauthorizedError(err)) {
            onSessionExpired();
            return;
          }
          setLbError(formatDisplayError(err));
        }
      } finally {
        if (reqId === lbRequestIdRef.current) {
          lbInFlightRef.current = false;
          setLbLoading(false);
          setLbLoadingMore(false);
        }
      }
    },
    [activeBatch, session.access_token, lbPeriod, selectedMonth, onSessionExpired]
  );

  useEffect(() => {
    if (section !== 'leaderboard' || !activeBatch) return;
    lbOffsetRef.current = 0;
    setLbEntries([]);
    setLbUser(null);
    setLbCount(0);
    setLbHasNext(false);
    loadLeaderboardPage(true);
  }, [section, activeBatch, lbPeriod, selectedMonthKey, loadLeaderboardPage]);

  useEffect(() => {
    if (section !== 'leaderboard' || !lbHasNext || lbLoading || lbLoadingMore) return;
    const node = sentinelRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadLeaderboardPage(false);
        }
      },
      { rootMargin: '160px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [section, lbHasNext, lbLoading, lbLoadingMore, loadLeaderboardPage]);

  useEffect(() => {
    let cancelled = false;
    fetchManifest()
      .then((data) => {
        if (cancelled) return;
        setManifest(data);
        saveCachedManifest(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setModalOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const campus = useMemo(
    () => (activeBatch ? detectManifestCampus(activeBatch.fullLabel || activeBatch.label) : null),
    [activeBatch]
  );

  const sem = useMemo(
    () => (activeBatch ? detectSemester(activeBatch.label || activeBatch.fullLabel) : '1'),
    [activeBatch]
  );

  const holidayMap = useMemo(
    () => buildHolidayMap(manifest, campus, sem),
    [manifest, campus, sem]
  );

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);

    return Array.from({ length: 42 }, (_, idx) => {
      const date = new Date(gridStart);
      date.setDate(gridStart.getDate() + idx);
      const key = formatDateKey(date);
      const dayOfWeek = date.getDay();
      return {
        date,
        key,
        inMonth: date.getMonth() === viewMonth,
        isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
      };
    });
  }, [viewYear, viewMonth]);

  const selectedDateObj = useMemo(
    () => new Date(`${selectedDateKey}T00:00:00`),
    [selectedDateKey]
  );

  const selectedManifestEntries = holidayMap.get(selectedDateKey) ?? [];
  const selectedHolidays = selectedManifestEntries.filter((entry) => entry.isHoliday);
  const selectedManifestEvents = selectedManifestEntries.filter((entry) => !entry.isHoliday);
  const selectedIsWeekend =
    selectedDateObj.getDay() === 0 || selectedDateObj.getDay() === 6;

  const selectedEvents = useMemo(
    () => customEvents.filter((ev) => isDateInEvent(selectedDateKey, ev)),
    [customEvents, selectedDateKey]
  );

  const monthSummary = useMemo(() => {
    let holidays = 0;
    let events = 0;
    for (const cell of calendarCells) {
      if (!cell.inMonth) continue;
      const entries = holidayMap.get(cell.key) ?? [];
      if (entries.some((e) => e.isHoliday)) holidays += 1;
      if (
        entries.some((e) => !e.isHoliday) ||
        customEvents.some((ev) => isDateInEvent(cell.key, ev))
      ) {
        events += 1;
      }
    }
    return { holidays, events };
  }, [calendarCells, holidayMap, customEvents]);

  function handleCalGlassMove(e: React.MouseEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--spot-opacity', '1');
  }

  function handleCalGlassLeave(e: React.MouseEvent<HTMLElement>) {
    e.currentTarget.style.setProperty('--spot-opacity', '0');
  }

  function openAddModalForDate(dateKey: string) {
    setSelectedDateKey(dateKey);
    setDraftTitle('');
    setDraftStart(dateKey);
    setDraftEnd(dateKey);
    setDraftCategory('Personal');
    setDraftHasClasses(true);
    setModalOpen(true);
  }

  function stepMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function jumpToToday() {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDateKey(todayKey);
  }

  function openAddModal() {
    setDraftTitle('');
    setDraftStart(selectedDateKey);
    setDraftEnd(selectedDateKey);
    setDraftCategory('Personal');
    setDraftHasClasses(true);
    setModalOpen(true);
  }

  function handleSaveEvent(e: FormEvent) {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    const endDate = draftEnd && draftEnd >= draftStart ? draftEnd : draftStart;
    const nextEvent: CustomCalendarEvent = {
      id: `evt-${Date.now()}`,
      title: draftTitle.trim(),
      startDate: draftStart,
      endDate,
      category: draftCategory,
      hasClasses: draftHasClasses,
    };
    const nextList = [...customEvents, nextEvent];
    setCustomEvents(nextList);
    saveCustomEvents(nextList);
    setModalOpen(false);
  }

  function handleDeleteEvent(id: string) {
    const nextList = customEvents.filter((ev) => ev.id !== id);
    setCustomEvents(nextList);
    saveCustomEvents(nextList);
  }

  const monthHeading = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const selectedIsOff = selectedHolidays.length > 0 || selectedIsWeekend;
  const selectedDayNum = selectedDateObj.getDate();
  const selectedWeekday = selectedDateObj
    .toLocaleDateString('en-IN', { weekday: 'long' })
    .toUpperCase();
  const selectedMonthYear = selectedDateObj
    .toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    .toUpperCase();

  return (
    <main className="academics-shell acad-shell campus-shell">
      <aside className="acad-sidebar" aria-label="Campus sections">
        <div className="acad-sidebar-head">
          <div className="acad-sidebar-copy">
            <span className="acad-sidebar-title">Campus</span>
            <span className="acad-sidebar-count">3 sections</span>
          </div>
        </div>

        <nav className="acad-subject-list" aria-label="Campus navigation">
          {(
            [
              { id: 'calendar', label: 'Calendar', Icon: CalendarIcon },
              { id: 'support', label: 'Support & Requests', Icon: LifeBuoy },
              { id: 'leaderboard', label: 'Leaderboard', Icon: Trophy },
            ] as const
          ).map(({ id, label, Icon }) => {
            const isActive = section === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={isActive ? 'true' : undefined}
                className={`acad-subject-item campus-nav-btn${isActive ? ' is-active' : ''}`}
                onClick={() => setSection(id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="campus-sidebar-active"
                    className="acad-subject-active-pill"
                    transition={TACTILE_SPRING}
                  />
                )}
                <span className="campus-nav-content">
                  <Icon
                    size={16}
                    strokeWidth={isActive ? 2 : 1.7}
                    className="campus-nav-icon"
                  />
                  <span className="acad-subject-title-text">{label}</span>
                </span>
              </button>
            );
          })}
        </nav>
      </aside>

      <section className="academics-main">
        <div className="academics-content">
          <AnimatePresence mode="wait" initial={false}>
            {section === 'calendar' && (
              <motion.div
                key="campus-calendar"
                className="home-view-stack"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={FLUID_SPRING}
              >
                <header className="academics-header cal-page-header">
                  <span className="home-kicker">CALENDAR</span>
                  <h1 className="home-greeting">Holidays &amp; Personal Events</h1>
                  <p className="home-meta">
                    Click any day to inspect, or double-click to add a personal event.
                  </p>
                </header>

                <div className="cal-grid-layout">
                  <div
                    className="cal-glass-card cal-day-panel"
                    onMouseMove={handleCalGlassMove}
                    onMouseLeave={handleCalGlassLeave}
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={selectedDateKey}
                        className="cal-day-content"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <div className="cal-day-head">
                          <span className={`cal-day-big${selectedIsOff ? ' is-off' : ''}`}>
                            {selectedDayNum}
                          </span>
                          <div className="cal-day-meta">
                            <span
                              className={`cal-day-weekday${selectedIsOff ? ' is-off' : ''}`}
                            >
                              {selectedWeekday}
                            </span>
                            <span className="cal-day-monthyear">{selectedMonthYear}</span>
                          </div>
                        </div>

                        <div className="cal-day-body">
                          {selectedHolidays.map((entry, idx) => (
                            <div
                              key={`holiday-${idx}-${entry.title}`}
                              className="cal-entry is-holiday"
                            >
                              <div className="cal-entry-copy">
                                <span className="cal-entry-tag">HOLIDAY</span>
                                <span className="cal-entry-title">{entry.title}</span>
                              </div>
                            </div>
                          ))}

                          {selectedHolidays.length === 0 && selectedIsWeekend && (
                            <div className="cal-entry is-holiday">
                              <div className="cal-entry-copy">
                                <span className="cal-entry-tag">WEEKEND</span>
                                <span className="cal-entry-title">
                                  Regular classes suspended
                                </span>
                              </div>
                            </div>
                          )}

                          {selectedManifestEvents.map((entry, idx) => (
                            <div
                              key={`event-${idx}-${entry.title}`}
                              className="cal-entry is-custom"
                            >
                              <div className="cal-entry-copy">
                                <span className="cal-entry-tag">EVENT</span>
                                <span className="cal-entry-title">{entry.title}</span>
                              </div>
                            </div>
                          ))}

                          {selectedEvents.map((ev) => (
                            <div key={ev.id} className="cal-entry is-custom">
                              <div className="cal-entry-copy">
                                <span className="cal-entry-tag">
                                  {ev.category.toUpperCase()}
                                  {!ev.hasClasses ? ' · NO CLASSES' : ''}
                                </span>
                                <span className="cal-entry-title">{ev.title}</span>
                              </div>
                              <button
                                type="button"
                                className="cal-delete-btn pressable"
                                aria-label={`Delete ${ev.title}`}
                                title="Delete event"
                                onClick={() => handleDeleteEvent(ev.id)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}

                          {selectedHolidays.length === 0 &&
                            !selectedIsWeekend &&
                            selectedManifestEvents.length === 0 &&
                            selectedEvents.length === 0 && (
                              <div className="cal-day-empty">
                                Nothing scheduled for this day.
                              </div>
                            )}
                        </div>
                      </motion.div>
                    </AnimatePresence>

                    <button
                      type="button"
                      className="cal-day-add-btn pressable"
                      onClick={openAddModal}
                    >
                      <Plus size={15} />
                      <span>Add Event</span>
                    </button>
                  </div>

                  <div
                    className="cal-glass-card cal-month-panel"
                    onMouseMove={handleCalGlassMove}
                    onMouseLeave={handleCalGlassLeave}
                  >
                    <div className="cal-month-top">
                      <div className="cal-month-copy">
                        <h2 className="cal-month-title">{monthHeading}</h2>
                        <span className="cal-month-sub">
                          {monthSummary.holidays}{' '}
                          {monthSummary.holidays === 1 ? 'holiday' : 'holidays'}
                          {' · '}
                          {monthSummary.events}{' '}
                          {monthSummary.events === 1 ? 'event day' : 'event days'}
                        </span>
                      </div>

                      <div className="cal-month-controls">
                        <div className="cal-nav-group">
                          <button
                            type="button"
                            className="tt-nav-arrow pressable"
                            aria-label="Previous month"
                            onClick={() => stepMonth(-1)}
                          >
                            <ChevronLeft size={15} />
                          </button>
                          <button
                            type="button"
                            className="tt-nav-arrow pressable"
                            aria-label="Jump to today"
                            title="Jump to today"
                            onClick={jumpToToday}
                          >
                            <Crosshair size={14} />
                          </button>
                          <button
                            type="button"
                            className="tt-nav-arrow pressable"
                            aria-label="Next month"
                            onClick={() => stepMonth(1)}
                          >
                            <ChevronRight size={15} />
                          </button>
                        </div>

                        <button
                          type="button"
                          className="cal-add-pill pressable"
                          onClick={openAddModal}
                        >
                          <Plus size={13} />
                          <span>Add Event</span>
                        </button>
                      </div>
                    </div>

                    <div className="cal-weekdays" aria-hidden="true">
                      {WEEKDAY_HEADERS.map((d, idx) => (
                        <span
                          key={idx}
                          className={`cal-weekday${idx >= 5 ? ' is-weekend' : ''}`}
                        >
                          {d}
                        </span>
                      ))}
                    </div>

                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={`${viewYear}-${viewMonth}`}
                        className="cal-cells"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      >
                        {calendarCells.map((cell) => {
                          const isSelected = cell.key === selectedDateKey;
                          const isToday = cell.key === todayKey;
                          const cellEntries = holidayMap.get(cell.key) ?? [];
                          const isHoliday = cellEntries.some((entry) => entry.isHoliday);
                          const cellCustom = customEvents.filter((ev) =>
                            isDateInEvent(cell.key, ev)
                          );
                          const hasEvent =
                            cellEntries.some((entry) => !entry.isHoliday) ||
                            cellCustom.length > 0;
                          const tooltipTitles = [
                            ...cellEntries.map((entry) => entry.title),
                            ...cellCustom.map((ev) => ev.title),
                          ];

                          return (
                            <button
                              key={cell.key}
                              type="button"
                              title={tooltipTitles.length > 0 ? tooltipTitles.join(' · ') : undefined}
                              aria-pressed={isSelected}
                              className={`cal-cell pressable${!cell.inMonth ? ' is-outside' : ''}${cell.isWeekend ? ' is-weekend' : ''}${isHoliday ? ' is-holiday' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                              onClick={() => {
                                setSelectedDateKey(cell.key);
                                if (!cell.inMonth) {
                                  setViewYear(cell.date.getFullYear());
                                  setViewMonth(cell.date.getMonth());
                                }
                              }}
                              onDoubleClick={() => openAddModalForDate(cell.key)}
                            >
                              <span>{cell.date.getDate()}</span>
                              {(isHoliday || hasEvent) && (
                                <span className="cal-cell-dots" aria-hidden="true">
                                  {isHoliday && <span className="cal-dot is-holiday" />}
                                  {hasEvent && <span className="cal-dot is-event" />}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </motion.div>
                    </AnimatePresence>

                    <div className="cal-legend">
                      <span className="cal-legend-item is-today">Today / Selected</span>
                      <span className="cal-legend-item is-holiday">Holiday / Weekend</span>
                      <span className="cal-legend-item is-custom">Event</span>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {section === 'support' && (
              <motion.div
                key="campus-support"
                className="home-view-stack"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={FLUID_SPRING}
              >
                <header className="academics-header">
                  <span className="home-kicker">CAMPUS / HELP</span>
                  <h1 className="home-greeting">Support &amp; Requests</h1>
                  <p className="home-meta">
                    Raise concerns and track your Newton School support requests.
                  </p>
                </header>

                <div className="home-card detail-banner">
                  <div className="detail-banner-copy">
                    <span className="home-card-tag">NEWTON PORTAL</span>
                    <span className="detail-row-title">My Requests</span>
                    <span className="home-strip-desc">
                      Opens your authenticated Newton School requests page in a dedicated window.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-primary pressable"
                    style={{ width: 'auto', padding: '0 20px' }}
                    disabled={!activeBatch}
                    onClick={() => {
                      if (!activeBatch) return;
                      openSupportRequestsWindow(activeBatch.hash).catch(() => {});
                    }}
                  >
                    <span>Open My Requests</span>
                    <ExternalLink size={15} />
                  </button>
                </div>
              </motion.div>
            )}

            {section === 'leaderboard' && (
              <motion.div
                key="campus-leaderboard"
                className="home-view-stack"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={FLUID_SPRING}
              >
                <header className="academics-header">
                  <span className="home-kicker">CAMPUS / STANDINGS</span>
                  <h1 className="home-greeting">Leaderboard</h1>
                  <p className="home-meta">
                    {lbPeriod === 'monthly'
                      ? `${selectedMonth.label} XP standings`
                      : 'All-time XP standings'}
                  </p>
                </header>

                <div className="detail-toolbar">
                  <div className="lb-controls">
                    <div className="tt-source-toggle" role="tablist" aria-label="Leaderboard period">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={lbPeriod === 'all_time'}
                        className={`tt-source-btn${lbPeriod === 'all_time' ? ' is-active' : ''}`}
                        onClick={() => setLbPeriod('all_time')}
                      >
                        All Time
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={lbPeriod === 'monthly'}
                        className={`tt-source-btn${lbPeriod === 'monthly' ? ' is-active' : ''}`}
                        onClick={() => setLbPeriod('monthly')}
                      >
                        Monthly
                      </button>
                    </div>

                    {lbPeriod === 'monthly' && (
                      <div className="lb-month-wrap">
                        <select
                          aria-label="Select month"
                          className="lb-month-select"
                          value={selectedMonthKey}
                          onChange={(e) => setSelectedMonthKey(e.target.value)}
                        >
                          {monthOptions.map((m) => (
                            <option key={m.key} value={m.key}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <ChevronsUpDown
                          size={13}
                          className="lb-month-chevron"
                          aria-hidden="true"
                        />
                      </div>
                    )}
                  </div>

                  {lbCount > 0 && <span className="detail-count">{lbCount} students</span>}
                </div>

                {lbError && (
                  <ErrorBanner
                    message={lbError}
                    retrying={lbLoading || lbLoadingMore}
                    onRetry={() => loadLeaderboardPage(lbEntries.length === 0)}
                  />
                )}

                {lbUser && (
                  <div className="lb-table-card lb-self-card">
                    <div className="lb-table-wrap">
                      <table className="lb-table" aria-label="Your standing">
                        <colgroup>
                          <col className="lb-col-rank" />
                          <col />
                          <col className="lb-col-xp" />
                        </colgroup>
                        <tbody>
                          <tr className="is-self">
                            <td className="lb-td-rank">#{lbUser.rank}</td>
                            <td>
                              <div className="lb-student">
                                {lbUser.avatar ? (
                                  <img
                                    src={lbUser.avatar}
                                    alt=""
                                    className="lb-avatar"
                                    loading="lazy"
                                  />
                                ) : (
                                  <span className="lb-avatar lb-avatar-fallback">
                                    {getInitials(lbUser.name)}
                                  </span>
                                )}
                                <span className="lb-student-name">{lbUser.name}</span>
                              </div>
                            </td>
                            <td className="lb-td-xp">
                              {lbUser.current_points.toLocaleString()} XP
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <section className="lb-table-card" aria-label="Leaderboard standings">
                  <div className="lb-table-wrap">
                    <table className="lb-table">
                      <colgroup>
                        <col className="lb-col-rank" />
                        <col />
                        <col className="lb-col-xp" />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>Rank</th>
                          <th>Student Name</th>
                          <th className="lb-th-xp">XP</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lbLoading && lbEntries.length === 0 ? (
                          [1, 2, 3, 4, 5].map((n) => (
                            <tr key={`skel-${n}`} className="lb-skeleton-row" aria-hidden="true">
                              <td className="lb-td-rank">#{n}</td>
                              <td>
                                <span
                                  className="lb-skeleton-bar"
                                  style={{ width: `${118 + (n % 3) * 32}px` }}
                                />
                              </td>
                              <td className="lb-td-xp">
                                <span className="lb-skeleton-bar" style={{ width: 58 }} />
                              </td>
                            </tr>
                          ))
                        ) : lbEntries.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="lb-empty-cell">
                              No standings available for this period.
                            </td>
                          </tr>
                        ) : (
                          lbEntries.map((entry) => {
                            const isSelf =
                              (lbUser?.uid && entry.uid && lbUser.uid === entry.uid) ||
                              (lbUser?.username && entry.username === lbUser.username);
                            return (
                              <tr
                                key={`${entry.rank}-${entry.username}`}
                                className={isSelf ? 'is-self' : undefined}
                              >
                                <td className="lb-td-rank">#{entry.rank}</td>
                                <td>
                                  <div className="lb-student">
                                    {entry.avatar ? (
                                      <img
                                        src={entry.avatar}
                                        alt=""
                                        className="lb-avatar"
                                        loading="lazy"
                                      />
                                    ) : (
                                      <span className="lb-avatar lb-avatar-fallback">
                                        {getInitials(entry.name)}
                                      </span>
                                    )}
                                    <span className="lb-student-name">{entry.name}</span>
                                  </div>
                                </td>
                                <td className="lb-td-xp">
                                  {entry.current_points.toLocaleString()}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <div ref={sentinelRef} className="lb-sentinel">
                  {lbLoadingMore && <span className="detail-count">Loading more...</span>}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      <AnimatePresence>
        {modalOpen && (
          <motion.div
            className="combine-backdrop campus-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setModalOpen(false);
            }}
          >
            <motion.form
              role="dialog"
              aria-modal="true"
              aria-label="Add personal event"
              className="combine-modal"
              onSubmit={handleSaveEvent}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              transition={TACTILE_SPRING}
            >
              <div className="combine-modal-head">
                <div>
                  <h2 className="combine-modal-title">Add Event</h2>
                  <p className="combine-modal-sub">
                    Mark an exam, personal leave, or reminder on your calendar.
                  </p>
                </div>
                <div className="combine-head-actions">
                  <button
                    type="button"
                    className="combine-back-btn pressable"
                    onClick={() => setModalOpen(false)}
                  >
                    <ArrowLeft size={12} />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Close add event dialog"
                    onClick={() => setModalOpen(false)}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              <div className="field-stack">
                <div className="field-group">
                  <label className="field-label" htmlFor="evt-title">
                    Title
                  </label>
                  <input
                    id="evt-title"
                    type="text"
                    className="text-input"
                    placeholder="e.g., Mid-Sem Exam or Family Trip"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="cal-modal-dates">
                  <div className="field-group">
                    <label className="field-label" htmlFor="evt-start">
                      Start date
                    </label>
                    <input
                      id="evt-start"
                      type="date"
                      className="text-input cal-date-input"
                      value={draftStart}
                      onChange={(e) => setDraftStart(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="evt-end">
                      End date
                    </label>
                    <input
                      id="evt-end"
                      type="date"
                      className="text-input cal-date-input"
                      min={draftStart}
                      value={draftEnd}
                      onChange={(e) => setDraftEnd(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="field-group">
                  <span className="field-label">Category</span>
                  <div className="cal-cat-pills">
                    {EVENT_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={draftCategory === cat}
                        className={`cal-cat-pill pressable${draftCategory === cat ? ' is-active' : ''}`}
                        onClick={() => setDraftCategory(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="cal-checkbox-row">
                  <input
                    type="checkbox"
                    checked={!draftHasClasses}
                    onChange={(e) => setDraftHasClasses(!e.target.checked)}
                  />
                  <span>No regular classes on these dates</span>
                </label>
              </div>

              <button type="submit" className="btn-primary pressable">
                Save Event
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
