Here are the backend endpoint additions and the updated `HomeScreen.tsx` + `home.css` wired directly to Newton's `self_performance` endpoint, with no new UI files created and the semicircular gauges inlined cleanly.

---

## Backend (`backend/src/`)

### `backend/src/models.rs` (add performance structs)

Append these structs to `backend/src/models.rs`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcademicMetric {
    pub completed: u64,
    pub total: u64,
    pub pct: f64,
    pub pending: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchPerformanceMetrics {
    #[serde(rename = "totalLectures")]
    pub total_lectures: u64,
    #[serde(rename = "totalLecturesAttended")]
    pub total_lectures_attended: u64,
    pub assignments: AcademicMetric,
    pub quizzes: AcademicMetric,
    pub contests: AcademicMetric,
}

```

### `backend/src/newton_client.rs` (add `fetch_batch_performance`)

Import `AcademicMetric` and `BatchPerformanceMetrics` from `crate::models`, then add this method inside `impl NewtonClient`:

```rust
    fn build_metric(completed: u64, total: u64) -> AcademicMetric {
        let pct = if total > 0 {
            (completed as f64 / total as f64) * 100.0
        } else {
            0.0
        };
        AcademicMetric {
            completed,
            total,
            pct,
            pending: total.saturating_sub(completed),
        }
    }

    pub async fn fetch_batch_performance(
        &self,
        access_token: &str,
        batch_hash: &str,
    ) -> Result<BatchPerformanceMetrics, String> {
        let mut headers = HeaderMap::new();
        headers.insert(UA_HEADER, HeaderValue::from_static(USER_AGENT));
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        let bearer = HeaderValue::from_str(&format!("Bearer {}", access_token))
            .map_err(|_| "Invalid token format".to_string())?;
        headers.insert(AUTHORIZATION, bearer);

        let response = self
            .http
            .get(format!(
                "{}/api/v2/course/h/{}/self_performance/",
                NEWTON_BASE_URL, batch_hash
            ))
            .headers(headers)
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e))?;

        if response.status().as_u16() == 401 {
            return Err("UNAUTHORIZED".to_string());
        }

        if !response.status().is_success() {
            return Err(format!(
                "Performance fetch failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let data: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Invalid performance payload: {}", e))?;

        let num = |key: &str| data.get(key).and_then(|v| v.as_u64()).unwrap_or(0);

        let total_lectures = num("total_lectures");
        let total_lectures_attended = num("total_lectures_attended");

        let assign_total = num("total_assignment_questions");
        let assign_completed = num("total_completed_assignment_questions");

        let quiz_total = num("total_assessments");
        let quiz_completed = num("total_completed_assessments");

        let contest_total = num("total_contest_questions") + num("total_contest_assessments");
        let contest_completed =
            num("total_completed_contest_questions") + num("total_completed_contest_assessments");

        Ok(BatchPerformanceMetrics {
            total_lectures,
            total_lectures_attended,
            assignments: Self::build_metric(assign_completed, assign_total),
            quizzes: Self::build_metric(quiz_completed, quiz_total),
            contests: Self::build_metric(contest_completed, contest_total),
        })
    }

```

### `backend/src/commands.rs` (add `fetch_batch_performance`)

Import `BatchPerformanceMetrics` from `crate::models`, then add:

```rust
#[tauri::command]
pub async fn fetch_batch_performance(
    client: State<'_, NewtonClient>,
    access_token: String,
    batch_hash: String,
) -> Result<BatchPerformanceMetrics, String> {
    client
        .fetch_batch_performance(&access_token, &batch_hash)
        .await
}

```

### `backend/src/lib.rs`

Register `commands::fetch_batch_performance,` inside `tauri::generate_handler![...]`.

---

## Frontend (`frontend/src/`)

### `frontend/src/services/bridge.ts` (add types & invoker)

```ts
export interface AcademicMetric {
  completed: number;
  total: number;
  pct: number;
  pending: number;
}

export interface BatchPerformanceMetrics {
  totalLectures: number;
  totalLecturesAttended: number;
  assignments: AcademicMetric;
  quizzes: AcademicMetric;
  contests: AcademicMetric;
}

export function fetchBatchPerformance(
  accessToken: string,
  batchHash: string
): Promise<BatchPerformanceMetrics> {
  return invoke<BatchPerformanceMetrics>('fetch_batch_performance', {
    accessToken,
    batchHash,
  });
}

```

### `frontend/src/screens/HomeScreen.tsx`

```tsx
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

```

### `frontend/src/styling/home.css`

```css
.home-shell {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: clamp(1.75rem, 4vw, 3rem) clamp(2rem, 5vw, 4rem);
  background-color: var(--bg);
  min-height: 0;
  overflow-y: auto;
}

.home-container {
  width: 100%;
  max-width: 1060px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 2rem;
}

.home-identity {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid var(--hairline);
}

.home-greeting {
  font-family: var(--font-display);
  font-size: clamp(2rem, 3.6vw, 2.85rem);
  font-weight: 500;
  line-height: 1.08;
  letter-spacing: -0.02em;
  margin: 0;
  color: var(--ink);
}

.home-meta {
  font-size: 0.9375rem;
  color: var(--ink-secondary);
  margin: 0;
}

.home-error {
  padding: 10px 14px;
  border-radius: var(--radius-control);
  background-color: var(--danger-soft);
  color: var(--danger);
  font-size: 0.9rem;
  align-self: flex-start;
}

.home-overview {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.home-section-head {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.home-kicker {
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: var(--accent);
}

.home-section-title {
  font-family: var(--font-sans);
  font-size: 1.35rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  margin: 0;
  color: var(--ink);
}

.home-primary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.25rem;
}

.home-card {
  background-color: var(--bg-elevated);
  border: 1px solid var(--hairline);
  border-radius: var(--radius-panel);
  padding: 1.5rem 1.75rem;
  transition: border-color 180ms ease, background-color 180ms ease;
}

.home-card:hover {
  border-color: var(--hairline-strong);
}

.home-gauge-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
}

.home-card-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.home-card-title {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--ink);
}

.home-card-chevron {
  color: var(--ink-tertiary);
}

.home-card-tag {
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.1em;
  color: var(--ink-tertiary);
}

.home-gauge-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 0.35rem;
}

.home-gauge-svg {
  display: block;
  overflow: visible;
}

.home-gauge-tick {
  stroke: var(--hairline-strong);
  stroke-width: 1.25;
  stroke-linecap: round;
}

.home-gauge-track {
  stroke: var(--bg-subtle);
}

.home-gauge-knob {
  fill: var(--bg-elevated);
  stroke: var(--ink);
  stroke-width: 2.5;
}

.home-gauge-value {
  position: absolute;
  bottom: 12px;
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  font-family: var(--font-display);
  color: var(--ink);
}

.home-gauge-value.is-compact {
  bottom: 8px;
}

.home-gauge-number {
  font-size: 2.75rem;
  line-height: 1;
  font-weight: 500;
  letter-spacing: -0.02em;
}

.home-gauge-value.is-compact .home-gauge-number {
  font-size: 1.45rem;
}

.home-gauge-unit {
  font-size: 1.15rem;
  color: var(--ink-secondary);
}

.home-gauge-value.is-compact .home-gauge-unit {
  font-size: 0.8rem;
}

.home-card-sub {
  margin: 0.15rem 0 0;
  font-size: 0.875rem;
  color: var(--ink-tertiary);
}

.home-strip-card {
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) 1px minmax(220px, 0.9fr);
  align-items: center;
  gap: 1.75rem;
}

.home-strip-contests {
  display: flex;
  flex-direction: column;
  gap: 1.1rem;
}

.home-strip-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
}

.home-strip-copy {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.home-strip-desc {
  font-size: 0.85rem;
  color: var(--ink-tertiary);
}

.home-strip-stats {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.home-strip-ratio {
  font-size: 0.9rem;
  color: var(--ink-secondary);
}

.home-strip-sep {
  width: 14px;
  height: 1px;
  background-color: var(--hairline-strong);
}

.home-strip-pct {
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--accent);
}

.home-progress-track {
  width: 100%;
  height: 8px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-subtle);
  overflow: hidden;
}

.home-progress-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: linear-gradient(90deg, var(--accent), var(--warm-glint));
}

.home-strip-divider {
  width: 1px;
  height: 76px;
  background-color: var(--hairline);
}

.home-strip-quizzes {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.home-quiz-meta {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.home-quiz-ratio {
  font-size: 0.9rem;
  color: var(--ink-secondary);
}

@media (max-width: 820px) {
  .home-primary-grid {
    grid-template-columns: 1fr;
  }

  .home-strip-card {
    grid-template-columns: 1fr;
  }

  .home-strip-divider {
    width: 100%;
    height: 1px;
  }
}

```

Once you verify that switching semesters in the top bar updates all four live metrics (`Lectures`, `My Assignments`, `Contests`, and `Quizzes`), let me know what you want to wire next—either clicking into the **Lectures** detail view or adding the **Timetable / Skip Calculator**.
