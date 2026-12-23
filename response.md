No additional files needed—we already have `math.ts`, `combinations.ts`, and Newton's per-subject `self_performance/?metrics=lectures` endpoint.

Here is the complete implementation for **Support & Requests** (opening `/course/{batchHash}/details?tab=my-requests` in a native Tauri window) and the 4th top-level section, **Omen**, with the 65% / 75% threshold toggle and inherited Academics subject combinations.

---

## Backend (`backend/src/`)

### 1. `backend/src/models.rs` (append `SubjectAttendanceStat`)

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubjectAttendanceStat {
    pub hash: String,
    pub attended: u64,
    pub held: u64,
}

```

### 2. `backend/src/newton_client.rs` (add `fetch_subject_stats`)

Import `SubjectAttendanceStat` from `crate::models`, then add inside `impl NewtonClient`:

```rust
    pub async fn fetch_subject_stats(
        &self,
        access_token: &str,
        subject_hashes: &[String],
    ) -> Result<Vec<SubjectAttendanceStat>, String> {
        let mut handles = Vec::with_capacity(subject_hashes.len());

        for hash in subject_hashes {
            let http = self.http.clone();
            let token = access_token.to_string();
            let subject_hash = hash.clone();

            handles.push(tokio::spawn(async move {
                let headers = Self::bearer_headers(&token)?;
                let url = format!(
                    "{}/api/v2/course/h/{}/self_performance/?metrics=lectures",
                    NEWTON_BASE_URL, subject_hash
                );
                let res = http
                    .get(url)
                    .headers(headers)
                    .send()
                    .await
                    .map_err(|e| format!("Network error: {}", e))?;

                if res.status().as_u16() == 401 {
                    return Err("UNAUTHORIZED".to_string());
                }
                if res.status().as_u16() == 404 {
                    return Ok(None);
                }
                if !res.status().is_success() {
                    return Ok(Some(SubjectAttendanceStat {
                        hash: subject_hash,
                        attended: 0,
                        held: 0,
                    }));
                }

                let data: serde_json::Value = res.json().await.unwrap_or_default();
                let attended = data
                    .get("total_lectures_attended")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let held = data
                    .get("total_lectures")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);

                Ok(Some(SubjectAttendanceStat {
                    hash: subject_hash,
                    attended,
                    held,
                }))
            }));
        }

        let mut stats = Vec::new();
        for handle in handles {
            match handle.await {
                Ok(Ok(Some(stat))) => stats.push(stat),
                Ok(Ok(None)) => {}
                Ok(Err(err)) if err == "UNAUTHORIZED" => return Err(err),
                _ => {}
            }
        }

        Ok(stats)
    }

```

### 3. `backend/src/commands.rs` (add `open_support_requests_window` & `fetch_subject_stats`)

Import `SubjectAttendanceStat` from `crate::models`, then add:

```rust
#[tauri::command]
pub fn open_support_requests_window(
    app: AppHandle,
    batch_hash: String,
) -> Result<(), String> {
    let label = format!("tohu-requests-{}", batch_hash);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = Url::parse(&format!(
        "https://my.newtonschool.co/course/{}/details?tab=my-requests",
        batch_hash
    ))
    .map_err(|e| e.to_string())?;

    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
        .title("Support & Requests")
        .inner_size(1180.0, 780.0)
        .center()
        .resizable(true)
        .build()
        .map_err(|e| format!("Failed to open support window: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn fetch_subject_stats(
    client: State<'_, NewtonClient>,
    access_token: String,
    subject_hashes: Vec<String>,
) -> Result<Vec<SubjectAttendanceStat>, String> {
    client
        .fetch_subject_stats(&access_token, &subject_hashes)
        .await
}

```

### 4. `backend/src/lib.rs`

Register both commands inside `tauri::generate_handler![...]`:

```rust
commands::open_support_requests_window,
commands::fetch_subject_stats,

```

---

## Frontend (`frontend/src/`)

### 1. `frontend/src/services/bridge.ts` (append types & invokers)

```ts
export interface SubjectAttendanceStat {
  hash: string;
  attended: number;
  held: number;
}

export function openSupportRequestsWindow(batchHash: string): Promise<void> {
  return invoke<void>('open_support_requests_window', { batchHash });
}

export function fetchSubjectStats(
  accessToken: string,
  subjectHashes: string[]
): Promise<SubjectAttendanceStat[]> {
  return invoke<SubjectAttendanceStat[]>('fetch_subject_stats', {
    accessToken,
    subjectHashes,
  });
}

```

### 2. `frontend/src/services/attendanceMath.ts`

```ts
export type Threshold = 65 | 75;

export interface SubjectMetrics {
  record: string;
  pct: number | null;
  pctDisplay: string;
  need: number | null;
  needDisplay: string;
  skip: number | null;
  skipDisplay: string;
}

export interface OverallMetrics extends SubjectMetrics {
  totalAttended: number;
  totalHeld: number;
}

const THRESHOLD_KEY = 'tohu_attendance_threshold';

export function readAttendanceThreshold(): Threshold {
  try {
    const raw = localStorage.getItem(THRESHOLD_KEY);
    return raw === '65' ? 65 : 75;
  } catch {
    return 75;
  }
}

export function saveAttendanceThreshold(threshold: Threshold): void {
  try {
    localStorage.setItem(THRESHOLD_KEY, String(threshold));
  } catch {}
}

export function computeMetrics(
  attended: number,
  held: number,
  threshold: Threshold = 75
): SubjectMetrics {
  const record = `${attended} / ${held}`;

  if (held === 0) {
    return {
      record: '0 / 0',
      pct: null,
      pctDisplay: '—',
      need: null,
      needDisplay: '—',
      skip: null,
      skipDisplay: '—',
    };
  }

  const pct = (attended / held) * 100;
  const target = threshold * held;

  if (100 * attended >= target) {
    const skip = Math.max(0, Math.floor((100 * attended - target) / threshold));
    return {
      record,
      pct,
      pctDisplay: `${pct.toFixed(1)}%`,
      need: 0,
      needDisplay: '0',
      skip,
      skipDisplay: String(skip),
    };
  }

  const need = Math.max(0, Math.ceil((target - 100 * attended) / (100 - threshold)));
  return {
    record,
    pct,
    pctDisplay: `${pct.toFixed(1)}%`,
    need,
    needDisplay: String(need),
    skip: 0,
    skipDisplay: '0',
  };
}

export function computeOverall(
  subjects: { attended: number; held: number }[],
  threshold: Threshold = 75
): OverallMetrics {
  const totalAttended = subjects.reduce((s, x) => s + x.attended, 0);
  const totalHeld = subjects.reduce((s, x) => s + x.held, 0);
  const m = computeMetrics(totalAttended, totalHeld, threshold);

  return {
    totalAttended,
    totalHeld,
    ...m,
  };
}

```

### 3. `frontend/src/screens/CampusScreen.tsx` (wire Support & Requests)

Import `ExternalLink` from `lucide-react` and `openSupportRequestsWindow` from `../services/bridge`, then replace the `section === 'support'` block with:

```tsx
            {section === 'support' && (
              <motion.div
                key="campus-support"
                className="home-view-stack"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={FLUID_SPRING}
              >
                <header className="academics-header">
                  <span className="home-kicker">CAMPUS / HELP</span>
                  <h1 className="home-greeting">Support &amp; Requests</h1>
                  <p className="home-meta">
                    Raise concerns and track your Newton School support requests.
                  </p>
                </header>

                <div className="home-card detail-banner">
                  <div className="detail-banner-copy">
                    <span className="home-card-tag">NEWTON PORTAL</span>
                    <span className="detail-row-title">My Requests</span>
                    <span className="home-strip-desc">
                      Opens your authenticated Newton School requests page in a dedicated window.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-primary pressable"
                    style={{ width: 'auto', padding: '0 20px' }}
                    disabled={!activeBatch}
                    onClick={() => {
                      if (!activeBatch) return;
                      openSupportRequestsWindow(activeBatch.hash).catch(() => {});
                    }}
                  >
                    <span>Open My Requests</span>
                    <ExternalLink size={15} />
                  </button>
                </div>
              </motion.div>
            )}

```

### 4. `frontend/src/screens/OmenScreen.tsx`

```tsx
import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';
import {
  computeMetrics,
  computeOverall,
  readAttendanceThreshold,
  saveAttendanceThreshold,
  type Threshold,
} from '../services/attendanceMath';
import { fetchSubjectStats, type SubjectAttendanceStat } from '../services/bridge';
import { buildDisplaySubjects, readCombinations } from '../services/combinations';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

interface OmenScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
}

export function OmenScreen({ session, activeBatch }: OmenScreenProps) {
  const [threshold, setThreshold] = useState<Threshold>(readAttendanceThreshold);
  const [statsMap, setStatsMap] = useState>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const combinations = useMemo(
    () => (activeBatch ? readCombinations(activeBatch.hash) : []),
    [activeBatch]
  );

  const displaySubjects = useMemo(
    () => buildDisplaySubjects(activeBatch?.subjects ?? [], combinations),
    [activeBatch, combinations]
  );

  useEffect(() => {
    if (!activeBatch || activeBatch.subjects.length === 0) {
      setStatsMap(new Map());
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const hashes = activeBatch.subjects.map((s) => s.hash);
    fetchSubjectStats(session.access_token, hashes)
      .then((list) => {
        if (cancelled) return;
        const next = new Map<string, SubjectAttendanceStat>();
        for (const item of list) {
          next.set(item.hash, item);
        }
        setStatsMap(next);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session.access_token, activeBatch, refreshKey]);

  function handleThresholdChange(next: Threshold) {
    setThreshold(next);
    saveAttendanceThreshold(next);
  }

  const rows = useMemo(() => {
    return displaySubjects
      .map((item) => {
        let attended = 0;
        let held = 0;
        let foundAny = false;

        for (const hash of item.hashes) {
          const stat = statsMap.get(hash);
          if (stat) {
            foundAny = true;
            attended += stat.attended;
            held += stat.held;
          }
        }

        const metrics = computeMetrics(attended, held, threshold);
        return {
          item,
          attended,
          held,
          foundAny,
          metrics,
        };
      })
      .filter((r) => statsMap.size === 0 || r.foundAny);
  }, [displaySubjects, statsMap, threshold]);

  const overall = useMemo(
    () =>
      computeOverall(
        rows.map((r) => ({ attended: r.attended, held: r.held })),
        threshold
      ),
    [rows, threshold]
  );

  return (
    <main className="home-shell">
      <div className="home-container">
        <motion.div
          className="home-view-stack"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={FLUID_SPRING}
        >
          <header className="omen-header">
            <div className="home-identity" style={{ borderBottom: 'none', paddingBottom: 0 }}>
              <span className="home-kicker">OMEN / ATTENDANCE STANDING</span>
              <h1 className="home-greeting">Attendance Ledger</h1>
              <p className="home-meta">
                Required classes to recover or merit buffer at {threshold}% cutoff.
              </p>
            </div>

            <div className="omen-controls">
              <div className="tt-source-toggle" role="tablist" aria-label="Attendance threshold">
                <button
                  type="button"
                  role="tab"
                  aria-selected={threshold === 75}
                  className={`tt-source-btn${threshold === 75 ? ' is-active' : ''}`}
                  onClick={() => handleThresholdChange(75)}
                >
                  75% Standard
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={threshold === 65}
                  className={`tt-source-btn${threshold === 65 ? ' is-active' : ''}`}
                  onClick={() => handleThresholdChange(65)}
                >
                  65% Medical
                </button>
              </div>

              <button
                type="button"
                className="icon-btn"
                aria-label="Refresh attendance"
                disabled={loading}
                onClick={() => setRefreshKey((k) => k + 1)}
              >
                <RefreshCw size={14} className={loading ? 'spin' : ''} />
              </button>
            </div>
          </header>

          {error && (
            <div className="home-error" role="alert">
              {error}
            </div>
          )}

          <div className="home-card omen-summary">
            <div className="omen-summary-stat">
              <span className="home-card-tag">OVERALL</span>
              <span className="detail-banner-stat">{overall.pctDisplay}</span>
              <span className="home-strip-desc">{overall.record} attended</span>
            </div>

            <div className="omen-summary-right">
              {overall.held === 0 ? (
                <span className="omen-badge is-neutral">—</span>
              ) : (overall.need ?? 0) > 0 ? (
                <span className="omen-badge is-need">
                  Required: {overall.needDisplay}
                </span>
              ) : (
                <span className="omen-badge is-merit">
                  Merit: {overall.skipDisplay}
                </span>
              )}
            </div>
          </div>

          <div className="detail-table">
            <div className="detail-table-head omen-cols">
              <span>SUBJECT</span>
              <span>RECORD</span>
              <span>ATTENDANCE</span>
              <span className="omen-right-head">REQUIRED / MERIT</span>
            </div>

            {loading && statsMap.size === 0 ? (
              <div className="detail-empty">Calculating subject standings...</div>
            ) : rows.length === 0 ? (
              <div className="detail-empty">No subjects available for this semester.</div>
            ) : (
              rows.map(({ item, metrics }) => {
                const isShort = (metrics.need ?? 0) > 0;
                const isEmpty = metrics.pct === null;

                return (
                  <div key={item.id} className="detail-table-row omen-cols">
                    <div className="detail-cell-main">
                      <span className="detail-row-title">{item.name}</span>
                      {item.isCombined && (
                        <span className="detail-row-sub">{item.fullName}</span>
                      )}
                    </div>

                    <span className="detail-cell-muted">{metrics.record}</span>

                    <span
                      className={`omen-pct${isEmpty ? '' : isShort ? ' is-need' : ' is-merit'}`}
                    >
                      {metrics.pctDisplay}
                    </span>

                    <div className="omen-status-cell">
                      {isEmpty ? (
                        <span className="omen-badge is-neutral">—</span>
                      ) : isShort ? (
                        <span className="omen-badge is-need">
                          Required · {metrics.needDisplay}
                        </span>
                      ) : (
                        <span className="omen-badge is-merit">
                          Merit · {metrics.skipDisplay}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </motion.div>
      </div>
    </main>
  );
}

```

### 5. `frontend/src/styling/omen.css`

```css
.omen-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1.25rem;
  flex-wrap: wrap;
  padding-bottom: 1.25rem;
  border-bottom: 1px solid var(--hairline);
}

.omen-controls {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.omen-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  flex-wrap: wrap;
}

.omen-summary-stat {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.omen-summary-right {
  display: flex;
  align-items: center;
}

.omen-cols {
  grid-template-columns: minmax(0, 2.2fr) 100px 100px 150px;
}

.omen-right-head {
  text-align: right;
}

.omen-pct {
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--ink-secondary);
}

.omen-pct.is-need {
  color: var(--danger);
}

.omen-pct.is-merit {
  color: var(--success);
}

.omen-status-cell {
  display: flex;
  justify-content: flex-end;
}

.omen-badge {
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  padding: 5px 11px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--hairline);
  white-space: nowrap;
}

.omen-badge.is-need {
  color: var(--danger);
  background-color: var(--danger-soft);
  border-color: transparent;
}

.omen-badge.is-merit {
  color: var(--success);
  background-color: var(--success-soft);
  border-color: transparent;
}

.omen-badge.is-neutral {
  color: var(--ink-tertiary);
  background-color: var(--bg-subtle);
}

@media (max-width: 720px) {
  .omen-cols {
    grid-template-columns: minmax(0, 1.6fr) 76px 124px;
  }

  .omen-cols > :nth-child(2) {
    display: none;
  }
}

```

### 6. Wire into `main.tsx`, `WindowBar.tsx`, and `App.tsx`

* **`frontend/src/main.tsx`**: Add `import './styling/omen.css';`.
* **`frontend/src/components/WindowBar.tsx`**: Add `'omen'` to `NavTab` and `NAV_ITEMS`:

```tsx
export type NavTab = 'home' | 'academics' | 'campus' | 'omen';

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'academics', label: 'Academics' },
  { id: 'campus', label: 'Campus' },
  { id: 'omen', label: 'Omen' },
];

```

* **`frontend/src/App.tsx`**: Import `OmenScreen` and render it when `activeTab === 'omen'`:

```tsx
        {session ? (
          activeTab === 'academics' ? (
            <AcademicsScreen session={session} activeBatch={activeBatch} />
          ) : activeTab === 'campus' ? (
            <CampusScreen session={session} activeBatch={activeBatch} />
          ) : activeTab === 'omen' ? (
            <OmenScreen session={session} activeBatch={activeBatch} />
          ) : (
            <HomeScreen
              session={session}
              activeBatch={activeBatch}
              batchError={batchError}
            />
          )
        ) : (
          <LoginScreen
            onAuthenticated={handleAuthenticated}
            onRequestTheme={beginThemeTransition}
          />
        )}

```
