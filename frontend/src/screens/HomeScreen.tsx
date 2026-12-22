import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Play,
  X,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import {
  downloadLectureAsset,
  fetchAllLectures,
  fetchAssessments,
  fetchAssignments,
  fetchBatchPerformance,
  fetchContests,
  openAssignmentWindow,
  openExternalUrl,
  openLectureWindow,
  openQuizWindow,
  revealFileInFinder,
  type AssessmentItem,
  type AssignmentItem,
  type BatchPerformanceMetrics,
  type ContestItem,
  type LectureAsset,
  type LectureItem,
} from '../services/bridge';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

type HomeView = 'overview' | 'lectures' | 'assignments' | 'contests' | 'quizzes';
type AssignmentFilter = 'all' | 'pending' | 'submitted';
type AttemptFilter = 'all' | 'attempted' | 'missed';

interface HomeScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  batchError: string | null;
}

interface ArcGaugeProps {
  percent: number;
  compact?: boolean;
  loading?: boolean;
  gradientId: string;
}

function formatShortDate(value?: string | number | null): string {
  if (value === undefined || value === null || value === '') return '—';
  let date: Date;
  if (typeof value === 'number') {
    date = new Date(value > 1e12 ? value : value * 1000);
  } else if (/^\d+$/.test(value)) {
    const num = Number(value);
    date = new Date(num > 1e12 ? num : num * 1000);
  } else {
    date = new Date(value);
  }
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function ArcGauge({ percent, compact = false, loading = false, gradientId }: ArcGaugeProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const size = compact ? 136 : 228;
  const cx = size / 2;
  const cy = compact ? size * 0.62 : size * 0.6;
  const radius = compact ? 48 : 82;
  const strokeWidth = compact ? 7 : 10;
  const arcLength = Math.PI * radius;
  const dashOffset = arcLength * (1 - clamped / 100);
  const angleRad = Math.PI * (1 - clamped / 100);
  const knobX = cx + radius * Math.cos(angleRad);
  const knobY = cy - radius * Math.sin(angleRad);

  const ticks = Array.from({ length: 17 }, (_, i) => {
    const a = Math.PI * (1 - i / 16);
    const rInner = radius + (compact ? 8 : 12);
    const rOuter = radius + (compact ? 12 : 17);
    return {
      x1: cx + rInner * Math.cos(a),
      y1: cy - rInner * Math.sin(a),
      x2: cx + rOuter * Math.cos(a),
      y2: cy - rOuter * Math.sin(a),
    };
  });

  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`;

  return (
    <div className={`home-gauge-wrap${compact ? ' is-compact' : ''}`}>
      <svg
        width={size}
        height={compact ? 94 : 152}
        viewBox={`0 0 ${size} ${compact ? 94 : 152}`}
        className="home-gauge-svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--warm-glint)" />
          </linearGradient>
        </defs>

        {ticks.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            className="home-gauge-tick"
          />
        ))}

        <path
          d={arcPath}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          className="home-gauge-track"
        />

        {!loading && clamped > 0 && (
          <motion.path
            d={arcPath}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={arcLength}
            initial={{ strokeDashoffset: arcLength }}
            animate={{ strokeDashoffset: dashOffset }}
            transition={FLUID_SPRING}
          />
        )}

        {!loading && clamped > 0 && (
          <motion.circle
            cx={knobX}
            cy={knobY}
            r={compact ? 3.5 : 5}
            className="home-gauge-knob"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={FLUID_SPRING}
          />
        )}
      </svg>

      <div className={`home-gauge-value${compact ? ' is-compact' : ''}`}>
        {loading ? (
          <span className="home-gauge-number">--</span>
        ) : (
          <>
            <span className="home-gauge-number">{Math.round(clamped)}</span>
            <span className="home-gauge-unit">%</span>
          </>
        )}
      </div>
    </div>
  );
}

function hasVideoRecording(lecture: LectureItem): boolean {
  return (
    lecture.total_recording_duration !== null &&
    lecture.total_recording_duration !== undefined &&
    lecture.total_recording_duration !== ''
  );
}

function getValidAssets(lecture: LectureItem): LectureAsset[] {
  const raw = Array.isArray(lecture.lecture_assets) ? lecture.lecture_assets : [];
  return raw
    .filter((a) => Boolean(a.user_upload?.url || a.link_url))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

function getAssetName(asset: LectureAsset): string {
  return asset.label?.trim() || asset.user_upload?.name || asset.link_url || 'Resource';
}

function getAssetUrl(asset: LectureAsset): string {
  return asset.user_upload?.url || asset.link_url || '';
}

function formatFileSize(bytes?: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function HomeScreen({ session, activeBatch, batchError }: HomeScreenProps) {
  const [view, setView] = useState<HomeView>('overview');

  const [metrics, setMetrics] = useState<BatchPerformanceMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);

  const [lectures, setLectures] = useState<LectureItem[] | null>(null);
  const [assignments, setAssignments] = useState<AssignmentItem[] | null>(null);
  const [assessments, setAssessments] = useState<AssessmentItem[] | null>(null);
  const [contests, setContests] = useState<ContestItem[] | null>(null);

  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [lectureSubjectFilter, setLectureSubjectFilter] = useState<string>('ALL');
  const [selectedLecture, setSelectedLecture] = useState<LectureItem | null>(null);
  const [downloadingAssets, setDownloadingAssets] = useState<Record<string, boolean>>({});
  const [downloadedAssets, setDownloadedAssets] = useState<Record<string, string>>({});
  const [assetError, setAssetError] = useState<string | null>(null);
  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>('all');
  const [contestFilter, setContestFilter] = useState<AttemptFilter>('all');
  const [quizFilter, setQuizFilter] = useState<AttemptFilter>('all');

  useEffect(() => {
    setLectures(null);
    setAssignments(null);
    setAssessments(null);
    setContests(null);
    setLectureSubjectFilter('ALL');
    setSelectedLecture(null);
    setDownloadedAssets({});
    setAssetError(null);
    setDetailError(null);

    if (!activeBatch) {
      setMetrics(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setPerfError(null);

    fetchBatchPerformance(session.access_token, activeBatch.hash)
      .then((data) => {
        if (!cancelled) setMetrics(data);
      })
      .catch((err) => {
        if (!cancelled) setPerfError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.access_token, activeBatch]);

  useEffect(() => {
    if (!activeBatch || view === 'overview') return;

    let cancelled = false;
    setDetailError(null);

    if (view === 'lectures' && lectures === null) {
      setDetailLoading(true);
      fetchAllLectures(session.access_token, activeBatch.hash)
        .then((data) => {
          if (!cancelled) setLectures(data);
        })
        .catch((err) => {
          if (!cancelled) setDetailError(String(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    } else if (view === 'assignments' && assignments === null) {
      setDetailLoading(true);
      fetchAssignments(session.access_token, activeBatch.hash)
        .then((data) => {
          if (!cancelled) setAssignments(data);
        })
        .catch((err) => {
          if (!cancelled) setDetailError(String(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    } else if (view === 'quizzes' && assessments === null) {
      setDetailLoading(true);
      fetchAssessments(session.access_token, activeBatch.hash)
        .then((data) => {
          if (!cancelled) setAssessments(data);
        })
        .catch((err) => {
          if (!cancelled) setDetailError(String(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    } else if (view === 'contests' && contests === null) {
      setDetailLoading(true);
      fetchContests(session.access_token, activeBatch.hash)
        .then((data) => {
          if (!cancelled) setContests(data);
        })
        .catch((err) => {
          if (!cancelled) setDetailError(String(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [view, activeBatch, session.access_token, lectures, assignments, assessments, contests]);

  const handleAssetAction = async (asset: LectureAsset) => {
    const url = getAssetUrl(asset);
    if (!url) return;

    setAssetError(null);
    const isUpload = Boolean(asset.user_upload?.url);

    if (!isUpload) {
      try {
        await openExternalUrl(url);
      } catch (err) {
        setAssetError(String(err));
      }
      return;
    }

    const existingPath = downloadedAssets[asset.hash];
    if (existingPath) {
      try {
        await revealFileInFinder(existingPath);
        return;
      } catch (err) {
        if (String(err) !== 'FILE_NOT_FOUND') {
          setAssetError(String(err));
          return;
        }
        setDownloadedAssets((prev) => {
          const next = { ...prev };
          delete next[asset.hash];
          return next;
        });
      }
    }

    setDownloadingAssets((prev) => ({ ...prev, [asset.hash]: true }));
    try {
      const savedPath = await downloadLectureAsset(
        url,
        asset.user_upload?.name || getAssetName(asset)
      );
      setDownloadedAssets((prev) => ({ ...prev, [asset.hash]: savedPath }));
    } catch (err) {
      setAssetError(String(err));
    } finally {
      setDownloadingAssets((prev) => {
        const next = { ...prev };
        delete next[asset.hash];
        return next;
      });
    }
  };

  const lecturePct =
    metrics && metrics.totalLectures > 0
      ? (metrics.totalLecturesAttended / metrics.totalLectures) * 100
      : 0;
  const assignPct = metrics?.assignments.pct ?? 0;
  const contestPct = metrics?.contests.pct ?? 0;
  const quizPct = metrics?.quizzes.pct ?? 0;

  const filteredLectures = useMemo(() => {
    if (!lectures) return [];
    if (lectureSubjectFilter === 'ALL') return lectures;
    return lectures.filter((l) => l.course.hash === lectureSubjectFilter);
  }, [lectures, lectureSubjectFilter]);

  const filteredAssignments = useMemo(() => {
    if (!assignments) return [];
    const rows = assignments.map((a) => {
      const questions = a.assignment_questions ?? [];
      const solvedCount = questions.filter((q) => q.attempt_status === 3).length;
      const totalCount = questions.length;
      const earned = questions.reduce((sum, q) => sum + (q.earned_points ?? 0), 0);
      const total = questions.reduce((sum, q) => sum + (q.earnable_points ?? 0), 0);
      const completed = totalCount > 0 && solvedCount === totalCount;
      const deadline = a.end_timestamp ?? questions[0]?.deadline ?? null;

      return {
        hash: a.hash,
        courseHash: a.course.hash,
        title: a.title,
        subject: a.course.short_display_name || a.course.title,
        deadline,
        completed,
        solvedCount,
        totalCount,
        earned,
        total,
      };
    });

    if (assignmentFilter === 'pending') return rows.filter((r) => !r.completed);
    if (assignmentFilter === 'submitted') return rows.filter((r) => r.completed);
    return rows;
  }, [assignments, assignmentFilter]);

  const filteredQuizzes = useMemo(() => {
    if (!assessments) return [];
    if (quizFilter === 'attempted') {
      return assessments.filter((q) => Boolean(q.course_user_assessment_mapping?.completed));
    }
    if (quizFilter === 'missed') {
      return assessments.filter((q) => !q.course_user_assessment_mapping?.completed);
    }
    return assessments;
  }, [assessments, quizFilter]);

  const filteredContests = useMemo(() => {
    if (!contests) return [];
    const toMs = (val?: string | null) => {
      if (!val) return 0;
      if (/^\d+$/.test(val)) {
        const n = Number(val);
        return n > 1e12 ? n : n * 1000;
      }
      const parsed = Date.parse(val);
      return Number.isNaN(parsed) ? 0 : parsed;
    };

    const sorted = [...contests].sort((a, b) => toMs(b.date) - toMs(a.date));
    if (contestFilter === 'attempted') return sorted.filter((c) => c.attempted);
    if (contestFilter === 'missed') return sorted.filter((c) => !c.attempted);
    return sorted;
  }, [contests, contestFilter]);

  return (
    <main className="home-shell">
      <div className="home-container">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'overview' && (
            <motion.div
              key="overview"
              className="home-view-stack"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={FLUID_SPRING}
            >
              <header className="home-identity">
                <h1 className="home-greeting">{session.name}</h1>
                <p className="home-meta">
                  {activeBatch ? activeBatch.fullLabel : session.email || session.phone || ''}
                </p>
              </header>

              {(batchError || perfError) && (
                <div className="home-error" role="alert">
                  {batchError || perfError}
                </div>
              )}

              <section className="home-overview" aria-label="Performance and attendance">
                <div className="home-section-head">
                  <span className="home-kicker">OVERVIEW</span>
                  <h2 className="home-section-title">Attendance &amp; Submissions</h2>
                </div>

                <div className="home-primary-grid">
                  <button
                    type="button"
                    className="home-card home-gauge-card home-card-clickable pressable"
                    onClick={() => setView('lectures')}
                  >
                    <div className="home-card-top">
                      <span className="home-card-title">
                        <span>Lectures</span>
                        <ChevronRight size={15} className="home-card-chevron" />
                      </span>
                      <span className="home-card-tag">ATTENDANCE</span>
                    </div>

                    <ArcGauge
                      percent={lecturePct}
                      loading={loading && !metrics}
                      gradientId="tohu-lectures-arc"
                    />

                    <p className="home-card-sub">
                      {metrics
                        ? `${metrics.totalLecturesAttended} / ${metrics.totalLectures} attended`
                        : 'Loading lectures...'}
                    </p>
                  </button>

                  <button
                    type="button"
                    className="home-card home-gauge-card home-card-clickable pressable"
                    onClick={() => setView('assignments')}
                  >
                    <div className="home-card-top">
                      <span className="home-card-title">
                        <span>My Assignments</span>
                        <ChevronRight size={15} className="home-card-chevron" />
                      </span>
                      <span className="home-card-tag">COMPLETION</span>
                    </div>

                    <ArcGauge
                      percent={assignPct}
                      loading={loading && !metrics}
                      gradientId="tohu-assignments-arc"
                    />

                    <p className="home-card-sub">
                      {metrics
                        ? `${metrics.assignments.completed} / ${metrics.assignments.total} completed`
                        : 'Loading assignments...'}
                    </p>
                  </button>
                </div>

                <div className="home-card home-strip-card">
                  <button
                    type="button"
                    className="home-strip-contests home-strip-btn pressable"
                    onClick={() => setView('contests')}
                  >
                    <div className="home-strip-head">
                      <div className="home-strip-copy">
                        <span className="home-card-title">
                          <span>Contests</span>
                          <ChevronRight size={15} className="home-card-chevron" />
                        </span>
                        <span className="home-strip-desc">
                          Rated coding assessments &amp; weekly sprints
                        </span>
                      </div>

                      <div className="home-strip-stats">
                        <span className="home-strip-ratio">
                          {metrics
                            ? `${metrics.contests.completed} / ${metrics.contests.total}`
                            : '-- / --'}
                        </span>
                        <span className="home-strip-sep" aria-hidden="true" />
                        <span className="home-strip-pct">
                          {metrics ? `${Math.round(contestPct)}%` : '--%'}
                        </span>
                      </div>
                    </div>

                    <div className="home-progress-track">
                      <motion.div
                        className="home-progress-fill"
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(0, Math.min(100, contestPct))}%` }}
                        transition={FLUID_SPRING}
                      />
                    </div>
                  </button>

                  <div className="home-strip-divider" aria-hidden="true" />

                  <button
                    type="button"
                    className="home-strip-quizzes home-strip-btn pressable"
                    onClick={() => setView('quizzes')}
                  >
                    <ArcGauge
                      percent={quizPct}
                      compact
                      loading={loading && !metrics}
                      gradientId="tohu-quizzes-arc"
                    />
                    <div className="home-quiz-meta">
                      <span className="home-card-title">
                        <span>Quizzes</span>
                        <ChevronRight size={15} className="home-card-chevron" />
                      </span>
                      <span className="home-quiz-ratio">
                        {metrics
                          ? `${metrics.quizzes.completed} / ${metrics.quizzes.total}`
                          : '-- / --'}
                      </span>
                    </div>
                  </button>
                </div>
              </section>
            </motion.div>
          )}

          {view === 'lectures' && (
            <motion.div
              key="lectures"
              className="home-view-stack"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={TACTILE_SPRING}
            >
              <div className="detail-header">
                <button
                  type="button"
                  className="detail-back pressable"
                  onClick={() => {
                    setSelectedLecture(null);
                    setView('overview');
                  }}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Home</span>
                </button>
                <span className="home-kicker">HOME / LECTURES</span>
                <h1 className="home-greeting">Lectures</h1>
              </div>

              <div className="home-card detail-banner">
                <div className="detail-banner-copy">
                  <span className="home-card-tag">LECTURES</span>
                  <span className="detail-banner-stat">
                    {metrics
                      ? `${metrics.totalLecturesAttended} / ${metrics.totalLectures}`
                      : '-- / --'}
                  </span>
                  <span className="home-strip-desc">
                    Past lecture attendance across the active semester.
                  </span>
                </div>
                <ArcGauge
                  percent={lecturePct}
                  compact
                  loading={loading && !metrics}
                  gradientId="tohu-lectures-detail-arc"
                />
              </div>

              <div className="detail-toolbar">
                <div className="detail-pills">
                  <button
                    type="button"
                    className={`detail-pill${lectureSubjectFilter === 'ALL' ? ' is-active' : ''}`}
                    onClick={() => setLectureSubjectFilter('ALL')}
                  >
                    All
                  </button>
                  {(activeBatch?.subjects ?? []).map((subj) => (
                    <button
                      key={subj.hash}
                      type="button"
                      className={`detail-pill${lectureSubjectFilter === subj.hash ? ' is-active' : ''}`}
                      onClick={() => setLectureSubjectFilter(subj.hash)}
                    >
                      {subj.name}
                    </button>
                  ))}
                </div>
                <span className="detail-count">{filteredLectures.length} lectures</span>
              </div>

              <div className="lecture-legend">
                <span className="lecture-legend-item is-video">Recording</span>
                <span className="lecture-legend-item is-assets">Assets</span>
                <span className="lecture-legend-item is-both">Recording &amp; Assets</span>
              </div>

              {detailError && <div className="home-error">{detailError}</div>}

              <div className={`lectures-split${selectedLecture ? ' is-split' : ''}`}>
                <div className="detail-table">
                  <div className="detail-table-head detail-cols-lectures">
                    <span>LECTURE</span>
                    <span>DATE</span>
                    <span>STATUS</span>
                  </div>
                  {detailLoading && !lectures ? (
                    <div className="detail-empty">Loading lectures...</div>
                  ) : filteredLectures.length === 0 ? (
                    <div className="detail-empty">No lectures found.</div>
                  ) : (
                    filteredLectures.map((lec) => {
                      const isPresent = lec.attended || lec.attendance_waived;
                      const hasVideo = hasVideoRecording(lec);
                      const assets = getValidAssets(lec);
                      const hasAssets = assets.length > 0;
                      const kindClass =
                        hasVideo && hasAssets
                          ? ' is-both'
                          : hasVideo
                            ? ' is-video'
                            : hasAssets
                              ? ' is-assets'
                              : '';
                      const isSelected = selectedLecture?.hash === lec.hash;

                      return (
                        <button
                          key={lec.hash}
                          type="button"
                          className={`detail-table-row detail-row-btn detail-cols-lectures lecture-row${kindClass}${isSelected ? ' is-selected' : ''}`}
                          onClick={() => {
                            setAssetError(null);
                            setSelectedLecture(lec);
                          }}
                        >
                          <div className="detail-cell-main">
                            <span className="detail-row-title">{lec.title}</span>
                            <span className="detail-row-sub">
                              {lec.course.short_display_name || lec.course.title}
                              {hasAssets ? ` · ${assets.length} file${assets.length > 1 ? 's' : ''}` : ''}
                            </span>
                          </div>
                          <span className="detail-cell-muted">
                            {formatShortDate(lec.start_timestamp)}
                          </span>
                          <span className={`detail-status${isPresent ? ' is-good' : ' is-missed'}`}>
                            {lec.attendance_waived ? 'WAIVED' : isPresent ? 'ATTENDED' : 'ABSENT'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                <AnimatePresence>
                  {selectedLecture && (
                    <motion.aside
                      key={selectedLecture.hash}
                      className="lecture-inspector"
                      initial={{ opacity: 0, x: 14 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 14 }}
                      transition={TACTILE_SPRING}
                    >
                      <div className="lecture-inspector-top">
                        <span className="home-card-tag">
                          {selectedLecture.course.short_display_name || selectedLecture.course.title}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label="Close lecture details"
                          onClick={() => setSelectedLecture(null)}
                        >
                          <X size={14} />
                        </button>
                      </div>

                      <h2 className="lecture-inspector-title">{selectedLecture.title}</h2>
                      <p className="lecture-inspector-date">
                        {formatShortDate(selectedLecture.start_timestamp)}
                      </p>

                      <button
                        type="button"
                        className="lecture-page-btn pressable"
                        onClick={() =>
                          openLectureWindow(
                            selectedLecture.course.hash,
                            selectedLecture.hash,
                            selectedLecture.title
                          ).catch(() => {})
                        }
                      >
                        {hasVideoRecording(selectedLecture) ? (
                          <Play size={14} />
                        ) : (
                          <ExternalLink size={14} />
                        )}
                        <span>Open Lecture Page</span>
                      </button>

                      <div className="lecture-inspector-divider" />

                      <span className="home-card-tag">ASSETS</span>

                      {(() => {
                        const assets = getValidAssets(selectedLecture);
                        if (assets.length === 0) {
                          return (
                            <p className="lecture-assets-empty">
                              No assets available for download.
                            </p>
                          );
                        }
                        return (
                          <>
                            <div className="lecture-asset-list">
                              {assets.map((asset) => {
                                const name = getAssetName(asset);
                                const size = formatFileSize(asset.file_size_in_bytes);
                                const isUpload = Boolean(asset.user_upload?.url);
                                const isDownloading = Boolean(downloadingAssets[asset.hash]);
                                const isSaved = Boolean(downloadedAssets[asset.hash]);
                                const meta = isDownloading
                                  ? 'Downloading...'
                                  : isSaved
                                    ? 'Saved to Downloads · Click to reveal'
                                    : !isUpload
                                      ? 'External link'
                                      : size;

                                return (
                                  <button
                                    key={asset.hash}
                                    type="button"
                                    disabled={isDownloading}
                                    className={`lecture-asset-row pressable${isSaved ? ' is-saved' : ''}`}
                                    onClick={() => handleAssetAction(asset)}
                                  >
                                    <div className="lecture-asset-info">
                                      <FileText size={15} className="lecture-asset-icon" />
                                      <div className="lecture-asset-copy">
                                        <span className="lecture-asset-name">{name}</span>
                                        {meta && <span className="lecture-asset-size">{meta}</span>}
                                      </div>
                                    </div>
                                    {isDownloading ? (
                                      <Loader2 size={15} className="lecture-asset-dl is-spinning" />
                                    ) : isSaved ? (
                                      <Check size={15} className="lecture-asset-dl is-saved" />
                                    ) : !isUpload ? (
                                      <ExternalLink size={15} className="lecture-asset-dl" />
                                    ) : (
                                      <Download size={15} className="lecture-asset-dl" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                            {assetError && (
                              <p className="lecture-asset-error" role="alert">
                                {assetError}
                              </p>
                            )}
                          </>
                        );
                      })()}
                    </motion.aside>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}

          {view === 'assignments' && (
            <motion.div
              key="assignments"
              className="home-view-stack"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={TACTILE_SPRING}
            >
              <div className="detail-header">
                <button
                  type="button"
                  className="detail-back pressable"
                  onClick={() => setView('overview')}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Home</span>
                </button>
                <span className="home-kicker">HOME / ASSIGNMENTS</span>
                <h1 className="home-greeting">My Assignments</h1>
              </div>

              <div className="home-card detail-banner">
                <div className="detail-banner-copy">
                  <span className="home-card-tag">MY ASSIGNMENTS</span>
                  <span className="detail-banner-stat">
                    {metrics
                      ? `${metrics.assignments.completed} / ${metrics.assignments.total}`
                      : '-- / --'}
                  </span>
                  <span className="home-strip-desc">
                    Click any question to open the Newton playground window.
                  </span>
                </div>
                <ArcGauge
                  percent={assignPct}
                  compact
                  loading={loading && !metrics}
                  gradientId="tohu-assignments-detail-arc"
                />
              </div>

              <div className="detail-toolbar">
                <div className="detail-pills">
                  {(['all', 'pending', 'submitted'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`detail-pill${assignmentFilter === tab ? ' is-active' : ''}`}
                      onClick={() => setAssignmentFilter(tab)}
                    >
                      {tab[0].toUpperCase() + tab.slice(1)}
                    </button>
                  ))}
                </div>
                <span className="detail-count">{filteredAssignments.length} assignments</span>
              </div>

              {detailError && <div className="home-error">{detailError}</div>}

              <div className="detail-table">
                <div className="detail-table-head detail-cols-assignments">
                  <span>ASSIGNMENT</span>
                  <span>DUE DATE</span>
                  <span>STATUS</span>
                  <span>SCORE</span>
                </div>
                {detailLoading && !assignments ? (
                  <div className="detail-empty">Loading assignments...</div>
                ) : filteredAssignments.length === 0 ? (
                  <div className="detail-empty">No assignments found.</div>
                ) : (
                  filteredAssignments.map((row) => (
                    <button
                      key={row.hash}
                      type="button"
                      className="detail-table-row detail-row-btn detail-cols-assignments"
                      onClick={() =>
                        openAssignmentWindow(
                          row.courseHash,
                          row.hash,
                          row.title
                        ).catch(() => {})
                      }
                    >
                      <div className="detail-cell-main">
                        <span className="detail-row-title">
                          {row.title}
                          <ExternalLink size={12} className="detail-inline-icon" />
                        </span>
                        <span className="detail-row-sub">
                          {row.subject}
                          {row.totalCount > 0 ? ` · ${row.solvedCount}/${row.totalCount} solved` : ''}
                        </span>
                      </div>
                      <span className="detail-cell-muted">{formatShortDate(row.deadline)}</span>
                      <span className={`detail-status${row.completed ? ' is-good' : ' is-pending'}`}>
                        {row.completed ? 'COMPLETED' : 'PENDING'}
                      </span>
                      <span className="detail-cell-muted">
                        {row.total > 0 ? `${row.earned} / ${row.total}` : '—'}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          )}

          {view === 'contests' && (
            <motion.div
              key="contests"
              className="home-view-stack"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={TACTILE_SPRING}
            >
              <div className="detail-header">
                <button
                  type="button"
                  className="detail-back pressable"
                  onClick={() => setView('overview')}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Home</span>
                </button>
                <span className="home-kicker">HOME / CONTESTS</span>
                <h1 className="home-greeting">Contests</h1>
              </div>

              <div className="home-card detail-banner-bar">
                <div className="home-strip-head">
                  <div className="detail-banner-copy">
                    <span className="home-card-tag">CONTESTS</span>
                    <span className="detail-banner-stat">
                      {metrics
                        ? `${metrics.contests.completed} / ${metrics.contests.total}`
                        : '-- / --'}
                    </span>
                    <span className="home-strip-desc">
                      Rated coding assessments &amp; weekly sprints.
                    </span>
                  </div>
                  <span className="home-strip-pct">
                    {metrics ? `${Math.round(contestPct)}%` : '--%'}
                  </span>
                </div>
                <div className="home-progress-track">
                  <motion.div
                    className="home-progress-fill"
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(0, Math.min(100, contestPct))}%` }}
                    transition={FLUID_SPRING}
                  />
                </div>
              </div>

              <div className="detail-toolbar">
                <div className="detail-pills">
                  {(['all', 'attempted', 'missed'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`detail-pill${contestFilter === tab ? ' is-active' : ''}`}
                      onClick={() => setContestFilter(tab)}
                    >
                      {tab[0].toUpperCase() + tab.slice(1)}
                    </button>
                  ))}
                </div>
                <span className="detail-count">{filteredContests.length} contests</span>
              </div>

              {detailError && <div className="home-error">{detailError}</div>}

              <div className="detail-table">
                <div className="detail-table-head detail-cols-assignments">
                  <span>CONTEST</span>
                  <span>DATE</span>
                  <span>STATUS</span>
                  <span>SCORE</span>
                </div>
                {detailLoading && !contests ? (
                  <div className="detail-empty">Loading contests...</div>
                ) : filteredContests.length === 0 ? (
                  <div className="detail-empty">No contests found.</div>
                ) : (
                  filteredContests.map((c) => (
                    <button
                      key={`${c.kind}-${c.hash}`}
                      type="button"
                      className="detail-table-row detail-row-btn detail-cols-assignments"
                      onClick={() => {
                        if (!c.course_hash) return;
                        if (c.kind === 'quiz') {
                          openQuizWindow(c.course_hash, c.hash, c.title).catch(() => {});
                        } else {
                          openAssignmentWindow(c.course_hash, c.hash, c.title).catch(() => {});
                        }
                      }}
                    >
                      <div className="detail-cell-main">
                        <span className="detail-row-title">
                          {c.title}
                          <ExternalLink size={12} className="detail-inline-icon" />
                        </span>
                        <span className="detail-row-sub">
                          {c.course_name} · {c.kind === 'quiz' ? 'Quiz Contest' : 'Coding Contest'}
                        </span>
                      </div>
                      <span className="detail-cell-muted">{formatShortDate(c.date)}</span>
                      <span className={`detail-status${c.attempted ? ' is-good' : ' is-missed'}`}>
                        {c.attempted ? 'ATTEMPTED' : 'MISSED'}
                      </span>
                      <span className="detail-cell-muted">
                        {c.total > 0 ? `${c.earned} / ${c.total}` : '—'}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          )}

          {view === 'quizzes' && (
            <motion.div
              key="quizzes"
              className="home-view-stack"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={TACTILE_SPRING}
            >
              <div className="detail-header">
                <button
                  type="button"
                  className="detail-back pressable"
                  onClick={() => setView('overview')}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Home</span>
                </button>
                <span className="home-kicker">HOME / QUIZZES</span>
                <h1 className="home-greeting">Quizzes</h1>
              </div>

              <div className="home-card detail-banner">
                <div className="detail-banner-copy">
                  <span className="home-card-tag">QUIZZES</span>
                  <span className="detail-banner-stat">
                    {metrics
                      ? `${metrics.quizzes.completed} / ${metrics.quizzes.total}`
                      : '-- / --'}
                  </span>
                  <span className="home-strip-desc">
                    Quick concept checks and in-class spot quiz participation.
                  </span>
                </div>
                <ArcGauge
                  percent={quizPct}
                  compact
                  loading={loading && !metrics}
                  gradientId="tohu-quizzes-detail-arc"
                />
              </div>

              <div className="detail-toolbar">
                <div className="detail-pills">
                  {(['all', 'attempted', 'missed'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`detail-pill${quizFilter === tab ? ' is-active' : ''}`}
                      onClick={() => setQuizFilter(tab)}
                    >
                      {tab[0].toUpperCase() + tab.slice(1)}
                    </button>
                  ))}
                </div>
                <span className="detail-count">{filteredQuizzes.length} quizzes</span>
              </div>

              {detailError && <div className="home-error">{detailError}</div>}

              <div className="detail-table">
                <div className="detail-table-head detail-cols-assignments">
                  <span>QUIZ</span>
                  <span>DATE</span>
                  <span>STATUS</span>
                  <span>SCORE</span>
                </div>
                {detailLoading && !assessments ? (
                  <div className="detail-empty">Loading quizzes...</div>
                ) : filteredQuizzes.length === 0 ? (
                  <div className="detail-empty">No quizzes found.</div>
                ) : (
                  filteredQuizzes.map((q) => {
                    const mapping = q.course_user_assessment_mapping;
                    const attempted = Boolean(mapping?.completed);
                    return (
                      <button
                        key={q.hash}
                        type="button"
                        className="detail-table-row detail-row-btn detail-cols-assignments"
                        onClick={() => openQuizWindow(q.course.hash, q.hash, q.title).catch(() => {})}
                      >
                        <div className="detail-cell-main">
                          <span className="detail-row-title">
                            {q.title}
                            <ExternalLink size={12} className="detail-inline-icon" />
                          </span>
                          <span className="detail-row-sub">
                            {q.course.short_display_name || q.course.title}
                          </span>
                        </div>
                        <span className="detail-cell-muted">
                          {formatShortDate(q.start_timestamp || q.end_timestamp)}
                        </span>
                        <span className={`detail-status${attempted ? ' is-good' : ' is-missed'}`}>
                          {attempted ? 'ATTEMPTED' : 'MISSED'}
                        </span>
                        <span className="detail-cell-muted">
                          {mapping && mapping.total_question_count
                            ? `${mapping.solved_question_count ?? 0} / ${mapping.total_question_count}`
                            : '—'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}
