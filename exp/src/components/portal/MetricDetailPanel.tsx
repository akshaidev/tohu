import { useState } from 'react';
import { motion } from 'framer-motion';
import { OdometerGauge } from './OdometerGauge';
import {
  ASSIGNMENT_ROWS,
  CONTEST_ROWS,
  LECTURE_BREAKDOWN,
  PERFORMANCE_METRICS,
  QUIZ_ROWS,
  type HomeMetricSectionId,
} from '../../data/portalData';

interface MetricDetailPanelProps {
  section: HomeMetricSectionId;
  subjectFilter?: string; // 'all' or exact subject name from Academics
}

export function MetricDetailPanel({
  section,
  subjectFilter = 'all',
}: MetricDetailPanelProps) {
  const [filter, setFilter] = useState<'all' | 'a' | 'b'>('all');
  const baseMetric = PERFORMANCE_METRICS[section];
  const isSubjectScoped = subjectFilter !== 'all' && subjectFilter.trim() !== '';

  const subtitleMap: Record<HomeMetricSectionId, string> = {
    lectures: 'Subject-wise lecture attendance breakdown across the active semester.',
    assignments: 'Track submitted, pending, and late coursework across enrolled subjects.',
    contests: 'Rated weekly sprints, scores, and cohort standing history.',
    quizzes: 'Quick concept checks and in-class spot quiz participation.',
  };

  // Pre-filter by subject when selected via the Quests subject selector
  const subjectLectures = isSubjectScoped
    ? LECTURE_BREAKDOWN.filter((r) => r.subject === subjectFilter)
    : LECTURE_BREAKDOWN;
  const subjectAssignments = isSubjectScoped
    ? ASSIGNMENT_ROWS.filter((r) => r.subject === subjectFilter)
    : ASSIGNMENT_ROWS;
  const subjectContests = isSubjectScoped
    ? CONTEST_ROWS.filter((r) => r.subject === subjectFilter)
    : CONTEST_ROWS;
  const subjectQuizzes = isSubjectScoped
    ? QUIZ_ROWS.filter((r) => r.subject === subjectFilter)
    : QUIZ_ROWS;

  // Compute summary stats dynamically when scoped to a single subject
  let summaryCompleted = baseMetric.completed;
  let summaryTotal = baseMetric.total;
  let summaryPct = baseMetric.percentage;

  if (isSubjectScoped) {
    if (section === 'lectures') {
      summaryCompleted = subjectLectures.reduce((acc, r) => acc + r.attended, 0);
      summaryTotal = subjectLectures.reduce((acc, r) => acc + r.total, 0);
    } else if (section === 'assignments') {
      summaryCompleted = subjectAssignments.filter((r) => r.status !== 'Pending').length;
      summaryTotal = subjectAssignments.length;
    } else if (section === 'contests') {
      summaryCompleted = subjectContests.filter((r) => r.status === 'Attempted').length;
      summaryTotal = subjectContests.length;
    } else {
      summaryCompleted = subjectQuizzes.filter((r) => r.status === 'Attempted').length;
      summaryTotal = subjectQuizzes.length;
    }
    summaryPct = summaryTotal > 0 ? Math.round((summaryCompleted / summaryTotal) * 100) : 0;
  }

  return (
    <div className="detail-panel">
      {/* Summary Header Card */}
      <div className="portal-card detail-summary-card">
        <div className="detail-summary-copy">
          <span className="portal-eyebrow">
            {baseMetric.label.toUpperCase()}
            {isSubjectScoped ? ` · ${subjectFilter.toUpperCase()}` : ''}
          </span>
          <div className="detail-summary-stat">
            {summaryCompleted} / {summaryTotal}
            {section !== 'lectures' && section !== 'assignments' && (
              <>
                {' '}
                <span>{summaryPct}%</span>
              </>
            )}
          </div>
          <p className="detail-summary-sub">
            {isSubjectScoped
              ? `Filtered to ${subjectFilter} — ${baseMetric.unitLabel} items shown below.`
              : subtitleMap[section]}
          </p>

          {section === 'contests' && (
            <div className="portal-progress-track" style={{ marginTop: 6, maxWidth: 420 }}>
              <motion.div
                className="portal-progress-fill"
                initial={false}
                animate={{ width: `${summaryPct}%` }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          )}
        </div>

        {section !== 'contests' && (
          <div className="detail-summary-gauge">
            <OdometerGauge
              percentage={summaryPct}
              label={baseMetric.label}
              size="sm"
            />
          </div>
        )}
      </div>

      {/* Lectures Table */}
      {section === 'lectures' && (() => {
        const rows = subjectLectures;

        return (
          <>
            <div className="detail-filter-bar" style={{ justifyContent: 'flex-end' }}>
              <span className="detail-count-label">{rows.length} subjects</span>
            </div>

            <div className="portal-card detail-table-card">
              <div className="quest-table-wrap">
                <table className="quest-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Attended</th>
                      <th>Last Session</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="detail-empty-cell">
                          No lecture records match this filter.
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <span className="detail-table-row-title">{row.subject}</span>
                            <span className="detail-table-row-sub">
                              {row.code} · {row.instructor}
                            </span>
                          </td>
                          <td>
                            {row.attended} / {row.total}
                          </td>
                          <td>{row.lastSession}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        );
      })()}

      {/* Assignments Table */}
      {section === 'assignments' && (() => {
        const rows = subjectAssignments.filter((row) => {
          if (filter === 'a') return row.status === 'Pending';
          if (filter === 'b') return row.status === 'Completed' || row.status === 'Late';
          return true;
        });

        return (
          <>
            <div className="detail-filter-bar">
              <div className="detail-filter-pills">
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'a' ? ' is-active' : ''}`}
                  onClick={() => setFilter('a')}
                >
                  Pending
                </button>
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'b' ? ' is-active' : ''}`}
                  onClick={() => setFilter('b')}
                >
                  Submitted
                </button>
              </div>
              <span className="detail-count-label">{rows.length} assignments</span>
            </div>

            <div className="portal-card detail-table-card">
              <div className="quest-table-wrap">
                <table className="quest-table">
                  <thead>
                    <tr>
                      <th>Assignment</th>
                      <th>Due Date</th>
                      <th>Status</th>
                      <th>Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="detail-empty-cell">
                          No assignments found{isSubjectScoped ? ` for ${subjectFilter}` : ''}.
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <span className="detail-table-row-title">{row.title}</span>
                            <span className="detail-table-row-sub">{row.subject}</span>
                          </td>
                          <td>{row.dueDate}</td>
                          <td>
                            <span
                              className={`detail-status-pill ${
                                row.status === 'Completed'
                                  ? 'is-positive'
                                  : row.status === 'Late'
                                    ? 'is-warn'
                                    : 'is-neutral'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td>{row.score}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        );
      })()}

      {/* Contests Table */}
      {section === 'contests' && (() => {
        const rows = subjectContests.filter((row) => {
          if (filter === 'a') return row.status === 'Attempted';
          if (filter === 'b') return row.status === 'Missed';
          return true;
        });

        return (
          <>
            <div className="detail-filter-bar">
              <div className="detail-filter-pills">
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'a' ? ' is-active' : ''}`}
                  onClick={() => setFilter('a')}
                >
                  Attempted
                </button>
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'b' ? ' is-active' : ''}`}
                  onClick={() => setFilter('b')}
                >
                  Missed
                </button>
              </div>
              <span className="detail-count-label">{rows.length} contests</span>
            </div>

            <div className="portal-card detail-table-card">
              <div className="quest-table-wrap">
                <table className="quest-table">
                  <thead>
                    <tr>
                      <th>Contest</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Score</th>
                      <th>Rank</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="detail-empty-cell">
                          No contests found{isSubjectScoped ? ` for ${subjectFilter}` : ''}.
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <span className="detail-table-row-title">{row.title}</span>
                            <span className="detail-table-row-sub">{row.subject}</span>
                          </td>
                          <td>{row.date}</td>
                          <td>
                            <span
                              className={`detail-status-pill ${
                                row.status === 'Attempted' ? 'is-positive' : 'is-warn'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td>{row.score}</td>
                          <td style={{ color: 'var(--portal-accent-text)', fontWeight: 600 }}>
                            {row.rank}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        );
      })()}

      {/* Quizzes Table */}
      {section === 'quizzes' && (() => {
        const rows = subjectQuizzes.filter((row) => {
          if (filter === 'a') return row.status === 'Attempted';
          if (filter === 'b') return row.status === 'Missed';
          return true;
        });

        return (
          <>
            <div className="detail-filter-bar">
              <div className="detail-filter-pills">
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'a' ? ' is-active' : ''}`}
                  onClick={() => setFilter('a')}
                >
                  Attempted
                </button>
                <button
                  type="button"
                  className={`detail-filter-pill${filter === 'b' ? ' is-active' : ''}`}
                  onClick={() => setFilter('b')}
                >
                  Missed
                </button>
              </div>
              <span className="detail-count-label">{rows.length} quizzes</span>
            </div>

            <div className="portal-card detail-table-card">
              <div className="quest-table-wrap">
                <table className="quest-table">
                  <thead>
                    <tr>
                      <th>Quiz</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="detail-empty-cell">
                          No quizzes found{isSubjectScoped ? ` for ${subjectFilter}` : ''}.
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <span className="detail-table-row-title">{row.title}</span>
                            <span className="detail-table-row-sub">{row.subject}</span>
                          </td>
                          <td>{row.date}</td>
                          <td>
                            <span
                              className={`detail-status-pill ${
                                row.status === 'Attempted' ? 'is-positive' : 'is-warn'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td>{row.score}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        );
      })()}
    </div>
  );
}
