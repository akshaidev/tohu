import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  ClipboardList,
  FileText,
  FlaskConical,
  HeartPulse,
  Layers,
  Video,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import type { DegreeBatch } from '../services/semester';
import {
  DEFAULT_SUBJECTS,
  resolveSubjectsForBatch,
  type PortalSubject,
} from '../data/portalData';

interface AcademicsScreenProps {
  activeBatch: DegreeBatch | null;
}

function renderSubjectIcon(category: PortalSubject['category']) {
  if (category === 'Lab') return <FlaskConical size={15} />;
  if (category === 'Wellness') return <HeartPulse size={15} />;
  return <BookOpen size={15} />;
}

export function AcademicsScreen({ activeBatch }: AcademicsScreenProps) {
  const subjects: PortalSubject[] = useMemo(
    () => resolveSubjectsForBatch(activeBatch),
    [activeBatch]
  );

  const [selectedId, setSelectedId] = useState<string>(() => subjects[0]?.id ?? '');

  const activeSubject =
    subjects.find((s) => s.id === selectedId) ?? subjects[0] ?? DEFAULT_SUBJECTS[0];

  return (
    <motion.div
      className="portal-split-layout"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={FLUID_SPRING}
    >
      <aside className="portal-sidebar" aria-label="Subjects">
        <div className="portal-sidebar-head">
          <h2 className="portal-sidebar-title">Subjects</h2>
          <span className="portal-sidebar-count">{subjects.length} enrolled</span>
        </div>

        <nav className="portal-sidebar-scroll" aria-label="Enrolled subjects">
          {subjects.map((subject) => {
            const isActive = subject.id === activeSubject.id;
            return (
              <button
                key={subject.id}
                type="button"
                className={`portal-sidebar-item${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => setSelectedId(subject.id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="academics-sidebar-active"
                    className="portal-sidebar-active-bg"
                    transition={TACTILE_SPRING}
                  />
                )}
                <span className="portal-sidebar-item-content">
                  {renderSubjectIcon(subject.category)}
                  <span className="portal-sidebar-item-label">{subject.name}</span>
                </span>
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="portal-workspace portal-scroll">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeSubject.id}
            className="portal-workspace-inner"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="portal-workspace-header">
              <div>
                <span className="portal-eyebrow">
                  ACADEMICS / {activeSubject.category.toUpperCase()}
                </span>
                <h1 className="portal-workspace-title">{activeSubject.name}</h1>
              </div>

              <div className="portal-workspace-meta">
                <span className="portal-chip">{activeSubject.code}</span>
                <span className="portal-chip is-accent">
                  {activeBatch?.label || "S1 B'26-CS A"}
                </span>
              </div>
            </header>

            <section className="portal-card portal-placeholder-card" aria-label="Coming soon">
              <span className="portal-placeholder-icon">
                <Layers size={24} />
              </span>
              <span className="portal-chip is-accent">Future Development / Coming Soon</span>
              <h2 className="portal-placeholder-title">
                {activeSubject.name} workspace is being prepared
              </h2>
              <p className="portal-placeholder-desc">
                Recorded lectures, annotated lecture notes, lab manuals, and submission trackers
                for this subject will appear here in an upcoming release.
              </p>
            </section>

            <section className="portal-module-grid" aria-label="Planned modules">
              <article className="portal-card portal-module-card">
                <Video size={18} className="portal-module-icon" />
                <h3 className="portal-module-title">Lectures</h3>
                <p className="portal-module-sub">
                  Session recordings, timestamps, and attendance logs.
                </p>
                <span className="portal-card-tag">Coming Soon</span>
              </article>

              <article className="portal-card portal-module-card">
                <FileText size={18} className="portal-module-icon" />
                <h3 className="portal-module-title">Notes &amp; Resources</h3>
                <p className="portal-module-sub">
                  Slide decks, reading references, and shared study guides.
                </p>
                <span className="portal-card-tag">Coming Soon</span>
              </article>

              <article className="portal-card portal-module-card">
                <ClipboardList size={18} className="portal-module-icon" />
                <h3 className="portal-module-title">Assignments</h3>
                <p className="portal-module-sub">
                  Problem sheets, lab exercises, deadlines, and feedback.
                </p>
                <span className="portal-card-tag">Coming Soon</span>
              </article>
            </section>
          </motion.div>
        </AnimatePresence>
      </main>
    </motion.div>
  );
}
