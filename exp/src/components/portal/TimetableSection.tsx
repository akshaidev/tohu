import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarOff,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  GraduationCap,
  MapPin,
  Video,
} from 'lucide-react';
import { TACTILE_SPRING } from '../../configuration/motion';
import {
  INSTITUTIONAL_HOLIDAYS,
  TIMETABLE_BATCH_FILTERS,
  WEEKLY_TIMETABLE,
  formatLongDateHeading,
  getMondayOfWeek,
  toDateKey,
  type TimetableBatchFilter,
  type TimetableClassItem,
} from '../../data/portalData';

interface TimetableSectionProps {
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  onJoinClass: (classItem: TimetableClassItem, date: Date) => void;
}

const WEEKDAY_SHORT = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export function TimetableSection({
  selectedDate,
  onSelectDate,
  onJoinClass,
}: TimetableSectionProps) {
  const [batchFilter, setBatchFilter] = useState<TimetableBatchFilter>('BATCH A2');
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  const weekMonday = useMemo(() => getMondayOfWeek(selectedDate), [selectedDate]);

  const weekDays = useMemo(() => {
    return WEEKDAY_SHORT.map((label, offset) => {
      const date = new Date(
        weekMonday.getFullYear(),
        weekMonday.getMonth(),
        weekMonday.getDate() + offset
      );
      const key = toDateKey(date);
      const holiday = INSTITUTIONAL_HOLIDAYS.find((h) => h.date === key);
      const entries = WEEKLY_TIMETABLE[offset + 1] ?? [];
      const hasClasses = !holiday && entries.some((e) => e.kind === 'class');
      return { label, date, key, holiday, hasClasses };
    });
  }, [weekMonday]);

  useEffect(() => {
    if (!filterOpen) return;
    function onDown(e: MouseEvent) {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setFilterOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [filterOpen]);

  const selectedKey = toDateKey(selectedDate);
  const activeHoliday = INSTITUTIONAL_HOLIDAYS.find((h) => h.date === selectedKey);
  const jsDay = selectedDate.getDay();

  const scheduleEntries = useMemo(() => {
    if (activeHoliday || jsDay === 0) return [];
    const raw = WEEKLY_TIMETABLE[jsDay] ?? [];
    if (batchFilter === 'ALL BATCHES') return raw;
    return raw.filter((entry) => {
      if (entry.kind === 'break') return true;
      return entry.batches.includes(batchFilter);
    });
  }, [activeHoliday, jsDay, batchFilter]);

  const hasVisibleClasses = scheduleEntries.some((entry) => entry.kind === 'class');
  const displayEntries = hasVisibleClasses ? scheduleEntries : [];

  function shiftWeek(direction: -1 | 1) {
    const next = new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate() + direction * 7
    );
    if (next.getDay() === 0) {
      next.setDate(next.getDate() + 1);
    }
    onSelectDate(next);
  }

  return (
    <section className="portal-section" aria-labelledby="timetable-heading">
      <div className="portal-section-header">
        <div className="portal-section-title-group">
          <span className="portal-eyebrow">TIMETABLE &amp; LIVE CLASSES</span>
          <h2 id="timetable-heading" className="portal-section-heading">
            {formatLongDateHeading(selectedDate)}
          </h2>
        </div>

        <div className="timetable-filter-wrap" ref={filterRef}>
          <button
            type="button"
            className="timetable-filter-pill pressable"
            aria-haspopup="listbox"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((prev) => !prev)}
          >
            <span>{batchFilter}</span>
            <ChevronDown
              size={14}
              className={`portal-batch-chevron${filterOpen ? ' is-open' : ''}`}
            />
          </button>

          <AnimatePresence>
            {filterOpen && (
              <motion.div
                role="listbox"
                aria-label="Filter schedule by batch"
                className="portal-dropdown-menu"
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={TACTILE_SPRING}
                style={{ minWidth: 180, transformOrigin: 'top right' }}
              >
                <div className="portal-dropdown-header">Batch Filter</div>
                <div className="portal-dropdown-list">
                  {TIMETABLE_BATCH_FILTERS.map((option) => {
                    const isSelected = option === batchFilter;
                    return (
                      <button
                        key={option}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`portal-dropdown-item${isSelected ? ' is-selected' : ''}`}
                        onClick={() => {
                          setBatchFilter(option);
                          setFilterOpen(false);
                        }}
                      >
                        <span className="portal-dropdown-item-title portal-mono">
                          {option}
                        </span>
                        {isSelected && <Check size={14} />}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Week selector strip (MON - SAT) */}
      <div className="portal-card week-strip-card">
        <button
          type="button"
          className="week-chevron-btn"
          aria-label="Previous week"
          onClick={() => shiftWeek(-1)}
        >
          <ChevronLeft size={18} />
        </button>

        <div className="week-days-grid" role="tablist" aria-label="Select day of week">
          {weekDays.map((day) => {
            const isActive = day.key === selectedKey;
            return (
              <button
                key={day.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`week-day-pill${isActive ? ' is-active' : ''}${day.holiday ? ' is-holiday' : ''}`}
                onClick={() => onSelectDate(day.date)}
                title={day.holiday ? day.holiday.title : undefined}
              >
                {isActive && (
                  <motion.span
                    layoutId="timetable-active-day"
                    className="week-day-active-bg"
                    transition={TACTILE_SPRING}
                  />
                )}
                <span className="week-day-label">{day.label}</span>
                <span className="week-day-num">{day.date.getDate()}</span>
                <span
                  className="week-day-dot"
                  style={{ opacity: day.hasClasses || day.holiday ? undefined : 0 }}
                />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="week-chevron-btn"
          aria-label="Next week"
          onClick={() => shiftWeek(1)}
        >
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Combined Class Cards (Teacher + Location + Time + Join Class button) */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${selectedKey}-${batchFilter}`}
          className="schedule-list"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {activeHoliday ? (
            <div className="schedule-empty">
              <CalendarOff size={22} color="var(--portal-danger-bright)" />
              <p className="schedule-empty-title">{activeHoliday.title}</p>
              <p className="schedule-empty-sub">
                {activeHoliday.note || 'Institutional holiday — No classes scheduled today.'}
              </p>
            </div>
          ) : displayEntries.length === 0 ? (
            <div className="schedule-empty">
              <CalendarOff size={22} color="var(--portal-ink-muted)" />
              <p className="schedule-empty-title">No classes scheduled</p>
              <p className="schedule-empty-sub">
                {jsDay === 0
                  ? 'Sunday weekend — Take time to recharge.'
                  : `No sessions listed for ${batchFilter} on this day.`}
              </p>
            </div>
          ) : (
            displayEntries.map((entry) => {
              if (entry.kind === 'break') {
                return (
                  <div key={entry.id} className="break-card">
                    <div className="break-card-left">
                      <Coffee size={16} />
                      <span>{entry.label}</span>
                    </div>
                    <span className="break-time-pill">
                      <Clock size={12} />
                      <span>
                        {entry.startTime} – {entry.endTime}
                      </span>
                    </span>
                  </div>
                );
              }

              const isLive = entry.status === 'Live';

              return (
                <article key={entry.id} className="portal-card class-card">
                  <div className="class-card-top">
                    <div className="class-card-info">
                      <div className="class-card-meta-row">
                        <h3 className="class-card-title">{entry.subject}</h3>
                        <span className={`class-status-badge${isLive ? ' is-live' : ''}`}>
                          <span className="class-status-dot" aria-hidden="true" />
                          <span>{entry.status}</span>
                        </span>
                      </div>
                      <span className="class-card-subtitle">{entry.subtitle}</span>
                      <span className="class-teacher-line">
                        <GraduationCap size={14} />
                        <span>{entry.teacher}</span>
                      </span>
                    </div>

                    <span className="class-time-pill">
                      <Clock size={13} />
                      <span>
                        {entry.startTime} – {entry.endTime}
                      </span>
                    </span>
                  </div>

                  <div className="class-card-divider" />

                  <div className="class-card-bottom">
                    <div className="class-location-group">
                      <span className="class-location-pill">
                        <MapPin size={13} />
                        <span>{entry.location}</span>
                      </span>
                      <span className="class-room-detail">{entry.roomDetail}</span>
                    </div>

                    <div className="class-bottom-right">
                      <div className="class-batches-row">
                        {entry.batches.map((b) => (
                          <span
                            key={b}
                            className={`class-batch-tag${batchFilter === b ? ' is-matched' : ''}`}
                          >
                            {b}
                          </span>
                        ))}
                      </div>

                      <button
                        type="button"
                        className={`class-join-btn pressable${isLive ? ' is-live' : ''}`}
                        onClick={() => onJoinClass(entry, selectedDate)}
                      >
                        <Video size={14} />
                        <span>{isLive ? 'Join Live' : 'Join Class'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
