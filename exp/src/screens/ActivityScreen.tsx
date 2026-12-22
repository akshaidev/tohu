import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Award,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Compass,
  LifeBuoy,
  Send,
  Trophy,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import type { DegreeBatch } from '../services/semester';
import { CalendarSection } from '../components/portal/CalendarSection';
import { MetricDetailPanel } from '../components/portal/MetricDetailPanel';
import {
  LEADERBOARD_SKELETON_ROWS,
  resolveSubjectsForBatch,
  type ActivitySectionId,
  type HomeMetricSectionId,
  type QuestSubTab,
} from '../data/portalData';

interface ActivityScreenProps {
  activeBatch: DegreeBatch | null;
}

interface ActivityNavItem {
  id: ActivitySectionId;
  label: string;
  eyebrow: string;
  description: string;
  icon: ReactNode;
}

const ACTIVITY_NAV_ITEMS: ActivityNavItem[] = [
  {
    id: 'quests',
    label: 'Quests',
    eyebrow: 'ACTIVITY / QUESTS',
    description: 'Track assignments, quizzes, and rated contests in one workspace.',
    icon: <Compass size={16} />,
  },
  {
    id: 'scorecard',
    label: 'Scorecard',
    eyebrow: 'ACTIVITY / METRICS',
    description: 'Overview of XP points, contest ratings, and semester milestones.',
    icon: <Award size={16} />,
  },
  {
    id: 'calendar',
    label: 'Calendar',
    eyebrow: 'ACTIVITY / HOLIDAYS & EVENTS',
    description: 'View institutional holidays, weekends, and manage personal events.',
    icon: <CalendarDays size={16} />,
  },
  {
    id: 'support',
    label: 'Support & Requests',
    eyebrow: 'ACTIVITY / HELP DESK',
    description: 'Submit attendance queries, lab access tickets, or academic requests.',
    icon: <LifeBuoy size={16} />,
  },
  {
    id: 'leaderboard',
    label: 'Leaderboard',
    eyebrow: 'ACTIVITY / RANKINGS',
    description: 'Live cohort standings across assignments, contests, and streaks.',
    icon: <Trophy size={16} />,
  },
];

const QUEST_SUB_TABS: Array<{ id: QuestSubTab; label: string; metricId: HomeMetricSectionId }> = [
  { id: 'assignments', label: 'Assignments', metricId: 'assignments' },
  { id: 'quiz', label: 'Quiz', metricId: 'quizzes' },
  { id: 'contests', label: 'Contests', metricId: 'contests' },
];

export function ActivityScreen({ activeBatch }: ActivityScreenProps) {
  const [activeId, setActiveId] = useState<ActivitySectionId>('quests');
  const [questTab, setQuestTab] = useState<QuestSubTab>('assignments');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [subjectMenuOpen, setSubjectMenuOpen] = useState(false);
  const subjectPickerRef = useRef<HTMLDivElement>(null);

  // Pull the exact same enrolled subject list as AcademicsScreen
  const subjects = useMemo(
    () => resolveSubjectsForBatch(activeBatch),
    [activeBatch]
  );

  useEffect(() => {
    if (
      selectedSubject !== 'all' &&
      !subjects.some((s) => s.name === selectedSubject)
    ) {
      setSelectedSubject('all');
    }
  }, [subjects, selectedSubject]);

  useEffect(() => {
    if (!subjectMenuOpen) return;
    function handlePointerDown(e: MouseEvent) {
      if (
        subjectPickerRef.current &&
        !subjectPickerRef.current.contains(e.target as Node)
      ) {
        setSubjectMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setSubjectMenuOpen(false);
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [subjectMenuOpen]);

  const todayDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const activeItem =
    ACTIVITY_NAV_ITEMS.find((item) => item.id === activeId) ?? ACTIVITY_NAV_ITEMS[0];

  const activeQuestMeta =
    QUEST_SUB_TABS.find((t) => t.id === questTab) ?? QUEST_SUB_TABS[0];

  return (
    <motion.div
      className="portal-split-layout"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={FLUID_SPRING}
    >
      <aside className="portal-sidebar" aria-label="Activity navigation">
        <div className="portal-sidebar-head">
          <h2 className="portal-sidebar-title">Activity</h2>
          <span className="portal-sidebar-count">5 sections</span>
        </div>

        <nav className="portal-sidebar-scroll" aria-label="Activity modules">
          {ACTIVITY_NAV_ITEMS.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                className={`portal-sidebar-item${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => setActiveId(item.id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="activity-sidebar-active"
                    className="portal-sidebar-active-bg"
                    transition={TACTILE_SPRING}
                  />
                )}
                <span className="portal-sidebar-item-content">
                  {item.icon}
                  <span className="portal-sidebar-item-label">{item.label}</span>
                </span>
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="portal-workspace portal-scroll">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeId}
            className="portal-workspace-inner is-wide"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="portal-workspace-header">
              <div>
                <span className="portal-eyebrow">{activeItem.eyebrow}</span>
                <h1 className="portal-workspace-title">{activeItem.label}</h1>
                <p className="portal-hero-meta" style={{ marginTop: 8 }}>
                  {activeItem.description}
                </p>
              </div>
              {activeId !== 'calendar' && activeId !== 'quests' && (
                <span className="portal-chip is-accent">Preview · Coming Soon</span>
              )}
            </header>

            {/* Quests Sidebar View: Sub Top Bar (Assignments | Quiz | Contests) + Subject Selector */}
            {activeId === 'quests' && (
              <>
                <div className="quest-controls-row">
                  <div className="quest-subnav" role="tablist" aria-label="Quest categories">
                    {QUEST_SUB_TABS.map((tab) => {
                      const isSelected = tab.id === questTab;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          className={`quest-subnav-tab${isSelected ? ' is-active' : ''}`}
                          onClick={() => setQuestTab(tab.id)}
                        >
                          {isSelected && (
                            <motion.span
                              layoutId="quest-subnav-indicator"
                              className="quest-subnav-indicator"
                              transition={TACTILE_SPRING}
                            />
                          )}
                          <span className="quest-subnav-label">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Subject selector dropdown fetched from the same Academics batch source */}
                  <div className="quest-subject-picker" ref={subjectPickerRef}>
                    <button
                      type="button"
                      className={`quest-subject-pill pressable${selectedSubject !== 'all' ? ' is-filtered' : ''}`}
                      aria-haspopup="listbox"
                      aria-expanded={subjectMenuOpen}
                      aria-label="Filter by subject"
                      onClick={() => setSubjectMenuOpen((prev) => !prev)}
                    >
                      <BookOpen size={14} />
                      <span className="quest-subject-pill-text">
                        {selectedSubject === 'all' ? 'All Subjects' : selectedSubject}
                      </span>
                      <ChevronDown
                        size={14}
                        className={`portal-batch-chevron${subjectMenuOpen ? ' is-open' : ''}`}
                      />
                    </button>

                    <AnimatePresence>
                      {subjectMenuOpen && (
                        <motion.div
                          role="listbox"
                          aria-label="Select subject"
                          className="portal-dropdown-menu"
                          initial={{ opacity: 0, y: -6, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6, scale: 0.97 }}
                          transition={TACTILE_SPRING}
                          style={{ transformOrigin: 'top right', minWidth: 230 }}
                        >
                          <div className="portal-dropdown-header">
                            Subjects · {activeBatch?.label || "S1 B'26-CS A"}
                          </div>
                          <div className="portal-dropdown-list portal-sidebar-scroll">
                            <button
                              type="button"
                              role="option"
                              aria-selected={selectedSubject === 'all'}
                              className={`portal-dropdown-item${selectedSubject === 'all' ? ' is-selected' : ''}`}
                              onClick={() => {
                                setSelectedSubject('all');
                                setSubjectMenuOpen(false);
                              }}
                            >
                              <div className="portal-dropdown-item-copy">
                                <span className="portal-dropdown-item-title">
                                  All Subjects
                                </span>
                                <span className="portal-dropdown-item-meta">
                                  {subjects.length} enrolled courses
                                </span>
                              </div>
                              {selectedSubject === 'all' && <Check size={14} />}
                            </button>

                            {subjects.map((subject) => {
                              const isSelected = selectedSubject === subject.name;
                              return (
                                <button
                                  key={subject.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  className={`portal-dropdown-item${isSelected ? ' is-selected' : ''}`}
                                  onClick={() => {
                                    setSelectedSubject(subject.name);
                                    setSubjectMenuOpen(false);
                                  }}
                                >
                                  <div className="portal-dropdown-item-copy">
                                    <span className="portal-dropdown-item-title">
                                      {subject.name}
                                    </span>
                                    <span className="portal-dropdown-item-meta">
                                      {subject.category} · {subject.code}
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
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={questTab}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <MetricDetailPanel
                      key={activeQuestMeta.metricId}
                      section={activeQuestMeta.metricId}
                      subjectFilter={selectedSubject}
                    />
                  </motion.div>
                </AnimatePresence>
              </>
            )}

            {/* Holiday & Custom Events Calendar (shifted from Home) */}
            {activeId === 'calendar' && <CalendarSection todayDate={todayDate} />}

            {activeId === 'scorecard' && (
              <>
                <section className="quest-kpi-grid" aria-label="Scorecard metrics preview">
                  <article className="portal-card quest-kpi-card">
                    <span className="quest-kpi-label">Total XP</span>
                    <span className="quest-kpi-value">—</span>
                    <span className="quest-kpi-sub">Synced once live</span>
                  </article>
                  <article className="portal-card quest-kpi-card">
                    <span className="quest-kpi-label">Cohort Rank</span>
                    <span className="quest-kpi-value">—</span>
                    <span className="quest-kpi-sub">Batch ranking pending</span>
                  </article>
                  <article className="portal-card quest-kpi-card">
                    <span className="quest-kpi-label">Contest Streak</span>
                    <span className="quest-kpi-value">83%</span>
                    <span className="quest-kpi-sub">31 / 37 contests</span>
                  </article>
                  <article className="portal-card quest-kpi-card">
                    <span className="quest-kpi-label">Assignments</span>
                    <span className="quest-kpi-value">84%</span>
                    <span className="quest-kpi-sub">187 / 222 completed</span>
                  </article>
                </section>

                <section className="portal-card portal-placeholder-card">
                  <span className="portal-placeholder-icon">
                    <Award size={24} />
                  </span>
                  <h2 className="portal-placeholder-title">Detailed Scorecard Coming Soon</h2>
                  <p className="portal-placeholder-desc">
                    Grade breakdowns, skill radars, weekly XP velocity charts, and semester GPA
                    projections will be integrated here.
                  </p>
                </section>
              </>
            )}

            {activeId === 'support' && (
              <section
                className="portal-card quest-support-card"
                aria-label="Support ticket form placeholder"
              >
                <div className="portal-section-title-group">
                  <h2 className="portal-placeholder-title" style={{ textAlign: 'left' }}>
                    Raise a Support Request
                  </h2>
                  <p
                    className="portal-placeholder-desc"
                    style={{ textAlign: 'left', maxWidth: 'none' }}
                  >
                    Ticket submission is currently a UI placeholder while backend integration is
                    under development.
                  </p>
                </div>

                <div className="portal-form">
                  <div className="portal-field-row">
                    <label className="portal-field">
                      <span className="portal-field-label">Category</span>
                      <select className="portal-select" disabled defaultValue="attendance">
                        <option value="attendance">Attendance Correction</option>
                        <option value="assignment">Assignment / Lab Issue</option>
                        <option value="timetable">Timetable &amp; Batch</option>
                        <option value="other">General Support</option>
                      </select>
                    </label>
                    <label className="portal-field">
                      <span className="portal-field-label">Subject</span>
                      <input
                        type="text"
                        className="portal-input"
                        disabled
                        placeholder="Brief summary of your request"
                      />
                    </label>
                  </div>

                  <label className="portal-field">
                    <span className="portal-field-label">Details</span>
                    <textarea
                      className="portal-textarea"
                      disabled
                      placeholder="Include lecture date, course code, or screenshot reference..."
                    />
                  </label>

                  <div className="portal-modal-actions">
                    <button
                      type="button"
                      className="portal-btn-accent"
                      disabled
                      style={{ opacity: 0.55, cursor: 'not-allowed' }}
                    >
                      <Send size={14} />
                      <span>Submit Request (Coming Soon)</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {activeId === 'leaderboard' && (
              <section className="portal-card quest-table-card" aria-label="Leaderboard preview">
                <div className="quest-table-wrap">
                  <table className="quest-table">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Student</th>
                        <th>Batch</th>
                        <th>XP Score</th>
                        <th>Streak</th>
                      </tr>
                    </thead>
                    <tbody>
                      {LEADERBOARD_SKELETON_ROWS.map((row) => (
                        <tr key={row.rank}>
                          <td style={{ color: 'var(--portal-accent-text)', fontWeight: 700 }}>
                            #{row.rank}
                          </td>
                          <td>
                            <span
                              className="skeleton-bar"
                              style={{ width: `${110 + (row.rank % 3) * 28}px` }}
                              aria-label="Placeholder student name"
                            />
                          </td>
                          <td>{row.batch}</td>
                          <td>
                            <span className="skeleton-bar" style={{ width: 52 }} />
                          </td>
                          <td>
                            <span className="skeleton-bar" style={{ width: 38 }} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div
                  style={{
                    padding: '1rem 1.25rem',
                    borderTop: '1px solid var(--portal-border)',
                    color: 'var(--portal-ink-muted)',
                    fontSize: '0.82rem',
                  }}
                >
                  Cohort rankings will sync automatically once the leaderboard endpoint is connected.
                </div>
              </section>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
    </motion.div>
  );
}
