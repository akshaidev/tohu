import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';
import { OdometerGauge } from '../components/portal/OdometerGauge';
import { TimetableSection } from '../components/portal/TimetableSection';
import {
  DEFAULT_INSTITUTION_LABEL,
  PERFORMANCE_METRICS,
  type HomeMetricSectionId,
  type TimetableClassItem,
} from '../data/portalData';

interface HomeScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  batchError: string | null;
  onOpenSection: (section: HomeMetricSectionId) => void;
  onJoinClass: (classItem: TimetableClassItem, date: Date) => void;
}

export function HomeScreen({
  session,
  activeBatch,
  batchError,
  onOpenSection,
  onJoinClass,
}: HomeScreenProps) {
  const todayDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const [timetableDate, setTimetableDate] = useState<Date>(() => {
    const initial = new Date(
      todayDate.getFullYear(),
      todayDate.getMonth(),
      todayDate.getDate()
    );
    if (initial.getDay() === 0) {
      initial.setDate(initial.getDate() + 1);
    }
    return initial;
  });

  const { lectures, assignments, contests, quizzes } = PERFORMANCE_METRICS;

  const institutionMeta = activeBatch
    ? activeBatch.fullLabel ||
      `Newton School of Technology'26 (CS) (SVYASA) – ${activeBatch.label}`
    : DEFAULT_INSTITUTION_LABEL;

  return (
    <motion.main
      className="portal-viewport portal-scroll"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FLUID_SPRING}
    >
      <div className="portal-container">
        {/* A. Student Hero Header */}
        <header className="portal-hero">
          <h1 className="portal-hero-name">{session.name}</h1>
          <p className="portal-hero-meta">{institutionMeta}</p>
        </header>

        {batchError && (
          <div className="portal-alert" role="alert">
            {batchError}
          </div>
        )}

        {/* B. Performance & Attendance Overview — entire odometer cards are functioning navigation buttons */}
        <section className="portal-section" aria-labelledby="performance-heading">
          <div className="portal-section-header">
            <div className="portal-section-title-group">
              <span className="portal-eyebrow">OVERVIEW</span>
              <h2 id="performance-heading" className="portal-section-heading">
                Performance &amp; Attendance
              </h2>
            </div>
          </div>

          <div className="portal-perf-grid">
            {/* Top Row: 2-Column Interactive Odometer Cards */}
            <div className="portal-gauge-row">
              <motion.button
                type="button"
                className="portal-card portal-gauge-card portal-interactive-card"
                onClick={() => onOpenSection('lectures')}
                aria-label={`Open ${lectures.label} breakdown: ${lectures.percentage}%, ${lectures.completed} of ${lectures.total} ${lectures.unitLabel}`}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="portal-gauge-card-head">
                  <span className="portal-metric-heading">
                    <span>{lectures.label}</span>
                    <ChevronRight size={15} className="portal-metric-chevron" />
                  </span>
                  <span className="portal-card-tag">Attendance</span>
                </div>
                <div className="portal-gauge-interactive-wrap">
                  <OdometerGauge
                    percentage={lectures.percentage}
                    label={lectures.label}
                    size="lg"
                  />
                </div>
                <div className="portal-gauge-card-foot">
                  <span className="odometer-ratio">
                    {lectures.completed} / {lectures.total} {lectures.unitLabel}
                  </span>
                  <span className="portal-open-hint">View details</span>
                </div>
              </motion.button>

              <motion.button
                type="button"
                className="portal-card portal-gauge-card portal-interactive-card"
                onClick={() => onOpenSection('assignments')}
                aria-label={`Open ${assignments.label} breakdown: ${assignments.percentage}%, ${assignments.completed} of ${assignments.total} ${assignments.unitLabel}`}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="portal-gauge-card-head">
                  <span className="portal-metric-heading">
                    <span>{assignments.label}</span>
                    <ChevronRight size={15} className="portal-metric-chevron" />
                  </span>
                  <span className="portal-card-tag">Completion</span>
                </div>
                <div className="portal-gauge-interactive-wrap">
                  <OdometerGauge
                    percentage={assignments.percentage}
                    label={assignments.label}
                    size="lg"
                  />
                </div>
                <div className="portal-gauge-card-foot">
                  <span className="odometer-ratio">
                    {assignments.completed} / {assignments.total} {assignments.unitLabel}
                  </span>
                  <span className="portal-open-hint">View details</span>
                </div>
              </motion.button>
            </div>

            {/* Bottom Row: Unified Full-Width Contests (~70%) & Quizzes (~30%) Interactive Panes */}
            <div className="portal-card portal-unified-card">
              <button
                type="button"
                className="portal-contests-pane portal-interactive-pane"
                onClick={() => onOpenSection('contests')}
                aria-label={`Open ${contests.label} breakdown: ${contests.percentage}%, ${contests.completed} of ${contests.total}`}
              >
                <div className="portal-contests-top">
                  <div className="portal-contests-title-group">
                    <span className="portal-metric-heading">
                      <span>{contests.label}</span>
                      <ChevronRight size={15} className="portal-metric-chevron" />
                    </span>
                    <span className="portal-contests-sub">
                      Rated coding assessments &amp; weekly sprints
                    </span>
                  </div>

                  <div className="portal-contests-stats">
                    <span className="portal-contests-ratio">
                      {contests.completed} / {contests.total}
                    </span>
                    <span className="portal-contests-sep" aria-hidden="true">
                      —
                    </span>
                    <span className="portal-contests-pct">{contests.percentage}%</span>
                  </div>
                </div>

                <div
                  className="portal-progress-track"
                  role="progressbar"
                  aria-valuenow={contests.percentage}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${contests.label}: ${contests.percentage}%`}
                >
                  <motion.div
                    className="portal-progress-fill"
                    initial={{ width: 0 }}
                    animate={{ width: `${contests.percentage}%` }}
                    transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
              </button>

              <button
                type="button"
                className="portal-quizzes-pane portal-interactive-pane"
                onClick={() => onOpenSection('quizzes')}
                aria-label={`Open ${quizzes.label} breakdown: ${quizzes.percentage}%, ${quizzes.completed} of ${quizzes.total} ${quizzes.unitLabel}`}
              >
                <div className="portal-gauge-interactive-wrap">
                  <OdometerGauge
                    percentage={quizzes.percentage}
                    label={quizzes.label}
                    size="sm"
                  />
                </div>
                <div className="portal-quiz-copy">
                  <span className="portal-metric-heading">
                    <span>{quizzes.label}</span>
                    <ChevronRight size={14} className="portal-metric-chevron" />
                  </span>
                  <span className="portal-quiz-ratio">
                    {quizzes.completed} / {quizzes.total}
                  </span>
                  <span className="portal-card-tag">{quizzes.unitLabel}</span>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* C. Combined Timetable + Join Class Calendar */}
        <TimetableSection
          selectedDate={timetableDate}
          onSelectDate={setTimetableDate}
          onJoinClass={onJoinClass}
        />
      </div>
    </motion.main>
  );
}
