import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  CalendarOff,
  Check,
  Clock,
  Copy,
  GraduationCap,
  MapPin,
  Radio,
  Video,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import {
  INSTITUTIONAL_HOLIDAYS,
  formatLongDateHeading,
  getClassesForDate,
  toDateKey,
  type TimetableClassItem,
} from '../data/portalData';

interface LiveClassesScreenProps {
  date: Date;
  focusedClass: TimetableClassItem | null;
  onBack: () => void;
}

export function LiveClassesScreen({
  date,
  focusedClass,
  onBack,
}: LiveClassesScreenProps) {
  const [launchedId, setLaunchedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const liveClasses = useMemo(
    () =>
      getClassesForDate(date, 'ALL BATCHES').filter((c) => c.status === 'Live'),
    [date]
  );

  const holiday = useMemo(
    () => INSTITUTIONAL_HOLIDAYS.find((h) => h.date === toDateKey(date)) ?? null,
    [date]
  );

  useEffect(() => {
    if (!copiedId) return;
    const t = window.setTimeout(() => setCopiedId(null), 2200);
    return () => window.clearTimeout(t);
  }, [copiedId]);

  useEffect(() => {
    if (!launchedId) return;
    const t = window.setTimeout(() => setLaunchedId(null), 4000);
    return () => window.clearTimeout(t);
  }, [launchedId]);

  const liveCount = liveClasses.length;
  const liveHeadline =
    liveCount === 1
      ? 'class is live right now'
      : 'classes are live right now';

  const handleCopyLink = (item: TimetableClassItem) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(item.joinUrl).catch(() => {});
    }
    setCopiedId(item.id);
  };

  return (
    <motion.main
      className="portal-viewport portal-scroll"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={FLUID_SPRING}
    >
      <div className="portal-container" style={{ gap: '1.75rem' }}>
        <button type="button" className="portal-back-btn" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>Back to Home</span>
        </button>

        <header className="portal-hero" style={{ paddingBottom: '1.4rem' }}>
          <span className="portal-eyebrow">HOME / LIVE CLASSES</span>
          <h1
            className="portal-hero-name"
            style={{ fontSize: 'clamp(2.2rem, 4.4vw, 3.1rem)' }}
          >
            Live Classes
          </h1>
          <p className="portal-hero-meta">{formatLongDateHeading(date)}</p>
        </header>

        {/* Live Counter Hero Card — no batch selector or batch labels */}
        <section className="portal-card live-counter-card" aria-live="polite">
          <div className="live-counter-main">
            <div className={`live-counter-badge${liveCount > 0 ? ' is-live' : ''}`}>
              <Radio size={18} />
            </div>
            <div className="live-counter-copy">
              <div className="live-counter-number-row">
                <span className="live-counter-num">{liveCount}</span>
                <span className="live-counter-label">{liveHeadline}</span>
              </div>
              <p className="live-counter-sub">
                {holiday
                  ? `${holiday.title} — No classes are live today.`
                  : 'Showing only currently active live sessions.'}
              </p>
            </div>
          </div>

          <div className="live-stat-pill">
            <span className="live-stat-val">{liveCount}</span>
            <span className="live-stat-key">Active</span>
          </div>
        </section>

        <AnimatePresence>
          {launchedId && (
            <motion.div
              role="status"
              className="portal-toast-banner"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={TACTILE_SPRING}
            >
              <span>
                <strong>Local preview:</strong> Live classroom stream links are mocked
                until the backend dispatcher is connected.
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Live Classes Only */}
        <section className="portal-section">
          <span className="portal-eyebrow">ACTIVE NOW</span>
          {liveClasses.length === 0 ? (
            <div className="schedule-empty">
              <CalendarOff size={22} color="var(--portal-ink-muted)" />
              <p className="schedule-empty-title">No classes are live right now</p>
              <p className="schedule-empty-sub">
                {holiday
                  ? holiday.note || 'Enjoy the holiday break.'
                  : 'There are currently no active sessions running.'}
              </p>
            </div>
          ) : (
            <div className="schedule-list">
              {liveClasses.map((item) => {
                const isFocused = focusedClass?.id === item.id;
                const isLaunched = launchedId === item.id;
                const isCopied = copiedId === item.id;

                return (
                  <article
                    key={item.id}
                    className={`portal-card class-card${isFocused ? ' live-focused-card' : ''}`}
                  >
                    <div className="class-card-top">
                      <div className="class-card-info">
                        <div className="class-card-meta-row">
                          <h3 className="class-card-title">{item.subject}</h3>
                          <span className="class-status-badge is-live">
                            <span className="class-status-dot" aria-hidden="true" />
                            <span>Live</span>
                          </span>
                          {isFocused && (
                            <span className="portal-chip is-accent">Selected</span>
                          )}
                        </div>
                        <span className="class-card-subtitle">{item.subtitle}</span>
                        <span className="class-teacher-line">
                          <GraduationCap size={14} />
                          <span>{item.teacher}</span>
                        </span>
                      </div>

                      <span className="class-time-pill">
                        <Clock size={13} />
                        <span>
                          {item.startTime} – {item.endTime}
                        </span>
                      </span>
                    </div>

                    <div className="class-card-divider" />

                    <div className="class-card-bottom">
                      <div className="class-location-group">
                        <span className="class-location-pill">
                          <MapPin size={13} />
                          <span>{item.location}</span>
                        </span>
                        <span className="class-room-detail">{item.roomDetail}</span>
                      </div>

                      <div className="class-bottom-right">
                        <button
                          type="button"
                          className="portal-icon-btn"
                          title="Copy class link"
                          aria-label={`Copy join link for ${item.subject}`}
                          onClick={() => handleCopyLink(item)}
                          style={{ width: 34, height: 34 }}
                        >
                          {isCopied ? <Check size={14} /> : <Copy size={14} />}
                        </button>

                        <button
                          type="button"
                          className="class-join-btn pressable is-live"
                          onClick={() => setLaunchedId(item.id)}
                        >
                          <Video size={14} />
                          <span>
                            {isLaunched
                              ? 'Session Opened (Mock)'
                              : 'Enter Live Stream'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </motion.main>
  );
}
