import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  LifeBuoy,
  Plus,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import { fetchManifest } from '../services/bridge';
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

type CampusSection = 'calendar' | 'support' | 'leaderboard';

interface CampusScreenProps {
  activeBatch: DegreeBatch | null;
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
const EVENT_CATEGORIES: EventCategory[] = ['Personal', 'IA', 'Mid-Sem', 'End-Sem', 'Holiday'];

export function CampusScreen({ activeBatch }: CampusScreenProps) {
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

  const selectedDayNum = selectedDateObj.getDate();
  const selectedWeekday = selectedDateObj
    .toLocaleDateString('en-IN', { weekday: 'long' })
    .toUpperCase();
  const selectedMonthYear = selectedDateObj
    .toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    .toUpperCase();

  return (
    <main className="academics-shell campus-shell">
      <aside className="academics-sidebar" aria-label="Campus sections">
        <div className="academics-sidebar-head">
          <div className="academics-sidebar-copy">
            <span className="academics-sidebar-title">Campus</span>
            <span className="academics-sidebar-count">3 sections</span>
          </div>
        </div>

        <div className="academics-subject-list">
          <button
            type="button"
            className={`academics-subject-btn campus-nav-btn${section === 'calendar' ? ' is-active' : ''}`}
            onClick={() => setSection('calendar')}
          >
            <CalendarIcon size={15} />
            <span>Calendar</span>
          </button>
          <button
            type="button"
            className={`academics-subject-btn campus-nav-btn${section === 'support' ? ' is-active' : ''}`}
            onClick={() => setSection('support')}
          >
            <LifeBuoy size={15} />
            <span>Support &amp; Requests</span>
          </button>
          <button
            type="button"
            className={`academics-subject-btn campus-nav-btn${section === 'leaderboard' ? ' is-active' : ''}`}
            onClick={() => setSection('leaderboard')}
          >
            <Trophy size={15} />
            <span>Leaderboard</span>
          </button>
        </div>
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
                <header className="academics-header">
                  <span className="home-kicker">CAMPUS / HOLIDAYS &amp; EVENTS</span>
                  <h1 className="home-greeting">Calendar</h1>
                  <p className="home-meta">
                    View institutional holidays, weekends, and manage personal events.
                  </p>
                </header>

                <div className="cal-grid-layout">
                  <div className="home-card cal-day-panel">
                    <div className="cal-day-head">
                      <span className="cal-day-big">{selectedDayNum}</span>
                      <div className="cal-day-meta">
                        <span className="cal-day-weekday">{selectedWeekday}</span>
                        <span className="cal-day-monthyear">{selectedMonthYear}</span>
                      </div>
                    </div>

                    <div className="cal-day-body">
                      {selectedHolidays.map((entry, idx) => (
                        <div key={`holiday-${idx}-${entry.title}`} className="cal-entry is-holiday">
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
                            <span className="cal-entry-title">Regular classes suspended</span>
                          </div>
                        </div>
                      )}

                      {selectedManifestEvents.map((entry, idx) => (
                        <div key={`event-${idx}-${entry.title}`} className="cal-entry is-custom">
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
                            className="combine-remove-btn pressable"
                            aria-label={`Delete ${ev.title}`}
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
                            No holidays or events scheduled for this day.
                          </div>
                        )}
                    </div>

                    <button
                      type="button"
                      className="btn-secondary pressable"
                      onClick={openAddModal}
                    >
                      <Plus size={15} />
                      <span>Add Event</span>
                    </button>
                  </div>

                  <div className="home-card cal-month-panel">
                    <div className="cal-month-top">
                      <div className="cal-month-copy">
                        <span className="cal-month-title">Holiday Calendar</span>
                        <span className="cal-month-sub">{monthHeading.toUpperCase()}</span>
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
                            onClick={jumpToToday}
                          >
                            <CircleDot size={13} />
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
                          <span>ADD EVENT</span>
                        </button>
                      </div>
                    </div>

                    <div className="cal-weekdays">
                      {WEEKDAY_HEADERS.map((d, idx) => (
                        <span
                          key={idx}
                          className={`cal-weekday${idx >= 5 ? ' is-weekend' : ''}`}
                        >
                          {d}
                        </span>
                      ))}
                    </div>

                    <div className="cal-cells">
                      {calendarCells.map((cell) => {
                        const isSelected = cell.key === selectedDateKey;
                        const isToday = cell.key === todayKey;
                        const cellEntries = holidayMap.get(cell.key) ?? [];
                        const isHoliday = cellEntries.some((entry) => entry.isHoliday);
                        const hasEvent =
                          cellEntries.some((entry) => !entry.isHoliday) ||
                          customEvents.some((ev) => isDateInEvent(cell.key, ev));

                        return (
                          <button
                            key={cell.key}
                            type="button"
                            className={`cal-cell${!cell.inMonth ? ' is-outside' : ''}${cell.isWeekend ? ' is-weekend' : ''}${isHoliday ? ' is-holiday' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                            onClick={() => {
                              setSelectedDateKey(cell.key);
                              if (!cell.inMonth) {
                                setViewYear(cell.date.getFullYear());
                                setViewMonth(cell.date.getMonth());
                              }
                            }}
                          >
                            <span>{cell.date.getDate()}</span>
                            {hasEvent && <span className="cal-cell-dot" />}
                          </button>
                        );
                      })}
                    </div>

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
                  <p className="home-meta">Searchable FAQs and direct support tickets.</p>
                </header>
                <div className="detail-empty">Up next.</div>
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
                  <p className="home-meta">Batch attendance XP rankings.</p>
                </header>
                <div className="detail-empty">Up next.</div>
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
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Close add event dialog"
                  onClick={() => setModalOpen(false)}
                >
                  <X size={15} />
                </button>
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
                      className="text-input"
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
                      className="text-input"
                      min={draftStart}
                      value={draftEnd}
                      onChange={(e) => setDraftEnd(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="field-group">
                  <span className="field-label">Category</span>
                  <div className="detail-pills">
                    {EVENT_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`detail-pill${draftCategory === cat ? ' is-active' : ''}`}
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
