import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { TACTILE_SPRING } from '../../configuration/motion';
import {
  INSTITUTIONAL_HOLIDAYS,
  formatDisplayTime,
  parseDateKey,
  readCustomEvents,
  saveCustomEvents,
  toDateKey,
  type PortalCalendarEvent,
} from '../../data/portalData';

const WEEKDAY_HEADERS = [
  { label: 'M', weekend: false },
  { label: 'T', weekend: false },
  { label: 'W', weekend: false },
  { label: 'T', weekend: false },
  { label: 'F', weekend: false },
  { label: 'S', weekend: true },
  { label: 'S', weekend: true },
];

interface CalendarSectionProps {
  todayDate: Date;
}

export function CalendarSection({ todayDate }: CalendarSectionProps) {
  const todayKey = useMemo(() => toDateKey(todayDate), [todayDate]);

  const [selectedDate, setSelectedDate] = useState<Date>(() => todayDate);
  const [viewMonth, setViewMonth] = useState<Date>(
    () => new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)
  );
  const [customEvents, setCustomEvents] = useState<PortalCalendarEvent[]>(readCustomEvents);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [dateInput, setDateInput] = useState(todayKey);
  const [timeInput, setTimeInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    saveCustomEvents(customEvents);
  }, [customEvents]);

  useEffect(() => {
    if (!modalOpen) return;
    const focusTimer = window.setTimeout(() => titleRef.current?.focus(), 60);
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setModalOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
    };
  }, [modalOpen]);

  const allEventsByDate = useMemo(() => {
    const map = new Map<string, PortalCalendarEvent[]>();
    for (const item of [...INSTITUTIONAL_HOLIDAYS, ...customEvents]) {
      const existing = map.get(item.date);
      if (existing) {
        existing.push(item);
      } else {
        map.set(item.date, [item]);
      }
    }
    return map;
  }, [customEvents]);

  const selectedKey = toDateKey(selectedDate);
  const selectedDayEvents = allEventsByDate.get(selectedKey) ?? [];
  const selectedIsWeekend = selectedDate.getDay() === 0 || selectedDate.getDay() === 6;
  const selectedHasHoliday = selectedDayEvents.some((ev) => ev.kind === 'holiday');

  // Build 42-cell (or 35-cell) Monday-first grid for current month
  const calendarCells = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startWeekday = (firstOfMonth.getDay() + 6) % 7; // Mon=0 ... Sun=6
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = startWeekday + daysInMonth > 35 ? 42 : 35;

    return Array.from({ length: totalCells }, (_, idx) => {
      const dayOffset = idx - startWeekday + 1;
      const date = new Date(year, month, dayOffset);
      const key = toDateKey(date);
      const isOutside = date.getMonth() !== month;
      const dayEvents = allEventsByDate.get(key) ?? [];
      const isWeekend = date.getDay() === 0 || date.getDay() === 6;
      const hasHoliday = dayEvents.some((ev) => ev.kind === 'holiday');
      const hasCustom = dayEvents.some((ev) => ev.kind === 'custom');

      return {
        date,
        key,
        isOutside,
        isWeekend,
        hasHoliday,
        hasCustom,
        isToday: key === todayKey,
        isSelected: key === selectedKey,
        label: dayEvents.map((ev) => ev.title).join(', '),
      };
    });
  }, [viewMonth, allEventsByDate, todayKey, selectedKey]);

  const monthHeading = viewMonth
    .toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    .toUpperCase();

  function openAddModal() {
    setTitleInput('');
    setDateInput(selectedKey);
    setTimeInput('');
    setNoteInput('');
    setModalOpen(true);
  }

  function handleAddEvent(event: FormEvent) {
    event.preventDefault();
    const trimmedTitle = titleInput.trim();
    if (!trimmedTitle || !dateInput) return;

    const newEvent: PortalCalendarEvent = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: trimmedTitle,
      date: dateInput,
      time: timeInput.trim() || undefined,
      note: noteInput.trim() || undefined,
      kind: 'custom',
    };

    setCustomEvents((prev) => [...prev, newEvent]);
    const targetDate = parseDateKey(dateInput);
    setSelectedDate(targetDate);
    setViewMonth(new Date(targetDate.getFullYear(), targetDate.getMonth(), 1));
    setModalOpen(false);
  }

  function handleDeleteEvent(id: string) {
    setCustomEvents((prev) => prev.filter((item) => item.id !== id));
  }

  function jumpToToday() {
    setSelectedDate(todayDate);
    setViewMonth(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1));
  }

  function shiftMonth(direction: -1 | 1) {
    setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + direction, 1));
  }

  return (
    <section className="portal-section" aria-labelledby="calendar-section-heading">
      <div className="portal-section-header">
        <div className="portal-section-title-group">
          <span className="portal-eyebrow">CALENDAR</span>
          <h2 id="calendar-section-heading" className="portal-section-heading">
            Holidays &amp; Personal Events
          </h2>
        </div>
      </div>

      <div className="calendar-grid-layout">
        {/* Left/Top Card: Selected Day & Events */}
        <div className="portal-card selected-day-card">
          <div className="selected-day-header">
            <span
              className={`selected-day-numeral${selectedIsWeekend || selectedHasHoliday ? ' is-red' : ''}`}
            >
              {selectedDate.getDate()}
            </span>
            <div className="selected-day-meta">
              <span
                className={`selected-day-weekday${selectedIsWeekend || selectedHasHoliday ? ' is-red' : ''}`}
              >
                {selectedDate.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()}
              </span>
              <span className="selected-day-month">
                {selectedDate
                  .toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
                  .toUpperCase()}
              </span>
            </div>
          </div>

          <div className="selected-day-events">
            {selectedDayEvents.length === 0 ? (
              <div className="selected-events-empty">
                No holidays or events scheduled for this day.
              </div>
            ) : (
              selectedDayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className={`event-item${ev.kind === 'holiday' ? ' is-holiday' : ''}`}
                >
                  <div className="event-item-top">
                    <span className="event-item-title">{ev.title}</span>
                    <span
                      className={`event-item-badge${ev.kind === 'holiday' ? ' is-holiday' : ' is-custom'}`}
                    >
                      {ev.kind === 'holiday' ? 'Holiday' : 'Event'}
                    </span>
                  </div>

                  {(ev.time || ev.kind === 'custom') && (
                    <div className="event-item-meta">
                      {ev.time ? (
                        <span className="event-item-time">
                          <Clock size={12} />
                          <span>{formatDisplayTime(ev.time)}</span>
                        </span>
                      ) : (
                        <span />
                      )}
                      {ev.kind === 'custom' && (
                        <button
                          type="button"
                          className="event-delete-btn"
                          aria-label={`Remove ${ev.title}`}
                          title="Remove event"
                          onClick={() => handleDeleteEvent(ev.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  )}

                  {ev.note && <p className="event-item-note">{ev.note}</p>}
                </div>
              ))
            )}
          </div>

          <div className="selected-day-footer">
            <button
              type="button"
              className="portal-btn-ghost selected-day-add-btn pressable"
              onClick={openAddModal}
            >
              <Plus size={15} />
              <span>Add Event</span>
            </button>
          </div>
        </div>

        {/* Right/Main Card: Monthly Calendar Grid */}
        <div className="portal-card calendar-card">
          <div className="calendar-card-head">
            <div className="calendar-title-group">
              <h3 className="calendar-title">Holiday Calendar</h3>
              <span className="calendar-month-label">{monthHeading}</span>
            </div>

            <div className="calendar-controls">
              <div className="calendar-nav-group">
                <button
                  type="button"
                  className="calendar-icon-btn"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="calendar-icon-btn"
                  aria-label="Jump to today"
                  title="Jump to today"
                  onClick={jumpToToday}
                >
                  <Crosshair size={14} />
                </button>
                <button
                  type="button"
                  className="calendar-icon-btn"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              <button
                type="button"
                className="portal-btn-accent pressable"
                onClick={openAddModal}
              >
                <Plus size={14} strokeWidth={2.5} />
                <span>ADD EVENT</span>
              </button>
            </div>
          </div>

          <div className="calendar-weekdays" aria-hidden="true">
            {WEEKDAY_HEADERS.map((wd, idx) => (
              <span
                key={`${wd.label}-${idx}`}
                className={`calendar-weekday${wd.weekend ? ' is-weekend' : ''}`}
              >
                {wd.label}
              </span>
            ))}
          </div>

          <div className="calendar-days-grid" role="grid" aria-label={monthHeading}>
            {calendarCells.map((cell) => {
              const classes = [
                'calendar-cell',
                cell.isOutside ? 'is-outside' : '',
                cell.isWeekend ? 'is-weekend' : '',
                cell.hasHoliday ? 'is-holiday' : '',
                cell.isToday ? 'is-today' : '',
                cell.isSelected ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={cell.key}
                  type="button"
                  className={classes}
                  aria-pressed={cell.isSelected}
                  aria-label={`${cell.date.toDateString()}${cell.label ? `, ${cell.label}` : ''}`}
                  title={cell.label || undefined}
                  onClick={() => {
                    setSelectedDate(cell.date);
                    if (cell.isOutside) {
                      setViewMonth(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
                    }
                  }}
                >
                  <span>{cell.date.getDate()}</span>
                  {(cell.hasHoliday || cell.hasCustom) && (
                    <span className="calendar-cell-dots" aria-hidden="true">
                      {cell.hasHoliday && <span className="calendar-dot is-holiday" />}
                      {cell.hasCustom && <span className="calendar-dot is-custom" />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="calendar-legend">
            <span className="calendar-legend-item">
              <span className="legend-swatch is-accent" />
              <span>Today / Selected</span>
            </span>
            <span className="calendar-legend-item">
              <span className="legend-swatch is-danger" />
              <span>Holiday / Weekend</span>
            </span>
            <span className="calendar-legend-item">
              <span className="legend-swatch is-event" />
              <span>Custom Event</span>
            </span>
          </div>
        </div>
      </div>

      {/* Add Custom Event Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            className="portal-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalOpen(false);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="add-event-modal-title"
              className="portal-modal"
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={TACTILE_SPRING}
            >
              <div className="portal-modal-head">
                <div>
                  <h3 id="add-event-modal-title" className="portal-modal-title">
                    Add Custom Event
                  </h3>
                  <p className="portal-modal-sub">
                    Save a reminder, deadline, or study session to your calendar.
                  </p>
                </div>
                <button
                  type="button"
                  className="portal-icon-btn"
                  aria-label="Close modal"
                  onClick={() => setModalOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>

              <form className="portal-form" onSubmit={handleAddEvent}>
                <label className="portal-field">
                  <span className="portal-field-label">Title *</span>
                  <input
                    ref={titleRef}
                    type="text"
                    required
                    maxLength={80}
                    className="portal-input"
                    placeholder="e.g., PSP Lab Viva"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                  />
                </label>

                <div className="portal-field-row">
                  <label className="portal-field">
                    <span className="portal-field-label">Date *</span>
                    <input
                      type="date"
                      required
                      className="portal-input"
                      value={dateInput}
                      onChange={(e) => setDateInput(e.target.value)}
                    />
                  </label>

                  <label className="portal-field">
                    <span className="portal-field-label">Time (optional)</span>
                    <input
                      type="time"
                      className="portal-input"
                      value={timeInput}
                      onChange={(e) => setTimeInput(e.target.value)}
                    />
                  </label>
                </div>

                <label className="portal-field">
                  <span className="portal-field-label">Note (optional)</span>
                  <textarea
                    className="portal-textarea"
                    maxLength={280}
                    placeholder="Room, syllabus chapters, or quick reminder..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                </label>

                <div className="portal-modal-actions">
                  <button
                    type="button"
                    className="portal-btn-ghost pressable"
                    onClick={() => setModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="portal-btn-accent pressable"
                  >
                    <Plus size={14} strokeWidth={2.5} />
                    <span>Save Event</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
