import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';
import {
  fetchBatchPerformance,
  type BatchPerformanceMetrics,
} from '../services/bridge';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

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

export function HomeScreen({ session, activeBatch, batchError }: HomeScreenProps) {
  const [metrics, setMetrics] = useState<BatchPerformanceMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeBatch) {
      setMetrics(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setPerfError(null);

    fetchBatchPerformance(session.access_token, activeBatch.hash)
      .then((data) => {
        if (!cancelled) {
          setMetrics(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPerfError(String(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [session.access_token, activeBatch]);

  const lecturePct =
    metrics && metrics.totalLectures > 0
      ? (metrics.totalLecturesAttended / metrics.totalLectures) * 100
      : 0;
  const assignPct = metrics?.assignments.pct ?? 0;
  const contestPct = metrics?.contests.pct ?? 0;
  const quizPct = metrics?.quizzes.pct ?? 0;

  return (
    <motion.main
      className="home-shell"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FLUID_SPRING}
    >
      <div className="home-container">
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
            <h2 className="home-section-title">Performance &amp; Attendance</h2>
          </div>

          <div className="home-primary-grid">
            <article className="home-card home-gauge-card">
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
            </article>

            <article className="home-card home-gauge-card">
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
            </article>
          </div>

          <article className="home-card home-strip-card">
            <div className="home-strip-contests">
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
            </div>

            <div className="home-strip-divider" aria-hidden="true" />

            <div className="home-strip-quizzes">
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
                <span className="home-card-tag">ATTEMPTED</span>
              </div>
            </div>
          </article>
        </section>
      </div>
    </motion.main>
  );
}
